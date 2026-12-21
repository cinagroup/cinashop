# 旧后台存储配置读取与历史记录维护

`GET /adminapi/setting/config/storage` 与子路径 `/config` 只允许平台后台 `attachment.view`，不从通用配置权限推导。依据为旧路由清单、`AttachmentController.adminStorage`、`AttachmentService.legacyStorageList` 和 `view/admin-ts/src/api/attachment.ts` 的 `apiAttachmentStorage`。现行页面继续使用 `/config/storage`。旧管理入口同样以 `active` 指示当前运行时绑定。

列表在同一个可重复读只读事务内对未删除历史行计数并按 ID 降序分页，page 从 1 开始，limit 默认 20、最多 100，偏移最多 10000。数据库只计算历史密钥是否存在，不取密钥原文。所有旧配置均为 `runtime_authority=false`。配置子路径没有查询参数，仅返回 R2 类型、名称、绑定名、是否配置与私有标记。configured 表示绑定存在并提供读写方法，没有对桶做网络探测，不能据此确认云端健康或授权。绑定缺失时返回 false，历史记录无法接管运行时。

第 233 批让现代 `/adminapi/config/storage` 与其 `/config` 子路径也使用[同一绑定判断和清单查询](../src/services/system/AttachmentService.ts)，在认证前标记私有且禁止缓存。现代入口保留自己的分页解析。两套接口都只从 SQL 返回历史密钥是否存在的布尔值，列表与总数由同一个只读快照给出。

合成测试见 `test/admin-legacy-storage-http.test.ts`，包括数字菜单、错误路径、分页、敏感字段、绑定缺失、SQL 失败和禁止外联。首次读取接入时，域名、同步、删除和切换后端等操作仍待补。

## 云存储表单与历史域名

[已签入的 setting.js](../audit/pc-base-author-source-binding-20261028.json)第 1042、1054、1066、1078、1090 行分别对应按类型同步、创建表单、按记录切换状态、编辑域名表单和类型配置表单。第 1176 行的 saveType 以 GET 切换存储。旧域名 GET 要返回能提交修改的表单。历史列表的只读域名与当前私有 R2 绑定不能证明修改域名后如何处理存量对象、私有链接、绑定和回滚。[权限计划](../src/migrations/runtimeBusinessPrivilegePlan.ts#L94)允许读取 system_storage，没有配置写权限。第一百五十批按下述范围补入域名表单、域名保存与删除。第一百七十五批增加[历史空间启停](#启停历史空间)。第一百八十三批补入[创建和按类型保存](#登记历史空间)。第一百九十四批接入[历史存储配置表单和保存](#历史存储配置表单和保存)。第二百一十一批接入[恢复平台直传](#恢复平台直传)。第二百三十二批接入[同步云存储列表](#同步云存储列表)。

## 停用的历史云存储记录维护

[已提交的原文快照](../audit/pc-base-author-source-binding-20261028.json)中，`route/admin.php` 第 1874、1876、1880 行指向 SystemStorage 的 getUpdateDomainForm、updateDomain 和 delete。`view/admin/src/api/setting.js` 第 1076–1081 行确认域名表单只传路径 ID。`public/install/crmeb.sql` 第 11498 行起的存储表区分空间域名、CNAME、协议、状态、删除标记及更新时间。第 3896 行起的附件表记录上传类型，缺少空间 ID。以上依据能确认动作与相关列，旧控制器是否调用远端服务、原表单字段及响应细节仍缺证据。

[实际处理器](../src/controllers/api/v1/AdminStorageHistoryController.ts)使用前缀 `/adminapi/setting/config/storage`。只接受平台身份与规范的正整数 ID，拒绝查询参数和主体覆盖。平台总管理员或同时具有 `attachment.manage` 和 `storage_domain.manage` 的管理员可以进行域名维护。删除还需 `storage_delete.manage`。三个入口均禁止缓存，旧数字菜单不提供两项专用授权。

| 方法与后缀 | 请求和结果 |
| --- | --- |
| GET `/domain/:id` | 在只读快照内预填空间名称、类型、协议和域名。表单给出 POST 目标、版本及请求编号。有删除权时另给出删除目标和只适用于该次删除的强 ETag。 |
| POST `/domain/:id` | 只接受 UTF-8 JSON 的 domain、revision、request_id。新域名为不带协议、端口、路径的小写 ASCII 主机名，最长 100 字符。拒绝重复、无变化和越权改列。只更新 domain 和 update_time。 |
| DELETE `/:id` | 无正文。使用表单给出的 If-Match、Idempotency-Key。更新 is_delete 和 update_time，保留历史行及原有字段，目录与表单均不再展示。 |

[业务服务](../src/services/admin/AdminStorageHistory.ts)只维护停用且未删除的七牛、OSS、COS 历史空间。由于附件缺少空间外键，发现相同上传类型的附件时不能证明其归属，保守拒绝该类型全部记录的维护。不会改写已有链接、迁移或删除云端对象、发布 DNS 配置、切换 R2，也不会返回密钥。表单签名区分操作并绑定管理员会话和行版本。提交在管理员写事务内锁行，审计后检查引用、非目标列、权限和期限，失败整体回滚。相同请求号仅能重放相同操作和结果版本。成功回执包含 id、request_id、replayed、deleted 和 runtime_authority，后者始终为 false。

[迁移清单](../scripts/data-migration/manifest.ts#L196)将旧空间保留用于审计。为保留更正前的值，操作日志加密记录原始域名与原更新时刻，原删除标记固定为 0。密文绑定管理员、记录、动作与请求号，普通日志不显示旧域名。内部还原函数 `readPriorStorageFields` 需要写入当时的 APP_KEY 和对应日志上下文。未向 HTTP 开放还原接口。若原密钥或日志被清理，不能只凭现表恢复旧值。最大编号搭配 100 字节主机名的回执刚好占满 [255 字符](../migrations/0006a_embedded_schema_parity.sql#L262)，已用合成数据验证不会截断。

[管理端 API](../../view/admin-ts/src/api/storageHistory.ts)校验操作地址和回执，删除前要求确认空间名。本次交付调用模块，现有素材库页面仍展示私有绑定。[合成联调](../test/admin-storage-history-http.test.ts)通过 Hono 和隔离数据库验证实际客户端、权限、过期版本、重复提交、触发器干扰及无外联。默认运行角色没有历史记录写权，权限不足返回 503。仅在隔离角色中验证列级写入，未改运行权限。启用前仍需验证 PG16 并发和写入角色，尤其是历史附件导入不能与维护并发。

## 启停历史空间

[路由清单](../audit/legacy-route-authority.json#L11743)第 1882 行的 PUT `/adminapi/setting/config/storage/status/:id` 指向 SystemStorage/status。[已签入的旧源码](../audit/pc-base-author-source-binding-20261028.json)中 setting.js 第 1064–1069 行的 storageStatusApi(id) 不传正文，安装表第 11508 行定义单独的 status 字段。第 1860 行的选择上传方式另指向 uploadType。未取得 status 的旧方法体及完整响应。以下按已有域名编辑、删除和列表实际使用的 0 与 1 处理，旧调用需补确认头。

- [素材中心](../../view/admin-ts/src/pages/system/AttachmentLibrary.vue)的[管理历史存储空间](../../view/admin-ts/src/components/StorageStatus.vue)仅在操作人主动展开时加载。[客户端](../../view/admin-ts/src/api/storageStatus.ts)使用原列表 GET 加 `prepare_status=1` 和可选 page。平台普通管理员须同时有素材管理权和直接授予的 `storage_status.manage`。域名、删除和数字菜单均不授予此操作。每页 20 条，页码范围 1 至 501。只返回未删除的七牛、OSS 和 COS 记录，包括编号、类型、名称、当前状态、目标状态与操作凭证。blocked 为 null 或四个不可操作原因之一，分别为 references、missing_domain、duplicate_domain、active_peer。页面显示具体原因，写入时再次核对。原普通分页调用不变。
- [处理器](../src/controllers/api/v1/AdminStorageHistoryController.ts)只接受空正文、无查询的 PUT。用户复述空间名称后，客户端用强 If-Match 传入版本，Idempotency-Key 传入 UUIDv4，X-Admin-Confirmed 取 `storage-status:记录编号:目标状态`。凭证绑定管理员、会话、操作、记录版本和目标。提供商密钥等字段仅在 SQL 内参与行摘要，不下发。会话变化丢弃迟到结果，操作失败先刷新核对。
- [事务](../src/services/admin/AdminStorageHistory.ts)复核管理员权限，锁住已有同类型记录并阻止附件引用在检查期间变化。存在同类型附件时不允许修改。启用要求域名有效且没有同域名的其他未删除记录，同类型其他空间须全部停用。不会自动关闭其他空间。启用后拒绝编辑域名及删除，停用后允许重新申请原有表单。两种操作都只写 status 和 update_time。回执包含 id、status、request_id、replayed 及 runtime_authority=false。
- 操作日志保存原状态、目标、原更新时间及结果签名。相同请求重放须与当前行和审计记录一致，不能因重试再次反转状态。版本过期、审计失败、权限撤销或行内容被触发器干扰时整体回滚。没有切换存储后端、读写远端对象或修改数据库授权。默认运行角色仍缺少历史表写权，此时返回 503。隔离角色只对 system_storage 的 status、update_time 两列取得写权。独立历史数据导入必须与维护错开，行锁不能阻止外部导入新空间。
- [合成测试](../test/admin-storage-status-http.test.ts)覆盖真实后台路由、表单与状态互斥、权限和级别、幂等、数据库列权限及素材中心组件经 Axios 读写。没有验证托管 PG16 上的并发锁行为。

## 登记历史空间

[签入路由](../audit/legacy-route-authority.json)第 1864 和 1878 行明确为获取创建表单和保存云存储数据。[原 setting.js](../audit/pc-base-author-source-binding-20261028.json)第 1052 至 1057 行按类型发起无正文 GET。未取得旧 PHP 保存方法、字段规则或远端建桶响应。[迁移清单](../scripts/data-migration/manifest.ts#L196)指定旧空间用于审计。依据[历史空间表](../src/models/schema/attachment.ts#L81)、已有列表和启停合同，允许补登记原空间的名称、地域、ACL、域名、CNAME 和协议。只写本地历史清单，不申请云账号、不在云端创建空间或设置访问策略。

- [表单与提交](../src/controllers/api/v1/AdminStorageCreationController.ts)限平台管理员，除超级管理员外同时要求 `attachment.manage` 和 `storage_create.manage`。事业部、数字菜单继承、租户覆盖、非规范路径和查询参数均拒绝。固定的 POST `/adminapi/setting/config/storage/config` 单独匹配历史配置操作，空间登记权限不能提交此路径。
- GET `/adminapi/setting/config/storage/create/:type` 只接受七牛 2、OSS 3、COS 4。只读事务检查清单与引用，返回九项规则、提交地址、方法和 `runtime_authority=false`。表单签名绑定当前会话、类型、清单版本、随机请求编号和不超过十分钟的有效期。清单上限为一万条。已导入的访问密钥留在数据库内。
- POST `/adminapi/setting/config/storage/:type` 提交 UTF-8 JSON，包含 `name,region,acl,domain,cname,is_ssl,request_id,revision,expires_at`。名称为 3 至 63 位小写字母、数字或中间短横线。地域为 1 至 63 位字母数字或非首位的下划线或短横线。原权限为 private 或 public-read，原协议为 0 或 1，域名用小写主机名，CNAME 可以为空。拒绝附带密钥和状态。新记录密钥为空、未删除且停用，由已有列表查询。启用需要独立权限。
- [事务](../src/services/admin/AdminStorageCreation.ts)锁定管理授权、空间和附件，检查同类型附件、同类型重名及跨类型域名或 CNAME 冲突，包含已删除的历史空间。签名回执绑定实际表单和新行版本。回查日志、目标行及其他清单行，若有干扰则整体回滚。相同请求只有原会话、原参数、未改动的结果才能重放。运行角色若无表锁或写入权限返回 503。本批未改数据库角色或授权清单。
- [素材中心](../../view/admin-ts/src/pages/system/AttachmentLibrary.vue)提供[登记表单](../../view/admin-ts/src/components/StorageCreation.vue)。[调用模块](../../view/admin-ts/src/api/storageCreation.ts)限定目标地址和凭据字段，失败未确认时保留原提交，不自动生成新编号。[合成测试](../test/admin-storage-creation-http.test.ts)从组件、Axios 到后台处理器和隔离数据库核对重试、换号、未授权、冲突、触发器干扰、数据库权限和无外联。未验证 PG16 多连接锁争用和正式运行账号的写权限。

## 历史存储配置表单和保存

[路由快照](../audit/legacy-route-authority.json)第 1866、1870 行指向 getConfigForm、saveConfig。[签入的安装表与原调用端](../audit/pc-base-author-source-binding-20261028.json)中 setting.js 第 1090 行按类型读取配置表单，crmeb.sql 第 8057 行列出存储类型，第 8384–8387 行确认分类。旧提交体及响应未取得。当前保存限定在历史配置中可由现有空间记录核实的三个字段。旧客户端须适配。

| 类型 | 平台分类 | 域名、空间名、地域的配置字段 | 安装表行号 |
| --- | --- | --- | --- |
| 2 七牛 | 33 | qiniu_uploadUrl、qiniu_storage_name、qiniu_storage_region | 8088、8091、8092 |
| 3 阿里云 OSS | 32 | uploadUrl、storage_name、storage_region | 8058、8061、8067 |
| 4 腾讯云 COS | 34 | tengxun_uploadUrl、tengxun_storage_name、tengxun_storage_region | 8093、8096、8097 |

* [后台入口](../src/controllers/api/v1/AdminStorageProfileController.ts)仅允许平台账号。普通管理员同时需要 `attachment.manage` 和 `storage_profile.manage`，数字菜单、配置管理和空间登记权限不能代授。GET `/adminapi/setting/config/storage/form/:type` 要求类型为 2、3、4，无查询参数。返回当前三项值、可选空间、POST 地址、请求号、期限及会话绑定签名，最长有效十分钟。现用 R2 绑定仍由原 GET config 展示。
* [素材中心](../../view/admin-ts/src/components/StorageProfile.vue)从已登记且停用的私有 HTTPS 空间中选择一项，复述空间名后才发出请求。[提交模块](../../view/admin-ts/src/api/storageProfile.ts)向固定 POST `/adminapi/setting/config/storage/config` 提交最多 1024 字节的 JSON，只有 type、id、request_id、expires_at 和 revision。X-Admin-Confirmed 由 storage-profile、类型、空间 ID、请求号以冒号连接。服务端按空间 ID 取值，不接受自定键值、凭据或切换指令。
* [事务](../src/services/admin/AdminStorageProfile.ts)核对平台分类、字段唯一性和版本、原上传类型、可选清单与附件引用。活动类型、同类型启用空间、同类型附件、无候选或超过一百个候选、版本变化、无变化提交等均拒绝。只更新所选分类的三项配置值，回读校验并在同一事务内保存不含配置值的审计摘要。提交后仅清理对应三个缓存键。若返回 pending，可用有效期内的原请求核对回执并重试缓存清理。
* [合成测试](../test/admin-storage-profile-http.test.ts)核对安装表、三个分类的实际行变化、授权隔离、跨会话提交、旧版本、引用冲突、日志失败回滚、缓存失败恢复和组件经 Axios 调用。未连接云存储或实际数据库。此操作不读写密钥、不改 upload_type、不改 R2 绑定，不证明云端空间已可用。

## 恢复平台直传

[旧安装表和调用端](../audit/pc-base-author-source-binding-20261028.json)中安装表第 8057 行定义平台分类 31 的 `upload_type` 单选配置。1 为本地，2 至 7 为不同云服务商。旧路由第 1860 行及 setting.js 第 1176 行确认 GET `/adminapi/setting/config/storage/save_type/:type`。当前[上传接口](../src/controllers/system/AttachmentController.ts)约定直传为 1，实际对象存储类型为 8。该接口仅支持恢复 1，拒绝通过此入口启用外部云服务商。确认后写入平台配置并解除旧类型对[历史配置编辑](../src/services/admin/AdminStorageProfile.ts)的限制，存量文件和 R2 绑定保持原样。

* [素材中心](../../view/admin-ts/src/components/DirectStorage.vue)要求核对并输入原服务商名称。[请求](../../view/admin-ts/src/api/directStorage.ts)携带 UUID v4 请求编号 `Idempotency-Key`。同源预览时 `X-Admin-Confirmed` 为 `storage-type:1:preview:<请求编号>`。提交时将 preview 替换为 `<原类型>:<截止秒>` 并附相同内容的 `X-Storage-Review`，`If-Match` 携带双引号包裹的版本。请求限原管理员会话，最长五分钟。
* [入口](../src/controllers/api/v1/AdminDirectStorageController.ts)拒绝预取、导航、查询串、HEAD、正文和跨租户覆盖。总部非超级管理员同时需要 `attachment.manage`、`storage_profile.manage` 和 `storage_type.manage`。数字菜单不能授予该切换权限。需要 R2 与配置缓存绑定。
* [事务](../src/services/admin/AdminDirectStorage.ts)要求分类、启用状态和原值有效，且仅有一条同名平台配置。活动历史空间及非 R2 附件均会阻止切换。只修改该配置的 value，保留原有数字或 JSON 字符串表示，复核版本与元数据，审计异常则回滚。相同请求仅核对原回执，提交后单独清理 `cfg_upload_type`。缓存故障会返回 pending，可在时限内重试。
* [合成测试](../test/admin-direct-storage-http.test.ts)覆盖配置隔离、审批权限、旧版本、重复提交、引用冲突、审计回滚和页面重试。未验证旧 PHP 完整响应、启用外部存储或原生多连接并发，未操作任何真实对象。

## 三个云平台的空间清单

[签入的路由和客户端](../audit/pc-base-author-source-binding-20261028.json)的 route/admin.php 第 1872 行把 `PUT config/storage/synch/:type` 标为同步云存储列表，setting.js 第 1040 至 1045 行按类型调用，不附正文。安装 SQL 第 11498 至 11513 行对应 `system_storage` 的名称、地域和类型等列。第 231 批实现以下独立清单读取。当前对象存储仍由 R2 绑定决定。

| 类型 | 只读请求 | 来源与取值 |
| --- | --- | --- |
| 2 七牛 | [空间详情列表](../src/services/system/QiniuBucketList.ts) | 官方 Go SDK 的[请求](https://github.com/qiniu/go-sdk/blob/master/storagev2/apis/api_get_bucket_infos.go)、[响应](https://github.com/qiniu/go-sdk/blob/master/storagev2/apis/get_bucket_infos/api.go)和[签名](https://github.com/qiniu/go-sdk/blob/master/auth/credentials.go)。按全部地域无正文 POST，读取 name 与 info.region。 |
| 3 OSS | [GetService](../src/services/system/OssBucketList.ts) | [空间清单](https://www.alibabacloud.com/help/en/oss/developer-reference/listbuckets)和 [V4 签名](https://www.alibabacloud.com/help/en/oss/developer-reference/recommend-to-use-signature-version-4)。GET 根路径，不限定资源组和前缀。读取 Name、Location，另有 Region 时交叉核对。拒绝截断。 |
| 4 COS | [GET Service](../src/services/system/CosBucketList.ts) | [空间清单](https://cloud.tencent.com/document/product/436/8291)与[签名](https://cloud.tencent.com/document/product/436/7778)。按 NextMarker 续查，逐页核对 Owner、空间名 APPID 和游标连续性，读取 Name 和 Location。 |

固定 HTTPS 主机，禁止重定向。清单最多 1000 个空间。单次响应最多 512 KiB，严格 UTF-8。七牛拒绝重复 JSON 键。OSS 与 COS 共用[受限 XML 读取](../src/services/system/BucketListXml.ts)，拒绝 DTD、任意指令和歧义字段。列表不证明对象访问权限、公开域名、HTTPS 配置和空间内的文件清单。任何错误均不透传上游响应和签名内容。仅验证了[七牛](../test/qiniu-bucket-list.test.ts)、[OSS](../test/oss-bucket-list.test.ts)、[COS](../test/cos-bucket-list.test.ts)的注入式合成响应及签名，未对真实账号联调。

## 同步云存储列表

第 232 批接入 [PUT /adminapi/setting/config/storage/synch/:type](../src/controllers/api/v1/AdminStorageInventoryController.ts)。沿用上节路由、类型和无正文请求。原 JS 只传类型，需改用[附件库核对组件](../../view/admin-ts/src/components/StorageInventory.vue)与[请求方法](../../view/admin-ts/src/api/storageInventory.ts)提供确认头。没有证据说明原实现如何合并冲突，采用只追加策略，拒绝覆盖与删除。

* 必须为平台管理员。非超级管理员同时需要附件管理及单独的 `storage_sync.manage`。数字菜单不获得同步权限。类型 2、3、4 依次使用部署绑定的 `QINIU_`、`OSS_`、`COS_` 前缀及 `INVENTORY_ACCESS_KEY` 和 `INVENTORY_SECRET_KEY` 后缀。只需提供对应平台的清单读取凭据，不读取历史密钥。绑定缺失、空清单、重复名称、上游超时或响应不完整均停止。
* 第一次请求发送 UUID v4 的 `Idempotency-Key` 和 `X-Admin-Confirmed` 值 `storage-sync:<type>:preview:<uuid>`。核对名称和地域后复用操作号，将 preview 换成 revision，另传双引号围住的 `If-Match`。签名绑定平台、凭据、会话、操作号及本地和远端清单，最多有效五分钟。确认时重查云端。请求不含查询、正文或操作者字段。
* [事务](../src/services/admin/AdminStorageInventory.ts)复核权限、锁定空间和附件、拒绝同类型附件引用与同名歧义。相同名称、地域的停用未删无密钥记录保留。新增行停用，ACL 未知，密钥和域名留空。写后核对新旧记录与日志，不一致即回滚。原确认重试只在会话、清单和回执仍一致时返回原数量，无需再次请求云端。R2 绑定和对象均不变。
* [隔离测试](../test/admin-storage-inventory-http.test.ts)使用合成云端响应和内存 PostgreSQL，包含授权撤销、引用冲突、写后核验、日志回滚、回执丢失与切换登录。未使用真实账号。

### 只读运行角色登记停用空间

[现行运行权限清单](../src/migrations/runtimeBusinessPrivilegePlan.ts)只授予历史空间表读取权。第 234 批新增[可选安装 SQL](../src/migrations/adminStorageInventory.ts)与[运行时检查](../src/services/admin/AdminStorageInventoryWriter.ts)。代码阶段未安装至任何真实库，未修改权限清单。默认角色如未配置此函数，预览和确认均返回 503，不请求云端。已存在且可验证的回执不需要写权限。

* 函数限定在独立模式，需由专用 NOLOGIN 角色在一个事务中建立并收回 PUBLIC 权限。所有者读取空间、附件，具备空间 INSERT、空间序列 USAGE 和取得表锁所需的整表 UPDATE。运行角色不继承所有者，空间表仍只读，仅需额外的模式 USAGE 和指定函数 EXECUTE。拥有既有完整空间登记权限的独立写入角色继续直接写入。
* 运行时核对签名、函数原文、固定搜索路径、所有者及授权。函数要求当前事务已经锁定管理员、角色和附件，检查空间表、同名记录、附件归属和数量上限。仅接受指定云平台的名称与地域，域名、密钥、启用状态等均由函数固定。应用在同一事务中核对回写、权限和审计。
* [合成角色测试](../test/admin-storage-inventory-http.test.ts)包含直接写入拒绝、授予 PUBLIC 执行、所有者多余权限、运行角色列写权、搜索路径和执行身份变化，并验证审计失败回滚。不涉及真实账号或原生多连接争用。
