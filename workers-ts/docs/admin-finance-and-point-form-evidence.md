# 财务表单与积分记录的接入依据

首次复核时，下列四个旧 GET 及关联写入均待补。第四十九批按菜单 79 和结算定价能力接入积分设置的两条路径。第一百六十八批接入[充值退款表单与提交](admin-recharge-legacy-reads.md#充值退款表单与提交)。第二百零三批接入[积分记录和内部备注](#积分记录和内部备注)。第二百五十八批接入[申请人确认的收款资料更正](#申请人确认的收款资料更正)。表中保留原调查的缺项。

| 旧 GET，均在 /adminapi 下 | 已确认行为 | 仍须确认 |
| --- | --- | --- |
| [finance/recharge/:id/refund_edit](../audit/legacy-route-authority.json#L7261) | 旧目标 UserRecharge/refund_edit，关联 PUT refund_update。现代客户端区分恢复原申请和新报价 | 旧 PHP 表单字段及回执样本未取得。当前使用带版本的申请、新报价和原键恢复协议 |
| [finance/extract/:id/edit](../audit/legacy-route-authority.json#L7180) | 旧目标 UserExtract/edit，关联 PUT update。[页面记录](../scripts/admin-cross-module-frontend-parity-audit.ts#L117)确认编辑收款资料 | 各渠道、状态和申请来源允许回显及变更的字段，收款人确认、并发审核、申请重放和变更审计 |
| [marketing/point_record](../audit/legacy-route-authority.json#L8593) | 旧目标 UserPoint/pointRecord，关联 POST pointRecordRemark | 记录实体、ID 归属、查询与返回字段、查看权限、备注目标及会员可见性 |
| [marketing/integral_config/edit_basics](../audit/legacy-route-authority.json#L8503) | 旧目标 SystemConfig/edit_basics，表单提交给 POST save_basics | 已接入下述五项抵扣设置，完整旧动态字段及其他 tab 的行为未确认。 |

## 充值退款的报价要求

[充值订单页](../../view/admin-ts/src/pages/finance/RechargeOrders.vue#L86)要求列表查看权和独立退款权，入口检查当前列表成员、已支付及非余额渠道。传给对话框的只有管理员 ID、充值单 ID、订单号。[初始化](../../view/admin-ts/src/pages/finance/RechargeRefundDialog.vue#L120)在本机申请锁内先查原意图，有原申请时查询原状态。首次申请才取新报价并核对订单号。[确认提交](../../view/admin-ts/src/pages/finance/RechargeRefundDialog.vue#L152)会再检查申请未变、所选赠额处理方案余额充足，先保存意图再请求执行。直接把 GET 映射到报价会遗漏原申请恢复这一步。

[客户端传输](../../view/admin-ts/src/api/rechargeRefund.ts#L30)及[退款控制器](../src/controllers/api/v1/AdminRechargeRefundController.ts#L18)使用专门的 POST 请求、协议版本、管理员作用域和请求键。[报价](../src/services/admin/AdminRechargeRefundAdmission.ts#L32)依赖审核过的支付账户与来源签名。[来源查询](../src/services/payment/RechargeRefundSource.ts#L28)明确要求写模式事务，调用来源锁函数，锁定支付边界和钱包行，验证首次入账证据。它不适用于只读快照。仅凭订单本金及赠送额也无法生成有效报价。旧 GET 只给出表单摘要，不接收请求键，不下发报价或账户资料。新申请单独执行 POST 报价。旧 PUT 明确绑定赠额处理、报价签名和幂等键，[事务授权测试](../test/admin-legacy-recharge-refund-http.test.ts)覆盖预检后权限变化。

## 提现申请的原始意图

[申请服务](../src/services/user/UserWithdrawalService.ts#L119)对带请求键的申请，将 UID 与标准化收款资料等一起计算指纹。同一用户重交相同键和内容时返回原 ID，改参返回 409。改动资料却沿用旧指纹会使原申请对应另一份收款资料，重算指纹又会破坏旧请求的重放。没有请求键的历史行同样缺少更正依据。[用户回执](../src/services/user/UserWithdrawalApplicationService.ts#L16)只按所有者和请求键提供金额、状态、时间与拒绝信息，无法用于确认新收款人。

[目录](../src/services/admin/AdminWithdrawalDirectoryService.ts#L128)提供审核所需的收款信息，并另行校验收款码附件。[审核动作](../src/services/admin/AdminWithdrawalReview.ts#L10)仅接收与审核结论相符的状态或拒绝原因，[内部备注](../src/services/admin/AdminLegacyWithdrawalRemarkService.ts#L127)只改 mark。两者均无收款资料更正动作可供旧表单提交。不能借目录媒体版本或备注版本授权收款人变更。

## 积分流水的实际展示范围

[管理端积分日志](../src/services/admin/AdminIntegralLogService.ts#L45)与[积分统计](../src/services/admin/AdminPointStatisticService.ts#L129)均会读 `user_bill.category='integral'`。两者[分别有只读权限](../src/services/admin/AdminPermissionService.ts#L200)。已有统计与日志调用没有证明独立的 pointRecord 使用同一行 ID。

再次核对[签入的安装表](../audit/product-ensure-author-source-binding-20261026.json)原文第 8856–8857 行，菜单 288、289 明确绑定 marketing/integral 和 marketing/integral/statistics，未绑定 point_record。第 10228 行起的 eb_user_bill 定义了主键 id、分类 category 和备注 mark，但没有单独的管理员备注列。该安装文本没有 point_record 或 pointRecord 记录。因此不从这两个菜单推导新授权，也不通过路由名猜测账单归属。

尤其要区分内部备注和会员可见说明。[会员积分明细](../src/services/user/UserFinanceReadService.ts#L109)按 UID 和积分分类读取流水，直接返回 mark。[客户端请求](../../view/uniapp-ts/src/api/pointsCentre.ts#L68)读取该分页，[会员页](../../view/uniapp-ts/src/pages/user/integralLogs.vue#L9)优先显示 mark，再回退到 title。未经确认把 pointRecordRemark 写入这列，会把后台文字显示给会员。

## 积分设置的分类边界

[旧设置页调用](admin-marketing-config-legacy-source-20260930.md#L26)表明同一 URL 曾按 tab 26 返回站点配置。[菜单 79](admin-marketing-config-legacy-source-20260930.md#L63)明确指定 type 3 和 tab 11，已有[分类导航](../src/controllers/api/v1/AdminLegacyConfigNavigationController.ts#L40)在 type 3 跳过树，不产生表单字段白名单。

[结算定价](../src/services/order/CheckoutPricingSources.ts#L18)读取 integral_ratio_status、integral_ratio、integral_max_type、integral_max_num、integral_max_rate 五键，按全局范围及排序选值。这里的 status 表示字段是否展示，不能当作功能开关。消费这五键无法证明它们构成 tab 11 的全部可编辑定义。[旧保存行为](admin-marketing-config-legacy-source-20260930.md#L137)接收跨分类字段并有多项副作用，第四十九批只提供已确认的抵扣设置。

## 第四十九批的积分抵扣表单

[处理器](../src/controllers/api/v1/AdminLegacyIntegralSettingsController.ts)只允许平台管理员同时具有 config.manage 和 integral_settings.manage。旧菜单 79、837、838 不自动授权。GET 或 HEAD `/adminapi/marketing/integral_config/edit_basics?tab_id=11` 只接收一个规范分类参数，返回 title、action、method、status 和 rules。调用端将字段值连同生成的 tab_id、revision、request_id 一起 POST 至 `/adminapi/marketing/integral_config/save_basics`。请求体限 2048 字节，只接受单个 UTF-8 JSON 对象，不接受重复字段、其他配置键或租户参数。

[设置服务](../src/services/admin/AdminLegacyIntegralSettings.ts)核对平台启用分类 11 和五个全局唯一、当前显示的同分类字段，拒绝任何缺项或其他分类的同名配置。控件由服务端构造，不执行、不返回原字段中的模板、选项或其他配置。原页面的 type 3 指导航方式，不作为数据库分类类型。字段范围依据[结算计算器](../src/services/order/StoreOrderCreateService.ts#L417)。

| 字段 | 受限输入 |
| --- | --- |
| integral_ratio_status | 数字 0 关闭或 1 开启 |
| integral_ratio | 每积分抵扣元数的十进制字符串，最多四位整数及六位小数，开启时大于零 |
| integral_max_type | 1 按积分数量，2 按订单金额百分比 |
| integral_max_num | 0 至 2147483647 的整数，0 不限制数量 |
| integral_max_rate | 0 至 100 的整数，0 不限制比例 |

在只读快照签发表单。写入在权限屏障和配置写锁内复核账号、分类、行版本与完整定义，只更新不同的值。分类或字段变化、审计失败和后置撤权一起回滚。UUID v4 请求号绑定当前管理员、提交版本与规范内容。同号异载荷拒绝。提交成功后仅失效五个 cfg_ 缓存，返回 committed、revision、request_id、replayed 和 cache_status。缓存失效部分失败时为 pending，原请求重放可重试失效，不再写配置。结算直接使用 SQL 的定价结果。[合成测试](../test/admin-legacy-integral-settings-http.test.ts)覆盖下单抵扣、只改开关、版本竞争、审计与缓存失败。

## 积分记录和内部备注

旧路由正文第 1118、1119 行的说明是“积分记录列表”和“积分记录列表备注”。现行[积分日志页](../../view/admin-ts/src/pages/marketing/IntegralLog.vue)将积分流水作为“积分记录”展示。此处选用这套平台记录作为新版实体。未取得旧控制器的查询字段、返回样本和历史备注表映射，不推断旧数字 ID 与本版相等。旧调用端需重新查询和选中记录。

* [GET /adminapi/marketing/point_record](../src/controllers/api/v1/AdminPointRecordController.ts)要求无事业部的平台管理员具备 `integral_log.view` 和单独授予的 `point_record.view`。与日志共用 keyword、type、start、stop、page、limit 过滤，增设正整数 id 精确筛选，最多偏移 10000。只读可重复读快照内限定积分分类，按流水 ID 倒序。响应含 count、page、limit 及 list。每行包括 id、uid、title、nickname、type、pm、number、balance、status、add_time、remark 和 revision。金额列保留数据库十进制文本。未记内部备注时 remark 为空。
* POST `/adminapi/marketing/point_record/remark/:id` 另需 `point_record_remark.manage`。两个新能力都不从数字菜单推导。无查询，JSON 正文只接受 revision 和非空 remark，最多 120 个 UTF-8 字节。拒绝控制字符、标签、链接及凭据标记。[管理端](../../view/admin-ts/src/api/pointRecord.ts)按日志行重新取版本，核对会员及流水，关闭或身份变化时清除编辑内容。会员说明、导出、余额、积分发放和统计不变。
* [保存服务](../src/services/admin/AdminPointRecordService.ts)在权限屏障内锁定积分记录，用会话、流水全行、行版本和最新备注签发版本。仅最新一次同会话原样重放可复用回执。过期版本返回 409，其他账单类别返回 404。提交前复查账单、备注和权限，任何失败一同回滚。
* 独立类型 `point_record_remark` 的 system_log 是持久记录，必须随流水保留。[归档过程](../src/migrations/adminSystemLogArchive.ts)只处理 type=admin 且 action 为空的旧行。新行的 action 保存 AES-GCM 加密的备注与请求摘要，密钥从 APP_KEY 按流水归属、业务来源、操作者和时间派生。旧密钥不可用或篡改导致认证失败时拒绝读写。密钥轮换前需安排受控迁移。不得把日志替换为明文或回填会员账单。
* [合成事务测试](../test/admin-point-record-http.test.ts)和[页面测试](../test/admin-integral-log-frontend.test.ts)分别核对跨账单、跨账号、撤权、损坏与重放，以及页面选中、只读、字节上限和换号清理。未验证原生多连接并发或旧 PHP 客户端直接互通。

## 申请人确认的收款资料更正

[路由快照](../audit/legacy-route-authority.json#L7180)和[旧页用途](../scripts/admin-cross-module-frontend-parity-audit.ts#L117)能确认编辑目标和方法。以下为 TS 的受限合同，未推定旧表单的全部字段或历史多商户授权。

1. [会员回执页](../../view/uniapp-ts/src/components/WithdrawalConsent.vue)从本人待审申请进入。本人核对收款资料后，已认证的 `POST /api/extract/cash?view=withdrawal_correction` 按申请号和原请求键匹配，返回有效期十分钟的加密更正码。该分支只读，不创建申请。会员自行交给审核员，页面不会自动复制。
2. [后台审核页](../../view/admin-ts/src/components/WithdrawalCorrection.vue)通过 `GET /adminapi/finance/extract/:id/edit` 读取原收款资料和本会话的版本凭证，不返回原二维码地址。平台非超级管理员必须同时持有 `extract.manage` 和 `extract_correction.manage`，不接受数字菜单或混合授权。`PUT /adminapi/finance/extract/:id` 要求同源、UUID v4 幂等键和明确的预览或保存标志。审核员只能预览会员已确认的内容，保存还须携带本次预览凭证。
3. [资料核对](../src/services/user/WithdrawalCorrection.ts)限定有效个人申请、原请求指纹、单笔匹配扣账及在用渠道。银行卡限配置内银行和有效格式。支付宝和手动微信须核对本人上传的收款码和附件版本。缺少原请求键及指纹的历史申请、自动微信和已审核申请均不可更正。
4. [保存事务](../src/controllers/api/v1/AdminWithdrawalCorrectionController.ts)先锁会员再锁申请和扣账，重验权限、版本、配置、附件及有效期。只更新收款资料，原申请指纹、金额、渠道及审核状态保持不变。审计记录不含收款资料或更正码。重复提交只认同一会话和未变化的保存结果，审计或回读不符会回滚。不会再扣佣金、发送通知或触发打款。

[合成 HTTP 用例](../test/admin-withdrawal-correction-http.test.ts)覆盖申请重放、权限、时效和事务回滚，[双端组件用例](../test/withdrawal-correction-frontend.test.ts)覆盖取消、重复点击和会话切换。
