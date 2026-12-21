# 旧消息管理目录与详情

`GET /adminapi/setting/notification/index` 和 `GET /adminapi/setting/notification/info` 对应旧清单第 1997 和 1999 行的 SystemNotification。参考[旧设置页面清单](../audit/admin-legacy-setting-route-parity.json)、`src/models/schema/notification.ts` 和 `view/admin-ts/src/pages/setting/NotificationList.vue`。页面现有九类通知、提供方模板和投递记录继续走各自接口。旧目录覆盖导入的 `system_notification` 行，会员消息 type=1、平台消息 type=2，含非订单事件。按行 ID 区分重复的 mark。

两条要求 `notification.view`，使用同一快照读取管理员和角色后查业务表。列表返回 list、count，每行仅含目录字段和六个渠道标志。type 默认 1，按主键升序，page 默认 1，limit 默认 20、最多 100，最大偏移 10000。详情用正整数 id，允许以 type 限定目录，不能只凭 mark 取任一行。目录外、类型不符和不存在均返回业务 404。详情还返回行内模板引用、站内及企业微信文案、短信说明、变量、跳转和添加时间。查询不读取提供方凭据、投递及用户记录，也不会发起测试发送。

没有逐字段的旧客户端请求或响应快照。分页、排序、字段命名和类型默认值按现有数据表与管理端惯例约定，不能据此认定旧页面已无差异。现行编辑服务按有限事件标记和渠道策略写入，旧 `save` 和 `set_status/:type/:status/:id` 的完整可写字段、渠道编号、企业微信编辑和外部模板关联仍需确认，未映射到通用写入。测试见 `test/admin-legacy-notification-http.test.ts`。

## 已接通的会员站内信保存与开关

[旧路由清单](../audit/legacy-route-authority.json)第 2001 和 2003 行分别指向 SystemNotification 的 save 和 set_status。[管理页核对](../scripts/admin-setting-frontend-parity-audit.ts)中的旧 notificationEdit 对应现代 [NotificationList.vue](../../view/admin-ts/src/pages/setting/NotificationList.vue) 的按事件编辑。[现有服务](../src/services/order/OrderNotificationAdminService.ts)提供九种事件的整份配置保存，遗漏的渠道可能被置零。因此旧入口仅按行修改已证实用途的站内信字段，不能把部分修改交给整份配置保存。现代编辑页及其 API 不变。

调用须持平台管理员 Bearer，具备 `notification.manage` 和已继承的 `notification.view`。普通设置、订单、微信权限及只有旧地址的数字菜单均不能取得该管理权。已有菜单明确指定通知管理权的继承关系保留。拒绝关联身份与事业部账号写入。

1. 用 `GET /adminapi/setting/notification/info?id=21&type=1` 取得单行，保存响应头 `ETag`。原详情 JSON 不变。下列两项都需同一管理员以相同会话版本、有效期和原样带引号的强标签提交 `If-Match`。标签用密钥签名，覆盖整行及 PostgreSQL 版本，其他渠道编辑、现代编辑页保存、同值 SQL 重写都会使旧标签失效。
2. `POST /adminapi/setting/notification/save` 接收最多 16 KiB UTF-8 JSON。仅接受下面六个字段，ID 为正整数，type 固定为数字 1，mark 须与原行相符，is_system 为数字 0 或 1。

   ```json
   {"id":21,"type":1,"mark":"order_postage_success","is_system":1,"system_title":"发货提醒","system_text":"订单 {order_id} 已发货"}
   ```
3. `PUT /adminapi/setting/notification/set_status/is_system/0/21` 仅停用，改为 `/1/21` 仅启用。请求无正文或使用空 JSON 对象。路径 type 只接受目录字段字面值 `is_system`。这是一项受限兼容约定，旧数字渠道与完整保存载荷没有逐字段证据，仍待核对。两项均不接受查询串。
4. 成功返回 id、type、mark、is_system 和当前版本标签。同版本同值无写入。参数非法为业务 400，行不存在或不在可编辑范围为 404，来源重复或校验冲突为 409，缺少版本或旧版本为 412。发生版本冲突应重新核对详情。

会员事件在[订单站内信消费者](../src/services/order/OrderNotificationOutboxService.ts)及[提现通知消费者](../src/services/user/WithdrawalEffectsService.ts)中都有实际读取路径。标题最多 256 个字符并检查变量展开上限，正文最多 512 个字符。启用时两者都必填，已导入的问题文案仍允许单独关闭。拒绝控制字符、首尾空白、尖括号、常见网址及票据赋值格式、未知变量。允许的变量写成 `{order_id}` 形式。

| 会员事件 mark | 可用变量 |
| --- | --- |
| order_postage_success、order_deliver_success、order_fictitious_success | order_id |
| send_order_refund_no_status | order_id、pay_price |
| order_refund | order_id、pay_price、refund_price |
| order_user_groups_success | order_id、count、pink_time |
| user_extract、user_balance_change | extract_number、date |

写事务锁定并复查管理员及角色，与现代保存使用同一事件锁，并短暂锁住消息目录，防止并发导入同名行。按全部目录检查 mark 唯一性。变更和 system_log 在同一事务，审计仅含操作人、路径、时间等元数据和行标识、事件、开关，省略文案、版本及渠道凭据。延迟约束生效后复核审计、目标行及其他列，撤权或不一致则回滚。

编辑不会发送、排队、重放或改写已有消息，后续消费事件按原消费者策略读取配置。客服提现申请属于[员工收件箱](../src/services/user/WithdrawalApplicationNoticeService.ts)，与会员事件分开。平台消息、其他事件、外部渠道及提供方模板不开放。不得据此推定[小程序下载信息](admin-pending-integration-evidence.md)或[微信当前卡信息](admin-wechat-content-legacy-contract.md)已有可信本地来源。

测试见 [目录守卫](../test/admin-legacy-notification-http.test.ts) 和 [写入与消费联测](../test/admin-legacy-notification-write-http.test.ts)。原未注册拒绝中的无正文保存及数字渠道现分别断言 UTF-8 JSON 和开关路径错误，保留未注册相邻路径 501、无写入和无网络断言。

## 短信模板申请表

[路由第 1305 行](../audit/legacy-route-authority.json#L9284)和[旧桌面端 setting.js 第 53 至 58 行](../audit/express-author-source-binding-20261026.json#L13)确认 `tempCreateApi()` 无参请求 `GET /adminapi/notify/sms/temp/create`。[ServeServices.php 第 141 至 158 行](../audit/express-author-source-binding-20261026.json#L55)给出申请标题、模板名称、三行正文、模板类型和提交目标。类型默认为 1 验证码，另有 2 通知和 3 推广。正文提示保留 `{$pay_price}` 和 `{$order_id}`，不代入实际订单数据。

[控制器](../src/controllers/api/v1/AdminLegacyNotificationController.ts)按当前动态表单约定返回 `title/action/method/rules`，使用相对于后台根路径的 `notify/sms/temp` 和 `POST`。尚无旧版完整序列化响应。此处只还原空表单，第 1307 行提交另见[申请操作](#提交短信模板申请)。读取不依赖短信余额或服务商登录，不产生申请、模板或短信发送记录。

本批为普通平台管理员设置独立 `sms_application_form.view` 并要求 `notification.view`。通知管理沿用通知查看继承关系，旧数字菜单不能替代独立权限。事业部和门店身份不可访问。鉴权后在可重复读的只读事务内重新检查当前身份与授权。拒绝正文、查询参数、租户及方法覆盖，HEAD 只返回响应头。成功及拒绝都禁用缓存。[合成 HTTP 测试](../test/admin-legacy-notification-http.test.ts)校验两份签入源码的 SHA-256、字段和权限，断言没有远程请求或目录写入。

## 短信发送记录

[旧路由及 setting.js](../audit/express-author-source-binding-20261026.json)第 1291 行和第 251 至 257 行分别明确发送记录查询与 smsRecordApi(params)。[安装 SQL](../audit/bargain-records-source-binding-20261027.json)第 1910 至 1921 行说明 eb_sms_record 的记录编号、发送时间与六种结果码。[目前的验证码流程](../src/services/message/SmsVerificationService.ts)在排队前记录 134，提交失败或放弃时记录 130，渠道接受后记录 100。100 不能证明手机已收到短信。旧版接口的完整响应及是否合入远端记录尚未证实。

- [处理器](../src/controllers/api/v1/AdminLegacyNotificationController.ts)为 GET `/adminapi/notify/sms/record` 提供平台本地发送记录。非超管须有独立 sms_record.view 和 notification.view。数字菜单及模板申请权限不带出记录读取权。拒绝事业部、其他租户、方法覆盖、正文、重复和未知参数。HEAD 同权且无正文，响应禁止缓存。
- 支持 page、limit（默认 1、20，每页最多 100，偏移最多 10000）、resultcode（100、130 至 134）、from 和 to（Unix 秒，含起点不含终点）。按发送时间、正整数主键降序。可重复读的只读快照内检查管理员、总数、当前页和会话时限。
- data 包含 list、count、page、limit。每行仅含 id、add_time、resultcode、result。缺有效时间时返回 null，未知结果映射为 null 和“未知”。不以 uid 过滤或关联会员，旧表中该列是短信平台账号。SQL 不取此列、电话、短信正文、模板、IP 或平台记录号。无服务商登录、查询、发送及写入。
- [合成 HTTP 测试](../test/admin-legacy-notification-http.test.ts)校验存档调用与字段定义、数据投影、同秒翻页、区间、授权变更和表不可读时的失败响应。

## 一号通短信目录

[路由快照](../audit/legacy-route-authority.json)中旧后台第 1293、1311、1711、1715 行和[路由描述](../audit/bargain-records-source-binding-20261027.json)区分账号、余量、可用模板和申请记录。[签入的 setting.js 和 ServeServices](../audit/express-author-source-binding-20261026.json)能证明余量无参、模板编号别名和类型文案。缺少旧控制器完整成功响应，以下为本次采用的兼容字段，金额与短信条数不混用。

| GET 路径 | 普通管理员附加权限 | data |
| --- | --- | --- |
| `/adminapi/notify/sms/data` | `sms_account.view` | 按[账号信息](https://api.crmeb.com/docs/短信服务/API/获取短信账号信息.html)返回 status、掩码 account、num、surp、sign_status、sign。账号必须与配置相同。 |
| `/adminapi/notify/sms/number` | `sms_quota.view` | 只返回 number，取账号剩余条数 surp，包含 0。 |
| `/adminapi/serve/sms/temps` | `sms_templates.view` | [可用模板](https://api.crmeb.com/docs/短信服务/API/获取短信模板.html)带 temp_id、同值 templateid 和类型文案。旧营销类型 30 和现行 3 均显示营销短信。 |
| `/adminapi/serve/sms/apply_record` | `sms_applications.view` | [申请记录](https://api.crmeb.com/docs/短信服务/API/模板申请记录.html)的 templ 可为空，存在时仅返回本申请的 apply_id、temp_id。 |

账号与余量不接受参数。两个列表返回 count、data、page、limit，默认 1 页、每页 20 项，最多 100 项，偏移最多 100000。type 或 temp_type 可选其一，0 表示全部，1 至 3 分别为验证码、通知、营销短信。仅模板查询允许旧筛选值 30，调用上游时转成 3。

[控制器](../src/controllers/api/v1/AdminOnePassSmsController.ts)仅允许平台管理员，普通管理员还需 notification.view（含已有管理权继承）。四个附加权限互不授予，数字菜单不替代。拒绝 HEAD、预取、跨站及租户覆盖。外部请求前后分别在只读快照内确认账号、权限和会话，等待期间不占用数据库事务。

[服务](../src/services/notification/OnePassSmsDirectory.ts)使用独立的 CRMEB_ONEPASS_SMS_ACCESS_KEY、CRMEB_ONEPASS_SMS_SECRET_KEY、CRMEB_ONEPASS_SMS_ACCOUNT。按[应用授权](https://api.crmeb.com/docs/应用管理/获取授权TOKEN.html)和[请求约定](https://api.crmeb.com/docs/快速入门/API概况.html)临时取令牌，再向固定的一号通地址发起一次查询。只按应用取模板，账号信息与申请记录带配置的手机号。缺配置返回 503。总时限 12 秒，拒绝重定向、超长响应、账号或筛选不符、重复编号、错误关联及凭据回显，失败统一返回 502。未接入开通、充值、申请或发送。

[管理端调用](../../view/admin-ts/src/api/onePassSms.ts)核对响应、取消和会话切换。[HTTP 测试](../test/admin-onepass-sms-http.test.ts)使用合成账号、隔离数据库和模拟服务，未使用真实凭据或联调。通知模块的模板列表另见下节。

## 通知模块的短信模板列表

第 158 批接入 GET `/adminapi/notify/sms/temp`。[已签入的旧路由](../audit/bargain-records-source-binding-20261027.json)第 1303 行虽以 SmsTemplateApply 为控制器名，动作明确标注“短信模板列表”。第 1309 行公共模板和第 1715 行申请记录均有独立入口。[旧服务](../audit/express-author-source-binding-20261026.json)在同一 ServeServices 中构造通知模块申请表，并在 getSmsTempsList 中按页、每页数量和类型调用 temps，补入模板编号别名和类型。签入材料未包含 index 方法体，不能证明历史信封完全相同。本次按动作名称、上述服务和[一号通的账号模板范围](https://api.crmeb.com/docs/短信服务/API/获取短信模板.html)选用当前应用的模板列表，不以申请历史填充。

- 普通平台管理员需独立 `sms_notification_templates.view` 与 `notification.view`。已有服务平台模板、申请记录和表单权限均不替代前者。复用上节查询前后鉴权和失败处理。
- 分页、筛选与可用模板相同。data 含 count、page、limit、data。行内仅有 id、title、content、mark、status、temp_type、type、temp_id 和同值 templateid。审核中的记录可无模板号，状态 1 必须有编号。不给出通道、申请关联、账号或其他上游字段。
- [客户端](../../view/admin-ts/src/api/onePassSms.ts)校验编号、类型文案和会话，向调用方返回明确字段。[测试](../test/admin-onepass-sms-http.test.ts)通过真实路由验证权限隔离、混入申请数据、待审核营销模板、越界查询和角色撤销。[申请操作](#提交短信模板申请)另行鉴权，公共模板仍待核对。

## 短信登录状态

[旧路由](../audit/bargain-records-source-binding-20261027.json)第 1295 行将 GET `/adminapi/notify/sms/is_login` 映射到 `SmsConfig/is_login`。[已签入的调用和服务源码](../audit/express-author-source-binding-20261026.json)中 `setting.js` 第 498 至 503 行的 `isLoginApi()` 不传参数。`ServeServices` 第 45 至 46 行使用短信应用凭据，`AccessTokenServeService` 第 104 至 122 行使用这些凭据获取服务令牌。未取得旧响应样本，当前按可验证的账号连接状态返回 `data.is_login` 布尔值，旧插件可能需适配。

- 普通平台管理员须同时满足 `notification.view` 和显式 `sms_login.view`。账号详情、余量、模板和申请记录均保持各自授权。拒绝查询、请求正文、租户覆盖、预取和跨站调用。对外查询前后分别核验当前管理员和权限。
- 三项短信连接配置全部缺失时返回 false，部分缺失或格式错误返回 503。只使用短信专用应用凭据临时取令牌，再用该令牌读取配置指定的短信账号。仅当认证成功、返回账号完全相同且状态字段有效时返回 true。账号可访问不等于具备发送条件。此查询不检查签名审核或可用条数，不返回账号、令牌或其他提供方字段。
- 服务方拒绝、响应字段重复、账号不符、超时及响应无效均返回 502。不会把故障解释成未登录，不重试、不跟随重定向、不保存登录凭据。不会触发短信发送或支付。
- [通知中心](../../view/admin-ts/src/components/OnePassSmsLogin.vue)仅在有权限的管理员主动点击时查询。会话或授权变化时取消并清除结果。[路由测试](../test/admin-onepass-sms-http.test.ts)使用隔离数据库与模拟服务，[组件测试](../test/admin-onepass-sms-login-frontend.test.ts)检查切换账号及取消。

## 一号通账号回显核验

第 230 批修正[短信目录](../src/services/notification/OnePassSmsDirectory.ts)的账号归属核验。调用[模板申请记录](https://api.crmeb.com/docs/短信服务/API/模板申请记录.html)时，查询由平台配置的短信账号限定。服务方在响应信封、分页数据、单项记录或关联模板中回显账号时，每一处都须与请求一致。缺少非必需回显时仍按约定读取。账号信息接口的账号字段继续必填。应用授权与查询的外层响应如回显应用键，也须完全一致。应用模板查询仍按应用发出。错号、歧义或凭据混入不返回任何部分数据，不把上游原文写入错误。

[隔离测试](../test/admin-onepass-sms-http.test.ts)覆盖跨账号申请、空页、嵌套关联、重复键、空账号、错误应用授权及未回显账号的兼容读取。该核验没有增加远端申请或退出动作。

## 提交短信模板申请

[已签入的路由](../audit/legacy-route-authority.json)第 1307 和 1713 行分别是 POST `/adminapi/notify/sms/temp` 和 POST `/adminapi/serve/sms/apply`。旧表单和 [v6 对照](admin-legacy-v4-crosscheck.md)共同支持 title、content 和 type。标准版 [短信驱动](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/crmeb/services/sms/storage/Yihaotong.php#L170-L195)只用于补充服务请求格式。另一个版本的废弃标记不替代本项目路由。没有旧响应字节样本或真实提供方联测。

- [两个处理器](../src/controllers/api/v1/AdminSmsApplicationController.ts)分别要求显式 `sms_template_apply.manage` 或 `serve_sms_apply.manage`。普通平台管理员同时需要 `notification.manage`、`sms_application_form.view`、`sms_applications.view`。拒绝事业部、门店、数字菜单替代和跨站请求。原 GET 保持独立。
- 迁移端要求小写 UUID v4 的 `Idempotency-Key`。JSON 或 URL 编码表单最多 8192 字节，只接受三个字段。名称和正文各限 64 和 500 个字符，拒绝首尾空白、控制字符和尖括号。type 取 1 验证码、2 通知、3 推广。上述限制和回执字段是新增约定。
- [服务](../src/services/notification/OnePassSmsDirectory.ts)只用短信目录的专用配置。授权后确认短信账号一致、状态正常，复核当前权限并提交本地意向，再向 `sms_v2/apply` 发送表单。只有 HTTP 200 和业务 200 且无冲突回显才记录受理，返回 `data.request_id` 和 `data.submitted=true`。编号由客户端生成，仅用于核对这次请求。审核、签名和发送各自独立。
- 两处提交共享 `system_log` 中的意向与受理记录。按账号和规范化申请内容计算带密钥摘要，正文、令牌和凭据不写入操作日志。管理员权限事务串行决定是否允许发送，远端调用不占数据库事务。同人同号同内容有受理记录时直接回放。换人、换号提交相同内容或同号异参均拒绝。密钥轮换会改变摘要，轮换前须核对未决申请。相同内容即便审核不通过也不会自动重提。
- 远端失败、结果不明、受理后权限变化或回执无法提交时保留意向，需人工核验，当前没有自动补发或清除意向的入口。[后台组件](../../view/admin-ts/src/components/OnePassSmsApplication.vue)保留本次页面会话中的编号，支持只读分页核对。切换会话、撤权或离开页面后清空正文和记录。重新载入页面不会恢复草稿。
- [隔离 HTTP 测试](../test/admin-sms-application-http.test.ts)及[页面测试](../test/admin-sms-application-frontend.test.ts)使用合成身份和服务替身，不提交真实模板或发送短信。

## 开通短信服务和修改签名

[已签入的 1705、1709 两条路由](../audit/legacy-route-authority.json#L11012)及 [setting.js 第 85、770 行](../audit/express-author-source-binding-20261026.json)分别为 GET `/adminapi/serve/sms/open` 和 PUT `/adminapi/serve/sms/sign`。[公开控制器与驱动对照](admin-legacy-v4-crosscheck.md#服务开通相邻操作的证据)补足 sign、phone、code 与上游 verify_code 的对应关系。没有调用真实服务商。

- [处理器](../src/controllers/api/v1/AdminSmsSettingsController.ts)要求平台管理员有 notification.manage、sms_account.view，另需 serve_sms_open.manage 或 serve_sms_sign.manage。两项独立，数字菜单、模板提交和物流开通均不能代替。开通只接受 sign 查询。改签只接受 JSON 或 URL 编码表单中的 sign、phone、code，最多 2048 字节。手机号须匹配专用短信账号，验证码使用 4 至 8 位数字字符串并保留前导零。签名限 2 至 32 个字符，须含字母或汉字，不带签名括号和手机号。这些输入限制是迁移约定。
- 两种操作都要求带小写 UUID v4 的 `Idempotency-Key`。`X-Admin-Confirmed` 分别为 `sms-open`、`sms-sign`。在确认值后追加 `-check` 时只核对已记录的同人、同编号、同操作及同签名，改签只提交 sign。核对不会重发原操作。HEAD 在鉴权前返回 405。
- [专用短信服务](../src/services/notification/OnePassSmsSettings.ts)使用短信应用凭据及预期账号，开通前用该应用的 user/info 核实账号和 sms.open，要求返回的账号与配置手机号一致。如已开通且签名不同，改走改签。改签前后及开通后查询 [短信服务状态](https://api.crmeb.com/docs/短信服务/API/获取短信账号信息.html)。目标签名须与回查值相符，兼容服务商添加的 〖〗 或 【】。响应仅含 request_id、正常账号状态 status=1 和签名状态 sign_status，0 表示审核中，1 表示通过。这些是新增回执约定。开通前的平台账号绑定方式未做真实服务商联测。
- 提交前将意向写入 system_log，使用带密钥的账号与操作摘要。验证码不进入摘要、日志、查询或返回值。开通与改签共同检查账号最新意向和版本，拒绝换入口或换编号重发未决变更。外部请求不占用数据库事务，核对成功后再次校验权限并记入结果。服务拒绝、返回不明或本地回执失败时保留意向，无法通过原编号回查确认的需人工核验。修改 APP_KEY 前须复核未决请求。
- [通知中心](../../view/admin-ts/src/components/OnePassSmsSettings.vue)要求主动确认，提交后清空手机号及验证码，自动切到只核对状态的模式。可手工输入原签名与请求编号进行核对。签名是旧 GET 的查询字段，不能用于传输敏感信息。[页面测试](../test/admin-sms-settings-frontend.test.ts)和[HTTP 测试](../test/admin-sms-settings-http.test.ts)只使用合成数据。

## 短信公共模板与套餐报价

[多店版路由](../audit/legacy-route-authority.json#L9304)第 1309、1313 行指向 SmsPublicTemp/index 和 SmsPay/price。[公开控制器的公共模板](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/notification/sms/SmsPublicTemp.php#L44-L71)及[套餐查询](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/notification/sms/SmsPay.php#L57-L65)仍调用 publictemp 和 meal，但同版一号通驱动没有这两个方法。第 250 批另用旧 [Yunxin 的 publictemp](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/crmeb/services/sms/storage/Yunxin.php#L105-L110) 和 [meal](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/crmeb/services/sms/storage/Yunxin.php#L174-L180) 核对远端协议。该依据属于公开版本间的交叉核对，未取得多店版同版本的完整返回样本。

- [后台入口](../src/controllers/api/v1/AdminOnePassSmsController.ts)沿用平台通知读取授权。除超级管理员外，账号须有 notification.view（含现有管理权限继承）和对应的独立读取权限。拒绝事业部、身份覆盖、跨站、预取和非 GET 请求。请求前及远端返回后各核对一次当前授权，不在数据库事务中等待网络。
- GET `/adminapi/notify/sms/public_temp` 需 sms_public_templates.view。[公共模板页](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/admin/view/sms/sms_public_temp/index.php#L9-L46)区分拥有和未拥有，is_have 可省略、为空、0 或 1。远端 POST sms/publictemp 使用 multipart 表单，只投影 id、templateid、title、content、type、status 和 is_have。类型 1–3 显示验证码、通知、推广，其余数字类型显示空名称。保留模板编号前导零。拥有状态与筛选条件矛盾时拒绝整页。
- GET `/adminapi/notify/sms/price` 需 sms_price.view。[旧报价页面](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/admin/view/sms/sms_pay/index.php#L91-L98)和[选中套餐](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/admin/view/sms/sms_pay/index.php#L190-L214)使用 id、num 和 price。远端 GET sms/meal 只发 page 与 limit，无账号、令牌、类型或支付字段。报价用十进制字符串返回。无购买、扫码或支付回调。
- [旧目录服务](../src/services/notification/LegacySmsCatalog.ts)按[原驱动登录条件](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/crmeb/services/sms/storage/Yunxin.php#L49-L68)要求账号及令牌。服务端 CRMEB_LEGACY_SMS_ACCOUNT 和 CRMEB_LEGACY_SMS_WIRE_TOKEN 专用于此协议，后者为原驱动最终传输的 32 位小写十六进制令牌。后台不接收或计算账号密码，不回退到一号通应用、物流或其他短信凭据。两个远端地址均固定在 HTTPS sms.crmeb.net/api/sms/ 下，禁止重定向。未连接真实账号，也未证实旧服务在线可用。
- 两项默认第 1 页、每页 20 条，上限 100 条，最大偏移 100000。统一返回 count、data、page、limit。提供方必须有明确总数，校验分页一致性和页内重复编号。凭据缺失、超时、越界、服务拒绝或数据异常均不能伪装成空目录。[通知中心](../../view/admin-ts/src/components/LegacySmsCatalog.vue)按需加载，切换筛选和登录账号时清理结果。见[隔离 HTTP 回归](../test/admin-legacy-sms-catalog-http.test.ts)和[通知页组件测试](../test/admin-legacy-sms-catalog-frontend.test.ts)。

## 短信账号连接与退出

[多店版路由](../audit/legacy-route-authority.json#L9213)的 1289、1297 行对应 SmsConfig/save_basics 和 logout。[公开版本的配置和退出](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/notification/sms/SmsConfig.php#L40-L104)读写账号与令牌并清理缓存，[登录服务](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/services/yihaotong/SmsAdminServices.php#L93-L117)还会领取未拥有的公共模板。[旧驱动](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/crmeb/services/sms/storage/Yunxin.php#L105-L124)给出 publictemp 和 use 的表单字段。多店版的完整返回样本仍缺失。以下为第 251 批的迁移约定。

- [连接控制器](../src/controllers/api/v1/AdminSmsConnectionController.ts)限平台管理员。普通管理员需 notification.manage、sms_login.view、sms_account.view。登录另需 sms_connect.manage、sms_public_templates.view，退出另需 sms_logout.manage。数字菜单不授予这些变更权限。两个入口都校验同源、确认头和小写 UUID v4 格式的 `Idempotency-Key`，不接受查询、预取或身份覆盖。
- POST `/adminapi/notify/sms/config` 遵循[现行后台凭据限制](../src/controllers/api/v1/AdminNotificationController.ts#L149)，只启用 Worker 预置的账号，不收取 sms_token。`X-Admin-Confirmed` 为 sms-preview 时只提交 sms_account。[账号核验](../src/services/notification/SmsAccountSetup.ts)按已配置驱动执行。一号通 v2 检查应用登录和短信账号信息，旧短信账号读取全部公共模板，最多 1000 条。两者同时配置时账号必须一致。
- [通知中心](../../view/admin-ts/src/components/SmsConnectionPanel.vue)展示拟领取的模板。确认后用相同请求编号、sms-login 确认头和 sms_account、plan、targets 逐步提交。15 分钟核对凭据绑定管理员、账号、请求、连接版本、目录和所选模板。每步最多提交一个 sms/use，先在事务中记入领取意向，再向提供方发送表单。只允许已确认目标的拥有状态变化。若 remaining 大于零，需要继续查询。目录回读确认全部拥有后才记录登录成功。重复领取、锁定、目录变更或未决意向均不能跳过核验。遇到结果不明且目录仍未显示拥有时须另行核实，取消不会撤回已经领取的模板。更换 APP_KEY 前需核实未决意向。
- GET `/adminapi/notify/sms/logout` 必须携带 sms-logout 确认头，HEAD 返回 405。[连接记录](../src/services/notification/SmsConnection.ts)在 system_log 以独立类型记录摘要或退出状态。未写过记录时沿用原有服务端配置。退出后所有管理员的 is_login 返回 false，相关远端目录和变更返回 412，连接版本变化会阻止返回此前在途的结果。只有旧驱动时，用公共模板读取确认登录。退出不删除 Worker 密钥、不退出后台账号，也不改变注册验证码、订单通知或本地发送记录。该行为补充前文的登录状态约定。
- [HTTP 回归](../test/admin-sms-connection-http.test.ts)和[页面回归](../test/admin-sms-connection-frontend.test.ts)使用合成数据及替代提供方，未向外部领取模板或变更账号。

## 短信账号注册

[多店版路由](../audit/legacy-route-authority.json#L9265)第 1301 行把 POST `/adminapi/notify/sms/register` 指向 SmsAdmin/save。公开的[注册控制器](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/notification/sms/SmsAdmin.php#L52-L70)校验账号、密码、手机、验证码、站点和签名，[注册服务](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/services/yihaotong/SmsAdminServices.php#L59-L68)先对密码做摘要，[旧驱动](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/crmeb/services/sms/storage/Yunxin.php#L90-L99)向 sms/register 发送六个字段。第 252 批按这组证据实现旧短信注册。平台 serve/register 使用另一套协议。没有多店版同版本的完整注册回执。

- [后台控制器](../src/controllers/api/v1/AdminSmsRegistrationController.ts)仅限平台管理员。除超级管理员外需同时具备 sms_register.manage、sms_captcha.manage、sms_account.view、notification.manage。使用同源 JSON 请求和小写 UUID v4 的 Idempotency-Key。X-Admin-Confirmed 为 sms-register 时只接收 account、phone、url、sign、code。签名为一至八个汉字、英文字母或数字，至少有一个汉字或字母。验证码为四至八位数字字符串。
- [服务商请求](../src/services/notification/LegacySmsRegistration.ts)核对 CRMEB_LEGACY_SMS_ACCOUNT、CRMEB_LEGACY_SMS_REGISTRATION_PHONE 和 CRMEB_LEGACY_SMS_REGISTRATION_ORIGIN。域名为无尾斜线、端口或路径的小写 HTTPS 站点地址。手机号还须符合[短信验证码接收范围](admin-pending-integration-evidence.md#一号通账号验证码)。CRMEB_LEGACY_SMS_REGISTRATION_PASSWORD_DIGEST 是由运维预置的旧注册传输值，取去掉首尾空白的密码的 MD5 小写十六进制。它和查询令牌 CRMEB_LEGACY_SMS_WIRE_TOKEN 是不同的 Worker Secret。后台不接收密码，不写配置，不把注册当作登录、签名审核通过或充值。
- X-Admin-Challenge 必须对应同一管理员为该手机号最近一次成功申请的短信验证码，发送和回执均须在五分钟内。验证码是否正确由固定的 sms/register 端点判定。锁内先登记请求编号、发送编号和业务摘要，再在事务外提交表单。返回成功状态、未发现冲突字段且重新核权成功后登记 accepted。日志不包含验证码、密码、账号、手机号、站点或签名。未核实的请求保留 pending 并阻止同账号或同发送编号再次提交，需与提供方核对后另行处理。变更 APP_KEY 前须核实历史注册记录。
- [通知中心](../../view/admin-ts/src/components/SmsRegistrationPanel.vue)发码与提交分开确认，字段更改后清除验证码。结果不明时转入 sms-register-check 模式，只用原请求编号和空 JSON 对象核对当前管理员已完成的本地回执，无远端调用。校验成功返回 request_id 和 registered。路由或身份变化时清空表单。[HTTP 测试](../test/admin-sms-registration-http.test.ts)和[前端测试](../test/admin-sms-registration-frontend.test.ts)只使用合成数据和替代服务商。

## 旧短信套餐取码与通知

[多店版路由第 1315 行](../audit/legacy-route-authority.json#L9331)指向 `SmsPay/pay`。[旧控制器](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/admin/controller/sms/SmsPay.php#L70-L80)和[后续版本](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/notification/sms/SmsPay.php#L67-L85)由服务端附上管理员编号。[页面](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/admin/view/sms/sms_pay/index.php#L116-L137)展示微信支付码和有效时间。[云信驱动](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/crmeb/services/sms/storage/Yunxin.php#L200-L211)提供旧版取码地址及字段。[回调路由](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/route/api/route.php#L219)对应[通知处理器](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/api/controller/PublicController.php#L201-L219)，成功分支仅向申请人发送价格和短信条数。没有多店版完整响应样本。以下为本地迁移约定。

- [后台 POST](../src/controllers/api/v1/AdminLegacySmsPayController.ts) `/adminapi/notify/sms/pay_code` 限平台管理员。普通角色须同时具备 `sms_pay_code.manage`、`sms_price.view`、`sms_account.view` 和 `notification.manage`，拒绝旧数字菜单。仅接受 UTF-8 JSON 或表单的 `mealId`、`price` 十进制字符串、`payType=weixin`。同源确认绑定模式、页码、套餐、条数、价格、渠道及 UUID。页码和数量取自 `X-Sms-Price-Page` 和 `X-Sms-Price-Number`，每页 20 项。重查报价后才预留，出码前后核对权限和连接代次。
- [取码服务](../src/services/notification/LegacySmsPay.ts)要求旧目录专属凭据及 `CRMEB_LEGACY_SMS_NOTIFY_ORIGIN`，后者是固定的 Worker HTTPS 源，不能带路径、端口、查询或登录信息。向固定 `sms.crmeb.net/api/sms/mealpay` 提交 multipart 表单，禁止重定向、自动重试及调用端传入账号、回调或申请人。只展示经过校验的图片与时间。没有平台失效时间时仅展示 120 秒，不能据此重发。同账号和套餐的未知结果需人工核对。
- 辅助 POST `/api/sms/pay/notify` 不重复计入旧清单。通知 URL 携带限时 24 小时的单次申请凭据，依赖服务商原样保留查询参数。入口访问日志需屏蔽查询串。凭据绑定服务配置、连接代次、申请人、金额、数量和编号。平台提交 `order_id, status, price, num, pay_time, attach`，时间用 Unix 秒。仅接收状态 200，若取码时返回订单号则须一致。原通知重复提交只确认一次，拒绝跨申请重用订单。操作日志仅存申请标识、状态、期限和摘要。
- [通知中心](../../view/admin-ts/src/components/LegacySmsCatalog.vue)通过[独立客户端](../../view/admin-ts/src/api/legacySmsPay.ts)显式申请，再由本人以原参数及 `X-Sms-Receipt: read` 查询。查询不会取码或访问外部服务。页面以手动查询替代旧频道推送，离开时清理展示。`notified` 只表示收到通知，不能证明平台到账。没有修改余额、商城订单或支付状态。[HTTP 合成回归](../test/admin-legacy-sms-pay-http.test.ts)和[页面运行回归](../test/admin-legacy-sms-catalog-frontend.test.ts)不连接真实账号，未验证旧服务在线能力。
