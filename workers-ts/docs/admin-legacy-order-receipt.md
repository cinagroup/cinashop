# 平台确认快递订单收货

[路由快照](../audit/legacy-route-authority.json#L9439)和[平台代管入口](../audit/legacy-route-authority.json#L14281)的目标均为 `take_delivery`。[签入原文](../audit/bargain-records-source-binding-20261027.json#L10)第 1350 和 2485 行均标注“确认收货”。[供应商自用请求](../../view/supplier-ts/src/api/supplier.ts#L1417)使用内部主键和无正文 PUT，[确认框](../../view/supplier-ts/src/pages/Orders.vue#L529)说明收货会影响结算。它与平台代管使用不同身份。尚无旧平台页面的完整请求、响应样本。以下确认版本与幂等头是本次平台实现的明确要求，未宣称未修改的旧客户端可以直接提交。

| 范围 | 只读确认 | 实际操作 | 独立权限 |
| --- | --- | --- | --- |
| 自营 | GET `/adminapi/order/info/:id?action=take` | PUT `/adminapi/order/take/:id` | `order_take.manage` |
| 平台代管 | GET `/adminapi/supplier/order/info/:id?action=take` | PUT `/adminapi/supplier/order/take/:id` | `supplier_order_take.manage` |

[入口](../src/controllers/api/v1/AdminLegacyOrderReceiptController.ts)要求平台身份。普通管理员还要有 `order.manage`，保留超级管理员规则。事业部、商家账号、旧数字菜单和打印小票权限不获确认权。预览只返回 `id,method,action,supplier_id,shipped_at,version`，不含客户、运单、金额或推广人信息。使用预览所得版本作为带双引号的 `If-Match`，另传小写 UUID v4 `Idempotency-Key`。PUT 拒绝正文、查询和指定其他租户的头部。成功返回 `id,status,received_at,request_id,replayed`，其中订单状态为 2，时间为 Unix 秒。

## 可结算范围

- [服务](../src/services/admin/AdminLegacyOrderReceipt.ts)只受理支付后分配完成的普通实体快递履约单，要求已付款、已发货、未收货、订单及买家有效、无退款或核销、无门店或同城配送委派。支付事件必须已完成并与付款主单匹配，且有对应的付款或拆单和发货历史。不接收待处理的支付事件、线下配送、自提、虚拟发货、售后中或已有退款记录的订单。
- [按供应商分配](../src/services/order/OrderSupplierAllocationService.ts#L162)的混合付款仅对指定子单操作。核对付款主单、买家、全组数量和金额、积分和佣金分摊以及对应原始商品行。支付主单、后续履约或退款拆分、缺明细的旧单不作为结算目标。代管单另核对启用的供应商、明确归属的商品和[成对入账记录](../src/services/supplier/SupplierFinanceService.ts#L125)。待结算金额按商品结算价乘数量加运费复算。
- 预览在只读快照中完成。提交在权限屏障、订单结算锁和行锁内核对版本、支付、商品、归属、退款及配置。复用[收货结算](../src/services/order/OrderBrokerageService.ts#L801)，同一事务更新订单、供应商待结算流水、买家积分和经验、适用的佣金以及 `take_delivery` 历史。沿用该结算服务的通知行为，不重复生成支付事件。没有向外部支付或物流渠道发送请求。
- 回执签名绑定管理员及登录版本、范围、目标、请求号、确认版本和结算记录。回执可验证时同号重试返回原时间，账户余额后续的正常变化不参与重试判断。版本失效、回执不符或已提交结果遭篡改返回 409，首次请求找不到满足条件的订单返回 404。提交前复核实际余额变动、流水、日志和权限，失败回滚整笔变更。

[隔离 HTTP 测试](../test/admin-legacy-order-receipt-http.test.ts)使用合成 PGlite、真实平台路由、角色、付款分配和收货结算服务。覆盖双域隔离、混合付款、重复请求、配置和物流变化、撤权、财务或审计写入失败。不据此推断原生 PG16 多连接竞争结果。
