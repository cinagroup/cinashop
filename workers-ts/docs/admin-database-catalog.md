# 平台数据表目录与结构

## 依据与兼容范围

[旧路由清单](../audit/legacy-route-authority.json)中第 2126、2128 行指向 SystemDatabackup 的列表和详情。[已签入的 system.js](../audit/config-class-author-source-binding-20261025.json)第 237–251 行中，backupListApi 无参读取，backupReadListApi 传 params 查看表结构。[旧页面调查](../scripts/admin-system-frontend-parity-audit.ts#L143)将数据表与备份文件分列。安装记录中数字菜单 496 和 498 也分别指向列表和表详情。

旧包装未给出详情参数的键名和响应字段。[当前调用端](../../view/admin-ts/src/api/databaseCatalog.ts)约定用 `table` 指定表名，两条路由都返回 `{status,msg,data}`。这份合同适配 PostgreSQL，旧 MySQL 页面逐字段兼容尚未验证。

| 旧 GET 入口 | 请求 | 成功响应中的 data |
| --- | --- | --- |
| /adminapi/system/backup | 无参数 | count、list。每行含 name、columns、rows_estimate。按表名排序，未有统计信息时估计行数为 null。 |
| /adminapi/system/backup/read | 仅一个 table，如 system_config | table、count、list。按实际字段序号返回 position、field、type、nullable、primary_key、has_default、identity、generated。删除列留下的序号空隙保留。 |

## 权限与数据边界

- [处理器](../src/controllers/api/v1/AdminDatabaseCatalogController.ts)只对平台管理员开放。普通角色同时需要 `system.view` 和 `database_catalog.view`。管理员与角色分组中可单独分配查看数据表权限。system.manage、配置管理、数字菜单 496 或 498 都不能替代专用授权。
- 只读、可重复读事务内重新校验登录凭据、权限、角色及 divisionId，返回前复核期限。鉴权失败和成功响应均禁止缓存。拒绝正文、重复或多余参数、非法编码和请求头指定的租户或账号。
- 表名须为不超过 63 字节的小写 ASCII 标识符。只列当前商城模型对应的 public 持久表及分区根，不遍历其他命名空间。视图、临时表、外部表、无模型或未安装的表均不能读详情。按表名进行参数绑定，所有 SQL 都只查询系统目录及鉴权所需信息。
- 不读取目标表记录、注释、默认值表达式、序列值、对象路径或备份内容。只显示系统内置类型，自定义类型显示为 user-defined。目录无可用表时报告服务不可用，详情目标不存在返回 404。
- [后台管理员与角色页](../../view/admin-ts/src/pages/system/SystemList.vue)在平台会话和当前授权均满足时显示[数据表结构](../../view/admin-ts/src/components/DatabaseCatalog.vue)。打开标签后加载，可按表名筛选。详情表名或列数与选中记录不符时要求刷新。返回、切换会话和撤权都清除旧详情。
- 备份、优化、修复、导入、备份文件列表、下载及删除没有计入本批。目录权限不授予这些能力。

[HTTP 与客户端测试](../test/admin-database-catalog-http.test.ts)使用合成 JWT、隔离 PGlite 和实际 Axios 客户端，覆盖跨模式同名表、临时表、视图、身份列、生成列、主键、隐藏默认值、角色撤销及迟到响应。[页面测试](../test/admin-system-directory-frontend.test.ts)覆盖标签权限和会话切换。未接触真实库，生产目录规模与托管 PG16 尚未验收。

## 备份文件目录

[路由清单](../audit/legacy-route-authority.json#L12868)和[旧路由原文](../audit/bargain-records-source-binding-20261027.json)第 2136 行把 GET `/adminapi/system/backup/file_list` 标为数据库备份记录。已签入的 [system.js](../audit/config-class-author-source-binding-20261025.json) 第 291–296 行虽然声明了 data，但实际 GET 没有附加参数。第 301 行起的下载与导入另有请求。没有旧 PHP 文件系统、文件命名和完整响应样本，以下是本次在 Worker 上选择的归档约定。

- [处理器](../src/controllers/api/v1/AdminDatabaseCatalogController.ts)只接受无参的后台请求。平台普通管理员须同时持有 `system.view`、`database_catalog.view` 和 `database_backups.view`。旧数字菜单 497、通用管理权限、单独的结构查看权均不能取得备份记录。查询前后在独立的只读快照内复核管理员、事业部、角色和会话。所有结果禁止缓存。
- [目录服务](../src/services/admin/AdminDatabaseBackups.ts)使用独立的私有 R2 绑定 `DATABASE_BACKUPS`，只调用 list。读取固定前缀 `database-backups/` 下的完整文件目录。该位置专供归档方存放已完成的备份，不能指向素材桶。实现拒绝与 ASSETS_BUCKET 相同的绑定对象，两个绑定是否实际指向同一桶需在配置时核实。未新增部署配置或实际连接存储。
- 文件名为 `YYYYMMDD-HHmmss` 加可选的短横线和正整数分卷号（最多六位），扩展名为 `.sql`、`.sql.gz`、`.dump` 或 `.backup`。例如 `20261219-020000-1.sql.gz`。每个对象单独一行。仅返回 `{count,list}`，每行含 name、size（字节）和 uploaded_at（Unix 秒）。按上传时间倒序，同秒按文件名升序。不回传前缀、完整键、签名、对象元数据或存储游标。
- 最多 5000 个对象、32 次列表请求，单页最多 500 项，共享 10 秒时限。缺绑定、越界、非法名称或时间、空文件、重复键、循环游标或中途读取失败均返回 503，丢弃所有已读页。合法空目录返回成功。分次枚举不提供跨页事务快照，也不能验证备份内容、分卷完整性或可恢复性。
- [管理端](../../view/admin-ts/src/components/DatabaseCatalog.vue)从数据表结构页按需打开备份文件，每页最多展示 50 项。[调用端](../../view/admin-ts/src/api/databaseBackups.ts)校验响应并限制字段。返回、刷新和会话变更会丢弃旧结果。[合成测试](../test/admin-database-catalog-http.test.ts)覆盖旧调用、真实后台路由、分页合并、权限撤销、列表异常和 Vue 组件通过 Axios 切换视图。目录查询本身不会创建、下载、导入或删除备份。

## 下载已批准的加密分卷

[旧路由](../audit/legacy-route-authority.json#L4372)第 63 行将 GET `/adminapi/backup/download` 交给 SystemDatabackup/downloadFile。[已签入的 system.js](../audit/config-class-author-source-binding-20261025.json) 的 filesDownloadApi 接受查询参数。没有原文件系统的路径、字段和响应样本。以下约定要求旧调用端适配，只处理独立批准的加密分卷。备份创建、加密、删除、导入和通用 download 都不在此操作范围内。

- [后台组件](../../view/admin-ts/src/components/DatabaseCatalog.vue)从备份文件目录选择一行，按文件名确认。[调用端](../../view/admin-ts/src/api/backupDownload.ts)依次提交 `name,size,uploaded_at`，使用目录显示的文件名、字节数和上传时间的 Unix 秒数。`X-Admin-Confirmed` 取 `download-backup:文件名:字节数:上传秒数`。拒绝不规范的表示、附加参数、预取、导航、跨站、HEAD、Range 及身份覆盖。
- [处理器](../src/controllers/api/v1/AdminDatabaseCatalogController.ts)和[下载服务](../src/services/admin/AdminBackupDownload.ts)要求平台身份。普通账号需同时直接持有 `system.view`、`database_catalog.view`、`database_backups.view`、`database_backup_download.manage`。数字菜单、目录权限和系统管理不能代授下载权。包括超级管理员在内，还需归档方在 Worker 独立提供 `DATABASE_BACKUP_EXPORT`。缺少批准或私有存储绑定时拒绝下载。
- 原有 age 分卷下载审批为单个 JSON 对象，严格限定八个字段。`id` 是每次审批新生成的小写 UUIDv4，`admin_id` 指定唯一管理员，`name,size,uploaded_at` 绑定所选分卷，`sha256` 是加密文件字节的小写十六进制 SHA-256，`issued_at,expires_at` 为签发与过期 Unix 秒数。签发不得早于上传，最长有效期 900 秒。未新增线上配置。归档方负责独立核实加密和接收人，age 私钥不得交给 Worker。
- 只按固定前缀和时间戳格式的文件名从 `DATABASE_BACKUPS` 取一次对象，不能与素材或小程序源码包共用绑定。还须由配置方核实实际桶不同。限 128 字节至 16 MiB、15 秒。拒绝分段对象、长度不符、时间不符、错误格式标志或摘要不符。age 文件头用于排除误放的明文，单凭文件头不能验证加密内容和接收人。完整校验通过后才可能返回附件。
- 读取存储时不占用 SQL 事务。最终在管理员写锁内复核角色、会话和审批，检查并写入唯一审批编号的 `system_log` 回执。只记管理员、审批编号、摘要及字节数等操作信息。审批期内必须保留该回执。审计失败回滚，未发放文件。成功提交即消耗授权，客户端中断也不能凭原审批重试，需先核对记录。返回禁止缓存的 `application/octet-stream` 附件，文件名追加 `.age`，并带 `X-Backup-SHA256`。浏览器核验摘要及登录会话后才保存。
- [隔离测试](../test/admin-backup-download-http.test.ts)使用合成 JWT、PGlite、内存字节流和实际后台组件，检查权限、审批替换、并发、异常流、审计回滚和客户端响应变更。没有读取真实备份或验证恢复能力。

## 擦除已批准的加密分卷

[旧路由第 2138 行](../audit/legacy-route-authority.json)将 DELETE `/adminapi/system/backup/del_file` 交给 SystemDatabackup/delFile，说明为删除数据库备份记录。已签入的 system.js 未找到 del_file，缺少旧方法体、输入及响应样本。以下是 Worker 的适配合同。没有接触真实归档或开通删除权限。

- [后台目录](../../view/admin-ts/src/components/DatabaseCatalog.vue)须选择单个分卷并输入完整文件名。[调用端](../../view/admin-ts/src/api/backupErase.ts)经同源代理提交最多 512 字节的 JSON 对象，仅含 `name,size,uploaded_at`，同时发送 `X-Admin-Confirmed: erase-backup:文件名:字节数:上传秒数`。不接受查询参数、重复字段、额外键、身份或方法覆盖、跨站请求及预取。成功时在 data 返回原三个字段和 `erased:true`。当前会话及返回分卷均匹配才移除该行。
- [处理器](../src/controllers/api/v1/AdminDatabaseCatalogController.ts)要求平台账号，普通管理员须同时持有 `system.view`、`database_catalog.view`、`database_backups.view`、`database_backup_erase.manage`。数字菜单与下载授权不能代授。所有账号另需归档方独立签发的 `DATABASE_BACKUP_ERASE`。严格沿用上节审批的八个字段，另须 `action` 为 `erase-volume` 及 `version` 为 R2 读取的版本标识。审批编号每次新生成，最长 900 秒。下载审批不能直接使用。归档方须先核实保留期、合法保全要求、其他可恢复副本和分卷依赖，按不可复用键归档。未配置即拒绝。
- [擦除服务](../src/services/admin/AdminBackupErase.ts)在 R2 访问前后复核身份、会话、角色及审批。[共享读取](../src/services/admin/AdminBackupVolume.ts)校验单卷的固定键、时间、128 字节至 16 MiB 大小、加密格式标志及 SHA-256，擦除另核对版本并限单段 ETag。只使用独立私有桶。管理端收不到文件内容、版本、ETag 或摘要。
- [R2 Worker 接口](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)支持 put 的 onlyIf 条件。用读取到的 ETag 做 etagMatches，原子覆盖为带审批编号的零字节标记，清除当前对象内容。没有无条件删除或后续清理键的操作。标记保留在桶中，仍计入目录扫描上限。只隐藏有效标记，异常空文件、重键和标记冲突会阻止展示整个目录。条件写比较 ETag，不能区分校验后使用相同 ETag 重建的版本，故不可复用键是启用前提。此操作不涉及其他副本、底层物理介质擦除和全量恢复验证。
- 写入前在管理员写锁中提交一次性 `backup_erase` 意向回执，记录审批号、管理员、字节数及摘要。回执必须在审批有效期内保留。审批消耗后才发出条件写。条件失败返回业务 409。存储确认后另记完成回执。存储操作不占用数据库锁，两个系统没有共同事务。超时、断连、完成回执写入失败均可能已经清空原卷，需人工核对标记和回执，禁止自动重试。审批的授权时点为意向提交，之后的撤权无法撤回已经提交的操作。
- [合成 HTTP 测试](../test/admin-backup-erase-http.test.ts)覆盖角色、审批、分卷完整性、目录标记、同名替换、并发抢占、存储结果不明、审计失败及真实 Vue 组件和 Axios 调用。使用隔离 PGlite 与内存存储替身，未验证托管 PG16、多连接并发或真实 R2。

## 单表优化和索引修复

[已签入的 system.js 和路由](../audit/config-class-author-source-binding-20261025.json)中，调用第 271、282 行和路由第 2130、2132 行分别对应优化表和修复表。旧脚本透传 data，未提供请求字段和返回样本。[管理端](../../view/admin-ts/src/components/DatabaseCatalog.vue)和[调用端](../../view/admin-ts/src/api/databaseMaintenance.ts)使用 PostgreSQL 单表协议，未验证旧 MySQL 前端逐字段兼容。操作会独占表，必须预留维护窗口及额外磁盘空间。

| PUT 路径 | 单独的操作权限 | 事务内动作 |
| --- | --- | --- |
| `/adminapi/system/backup/optimize` | `database_optimize.manage` | 按原聚簇索引或主键执行 [CLUSTER](https://www.postgresql.org/docs/16/sql-cluster.html)，恢复原聚簇标记并用 [ANALYZE](https://www.postgresql.org/docs/16/sql-analyze.html) 更新统计。没有可用排序依据时拒绝。 |
| `/adminapi/system/backup/repair` | `database_repair.manage` | 执行 [REINDEX TABLE](https://www.postgresql.org/docs/16/sql-reindex.html) 从表内容重建索引。范围仅限可正常访问的表和登记有效的索引，不恢复损坏的数据页或丢失的记录。 |

* 必须为平台身份。除超级管理员外，另需 `system.view` 和 `database_catalog.view`。旧数字菜单、备份下载或擦除均不授予维护操作。所有身份都需要独立单次审批。
* [安装定义](../src/migrations/adminTableMaintenance.ts)默认不安装。仅由已有的非登录、非超级用户、无 RLS 绕过能力的表所有者在独立的 `cinashop_maintenance` 模式下安装。HTTP 角色仅需此模式的 USAGE 和 `run_v1(uuid,integer,text,text)` 的 EXECUTE。无需授予表所有权、模式创建或审批表读写权。不得将维护所有者授权给 HTTP 角色。服务端核验函数体、权限和固定搜索路径。没有从请求执行安装或产生批准的入口。
* 维护方在隔离审批流程中用所有者角色写入 `approval`，提供 actor、operation、target、original、expires。original 取 `cinashop_maintenance.fingerprint(target)`，数据库生成随机 UUID，审批最长十分钟。此过程需要核对授权、目标表身份和维护条件。只将审批号交给获批人员。目标限商城模型内 public 下的普通持久表，总大小不超过 16 MiB，有可验证的普通 B-tree 索引。排除分区、继承、行级安全、部分或表达式索引以及管理员、角色、菜单、审计与权限回执表。
* 后台从表详情发起操作，输入审批号并再次输入完整表名。[处理器](../src/controllers/api/v1/AdminDatabaseCatalogController.ts)只接收 512 字节内、恰有 `table` 和 `approval_id` 的 JSON 对象，确认头 `X-Admin-Confirmed` 为 `table-动作:表名:审批号`。拒绝查询、租户覆盖、跨站或预取请求。成功只返回 table、operation、completed、replayed。
* [执行服务](../src/services/admin/AdminTableMaintenance.ts)在权限事务内锁定审批行，以 NOWAIT 获取单表排他锁。锁内核对表 OID、文件号、全部索引身份、主键与聚簇配置。完工后核对每个索引已重建，表文件仅在优化时改变。审批结果、操作日志与物理变更同事务提交。错误或超时回滚，断连时凭原审批号核对。已完成的原目标只核对原回执，不再执行。审计仅保留审批号摘要。
* [隔离测试](../test/admin-table-maintenance-http.test.ts)使用合成数据及受限 SQL 角色，核对物理文件变化、同名替换、业务行保持、权限分离、重放、审计失败和管理端操作。未连接实际数据库，没有执行部署，也没有验证托管 PG16 并发锁竞争。

## 单表备份与恢复

[路由记录](../audit/legacy-route-authority.json)第 2134 和 2140 行及[旧 system.js](../audit/config-class-author-source-binding-20261025.json)第 260、314 行证实两个方法及路径。缺旧请求和响应样本。[管理端](../../view/admin-ts/src/components/DatabaseCatalog.vue)和[调用模块](../../view/admin-ts/src/api/databaseArchive.ts)使用下列新合同。仅迁移 PostgreSQL 单表数据，不能用作全库备份、跨库导入或执行历史 SQL 文件。

| 操作 | 独立权限 | 独立审批 | 请求 |
| --- | --- | --- | --- |
| PUT `/adminapi/system/backup/backup` | `database_backup_create.manage` | `DATABASE_BACKUP_CREATE` | 表详情中输入获批的文件名、审批号并复述表名。仅提交 table、name、approval_id。 |
| POST `/adminapi/system/backup/import` | `database_backup_import.manage` | `DATABASE_BACKUP_IMPORT` | 选择分卷，输入目标表及审批号，确认覆盖并复述表名。额外提交目录的 size 和 uploaded_at。 |

* [服务](../src/services/admin/AdminTableArchive.ts)只接受平台身份。普通管理员须同时具有 system.view、database_catalog.view、database_backups.view 和对应的独立权限。数字菜单不代授。包括超级管理员在内均须匹配可信环境审批。只接受 512 字节内的 JSON，`X-Admin-Confirmed` 为以冒号连接的 table 字面量、backup 或 import、表名、文件名、审批号，恢复另接字节数和上传秒数。回执只有 table、name、operation、completed、replayed。
* [审批与密文](../src/services/admin/AdminTableArchiveCodec.ts)默认关闭。每项审批为独立 JSON 字符串，包含 id（一次性小写 UUIDv4）、admin_id、action、table、name（目录格式的 .backup 文件名）、database、oid、key_sha256、issued_at、expires_at。时间为 Unix 秒，有效期至多 900 秒。`DATABASE_TABLE_ARCHIVE_KEY` 为专用独立随机 32 字节的无填充 base64url，审批绑定原始字节的小写 SHA-256。密钥不传前端。恢复审批还必须有 source 和 rollback，各含 name、size、uploaded_at、sha256、version。两份密文不同，回退副本上传时间不得早于来源或晚于审批。
* [允许表清单](../../view/common/tableArchive.ts)仅含内容及商品目录相关模型。[行快照](../src/services/admin/AdminArchiveRows.ts)限制为 public 内的普通持久表、指定内建类型、最多 256 列、10000 行、16 MiB 表总大小和 4 MiB 行文本。拒绝分区、继承、行级安全、用户触发器、入站外键、生成列等情况。按固定会话格式保存有序的 PostgreSQL 复合值文本，保留大数、二进制及空值。
* 创建使用只读可重复读快照，核对库和表 OID。用 jose 的 [JWE](https://www.rfc-editor.org/rfc/rfc7516.html) 紧凑格式（dir、A256GCM、cinashop-table-v1）加密文件名、表、列与约束描述、行数和内容。向 system_log 写入审批摘要意图后才对独立私有 DATABASE_BACKUPS 做 [R2 条件写入](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)，禁止覆盖同名对象及擦除标记。回读版本和密文摘要，复核权限后记完成回执。孤立意图须人工核对，禁止自动重写。审批有效期内须保留日志。
* 恢复先在数据库事务外读取两份密文，验证摘要与版本并进行认证解密。复核权限并取得目标表的 [ACCESS EXCLUSIVE 锁](https://www.postgresql.org/docs/16/explicit-locking.html)后核对表结构和回退副本与当前数据完全一致。按绑定参数替换数据并回读比对，检查约束及受支持自增序列的位置，不调用 setval。替换和审计同事务，失败整体回滚。再次提交已完成审批只核对原回执。
* 此类分卷下载和擦除在原有独立审批基础上必须另加 `format`，值为 `cinashop-table-v1`，下载文件追加 .jwe。审批方须独立验证格式和摘要。原 age 审批不能下载或擦除此类备份，恢复也不接受 age 文件。
* [隔离测试](../test/admin-table-archive-http.test.ts)使用合成 PostgreSQL 数据和模拟对象存储，覆盖权限撤销、密文变化、序列冲突、回执失败、重复提交、导出擦除和组件调用。未绑定线上密钥、存储或实际数据库，未验证托管 PG16 并发竞争。
