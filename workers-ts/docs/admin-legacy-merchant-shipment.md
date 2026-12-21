# 商家寄件业务类型与询价

[后台路由](../audit/legacy-route-authority.json#L9339)第 1328 和 1332 行、[签入的桌面端 order.js](../audit/delivery-author-source-binding-20261026.json#L22)第 683 至 699 行以及[物流服务代码](../audit/express-author-source-binding-20261026.json#L70)第 36、44、63 至 76、155 至 175 行共同确定了这两项用途和上游参数。原桌面端 `orderBusinessApi()` 无参数，`orderPriceApi(data)` 提交寄件资料。当前移动端 [POST /api/admin/order/price](../src/controllers/api/v1/AdminController.ts#L374)独立修改未付订单价格，继续使用原权限。

| 平台后台路径 | 额外权限 | 固定上游请求 |
| --- | --- | --- |
| GET `/adminapi/order/kuaidi_coms` | `shipment_catalog.view` | GET `v2/shipment/get_kuaidi_coms` |
| POST `/adminapi/order/price` | `shipment_quote.view` | POST `v2/shipment/price` |

## 输入与结果

- [控制器](../src/controllers/api/v1/AdminLegacyMerchantShipmentController.ts)只接受明确发起的查询。禁止缓存，拒绝预取、跨站探测、主体覆盖、方法覆盖和 URL 参数。GET 不接受正文。HEAD 即使有权限也返回 405，不调用供应商。
- 目录直接按原顺序返回数组。每行 `code` 取原 `value`，`value` 和 `label` 取原 `label`。内层 `list` 每项的 `title` 按“公司名模版1”生成并逐公司重新编号。保留可辨识的模板 ID、业务类型及无查询串的 HTTPS 预览图，丢弃账号和调试字段。不从普通承运商列表或电子面单模板推导目录。
- 询价接受最多 4096 字节的 UTF-8 JSON 对象，禁止重复键。必填 `kuaidicom`、`send_address`、`address`。地址各不超过 255 个字符。可选 `weight` 为正十进制值，最多六位整数、三位小数，`service_type` 为业务编号。省略的两项向上游传空串。地址只取自请求，不查询买家或订单。
- 未取得原平台控制器和完整服务商成功响应样本。[查询服务](../src/services/admin/AdminLegacyMerchantShipment.ts)对金额按标量或对象处理。标量保留原字符串或数字，对象只返回 `price`、`total_price`、`amount`、`fee` 中存在的金额字段，至少一项，最多两位小数。未知格式拒绝，未推断单位或换算。目录和询价的字段范围均需在真实样本可用后复核。

## 权限与失败边界

普通平台管理员还需 `order.manage` 和 `waybill.manage`，保留超级管理员约定。事业部、商家账号、旧数字菜单和原面单权限不获上述独立权限。签入的[寄件审计](../test/integration/MerchantShipmentCallbackAuditWorker.ts#L186)列出 `config_shippment_open`，但没有证明旧控制器的缺省行为。考虑询价会发送地址，本批要求平台该开关唯一且明确开启，拒绝门店配置、缺项和重复项。凭据来自既有环境绑定。不读数据库中的服务商账号或密钥。

[一号通传输](../src/services/waybill/CrmebOnePassWaybillProvider.ts#L446)复用固定 HTTPS 主机、认证缓存和限时请求。认证前、实际查询发送前、向管理员返回结果前，分别以只读快照核对会话、权限和开关版本。外部请求期间不持有事务。目录响应最大 1 MiB，最多 500 家、每家 200 个模板、总计 2000 个。询价响应最大 32 KiB。不自动跟随重定向或重试，配置不完整返回业务码 503，服务商异常或回包无效返回 502。均不回显地址、凭据或上游原始错误。

[合成 HTTP 测试](../test/admin-legacy-merchant-shipment-http.test.ts)核对实际方法、地址、表单、序号、禁用设置、撤权、输入边界、重定向和异常响应，核实未付订单金额、面单任务和支付事件不变。未访问真实服务商，未下单、取消寄件、开通服务或修改物流设置。

## 取消平台商家寄件

第 198 批接入 `POST /adminapi/order/shipment_cancel_order/:id`。第 1330 行指向 StoreOrder/shipmentCancelOrder。[签入的寄件 SDK](../audit/express-author-source-binding-20261026.json)内 Express.php 第 40、118–125 行明确 task_id、order_id 和 cancel_msg，特别注明其中的 order_id 是寄件平台的订单号。未取得旧多店版控制器体和回包样本。迁移端的路径 ID 使用商城订单主键，另传商城单号复核。版本、权限及回执是当前实现约定。

- [订单详情页](../../view/admin-ts/src/components/AdminShipmentCancellation.vue)要求输入取消原因，展示服务商记录的扣费金额，再次输入商城单号才能提交。请求只收 JSON 的 order_no 与 cancel_msg。原因限 100 字。UUIDv4 请求号用于 Idempotency-Key，X-Admin-Confirmed 依次绑定 shipment-cancel、订单主键、preview 或版本、请求号。提交沿用原请求号并附 If-Match 版本。单独核实结果时使用 lookup，仅传 order_no，不会发送取消指令。
- [服务](../src/services/admin/AdminShipmentCancellation.ts)要求平台超管或同时持有 shipment_cancel.manage、order.manage、waybill.manage。平台 config_shippment_open 必须唯一且开启。沿用平台自营订单及商品明细核权，仅允许已付、无拆单、无退款、未发货的普通自营备货快递订单。排除代履约、同城配送、电子面单和独立售后记录。拒绝重复寄件号、回调冲突及未处理事件。版本覆盖管理员、凭据版本、会话时限、原因、服务账号、配置及订单行版本、任务、寄件订单、运单、状态和金额。提交前重新完成检查。先在事务内锁定目标并提交派发记录，再进行外部写入。数据库事务不跨网络调用。
- [一号通寄件列表](https://api.crmeb.com/docs/商家寄件/API/寄件订单列表.html)提供任务号、寄件订单号、快递单号、金额及当前状态。[客户端](../src/services/shipping/OnePassShipmentCancellation.ts)只查固定地址，要求一页最多 100 条内能够核对完整结果，三个标识必须一致且唯一。仅当状态为 0、1、2 才允许首次[取消寄件](https://api.crmeb.com/docs/商家寄件/API/取消寄件.html)。访问令牌、快递员信息及第三方原始响应不返回、不入日志。凭据使用既有 Worker 一号通绑定。
- 派发回执按订单和任务绑定。服务商成功返回 accepted，明确返回业务码 400 记为 rejected，超时、非成功 HTTP 或无效信封记为 uncertain。原编号重放、页面重开、不同管理员查询都不得对同一任务再次派发。服务商列表状态 9 表示已提出取消，99 表示已取消。结果不明或已拒绝时需核实服务商记录，无法证明未发送时不补发。若提交派发记录后进程中断且服务商未收到请求，也需人工核实。
- [既有寄件回调](../src/services/shipping/MerchantShipmentCallbackService.ts)按任务水位更新备货状态。页面分别显示服务商结果与回调是否到达。该入口不发货、不取消商城订单、不更改费用或发起退款。实际费用和退费由服务商结算。未改同城配送及电子面单入口。
- [隔离回归](../test/admin-shipment-cancellation-http.test.ts)使用合成 JWT、PGlite 和网络替身，覆盖原文摘要、编号错配、状态与金额漂移、鉴权撤销、重复请求、日志失败、回执丢失及页面查询。未调用真实寄件或支付服务。
