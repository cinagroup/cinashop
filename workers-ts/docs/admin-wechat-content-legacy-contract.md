# 公众号本地图文与关键词回复

旧路径和目标取自 `audit/legacy-route-authority.json` 的 Admin 第 383 至 395 行。输入和返回值采用已提交的 `WechatContentService`、`view/admin-ts/src/api/wechatContent.ts` 及 `pages/content/WechatContent.vue` 的本地编辑合同。没有据此推定其他旧 PHP 表单字段。管理页面继续调用现代 `/wechat` 接口。

| 方法和后缀，前缀为 `/adminapi/app/wechat` | 权限 | 输入和结果 |
| --- | --- | --- |
| GET `/news` | `wechat_content.view` | 返回 `{list,count}`。可选 `page`、`limit`、`status`、`cate_name` 或 `cateName`。名称按字面值匹配，排序值和组 ID 降序。列表只带首篇的 ID、标题、摘要。 |
| GET `/news/:id` | `wechat_content.view` | 无查询参数。返回 `{info}`，其中 `articles` 按组内顺序列出编辑字段。主表正文为空时回退到 `article_content`。 |
| POST `/news` | `wechat_content.manage` | `{id,sort,status,list}`，省略 ID 或 0 新建。返回 `{id,articleIds}`。每组 1 至 8 篇文章。 |
| DELETE `/news/:id` | `wechat_content.manage` | 只删除组，保留原文章和正文，返回 `null`。 |
| POST `/keyword/:id` | `wechat_content.manage` | 路径 0 新建，正整数编辑。提交 `{key,type,data,status}`，可用 `keys` 替代 `key`。返回 `{id}`。 |
| PUT `/keyword/set_status/:id/:status` | `wechat_content.manage` | 0 停用，1 启用。重新启用前复查已存关键词、快照与素材来源。返回 `null`。 |
| DELETE `/keyword/:id` | `wechat_content.manage` | 同时删除可编辑回复和关键词关联，返回 `null`。 |

管理权限继承查看权限。旧数字菜单、微信菜单、会员卡和普通 CMS 权限均不新增授权。既有 GET `/keyword/:id` 仍归原读取器处理。读接口支持 HEAD，全部响应禁止缓存。拒绝重复、未知或非法参数，分页默认第 1 页 20 项，上限每页 100 项和偏移 10000。写入不接受查询参数。POST 只接收不含重复字段的 UTF-8 JSON 对象，最大 512 KiB。PUT 和 DELETE 不接收正文。

## 数据范围与事务

只读事务使用可重复读，复查当前管理身份和权限。计数和分页共用完整的组成员判定。组状态只能为 0 或 1，`new_id` 必须由 1 至 8 个不同的正整数构成。每篇都须符合 `cid=mer_id=product_id=0`、已启用、未删除且未隐藏的本地图文条件。非本组、缺失或不合格的数据不会通过 ID 直接读出。详情与保存沿用发布 HTML 白名单。封面和链接限稳定的站内路径或 HTTPS 地址，不接受用户信息、签名查询、私有附件入口。文章支持 `id,title,author,synopsis,content,imageInput,image_input,url,sort,status`，单篇状态只能为 1，两个封面别名必须一致。

回复支持文字、图文、图片和语音。图片和语音只接受与本地已导入永久素材的类型、素材 ID、公开路径均一致的引用。图文快照必须匹配当前已启用组的首篇文章。缺少链接时保留现有按文章 ID 生成站内链接的行为。拒绝编辑隐藏回复、抢占其他回复的关键词、混用或更换 `subscribe` 与 `default`，也不能通过普通列表删除或切换保留回复。

写入使用管理员权限事务和现行图文、回复目录锁。复用现行服务更新文章、正文、组或回复及关键词，编辑共享文章时复制副本。事务内回读结果，以操作和 ID 记入 `system_log`，提交前复查权限。失败整体回滚，不记录正文、关键词或素材 ID。参数错误返回业务状态 400，无权为 400011，缺失或范围外的记录为 404。未引入外部请求、素材上传、发送任务或远程同步。

## 保留缺项和验证

- 第 377 行 `GET /code_reply/:id` 的目标为 `Reply/code_reply`。[旧调用文件](../audit/wechat-menu-author-source-binding-20261027.json)中 `view/admin/src/api/app.js` 第 367–374 行的 `downloadReplyCode(id)` 确认按编号下载二维码，没有说明缺码时是否生成或应返回的格式。[现行调用](../../view/admin-ts/src/api/wechatContent.ts#L178)区分状态 GET 和申请 POST。[状态读取](../src/services/wechat/OfficialAccountQrcodeService.ts#L140)含二维码地址，[公众号配置](../src/services/admin/AdminWechatBaseService.ts#L162)明确历史永久票据缺生成方 AppID，[回调](../src/services/wechat/WechatCallbackService.ts#L361)还拒绝重复票据。初查时缺少按当前账号确认唯一归属和可交付地址的证据。第一百六十七批仅允许下述有签发依据的永久码。
- 第 475 行的会员卡读取已按[第六十二批](#会员卡配置读取)接入。第 477 行按[旧公众号会员卡渠道](#公众号会员卡保存)接入保存，默认关闭。第 397 行已接入[逐人推送首篇图文](#逐人推送首篇图文)。
- `test/admin-legacy-wechat-content-http.test.ts` 在合成 JWT 和隔离 PGlite 数据上验证七条入口，包括禁用网络、权限、范围、查询、正文、媒体、回读及审计失败回滚。`test/admin-seckill-wechat-read-compatibility.test.ts` 和托管 PG16 微信回复守卫保留无关拒绝断言。本地未执行托管用例。

## 会员卡配置读取

[旧调用文件](../audit/wechat-menu-author-source-binding-20261027.json) 内 `view/admin/src/api/app.js` 第 383 行的 `wechatCardListApi()` 无参数 GET `/adminapi/app/wechat/card`，第 394 行的同路径 POST 独立传入数据。结合旧目标 `WechatCard/info`、[现行配置表格](../../view/admin-ts/src/pages/content/WechatMemberCard.vue#L83)及[会员卡目录](../src/services/wechat/WechatMemberCardCatalogService.ts#L88)，第六十二批按本地卡配置列表接入只读 GET。旧客户端无逐字段响应样本，单项与列表采用下述保守约定。当前管理页面仍走现代分页入口。

[读取服务](../src/services/admin/AdminLegacyWechatMemberCardRead.ts)沿用独立 `wechat_member_card.view`，管理权按现有规则继承。只接受平台管理员，无事业部绑定，不接受租户头、查询或正文。只读可重复读事务核验角色、密码版本和会话时限。按添加时间和 ID 倒序读取未删除的 `member_card`，包括启用和停用两种状态。最多 100 条，超限或异常状态整批拒绝。返回 `list,count` 和本地历史来源标志。只有一条记录时 `info` 为该条，其他情况为 null，不猜默认卡。

仅返回本地主键、脱敏远端 ID、卡类型、核销码类型、品牌、标题、颜色、状态、添加时间。短标识不显示首尾片段，敏感文本不外发。不查领取、开户或激活信息，不带电话、私有链接、权益原文和票据，读取本身不触发卡券保存、推送、回调或外部同步。[合成回归](../test/admin-legacy-wechat-member-card-http.test.ts)对照现行表格所用列，验证空集、单项、多条、限额、身份和角色边界。旧 POST 未配置专用渠道时继续返回 501。已配置时旧 GET 标记来源为 postgresql 和 legacy_channel_requires_verification，不回显渠道身份，仍须在写入时实时复核。

### 会员卡写入仍缺的依据

第 62 批核对时，POST /adminapi/app/wechat/card 的旧调用只能证明用户提交了表单。[本地卡表](../src/models/schema/wechat_member_card.ts)允许多行使用同一 card_id，现有字段也无法判断该卡是否已经升级到微信支付的品牌体系。[老会员卡升级说明](https://pay.wechatpay.cn/doc/v3/merchant/4012545673)指出升级后卡号沿用，管理接口发生变化。因此仅凭历史卡号不能选择写入渠道。

[新版模板创建](https://pay.wechatpay.cn/doc/v3/merchant/4012545584)涉及品牌 ID、应用身份、渠道上传的图片、有效期、码分配方式及唯一商户请求号。[模板查询](https://pay.wechatpay.cn/doc/v3/merchant/4012547650)需要远端模板编号。尚缺当前多店版的渠道选择依据、品牌归属、创建或修改的目标判定，以及在远端成功但响应丢失时按原请求核对结果的合同。没有把品牌显示名当作品牌 ID，未使用真实商户资料调用远端。品牌体系写入仍未接入，现代目录的[只读约束](../test/wechat-member-card-migration.test.ts)保持不变。

### 公众号会员卡保存

第 285 批按已授权范围只读核对多店版 WechatCard/save 和 WechatCardServices 的 save、wxCreate、activateUserForm。控制器指纹在[账本](../audit/legacy-api-continuation-20261211.json)，三个服务方法的 SHA-256 依次为 `0f2d215c0760efea624deb3c7b7ff881a10a0b159ab0f2ac15fe3f1a36f74229`、`b6b4d160936df826988d17beaef21245af2044d0acc216bd0866371483d1c649`、`850c10ec585a2e49df25724afcb9f74b829f368a92c626874c256ea58168d184`。对照公开 SDK 的[卡券](https://github.com/overtrue/wechat/blob/4.x/src/OfficialAccount/Card/Client.php)、[激活表单](https://github.com/overtrue/wechat/blob/4.x/src/OfficialAccount/Card/MemberCardClient.php)及[素材上传](https://github.com/overtrue/wechat/blob/4.x/src/OfficialAccount/Material/Client.php)。只验证了合成回执，未验证真实公众号是否仍允许这些旧接口。

[旧 POST](../src/controllers/api/v1/AdminWechatCardSaveController.ts) 接受平台 `wechat_member_card.manage`。非超级管理员需有明文管理权限且无数字菜单。校验同源、UUID v4 的 Idempotency-Key 和 X-Admin-Confirmed 值 `wechat-card-save`。[调用端](../../view/admin-ts/src/api/wechatMemberCardSave.ts)由调用者保存原请求号，检测会话切换，不自动重发。现代管理页保持只读。

[表单](../src/services/admin/AdminWechatCardForm.ts)限定 16 KiB UTF-8 JSON。必填项依次为 brand_name、title、logo_url、service_phone。可选 background_pic_url、color、notice、description、center_title、center_sub_title、center_url、prerogative、custom_cell。迁移端将扩展栏限制为三项，按 name、tips、url 提交。站内链接限定 H5 源，图片限同源 uploads 内 PNG 或 JPEG，不跟随重定向。中心副标题使用规范键名，去除旧出站键末尾的制表符。

[保存服务](../src/services/admin/AdminWechatCardSave.ts)仅在运营方明确确认未升级的公众号时启用。WECHAT_LEGACY_CARD_AUTHORITY 需匹配 `<appid>:create` 或 `<appid>:update:<card_id>`。前者要求无有效会员卡，后者要求唯一未删除的启用会员卡、相同品牌和全表唯一卡号。创建后要重新确认更新目标，不从表单或卡号推断渠道。此处没有配置任何实际身份。

[投递](../src/services/wechat/OfficialMemberCardProvider.ts)在事务外执行。建卡时读取全局积分规则，按十进制截断换算分，建卡后设置手机必填和生日选填。更新不重设品牌、库存、自定义码或积分规则。每次远端变更前复核账号权限、配置及目标版本。首次变更前提交独占的 pending 操作记录。微信确认后，卡和 saved 回执同事务提交才返回“设置成功”。同一管理员、同一渠道及相同内容可复用原成功回执。在激活之前，若上传、创建或更新返回 HTTP 200，且回执只含已知凭据或权限拒绝码和明确失败消息，则落 rejected。相同请求号只回放拒绝，修正渠道并另行确认后可换号提交。已建卡后的激活失败、矛盾字段、超时及非成功 HTTP 状态均保留 pending。未确认的投递会阻止其他请求号及其他管理员再次提交，须人工核对远端记录，未实现自动对账。记录中不含手机号、卡号或素材。见[合成 HTTP 回归](../test/admin-wechat-card-save-http.test.ts)与[调用端测试](../test/admin-wechat-card-save-frontend.test.ts)。

第 289 批会员卡回执改用[业务 JSON 解析器](../src/utils/business-json.ts)。极小非零错误码不能作为成功的 0，带小数的错误码也不能因舍入成为确定的权限拒绝。两者均保留 pending，禁止自动换号重建。

## 回复二维码下载

第 167 批接入 GET `/adminapi/app/wechat/code_reply/:id`。旧调用只确认请求方法、编号及下载意图，没有原始成功信封。本项目以 `{id,status,url}` 返回可以打开保存的官方原图地址。未取得永久码时返回 `pending` 和空地址，不表示任务已入队。

- [内容控制器](../src/controllers/api/v1/AdminLegacyWechatContentController.ts)只接受字面正整数编号，不接受正文、查询、预取或租户选择。按现有公众号内容权限检查 `wechat_content.view` 和管理继承，拒绝事业部账号。渠道管理权及新增的旧路径数字菜单不授予内容权限。
- [只读查询](../src/services/admin/AdminLegacyReplyCode.ts)要求启用、未隐藏的回复。只认同编号的 reply 记录，永久类型 2、零过期秒数、可用状态、唯一活跃票据，以及与票据编码完全一致的微信展示地址。结果只包含原图所需 URL，不另发原票据、扫码数、场景地址或回复内容。Worker 不抓取图片，不触发生成。
- [队列签发](../src/services/wechat/OfficialAccountQrcodeService.ts)只为本次微信服务返回的新回复票据写入[归属凭据](../src/services/wechat/ReplyCodeOrigin.ts)。CONFIG_KV 的 `official-reply-origin:` 键与值按两个用途分别以 APP_KEY 对公众号 AppID、回复编号及原始票据计算 HMAC，不保存三项明文。持久保存，无过期时间。写入失败或超时则不发布数据库记录。网络操作在 SQL 发布锁之前结束，原有账号版本和锁内二次比对保持不变。数据库写入失败可留下孤立凭据，凭据单独无法读出图片。
- 读取时先核对数据库，再查对应凭据，最后重新核对会话、权限、账号和票据。未绑定的历史记录、密钥更换、KV 暂未同步或不可用返回 503。不能按现有配置给历史票据补签。未执行数据回填，也没有声称外部图片始终可访问。
- [后台](../../view/admin-ts/src/pages/content/WechatContent.vue)打开和刷新弹窗只读。生成须有管理权且单独点击，保留既有 POST，签发结果重新通过只读校验后才展示。关闭弹窗或权限及会话变化时取消读取。见[合成 API 测试](../test/admin-legacy-reply-code-http.test.ts)、[组件测试](../test/admin-legacy-reply-code-frontend.test.ts)及[托管夹具](../hosted-test/admin-wechat-reply-read-compatibility-pg16.spec.ts)。本地没有运行托管专用测试。

## 图文推送的本地收件人核对

[旧路由](../audit/legacy-route-authority.json#L5848)第 397 行指向 WechatNewsCategory/push。[旧调用](../audit/wechat-menu-author-source-binding-20261027.json)的 app.js 第 248 至 258 行 POST 整个表单，[标准版 V4 手册对照](admin-legacy-v4-crosscheck.md)给出 `id` 和逗号连接的 `user_ids`。按控制器归属将 id 解释为本地图文组。以下为迁移端核对规则，尚未验证多店版发送参数和回执。

[本地预检](../src/services/admin/AdminWechatPushAudience.ts)在只读可重复读事务内复核平台管理员密码版本、角色、事业部与有效期。非超级管理员需同时具备 `wechat_content.manage` 与 `user.manage`，本次预检不接受包含数字菜单的角色。复用[组详情](../src/services/admin/AdminLegacyWechatContentService.ts)，要求已启用、所有文章可读且有标题和封面。单次按关注者批查规模限制为 1 至 100 个不同会员，不把空值解释为全体。

会员须在平台有效且只有一条公众号绑定。核对跨渠道 UnionID 归属、关注时间、公众号配置和[回调投影](../src/services/wechat/WechatCallbackService.ts)的账号级最新记录。仅同步导入、只有旧版无账号标记、多个账号争用、处理中或同秒冲突的事件均不通过。采用精确关注时间，资料时间与事件时间有偏差时需重新核验。任一会员缺少证明则拒绝整批。只返回组号、篇数、人数和绑定管理员、配置、图文与受众的摘要。

[合成测试](../test/admin-wechat-push-audience.test.ts)使用隔离 PGlite 和现有回调解析器，禁用外部请求。摘要只供比较。此项预检本身没有派发能力。下述旧入口另行授权，现代入口保留拒绝行为。

## 逐人推送首篇图文

[公开版 V4](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/application/wechat/WechatNewsCategory.php#L138-L178)和[公开版 V6](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/application/wechat/WechatNewsCategory.php#L138-L184)均按组取首篇，向已关注的选中会员逐人发送客服消息。[图文整理](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/services/wechat/WechatReplyServices.php#L281-L292)使用首张封面和站内详情。公开版只作旁证。以下分步确认、授权、时限和回执字段是迁移端约定。多店版未提供逐字段回执，旧表单需使用[新版调用端](../../view/admin-ts/src/api/wechatNewsPush.ts)。

[POST /adminapi/app/wechat/push](../src/controllers/api/v1/AdminWechatPushController.ts)仅接受同源后台请求，要求平台范围、实时授权和 UUID v4 的 Idempotency-Key。非超级管理员须同时有 `wechat_push.manage`、`wechat_content.manage`、`user.manage`，拒绝混入数字菜单。X-Admin-Confirmed 选择如下操作。

- `wechat-push-preview` 提交字符串 id 和 user_ids。核对本地文章、关注记录、收件人以及凭据，返回人数、首篇、请求号和十分钟有效的计划签名。绑定操作者、会话密码版本、公众号凭据版本、组及受众。按 H5 哈希路由拼接商城文章详情，只使用商城上传目录或已配置媒体域名的图片，忽略外部文章跳转。预览不访问微信。
- `wechat-push-send` 在原始选择上增加 plan 及从零开始的 index。按 UID 升序，每次只提交一人。[派发服务](../src/services/admin/AdminWechatPushDelivery.ts)通过当前公众号核对 OpenID、UnionID、关注标志及时间，复用同一令牌提交首篇。登记前后复查计划和权限，网络请求均在数据库事务之外。微信明确受理才增加 accepted，不能据此推断已读或实际送达。拒收或无法判定即停止，已受理的部分保留。没有自动重试。
- `wechat-push-check` 以原请求号和空 JSON 对象查询本人[本地回执](../src/services/admin/AdminWechatPushJournal.ts)。响应只含请求号、总人数、已受理数及最近状态。可按原名单排序确定进度。首次登记后更改计划或跳步会失败。重复提交已处理的步骤只返回原进度。跨请求号按公众号、会员绑定和文章编号去重，已受理的 24 小时内拒绝重发，pending 和 unknown 持续阻止重发，须人工核查。发送中断或最终回执写入失败可能留下 pending。审计按请求号、序号、状态、计数和带密钥摘要记录，不保存会员身份、图文正文或凭据。

[后台页面](../../view/admin-ts/src/components/WechatNewsPush.vue)先预览再确认，名单或会话改动即清空预览，异常时使用原请求号核对。[HTTP 合成测试](../test/admin-wechat-push-http.test.ts)使用隔离数据库和模拟微信，[前端测试](../test/admin-wechat-push-frontend.test.ts)使用模拟请求适配器。
