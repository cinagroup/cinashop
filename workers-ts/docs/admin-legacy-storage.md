# 旧后台存储配置读取与历史记录维护

`GET /adminapi/setting/config/storage` 与子路径 `/config` 只允许平台后台 `attachment.view`，不从通用配置权限推导。依据为旧路由清单、`AttachmentController.adminStorage`、`AttachmentService.legacyStorageList` 和 `view/admin-ts/src/api/attachment.ts` 的 `apiAttachmentStorage`。现行页面继续使用 `/config/storage`。旧管理入口同样以 `active` 指示当前运行时绑定。

列表在同一个可重复读只读事务内对未删除历史行计数并按 ID 降序分页，page 从 1 开始，limit 默认 20、最多 100，偏移最多 10000。数据库只计算历史密钥是否存在，不取密钥原文。所有旧配置均为 `runtime_authority=false`。配置子路径没有查询参数，仅返回 R2 类型、名称、绑定名、是否配置与私有标记。configured 表示绑定存在并提供读写方法，没有对桶做网络探测，不能据此确认云端健康或授权。绑定缺失时返回 false，历史记录无法接管运行时。

合成测试见 `test/admin-legacy-storage-http.test.ts`，包括数字菜单、错误路径、分页、敏感字段、绑定缺失、SQL 失败和禁止外联。首次读取接入时，域名、同步、删除和切换后端等操作仍待补。

## 云存储表单与历史域名

[已签入的 setting.js](../audit/pc-base-author-source-binding-20261028.json)第 1042、1054、1066、1078、1090 行分别对应按类型同步、创建表单、按记录切换状态、编辑域名表单和类型配置表单。第 1176 行的 saveType 以 GET 切换存储。旧域名 GET 要返回能提交修改的表单。历史列表的只读域名与当前私有 R2 绑定不能证明修改域名后如何处理存量对象、私有链接、绑定和回滚。[权限计划](../src/migrations/runtimeBusinessPrivilegePlan.ts#L94)允许读取 system_storage，没有配置写权限。第一百五十批按下述范围补入域名表单、域名保存与删除。创建、类型表单、配置保存、同步、状态和后端切换共七项仍待补。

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
