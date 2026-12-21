# 平台后台旧充值查询与退款

[旧路由清单](../audit/legacy-route-authority.json)记录了 `UserRecharge/index` 和 `UserRecharge/user_recharge`。这两条路径由 [充值订单只读合同](admin-recharge-order-contract.md) 的控制器和服务承接，沿用已验证的查询参数及响应字段。

| 平台旧 GET | 对应的现行 GET | 查询范围 |
| --- | --- | --- |
| `/adminapi/finance/recharge` | `/adminapi/finance/recharge-orders` | `user_recharge` 按 ID 倒序分页。默认包含未支付、已支付和异常状态，`paid=0` 仅取未支付单。 |
| `/adminapi/finance/recharge/user_recharge` | `/adminapi/finance/recharge-orders/stats` | 始终限 `paid=1`，对所有匹配记录分别汇总本金、退款、小程序本金和公众号本金。赠送额不计入本金，退款单独汇总。 |

两条旧路径均仅挂在 `/adminapi`，HEAD 使用相同鉴权且没有响应体。非超级管理员需要 `recharge_order.view`。保存 `recharge_order.refund` 角色时，现有规则会同时写入查看权。历史裸退款规则、仅有旧路径的数字菜单以及普通财务、充值档位和订单权限均不会因此获得查看权。使用者通过平台鉴权后才进入独立 Admin 数据库会话。

查询接受 `page`、`limit`、`paid`、`keyword`、`start_time` 和 `end_time`。统计同样校验分页与支付状态，实际聚合保留关键词及上海创建时间范围。两条路径均不接受重复键、控制字符或导出参数。列表只投影摘要，搜索手机号、姓名时不会回传这些字段。关联用户缺失仍保留订单，未知充值类型显示“其他充值”。每次查询使用只读、可重复读事务和最多 5 秒的 SQL 语句期限。响应保持 `private, no-store`，失败返回空数据及对应错误码，查询异常不返回虚假零值。

[当前后台调用端](../../view/admin-ts/src/api/rechargeOrders.ts)继续使用现行路径。旧页面入口已重定向至 `/finance/recharges`。已提交证据未提供旧页面所有请求参数和显示字段的逐字协议，因此这里仅承接上述查询与响应。循环导出已按[独立的财务导出合同](admin-finance-legacy-exports.md)接入。

第 195 批接入[经审批的未付充值单删除](#经审批的未付充值单删除)。审批和留档设施未安装时禁止执行。

[隔离 HTTP 测试](../test/admin-recharge-order-legacy-http.test.ts)使用合成账号、菜单和订单，覆盖旧路径与现行调用响应的一致性、已付统计、权限继承、拒绝与失败后的会话关闭。该测试在内存 PGlite 中执行，不涉及支付服务或生产数据。

第 120 批复核时，[旧读取回归](../test/admin-recharge-order-legacy-http.test.ts#L227)明确要求按 ID 删除、退款表单、PUT 及裸 GET 无权限映射，返回 501 且不打开数据库会话。[报价](../src/services/admin/AdminRechargeRefundAdmission.ts#L34)按当前钱包、原支付和渠道授权生成回收或保留赠额的两种选择。[执行](../src/services/admin/AdminRechargeRefundExecutionService.ts#L30)按原键和报价核对申请，已预留的重复请求还可能恢复渠道状态。仍需旧调用方提供的赠额选择、原报价和未知结果恢复约定。两条已接入的充值 GET 不能替代这些证据。

## 充值退款表单与提交

旧清单第 744、746 行对应 UserRecharge 的 refund_edit 和 refund_update。[旧页面记录](admin-recharge-order-contract.md)确认原路退还全额本金及赠额处理。没有旧 PHP 表单和回执样本，此处采用 `admin-recharge-refund-v1` 和现行[退款流程](../src/routes/admin-recharge-refunds.ts)，不接收猜测的金额、用户或渠道参数。

- [两个入口](../src/controllers/api/v1/AdminLegacyRechargeRefundController.ts)仅接受平台管理员的单一 Bearer 令牌和与登录人一致的 `X-Recharge-Refund-Scope: v1:admin:<id>`。拒绝跨站、预取、身份覆盖、非规范订单 ID 和查询参数。非超级管理员同时需要 `recharge_order.view` 和明确的 `recharge_order.refund`。旧数字菜单不授予退款权。预检后，[退款事务](../src/services/admin/AdminRechargeRefundActor.ts)在原有权限锁内复核平台归属和权限。
- `GET /adminapi/finance/recharge/:id/refund_edit` 在[只读快照](../src/services/admin/AdminLegacyRechargeRefund.ts)内核对会员、微信充值单和余额。返回版本、充值 ID、订单号、会员 ID、本金、赠额、两种选择对应的扣款分数和余额是否充足，以及目标方法和路径。`quoteRequired` 恒为真。无余额明细、交易凭据、请求键或报价签名，不冻结余额、不访问支付方。
- [新申请](../../view/admin-ts/src/api/rechargeRefund.ts)另行 POST 报价，在原有事务中核验原始入账、支付账号审批和微信小程序来源。仅支持符合该来源的 `weixin` 全额退款。客户端比对订单、会员、金额和两种扣款方案，须明确选择赠额处理，余额不足不可确认。
- `PUT /adminapi/finance/recharge/:id` 使用 UUID v4 `Idempotency-Key`，以及 `X-Admin-Confirmed` 值 `recharge-refund:<id>:<key>:<recover或retain>:<quoteFingerprint>`。正文限 4096 字节 UTF-8 JSON，严格包含 version、rechargeId、quoteFingerprint、布尔值 recoverGift。拒绝重复字段、路径与正文错位、改动确认内容等情况。复用[执行服务](../src/services/admin/AdminRechargeRefundExecutionService.ts)核验原操作和新申请准入，已结算订单的原键重放仍可查回原结果。
- [对话框](../../view/admin-ts/src/pages/finance/RechargeRefundDialog.vue)在浏览器锁内先恢复原申请，显式确认后先保存原键和正文再提交。响应丢失后重开只查询原回执，不自动重报或重提。其他恢复操作仍走现行 POST。

[合成 HTTP 测试](../test/admin-legacy-recharge-refund-http.test.ts)以 PGlite 验证真实鉴权及权限变更时的准入拒绝，成功转发使用执行服务替身。[原生 PG 测试](../test/admin-recharge-refund-http-native.test.ts)另有只读表单和已结算回执重放断言，本地未运行。代理和[客户端回归](../../view/admin-ts/scripts/recharge-refund-runtime.test.cjs)覆盖确认头、报价漂移与失联恢复，未调用实际支付服务。

## 经审批的未付充值单删除

旧路由第 740 行 `DELETE /adminapi/finance/recharge/:id` 指向 UserRecharge/delete。[旧页面记录](admin-recharge-order-contract.md)确认对未付单物理删行。未取得旧请求和回执样本，以下为当前版本的限制。列表显示未支付并不能证明从未发起付款。

- [页面](../../view/admin-ts/src/pages/finance/RechargeOrders.vue)仅给具备查看和删除权的平台用户显示入口，要求输入已获得的财务审批号，再核对会员、金额、赠额并输入订单号。[客户端](../../view/admin-ts/src/api/rechargeDeletion.ts)在身份或会话变化时丢弃结果。普通平台管理员须同时具备 `recharge_order.view`、`recharge_order.delete`。数字菜单、退款权和导出权不授予删除能力。
- [入口](../src/controllers/api/v1/AdminRechargeDeletionController.ts)只接受单个管理员 Bearer 令牌，无正文或查询参数。`X-Recharge-Delete-Scope` 为 `v1:admin:<管理员ID>`，`Idempotency-Key` 为小写 UUID v4 审批号，`X-Admin-Confirmed` 为 `recharge-delete:<记录ID>:<订单号>:<会员ID>:<本金>:<赠额>:<创建秒>:<渠道>:<审批号>`。两项金额固定两位小数。响应禁止缓存。确认缺失或不符、审批失效或目标变化、设施不可用分别拒绝，异常不回显订单原文。
- [维护 SQL](../src/migrations/adminRechargeDeletion.ts)为可选的独立安装单元，须由非超级、不可登录、不绕过行级安全的受控所有者在同一事务安装。所有者须能锁定并读取相关证据表及删除目标记录。运行身份不得加入所有者角色，不得在该模式创建对象或访问审批表。管理员无权直接 DELETE 或 TRUNCATE 充值表。仅为管理员授予 `remove_v1` 执行权，为管理员及所有充值写入身份授予 `available_v1` 执行权及模式 USAGE。请求不建表、签发审批或查询外部渠道。
- 独立财务流程须先核实从未发起付款，在 `cinashop_recharge.approval` 留存证据 SHA-256、肯定声明、管理员和订单标识、完整 `to_jsonb` 行及 `xmin`。有效期至多 15 分钟。原行含敏感字段，应按财务记录限制访问和留存。此处只校验证据摘要格式及受信审批，不能代替外部核对。缺少该流程时保持关闭。
- [删除服务](../src/services/admin/AdminRechargeDeletion.ts)在 READ COMMITTED 事务中核对实时权限和审批，锁定目标并以 SHARE NOWAIT 锁定 13 张证据表。仅允许未付、无门店或员工、无交易凭证、无退款的原始订单。已有支付尝试、回调、对账、其他订单、账本、退款或通知等关联均拒绝。锁冲突、证据表缺失、审计失败或提交前复核失败将回滚。成功只返回 `{id,deleted:true,replayed}`。同一请求复核留档和日志后可取回结果，不再次删除。不会变动余额或调用支付服务。
- [写入保护](../src/services/payment/RechargeIdentity.ts)在普通与套餐充值、佣金转余额、提现到余额的唯一插入之后，另发语句复核已完成留档的 ID 与订单号。未安装模式时保留原写入能力。一旦启用，须持续保留模式和留档，禁止绕过服务直接写表。该保护不覆盖外部 SQL 写入。充值表保持原有索引、无额外触发器。
- [隔离回归](../test/admin-recharge-deletion-http.test.ts)使用 PGlite、合成角色和证据行。未验证真实支付方、原生 PG16 并发或生产权限。
