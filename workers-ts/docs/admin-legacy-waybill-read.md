# 平台电子面单发件设置和模板查询

[旧源行 1370 和 1400](../audit/legacy-route-authority.json#L9529)区分 express_temp 与 getDeliveryInfo。[已签入的 order.js](../audit/delivery-author-source-binding-20261026.json)第 284 行将快递公司编号传给电子面单模板查询，第 366 行的 orderSheetInfo 不传参数。已核对 JS 字节的 SHA-256 为 `840da69ab157925b165b2f184eee632bf5376a254c3e0745ba538121037b38b3`。按[现行移动后台](../src/services/admin/AdminMobileOrderReadService.ts#L139)、[模板投影](../src/services/admin/AdminMobileFulfillmentService.ts#L56)、[同类查询](../src/services/kefu/KefuFulfillmentService.ts#L312)及[面单任务的配置消费](../src/services/waybill/OrderWaybillJobService.ts#L627)确定字段。旧 JS 透传查询对象，未取得整页调用及逐列响应样例。

- GET `/adminapi/order/sheet_info` 返回平台默认模板 express_temp_id、发件人 to_name、快递公司主键 id、电话 to_tel 和地址 to_add。均为字符串，未配置的值为空。必须另外持有 waybill_sender.view，不能通过查模板取得发件资料。HEAD 同样鉴权。拒绝附加参数，指定公司必须启用且展示。
- GET `/adminapi/order/express/temp?com=SF` 只接受单一公司编码 com，要求 waybill_templates.view。静态路由优先于运单编号，未传公司编码仍返回 400。拒绝预取、导航和跨站标记，HEAD 返回 405。先核对编码唯一且公司可见，读取云打印机是否已配置。经[已有服务商适配器](../src/services/waybill/CrmebOnePassWaybillProvider.ts#L260)查目录，结果为 data 数组，每项只有 title、temp_id 和 pic。拒绝重复编号及带凭据、查询或片段的预览地址。不会通过模板接口访问预览图。
- 两条路径均要求平台管理员另有 order.manage 和 waybill.manage。独立授权不绑定旧数字菜单，事业部、供应商或门店身份均不可代用。拒绝请求正文及主体覆盖，响应禁止缓存。要求平台电子面单开关启用。只读 is_store=0 的指定字段，重复配置、非法值或缺少服务配置时失败。不会下发打印机编号、公司密钥、服务商凭据或订单数据。
- [查询实现](../src/services/admin/AdminLegacyWaybillRead.ts)在只读快照内复核身份、权限与到期时间。模板请求在数据库事务结束后发起，只查询固定的模板目录，按已有合同进行服务商认证，不创建发货或签发任务。返回结果前重新打开只读快照核对授权、公司及配置版本，发生变化时不返回旧结果。服务商异常按业务码 502 返回统一消息。
- [合成 HTTP 回归](../test/admin-legacy-waybill-http.test.ts)使用合成凭据和内存响应，核对实际请求地址、方法、版本、字段、禁用公司、外部响应异常和查询期间授权撤销。使用现行移动后台读取同一配置做比对。未访问真实服务商。

第 1432 和 2546 行的 expr_temp 与 express_temp 对应不同动作。商家寄件业务类型、已签发内容和文件下载另需证据。[供应商自用查询](supplier-api-remaining-evidence.md#供应商自用电子面单)按登录租户取值。平台代查使用下述明确选择器。按 PHP 公共 Order 的返回层级，两个后台前缀的 express/temp 返回 data 数组，expr/temp 返回 data.data 数组。两种路径权限一致，不向客户端透传其他上游字段。

## 平台代查供应商面单

[旧清单](../audit/legacy-route-authority.json)第 2475、2479 行分别指向供应商订单控制器的 getDeliveryInfo 和 express_temp。对照[供应商自用面单](supplier-api-remaining-evidence.md#供应商自用电子面单)、[同域订单筛选](admin-legacy-order-tracking.md)和上述平台面单调用，代查沿用同一字段投影，明确增加单一 supplier_id。未取得旧代查整页的查询样例，不能在缺少该参数时推断供应商。第 2546 行的 expr_temp 同样要求该选择器，禁止跨主体回退。

* GET 或 HEAD `/adminapi/supplier/order/sheet_info?supplier_id=7` 需要 supplier_waybill_sender.view。只读取指定供应商的发件默认值。不会查询平台配置，也不读取订单或已签发的面单。
* GET `/adminapi/supplier/order/express/temp?supplier_id=7&com=SF` 需要 supplier_waybill_templates.view。拒绝 HEAD、导航和预取。调用现有目录适配器时只传公司编码和是否配置打印机，不传供应商编号、打印机标识或寄件资料。
* 两项都要求平台身份及 order.manage、waybill.manage、supplier_directory.view。平台自营的两个面单权限、供应商令牌和旧数字菜单不能替代代查权限。供应商编号必须是唯一的正整数，拒绝额外参数及主体头。限定在用、未删除且有名称的供应商。读取 store_config 的 type=2 和该 relation_id，不回退到平台、门店或其他供应商。目录查询前后重新验证供应商行版本、配置、承运商、权限和登录期限，变更则丢弃目录。

[合成 HTTP 测试](../test/admin-legacy-supplier-waybill-http.test.ts)使用隔离表和模拟服务商，验证两个供应商与同号门店的隔离、数字授权、禁缓存、静态路径优先级及外部读取过程中撤权和变更的失败边界。

第六十九批根据本地提交 `4e599caa` 的合同修正原 express/temp 的响应层级。原有两组测试分别核验精确数组，[四条路径的 HTTP 对照](../test/admin-waybill-catalog-http.test.ts)同时验证两种完整外层结构、字段过滤、跨主体拒绝和查询期间授权变化。

## 已签发电子面单

[已签入的旧管理路由正文](../audit/bargain-records-source-binding-20261027.json)第 1434、2513 行均标“更多操作打印电子面单”，菜单 800 为电子面单打印。[签发服务](../src/services/waybill/OrderWaybillJobService.ts)允许主键或订单号，记录来源订单、签发结果与实际发货单。[发货写入](../src/services/supplier/SupplierFulfillmentService.ts)在实际发货单保留 `kuaidi_label`、承运商和 `express_dump`。[后台面单操作页](../../view/admin-ts/src/pages/setting/WaybillOperations.vue#L34)以 `label_url` 打开已签发的面单。未取得旧 PHP 响应样本。按当前可验证的打印媒介实现只读链接，不调用签发、云打印或外部下载。

- [管理入口](../src/controllers/api/v1/AdminIssuedWaybillController.ts) `GET /adminapi/order/order_dump/:order_id` 与 `GET /adminapi/supplier/order/order_dump/:order_id` 分别要求 `waybill_label.view`、`supplier_waybill_label.view`。两者均要求平台的 `order.manage` 和 `waybill.manage`，保留超级管理员约定，拒绝事业部。历史数字菜单不能自动取得专用权限。HEAD 同权，禁缓存，禁传来源。
- [读取实现](../src/services/waybill/IssuedWaybillLabel.ts) 在限时只读快照中核对实际发货单的正整数主键或订单号。数字同时命中两单时拒绝。拒绝查询、正文、越权主体、未付款、已删除、门店、委派、未发货、支付汇总单和无法核对来源的历史记录。对于拆单，核对支付主单、任务来源和实际发货子单的买家、归属及商品行，不自动选择兄弟单。
- 只接受实际发货单唯一的 SENT 任务。核对签发主体、运单号、承运商、发件快照、模板、任务编号和面单地址。仅返回 `id`（面单任务）、`order_id` 与 `fulfilled_order_id`（实际发货单主键）以及可直接打开的 HTTPS `label_url`。不返回发件人、用户、配置、操作员、密钥或原始快照。已签发标签自身可能含收件信息，不应另行公开。
- 三个入口还在同一快照内核对支付主单上的唯一 `waybill_delivery` 记录。该记录由 [recordFulfillmentReplay](../src/services/supplier/SupplierFulfillmentService.ts#L536) 在发货事务内写入。任务号、请求摘要、实际发货单和拆分结果须吻合。旧数据缺少履约记录或记录重复时不显示面单。
- 整单任务不得带拆单明细。选择全部商品后原单直接发货的情形按当时的购物车 ID 和数量复核，首次拆分按 `old_cart_id` 和数量复核。再次部分拆分时，发货行只保留最初的购物车 ID，不能还原中间购物车的 ID 对应关系。此时核对履约记录的余单 ID、所选明细的唯一性以及每行数量的分布，另行检查实际发货行的商品与主体。未声称可以复原中间行。
- [合成回归](../test/admin-issued-waybill-http.test.ts)覆盖普通自营、供应商、平台支付分配及部分发货，检查两重订单标识、失效链接、任务或订单错配、身份隔离和数据不变。
