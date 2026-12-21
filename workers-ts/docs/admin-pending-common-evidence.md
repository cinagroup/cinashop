# 管理端通用动作及 ERP 运行时复核

按[旧路由快照](../audit/legacy-route-authority.json)的请求方法和完整路径核对。第九批后，管理端通用组在[逐项清单](../audit/legacy-api-continuation-20261211.json)中还有 40 项，另有 8 项 ERP 静态漏扫。下面列明业务证据和仍需验证的效果。所有组均保留在原待补数内，未变更退役和占位分类。

第十四批新增[本地渠道分类](admin-legacy-work-channel-category.md)的两个表单及三项写入，本组余 35 项。渠道码批量归类及第十五批的五项历史查询原属其他企微组。第六十三批接入[本人菜单搜索和待办提醒](admin-legacy-header.md#本人菜单搜索与待办提醒)两项，本组余 33 项。第六十八批接入[历史客户计数](admin-legacy-work-client-count.md)，余 32 项。第九十六批接入[登录页展示](#登录页展示)，本组余 31 项。下表保留当时的分组与证据。

## 管理端通用组

下列路径省略 `/adminapi/`。管理首页的菜单、站点标识、ERP 开关、版权展示和本人退出见[实际接入合同](admin-legacy-header.md)。

| 数量 | 旧动作 | 已知事实与需要补的证据 |
| ---: | --- | --- |
| 8 | GET `login/info`、`ajcaptcha`、`captcha_pro`，POST `ajcheck`、`login/secure`、`mobile_login`、`reset_pwd`、`verify` | [旧请求](../test/fixtures/php-admin-source/src/api/common.js)只给出滑块验证的方法和透传参数。已接入登录页展示、滑块、[图片验证码](#平台和供应商登录图片验证码)。已接入[密码和短信双重验证](#后台密码和短信双重验证)。第 181 批补入[短信登录与密码重置](#管理员短信登录与重置密码)，独立授权且不跳过验证码。 |
| 2 | GET `index`、`r` | 旧清单第 51 和 53 行目标为 Test/index 和 Test/rule。第 239 批依据第 53 行的业务名称接入[后台路由地址](#后台路由地址)。[多店版路由](../audit/product-rule-author-source-binding-20261026.json)第 22 至 57 行将 index 放入无需授权组，标为“测试地址”，没有说明响应或副作用。公开 [v4.6.0](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/Test.php#L8-L14) 和 [v6.0.0](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/Test.php#L16-L22) 中同名方法为空，第 284 批核对多店版，后台 Test/index 仅含注释，列为已确认空动作。供应商同名控制器文件缺失，仍缺依据。 |
| 2 | GET `jnotice`、`menusList` | [消息调用](../test/fixtures/php-admin-source/src/api/common.js#L44)是无参数读取，未给出消息分组、已读范围和角色过滤。Common/menusList 与 SystemMenus/menus 的目标不同，缺少可对照的树字段、选项范围和调用方样本。 |
| 10 | GET `auth`、`check_auth`、`crmeb_copyright`、`crmeb_order/:orderId`、`crmeb_product`、`crmeb_verify`，POST `auth_apply`、`crmeb_login`、`crmeb_order`、`crmeb_pay` | 商业授权与服务商交易缺站点主体、授权范围、服务商订单归属、签名和回执合同。后台登录、公开展示配置、商城订单均不能代替服务商授权。未发起真实请求。 |
| 1 | POST `copyright` | [公开 v4](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/Common.php#L374-L414) 和 [v6](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/Common.php#L343-L375) 的 saveCopyright 都提交 copyright、copyright_img，使用 nncnL_crmeb_copyright 和 nncnL_crmeb_copyright_image 两项。当前[展示读取](../src/services/system/CopyrightDisplay.ts)使用 copyright_context、copyright_image，PC 页脚另属分类 74。仍需确认多店版写入键、商业授权条件、图像归属和缓存清理范围，不能跨分类套用公开版定义。 |
| 2 | GET `download`、`backup/download` | 第 174 批接入[一次性下载加密备份](admin-database-catalog.md#下载已批准的加密分卷)，限独立归档授权指定的平台管理员。第 240 批在通用 download 接入[下载平台素材原图](#下载平台素材原图)，其他文件来源未核实。 |
| 1 | POST `live/room/add` | [直播服务](../src/services/wechat/WechatLiveService.ts)已有房间、商品和主播同步及本地可见性操作。第 176 批接入[直播商品重新提审与撤回](admin-live-goods-review.md)。第 177 批接入[微信商品删除与直播间导入](admin-live-goods-review.md#删除和导入直播商品)。第 178 批接入[从平台商品生成草稿](admin-live-goods-review.md#生成直播商品)。第 179 批接入[商品添加提审和修改](admin-live-goods-review.md#保存微信直播商品)。第 180 批已接入[创建微信直播间](admin-live-goods-review.md#创建微信直播间)，采用逐场确认的迁移合同。 |
| 5 | GET `work/channel/cate/create`、`work/channel/cate/:id/edit`，POST `work/channel/cate`，PUT 和 DELETE `work/channel/cate/:id` | [渠道目录守卫](../test/enterprise-wechat-channel-catalog.test.ts#L104)与[旧入口测试](../test/admin-purchased-label-alias.test.ts#L67)保留目录读取及未开放操作的约束。缺少分类归属、重名、引用中删除与表单提交合同。 |
| 3 | POST `work/channel/code`、`work/client/count`、`work/group_template_chat` | 第六十八批接入[历史客户计数](admin-legacy-work-client-count.md)。[企业微信目录](admin-legacy-work-directory.md)能核验已有对象。第 190 批接入[渠道码创建](admin-legacy-work-directory.md#创建渠道码)。第 191 批接入[客户群群发任务创建](admin-legacy-work-template-history.md#创建客户群群发任务)。限定单群主、明确选群和立即创建文本任务。定时、附件及实际送达另计。 |

## 登录页展示的证据边界

[供应商登录信息](../src/controllers/supplier/SupplierController.ts#L206)与后台同为 Login/info。[当前后台登录页](../../view/admin-ts/src/pages/Login.vue#L69)从[公开站点配置](../src/services/system/PublicBrandingService.ts#L93)读取轮播图、站点名、登录标志和图标。两者未确认旧后台登录前的完整返回值，尤其是上传额度、站点地址、验证挑战和授权信息。第九十六批仅投影现行已公开的登录页展示字段。未复制供应商默认值，未扩大登录前可见的配置范围。已登录路由仍逐条验证鉴权。

## ERP 的八条静态缺项

[静态脚本](../scripts/route-parity-audit.ts#L93)给 ERP 的 tsFiles 是空列表。[应用入口](../src/app.ts)已挂载[ERP 路由](../src/routes/erpapi.ts)，八个目标在本轮前已存在。保持脚本和数字不动，在清单 erpRuntimeReview 中独立分组。本轮新增数为零。

- 三条授权路径为 GET `/erpapi/auth`、`/erpapi/auth/call_back` 和 `/erpapi/auth/access_token`。授权与回调使用[连接服务](../src/services/erp/ErpConnectionService.ts)。令牌读取另需 `erp.connection.secret.read`。仅有连接管理权限的账号不能读取令牌。
- POST `/erpapi/stock/callback` 在[回调服务](../src/services/erp/ErpService.ts)复核查询签名、连接与库存事实。仅在范围、SKU 和可用数量均符合时调用[库存写入](../src/services/erp/ErpStockService.ts)，不满足策略或数量不一致则记录 `pending_inventory_policy`。重放仍按原操作状态处理。
- POST `/erpapi/order/deliver_callback` 已支持[默认店自营整单发货](#默认店自营整单发货)。尚无映射的发货和取消保留 `pending_order_mapping`。`/erpapi/order/cancel_callback` 对[可定位的外部取消记录](#erp-取消记录与整单归属)写入 `pending_cancellation_review`。`/erpapi/refund/receive_callback` 对[确认退仓的自营售后单](#erp-退仓确认与售后预占)记录 `pending_refund_review`，其余缺少映射的事件仍待核。HTTP 503 不能计为完成。
- GET `/erpapi/product/syncProduct` 的[控制器](../src/controllers/erp/ErpController.ts)保留空请求 503。第 266 批开始，指定款式与平台分类、素材的已授权请求可[预览并确认真实写入](admin-pending-growth-evidence.md#从聚水潭导入平台商品)。历史运行时清单和静态计数仍按原始取样口径保留。

[合成运行时测试](../test/legacy-erp-runtime-inventory.test.ts)逐个比较实际应用的处理函数，并验证未登录、未签名、回调缺参、管理权与秘密读取隔离，以及导入不可用。没有向供应商请求令牌、同步生产库存或变更订单。

### 库存最终复核修复

同一测试另用固定合成连接和外部响应替身运行签名查询、请求解析、事实投影、真实 SQL 操作回执与库存事务。隔离 PGlite 的原始结果数组包含驱动提供的 `count` 元数据。原来 SKU 身份的最终比较把它带进严格 JSON 检查，匹配的库存更新也会以 400“ERP JSON 数组无效”回滚。现由查询边界复制完整有序行集合，保留每项的主键、商品 ID 与编码，再按原比较规则复核。没有放宽外部 JSON 检查或跳过最终身份比较。

验证包括跨店拒绝、重复 SKU、数量不一致待核、库存与累计库存、商品总数、单笔流水、已完成重放与冲突重放。发货、取消和退仓在重复回调后仍各有一条待核回执，未记作业务完成。该测试未验证原生 PG16 的跨连接锁、连接注册和服务商实际响应。库存修复属于既有运行时入口，不增加静态路由数。

### 回调与外部记录核对

第 293 批修正了[外部记录的分页与归属检查](../src/services/erp/ErpProviderFacts.ts)。库存、发货、取消和退仓复查只请求第一页。即使 has_next 为 false，第二页也可能遗漏同号分单或仓单。旧响应可以省略分页统计。提供时，page_index 与 page_count 必须同为 1，data_count 等于本页实际条数，page_size 是不小于本页条数且不超过请求上限的整数。订单和库存上限 100，退仓上限 50。

如响应的业务数据、单条记录或商品行声明 app_key，必须与已授权连接相符。归属冲突返回 HTTP 409，分页矛盾返回 HTTP 503，均不占用操作号、不写入履约或库存记录，也不确认旧成功回执。[合成回调联测](../test/legacy-erp-runtime-inventory.test.ts)核对无分页统计的重放、已发货后重新核验和退仓前置订单查询中止。

[事实查询服务](../src/services/erp/ErpProviderFacts.ts)在请求库存前核对默认店及平台绑定，在请求订单前检查退仓店铺授权与行来源。订单页存在未授权店铺或其他订单的商品行时，整页拒绝。发货和退仓核对内部订单、商品行身份与数量上限，发货另核对运单、承运商与物流编码。退仓还要核对对应店铺、唯一入库单和逐行实收数量。请求缺少行标识时，仅允许订单中该编码唯一的行，并沿用查得的行标识复核入库单。

这里保守拒绝合并来源订单及多张入库单。未确定本地分单、付款主体或售后写入授权前，一致的外部记录仍按原合同待核。[运行时用例](../test/legacy-erp-runtime-inventory.test.ts)同时核对拒绝前后的全部 SQL 操作记录，避免错误回调占用操作号或改变历史回执。此修复不改变八条 ERP 静态缺项。

## 登录页展示

[原路由清单](../audit/legacy-route-authority.json#L4282)第 38 行指向 `Login/info`。[已签入的路由正文](../audit/bargain-records-source-binding-20261027.json)将它放在无需授权的接口组，并注明“后台登录页面数据”。未取得旧响应样本。[现有登录页](../../view/admin-ts/src/pages/Login.vue#L71)从公开品牌配置消费五个字段，兼容入口只输出这五个字段，原调用地址不变。

* [GET /adminapi/login/info](../src/controllers/api/v1/AdminLoginBrandingController.ts) 不要求登录，不消费会话或签发登录凭据。HEAD 同权。拒绝查询、正文、目标账号和商户选择，不接受写方法。响应禁止缓存。
* 单条只读查询仅取平台的六个展示配置，按排序和 ID 降序取各键首条。`site_name` 限 100 字，`login_logo`、`site_logo_square`、`ico_path` 为单项图片，`admin_login_slide` 去重后最多五张。`site_url` 只用于旧图片路径的站点来源。仅规范附件编号由现有[附件服务](../src/services/system/AttachmentService.ts)签名。禁用外部调用，不允许请求选择或签名资源。缺少合法展示值返回空串或空列表，查询或签名失败返回 503。
* [HTTP 测试](../test/admin-login-branding-http.test.ts)使用合成配置验证门店隔离、重复配置、无效素材、额外输入和签名失败。[鉴权测试](../test/admin-legacy-live-handlers.test.ts)固定新增公开路径、方法和处理器，并保留此前 454 条受保护入口的整体摘要、身份中间件和无凭证拒绝断言。该读取不决定是否需要滑块、短信或其他登录验证。

## 平台登录滑块

旧路由第 26、28、30 行和[旧调用](../test/fixtures/php-admin-source/src/api/common.js)能证明公开 GET `ajcaptcha`、POST `ajcheck` 和 POST `is_captcha` 的用途及方法。未取得完整旧报文及加密插件协议。以下为[登录页](../../view/admin-ts/src/pages/Login.vue)和[新调用端](../../view/admin-ts/src/api/loginCaptcha.ts)共同采用的合同。旧端需适配。只新增前两项，策略接口原已注册，本次修正固定关闭的行为。

* 未设置 `ADMIN_LOGIN_CAPTCHA` 或值为 `off` 时，策略返回 `is_captcha: false`，保留原密码登录。值为 `blockPuzzle` 时启用滑块，`imageCode` 启用下述图片验证码。其他配置值拒绝请求。前端在策略加载成功前不提交凭据，失败可重试。服务端对 `/adminapi/login` 和 `/api/admin/login` 都独立执行策略，保留既有来源、账号限流和密码验证。
* GET 只接受 `captchaType=blockPuzzle` 和 `clientUid`（小写 UUID v4），返回挑战令牌和两张本地生成的 PNG，坐标基准宽 310、高 155，滑片宽 48。POST 校验只接受 1024 字节内的 JSON，字段为 `captchaType`、`clientUid`、`token`、`account`、`pointJson`。坐标为序列化的对象，横向整数容差 3 像素，纵向为 0。校验请求不携带密码。
* 签发和校验按来源各限每分钟 12 次。挑战有效期 120 秒，取得挑战后即使坐标错误也消耗该次机会。成功产生的 `captchaVerification` 在 60 秒内通过 `X-Login-Captcha` 交给密码登录，密码错误也需重新验证。Redis 使用带过期时间的条件写入及原子取删，密钥摘要绑定来源、浏览器标识及随机令牌，登录凭据另绑定去除首尾空白的账号。存储或限流故障时不放行。该滑块是额外的交互校验，不替代密码或多因素认证。
* [合成测试](../test/admin-login-captcha-http.test.ts)覆盖两条登录入口、过期、并发、跨浏览器和账号、PNG 解压、失败边界及 Pages 转发。未接入真实账号、缓存或外部服务。供应商与商城沿用各自策略。

## 平台和供应商登录图片验证码

[旧路由清单](../audit/legacy-route-authority.json)分别将后台第 48 行的 `GET /adminapi/captcha_pro` 和供应商第 31 行的 `GET /supplierapi/captcha_store` 指向 Login/captcha。后台原文将其列在无需授权的接口组，与滑块和短信验证分开。未取得旧图片、会话传参或校验报文，以下为当前[后台](../../view/admin-ts/src/pages/Login.vue)和[供应商](../../view/supplier-ts/src/pages/Login.vue)使用的协议，旧插件需要适配。

- 两端各自设置 `ADMIN_LOGIN_CAPTCHA` 或 `SUPPLIER_LOGIN_CAPTCHA`。仅 `imageCode` 启用该方式。`POST /is_captcha` 在本端返回 `is_captcha: true` 和 `captchaType: imageCode`。原有关闭、滑块策略响应保持不变。不能通过客户端选择降级。
- [签发](../src/controllers/api/v1/AdminLoginCaptchaController.ts)只接受一个小写 UUID v4 查询参数 `clientUid`。拒绝 HEAD、预取、跨站标记、身份覆盖和请求正文。返回 `captchaType`、随机 `token`、原始 PNG 的 Base64 字段 `originalImageBase64` 及 `expires_in: 120`。图像为本地生成的 180 × 52 像素六位数字，允许前导零。禁止缓存，无登录令牌或 Cookie。
- [验证](../src/services/auth/LoginPuzzle.ts)复用本端的 `POST /ajcheck`，1024 字节内的 JSON 严格包含 `captchaType`、`clientUid`、`token`、`account` 和六位 ASCII 数字字符串 `code`，不传密码。按应用、来源限流，签发和校验各每分钟 12 次。挑战原子取删后再检查格式及答案。Redis 保存带密钥的摘要及过期时间，不保存明文答案。错误答案和过期凭据均须重新获取。
- 登录证明独立于滑块证明，关联应用、来源、浏览器、随机标识和目标账号。60 秒内经 `X-Login-Captcha` 交给本端密码登录，一次消费。策略切换、存储故障或校验失败均不放行。图片码只增加交互校验，不提供独立的身份因子。开启下述双重验证时，在 `login/secure` 消费图片校验凭据。
- [合成测试](../test/admin-login-captcha-http.test.ts)实跑两个客户端、后台 Pages 转发及 Worker，验证 PNG 解压、前导零、错误与过期、并发、策略切换、应用隔离和账号绑定。使用限流、Redis 与密码服务替身，不访问真实账号。

## 后台密码和短信双重验证

[归档路由与 SystemAdminServices](../audit/admin-profile-source-binding-20261025.json)的 route/admin.php 第 40、42 行分别指向 Login/secure 和 Login/verify。服务的 secure 方法校验账号密码并返回脱敏的 phone 和 secure_key。[安装 SQL](../audit/pc-base-author-source-binding-20261028.json)中 system_secure_type 的说明明确为账号密码加短信验证码。未取得旧管理端控制器的完整报文。新旧客户端需核对以下适配，未沿用按管理员编号生成的固定键，也不在第一步增加登录次数。

* 迁移端由 Worker 绑定 `ADMIN_LOGIN_SMS=required` 显式启用。未设置或 `off` 保留原密码流程，其他值拒绝。未自动读取旧库开关，迁移原先启用双重验证的站点需要同步该策略。策略接口 `POST /adminapi/is_captcha` 开启时另返 `system_secure_type: 1`。[登录页](../../view/admin-ts/src/pages/Login.vue)和[客户端](../../view/admin-ts/src/api/loginSms.ts)只在内存中保留挑战。供应商登录独立。
* [入口](../src/controllers/api/v1/AdminController.ts)三步均要求 JSON，限制 4096 字节，按来源和账号限流。第一步 `POST /adminapi/login/secure` 只收 account 和 pwd，按当前策略一次消费滑块或图片证明，校验平台管理员密码，返回前三后四的脱敏号码和随机 secure_key。仅限启用、未删除、无关联租户的管理员，需要已绑定手机。挑战 120 秒内有效。
* `POST /adminapi/verify` 只收 account 和 secure_key。原子取删密码证明，复核绑定，不接受外传手机号。[发送服务](../src/services/admin/AdminLoginSms.ts)复用[短信额度](../src/services/admin/AdminSmsBudget.ts)，在事务内锁定、复核当前身份并写脱敏审计记录。提交后使用已有阿里云签名通道同步发送一次，要求显式配置 ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE 和原有短信服务凭据。服务商接受后记录 100，失败记 130。未确认结果不自动重发。服务商接受不证明用户收到短信，后续缓存故障也无法撤销发送。成功返回 sent 和剩余有效秒数 expires_in。
* `POST /adminapi/login` 和 `POST /api/admin/login` 同时强制收 account、secure_key、六位字符串 code。两个阶段的证明分开存放，Redis 中仅存 HMAC 摘要及期限，绑定随机键、来源、浏览器、验证码策略、账号、管理员、密码散列和手机。短信码最长 300 秒，一次尝试，错码须重来。通过后才签发后台令牌、记录登录并读取菜单。此双重验证策略启用时，同时关闭下述短信登录和重置入口。
* [合成 HTTP 与数据库测试](../test/admin-login-sms-http.test.ts)执行真实 bcrypt、PGlite 查询和短信签名，替换外部 HTTP、Redis 和令牌桶。[登录页面测试](../test/login-image-client.test.ts)覆盖图片码后继续短信、密码清除与最终会话写入。未访问真实账号或发送短信。

## 管理员短信登录与重置密码

[旧路由和服务快照](../audit/admin-profile-source-binding-20261025.json)中 `route/admin.php` 第 34、36 行为 Login/mobileLogin 和 Login/resetPwd。`SystemAdminServices.php` 第 64 至 94、136 至 138 行按手机查管理员并执行登录，第 444 至 450 行按手机重设密码散列。未取得旧控制器的完整请求、发码流程和回包。下面是[登录页](../../view/admin-ts/src/pages/Login.vue)和[两条入口](../src/controllers/api/v1/AdminPhoneAccessController.ts)采用的迁移合同。

**启用范围**。默认关闭。Worker 私有绑定 `ADMIN_PHONE_ACCESS` 为 JSON 数组，每一项依次为管理员数字编号、账号、已独立核验的绑定手机号和用途（`login`、`reset` 或 `both`）。编号、账号和号码分别唯一。格式错误或重复时整组关闭。不能仅凭历史导入的手机号启用。要求已配置图片码或滑块、Redis、登录限流和原有短信服务。`ADMIN_LOGIN_SMS=required` 优先，两条手机路径都不可用。`is_captcha` 只向平台登录页返回可用用途，不返回名单。仅匹配未删除、已启用、非事业部、无租户关联的唯一平台管理员。资料修改不自动扩展授权。

| POST 路径 | 申请短信 | 核验成功 |
| --- | --- | --- |
| `/adminapi/mobile_login` | `step=send` 和 `phone` | `step=confirm`、`phone`、`secure_key`、`code`。写入登录次数、时间和审计，返回常规管理员会话、权限和菜单 |
| `/adminapi/reset_pwd` | 同上，用途与登录隔离 | 确认字段另加 `new_pwd`、`conf_pwd`。只更新密码和审计，返回 `reset=true`，需重新登录 |

[验证服务](../src/services/admin/AdminPhoneAccess.ts)使用来源及账号限流、同源后台校验、无缓存和严格 JSON 输入。首次请求消费与号码绑定的 `X-Login-Captcha`。有效格式的请求统一返回 `accepted=true`、随机 `secure_key` 和 `expires_in=300`。后台通过 waitUntil 复核身份、锁定短信额度并记录脱敏发送信息，事务外向原有模板通道尝试一次。受理不代表已发送或收到。号码不符、超额、发送或缓存失败不产生有效证明，不自动重发。

Redis 只保存带期限的摘要，绑定用途、请求号、手机号、来源、浏览器、验证码策略、管理员行及版本。核验原子取删，一次试码。数据库写入前加锁复核身份和期限。密码至少 12 个字符、最多 72 字节，两次输入必须一致，不能沿用原密码。使用 bcrypt 成本 12，改密后[管理员鉴权](../src/middleware/admin-auth.ts)会拒绝原密码版本的 JWT，之前的待用验证码也不能使用。旧令牌桶按自身期限清理。数据库审计和业务变化同事务提交，后续令牌存储失败不会撤销已经记录的登录事件。

见[隔离 HTTP 测试](../test/admin-phone-access-http.test.ts)与[登录组件测试](../test/login-image-client.test.ts)。未启用任何实际账号，未发送真实短信，未验证托管部署下后台任务的实际投递时延。

## 默认店自营整单发货

[ERP 发货服务](../src/services/erp/ErpDeliveryService.ts)只处理已签名且经供应商再次查询的真实快递回调。按[既有订单映射](../src/services/erp/ErpOrderScope.ts)、[订单字段](../src/models/schema/order.ts)和[合成报文](../test/legacy-erp-runtime-inventory.test.ts)取严格交集。以下是本轮 TS 支持的范围，历史生产数据中的标识含义和供应商状态枚举仍需另行核实。

- 默认店在连接上只有一条平台自营绑定。只接受单个供应商订单，订单和明细状态均为 `sent`。`so_id` 必须同时等于本地 `order_id` 和 `erp_order_id`，`o_id` 等于 `erp_id`。不拆下划线、不推断父单、不创建映射。没有匹配项、上游仍未发货、缺行号或仅发部分数量时保留待核结果。
- 仅支持已付款、已完成供应商分配、待发货的普通快递单。核对商品行集合、行归属、编码、规格、库存拆分余量、未退款数量和订单总数。`outer_oi_id` 必须与快照规格身份一致。同一商品编码可有多条不同规格。隐藏重复映射、子单、委派、退款、已有运单及履约分支均不得接管。
- 外部请求在事务前结束。映射列没有唯一约束，只有初查存在候选才用 `NOWAIT` 表锁阻止订单别名、商品和退款等并发插入。对同表写入有短时互斥，锁冲突按未确认处理。复用[包裹核验](../src/services/admin/AdminLegacyDispatchScope.ts)、当前启用的快递公司目录、[履约事务](../src/services/supplier/SupplierFulfillmentService.ts)和[操作回执](../src/services/erp/ErpOperationService.ts)。写后核对完整订单、发货履历、操作号和唯一待投递通知，复核连接和租约。任一环节失败时整笔回滚。
- 已提交的相同事件返回 `{status:200,msg:"ok"}`，不重复通知或发货。已记录的待核事实和范围按[原 SQL 保护](../src/migrations/maintenance/0181_erp_connection_lifecycle.sql)保持不变。无范围的历史事件不能通过重放改绑到后来出现的订单。范围或请求不一致时拒绝，需重新核对供应商事实。
- 发货校验冲突返回 HTTP 409。所有 ERP 推送保留明确的 HTTP 拒绝状态和限流，未知异常返回 HTTP 503，避免数据库失败被旧应用的 HTTP 200 错误包装误认为成功。测试覆盖篡改写后运单、回执失败、授权撤回及重试，供应商和连接使用合成替身。未调用真实物流、通知或资金服务。

静态清单保留八项，`pendingOrderMapping` 继续标明存在未映射路径。取消已能登记一部分对应的订单，尚缺当前供应商终态合同以及付款和库存回退授权链。退仓的分单、非平台和历史无预占情形尚无唯一匹配依据。实收记录不能单独授权退款。

## ERP 取消歧义与库存重放

[外部事实投影](../src/services/erp/ErpProviderFacts.ts)处理取消请求时只有 `so_id`，没有指向具体分单的 `o_id`。上游若返回多张同号订单，即使都属于同一授权店铺也返回 409，不新增或更新待核回执。单张订单仍需核实取消终态与资金、库存退回的权限。继续返回待核，不对订单执行撤销。

[操作回执](../src/services/erp/ErpOperationService.ts)在返回历史结果前比对请求、授权范围版本、上游完整事实及本地映射。库存的事件标识由店铺、商品编码和上游版本确定，同一版本可能出现库存明细改变或编码重新归属。两者都拒绝复用旧成功回执。已发货订单离开待发货集合后沿用[发货回执专用核对](../src/services/erp/ErpDeliveryService.ts)。待核记录再次领取前还要核对连接、回调授权及凭据版本，变化后返回冲突并保留原记录。

[合成运行时测试](../test/legacy-erp-runtime-inventory.test.ts)用同店两张同号订单、相同可用库存但新增采购量、店铺授权版本变化和 SKU 编码转移复现边界。逐项核对回执、库存及流水。该修复不改变 ERP 八项的静态计数。

## ERP 退仓和订单行身份

[事实查询服务](../src/services/erp/ErpProviderFacts.ts)对订单查询和退仓查询中商品行上提供的非 null `so_id` 逐行核对。必须与回调订单号完全一致，不能用一致的 `raw_so_id` 掩盖另一订单的 `so_id`。同样，退仓响应若给出非 null 的 `outer_as_id`，必须与回调的外部售后单号一致。空串、错误类型或其他单号均在领取回执之前拒绝。

[隔离回归](../test/legacy-erp-runtime-inventory.test.ts)覆盖了错误售后号、行订单号冲突及两个订单字段冲突。三个退仓用例修复前均返回 503，修复后要求 409 且操作账本不变。没有本地订单的重试补充一致的外部售后号和行订单号时仍沿用同一回执。外部字段缺失不能证明本地退款条件，符合现有核对条件的退仓继续保留待核状态。本批没有发起退款或更改库存，也未将 ERP 项从静态待补清单中扣除。

## ERP 库存回调时效

[库存回调](../src/services/erp/ErpService.ts)沿用[上游查询](../src/services/erp/ErpProviderFacts.ts)开始时的秒级时间。查询、商品匹配和操作领取共享 30 秒时限。领取后检查时间，进入[库存写事务](../src/services/erp/ErpStockService.ts)后再次检查，在锁定 SKU、商品及同商品所有规格后以及库存、流水、完成回执回读后复查。拒绝超时和时钟倒退导致的负时长。重新取得操作租约不会更新原查询的时间。

[合成回归](../test/legacy-erp-runtime-inventory.test.ts)在商品匹配后推进 31 秒、完成回执写入后推进 31 秒或回拨 2 秒。三项修复前均返回 HTTP 200，修复后均返回 409。匹配阶段过期没有领取记录。已领取后过期保留先前独立提交的 observed 记录，库存、累计库存、商品总量、流水和完成状态一起回滚。模拟原租约到期后重新查询并提交同一事件，只有一条库存流水。使用单连接内存 SQL 与模拟上游，没有实际推送或调整商品。这里不证明上游在时限内不会改变，也不改变 ERP 静态漏扫的八条记录。

## ERP 库存查询和流水一致性

[外部库存查询](../src/services/erp/ErpProviderFacts.ts)把每批商品编码拼成逗号分隔的 sku_ids。[库存回调解析](../src/services/erp/ErpInput.ts)在读取连接之前逐项检查，拒绝含逗号、仅空白或首尾有空白的编码，返回 400。拒绝整批，避免隐式拆分或修改商品标识。订单和退仓的数组查询不受此限制。

[库存写事务](../src/services/erp/ErpStockService.ts)按本次 INSERT 返回的主键记录预期流水。更新商品总数和操作回执后，在同一事务内回读这些主键并逐字段比较。流水缺失、重复主键或字段变化会返回 409，与商品、SKU 和回执完成状态一同回滚。已经领取的回执保留 observed 状态。数量未变的商品不写流水，不计入 updated。

[隔离测试](../test/legacy-erp-runtime-inventory.test.ts)使用合成回调和 PGlite，在更新商品后通过触发器分别篡改和删除新流水。修复前两次均返回 200，修复后核对全部写入的回滚、租约到期重试及成功重放。另测入库、出库和不变的三个 SKU，打乱供应商顺序，重放同一版本后再接收同数量的新版本。仅前两个 SKU 各有一笔流水。未访问外部 ERP 或生产数据库，静态缺项继续单列。

## ERP 库存响应店铺归属

[库存事实查询](../src/services/erp/ErpProviderFacts.ts)先验证回调各行指向连接的默认店铺，并核对平台绑定。对上游返回的每个分页对象和每行 inventorys，若出现 shop_id，则必须是与该默认店铺一致的数字编号。另一店铺、字符串、零或显式 null 都拒绝整批，返回 409。保留原来不带该字段的库存响应。校验通过的可选字段不加入操作摘要，重试时补入或省略一致的编号仍指向原回执。

[隔离测试](../test/legacy-erp-runtime-inventory.test.ts)中，回调和响应页属于 9 号店，第二行却属于 99 号店。修复前返回 HTTP 200。现于本地商品匹配前拦截，覆盖页和行分别冲突、库存与流水不变、已完成回调夹带外店数据及同店重试。只使用模拟查询、合成回调与 PGlite，未连接外部 ERP。

## ERP 退仓确认与售后预占

[退仓处理](../src/services/erp/ErpReturnService.ts)只处理签名与连接校验通过、默认店唯一平台绑定的自营快递整单。重新查询的一张已发货订单和一张已收货仓单需要共同确认店铺、订单、售后号与实物行。回调和仓单的退货数量逐行相等，原发货量可以更大。行上另给出的订单、店铺和仓单标识也须与所属记录一致。`sent` 和 `received` 是当前合成用例覆盖的状态，未验证真实供应商响应。

订单已同意退货，用户已填写退货物流的售后单须与订单同属一个用户。用[原有数量预占](../src/services/order/RefundQuantityReservation.ts)核对行主键、购物车编号、原数量和当前预占计数。仓单必须回显外部售后单号，缺少回显、历史无预占或尚未收货时只保留待匹配观察。拒绝冲突的身份、隐藏别名、赠品、委派和拆单。历史无范围回执不能改绑。

本地事务复核连接、授权范围与 30 秒时效，将实物行和数量绑定到操作回执，并在订单历史写一条 `erp_return_received`。回读检查原单、售后、购物车、回执和历史。相同回调复核后复用首次记录，回执或历史冲突返回 409。成功记录实收仍返回 503 和 `pending_refund_review`，没有自动付款、退库存、释放预占或更改售后状态。退款授权及资金处理仍待补。

[合成回归](../test/legacy-erp-runtime-inventory.test.ts)使用隔离 PGlite、签名 HTTP 请求和替代的连接与供应商响应，覆盖部分数量、重试、错店错行、重复售后号、未确认状态、预占失效、触发器改写与超时回滚。未验证原生 PG16 跨连接竞争。

### 从处理中到实收的版本核对

同一仓单的较早 `processing` 观察可以与新 `received` 回执共存。仅支持可按正安全整数排序、严格早于实收版本的历史记录。以原始请求、完整发货事实和仓单明细复算每个历史版本的业务键和摘要，并核对授权和空范围。只允许仓单状态与版本发生变化。任一身份或数量不一致、版本倒退或无法排序均拒绝。单次最多核对 50 个处理中的版本，超限拒绝。首次确认后仅复用相同回执，不允许第二次实收。

隔离用例先保留两次处理中的回执，再确认第三版。修复前第三版误报 409。修复后只新增一条绑定售后范围的待审核回执和一条收货历史，前两条回执保持原样。实际供应商的版本语义仍需核实。

## ERP 发货回执写入后的复核

[整单发货](../src/services/erp/ErpDeliveryService.ts)在领取回执前保留订单和商品行原值。写入发货状态、日志、通知和最终回执后，立即执行延迟约束，再检查订单身份和物流字段、整组实物行、拆单与退款、两条发货历史、唯一通知及操作回执。提交前还要核对履约归属、连接授权与观察时效。已确认的相同回调仍复用回执。

[隔离测试](../test/legacy-erp-runtime-inventory.test.ts)在最终回执更新后通过 SQL 触发器改写物流单号。修复前响应为 200，修复后为 409。另测了更换 SKU、改写历史、删除通知和超过 30 秒才完成回执，均要求事务回滚，恢复后可以正常重试。退仓另复用[自营商品快照校验](../src/services/admin/AdminSelfOperatedOrderScope.ts)，排除其他用户或供应商别名及配送员归属。

## ERP 回执重试上限

[操作表](../src/migrations/maintenance/0181_erp_connection_lifecycle.sql)限制同一事件的领取次数为 1 至 100。此前第 101 次回调尝试写入越界次数，导致丢失待核回执的通用 503 响应。[领取逻辑](../src/services/erp/ErpOperationService.ts)在申请下一次租约前检查次数。已达上限的未映射订单或策略待核库存，在原正文、事实、范围和授权均有效时只读返回同一个待核回执，仍为 503。已过期租约等不完整情形保持未确认，不能重新写入或报告业务成功。

[合成回归](../test/legacy-erp-runtime-inventory.test.ts)给测试表加上与原表相同的次数约束，覆盖取消、发货、退仓从第 99 次到第 100 次及后续重试、改动正文和凭据轮换。库存另测了上限处的数量变更、超期租约及流水不变。

## ERP 取消记录与整单归属

[取消处理](../src/services/erp/ErpCancellationService.ts)只对回调签名、回调凭据、平台绑定和订单复查全部通过的请求登记待核记录。[聚水潭旧版订单状态表](https://open.jushuitan.com/document/2147.html)中有 `Cancelled` 状态。此处只按该拼写记录复查到的状态，不推断未验证的同义值。现用 POP 单笔查询的全部状态及其最终性仍要核实。状态未命中、无唯一平台候选时不会创建已绑定的取消记录。授权或订单身份冲突直接拒绝。

[整单核对](../src/services/erp/ErpPendingParcel.ts)与发货共用订单号、内部单号、实物行、规格和数量检查，限已付、未发货、无退款、无拆分的默认店自营快递整单。取消另排除履约委派、配送员、运单任务、发货历史和通知。上游合并单号、原订单号或页面身份冲突在[外部事实投影](../src/services/erp/ErpProviderFacts.ts)即拒绝，覆盖发货、取消与退仓，包括已完成发货的重试。

在同一事务内写入可从订单历史查看的 `erp_cancel_review` 和绑定整单商品行的回执。历史不含原始备注。回读检查未发货订单、明细、操作、审核记录、连接授权和 30 秒时效。相同重试复用同一回执，冲突或写入漂移回滚。继续返回 503 待核，未执行退款、回补库存或取消本地订单。[隔离回归](../test/legacy-erp-runtime-inventory.test.ts)以合成订单经过签名请求和 PGlite 事务，不访问真实供应商。

## 一号通用户信息与公共短信模板复核

已签入的 [setting.js](../audit/express-author-source-binding-20261026.json) 第 73 至 79 行说明 `serve/info` 查询平台用户，无请求参数。[公开 API 清单](https://api.crmeb.com/docs/快速入门/API概况.html)列出的 `sms_v2/info` 是短信账号信息，无法证明与平台用户相同。[短信模板字段](https://api.crmeb.com/docs/短信服务/API/获取短信模板.html)中的 `plat` 表示发送平台，不能据此判定模板公用。两项仍保留待补。

### 取消与发货冲突

[整单服务](../src/services/erp/ErpPendingParcel.ts)独立核对绑定到当前本地单号的操作回执和订单历史。发货时发现已绑定的取消或审核历史，取消时发现已绑定的发货或发货历史，均返回 409。即使其中一条记录缺失，另一条也会阻止冲突写入。已发货订单退出待发货集合后，取消路径仍先核对其历史。履约事务与取消审核在最终回执写入后再次检查，避免同一事务中的后续写入造成两种相反结果。

[合成回归](../test/legacy-erp-runtime-inventory.test.ts)分别复现了审核后误发货、发货后记录无范围取消和回执触发器写入取消历史。修复后验证原历史、订单、商品、通知和回执均未变化，已提交发货仍可正常重试。没有绑定本地订单的处理中观察不阻止后续有效发货。

## 后台路由地址

[已签入的旧路由源](../audit/bargain-records-source-binding-20261027.json)中 route/admin.php 第 53 行将 `GET /adminapi/r` 标为“查看路由地址”。没有 Test/rule 的响应快照或旧访问范围证明。迁移采用下列受限合同，不开放匿名调试，也不将其他 Test 方法类推为健康检查。

[后台运行历史页](../../view/admin-ts/src/components/RouteDirectory.vue)按需查询[当前后台注册目录](../src/controllers/api/v1/AdminRouteDirectoryController.ts)。平台管理员在一致的只读事务内复查登录、有效期和分部，普通角色须同时具备 `legacy_runtime.view` 和独立的 `route_directory.view`。旧数字菜单不能授予后者。仅纳入本路由器带管理员鉴权且有明确基础权限映射的模板，按本人实时权限筛选。返回 `list[{method,path}]` 和筛选后 `count`，按地址和方法排序。只表示基础权限与注册关系。业务前提、附加权限和运行时可用性仍以目标接口为准。页面不发起目标操作，关闭、修改条件或身份变更即清空结果。

查询支持大写方法、最长 120 字符的地址子串、正整数页码和每页 1 到 100 条，默认第 1 页每页 20 条。拒绝冒用租户、方法覆盖、正文、重复键、额外字段和错误编码。目录不包含公开登录、通配兜底、其他接口域、控制器名称或实际请求参数。见[合成 HTTP 与页面测试](../test/admin-route-directory-http.test.ts)。

## 下载平台素材原图

[旧路由源](../audit/bargain-records-source-binding-20261027.json)的 route/admin.php 第 44 行标明 `GET /adminapi/download` 调用 PublicController/download 下载文件。没有原参数、文件来源和授权有效期证明。本次限于[素材中心](../../view/admin-ts/src/pages/system/AttachmentLibrary.vue)能确认的 R2 原图。仅接受列表中的 `att_id`，要求已登录平台管理员。普通角色同时持有 `attachment.view` 和独立的 `attachment_download.view`。不接受路径、网址、任意对象键、租户标头、范围或其他参数。加密备份仍走专用授权。

[下载处理器](../src/controllers/api/v1/AdminAttachmentDownloadController.ts)按[上传服务](../src/services/system/AttachmentService.ts)的作用域、图片类型、规范引用、平台对象键和 10 MiB 上限校验，读取私有对象时不持有数据库事务。核对对象键、平台归属、大小、类型和文件头，再开启只读快照复核登录、权限及文件绑定。失效、删除、换绑或元数据不符均不返回内容。对象存储错误返回通用不可用信息。下载使用固定的图片编号和格式生成文件名，禁用缓存和类型嗅探，不使用原始文件名。

[前端](../../view/admin-ts/src/api/attachmentDownload.ts)校验会话、响应格式、文件名与完整长度后才启动保存。旧格式文件、视频、用户、客服和供应商素材未纳入。见[合成测试](../test/admin-attachment-download-http.test.ts)。

## 商业授权的查询和申请

[旧后台 system.js](../audit/config-class-author-source-binding-20261025.json) 第 365 至 489 行保留了服务商请求。`auth` 和 `crmeb_copyright` 为无参数 GET，产品、验证码和订单查询透传 params，订单查询另有路径 ID。登录、申请、创建订单和再次支付透传 data。客户端将 `crmeb_copyright` 标为申请版权。另有 `getCrmebCopyRight()` 和 `saveCrmebCopyRight(data)`，分别调用 GET 和 POST `copyright`。这些调用未给出保存字段、服务商票据、返回结构或写入授权依据。第 282 批仅修复了[展示读取](admin-legacy-header.md#版权展示字段)。

第 284 批只读核对多店版 Common。`check_auth` 和 `auth` 分别委托授权校验与获取方法。版权查询和保存委托不透明的内部方法，保存接收 `copyright` 和 `copyright_img`。`crmeb_verify`、`crmeb_login`、`crmeb_order`、`crmeb_order_info`、`crmeb_pay` 和 `crmeb_product` 未在该控制器直接声明，尚不能排除继承或动态分派。未解密授权逻辑。

第 292 批仅核对多店版两层类的继承声明、trait 引入和六个方法及 __call 的分派关系。Common 第 35 行继承 AuthController，后者第 15、26 行指向 crmeb/basic/BaseController。两层均未发现 trait 引入、六个同名方法或 __call。[已存档的基类记录](../audit/rule-20261014/php-sources.json)将下一层标为 Swoole Loader 编码，未作运行验证。未读取或解密该层内容。[路由核对](../test/legacy-api-continuation-ledger.test.ts)保留第 83 至 93 行的六个未确定目标，区分创建订单与读取指定订单。仍缺实际分派、供应商服务协议、业务身份和订单归属依据，不能认定为六个空方法。

三处声明按含换行的 UTF-8 原始行计算 SHA-256，供获授权的复核人比对。

| 相对文件与行号 | SHA-256 |
| --- | --- |
| app/controller/admin/Common.php L35 | c74f4925a4528abf01c37f1d7850f3a756a87c7363ae166840fe2a0869249efb |
| app/controller/admin/AuthController.php L15 | b6d1c262dfff1b23a05a65cf44fcb6cc143b03c6957e707c18868a5f40c6971c |
| app/controller/admin/AuthController.php L26 | 0ab05fef23aa3f6dca2ff268e71286ca74c5d297dedb4ef8b9e4464113870cfe |

对[后台路由快照](../audit/legacy-route-authority.json)第 75、81 行另作只读复核。两个控制器方法的 SHA-256 均与[增量清单](../audit/legacy-api-continuation-20261211.json)的 controllerReview.adminMethodSha256 一致。

| GET 路径 | 已确认的委托 | 尚需核对 |
| --- | --- | --- |
| /adminapi/check_auth | Common/check_auth 调用本对象的 checkAuthDecrypt | 校验的凭据来源、有效期、失效或校验失败的响应 |
| /adminapi/auth | Common/auth 调用本对象的 getAuth | 安装身份、查询条件、返回字段及是否持久化授权 |

Common 与直接父类 AuthController 均未声明这两个被调用的方法。现有证据只能确认委托，不能确认下一层如何分派，也不能据此认定查询只读。没有将平台版权展示配置当作授权结果。复核未执行 PHP 或解密基类。

第 286 批核对多店版 Common/auth_apply 与直接调用的 SystemAuthServices/authApply，后者方法 SHA-256 为 `c906149ceaec3661261c315738f689f0fe6f40d073a9736753a21b2c69085f4e`。[申请解析器](../src/services/admin/AdminCommercialApplication.ts)保留 company_name、domain_name、phone、order_id 逐项必填顺序、captcha 默认空串。产品版本包含 min 时 label 默认 2，否则默认 3。域名只有在根域名前恰好一个 www 时才移除此前缀，按旧规则区别 com.cn、net.cn、org.cn、gov.cn、edu.cn。该转换只用于组装申请，不证明域名归属。

[合成用例](../test/admin-commercial-application.test.ts)同时固定迁移端收紧的边界。要求由已核对的安装身份提供版本，拒绝客户端跨版本指定 label、外带请求头字段、非规范小写域名、重复 JSON 键与非明确回执。旧服务把 status 400 视为失败，未给出成功状态完整枚举。解析器暂只接受数值 200，不能据此确认已经取得商业授权。缺服务商对请求头的身份约定、申请主体与订单的绑定、版本来源及重复提交核对依据。未接入 POST，未发送企业信息或申请。

第 289 批只读复核已授权的同一服务方法。申请通过 HTTP 明文地址提交，服务的第三个传输参数来自内部身份逻辑。未获得服务商确认的 HTTPS 申请地址、请求头规则或无身份头的适用条件。不能只替换协议、透传后台令牌或跳过身份检查。申请解析现在检查原始数字，拒绝小数舍入后看似合法的版本标识与成功状态。未调用该地址。

第 255 批后继续核对 [GET auth 和 POST auth_apply 的多店版目标](../audit/legacy-route-authority.json#L4434)。这两项仍在管理端待补中，未接通授权服务。

- 公开标准版 [v4.6.0](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/Common.php#L46-L110) 和 [v6.0.0](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/Common.php#L48-L88) 均按域名、版本和产品标识向服务商查询授权，通过后写入 cert_crmeb。该 GET 有数据库写入和授权凭据处理。前者还有域名替换重查，两个版本的重查行为不同。多店版的产品标识、授权域名绑定、密钥保存与撤销均需独立证明，不能由请求 Host 直接决定授权主体。
- [标准版申请](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/Common.php#L93-L122)涉及企业、域名、电话等信息，默认产品标识与同版查询使用值不同。尚缺多店版申请主体、产品标识及重复提交处理合同。没有将公开版产品编号写入本项目，也未发送企业或站点数据。

[多门店版去版权流程](https://doc.crmeb.com/pro/crmebprov2/7091)区分直接提交已有授权码和微信扫码登录。扫码后还要区分已经购买和需要生成订单的情况。[旧路由源](../audit/bargain-records-source-binding-20261027.json)中 route/admin.php 第 75 至 95 行把 `crmeb_verify` 描述为授权验证码，`crmeb_copyright` 的注释为查询，操作名为申请。页面流程无法确定验证码参数、具体接口是否写入凭据、订单与站点如何绑定，或支付成功的验证标准。保留这组待补，不将站点展示配置当作授权结果。

## ERP 库存跨批次重复上报

[库存事件](../src/services/erp/ErpService.ts)以店铺及整批 SKU 编码和版本形成业务键。只要增减一行，整批键就会变化。原实现会接受在其他批次已提交的同版 SKU，即便该 SKU 的实物数量和锁定数量已同时变化。

[写入事务](../src/services/erp/ErpStockService.ts)取得 SKU 身份锁及库存行锁后，按同一连接、店铺、编码和上游版本查询已提交回执。重复行需要具有相同的授权范围版本、商品和规格主键、上游库存明细及当前本地可用量。完全一致时保留同批其他新行的处理，不为重复行再写库存流水。若本地销售已改变库存或上游明细发生漂移，整批返回 409，先前独立领取的 observed 记录继续保留。不同上游版本沿用既有流程，未假定版本可排序。

[隔离回归](../test/legacy-erp-runtime-inventory.test.ts)以三个规格模拟单行和重叠批次。原实现对同版本、同可用量但锁定量变化的批次返回 200。用例还核对后续销售、整批无副作用及新版本的商品合计和实际流水。该修复不更改 ERP 静态计数。

## ERP 已发货回调的重复确认

已发货订单离开待发货集合后，[发货回调](../src/services/erp/ErpDeliveryService.ts)仍须核验已提交回执绑定的订单。旧处理在找不到待发货候选时主要依赖回执和供应商事实，订单被重新打开、改绑到另一 UID 或更换运单时可能继续返回成功。

现在以同一条查询核对原平台自营整单、客户、ERP 双重单号、物流公司和运单、商品行及其规格、数量、快照归属、两条发货历史与原通知事件。隐藏别名、拆单、相反的取消证据、关键记录缺失或不一致均拒绝，返回 HTTP 409。只读复核后再检查连接授权和时限。重试不重新发货，不重写历史或补发通知。允许订单正常收货、评价完成、用户隐藏、后续售后和通知状态推进。

[合成回归](../test/legacy-erp-runtime-inventory.test.ts)覆盖上述变更和正常晚到的重复回调。此项修复已注册的 `POST /erpapi/order/deliver_callback`，不计入静态新增项。

## ERP 库存回执的重复确认

`POST /erpapi/stock/callback` 对同批重试重新查验上游库存和本地 SKU 映射。原逻辑核对授权范围和观察内容后，对标为已提交的库存回执直接确认成功，未检查回执结果是否可能由库存写入产生。合成库中的 11 种异常结果均复现 HTTP 200。

[事件服务](../src/services/erp/ErpOperationService.ts)在已存在回执、事务内再次授权和提交时检查库存专属约束。对外结果只允许 `updated`，取值为 0 至该批映射数之间的整数，不能带支付、残留租约、错误状态或相互矛盾的时间。上游库存维度必须受支持，可用量必须与回调一致。即使将待核对库存改标为已提交，也不能绕过数量核对。冲突返回 409，不把异常内容传给上游。

[合成用例](../test/legacy-erp-runtime-inventory.test.ts)仅在隔离表中构造历史异常。既有正式数据库迁移 0181 仍限制终态更新。原流水没有事件外键，不能单靠当前库存证明当时实际变动了几行。旧版回执没有关联流水 ID，同批重放仍按原有计数和事实检查，不回填或重新扣减。混入其他 SKU 形成新批次时仍走上文跨批次检查。静态缺项统计不变。

第 281 批的[流水核验](../src/services/erp/ErpStockLedger.ts)将新版标识写入首次领取后不可更改的 `scope`。原始流水按 ID 排序，在业务回执中保存其 ID 和摘要。摘要覆盖整行、连接、业务事件、原始请求与观察范围。提交和同批重放时按主键复查，零变动同样保留空集合的摘要。流水缺失、数量或方向被改写、用另一条同内容流水替换、新版证据缺失都会返回 409。正常后续销售不影响原事件。流水 ID 和摘要不进入响应。既有数据模型、0181 约束和旧版回执均保留。

## ERP 未匹配订单的回执重试

[发货、取消和退仓回调](../src/services/erp/ErpService.ts)在没有本地订单映射时只记录外部事实。此前三类合成回执在 `scope={}` 且已有业务结果的情况下仍返回 HTTP 503 和操作信息，重领时也未检查旧结果。未匹配的观察不能携带业务完成、支付或外部事件编号。

[事件服务](../src/services/erp/ErpOperationService.ts)在重领前检查状态和租约。已释放的观察只允许 `pending_order_mapping`。持有租约时错误码必须为空。写待核记录时再次逐字段核对原领取记录。冲突返回 409，不传递异常的业务结果，不续租。正确的待核重试仍返回 503。已匹配的发货回执继续走整单和物流核对。

[合成测试](../test/legacy-erp-runtime-inventory.test.ts)对每种回调构造七种不一致记录，验证错误响应、操作记录、订单、历史和通知。另在发货事务内模拟领取后凭据版本或结果变化，要求回滚。只在隔离表中修改合成回执，不更改正式迁移中的终态保护。

## ERP 库存提交前的延迟写入

[库存服务](../src/services/erp/ErpStockService.ts)原先在完成回执后检查 SKU、商品及库存流水，数据库仍可在提交时执行延迟约束触发器。[合成回归](../test/legacy-erp-runtime-inventory.test.ts)分别延迟修改流水数量、增加 SKU 库存和删除完成回执，修复前这三类请求都返回 HTTP 200。

现在完成回执后先执行 SET CONSTRAINTS ALL IMMEDIATE，再核对连接授权、操作原始字段、更新计数和已保存的完整回执，最后按原规则逐项复查库存、流水、商品合计、SKU 归属和观察时限。另有用例在商品更新时改写回执领取次数。发现冲突返回 HTTP 409 并回滚本次业务事务，先前已领取的观察仍保留。故障解除且租期届满后重试及再重放，最终只有一份完成回执和一条库存流水。

## ERP 授权链接和换取凭据

[三条旧 GET](../src/controllers/erp/ErpController.ts)与连接管理接口共用[连接服务](../src/services/erp/ErpConnectionService.ts)。登记后，平台管理员凭 erp.connection.manage 请求 /erpapi/auth，指定 connection，取得签名参数和 jump_url。仅有管理权不能通过 /erpapi/auth/access_token 读取凭据，后者独立检查 erp.connection.secret.read。分区账号无法获取平台授权链接、管理连接或读取原始令牌。仅令牌读取接口保留旧 msg 字段，管理列表及审计均不返回令牌。

/erpapi/auth/call_back 按原协议验签并在事务内领取一次性授权码。相同连接的有效交换租约会阻止另一个回调重复访问提供方。外部换取凭据期间不持有管理员或连接锁。返回后重新检查当前管理员、配置、连接、原授权行、租约期限和已有凭据。成功时加密保存新版本，消费本次授权记录、递增连接版本并写审计。旧版本签发的未消费链接失效。原先激活的连接重新授权后回到 enrolled，旧店铺范围撤回，须用新凭据重新证明店铺归属。

[授权核验](../src/services/erp/ErpAuthorization.ts)将读取令牌和绑定店铺所需的凭据与原始已消费状态对照。原状态缺失、来源不一致、已撤回或仍在换取时，拒绝提供令牌。提供方异常或交换中失去授权均不以 HTTP 200 确认成功。写入前后检查状态及审计，未完成的交换只保留失败或超时记录。失败后申请新链接，不能用旧授权码重试。

[隔离 HTTP 用例](../test/legacy-erp-authorization-http.test.ts)用临时密钥、真实管理员 JWT、0181 合成结构及拦截的网络响应复现了旧链接覆盖凭据、分区越权、授权码摘要漂移和失效记录仍可读取令牌的问题。另覆盖并发交换、重复授权码、权限撤销、连接绑定变化、异常响应及延迟触发器。测试未连接真实账号。该运行时结果不更改静态缺项口径。

## ERP 库存与商品导入的授权复核

[库存推送联测](../test/legacy-erp-authorization-http.test.ts)从管理端登记连接开始，使用实际生成的回调地址、合成授权码和已核验的店铺，连续两次签名推送同一 SKU。库存按可用量 7 − 2 写成 5，只生成一笔库存流水。回放仍须通过有效授权。授权被标记为失败时，回调在调用上游前返回 503。

[操作快照](../src/services/erp/ErpOperationService.ts)与[商品导入](../src/services/erp/ErpProductImport.ts)共同校验凭据引用的已消费授权。完整授权记录参与快照比较和预览版本计算，授权码摘要不对外返回。库存查询期间记录发生变化，返回 409 且不创建回执。若在库存更新后由延迟约束改变授权，回滚主商品、规格、流水与完成状态，只保留前一事务的观察记录。商品预览后原授权变化也须重新预览，不能用旧版本生成草稿，见[商品导入联测](../test/admin-erp-product-import-http.test.ts)。

## ERP 订单回调和库存回执的提交检查

[三条订单回调](../test/legacy-erp-authorization-http.test.ts)使用登记连接给出的真实路径与一次性回调凭据，外部接口替换为合成订单与退仓数据。发货仅为已付款的匹配整包写入一次快递信息、历史和待发通知。取消与退仓只保留核对记录并返回 503，退款申请、支付状态和预留数量不变。重复请求不产生新记录，授权失效后不再查询提供方。

库存首次领取、释放待核库存及再次领取可以独立于后续写入提交。延迟触发器在回读之后改写凭据版本时，原先甚至能继续写入库存并返回成功。[回执服务](../src/services/erp/ErpOperationService.ts)现在在相应事务中先执行延迟检查，再核对完整凭据、授权和回执。首次领取失败不留记录，释放失败保留上一事务的原租约，重试失败保留原待核状态。

## ERP 回调地址轮换和撤回

[连接服务](../src/services/erp/ErpConnectionService.ts)在列表、绑定、轮换、停用和撤回响应里按同一规则判断原始授权是否有效。轮换只替换回调凭据，已核验的店铺和有效授权仍可用。停用和撤回无需先取得有效的上游令牌。变更前锁定现有凭据和关联授权，在审计写入后逐一核实，审计触发器不能另行修改凭据或恢复已撤回状态。

[合成联测](../test/legacy-erp-authorization-http.test.ts)在首次库存写入后轮换，核对四个地址，确认原库存地址被阻断，新地址重放不会新增流水。停用后禁止令牌读取和库存回调。未完成授权或授权已经失效也能撤回。

## ERP 编号延迟关联后的整单发货

发货推送早于本地 ERP 编号关联时，旧流程先保存空范围记录，补齐关联后同一推送又因范围变化被拒绝。现在[首次观察](../src/services/erp/ErpOrderMapping.ts)只为唯一已付、没有 ERP 编号的平台自营订单保留摘要。摘要绑定当时的授权、订单和商品行，排除随后需要填入的两个 ERP 编号。没有原始摘要的旧记录不能据此发货。回调不替商家设置这两个字段。

再次推送必须先重新查询上游，通过[默认店整单发货](../src/services/erp/ErpDeliveryService.ts)的完整校验，并与原摘要、回调、上游事实及授权版本相符。原观察必须已释放租约且未耗尽领取次数。在原事件锁内另建唯一的关联回执，记录原观察的完整摘要。原记录保持不变，发货、通知、历史和关联回执同事务回读。重放仍逐项核对已发货事实。

[隔离联测](../test/legacy-erp-authorization-http.test.ts)覆盖两次待核后关联、一次发货、多次重放，核对买家、金额、商品行、租约、次数、版本、缺少旧摘要和事务内原记录漂移。

## ERP 编号延迟关联后的取消和退仓

[取消](../src/services/erp/ErpCancellationService.ts)和[退仓](../src/services/erp/ErpReturnService.ts)的原始推送如果已经取得明确的上游终态，但本地尚无 ERP 编号，会在同一事务保存并释放待匹配记录。首次观察必须能够定位唯一的已付平台自营订单才可保留[本地摘要](../src/services/erp/ErpOrderMapping.ts)。退仓还要求唯一的同人同单售后申请，摘要同时绑定申请、退货单号和商品行。原记录不包含用户资料明文。

编号关联完成后，重试须重新取得相同的上游事实，再按各自流程核对未发货状态或真实退仓预留。原待匹配记录单独保留，关联记录只写入一次待核历史。退仓去重时仅单独排除这条已经验证的原记录，最多 50 条较早的处理中记录仍逐条核对。两个入口继续发送 503 待核结果，不自动退款，不修改支付、库存和预留。移除关联后不能重新领取旧记录。

[合成 HTTP 回归](../test/legacy-erp-authorization-http.test.ts)核对建立关联、再次推送、移除关联、金额或退回运单变化以及审计触发器改写原回执。

## ERP 整单商品与下单快照

[合成 HTTP 回归](../test/legacy-erp-runtime-inventory.test.ts)复现了购物车快照 ID 与订单行不一致时首次发货和重放仍成功、取消仍进入待核的问题。[整单校验](../src/services/erp/ErpParcelIdentity.ts)现在检查行号、购买数量、商品、规格标识和编码。旧快照从 `productInfo.attrInfo.code` 取码，同时要求各处提供的标识一致。拒绝把数组转换为字符串。首次请求及重放的冲突均返回 409，不新增履约、待核记录或通知。

[新下单](../src/services/order/StoreOrderCreateService.ts)只为适用的普通平台配送商品保存扣库存语句返回的 `sku.code`。不从报价或回调时的在售资料补码。旧订单没有编码时仍拒绝。新版快照须在同一事务中匹配[购买记录](../src/services/order/PurchaseOriginEvidence.ts)和[实物明细](../src/services/order/PurchasePhysicalOriginEvidence.ts)，包括购买人、行号、商品、规格、数量和积分。整单必须采用同一格式，禁止混入活动行和赠品。

[待发货及取消](../src/services/erp/ErpPendingParcel.ts)、[已发货重放](../src/services/erp/ErpDeliveryService.ts)和[退仓](../src/services/erp/ErpReturnService.ts)共用校验。保留已支付、分配完成和 ERP 编号已关联等限制。取消和退仓仍只记录待核，回调不执行退款。合成测试使用延迟触发器在写回执时改变实物记录，三种操作都拒绝并回滚。[原生下单测试](../test/erp-checkout-parcel-postgres.test.ts)区分报价时、扣库存时及后续改码三个时点，须在专用 PG16 夹具运行。

## ERP 请求方法和应用入口

[运行时清单](../test/legacy-erp-runtime-inventory.test.ts)逐项比较 PHP 快照、正式应用的路由表和最终处理器。原先 `POST /erpapi/auth` 落到应用默认处理器，返回 HTTP 200。对于依赖 HTTP 状态的发送方，这会造成错误确认。[ERP 路由](../src/routes/erpapi.ts)现在从已注册的八条路径取出允许的方法。除应用层处理的跨域预检外，路径正确但方法错误返回 405 和 Allow，未知路径返回 404，均禁止缓存。

[授权和回调](../test/legacy-erp-authorization-http.test.ts)、[商品导入](../test/admin-erp-product-import-http.test.ts)及运行时清单中的 ERP 请求统一经过 `createApp()`，验证实际挂载和全局响应策略。使用隔离数据库与合成上游。保留空导入请求 503、已确认导入的预览和写入、待核回调 503 等原有业务断言。

## ERP 回调和供应商响应的 JSON 边界

四个已注册的旧回调分别接收库存、发货、取消和退仓事件。带合成签名的测试中，原逻辑把 JSONP、非 UTF-8 声明、重复 charset、声明 gzip 的明文当作 JSON，并将小数舍入后的 6 当作库存数量。共 17 次进入了本应跳过的连接查询。原供应商响应还接受把 application/json 写在其他类型参数中的内容，并可能把 `1e-500` 下溢后的 0 当作成功码。

[输入](../src/services/erp/ErpInput.ts)和[供应商传输](../src/services/erp/ErpProviderPolicy.ts)要求 application/json，允许单个 UTF-8 charset。回调只接受未压缩正文。签名核验后，正文超出 256 KiB 或 UTF-8 非法时返回 HTTP 400，流读取异常仍按服务故障处理。拒绝的上游响应和超时后才返回的流会被取消，错误不向外回显。

[业务 JSON 解析](../src/utils/business-json.ts)在验证重复字段、层数和节点数时也检查原始数值。解析结果如果为整数，先核对原小数点与指数对应的所有小数位。`6.000` 与 `60e-1` 可正常使用，`6.00000000000000001` 和非零下溢拒绝。保留 ERP 专用的 PHP 数值及字符串限制。见[输入测试](../test/erp-input.test.ts)、[传输测试](../test/erp-protocol.test.ts)、[应用回归](../test/legacy-erp-runtime-inventory.test.ts)及[两个历史文件的独立还原证明](../test/fixtures/app-erp-json-predecessors-20261220.json)。
