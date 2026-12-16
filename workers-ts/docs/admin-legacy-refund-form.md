# 订单主动退款申请表单

[路由快照](../audit/legacy-route-authority.json)原 1366 和 2495 行区分自营与供应商订单。已提交的 [order.js 第 132–140 行](../audit/delivery-author-source-binding-20261026.json)和[供应商订单调用](../test/fixtures/php-admin-source/src/api/supplier.js#L154)都以订单数字主键请求主动退款表单，无查询参数。这两项不同于按售后申请编号进行审批的表单。未取得旧动态表单完整响应，采用当前[主动退款创建合同](admin-refund-creation.md)与[客户端确认步骤](../../view/admin-ts/src/pages/refund/RefundCreation.vue#L81)提供只报价、显式确认后另行创建的表单。

| 请求 | 独立授权 | 归属 |
| --- | --- | --- |
| GET `/adminapi/order/refund/:id` | `order_refund_form.view` | 无门店、供应商或代管记录的独立自营实体订单 |
| GET `/adminapi/supplier/order/refund/:id` | `supplier_order_refund_form.view` | 平台代查的独立供应商实体订单，供应商有效且每个商品行都明确属于该供应商 |

- 两项都要求平台 Admin，拒绝事业部和关联主体。普通管理员另需 `refund.manage` 和 `order.view`，后者保留管理权继承。按报价协议传 `X-Refund-Operation-Scope: v1:admin:<当前管理员 ID>`。旧客户端须补入该头。禁止查询、请求体、幂等键、方法覆盖和租户选择头。HEAD 共用相同权限，禁止缓存。
- 只接受已付、独立、无拆单、归属明确的实物订单。按[既有报价策略](../src/services/admin/AdminRefundQuotePolicy.ts)在短事务里锁定授权、订单、售后期限与商品，锁后复核归属及权限。使用与现代报价相同的可退款数量、分摊、历史申请、售后期限、快照指纹和上限校验。订单不可见或归属不符返回 404，身份头冲突为 412。报价依据或资格有变化时须重新报价。GET 不执行退款、不生成申请或幂等键、不预占额度。
- 返回订单摘要、完整 `quote`、表单字段和创建默认值。按剩余可退商品报价，`quote.items` 展示具体商品，`defaults.items` 为创建协议要求的空数组。若需改选商品，应重新请求现代报价。金额与原因须人工确认，随 `defaults` 合并为创建正文。沿用当前客户端保存完整意图与 UUID 的机制，仅在确认后附加本次申请的 `Idempotency-Key` 及同一身份头，另行 POST 到 `/adminapi/refund/creation/create`。旧 PUT 和执行资金动作均未在此开放。
- [合成 HTTP 测试](../test/admin-legacy-refund-form-http.test.ts)分别通过两个入口回读，核对现代报价、创建协议解析、身份撤销、归属混淆、网关零调用和业务表、申请、序列不变。
