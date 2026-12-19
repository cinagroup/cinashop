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
