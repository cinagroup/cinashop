# 企微客户群发和客户群群发历史详情

[旧路由快照](../audit/legacy-route-authority.json)登记了 GroupTemplate 的两项读取。[页面能力记录](../scripts/admin-work-frontend-parity-audit.ts#L135)、[导入清单](../scripts/data-migration/manifest.ts#L803)和[现有群发目录](../src/services/work/EnterpriseWechatCatalogService.ts#L1323)给出任务类型、列表、筛选和预览依据。

| Admin GET | 本地表 work_group_template | 对应列表 |
| --- | --- | --- |
| `/adminapi/work/group_template/:id` | 客户群发，type 为 0 | `/adminapi/work/group_template?type=0` |
| `/adminapi/work/group_template_chat/:id` | 客户群群发，type 为 1 | `/adminapi/work/group_template_chat` |

[处理器](../src/controllers/api/v1/AdminLegacyWorkTemplateHistoryController.ts)只接收规范正整数本地 ID，不接收查询参数。不存在或任务类型不符均为业务 404。[历史授权](../src/services/admin/AdminLegacyWorkHistoryRead.ts)要求平台范围，非超级管理员须显式持有 work_history.view 并有 enterprise_wechat.view，后者可由目录管理权继承。仅有旧数字菜单或目录权限无法打开详情。读操作在同一只读快照内核验角色和会话期限，响应禁止缓存。

返回本地任务名称、类型、调度和时间、筛选及失败标志。员工、包含和排除的标签以及失败收件人各自按 JSON 数组或逗号分隔项计数，保留重复，空值为 0。无法解析的数组、空条目和超过 64 KiB 的输入返回 null，不能把导入异常当作无人接收。普通正文预览按 Unicode 码点截取 180 个，另给截断和隐藏标志。结构化内容、链接、疑似令牌及长数字不作预览。此规则只用于限制展示，不能证明任意自由文本已匿名。外部 ID 列表、失败原文和时间条件原文不返回。

[合成 HTTP 测试](../test/admin-legacy-work-template-history-http.test.ts)覆盖按类型隔离、权限撤销、归档异常、无外发、数据不变和原有不可用写路径。这里没有恢复旧编辑器或发布权限。[默认运行角色](../src/migrations/runtimeBusinessPrivilegePlan.ts)不含群发任务和关联表的读取权。下方四项明细需要独立核验。

## 按群主选择客户群

清单第 165 行的 GET `/adminapi/work/group_template_chat/getOwnerChatList` 对应[群群发创建页](../scripts/admin-work-frontend-parity-audit.ts#L155)的群主和群聊选择。固定路径优先于模板编号。此处提供[本地历史查询](../src/services/admin/AdminLegacyWorkOwnerChats.ts)，不证明实时群状态，也不签发发送权限。

- 沿用平台 work_history.view 与 enterprise_wechat.view 两项授权、限时只读快照、期限复查和禁止缓存。平台企业配置必须唯一有效。仅核对企业标识，既不查询应用密钥也不调用远端。成员或群目录已切换到新来源、已有当前投影、成员别名或群同步记录时拒绝历史回退。
- 群主为启用且状态为 1 的成员，同一企业的群 owner 必须精确匹配其唯一 userid。企业内重复群标识、空标识、越界状态和负人数排除。可按本地成员主键 owner_id 和导入的原始 status 0 至 255 筛选。找不到可用群主返回 404。有效成员没有群时是空列表。
- 按更新时间、群记录主键降序。page 默认 1、limit 默认 20 上限 100，偏移至多 10000。返回范围内群数 count、去重群主数 owner_count、分页和 list。每项含本地群及成员编号、过滤过的群名、历史人数、状态及更新时间。不传企业号、外部员工或群标识、负责人资料、公告和管理员列表。
- [合成 HTTP 回归](../test/admin-legacy-work-owner-chats-http.test.ts)核验静态路径、数字菜单隔离、撤权、企业与群标识冲突、来源变化、无写入和缺表错误。发送和群发投递结果仍各自待核。

## 员工任务和收件记录

[路由第 157 至 163 行](../audit/legacy-route-authority.json#L4741)与[旧详情页记录](../scripts/admin-work-frontend-parity-audit.ts#L139)分别要求按员工和客户、群主和群聊查看发送与失败明细。四项均为后台 GET，沿用上方双权限、平台限制、禁止缓存和只读会话。没有逐字段旧响应样本，以下采用[已导入字段](../migrations/0076_enterprise_wechat.sql#L182)和本地主键。

| 路径 | 类型 | 记录来源 | 对象 |
| --- | --- | --- | --- |
| /adminapi/work/group_template/memberList/:id | 0 | work_group_msg_task | member_id |
| /adminapi/work/group_template/clientList/:id | 0 | work_group_msg_send_result | member_id、client_id |
| /adminapi/work/group_template_chat/groupChatOwnerList/:id | 1 | work_group_msg_task | member_id |
| /adminapi/work/group_template_chat/groupChatList/:id | 1 | work_group_msg_send_result | member_id、group_id |

- [查询](../src/services/admin/AdminLegacyWorkDeliveries.ts)只接收本地模板正整数编号和可选的 status（0 至 255）、page、limit。默认第 1 页、每页 20，上限 100，最大偏移 10000。重复、非法和未知参数拒绝。响应含 list、count、page、limit、历史来源和远端写入限制。按发送时间、记录主键倒序，保留原始状态、创建和发送时间，收件结果另有更新时间。状态没有跨表翻译。仅返回本地编号，不输出成员姓名、企业或远端标识。
- 按 work_group_msg_relation 定位消息。重复关系不重复计算，任务尝试和收件结果各按实际行保留。模板类型错误、缺少关系或发送员工、消息跨模板、企业不明、当前目录生效或标识歧义均拒绝。收件人与任务须属于同一消息、同一员工。客户不得删除，群主须匹配。历史任务允许已停用但身份仍唯一的员工。校验全部记录后才按状态分页。有效任务尚无结果时允许结果列表为空。
- [权限检查](../src/migrations/adminWorkDailyReader.ts)须独立指定 ADMIN_WORK_DELIVERY_READER，验证任务、关系两表的列类型、键、所有者及直接只读授权。每日统计选项不包含这两张表。缺权限或缺表返回 503。未改默认权限，未实施真实授权，目标 PG16 验收另行进行。
- [HTTP 测试](../test/admin-legacy-work-deliveries-http.test.ts)在隔离合成库检查实际路由、权限、重复关联、筛选外异常、身份歧义、撤权和无外发。[审计测试](../test/admin-work-daily-reader.test.ts)检查角色范围、宽泛授权、列变化和错误唯一约束。

## 删除未发送的客户群群发模板

[路由第 199 行](../audit/legacy-route-authority.json#L4947)为 GroupTemplate 的客户群群发资源，包含 DELETE `/adminapi/work/group_template_chat/:id`。[安装 SQL 快照](../audit/product-unit-author-source-binding-20261026.json)第 270–285 行说明 type=1 是客户群群发，send_type 的 0、1、2 分别表示未发送、已发送和正在发送。template_type 的 0、1 分别是立即和定时发送。work_group_msg_relation.template_id 保存群发模板主键。没有旧删除方法体或完整回包样本，以下是当前本地历史记录的删除约定。

- [管理端群发历史](../../view/admin-ts/src/pages/operations/EnterpriseWechat.vue)在桌面与移动端均可核对未发送的本地模板。预览模式不提供操作。[请求端](../../view/admin-ts/src/api/workChatTemplateDelete.ts)先向同源 GET 详情发送 `X-Admin-Confirmed: review-chat-template:编号`，核对名称、编号、类型、发送计划和更新时间，取得 ETag。确认后向同一路径发送空正文 DELETE，携带 `If-Match`、UUIDv4 格式的 `Idempotency-Key` 和 `X-Admin-Confirmed: delete-chat-template:编号`。页面离开、会话替换、行已刷新或回执不匹配时不发布成功结果。
- [处理器](../src/controllers/api/v1/AdminLegacyWorkTemplateHistoryController.ts)沿用平台管理员登录。普通角色须有 enterprise_wechat.manage，另需 work_history.view 和独立的 work_chat_template_delete.manage。数字菜单无法授予删除权。当前群或成员目录已标为 verified 时不提供此本地操作。原有无确认头的请求仍不支持远端撤销。此操作不会联系企业微信、撤回消息、取消外部排期或处理 type=0 的客户群发。启用前需确认历史库没有外部任务执行者。
- [删除事务](../src/services/admin/AdminWorkChatTemplateDelete.ts)把管理员、会话、编号以及包含隐藏字段的完整行版本绑定到 ETag。只允许未发送、无失败信息、未关联投递的 type=1 模板。立即发送的历史记录要求计划时间为 0，定时发送要求执行时仍未到期。拒绝无效类型和失败记录。写操作再次比对行版本，删除、校验、回执及权限复查在同一事务完成。成功返回 id、type、request_id、replayed。原请求同会话重放不会重复删除，编号已复用或请求冲突时拒绝。审计记录不含内容及收件人。
- 新增[可选外键前置 SQL](../scripts/admin-work-chat-template-reference.sql)，不自动执行。必须在导入完成后由所有者安装，存在孤立关系时停止。受限外键保护并发插入的消息关系。[权限审计](../src/migrations/adminWorkChatDelete.ts)要求同时选择 ADMIN_WORK_DELIVERY_READER 和 ADMIN_WORK_CHAT_DELETE，限当前管理端登录，验证模板表结构、直接 DELETE 授权及不可级联的引用约束。默认运行角色仍只读，本次没有执行任何真实授权。
- [合成测试](../test/admin-work-chat-delete-http.test.ts)覆盖角色、菜单、版本冲突、发送状态、关联引用、缺失外键、回执失败回滚、重放以及 Axios 客户端。没有验证真实多连接并发或企业微信远端行为。

## 提醒成员完成群发

[旧路由第 167 行](../audit/legacy-route-authority.json#L4786)将 POST `/adminapi/work/group_template/sendMessage` 指向 GroupTemplate/sendMessage。[归档路由](../audit/bargain-records-source-binding-20261027.json)标注“提醒发送”，[页面调查](../scripts/admin-work-frontend-parity-audit.ts#L136)覆盖客户和客户群。未取得旧方法体及请求和响应样本。下列为当前管理端显式确认协议，不声称兼容未验证的旧请求体。只提醒员工，不创建群发、不代替员工向客户发送消息。

- [管理端](../../view/admin-ts/src/api/workGroupReminder.ts)按类型读取本地模板详情，带 X-Admin-Confirmed 值 `review-work-reminder:类型:模板编号`。普通详情没有提醒数据。额外的 reminder 含 issued_at、revision 和 choices。每个仍有待发送成员的消息只返回首条本地任务编号 task_id、待发送人数 pending 和总人数 members。多条消息时必须选择一条，再确认人数。
- POST 仅接受 JSON 整数 id、type、task_id、issued_at。类型 0 为客户，1 为客户群。If-Match 传带双引号的 revision，Idempotency-Key 传小写 UUID v4，X-Admin-Confirmed 为 `remind-group:类型:模板编号:任务编号:请求号`。成功回传 id、type、task_id、request_id、replayed、reminded。客户端不接触企业标识、消息标识、员工标识或凭据。
- [范围检查](../src/services/admin/AdminWorkReminderScope.ts)要求平台身份，非超级管理员须同时有 work_history.view、enterprise_wechat.manage、work_group_reminder.manage。数字菜单不能授予提醒权。默认关闭。须将 WECHAT_WORK_GROUP_REMINDER_CORP_ID 绑定到核验过的历史企业，WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY 为 verified，并具备独立客户联系密钥。沿用对应历史读取前提、[投递表只读权限](../src/migrations/adminWorkDailyReader.ts)和平台权限写事务的授权及日志权限。未增加默认数据库授权。
- 仅接受 send_type 为 1 的模板，最多 32 条消息、2000 项任务。按消息去重，拒绝跨模板关联及不唯一、停用或跨企业成员。按[安装 SQL](../audit/product-unit-author-source-binding-20261026.json)核对员工任务 0 未发送、2 已发送。版本绑定会话、企业、凭据、模板和任务，确认期限五分钟。服务端按[群发成员任务接口](https://s.apifox.cn/apidoc/docs-site/406014/api-10061654)逐页核对完整员工集合和状态，不一致就终止。
- [提醒写入](../src/services/admin/AdminWorkReminder.ts)在管理员写锁内复查权限、版本、额度及请求号，将意图提交到 system_log 后才调用[提醒接口](https://s.apifox.cn/apidoc/docs-site/406014/api-53308121)。同一企业同一消息跨管理员在滚动 24 小时最多三次。网络调用期间不持有数据库事务，远端状态仍可能在核对后变化。成功回执另行提交。相同请求可回放已确认结果，缺失回执或结果不明时返回 409 并阻止该消息再次提醒，须人工核对。保留意图及回执是防重前提。额度耗尽返回 429，历史目录不可信返回 404，缺少显式企业配置或远端读取失败返回 503。
- [合成测试](../test/admin-work-group-reminder-http.test.ts)使用隔离数据库和模拟企微传输，覆盖两种对象、换号、取消确认、撤权、重复请求、在途请求、分页不完整、超额和回执丢失。未使用真实凭据或发出外部提醒。

## 创建客户群群发任务

路由快照第 199 行将 POST `/adminapi/work/group_template_chat` 指向 GroupTemplate。[旧页面调查](../scripts/admin-work-frontend-parity-audit.ts#L155)有群主、群聊、消息与时间选择。没有完整旧方法体及回包样本。[当前表单](../../view/admin-ts/src/pages/operations/WorkChatCreate.vue)支持单群主、显式选群的即时文本任务。定时、媒体附件、跨群主拆单和个人客户群发不在此协议中。`POST /adminapi/work/group_template` 沿用原有不可用处理。

[群发请求示例](https://s.apifox.cn/apidoc/docs-site/406014/api-10061297)和 [SDK 字段说明](https://grep.cpanauthors.org/source/QQ-weixin-work/lib/QQ/weixin/work/externalcontact.pm?offset=540&q=JSON)用于核对外部请求和回执。指定群列表涉及终端支持，必须另行核验。未连接真实企业或部署迁移。

* 默认关闭。单独安装[不可变记录表](../src/migrations/adminWorkChatCreate.ts)并具备相应访问权后，`WECHAT_WORK_CHAT_CREATE_CORP_ID` 须等于唯一平台配置 `wechat_work_corpid`，且有外部联系人应用凭据。`WECHAT_WORK_CHAT_EXPLICIT_LIST`、`WECHAT_WORK_DIRECTORY_FULL_VISIBILITY`、`WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY`、`WECHAT_WORK_GROUP_CHAT_CURRENT_AUTHORITY` 和 `WECHAT_WORK_MEMBER_CURRENT_AUTHORITY` 均须为 `verified`。历史群聊查询不能给新任务授权。
* 仅限平台管理员。非超级管理员同时需要 `work_chat_template_create.manage`、`enterprise_wechat.manage` 和 `work_history.view`。普通 GET 仍读取历史。同路径 GET 带 `X-Admin-Confirmed` 值 `review-work-chat` 才签发当前目录选项。群和群主必须满足完整性及在职状态，排除同名歧义、无效标签和不完整记录。超过 1000 条拒绝签发，不返回截断目录。
* [POST](../src/controllers/api/v1/AdminLegacyWorkDirectoryController.ts) 严格接收 name、content、groups 和 issued_at。名称限 100 且需可安全展示，正文限 4000 UTF-8 字节，1 至 10 个群必须同属一名群主。确认头为 `create-work-chat:请求号`，请求号沿用 `Idempotency-Key` 的 UUID，`If-Match` 绑定签名版本。新提交限五分钟。写入前逐群从企微读取完整群资料，检查群主、群名、创建时间、状态、成员数与外部联系人。群成员在企微确认前仍可能变化，不保证固定个人名单。
* [提交服务](../src/services/admin/AdminWorkChatCreate.ts)先在事务内保存 type=1、client_type=1、template_type=0、send_type=2 的模板及核准记录。提交后才调用一次 `add_msg_template`。确认 msgid、无失败项并回读唯一待处理群主任务后，在另一事务保存模板关系、待办、审计和回执。send_type=1 仅表示任务已下发，群主仍需确认发送。未写入客户群送达明细。
* 相同会话和目录版本下原请求号可复用成功回执，同号改内容拒绝。24 小时内完全相同的群主、群集合和正文禁止再次创建。失去权限、超时、部分失败、任务不匹配或回执写入失败后，已有核准记录保留，未确认记录阻止继续创建，需人工核对。不会自动重发或尝试全群发送。
* [合成 HTTP 测试](../test/admin-work-chat-create-http.test.ts)使用隔离数据库和模拟企微传输，覆盖确认、权限撤销、并发、重复 JSON 键、回执失败及管理端 Axios 调用。
