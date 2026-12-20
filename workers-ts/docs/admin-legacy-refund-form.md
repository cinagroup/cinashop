# 订单主动退款申请表单

[路由快照](../audit/legacy-route-authority.json)原 1366 和 2495 行区分自营与供应商订单。已提交的 [order.js 第 132–140 行](../audit/delivery-author-source-binding-20261026.json)和[供应商订单调用](../test/fixtures/php-admin-source/src/api/supplier.js#L154)都以订单数字主键请求主动退款表单，无查询参数。这两项不同于按售后申请编号进行审批的表单。未取得旧动态表单完整响应，采用当前[主动退款创建合同](admin-refund-creation.md)与[客户端确认步骤](../../view/admin-ts/src/pages/refund/RefundCreation.vue#L81)提供只报价、显式确认后另行创建的表单。

| 请求 | 独立授权 | 归属 |
| --- | --- | --- |
| GET `/adminapi/order/refund/:id` | `order_refund_form.view` | 无门店、供应商或代管记录的独立自营实体订单 |
| GET `/adminapi/supplier/order/refund/:id` | `supplier_order_refund_form.view` | 平台代查的独立供应商实体订单，供应商有效且每个商品行都明确属于该供应商 |

- 两项都要求平台 Admin，拒绝事业部和关联主体。普通管理员另需 `refund.manage` 和 `order.view`，后者保留管理权继承。按报价协议传 `X-Refund-Operation-Scope: v1:admin:<当前管理员 ID>`。旧客户端须补入该头。禁止查询、请求体、幂等键、方法覆盖和租户选择头。HEAD 共用相同权限，禁止缓存。
- 只接受已付、独立、无拆单、归属明确的实物订单。按[既有报价策略](../src/services/admin/AdminRefundQuotePolicy.ts)在短事务里锁定授权、订单、售后期限与商品，锁后复核归属及权限。使用与现代报价相同的可退款数量、分摊、历史申请、售后期限、快照指纹和上限校验。订单不可见或归属不符返回 404，身份头冲突为 412。报价依据或资格有变化时须重新报价。GET 不执行退款、不生成申请或幂等键、不预占额度。
- 返回订单摘要、完整 `quote`、表单字段和创建默认值。按剩余可退商品报价，`quote.items` 展示具体商品，`defaults.items` 为创建协议要求的空数组。若需改选商品，应重新请求现代报价。金额与原因须人工确认，随 `defaults` 合并为创建正文。沿用当前客户端保存完整意图与 UUID 的机制，仅在确认后附加本次申请的 `Idempotency-Key` 及同一身份头，另行 POST 到 `/adminapi/refund/creation/create`。此 POST 仍然只创建申请。表单另列独立确认的 PUT，不能把同一按钮同时绑定到两个动作。
- [合成 HTTP 测试](../test/admin-legacy-refund-form-http.test.ts)分别通过两个入口回读，核对现代报价、创建协议解析、身份撤销、归属混淆、网关零调用和业务表、申请、序列不变。

## 确认剩余商品主动退款

[已签入路由](../audit/bargain-records-source-binding-20261027.json)第 1368、2497 行的 `StoreOrder/update_refund` 与相邻 GET 采用同一订单主键。第 1358 行的 `open_order_refund` 标为后台拆单退款，另见[自营订单按件退款](#自营订单按件退款)。旧 PUT 的完整提交体未取得。这里沿用[主动退款协议](admin-refund-creation.md)处理本次剩余的全部可退件数，金额可以小于报价。不会把部分金额换算为部分件数，也不生成新的实物子单。

- `PUT /adminapi/order/refund/:id` 另需直接权限 `order_refund_submit.manage`。`PUT /adminapi/supplier/order/refund/:id` 另需 `supplier_order_refund_submit.manage`。两者都保留对应的 GET 授权、主体约束和实时权限复核。数字菜单不能授予新增权限。
- 读取表单，核对订单、剩余商品、数量及上限。仅在明确同意创建申请并执行退款后，按 `return_funds.action` 发送无查询 PUT。将 `return_funds.if_match` 原样作为 `If-Match`，沿用同一管理员身份头，指定 UUID v4 `Idempotency-Key`。JSON 取 `defaults` 并加 `confirmed: true`、两位小数字符串 `refundPrice` 和 `reason`。保留原请求及操作号。修改商品范围需重新报价，本入口拒绝显式选行。
- [表单及确认服务](../src/services/admin/AdminLegacyRefundForm.ts)把确认版本绑定到会话、订单身份、报价上限、指纹和业务域。创建阶段在订单锁内重验归属、报价、售后时限和件数。申请、商品预留与创建回执同一事务提交。[执行阶段](../src/services/admin/AdminRefundCreationService.ts)再核对权限、订单和商品归属，沿用原渠道状态机和资金回执。两个阶段独立提交。创建成功不代表退款已完成。
- 超时或失败时用原操作号按 `/adminapi/refund/creation/receipt` 和 `/adminapi/refund/operations/receipt` 的协议分别核对。创建已完成而执行回执缺失时，原请求重试可继续原操作。已放弃的创建不执行。已有渠道受理回执时 PUT 仅回放，后续核验及明确重试沿用现代协议。禁止换新操作号重试。
- [合成测试](../test/admin-legacy-refund-form-http.test.ts)使用隔离数据库及原创建、执行回执表，拦截所有支付渠道与网络请求。原页面及原生 PG16 多连接竞争未验证。

## 自营订单按件退款

[路由原文](../audit/product-unit-author-source-binding-20261026.json)第 1358 行的 `StoreOrder/open_order_refund` 注释为后台拆单退款。现有[主动退款协议](admin-refund-creation.md)和[按行资金分配](refund-line-finance.md)支持从原订单选取商品和件数，独立核算报价、商品预留、退款和库存恢复。此处采用这个按件语义，保留原订单号，不建立实物发货子单。旧 PHP 请求体、实物分单及其关联单号未取证。[嵌入端](admin-refund-legacy-retirement.md) `/api/admin/order/open/refund/:id` 仍受控拒绝。

平台管理员对 `POST /adminapi/order/open/refund/:id` 需同时具备 refund.manage、order.view、order_refund_form.view、order_refund_submit.manage 与独立的 order_item_refund.manage。数字菜单不能代授。仅支持前述自营订单，拒绝门店、代管订单和供应商业务。使用当前登录凭据、`X-Refund-Operation-Scope: v1:admin:<管理员主键>` 和 UTF-8 JSON，最多 16 KiB。禁止附加查询、身份覆盖及重复键。

1. 按同一路径先报价。正文为 `{"version":"admin-refund-creation-quote-v1","orderId":1,"mode":"items","items":[{"cartId":501,"cartNum":1}]}`。orderId 与路径均为订单主键，cartId 是原始购物车编号，每行只选一次，最多 100 行，件数为正整数。不得携带执行版本或请求号。报价只获取短时锁，不产生预留或申请。
2. 逐项核对 quote 的会员、订单号、商品、数量、金额和时限。沿用[客户端协议](../../view/admin-ts/src/utils/refundCreation.ts)的 parseCreationQuote 和 makeCreationIntent，保存原请求。明确确认后，向 return_funds.action 提交 intent.body 和 `confirmed: true`，含两位小数 refundPrice 及 reason。Idempotency-Key 为原 nonce，If-Match 使用 return_funds.if_match。版本绑定会话、订单、报价源、金额上限及排序后的商品件数。不能混用 PUT 表单或改选同价商品。报价本身不授权执行。
3. 创建和执行分别复核权限与订单归属，商品、资金和回执由原事务协议处理。用 applyCreationResponse 解析结果，出现超时、撤权或执行失败时按前述两个回执核对原操作。创建已提交且资金回执失败时保留原预留。重试不得重新生成请求号。

[合成联测](../test/admin-legacy-refund-form-http.test.ts)直接使用管理端选品、报价、请求摘要和资金回执解析代码。覆盖两件退一件、库存及 SKU 只恢复一件、跨主体拒绝、撤权、执行事务失败后原号恢复和重复提交。保留现代页面现有请求路径，未切换真实支付或验证旧 PHP 页面。
