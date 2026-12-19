# 管理端通用动作及 ERP 运行时复核

按[旧路由快照](../audit/legacy-route-authority.json)的请求方法和完整路径核对。第九批后，管理端通用组在[逐项清单](../audit/legacy-api-continuation-20261211.json)中还有 40 项，另有 8 项 ERP 静态漏扫。下面列明业务证据和仍需验证的效果。所有组均保留在原待补数内，未变更退役和占位分类。

第十四批新增[本地渠道分类](admin-legacy-work-channel-category.md)的两个表单及三项写入，本组余 35 项。渠道码批量归类及第十五批的五项历史查询原属其他企微组。第六十三批接入[本人菜单搜索和待办提醒](admin-legacy-header.md#本人菜单搜索与待办提醒)两项，本组余 33 项。第六十八批接入[历史客户计数](admin-legacy-work-client-count.md)，余 32 项。第九十六批接入[登录页展示](#登录页展示)，本组余 31 项。下表保留当时的分组与证据。

## 管理端通用组

下列路径省略 `/adminapi/`。管理首页的菜单、站点标识、ERP 开关、版权展示和本人退出见[实际接入合同](admin-legacy-header.md)。

| 数量 | 旧动作 | 已知事实与需要补的证据 |
| ---: | --- | --- |
| 8 | GET `login/info`、`ajcaptcha`、`captcha_pro`，POST `ajcheck`、`login/secure`、`mobile_login`、`reset_pwd`、`verify` | [旧请求](../test/fixtures/php-admin-source/src/api/common.js)只给出滑块验证的方法和透传参数。登录说明和验证挑战的公开字段、签发和消费条件、短信绑定账号、重置后的令牌失效范围仍需确认。不能直接复用已登录的个人资料读写，也不能跳过挑战。 |
| 2 | GET `index`、`r` | 旧清单第 51 和 53 行目标为 Test/index 和 Test/rule。方法名称不足以确认响应、可访问环境或已退役。 |
| 2 | GET `jnotice`、`menusList` | [消息调用](../test/fixtures/php-admin-source/src/api/common.js#L44)是无参数读取，未给出消息分组、已读范围和角色过滤。Common/menusList 与 SystemMenus/menus 的目标不同，缺少可对照的树字段、选项范围和调用方样本。 |
| 10 | GET `auth`、`check_auth`、`crmeb_copyright`、`crmeb_order/:orderId`、`crmeb_product`、`crmeb_verify`，POST `auth_apply`、`crmeb_login`、`crmeb_order`、`crmeb_pay` | 商业授权与服务商交易缺站点主体、授权范围、服务商订单归属、签名和回执合同。后台登录、公开展示配置、商城订单均不能代替服务商授权。未发起真实请求。 |
| 1 | POST `copyright` | 展示键已确认，写入涉及的授权条件、允许字段、图片归属、缓存失效与审计尚待确认。 |
| 2 | GET `download`、`backup/download` | 仍需文件来源、备份所有者、敏感数据导出权限、一次性下载标识和保留期。未开放任意路径或远端地址。 |
| 7 | DELETE `live/goods/del/:id`，GET `live/goods/audit/:id`、`live/goods/resestAudit/:id`，POST `live/goods/add`、`live/goods/create`、`live/room/add`、`live/room/add_goods` | [直播服务](../src/services/wechat/WechatLiveService.ts)已有房间、商品和主播同步及本地可见性操作。仍需区分本地 ID 和微信侧 ID、提交与重审状态、创建房间与添加商品的远端成功回执及重试边界。 |
| 5 | GET `work/channel/cate/create`、`work/channel/cate/:id/edit`，POST `work/channel/cate`，PUT 和 DELETE `work/channel/cate/:id` | [渠道目录守卫](../test/enterprise-wechat-channel-catalog.test.ts#L104)与[旧入口测试](../test/admin-purchased-label-alias.test.ts#L67)保留目录读取及未开放操作的约束。缺少分类归属、重名、引用中删除与表单提交合同。 |
| 3 | POST `work/channel/code`、`work/client/count`、`work/group_template_chat` | 第六十八批接入[历史客户计数](admin-legacy-work-client-count.md)。[企业微信目录](admin-legacy-work-directory.md)能核验已有对象。渠道码创建和群发仍需企业主体、统计范围、可见成员、外部请求或回执去重等各自的证据。 |

## 登录页展示的证据边界

[供应商登录信息](../src/controllers/supplier/SupplierController.ts#L206)与后台同为 Login/info。[当前后台登录页](../../view/admin-ts/src/pages/Login.vue#L69)从[公开站点配置](../src/services/system/PublicBrandingService.ts#L93)读取轮播图、站点名、登录标志和图标。两者未确认旧后台登录前的完整返回值，尤其是上传额度、站点地址、验证挑战和授权信息。第九十六批仅投影现行已公开的登录页展示字段。未复制供应商默认值，未扩大登录前可见的配置范围。已登录路由仍逐条验证鉴权。

## ERP 的八条静态缺项

[静态脚本](../scripts/route-parity-audit.ts#L93)给 ERP 的 tsFiles 是空列表。[应用入口](../src/app.ts)已挂载[ERP 路由](../src/routes/erpapi.ts)，八个目标在本轮前已存在。保持脚本和数字不动，在清单 erpRuntimeReview 中独立分组。本轮新增数为零。

- 三条授权路径为 GET `/erpapi/auth`、`/erpapi/auth/call_back` 和 `/erpapi/auth/access_token`。授权与回调使用[连接服务](../src/services/erp/ErpConnectionService.ts)。令牌读取另需 `erp.connection.secret.read`。仅有连接管理权限的账号不能读取令牌。
- POST `/erpapi/stock/callback` 在[回调服务](../src/services/erp/ErpService.ts)复核查询签名、连接与库存事实。仅在范围、SKU 和可用数量均符合时调用[库存写入](../src/services/erp/ErpStockService.ts)，不满足策略或数量不一致则记录 `pending_inventory_policy`。重放仍按原操作状态处理。
- POST `/erpapi/order/deliver_callback`、`/erpapi/order/cancel_callback` 和 `/erpapi/refund/receive_callback` 校验外部事实后保留操作回执，新操作记录 `pending_order_mapping`。未把外部标识映射为可执行的本地发货、取消或售后事务，HTTP 503 不能计为完成。
- GET `/erpapi/product/syncProduct` 的[控制器](../src/controllers/erp/ErpController.ts)明确返回 503。旧队列调度被注释，当前没有导入结果。

[合成运行时测试](../test/legacy-erp-runtime-inventory.test.ts)逐个比较实际应用的处理函数，并验证未登录、未签名、回调缺参、管理权与秘密读取隔离，以及导入不可用。没有向供应商请求令牌、同步生产库存或变更订单。

### 库存最终复核修复

同一测试另用固定合成连接和外部响应替身运行签名查询、请求解析、事实投影、真实 SQL 操作回执与库存事务。隔离 PGlite 的原始结果数组包含驱动提供的 `count` 元数据。原来 SKU 身份的最终比较把它带进严格 JSON 检查，匹配的库存更新也会以 400“ERP JSON 数组无效”回滚。现由查询边界复制完整有序行集合，保留每项的主键、商品 ID 与编码，再按原比较规则复核。没有放宽外部 JSON 检查或跳过最终身份比较。

验证包括跨店拒绝、重复 SKU、数量不一致待核、库存与累计库存、商品总数、单笔流水、已完成重放与冲突重放。发货、取消和退仓在重复回调后仍各有一条待核回执，未记作业务完成。该测试未验证原生 PG16 的跨连接锁、连接注册和服务商实际响应。库存修复属于既有运行时入口，不增加静态路由数。

## 登录页展示

[原路由清单](../audit/legacy-route-authority.json#L4282)第 38 行指向 `Login/info`。[已签入的路由正文](../audit/bargain-records-source-binding-20261027.json)将它放在无需授权的接口组，并注明“后台登录页面数据”。未取得旧响应样本。[现有登录页](../../view/admin-ts/src/pages/Login.vue#L71)从公开品牌配置消费五个字段，兼容入口只输出这五个字段，原调用地址不变。

* [GET /adminapi/login/info](../src/controllers/api/v1/AdminLoginBrandingController.ts) 不要求登录，不消费会话或签发登录凭据。HEAD 同权。拒绝查询、正文、目标账号和商户选择，不接受写方法。响应禁止缓存。
* 单条只读查询仅取平台的六个展示配置，按排序和 ID 降序取各键首条。`site_name` 限 100 字，`login_logo`、`site_logo_square`、`ico_path` 为单项图片，`admin_login_slide` 去重后最多五张。`site_url` 只用于旧图片路径的站点来源。仅规范附件编号由现有[附件服务](../src/services/system/AttachmentService.ts)签名。禁用外部调用，不允许请求选择或签名资源。缺少合法展示值返回空串或空列表，查询或签名失败返回 503。
* [HTTP 测试](../test/admin-login-branding-http.test.ts)使用合成配置验证门店隔离、重复配置、无效素材、额外输入和签名失败。[鉴权测试](../test/admin-legacy-live-handlers.test.ts)固定新增公开路径、方法和处理器，并保留此前 454 条受保护入口的整体摘要、身份中间件和无凭证拒绝断言。该读取不决定是否需要滑块、短信或其他登录验证。
