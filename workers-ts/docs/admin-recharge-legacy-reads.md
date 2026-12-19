# 平台后台旧充值读取路径

[旧路由清单](../audit/legacy-route-authority.json)记录了 `UserRecharge/index` 和 `UserRecharge/user_recharge`。这两条路径由 [充值订单只读合同](admin-recharge-order-contract.md) 的控制器和服务承接，沿用已验证的查询参数及响应字段。

| 平台旧 GET | 对应的现行 GET | 查询范围 |
| --- | --- | --- |
| `/adminapi/finance/recharge` | `/adminapi/finance/recharge-orders` | `user_recharge` 按 ID 倒序分页。默认包含未支付、已支付和异常状态，`paid=0` 仅取未支付单。 |
| `/adminapi/finance/recharge/user_recharge` | `/adminapi/finance/recharge-orders/stats` | 始终限 `paid=1`，对所有匹配记录分别汇总本金、退款、小程序本金和公众号本金。赠送额不计入本金，退款单独汇总。 |

两条旧路径均仅挂在 `/adminapi`，HEAD 使用相同鉴权且没有响应体。非超级管理员需要 `recharge_order.view`。保存 `recharge_order.refund` 角色时，现有规则会同时写入查看权。历史裸退款规则、仅有旧路径的数字菜单以及普通财务、充值档位和订单权限均不会因此获得查看权。使用者通过平台鉴权后才进入独立 Admin 数据库会话。

查询接受 `page`、`limit`、`paid`、`keyword`、`start_time` 和 `end_time`。统计同样校验分页与支付状态，实际聚合保留关键词及上海创建时间范围。两条路径均不接受重复键、控制字符或导出参数。列表只投影摘要，搜索手机号、姓名时不会回传这些字段。关联用户缺失仍保留订单，未知充值类型显示“其他充值”。每次查询使用只读、可重复读事务和最多 5 秒的 SQL 语句期限。响应保持 `private, no-store`，失败返回空数据及对应错误码，查询异常不返回虚假零值。

[当前后台调用端](../../view/admin-ts/src/api/rechargeOrders.ts)继续使用现行路径。旧页面入口已重定向至 `/finance/recharges`。已提交证据未提供旧页面所有请求参数和显示字段的逐字协议，因此这里仅承接上述查询与响应。循环导出已按[独立的财务导出合同](admin-finance-legacy-exports.md)接入。

仍缺 `DELETE /finance/recharge/:id`、`GET /finance/recharge/:id/refund_edit` 和 `PUT /finance/recharge/:id` 的旧协议。缺少删除后资金记录留存与审计规则、旧表单的金额和赠送额处理证据。现行[退款流程](../src/routes/admin-recharge-refunds.ts)将报价、执行和回执分为不同的 POST 操作，[准入校验](../src/services/admin/AdminRechargeRefundAdmission.ts)和[控制器](../src/controllers/api/v1/AdminRechargeRefundController.ts)要求独立授权、操作人和目标绑定，以及各步骤适用的版本、幂等键和支付回执。不能在浏览旧表单时发起退款，也不能由旧 ID 推断应全额退回。

[隔离 HTTP 测试](../test/admin-recharge-order-legacy-http.test.ts)使用合成账号、菜单和订单，覆盖旧路径与现行调用响应的一致性、已付统计、权限继承、拒绝与失败后的会话关闭。该测试在内存 PGlite 中执行，不涉及支付服务或生产数据。

第 120 批复核时，[旧读取回归](../test/admin-recharge-order-legacy-http.test.ts#L227)明确要求按 ID 删除、退款表单、PUT 及裸 GET 无权限映射，返回 501 且不打开数据库会话。[报价](../src/services/admin/AdminRechargeRefundAdmission.ts#L34)按当前钱包、原支付和渠道授权生成回收或保留赠额的两种选择。[执行](../src/services/admin/AdminRechargeRefundExecutionService.ts#L30)按原键和报价核对申请，已预留的重复请求还可能恢复渠道状态。仍需旧调用方提供的赠额选择、原报价和未知结果恢复约定。两条已接入的充值 GET 不能替代这些证据。
