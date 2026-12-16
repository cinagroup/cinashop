# 供应商旧 API 的 31 项证据复核

复核起点为 2026-12-11 本地提交 `3ebc183d` 的[迁移台账](../audit/legacy-api-continuation-20261211.json)。当时 supplier 共 182 条，139 条有实现，12 条已退役，31 条仍缺。下表行号和动作取自[已提交路由清单](../audit/legacy-route-authority.json)的 `surfaces.supplier`。已接入 3 条发票读取、1 条本店电子面单发件配置、2 条模板查询路径、1 条版权展示读取、1 条本店配送员列表、1 条分类快捷编辑及 2 条拒绝退款路径，余 20 条。表中按原始方法区分同路径的读、写。现代替代流程和其他应用的同名路由只作旁证。

## 自用发票，4 项中已接入 3 项

| 行 | 路径 | 旧动作 | 结论 |
| --- | --- | --- | --- |
| 392 | `GET /supplierapi/order/invoice/chart` | `v1.order.StoreOrderInvoice/chart` | 已接入。按当前租户和筛选条件统计全部匹配申请，分页只校验边界。 |
| 394 | `GET /supplierapi/order/invoice/list` | `v1.order.StoreOrderInvoice/list` | 已接入。按申请时间、申请 ID 倒序返回 `list,count,page,limit`。 |
| 398 | `GET /supplierapi/order/invoice_order_info/:id` | `v1.order.StoreOrderInvoice/orderInfo` | 已接入。参数为申请行正整数 ID，响应含本订单的 `invoice,order,cart_items`。不按模板、订单主键或订单号回退。 |
| 396 | `POST /supplierapi/order/invoice/set/:id` | `v1.order.StoreOrderInvoice/set_invoice` | 未接入。缺供应商签发、拒绝及修改票号的独立权限和凭据，版本、防重及拆单金额证据也须和开票责任主体绑定。普通订单管理权不足以证明签发权。 |

### 权限、范围和投影

[供应商普通订单发票合同](php-ts-supplier-order-invoice-review-20261019.md)、[现有记录投影](../src/services/supplier/SupplierOrderInvoiceReview.ts)和[既有原生用例](../test/supplier-order-invoice-review-native.test.ts)证明供应商可以核对本店订单的冻结申请。[供应商权限规则](../src/services/supplier/SupplierPermissionService.ts)的 `order/` 读取要求 `supplier.order.view`，保留原订单管理权继承、店主及 type=4 数字菜单解析。新路由没有更改权限映射。平台的[发票订单合同](admin-invoice-legacy-routes.md)提供同名动作的申请行 ID 和状态口径，平台的身份、可见字段、搜索范围和开票写入不适用于本接口。

- [控制器](../src/controllers/supplier/SupplierInvoiceReadController.ts)只接受供应商 JWT 和有效后台绑定。GET 和 HEAD 同权，鉴权前设置私有、禁止缓存及禁止发送来源的响应头。租户取自账号关系。拒绝 `supplier_id`、`uid`、`store_id`、其他未知字段、重复键、非规范 ID、异常编码和正文。详情不接受查询参数。
- [服务](../src/services/supplier/SupplierInvoiceReadService.ts)在同一个可重复读只读快照中，于查询前后按数据库时钟核验会话、账号、密码版本、店铺和订单查看权。只取本店已付、未删除的履约单。付款父单必须已付、未删除、同买家和支付方式，且同店同门店，或是已完成分配的零供应商零门店平台父单。明细、列表和统计的 SQL 都在分页之前验证归属。不能用父单号读取兄弟单。跨店、缺失、归属不明及非活动申请统一返回业务 404。
- 要求买家相符、类别为 order、申请已付未删、状态和类型有效、金额非负，当前订单及其付款父单无第二份活动申请。付款汇总和归档不参与此列表与统计。旧普通订单详情的归档核对仍保持原行为。商品行须有 1 至 200 条，商品 ID 和数量为正、合计等于订单数量，买家及归属一致。整单旧 0/0 行可以读取，不能与显式归属混用。快照须为 JSON 对象，单行至多 64 KiB，整单至多 512 KiB。详情再次核对商品 ID 和名称等标量，冲突时拒绝。
- [输入](../src/services/supplier/SupplierInvoiceReadInput.ts)沿用[供应商订单](../src/services/supplier/SupplierOrderListInput.ts)的闭区间秒值 `start_time,end_time`，两端同时传，最多 366 天。分页默认 1、10，页长上限 100，偏移上限 10000。`field` 支持 `all,order_number,invoice_name`，`keyword` 最多 100 个字符，按字面搜索公开订单号或抬头，不搜索客户资料和税务联系方式。`status` 支持 `all,pending,0,1,-1,refunded`，分别对应统计 `all,pending,unissued,issued,rejected,refunded`。待开是未开的一部分，已退款单不能计入待开或已开。
- 列表的 `id` 是申请行 ID，`order_id` 是履约单主键，`order_number` 是订单号。列表不带税号和联系方式。详情使用普通订单已有的有限税务字段和本次申请的记录金额，商品只返回 ID、名称、规格、数量和赠品标记。不查当前开票模板、账户资料或外部渠道，不提供卡号、额外电话、原始商品 JSON、虚拟卡密、处理版本或操作许可。旧供应商独立发票页缺逐字段的 PHP 响应样本，以上为当前实现的明确合同。
- [专项 HTTP 测试](../test/supplier-invoice-legacy-http.test.ts)使用合成 JWT、真实路由和独立内存 PostgreSQL，核对只读事务隔离级别、权限撤销、跨店混合主单、总量与快照异常、过滤和不外联。未以此声称真实 PG16 运行角色、托管环境或税务服务验收。

## 登录、公开信息和测试入口，6 项中已接入 1 项

[当前供应商路由和鉴权顺序](../src/routes/supplierapi.ts)将登录、登录资料和验证码开关置于供应商认证之前。[SupplierController](../src/controllers/supplier/SupplierController.ts)的登录使用 account、pwd。开关为关不能证明验证码挑战或校验成功。客户端 [supplier.ts](../../view/supplier-ts/src/api/supplier.ts) 未给出下列六项的供应商专有消费合同。

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 22 | `GET /supplierapi/ajcaptcha` | `Login/ajcaptcha` | 缺供应商挑战类型、响应、过期和会话绑定。消费者端同名不可用处理器也不提供挑战。 |
| 24 | `POST /supplierapi/ajcheck` | `Login/ajcheck` | 缺 proof 格式、校验来源、失败限次及一次性凭据如何接入供应商登录。 |
| 31 | `GET /supplierapi/captcha_store` | `Login/captcha` | 缺图片或响应格式、挑战键、核验者和有效期。动作名不足以确定与滑块共用协议。 |
| 27 | `GET /supplierapi/code` | `Test/code` | 缺业务用途、参数、授权边界和副作用说明。不能据 Test 名称自动退役。 |
| 28 | `GET /supplierapi/index` | `Test/index` | 缺返回类型及实际调用证据。供应商首页已使用 home 系列，不能由此推导该动作。 |
| 33 | `GET /supplierapi/copyright` | `Common/getCopyright` | 已接入受限的版权展示读取，见下文。 |

### 供应商版权展示

[消费者端同名动作](../src/controllers/api/v1/PublicController.ts)与[后台版权展示](admin-legacy-header.md)使用同一组公开配置。新[供应商入口](../src/controllers/supplier/SupplierCopyrightController.ts)只返回 `copyright_context`、`copyright_image`、`image_site_url`。缺项为空字符串，不读取商户配置，不提供商业授权结论。[客服端](../src/controllers/kefu/KefuController.ts)的常量响应不能证明供应商也应返回该格式。尚无旧供应商的匿名访问和逐字段响应证据。

- 仅允许 GET 和 HEAD。拒绝正文及所有查询参数，鉴权前设置私有、禁止缓存和禁止发送来源的响应头。使用供应商登录、当前店铺和 `supplier.config.view`。管理权限沿用原有查看继承。[权限解析](../src/services/supplier/SupplierPermissionService.ts)跳过指向版权入口的数字菜单，防止其授予整个履约配置的查看权。
- 在两个独立的只读快照中核对账号、密码版本、店铺、数据库时钟和权限。中间由普通应用配置服务读取平台配置，允许使用现有缓存。最终复核可看见读取期间的撤权。[合成 HTTP 用例](../test/supplier-copyright-http.test.ts)覆盖角色、绑定、缓存、缺省值、拒绝输入和读取期间的变更。

## 商品，2 项中已接入 1 项

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 189 | `PUT /supplierapi/product/category/set_category/:id` | `product.StoreProductCategory/set_category` | 已按[分类快捷编辑新合同](supplier-product-category-management.md)接入，限本店单个分类名或排序。 |
| 193 | `GET /supplierapi/product/product/get_temp_keys` | `product.StoreProduct/getTempKeys` | [旧平台调用](../test/fixtures/php-admin-source/src/api/product.js)只说明获取上传参数。[现有供应商上传](../src/services/supplier/SupplierProductVideoUploadService.ts)有独立受控分片流程。缺原提供方、对象前缀、租户约束、过期及签发范围，不能返回长期凭据。 |

## 本店电子面单发件配置

清单第 325 行的 `GET /supplierapi/order/sheet_info` 对应 `Order/getDeliveryInfo`。客服同名动作和移动管理端的配送配置均返回五项发件默认值，见[客服配置](../src/services/kefu/KefuFulfillmentService.ts)和[移动管理端](../src/services/admin/AdminMobileOrderReadService.ts)。供应商使用[本店配置](../src/services/store/StoreScopedConfigService.ts)及[面单任务](../src/services/waybill/OrderWaybillJobService.ts)的字段和范围。旧 PHP 的异常消息、空配置时的具体响应仍未逐项确认。

- [读取接口](../src/controllers/supplier/SupplierSheetInfoController.ts)不接受查询参数或正文。GET 和 HEAD 均需真实供应商登录、`supplier.order.view`、`supplier.waybill.manage` 和 `supplier.config.view`。数字 GET 菜单仍只映射订单查看，不能单凭该菜单签发或看发件资料。响应包括错误均禁止缓存。
- [只读服务](../src/services/supplier/SupplierSheetInfo.ts)在可重复读快照内核对账号、供应商关系、口令版本、角色及数据库时钟。只读 `type=2` 且 `relation_id` 属于当前登录供应商的六个配置项，要求电子面单已启用、无重复且快递公司可用。返回 `id`、`express_temp_id`、`to_name`、`to_tel`、`to_add` 五个字符串，无密钥、云打印机编号、订单或收件人数据。
- [发货表单](../../view/supplier-ts/src/pages/Orders.vue)仅在本人有配置查看权时显示该预览，关闭弹窗、切换发货方式或会话失效会清理信息。手选公司不被迟到的响应覆盖。签发不回传发件信息，仍走原有整单、拆单请求及权限校验。无配置查看权的账号仍可按原权限手选快递公司。
- [HTTP 用例](../test/supplier-sheet-info-http.test.ts)使用真实中间件和隔离的内存数据库，覆盖混合租户、角色撤销、失效账号、配置损坏与关闭、整组拒绝及禁止外联。[组件用例](../test/supplier-sheet-info-frontend.test.ts)覆盖预览时序和签发参数。

## 供应商电子面单模板查询

[签入的旧管理端订单调用](../audit/delivery-author-source-binding-20261026.json#L22)的 `orderExpressTemp` 说明 GET `/order/express/temp` 使用快递公司编号 `com`。旧供应商路由第 329 行的动作是 `Order/express_temp`。后续确认其引入公共 Order，PHP 返回数组，旧 `autoSend.vue:306` 读取 `res.data`。现有 TS 供应商页依赖 `data.data`，本轮未改变这一既有响应，旧页面兼容性仍待解决。与[客服查询](../src/services/kefu/KefuFulfillmentService.ts)及[移动端输出](../src/services/admin/AdminMobileFulfillmentService.ts)交叉核对后，使用同一号通模板目录。上述调用记录属于管理端，尚未证明旧供应商的返回字段和错误消息逐项一致。

- [控制器](../src/controllers/supplier/SupplierSheetInfoController.ts)在 `/order/express/:id` 前注册固定路径。GET 和 HEAD 都要求登录和面单配置读取的三项权限，只接受一个 `com`。原数字菜单仍只授予订单查看。
- `route/supplier.php:400` 明示 `/order/expr/temp` 为电子面单模板列表，但旧供应商目录没有对应的 `v1.order.StoreOrder` 控制器。同仓 `StoreIntegralOrder.php:330-348` 的两个相近动作均调用 `express()->temp(com)`，返回层级不同。新路径独立校验 URL，复用本店查询和下述白名单字段，不透传上游对象。此为受限替代合同，不代表已证实旧响应层级。
- [目录服务](../src/services/supplier/SupplierWaybillTemplates.ts)核对唯一在用、可见且名称有效的公司，按照本店已保存的云打印机配置选择模板协议。首次配置可在启用签发前查询。除认证外，只向固定模板端点发公司编码，不发打印机编号、订单、收发件人或店铺数据。网络请求前后分别在只读快照复核登录、店铺、权限、公司和打印机。失败不返回部分目录、凭据或上游错误。
- 返回 `data.data` 列表，每项只有 `title,temp_id,pic`。目录不超过 100 项，拒绝重复或冲突的模板 ID、无效预览地址。[供应商履约配置页](../../view/supplier-ts/src/pages/Settings.vue)保留手填，通过公司 ID 解析编码后显式查询。选择只更新草稿，不访问外部图片。修改打印机编号后需先保存。切换租户、撤权或更换公司使旧候选失效。
- `GET /supplierapi/config` 继续提供登录后的导航配置。`POST /supplierapi/config` 与 `POST /supplierapi/system/config` 均需 `supplier.config.manage`，旧数字菜单不能凭新增的权限检查获得写权限。参见[真实路由和内存数据库测试](../test/supplier-waybill-template-http.test.ts)与[界面交互测试](../test/supplier-waybill-template-frontend.test.ts)。未连接真实一号通或签发面单。

## 履约、面单、打印和批量任务，7 项中已接入 4 项

[供应商订单调用](../../view/supplier-ts/src/api/supplier.ts)和[配送修订合同](php-ts-supplier-order-distribution-20261019.md)区分首次发货、配送信息修订、历史包裹、物流轨迹与打印。旧 GET 可能创建任务，不能直接换成普通可预取读取。

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 317 | `GET /supplierapi/order/delivery/list` | `Order/get_delivery_list` | 已接入[本店配送员只读选择器](../src/services/supplier/SupplierDeliveryList.ts)，不提供分派权限。 |
| 325 | `GET /supplierapi/order/sheet_info` | `Order/getDeliveryInfo` | 已接入本店电子面单发件配置，见上文。 |
| 329 | `GET /supplierapi/order/express/temp` | `Order/express_temp` | 已接入电子面单模板目录，见上文。 |
| 400 | `GET /supplierapi/order/expr/temp` | `v1.order.StoreOrder/expr_temp` | 已按受限替代合同接入模板目录，见上文。 |
| 333 | `GET /supplierapi/order/print/:id` | `Order/order_print` | [现有 POST](../src/controllers/system/PrintJobController.ts)用订单 ID、request_key、可选 printer_id，要求订单查看及打印管理。[测试](../test/receipt-print-job.test.ts)锁定 POST。缺旧 GET 的预览或下发区分、重复点击与重放协议。 |
| 351 | `GET /supplierapi/order/hand/batch_delivery` | `Order/hand_batch_delivery` | [队列测试](../test/supplier-queue-migration.test.ts)和[导出测试](../test/supplier-export-migration.test.ts)仅支持已归属记录。缺任务输入、是否启动发货、幂等、操作者及失败恢复。 |
| 365 | `GET /supplierapi/order/order_dump/:order_id` | `Order/order_dump` | 只能确定参数名。缺订单号或主键的消歧、动作用途、输出及是否写入的证据。不能以现有订单导出代替。 |

### 本店配送员列表（2026-12-14）

PHP `Order::get_delivery_list` 调用 `DeliveryServiceServices::getDeliveryList(2, supplierId)`。按 `DeliveryServiceDao::getServiceList` 的 ID 倒序及旧 `autoSend.vue` 实际消费字段返回 `{list,count}`，列表仅含 `id,uid,wx_name,phone`，`wx_name` 来自配送记录的 nickname，不查询用户资料。只取登录供应商名下 type=2、启用、未删且 ID 和 UID 为正的记录。

因涉及电话，除订单查看外还要求订单管理权。分页默认 page=1、limit=10，页长至多 100、偏移至多 10000。不允许正文、重复参数和客户端指定租户。查询和计数使用同一只读快照，见[HTTP 隔离测试](../test/supplier-delivery-list-http.test.ts)。不改变履约服务对实名配送的限制。

## 售后、积分和删除，6 项中已接入 2 项

旧供应商 `orderList/index.vue:916-919` 和 `refund/index.vue:426-429` 均传当前 `row.id`。公共 `StoreOrderRefundServices.php:1073-1113` 的 `noRefundForm` 使用售后申请 ID，`refundIntegralForm` 使用订单 ID。2026-12-14 进一步核对：供应商 `Order.php` 通过 `use CommonOrder` 引入 `app/common/controller/Order.php:979-1007,1034-1073`，直接使用上述 ID，未做转换。旧页面混传风险仍须解决。两个命名空间可能同号，不能依次查找或按第一条申请回退。[现有售后服务](../src/services/supplier/SupplierAfterSaleService.ts)按售后行授权，[主动退款](../src/services/supplier/SupplierProactiveRefundService.ts)有自己的目标核验，二者不能混用。

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 355 | `GET /supplierapi/order/no_refund/:id` | `Order/no_refund` | 已接入受限拒绝表单，只认本店售后主键。 |
| 357 | `PUT /supplierapi/order/no_refund/:id` | `Order/update_un_refund` | 已接入签名版本确认，复用售后拒绝事务，不付款。 |
| 361 | `GET /supplierapi/order/refund_integral/:id` | `Order/refund_integral` | 公共表单默认 back_integral 为 use_integral 减已退积分。仍需防止旧客户端传错主键并确认拆单分配口径。 |
| 363 | `PUT /supplierapi/order/refund_integral/:id` | `Order/update_refund_integral` | 缺供应商改动积分账本的授权、数量依据、重复退款防护与审计。 |
| 367 | `DELETE /supplierapi/order/del/:id` | `Order/del` | 缺可删除状态、供应商独立隐藏或全局删除的区分及履约、退款、发票历史保护。 |
| 369 | `POST /supplierapi/order/dels` | `Order/del_orders` | 除单项删除缺口外，缺 ID 集合格式、跨租户混合提交拒绝规则和事务粒度。 |

### 拒绝退款的受限合同（2026-12-14）

两条路径都要求 `supplier.order.view` 和 `supplier.refund.manage`。旧数字菜单不能直接赋予售后管理权。[控制器](../src/controllers/supplier/SupplierRefusalController.ts)只接受售后主键，不接受查询参数；表单含订单号、售后单号和绑定操作员、租户、登录信息及申请事实的签名版本。提交 JSON 仅包含原 `order_id`、`refund_order_id`、`revision` 与 `refund_reason`（最多 255 个 UTF-16 码元，不接受控制字符）。仅提交原因的旧页面需要适配。没有更改独立的 `/refund/refuse/:id` 接口。

[服务](../src/services/supplier/SupplierRefusal.ts)限已付、未拆分的普通本店订单，须有明确的本店商品行和有效的数量预占。只处理待审的仅退款申请。与本店其他订单主键同号、多笔活动申请、已有渠道记录或已退金额非零均阻断。提交在共享拒绝事务内复核，释放原预占、写入订单状态和通知事件。同一签名和原因在事实未变化时重试不重复写入。参见[HTTP 测试](../test/supplier-refusal-http.test.ts)。未验证原生多连接竞争、生产运行角色或旧页面完整交互。

## 线下收银，2 项未接入

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 388 | `GET /supplierapi/order/offline_scan` | `v1.order.OtherOrder/offline_scan` | [平台收银码](admin-offline-order-read.md)依赖独立收款主体。缺本店收款归属、允许的码类型、渠道配置与是否生成新码的授权。 |
| 390 | `GET /supplierapi/order/scan_list` | `v1.order.OtherOrder/scan_list` | [other_order](../src/models/schema/paid_membership.ts)有 store_id 和 staff_id，未见供应商外键。平台 type=3、paid=1 只确定业务状态，无法证明租户隔离。不能把门店 ID 当成供应商 ID。 |

## 顾客资料，4 项未接入

[平台顾客读取](admin-user-legacy-reads.md)有独立权限和输出约束。[供应商权限表](../src/services/supplier/SupplierPermissionService.ts)没有通用 user 域。订单收件人、供应商自有标签元数据均不能证明可查看跨商户顾客档案。

| 行 | 路径 | 旧动作 | 可确认范围与缺口 |
| --- | --- | --- | --- |
| 433 | `GET /supplierapi/user/user/:id` | `user.User/read` | 缺客户 ID 的供应商关系、可见基础字段、匿名和已删除账号边界。 |
| 435 | `GET /supplierapi/user/one_info/:id` | `user.User/oneUserInfo` | 缺汇总的订单范围、可见金额和联系方式脱敏依据。 |
| 437 | `GET /supplierapi/user/visit_list/:id` | `user.User/visitList` | 缺只归本店的访问记录来源、允许查看的访客行为、时间和分页字段。 |
| 439 | `GET /supplierapi/user/spread_list/:id` | `user.User/spreadList` | 缺推广关系归属、允许展示的下级、佣金及分页范围。不能借平台推广员查询展开跨商户关系。 |
