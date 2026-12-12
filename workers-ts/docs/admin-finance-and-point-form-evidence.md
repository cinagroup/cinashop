# 财务表单与积分记录的接入依据

截至本次复核，下列四个旧 GET 均待补，关联写入也未接通。授权清单确认方法和目标，现有调用端及服务尚缺少下表列出的证据。保留各自的未接入状态，不计为退役或已迁移。

| 旧 GET，均在 /adminapi 下 | 已确认行为 | 仍须确认 |
| --- | --- | --- |
| [finance/recharge/:id/refund_edit](../audit/legacy-route-authority.json#L7261) | 旧目标 UserRecharge/refund_edit，关联 PUT refund_update。现代客户端区分恢复原申请和新报价 | 旧表单如何恢复或新建意图、传递独立授权与报价、确认赠额选项，如何处理失联重放 |
| [finance/extract/:id/edit](../audit/legacy-route-authority.json#L7180) | 旧目标 UserExtract/edit，关联 PUT update。[页面记录](../scripts/admin-cross-module-frontend-parity-audit.ts#L117)确认编辑收款资料 | 各渠道、状态和申请来源允许回显及变更的字段，收款人确认、并发审核、申请重放和变更审计 |
| [marketing/point_record](../audit/legacy-route-authority.json#L8593) | 旧目标 UserPoint/pointRecord，关联 POST pointRecordRemark | 记录实体、ID 归属、查询与返回字段、查看权限、备注目标及会员可见性 |
| [marketing/integral_config/edit_basics](../audit/legacy-route-authority.json#L8503) | 旧目标 SystemConfig/edit_basics，表单提交给 POST save_basics | 积分专属 tab 11 的有效字段、校验、读写权限与同范围保存合同 |

## 充值退款的报价要求

[充值订单页](../../view/admin-ts/src/pages/finance/RechargeOrders.vue#L86)要求列表查看权和独立退款权，入口检查当前列表成员、已支付及非余额渠道。传给对话框的只有管理员 ID、充值单 ID、订单号。[初始化](../../view/admin-ts/src/pages/finance/RechargeRefundDialog.vue#L120)在本机申请锁内先查原意图，有原申请时查询原状态。首次申请才取新报价并核对订单号。[确认提交](../../view/admin-ts/src/pages/finance/RechargeRefundDialog.vue#L152)会再检查申请未变、所选赠额处理方案余额充足，先保存意图再请求执行。直接把 GET 映射到报价会遗漏原申请恢复这一步。

[客户端传输](../../view/admin-ts/src/api/rechargeRefund.ts#L30)及[退款控制器](../src/controllers/api/v1/AdminRechargeRefundController.ts#L18)使用专门的 POST 请求、协议版本、管理员作用域和请求键。[报价](../src/services/admin/AdminRechargeRefundAdmission.ts#L32)依赖审核过的支付账户与来源签名。[来源查询](../src/services/payment/RechargeRefundSource.ts#L28)明确要求写模式事务，调用来源锁函数，锁定支付边界和钱包行，验证首次入账证据。它不适用于只读快照。仅凭订单本金及赠送额也无法生成有效报价。保留[旧路径关闭和数据库会话未打开断言](../test/admin-recharge-order-legacy-http.test.ts#L215)，不将退款请求键、报价或账户资料放入旧 GET。

## 提现申请的原始意图

[申请服务](../src/services/user/UserWithdrawalService.ts#L119)对带请求键的申请，将 UID 与标准化收款资料等一起计算指纹。同一用户重交相同键和内容时返回原 ID，改参返回 409。改动资料却沿用旧指纹会使原申请对应另一份收款资料，重算指纹又会破坏旧请求的重放。没有请求键的历史行同样缺少更正依据。[用户回执](../src/services/user/UserWithdrawalApplicationService.ts#L16)只按所有者和请求键提供金额、状态、时间与拒绝信息，无法用于确认新收款人。

[目录](../src/services/admin/AdminWithdrawalDirectoryService.ts#L128)提供审核所需的收款信息，并另行校验收款码附件。[审核动作](../src/services/admin/AdminWithdrawalReview.ts#L10)仅接收与审核结论相符的状态或拒绝原因，[内部备注](../src/services/admin/AdminLegacyWithdrawalRemarkService.ts#L127)只改 mark。两者均无收款资料更正动作可供旧表单提交。不能借目录媒体版本或备注版本授权收款人变更。

## 积分流水的实际展示范围

[管理端积分日志](../src/services/admin/AdminIntegralLogService.ts#L45)与[积分统计](../src/services/admin/AdminPointStatisticService.ts#L129)均会读 `user_bill.category='integral'`。两者[分别有只读权限](../src/services/admin/AdminPermissionService.ts#L200)。已有统计与日志调用没有证明独立的 pointRecord 使用同一行 ID。

尤其要区分内部备注和会员可见说明。[会员积分明细](../src/services/user/UserFinanceReadService.ts#L109)按 UID 和积分分类读取流水，直接返回 mark。[客户端请求](../../view/uniapp-ts/src/api/pointsCentre.ts#L68)读取该分页，[会员页](../../view/uniapp-ts/src/pages/user/integralLogs.vue#L9)优先显示 mark，再回退到 title。未经确认把 pointRecordRemark 写入这列，会把后台文字显示给会员。

## 积分设置的分类边界

[旧设置页调用](admin-marketing-config-legacy-source-20260930.md#L26)表明同一 URL 曾按 tab 26 返回站点配置。[菜单 79](admin-marketing-config-legacy-source-20260930.md#L63)明确指定 type 3 和 tab 11，已有[分类导航](../src/controllers/api/v1/AdminLegacyConfigNavigationController.ts#L40)在 type 3 跳过树，不产生表单字段白名单。

[结算定价](../src/services/order/CheckoutPricingSources.ts#L18)读取 integral_ratio_status、integral_ratio、integral_max_type、integral_max_num、integral_max_rate 五键，按全局范围及排序选值。这里的 status 表示字段是否展示，不能当作功能开关。消费这五键无法证明它们构成 tab 11 的全部可编辑定义。[旧保存行为](admin-marketing-config-legacy-source-20260930.md#L137)接收跨分类字段并有多项副作用，现有窄域服务也未提供同范围的积分配置保存动作。继续保留独立分类和字段授权边界。
