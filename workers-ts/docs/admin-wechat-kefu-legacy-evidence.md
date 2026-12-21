# 微信客服管理旧路径复核

[已提交旧清单](../audit/legacy-route-authority.json)的源行 399 至 419 有 11 条 `/adminapi/app/wechat/kefu` 路由。[旧页清单](../audit/admin-legacy-setting-route-parity.json)的 `/admin/setting/store_service/index` 仍标为部分承接，并明确列出人员目录、添加、编辑、状态及会话记录筛选的缺口。第二十六批从已提交的管理端调用补齐了下列四项的受限操作。第六十四批接入[离线客服账号停用](#离线客服账号停用)，第八十二批接入[已停用账号软删除](#已停用账号软删除)。第八十六批接入[添加表单和账号创建](#添加表单和账号创建)。第二百零二批接入[接待记录和对话审阅](#接待记录和对话审阅)。第二百零九批接入[指定客服独立登录](#指定客服独立登录)，不支持管理员免密代登。

## 平台人员管理

[setting.js 存档](../audit/express-author-source-binding-20261026.json)第 400 至 496 行区分了列表、选择用户、添加表单和编辑表单。[处理器](../src/controllers/api/v1/AdminLegacyServiceDirectoryController.ts) 使用清单中的方法和路径，表单采用本项目的动态表单规则。以下是本地允许的业务范围，未确认原页面的全部字段及筛选默认值。

| 方法和路径后缀 | 输入与结果 | 普通平台管理员所需权限 |
| --- | --- | --- |
| GET 根路径 | 可选客服记录 id 和 online 0 或 1。按在线优先和记录编号降序，返回 id、展示昵称、在线标志和添加时间。 | service_directory.view 和 service.view |
| GET /create | 选择尚无客服关联的普通用户。可按 uid 定位，按 uid 降序，仅返回 uid 和处理过的昵称。候选用户不会自动建立账号。 | service_directory.view、service_profile.manage、service.manage 和 user.view |
| GET /:id/edit | 正整数客服记录编号。只生成修改展示昵称的 PUT 表单和版本。 | service_directory.view、service_profile.manage 和 service.manage |
| PUT /:id | 只接收 version 和 nickname，可回传相同的 id。成功 data 为空。 | 与编辑表单相同 |

两类分页返回 list、count、page、limit。默认第 1 页 20 项，最多 50 项，最大偏移 5000。拒绝未知或重复查询、正文读取及带查询的写入。明示的人员权限无旧数字菜单映射。GET 和 HEAD 同权，所有响应禁止缓存。管理员权限、归属和会话在限时的只读事务或写锁内重新检查。

[目录服务](../src/services/admin/AdminLegacyServiceDirectory.ts)参照[客服收件身份](../src/services/kefu/KefuInboxService.ts)和[转接人员校验](../src/services/kefu/KefuTransferService.ts)，仅处理有效、未删除、mer_id 和 customer 为 0 的普通平台账号及其有效平台用户。在线和通知偏好不作为目录权限。未删身份重复、绑定用户失效或存在事业部等关联时排除。选择器更严格地排除任何已有客服关联，包括历史停用及删除记录。不从账号、头像、联系方式补全展示昵称，过滤常见联系信息及登录名回填。昵称是自由文本，不能保证消除所有个人信息。

表单版本按管理员、客服编号、行版本和行摘要做 HMAC。写入限制为 16 个字符内的展示名。锁定人员和绑定用户，回查除昵称外的行摘要及操作日志，异常整体回滚。缺记录或不在范围为 404，旧版为 409。审计只记录目标编号。合成 [HTTP 测试](../test/admin-legacy-service-directory-http.test.ts) 复核 [客服身份投影](../src/services/kefu/KefuAuthService.ts) 显示新昵称，以及无权查看候选、审计丢失、越权修改、后置撤权和并发版本冲突。

## 离线客服账号停用

[旧路由](../audit/legacy-route-authority.json#L5928)第 415 行 PUT `/adminapi/app/wechat/kefu/set_status/:id/:status` 对应 StoreService/set_status。[已签入 setting.js](../audit/pc-base-author-source-binding-20261028.json)第 452–456 行由 kefusetStatusApi 把 id、account_status 放进路径，不传正文。人员是否在线、是否接收提醒和能否登录是不同状态。第六十四批仅恢复 1 到 0 的账号停用。

- 普通管理员须同时具备 service_directory.view、service_profile.manage、service.manage 和独立的 service_account_disable.manage。数字菜单不能授予最后一项。只接受已核验平台管理员，对事业部管理员拒绝。
- 有权者打开既有 GET `/:id/edit` 时，离线账号的表单额外给出 account_disable。调用者确认后向其中的 action 发无正文 PUT，原样传回 if_match 到 If-Match。旧调用端需要补传这一请求头。版本使用独立用途的 HMAC，绑定操作者、凭据版本、会话期限、账号行和绑定用户的行版本。改名版本不能代用。禁止查询参数和覆盖租户，不接收密码或角色。
- [同一写事务](../src/services/admin/AdminLegacyServiceDirectory.ts)锁定管理员、角色、账号与绑定用户并复核。要求前述有效唯一平台身份，登录账号非空且未重复、本人离线、两个方向均无客服关系记录，也没有按客服编号或绑定用户匹配的有效访客会话。只判断是否存在，不读取聊天正文或访客令牌。对账号表和两张关联表持有短时表锁，争用时立即拒绝。只更新 account_status，状态、在线、通知、密码、会员和归属字段保持原值。追加 service_disable 日志并核对数据、身份和权限，异常回滚。版本冲突和占用返回 409，已停用或不在范围的账号返回 404，重试不会重复记账。
- [客服鉴权](../src/middleware/kefu-auth.ts#L45)、[登录签发](../src/services/kefu/KefuAuthService.ts#L57)和[实时身份校验](../src/services/kefu/KefuRealtimeService.ts#L186)都检查账号状态。在线状态更新时重新检查资格，避免检查过后在等待行锁期间账号被停用又写回在线。此操作在下一次校验时阻止继续访问，没有向远端发送断连指令、清空会话存储或中止所有在途操作。旧令牌的凭据版本仍与密码绑定，直接启用可能让旧令牌恢复可用，故 1 仍拒绝。
- [合成 HTTP 和实时鉴权测试](../test/admin-legacy-service-disable-http.test.ts)使用真实访客建表 SQL 与合成账号，验证登录态失效、重复请求、错属、同名、已接待客户、关联访客、改名版本、动态撤权及审计回滚。单连接测试没有证明多连接锁时序。

## 已停用账号软删除

`DELETE /adminapi/app/wechat/kefu/:id` 只将 [平台客服行](../src/models/schema/admin.ts) 的 `is_del` 置为 1。沿用人员目录对用户可用性、唯一关联和账号归属的检查，另要求 `online=0,account_status=0,status=1,customer=0,mer_id=0`。保留原账号、关联用户、凭据、历史记录和素材，候选人查询仍不允许把已关联的用户重新绑定。本次确认流程依据平台停用和人员目录设计，未取得原 PHP 响应样本。

- 普通平台管理员需要 `service_directory.view`、`service.manage`、`service_profile.manage`、`service_account_disable.manage` 和独立 `service_account_delete.manage`。数字菜单不授予新增动作，事业部账号无权操作。
- 已知客服记录 ID 时，以 `GET /adminapi/app/wechat/kefu/:id/edit?action=delete` 单独获取 `id,action,method,if_match`。保持普通编辑表单只读启用账号。按返回路径发空正文 DELETE，原样传 `If-Match`。不接受其他查询、方法或主体覆盖。令牌绑定管理员会话、客服与用户的当前版本，同一删除成功后重复请求为 404。
- [服务](../src/services/admin/AdminLegacyServiceDirectory.ts)要求无接待记录、消息、转接、访客历史、个人话术和分类、客服素材和分类，只查询关联是否存在。先在只读快照检查，写入时在目录、用户行及相关表锁内复查。转接依赖同一接待记录表，转接历史只读。变更后记录 `service_delete` 审计并复查除删除标志之外的列、关联、权限和会话。冲突、锁失败或审计异常时回滚。
- [隔离测试](../test/admin-legacy-service-delete-http.test.ts)覆盖八类新关联、精确权限、请求头、过期版本、数字菜单、撤权、审计触发器及重复删除。未验证原生多连接锁竞争。

## 添加表单和账号创建

[旧 setting.js](../audit/express-author-source-binding-20261026.json) 中 kefuaddApi 无参数 GET，kefuAddApi 转发提交对象。下述为本次兼容表单和确认流程，旧客户端需适配选人确认和字段，未取得原始表单样本。

1. GET `/adminapi/app/wechat/kefu/add` 返回候选目录和选定后的表单地址。通过 `/create` 核对本人身份后，用 `/add?uid=正整数` 读取表单。只允许有效、未绑定过客服的普通平台用户，排除访客保留编号。版本绑定管理员、凭据、会话期限和候选用户行版本。绑定用户也可走既有的[扫码登录](../src/services/auth/ScanLoginService.ts)，须在提交前确认该用户有权接待客户。
2. POST `/adminapi/app/wechat/kefu` 只接受 2 KiB 内 JSON，字段为 uid、version、nickname、account、password、confirm_password。昵称沿用编辑规则，账号以字母开头，限 4 到 32 位字母、数字、短横线或下划线。密码两次相同，至少 12 个码点，最多 72 字节，不接受首尾空白和控制字符。用 bcrypt 成本 12 单向保存，与[登录校验](../src/services/kefu/KefuAuthService.ts)一致。禁用通知，账号可用但离线，仅返回客服 id，未创建登录会话。
3. 两个动作均要求平台管理员具备 service_account_create.manage、service_directory.view、service_profile.manage、service.manage、user.view。数字菜单不授予新建权限。[服务](../src/services/admin/AdminLegacyServiceDirectory.ts)先在只读快照复核资格，哈希后在写事务锁内复核。保留已删除记录的账号和 UID，拒绝大小写或去首尾空格后重复的账号。检查接待、访客、消息、转接、话术及素材关联。追加只含新记录编号的 service_create 日志，回查全部新建字段及权限。异常整体回滚。重复绑定返回 404，历史冲突或版本变化返回 409。
4. [隔离 HTTP 测试](../test/admin-legacy-service-create-http.test.ts)覆盖授权、候选过滤、重复提交、密码校验、审计后数据漂移和撤权回滚。未验证真实登录发令牌、原生多连接竞争和外部扫码。

## 接待记录和对话审阅

[路由快照](../audit/legacy-route-authority.json)第 417、419 源行及 [setting.js 管理端调用](../audit/express-author-source-binding-20261026.json)第 470 至 493 行区分按客服编号列出接待记录和查看对话。已确认参数中的客服编号和两个 GET 动作。以下查询字段、选择版本、脱敏与权限是 TS 端的接入合同，未取得旧页面完整报文。

- [后台客服页](../../view/admin-ts/src/pages/kefu/KefuList.vue)为获授权的管理员显示[接待记录审阅](../../view/admin-ts/src/components/ServiceConversationReview.vue)。[客户端](../../view/admin-ts/src/api/serviceConversation.ts)从平台客服目录选择人员，再选会话。身份变化、变更选择或请求失败时清理过期结果，禁止发送消息。保留管理员原来的 `/service/sessions`、`/service/chat` 和 `/service/send` 限制。未签发客服身份。
- 两条接口只允许平台管理员，普通角色需同时具备 `service.view`、`user.view`、`service_directory.view` 和独立的 `service_record.view`。对话另需 `service_dialogue.view`。数字菜单 319 和历史路径不自动授予。GET、HEAD 均校验身份，禁止覆盖主体或方法、重复查询键及请求正文，响应禁止缓存。
- `GET /adminapi/app/wechat/kefu/record/:id` 的 id 为客服行号。返回当前有效接待记录编号、客服编号、在线状态、未读数 `mssage_num`、消息类型、开始及更新时间、选择版本。可按 online 和 unread 的 0 或 1 筛选。按更新时间、记录编号降序。不给出顾客 UID、账号、联系方式、头像或最后消息预览。
- `GET /adminapi/app/wechat/kefu/chat_list` 以 service_id、record_id 及带双引号的 If-Match 版本定位接待关系。版本绑定操作人和登录版本、客服、接待记录和顾客版本。按消息主键倒序，可用 msn_type 1–7 过滤。两条读取都返回 list、count、page、limit，默认每页 20，最多 50，最大偏移 5000。
- [审阅服务](../src/services/admin/AdminServiceConversation.ts)使用限时、可重复读的只读事务。按[接待关系](../src/services/kefu/KefuOwnership.ts)将 user_id 解析为客服 UID、to_uid 为顾客 UID。拒绝已停用或重复绑定的客服，排除游客、商户、无效用户、其他客服、重复归属及混入商户消息的记录。消息仅限双方的双向平台记录。转接复制会重写发送方，方向表示客服侧或顾客侧，不能据此断定原发言客服。查询不消费未读。
- 只投影限定长度和字符的普通文字。联系方式、凭证特征、长数字、链接或标记等命中筛选规则时隐藏正文。图片、语音、商品、订单等消息只显示类型、方向、时间和已读状态。自由文本过滤无法保证识别所有个人信息，故保留单独的对话权限。没有把原始消息授权给普通客服目录角色。
- [HTTP 测试](../test/admin-service-conversation-http.test.ts)使用合成的客服、顾客、消息与角色，核对越权、转接、版本、分页、脱敏和未读数。[页面测试](../test/admin-service-conversation-frontend.test.ts)覆盖真实调用顺序、独立权限、选择变化及过期响应。未访问真实用户会话。

## 剩余快捷登录与原始证据

快捷登录保留待核。账号重新启用和其他编辑字段未开放。以下保留首次复核时的依据与缺口。

| 旧动作 | 已有证据和缺项 |
| --- | --- |
| `GET /`（清单中为无尾斜杠的根路径） | `StoreService/index` 对应后台人员目录。当前 [Admin 权限](../src/services/admin/AdminPermissionService.ts) 的 `service.view` 属客服会话，留言和话术另有权限。没有人员目录的独立角色映射、门店或商户范围、筛选条件及响应字段证据。[客服账号表](../src/models/schema/admin.ts) 含密码、账号、手机号及身份标识，不能按表全量返回。 |
| `GET /create`、`GET /add`、`GET /:id/edit` | 清单区分三个动作。需核实新建表单、候选用户选择或编辑的具体用途、授权、可见字段与动作目标。当前 [Admin 客户端](../../view/admin-ts/src/api/kefu.ts) 只描述会话列表、聊天记录和回复。 |
| `GET /record/:id`、`GET /chat_list` | 对应 `chat_user` 和 `chat_list`。[身份域审计](admin-kefu-route-parity.md)、[管理员控制器](../src/controllers/api/v1/AdminController.ts) 及[身份回归](../test/admin-kefu-frontend-parity.test.ts)均不允许 Admin 读取客服私有会话。旧设置清单中关于新版可浏览会话的描述不能覆盖控制器实际的 501 拒绝。缺少独立管理员监督权限、会话归属和脱敏规则。 |
| `GET /login/:id` | 旧动作 `keufLogin` 涉及身份切换。现有客服工作台要求独立客服身份，禁止仅凭管理员 ID 模拟或签发快捷登录。 |
| `POST /`、`PUT /:id`、`DELETE /:id`、`PUT /set_status/:id/:status` | 缺少人员管理角色、账户归属、密码生命周期、状态切换对会话和在线状态的影响、撤权及删除的完整合同。当前反馈和话术写入均不授予这些动作。 |

客服工作台的 [转接服务](../src/services/kefu/KefuTransferService.ts) 基于已验证客服的转接目标做选择。这一选择器及其在线条件不能直接用作管理员人员目录，也不能证明管理员能读取离线、停用或跨商户账号。此轮未调用客服登录、会话或外部服务。

## 指定客服独立登录

[路由记录](../audit/legacy-route-authority.json#L5866)第 401 行指向 StoreService/keufLogin。[签入的 setting.js](../audit/pc-base-author-source-binding-20261028.json)第 749 至 754 行以客服编号发起 GET。原快捷登录的响应和代理授权范围没有完整证据。第 209 批提供指定账号的独立登录流程，保留现有客服密码验证和令牌隔离。

1. 在[接待记录](../../view/admin-ts/src/components/ServiceConversationReview.vue)中选择客服后，具有 service_login.view 的平台管理员可以打开该客服的登录入口。页面沿用接待审阅权限。[入口 GET](../src/controllers/api/v1/AdminKefuLoginController.ts)要求平台身份，普通管理员需同时有 service.view、service_directory.view、service_login.view。数字菜单不能授予后者。只接受规范编号，不接受查询、正文、跨站、身份覆盖及预取。
2. 在只读快照核验平台客服、绑定用户及账号唯一性，拒绝异常、禁用或重复绑定。PUBLIC_KEFU_ORIGIN 须为同时获全局及客服允许的规范 HTTPS 源。返回 origin、service_id、expires_at 和 target。[目标摘要](../src/services/kefu/KefuLoginTarget.ts)绑定客服、用户版本、站点及到期时间，有效期最多 120 秒且不超过管理员会话期限。它仅限定将要登录的账号，在有效期内可重新提交密码，没有登录授权能力。
3. [管理端](../../view/admin-ts/src/components/ServiceLogin.vue)通过独立窗口打开客服端 /service-login，将目标放入 URL 片段。不会转发管理员令牌、密码、跳转地址或代理凭据。[登录页](../../view/kefu-ts/src/pages/ServiceLoginPage.vue)拒绝覆盖已登录的客服。用户在客服端自行输入账号和密码，通过现有受限流的 POST /kefuapi/login 传 service_target。[签发前](../src/services/kefu/KefuAuthService.ts)核验密码及目标，拒绝跨账号、过期和身份变更。成功后只在客服窗口保存客服会话并进入工作台。普通登录不需要该字段。
4. [合成测试](../test/admin-kefu-login-http.test.ts)覆盖管理员 JWT、受限目录、两端会话、密码校验、客服 JWT 和失败边界。使用隔离数据库及限流和令牌存储替身，未连接生产服务。
