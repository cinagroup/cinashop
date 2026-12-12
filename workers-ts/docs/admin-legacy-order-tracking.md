# 平台自营订单的本地快递运单

[旧管理端路由清单](../audit/legacy-route-authority.json)第 1372 行记录 `GET /adminapi/order/express/:id`，目标为 `StoreOrder/get_express`。[旧 Order 公用方法与查询物流调用](php-ts-supplier-order-tracking-20261019.md)说明按具体包裹查询，响应有 `delivery_name`、`delivery_id` 及 `result[{time,status}]`。[现有物流服务](../src/services/order/ExpressService.ts)在未配置轨迹服务时展示商家填写的运单，并明确标示数据来源。

本入口只覆盖平台自营包裹的本地分支。当前[订单详情](admin-order-legacy-detail-reads.md)返回 `id`、`order_id` 和配送字段。调用方使用内部主键 `id`，例如 `GET /adminapi/order/express/11`。不能提交公开单号、供应商身份、查询参数或请求体。旧桌面页面全部展示字段、实时渠道访问权限与拆单根聚合方式仍缺直接证据。

## 授权和包裹归属

- 仅平台 Admin 可读。中间件校验独立的 `order_tracking.view`，只读事务中复核该权限和 `order.view`，沿用既有订单管理继承与超级管理员判定。拒绝其他主体和分区账号。旧数字菜单、承运商选择器与配货单权限不自动授予运单读取权。
- 按[自营订单范围](../src/services/admin/AdminSelfOperatedOrderScope.ts)过滤，只查普通实物、未删、已付、快递且原始状态 1、2、3 的独立订单。排除拆单根、子单、已有子单的记录、供应商、门店、分销事业部、配送员、代履约及待分配记录。委派表存在时核对目标与根，撤销后也不能当作从未委派。无法确认委派目录可读性时拒绝。
- 校验全部商品行与买家、订单、商品、数量和自营快照一致。单单最多 200 行，单个快照至多 65536 字节，总量至多 8 MiB。空明细、拆分标记、其他主体、重复购物车标识、损坏或不明确的商品数据均失败。
- 使用可重复读只读事务、SQL 时限和响应前会话期限复核。GET 与 HEAD 的成功和失败响应均禁止缓存。不修改任何记录或派发任务，不调用物流提供方或访问 KV。

## 返回内容和未支持分支

单包裹返回实际单号、快递公司、快递代码、商家填写的运单号及商家发货或订单收货状态。同时提供 `order`、单个 `packages`、旧字段 `delivery_name`、`delivery_id`、`result` 和现行 `express`。沿用 `ExpressService` 的未配置分支，`trackingSource=merchant`、`trackingState=not_configured`、`lastUpdatedAt=0`。轨迹数组为空，消息明确说明仅展示商家运单。不会从订单收货状态推断承运商签收，也不把支付或发货日志作为扫描节点。

平台 `logistics_type` 通过同一事务的 `SystemConfigDao` 读取，沿用平台排序及 JSON 标量解析。只支持缺省、0、1。配置为 2 或未知值时返回 HTTP 与业务码 503，不伪装成渠道未配置。只读该选择值，不读取提供方凭据。若包裹没有真实运单、字段疑似联系方式、命中了本单的姓名、地址、手机号、核销码或支付单号，或不在自营范围，返回业务码 404。参数和损坏商品快照按既有校验返回 400。拒绝时无数据。响应不包含买家联系方式、收件地址、内部备注、商品快照、电子面单原文或付款资料。

[专项 HTTP 回归](../test/admin-legacy-order-tracking-http.test.ts)用合成 JWT、角色、内存 PostgreSQL 和真实路由，比对现有物流服务的未配置分支，检查撤权、主体边界、委派目录异常、字段脱敏、渠道开启后的拒绝、零出站和表内容一致。

## 相邻路径仍待补

- 第 1370、1432 行的 `/order/express/temp` 与 `/order/expr/temp` 指向不同目标。未确认文件或列表、公司参数、模板来源及可否访问电子面单提供方。`temp` 不是合法包裹 ID。
- 第 1378、1380 行的 `/order/distribution/:id` 仍缺平台手填运单修订条件。当前 [Admin 发货](../src/controllers/api/v1/AdminCrudController.ts)会设置 `isStockUp=1` 并写入发货通知。[供应商修订服务](../src/services/supplier/SupplierOrderDistributionService.ts)会阻止改动带该标记的记录。需明确修订对已发送或在途通知、面单、原渠道与已提交确认的影响。
- 第 1450、1451 行的同城取消表单及提交仍缺[各渠道的可取消时点、费用、理由和失败恢复](admin-city-delivery-cancellation-contract-review-20261001.md)。第 1382、1384 行的拒绝退款表单仍缺订单与申请的唯一对应、阶段、拒绝原因、预留释放和支付竞争约定。第 1360、1362 行的核销表单仍缺目标、用户在场凭证、次数及重放处理。详情见[履约待核证据](admin-pending-fulfillment-evidence.md)。上述表单及动作继续待补。
