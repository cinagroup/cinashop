# 供应商旧 API 的 31 项证据复核

复核起点为 2026-12-11 本地提交 `3ebc183d` 的[迁移台账](../audit/legacy-api-continuation-20261211.json)。当时 supplier 共 182 条，139 条有实现，12 条已退役，31 条仍缺。下表行号和动作取自[已提交路由清单](../audit/legacy-route-authority.json)的 `surfaces.supplier`。第六批落实 3 条发票读取，第三十四批落实 2 条面单读取，第四十七批落实按订单拒绝售后的表单和提交，第六十批接入登录后的版权展示，第七十一批接入分类快捷编辑、配送员和另一条面单模板读取，第九十二批接入确认打印，第九十五批接入已签发面单读取，第一百一十四批接入[付款顾客资料和摘要](#本店付款顾客)，第一百二十一批接入[本店发票处理](#本店发票处理)，第一百二十三批接入[本店直属推广顾客](#本店直属推广顾客)，第一百三十四批接入[本店手动批量快递发货](#本店手动批量快递发货)，第一百四十二批接入[本店补退订单抵扣积分](#本店补退订单抵扣积分)，第一百四十三批接入[本店取消订单删除](#本店取消订单删除)，第一百四十七批接入[商品视频上传密钥](product-video-temporary-keys.md)，第一百五十五批接入[本店付款顾客商品足迹](#本店付款顾客商品足迹)，第一百六十五批接入[供应商登录滑块](#供应商登录滑块)，余 5 条保留缺口。表中按原始方法区分同路径的读、写。现代替代流程和其他应用的同名路由只作旁证。

## 自用发票，4 项均已接入

| 行 | 路径 | 旧动作 | 结论 |
| --- | --- | --- | --- |
| 392 | `GET /supplierapi/order/invoice/chart` | `v1.order.StoreOrderInvoice/chart` | 已接入。按当前租户和筛选条件统计全部匹配申请，分页只校验边界。 |
| 394 | `GET /supplierapi/order/invoice/list` | `v1.order.StoreOrderInvoice/list` | 已接入。按申请时间、申请 ID 倒序返回 `list,count,page,limit`。 |
| 398 | `GET /supplierapi/order/invoice_order_info/:id` | `v1.order.StoreOrderInvoice/orderInfo` | 已接入。参数为申请行正整数 ID，响应含本订单的 `invoice,order,cart_items`。不按模板、订单主键或订单号回退。 |
| 396 | `POST /supplierapi/order/invoice/set/:id` | `v1.order.StoreOrderInvoice/set_invoice` | 已接入。按申请 ID、店铺、操作者和版本记录处理状态、票号及备注。普通订单管理权不足以提交。 |

### 权限、范围和投影

[供应商普通订单发票合同](php-ts-supplier-order-invoice-review-20261019.md)、[现有记录投影](../src/services/supplier/SupplierOrderInvoiceReview.ts)和[既有原生用例](../test/supplier-order-invoice-review-native.test.ts)证明供应商可以核对本店订单的冻结申请。[供应商权限规则](../src/services/supplier/SupplierPermissionService.ts)的 `order/` 读取要求 `supplier.order.view`，保留原订单管理权继承、店主及 type=4 数字菜单解析。普通详情的权限不变。平台的[发票订单合同](admin-invoice-legacy-routes.md)提供同名动作的申请行 ID 和状态口径，平台的身份、可见字段、搜索范围和开票写入不适用于本接口。

- [控制器](../src/controllers/supplier/SupplierInvoiceReadController.ts)只接受供应商 JWT 和有效后台绑定。GET 和 HEAD 同权，鉴权前设置私有、禁止缓存及禁止发送来源的响应头。租户取自账号关系。拒绝 `supplier_id`、`uid`、`store_id`、其他未知字段、重复键、非规范 ID、异常编码和正文。详情默认无参，只有 `?action=process` 可申请处理版本。
- [服务](../src/services/supplier/SupplierInvoiceReadService.ts)在同一个可重复读只读快照中，于查询前后按数据库时钟核验会话、账号、密码版本、店铺和订单查看权。只取本店已付、未删除的履约单。付款父单必须已付、未删除、同买家和支付方式，且同店同门店，或是已完成分配的零供应商零门店平台父单。明细、列表和统计的 SQL 都在分页之前验证归属。不能用父单号读取兄弟单。跨店、缺失、归属不明及非活动申请统一返回业务 404。
- 要求买家相符、类别为 order、申请已付未删、状态和类型有效、金额非负，当前订单及其付款父单无第二份活动申请。付款汇总和归档不参与此列表与统计。旧普通订单详情的归档核对仍保持原行为。商品行须有 1 至 200 条，商品 ID 和数量为正、合计等于订单数量，买家及归属一致。整单旧 0/0 行可以读取，不能与显式归属混用。快照须为 JSON 对象，单行至多 64 KiB，整单至多 512 KiB。详情再次核对商品 ID 和名称等标量，冲突时拒绝。
- [输入](../src/services/supplier/SupplierInvoiceReadInput.ts)沿用[供应商订单](../src/services/supplier/SupplierOrderListInput.ts)的闭区间秒值 `start_time,end_time`，两端同时传，最多 366 天。分页默认 1、10，页长上限 100，偏移上限 10000。`field` 支持 `all,order_number,invoice_name`，`keyword` 最多 100 个字符，按字面搜索公开订单号或抬头，不搜索客户资料和税务联系方式。`status` 支持 `all,pending,0,1,-1,refunded`，分别对应统计 `all,pending,unissued,issued,rejected,refunded`。待开是未开的一部分，已退款单不能计入待开或已开。
- 列表的 `id` 是申请行 ID，`order_id` 是履约单主键，`order_number` 是订单号。列表不带税号和联系方式。详情使用普通订单已有的有限税务字段和本次申请的记录金额，商品只返回 ID、名称、规格、数量和赠品标记。不查当前开票模板、账户资料或外部渠道，普通读取不提供卡号、额外电话、原始商品 JSON、虚拟卡密、处理版本或操作许可。旧供应商独立发票页缺逐字段的 PHP 响应样本，以上为当前实现的明确合同。
- [专项 HTTP 测试](../test/supplier-invoice-legacy-http.test.ts)使用合成 JWT、真实路由和独立内存 PostgreSQL，核对只读事务隔离级别、权限撤销、跨店混合主单、总量与快照异常、过滤和不外联。未以此声称真实 PG16 运行角色、托管环境或税务服务验收。

### 本店发票处理

[第 396 行](../audit/legacy-route-authority.json#L15975)与[平台代管](admin-supplier-finance-legacy.md)同为 `StoreOrderInvoice/set_invoice`。供应商旧 POST 的逐字段样本仍缺，采用同一[处理命令](../src/services/order/InvoiceProcessing.ts)和[开票净额校验](../src/services/order/InvoiceWriteGuard.ts)。[现有订单面板](../../view/supplier-ts/src/components/SupplierOrderInvoiceReview.vue)继续展示普通详情，本批没有在面板新增按钮。

1. 店主由当前启用店铺的 `admin_id` 认定。子账号须有 `supplier.order.manage`、`supplier.finance.manage` 和直接授予的 `supplier.invoice.manage`。原数字菜单仍只按订单权限解释。[控制器](../src/controllers/supplier/SupplierInvoiceProcessController.ts)不接受请求指定商家、操作者、金额或方法覆盖。鉴权后的旧 ID 单独提交仍返回业务 501。
2. GET `/supplierapi/order/invoice_order_info/:id?action=process` 核对本店已付款普通实物快递履约单，额外返回 `processing`，含动作、请求方法、记录状态、票号、备注、应开金额及版本。必须有唯一的活动申请、已登记的创建证据和明确归属的商品。排除游客、付款汇总、退款中、净额不符及无历史保护的记录。拆单时只处理本店子单，核对父单关系、支付和子单实际净额。
3. POST `/supplierapi/order/invoice/set/:id` 只接受 4096 字节内的 UTF-8 JSON，请求中必须保留首次生成的 UUID `request_id`、原 `revision` 和 `remark`。`is_invoice` 为 1 时 `invoice_number` 是 8 至 20 位数字，为 0（未开）或 -1（拒绝）时票号必须为空。此前已开的票号仍保存在不可改写的历史中。这里只记录发票处理结果，不联络税务、支付或邮件服务。
4. [写事务](../src/services/supplier/SupplierInvoiceProcessing.ts)在锁内复核会话、权限和店铺，按付款主单、履约单、商品和申请的顺序核验。表单版本绑定登录、店铺、主子单、商品、净额及申请。状态、历史证据和商户操作回执同事务保存并回读，任何不一致回滚。重放必须仍有本店授权和申请归属，回执 `receipt_is_invoice` 表示原操作的结果。后续变更不被旧请求覆盖。同一操作者在同店复用原 UUID 改动命令会收到 409。
5. [隔离 HTTP 测试](../test/supplier-invoice-process-http.test.ts)以合成 JWT、真实角色解析、内存 PostgreSQL 和发票证据触发器覆盖越权、拆单、重放、净额不符、历史保护缺失和回执写入异常。未验证托管数据库运行身份。

## 登录、展示和测试入口，6 项中已接入 4 项

[当前供应商路由和鉴权顺序](../src/routes/supplierapi.ts)将登录、登录资料和验证码开关置于供应商认证之前。[SupplierController](../src/controllers/supplier/SupplierController.ts)的登录使用 account、pwd。开关由供应商独立配置。旧调用未提供完整滑块插件报文。

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 22 | `GET /supplierapi/ajcaptcha` | `Login/ajcaptcha` | 按[供应商登录滑块](#供应商登录滑块)签发有效期 120 秒的独立挑战。 |
| 24 | `POST /supplierapi/ajcheck` | `Login/ajcheck` | 单次校验签发 60 秒供应商凭据，与平台后台互不通用。 |
| 31 | `GET /supplierapi/captcha_store` | `Login/captcha` | 按[供应商登录图片验证码](#供应商登录图片验证码)接入独立的六位数字挑战。 |
| 27 | `GET /supplierapi/code` | `Test/code` | [签入的 supplier.php](../audit/product-rule-author-source-binding-20261026.json)第 18 至 34 行把它列入免登录组，标为“测试验证码”。与第 31 行的登录验证码目标不同，仍缺输入、响应、验证码存储和消费规则。 |
| 28 | `GET /supplierapi/index` | `Test/index` | 同组的“测试主页”，仍缺响应类型及调用证据。供应商业务首页已使用 home 系列。 |
| 33 | `GET /supplierapi/copyright` | `Common/getCopyright` | 第六十批按[登录后的平台版权展示](#登录后的平台版权展示)接入。初查时[消费者端](../src/controllers/api/v1/PublicController.ts)的 `/api/get_copyright` 对应 `v1.Common`，读取 copyright_context、copyright_image、image_site_url。[客服端](../src/controllers/kefu/KefuController.ts)虽同名却返回常量。均未证实供应商的公开性、序列化键与授权状态来源。品牌、登录模板和版权授权不能互推。 |

第 284 批在多店版指定路径未找到 `app/controller/supplier/Test.php` 与 `app/controller/supplier/v1/order/OtherOrder.php`。前者涉及上述两个测试入口，后者涉及第 388、390 行的线下收银。四项均缺方法依据，不能从平台同名动作推断供应商响应或收款身份。

### 供应商登录滑块

[供应商登录页](../../view/supplier-ts/src/pages/Login.vue)通过[调用端](../../view/supplier-ts/src/api/loginCaptcha.ts)先读取 `POST /supplierapi/is_captcha`。未设置 `SUPPLIER_LOGIN_CAPTCHA` 或设置为 `off` 时保留密码登录，`blockPuzzle` 时必须完成滑块，`imageCode` 时必须通过图片验证，未知值拒绝登录。加载失败时允许重试。登录请求经[会话管理](../../view/supplier-ts/src/stores/auth.ts)送入 `POST /supplierapi/login`，保留并发切换账号的会话检查。校验请求不传密码。

[服务](../src/services/auth/LoginPuzzle.ts)沿用[平台登录滑块](admin-pending-common-evidence.md#平台登录滑块)的请求格式、图像尺寸、坐标校验、限流和过期时间。两端在注册时分别指定策略、摘要域、限流桶和缓存前缀，客户端不可选。登录前按账号、浏览器及来源原子消费 `X-Login-Captcha`，缓存失败拒绝登录。校验成功不产生供应商会话，后续账号、密码、店铺和权限判断仍由供应商登录服务执行。

[合成测试](../test/admin-login-captcha-http.test.ts)覆盖真实供应商客户端、同账号跨端互拒和并发消费。[历史来源测试](../test/supplier-owned-metadata-route-predecessor.test.ts)反向校验供应商路由和控制器。旧插件需适配。滑块批次没有计入独立图片码，两个 Test 动作仍待查证。

### 供应商登录图片验证码

第 169 批在供应商认证之前接入 `GET /supplierapi/captcha_store`，只接受 `clientUid`。`SUPPLIER_LOGIN_CAPTCHA=imageCode` 时由供应商登录页显示六位数字图片，以 `POST /supplierapi/ajcheck` 校验，登录时仍由 `SupplierController` 消费一次性凭据后验证密码。仅支持[当前客户端协议](admin-pending-common-evidence.md#平台和供应商登录图片验证码)，未取得旧插件的图片响应样本。两端不能互换挑战、校验凭据或配置。

### 登录后的平台版权展示

[第 33 行的旧动作](../audit/legacy-route-authority.json#L14679)与平台后台同为 `Common/getCopyright`。结合相邻的 `Common/getLogo`、`Common/getConfig` 在[现行供应商入口](../src/routes/supplierapi.ts)的位置，沿用有效供应商会话内的展示读取。未证实原供应商页面可在登录前调用，未新增公开路由。当前供应商页面没有调用样本，输入输出以[平台后台展示](admin-legacy-header.md#平台开关版权展示及本人退出)和[商城展示](../src/controllers/api/v1/PublicController.ts#L64)交集为限。未接入任何授权状态或版权修改。

- [控制器](../src/controllers/supplier/SupplierCopyrightController.ts) 接受无参 GET、HEAD，禁止缓存，不接受主体头和正文。主账号和子账号均需通过供应商登录、绑定和权限中间件。该展示不需要业务授权，数字菜单不能授予新的业务权限。只读可重复读事务内前后核对账号、会话密码版本、供应商和时限。
- [配置读取](../src/dao/system/SystemConfigDao.ts)只取平台三项，按 sort 和 ID 选最新优先项，处理 JSON 标量。仅返回纯文本 `copyright_context`、公开图片地址 `copyright_image` 和 HTTPS 源 `image_site_url`。缺失或不安全值为空，无凭据、私有附件签名、门店覆盖、缓存回填及网络请求。
- [合成测试](../test/supplier-legacy-copyright-http.test.ts) 通过挂载入口和真实 JWT 比对商城响应、主子账号、无效授权、读取前停用、配置隔离与地址限制。逐字节[还原链](../test/supplier-owned-metadata-route-predecessor.test.ts)从本批路由回到 `c2eceed5` 再校验售后、面单、发票和既有历史。

## 商品，2 项均已接入

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 189 | `PUT /supplierapi/product/category/set_category/:id` | `product.StoreProductCategory/set_category` | 已按[分类快捷编辑合同](supplier-product-category-management.md)接入，限当前供应商的单个分类名或排序。 |
| 193 | `GET /supplierapi/product/product/get_temp_keys` | `product.StoreProduct/getTempKeys` | [已接入本店视频分片服务](product-video-temporary-keys.md)，签发凭证只在原会话初始化指定上传时使用，最长五分钟。旧云厂商响应字段未见证据。 |

## 供应商自用电子面单

按[原第 325、329 行](../audit/legacy-route-authority.json#L15705)、[发货默认设置和电子面单模板调用](admin-legacy-waybill-read.md)、[供应商配置定义](../src/services/store/StoreScopedConfigService.ts#L33)和[签发时的供应商配置选择](../src/services/waybill/OrderWaybillJobService.ts#L627)交叉核对。原供应商页面逐字段样本仍缺，采用同一消费服务能识别的五个默认字段和模板目录投影。

- GET `/supplierapi/order/sheet_info` 无参数，返回 express_temp_id、id、to_name、to_tel、to_add。GET `/supplierapi/order/express/temp` 只接受合法的公司编码 com，必须唯一命中启用、可见的公司。响应字段及失败边界与[平台模板目录](admin-legacy-waybill-read.md)一致。两项均拒绝正文、租户覆盖和重复参数。HEAD 不会查询外部目录。
- [供应商读入口](../src/controllers/supplier/SupplierWaybillReadController.ts)仅接受有效供应商会话。必须具备 supplier.order.view、supplier.config.view 和 supplier.waybill.manage。店主和已授予的管理权沿用原继承。两个旧 GET 的数字菜单以前只对应普通订单查看，仍保持该含义，不派生履约配置或面单管理权限。
- [配置选择](../src/services/waybill/LegacyWaybillRead.ts)只读 store_config 中 type=2、relation_id 为登录供应商的指定字段。绝不回退到平台配置或同号门店。身份、租户、权限、密码版本和时间在只读快照内复核。模板查询前后使用不同快照，不在数据库事务内等待外部服务。仅以承运商代码及是否配置云打印机选协议，不传发件资料、订单或租户凭据。
- [合成联测](../test/supplier-waybill-legacy-http.test.ts)以两个租户和同号门店交叉验证实际登录、权限、无平台表、默认字段、模板、配置变化与撤权。网络只由内存替身应答。[路由来源证明](../test/supplier-owned-metadata-route-predecessor.test.ts)从新入口逐层还原到原发票、历史元数据和共享环境改动之前的来源，保留旧哈希。

## 履约、面单、打印和批量任务，7 项均已接入

[供应商订单调用](../../view/supplier-ts/src/api/supplier.ts)和[配送修订合同](php-ts-supplier-order-distribution-20261019.md)区分首次发货、配送信息修订、历史包裹、物流轨迹与打印。旧 GET 可能创建任务，不能直接换成普通可预取读取。

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 317 | `GET /supplierapi/order/delivery/list` | `Order/get_delivery_list` | 已按[配送员读服务](../src/services/supplier/SupplierDeliveryList.ts)接入，查询不产生分派权。 |
| 325 | `GET /supplierapi/order/sheet_info` | `Order/getDeliveryInfo` | 已接入本店发件默认设置。仅用于订单发货，未签发面单。 |
| 329 | `GET /supplierapi/order/express/temp` | `Order/express_temp` | 已接入本店按快递公司编码查询的面单模板，独立于运费模板。 |
| 400 | `GET /supplierapi/order/expr/temp` | `v1.order.StoreOrder/expr_temp` | 已按下述受限模板目录合同接入。 |
| 333 | `GET /supplierapi/order/print/:id` | `Order/order_print` | [现有 POST](../src/controllers/system/PrintJobController.ts)用订单 ID、request_key、可选 printer_id，要求订单查看及打印管理。[测试](../test/receipt-print-job.test.ts)锁定 POST。第九十二批接入[本店确认打印](#供应商确认打印)，保留原 POST 和审批范围。 |
| 351 | `GET /supplierapi/order/hand/batch_delivery` | `Order/hand_batch_delivery` | 第一百三十四批按[本店手动批量快递发货](#本店手动批量快递发货)处理。历史任务只读，不重启旧队列。 |
| 365 | `GET /supplierapi/order/order_dump/:order_id` | `Order/order_dump` | 第九十五批接入[本店已签发面单](#本店已签发面单)，按当前供应商及发货单核验。 |

### 第七十一批的供应商选择器

本地已提交的 `4e599caa` 记录了原配送选择器使用当前供应商、类型 2 和 ID 倒序。按其调用端字段，登录供应商须有订单查看和管理权，返回 `{list,count}`，每行限 `id,uid,wx_name,phone`，名称取配送员记录。仅取本店启用、未删、ID 与 UID 均为正数的记录。分页默认 1、10，每页最多 100，偏移最多 10000。数字菜单不新增管理权。见[跨店、撤权与分页测试](../test/supplier-delivery-list-http.test.ts)。

同一记录将第 400 行标为面单模板。旧控制器和精确层级仍缺证据。`expr/temp` 独立校验路径，按上文相同的三项权限和请求边界返回 `data.data` 模板数组。`express/temp` 的供应商响应保持原合同。未调用真实面单服务。

## 售后、积分和删除，6 项均已接入

[旧平台供应商调用](../test/fixtures/php-admin-source/src/api/supplier.js)的 getnoRefund 和 refundIntegral 说明平台代查时按订单取表单。供应商自身的旧表单结构未完整留存。拒绝入口按下述受限协议对接。[现有售后服务](../src/services/supplier/SupplierAfterSaleService.ts)按售后行授权，[主动退款](../src/services/supplier/SupplierProactiveRefundService.ts)有自己的目标核验，二者不能混用。

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 355 | `GET /supplierapi/order/no_refund/:id` | `Order/no_refund` | 已接入。按订单主键核对唯一待审申请和当前供应商的逐行预占，给出拒绝表单。 |
| 357 | `PUT /supplierapi/order/no_refund/:id` | `Order/update_un_refund` | 已接入。仅按表单确认的申请主键释放数量，核对历史和通知，返回拒绝结果与重放标记。 |
| 361 | `GET /supplierapi/order/refund_integral/:id` | `Order/refund_integral` | 已接入。核对本店整单退款和已退抵扣流水，返回固定差额及签名表单。 |
| 363 | `PUT /supplierapi/order/refund_integral/:id` | `Order/update_refund_integral` | 已接入。只允许确认表单差额，按店铺和账号签发回执。 |
| 367 | `DELETE /supplierapi/order/del/:id` | `Order/del` | 已接入。按本店取消凭据从供应商列表移除，保留平台和顾客原记录。 |
| 369 | `POST /supplierapi/order/dels` | `Order/del_orders` | 已接入。逐单确认版本，跨店或部分不合格时整批拒绝。 |

### 供应商按订单拒绝售后

[现有供应商调用](../../view/supplier-ts/src/api/supplier.ts#L1471)按申请主键传 refuse_reason。旧入口另以订单主键定位，不能直接把路径值交给该服务。[供应商控制器](../src/controllers/supplier/SupplierOrderRefusalController.ts)要求供应商会话，同时具备 supplier.order.manage 和 supplier.refund.manage。GET、HEAD、PUT 均需双权限。数字菜单只保留原订单权限。平台代审签名、令牌和回执不通用。

* GET 不带查询或租户参数。限本供应商独立的已支付实物订单，申请必须唯一、未取消、未删、未处理，且不存在渠道记录。逐行核验归属与预占，拒绝拆单、委派、混属及无法核清的历史占量。只返回订单和申请编号、金额、数量、申请类型、表单动作、原因字段、revision 和 operation_scope。客户、快照、备注及凭据不进入响应。
* PUT 只接受 2048 字节以内的 UTF-8 JSON 对象，传整数 refund_id、revision 和 1 至 240 个 UTF-16 码元的 refuse_reason。请求头 X-Refund-Operation-Scope 原样回传 operation_scope，Idempotency-Key 使用 UUID v4。处理结果为 order_id、refund_id、outcome 和 replayed。申请、预占或身份变化须重新核对，同键改载荷返回冲突。
* [事务服务](../src/services/supplier/SupplierOrderRefusalService.ts)在订单和申请锁内重新核验身份和签名，调用现有拒绝服务，释放预占并写订单历史、通知任务和商户范围的 system_log 回执。回执只保留键、申请编号与绑定载荷的摘要，原因留在售后记录和订单历史。角色或回读事实不符全部回滚。重放先复核权限，只返回原结果。无渠道请求、真实支付或通知发送。具体边界见[合成 HTTP 测试](../test/supplier-order-refusal-legacy-http.test.ts)。

## 线下收银，2 项未接入

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 388 | `GET /supplierapi/order/offline_scan` | `v1.order.OtherOrder/offline_scan` | [平台收银码](admin-offline-order-read.md)依赖独立收款主体。缺本店收款归属、允许的码类型、渠道配置与是否生成新码的授权。 |
| 390 | `GET /supplierapi/order/scan_list` | `v1.order.OtherOrder/scan_list` | [other_order](../src/models/schema/paid_membership.ts)有 store_id 和 staff_id，未见供应商外键。平台 type=3、paid=1 只确定业务状态，无法证明租户隔离。不能把门店 ID 当成供应商 ID。 |

[多门店版供应商说明](https://doc.crmeb.com/pro/crmebprov4_0/40026)描述了供应商发货和与平台线下结算的流程。线下结算不能证明供应商拥有平台扫码收款的流水或收款码。仍需核对收款主体的映射和各主体的可见范围。

[供应商线下确认](../src/services/supplier/SupplierOfflinePaymentService.ts)基于 store_order 的本店履约单、金额和版本。[平台收银准入](../src/migrations/offlineOrderAdmission.ts)核验的是 other_order。两表的自增 ID 即使相同也不能证明归属。

[安装快照](../audit/product-unit-author-source-binding-20261026.json)中匹配这两条路径的仅有 761 和 801 两个 GET 菜单，均为平台 type=1。[供应商权限解析](../src/services/supplier/SupplierPermissionService.ts)按路径排除导入为 type=4 的同名菜单，避免将它们折算为普通订单查看或管理权限。不按编号封禁，不修改既有角色。[合成回归](../test/supplier-cashier-permission.test.ts)同时核对批量权限预览、子账号授权和跨店隔离。

## 顾客资料，4 项均已接入

[平台顾客读取](admin-user-legacy-reads.md)有独立权限和输出约束。[供应商权限表](../src/services/supplier/SupplierPermissionService.ts)没有通用 user 域。订单收件人、供应商自有标签元数据均不能证明可查看跨商户顾客档案。

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 433 | `GET /supplierapi/user/user/:id` | `user.User/read` | 已接入[本店付款顾客](#本店付款顾客)的基本资料和付款统计。 |
| 435 | `GET /supplierapi/user/one_info/:id` | `user.User/oneUserInfo` | 已接入[本店付款顾客](#本店付款顾客)的昵称和去重付款次数。 |
| 437 | `GET /supplierapi/user/visit_list/:id` | `user.User/visitList` | 已接入[本店付款顾客商品足迹](#本店付款顾客商品足迹)。缺归属凭据的历史日志仍排除。 |
| 439 | `GET /supplierapi/user/spread_list/:id` | `user.User/spreadList` | 已接入[本店直属推广顾客](#本店直属推广顾客)。仅返回同时具备本店付款和有效直属归属证据的顾客。 |

## 访问归属复核

[商品访问写入](../src/services/product/ProductExperienceService.ts#L376)同时记录单次日志与用户商品访问汇总。[两表定义](../src/models/schema/product_relations.ts#L303)都缺访问当时的供应商编号。[平台足迹查询](../src/services/admin/AdminLegacyUserReadService.ts#L105)能核实商品去重、时间排序和分页，但以当前商品归属过滤不足以区分归属变化前后的浏览。[本店付款证明](../src/services/supplier/SupplierCustomerReadService.ts)能核实下单时的商品归属，不能为其他时间的浏览记录证明归属。本次补充独立的访问时点证据、只读权限和返回字段，保留[供应商未授权路由回归](../test/supplier-customer-legacy-http.test.ts)。

## 供应商确认打印

第 333 行指向 `Order/order_print`。[现行供应商端](../../view/supplier-ts/src/api/supplier.ts#L1871)以内部订单主键、UUID 和打印机选择创建手工任务，继续使用 POST。旧 PHP 请求头和响应未取得。与[自营确认打印](admin-pending-fulfillment-evidence.md#自营订单确认打印)一样，旧 GET 采用显式确认的 TS 合同，普通链接、预取或 HEAD 均不能建单。

- [入口](../src/controllers/supplier/SupplierReceiptController.ts) `GET /supplierapi/order/print/:id` 需要同源供应商 Bearer、正整数 `X-Printer-Id`、小写 UUIDv4 `Idempotency-Key` 和 `X-Supplier-Confirmed: order-print:<供应商ID>:<操作员ID>:<订单主键>:<打印机主键>:<本次UUID>`。拒绝查询、正文、平台确认头及租户覆盖。响应的 `job_id,order_id,printer_id,status,duplicate` 不传设备凭据、收件人和请求键。
- [授权和审计](../src/services/supplier/SupplierReceiptService.ts)沿用主账号授权，子账号所在的本店有效角色须明确具有订单查看或管理、打印管理两组权限。仅凭历史菜单不能执行。登录身份确定店铺，任务和操作日志同事务保存，提交前重新核验角色、会话和绑定。
- [订单与设备](../src/services/printing/PlatformReceipt.ts)限本店已付款、无退款、普通实物快递履约单。独立订单或付款根下的叶子均核对完整商品归属和快照数量。拒绝根单、兄弟租户、归属不明的行、委派、停用店铺和跨店设备。[请求键和任务](../src/services/printing/ConfirmedReceiptJob.ts)与 POST 共用锁，同一键不得跨操作者、租户、设备、订单和版本复用。消费者在只读快照复核订单、主单、供应商、商品行与设备版本，变化时停止任务。
- [隔离回归](../test/supplier-receipt-legacy-http.test.ts)核对多供应商订单的小票内容、模拟发送、重复消费、撤权与回执回滚。仅用合成数据，不接触真实设备。

## 本店已签发面单

第 365 行的 `Order/order_dump` 与[自营及平台代管的打印电子面单入口](admin-legacy-waybill-read.md#已签发电子面单)同名同参数。[供应商面单页](../../view/supplier-ts/src/pages/Waybills.vue#L139)已有打开 `label_url` 的操作。未取得旧 PHP 返回样本。兼容响应仅含任务 `id`、实际发货单 `order_id` 和 `fulfilled_order_id`、已签发的 HTTPS `label_url`。不重新签发、不访问链接或打印机、不收费。

[控制器](../src/controllers/supplier/SupplierWaybillReadController.ts)限当前登录供应商，在只读可重复读事务内前后核对订单查看、配置查看和面单管理三项权限。数字菜单保持原订单查看范围。禁止传供应商标识或额外查询参数。[共同核验](../src/services/waybill/IssuedWaybillLabel.ts)在本店内用主键或订单号定位唯一发货单，检查来源单、商品快照、运单及签发任务。整单不得代查拆分包裹，跨店、归属变化或签发信息不一致均不返回链接。[HTTP 回归](../test/supplier-issued-waybill-http.test.ts)还检查撤权、HEAD、禁止缓存及业务表只读。

## 本店付款顾客

[旧路由快照](../audit/legacy-route-authority.json#L16038)确认方法、路径和动作。[供应商账单明细](../src/services/supplier/SupplierBillReadService.ts#L122)已有付款 UID 和昵称，[账单页](../../view/supplier-ts/src/pages/FinanceBills.vue#L162)使用账单接口。尚无旧顾客页逐字段回包证据，也未把账单页当成这两条路径的调用方。下列字段是依据本店可证明数据实现的最小范围。

- [入口](../src/controllers/supplier/SupplierCustomerReadController.ts)只接受路径中的规范正整数 UID，拒绝附加查询、请求体和指定身份的请求头。响应禁止缓存。主账号可查，子账号同时需要显式 `supplier.customer.view`、订单读取和财务读取权限。后两项保留管理权限的读取继承，旧数字菜单不能授予顾客权限。
- [付款分配](../src/services/order/OrderOutboxService.ts#L785)调用[供应商入账](../src/services/supplier/SupplierFinanceService.ts#L125)。[查询服务](../src/services/supplier/SupplierCustomerReadService.ts)在只读可重复读事务里复核身份，按本店、买家、履约单、支付时间、方式和金额匹配 `P` 前缀的流水和交易。拆单验证付款父单，不把主单和其他供应商子单计入金额。检查商品明细的买家、类型、供应商、数量和快照，未明确归属的旧明细不能单独证明购买关系。
- `one_info` 返回 `uid`、过滤常见联系方式和登录名后的 `nickname`、按付款主单去重的 `pay_count`。`user` 另含本店履约单数 `order_count`、首次和最近付款秒数 `first_pay_time`、`last_pay_time` 及已核验的原始实付总额 `paid_amount`（两位小数字符串）。此金额未减退款，不能用于供应商结算。不返回平台消费总计、地址、手机号、余额或推广关系。
- 游客、停用或删除账号、无本店有效凭据和明细归属冲突统一返回业务 404。最多核对 500 单、总计 2000 行、每单 200 行、单快照 64 KiB、合计 8 MiB。超限拒绝返回统计，避免截断后低估。见[隔离的 HTTP 和合成数据库测试](../test/supplier-customer-legacy-http.test.ts)。
- [访问记录](../src/models/schema/product_relations.ts#L303)缺少访问发生时的供应商归属，单凭商品当前归属不能证明历史访问范围。已有日志不回填归属。

## 本店直属推广顾客

[旧入口](../audit/legacy-route-authority.json#L16065)指定 `GET /supplierapi/user/spread_list/:id` 和 `user.User/spreadList`。[下单时冻结的推广人](../src/services/order/StoreOrderCreateService.ts#L2753)和[当前直属关系](admin-legacy-promoter-directory.md)证明不同时间的归属。旧页面和完整返回样本尚缺，采用以下受限读取合同。

- [供应商入口](../src/controllers/supplier/SupplierCustomerReadController.ts)按本店付款顾客 UID 查询，仅接受 `page` 和 `limit`，默认第 1 页、每页 20，最大页码 500、每页最多 100。拒绝重复参数、指定租户、其他层级和账号。子账号在付款顾客三项权限上还需 `supplier.referral.view`，数字菜单不能授予此权。
- [同一只读快照](../src/services/supplier/SupplierCustomerReadService.ts)先验证主体有本店有效付款，再按相同付款双账和商品归属规则筛选下级。仅保留本人以外的有效注册顾客，当前推广人须与下单时的一级推广人一致，且本次绑定时间不晚于下单。拆单还需付款根单的推广人和下单时间一致。排除事业部归属。顾客关系、其他店的付款、二级推广或自购均不能单独建立归属。
- 返回 `list,count,page,limit`，按最近付款时间、UID 倒序，按买家聚合后分页。每行仅含 `uid,pay_count,last_pay_time`。次数按符合条件的付款根单去重，不推算佣金或全站交易。两次付款核验各受上一节容量限制。主体缺少本店付款证据时返回 404，有主体但无匹配推广时返回空页。
- [隔离 HTTP 测试](../test/supplier-customer-legacy-http.test.ts)覆盖跨供应商、拆单、重新绑定、禁用账号、账目和明细异常、分页、权限撤销及无写入。

## 本店手动批量快递发货

第 351 行 GET `/supplierapi/order/hand/batch_delivery`。同类平台请求和[历史导出](../src/services/supplier/SupplierExportService.ts#L428)确认手动快递需要单号与承运商。没有旧文件格式及完整前端回执样本。沿用[手动快递清单、预览与确认步骤](admin-pending-fulfillment-evidence.md#手动批量快递发货)，按本店已付的普通实物叶单整单发货。

- [本店入口](../src/controllers/supplier/SupplierManualBatchController.ts)只接受供应商登录令牌。主账号按本店权限规则，子账号须有 `supplier.order.manage` 和 `supplier.manual_dispatch.manage`。旧 GET 数字菜单仍只授予普通订单查看权限。拒绝来自管理员端的代管凭据和任意商家选择参数。
- 例如本店 7 的子账号 72 发送 `X-Dispatch-Scope: v1:supplier:7:72`。查询只有 `ids=21,22`，`X-Dispatch-Manifest: 21:LOCAL:S-21,22:LOCAL:S-22`。首次预览不会修改订单。确认后带回原 ETag、confirmation 和独立的幂等键。禁用自动预取、普通 GET 重试和共享缓存。失败时不得以新键规避冲突。
- [事务](../src/services/supplier/SupplierManualDispatchAuthority.ts)前后核验账号及供应商、角色、菜单和凭据。发货、订单动态、通知与本店操作回执一起提交，回执包含本店编号和操作者，不写入运单原文。返回本店编号、订单主键清单、数量、操作键与是否重放。状态变化时先核对已有包裹。没有外部签发、短信或真实快递调用。
- [合成回归](../test/supplier-manual-dispatch-http.test.ts)使用主子账号、其他商家、数字菜单和真实数据库事务，核对跨店拒绝、操作人变更、整批重放和回执写入后撤权回滚。末笔发货动态插入失败时，前一笔的发货状态、动态和通知都撤销。故障解除后，原确认内容及批次键可重试。

## 本店补退订单抵扣积分

第 142 批接入旧供应商 361、363 行的 GET 与 PUT。路径编号是订单主键。旧表单未完整留存，沿用[平台代管核账条件](admin-pending-fulfillment-evidence.md#已退款订单补退抵扣积分)，另按当前登录店铺限制订单、商品行、售后申请和操作者。已完成退款的独立快递单才可核对。原始扣款、已退积分、退款成功凭据和商品数量必须一致。拒绝拆单、代履约、积分支付、跨店和任意额度调账。

1. 主账号和子账号均须满足 supplier.order.manage、supplier.refund.manage、supplier.integral_refund.manage。子账号须有本店有效角色。旧数字菜单仅保留原有订单能力。拒绝平台令牌、租户覆盖与额外查询。
2. [控制器](../src/controllers/supplier/SupplierOrderIntegralRefundController.ts)返回无缓存表单。取 rules 中的 revision 和 integral 作为 JSON 请求体，用 request_id 作为 Idempotency-Key，operation_scope 作为 X-Refund-Operation-Scope。供应商作用域绑定店铺和操作者。客户端须按 action 指定路径 PUT。
3. [本店处理器](../src/services/supplier/SupplierOrderIntegralRefund.ts)与[原拒绝售后服务](../src/services/supplier/SupplierOrderRefusalService.ts)共用[事务与授权检查](../src/services/supplier/SupplierRefundTransaction.ts)。积分确认和平台操作共用订单锁、会员锁和累计退分校验。供应商回执单独绑定店铺、账号、请求键、订单、表单、金额和账单 ID。返回 order_id、integral、bill_id、replayed，不披露会员余额和渠道凭据。
4. [合成 HTTP 回归](../test/supplier-order-integral-refund-http.test.ts)覆盖主子账号、菜单权限、会话混用、跨店、改量、重试、撤权和审计篡改回滚。两端同时持有各自表单时，分别模拟平台先提交和本店先提交，后提交的旧表单均被拒绝，只有一笔补退。单连接用例没有验证多连接锁时序。未访问真实支付或客户数据。

## 本店取消订单删除

旧清单第 367、369 行保留动作和路径，未留存完整的旧请求体或供应商独立删除字段。以下是当前兼容合同。[控制器](../src/controllers/supplier/SupplierOrderArchiveController.ts)与[平台删除](admin-legacy-order-deletion.md)共用输入解析和取消证据，平台的全局删除权限和变更不向供应商开放。

1. 账号同时需要 `supplier.order.manage` 和 `supplier.order_archive.manage`，主账号沿用本店权限。原数字菜单不会自动获得删除权。店铺只取自已验证的供应商登录。`GET /supplierapi/order/info/:id?action=delete` 返回本店编号、订单主键、取消时间、单删路径和版本。普通详情不发版本。
2. 单删用 `DELETE /supplierapi/order/del/:id`，无正文，`If-Match` 为双引号包裹的版本。批删用 `POST /supplierapi/order/dels`，JSON 只接受 `orders` 数组，含 1 至 20 个互异的 `{id,version}`。两者均需 UUID v4 格式的 `Idempotency-Key`。版本绑定账号、会话、店铺和当前订单、明细、店铺及历史证据。
3. [事务服务](../src/services/supplier/SupplierOrderArchive.ts)在获取第一把订单结算锁前核对整批订单的本店归属和基本状态。通过后按主键顺序锁定结算和付款边界，并在锁内逐单重新核验。仅接纳本店自有的普通独立快递单，须未付款、已取消、顾客侧已删除并有创建与取消历史。任一行归属混杂、缺证、订单变化、出现支付、发票、售后、拆分、委派或履约痕迹均不提交。成功返回 `ids,count,request_id,replayed`。同键只可重放原账号、原方法和同一组有效凭据。日志和授权在提交前复核。
4. 每单在 `system_log` 留一条 `supplier_order_archive` 回执，含店铺、操作者、主键、创建秒值、请求键和整个批次的签名。该类型承担持久化用途，须随订单保留。供应商目录读账号需要读取 `type,merchant_id,path` 三列。列表在排序、分页和计数前过滤，普通详情和备注写入同样排除。已付款或恢复为非取消状态的订单不受旧记录遮蔽。订单、顾客和平台删除标志、可独立核对的历史、财务与履约数据均不修改。
5. [合成 HTTP 测试](../test/supplier-order-archive-http.test.ts)覆盖跨店混批、权限继承、重试、非法输入、撤权、订单和回执篡改回滚、翻页与备注。使用隔离内存数据库，未实测多连接竞争。

## 本店付款顾客商品足迹

[旧清单第 437 行](../audit/legacy-route-authority.json#L16056)记录 `GET /supplierapi/user/visit_list/:id` 指向 `user.User/visitList`。结合[平台商品足迹](../src/services/admin/AdminLegacyUserReadService.ts)和[本店付款顾客](#本店付款顾客)，以用户 UID 为主键，按商品去重。未取得旧响应样本，不承诺原始页面字段完全相同。

- [请求入口](../src/controllers/supplier/SupplierCustomerReadController.ts)仅接受正整数 UID、`page` 和 `limit`。默认第 1 页和每页 20，最多第 500 页和每页 100。拒绝重复参数、主体覆盖、请求正文。GET 和 HEAD 均禁止缓存。
- [独立查看权](../src/services/supplier/SupplierPermissionService.ts)为 `supplier.customer_visit.view`，还需本店顾客、商品、订单和财务读取权。旧数字菜单不自动授予。只读可重复读事务核对当前操作者、活跃顾客及本店付款双账、订单和全部商品明细，未确认付款关系返回 404。结束前重验身份和期限。
- [归属写入](../src/services/product/SupplierVisitEvidence.ts)只接受普通商品及新人活动的服务端详情快照。新人活动取基础商品 ID，活动编号仅用于原有汇总。必须是已登录顾客和供应商商品，写入时还需匹配商品、供应商及上架审核状态。请求参数不决定访问归属。访问凭据、单次日志与原有汇总同事务。汇总节流不影响实际访问次数。匿名、无归属及旧历史不作推断。仅有基础商品 ID 的异步秒杀事件不补录供应商。
- [查询](../src/services/supplier/SupplierCustomerReadService.ts)逐条核对原日志 ID、行版本、UID、商品、时间及未删除状态，再限定当前商品仍属于同一供应商。总数与分页使用相同过滤条件，按最近时间及商品编号降序。`list` 仅含 `product_id`、`store_name`、`add_time` 和 `visit_count`，另返回 `count`、`page` 和 `limit`。不暴露其他店铺、账号、联系方式、原始日志、访问网址或 IP。
- [客户端](../../view/supplier-ts/src/api/customerVisits.ts)校验响应、分页、唯一商品和会话有效性。没有恢复旧管理页面。[联测](../test/supplier-customer-legacy-http.test.ts)使用签发的合成令牌、内存数据库和真实路由，详情读取使用合成快照，测试归属变动、重复浏览、撤权、回滚和客户端会话切换。
- [独立维护 SQL](../src/migrations/maintenance/0210_supplier_product_visit.sql)不授予角色权限，不在 HTTP 或启动时执行。凭据表未安装时保留原全局浏览记录，供应商访问接口返回 503。安装后写入身份需要新增表插入和回执读取权限，供应商查询身份需要相关表读取权限。没有连接或修改线上数据库。
