# 平台按订单拒绝售后

**整合说明**：这里按订单主键定位唯一申请，是受限替代合同。PHP 公共 Order::no_refund 实际按售后申请主键查询，不能声称兼容仅传旧 ID 和原因的客户端。平台提交需另带申请 ID、签名版本与幂等键；供应商自用 `/supplierapi/order/no_refund/:id` 保持以售后主键查询的独立合同。

## 自营订单

[旧路由](../audit/legacy-route-authority.json)第 1382、1384 行和[已签入的管理端 order.js](../audit/delivery-author-source-binding-20261026.json)第 169 行表明 `GET /adminapi/order/no_refund/:id` 的路径编号为订单主键，调用者取回拒绝表单。同路径的 PUT 按表单执行。提交字段、回执和并发前置条件采用以下受限协议，未取得旧表单的完整快照。

- 平台管理员需要 order.view、refund.manage 和单独的 order_refusal.manage。事业部管理员、普通订单操作员和复制数字菜单均不能执行。使用规范正整数订单主键，不接受查询或租户头，响应禁止缓存。
- 表单只读，使用可重复读快照。返回 action、method、订单及申请的主键和单号、申请类型、数量、金额、refuse_reason 字段说明与 revision。版本绑定会话、订单、申请、购物明细和行版本。响应不含联系方式、内部备注、申请图片和原商品快照。
- PUT 要求 Idempotency-Key 为 UUIDv4，X-Refund-Operation-Scope 为 `v1:admin:当前管理员编号`。2 KiB 以内的 UTF-8 JSON 对象只传表单的 refund_id、revision 和非空 refuse_reason。原因限 240 个 UTF-16 单位，禁止控制符、尖括号和首尾空白。成功返回 order_id、refund_id、outcome 和 replayed。原请求重试复用回执，同键不同请求返回 409，操作者声明不符返回 412。
- [自营范围](../src/services/admin/AdminSelfOperatedOrderScope.ts)排除门店分配、代管、拆单、待分配和商品归属冲突。仅接受有付款记录的普通自营快递订单，须恰有一条未取消、未删除、未执行的用户申请。历史多笔、已同意退货、已有退款支付行或已退款金额、非唯一商品引用和预占不符均不可处理。未建立预占机制的历史申请仅接受明确无歧义的 cartIds 与数量，且现存预占须为零。
- [拒绝服务](../src/services/admin/AdminLegacyOrderRefusal.ts)按管理员及请求号复用[售后回执表](../src/services/admin/AdminRefundOperationLedger.ts)。在同一写事务内调用[拒绝分支](../src/services/order/StoreOrderRefundService.ts)，锁定售后和订单后再次核对版本，按原申请释放预占。写入拒绝原因、状态、通知事件和审计。核对通知业务字段、商品数量、订单与售后其他字段摘要、授权和回执。任一失败整体回滚。该入口不接受付款指令或调用支付渠道。其他已退役的退款入口保持原状。
- [隔离 HTTP 用例](../test/admin-legacy-order-refusal-http.test.ts)故意使用不同的订单与申请编号，验证历史和有预占两种情形、权限及版本变化、重放、商品与代履约冲突和触发器破坏后的回滚。只验证数据库中的待发送通知，没有真实发送或托管多连接时序验证。

## 平台拒绝供应商订单售后

[签入的供应商订单调用](../test/fixtures/php-admin-source/src/api/supplier.js#L282)明确传入订单主键。[旧路由清单](../audit/legacy-route-authority.json)第 2503、2505 行分别是 GET 与 PUT `/adminapi/supplier/order/no_refund/:id`。使用前述拒绝表单和提交协议，返回时另含 supplier_id，提交不能指定供应商。仅用于平台管理端。[供应商自身的入口](supplier-api-remaining-evidence.md#供应商按订单拒绝售后)使用独立身份、签名和回执，仅共用订单事实核验与拒绝服务。

- 需要 order.view、refund.manage 及单独的 supplier_order_refusal.manage。拒绝事业部管理、复制的数字菜单及只有自营拒绝权的角色。供应商入口与自营入口使用不同签名和请求摘要。同一个管理员、请求号和动作仍受同一回执表的唯一约束，跨入口重试会被拒绝。
- 限独立的普通实物快递订单。使用和[平台修订供应商手填快递](admin-legacy-order-tracking.md#平台修订供应商手填快递)相同的归属校验。明细 type 必须为 2，关联编号、买家、数量、商品快照及申请归属须全部相符。只受理唯一待审且已有可验证数量预占的申请。旧 cartIds 形式不用于供应商订单。
- 复核订单及申请后按实际供应商编号进入[现有管理员审核范围](../src/services/admin/AdminRefundReadService.ts)。锁后验证时锁定供应商目录行，复核目录版本、申请及预占。释放后回读所有关联字段、通知任务和审计回执。不执行退款或调用支付渠道。
- [合成回归](../test/admin-legacy-order-refusal-http.test.ts)用订单 39 与申请 77 验证正确选择和单次释放，并覆盖未预占、重号申请、错属、进入支付流程、重复提交、撤权和操作中停用供应商时的完整回滚。
