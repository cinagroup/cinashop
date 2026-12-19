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
