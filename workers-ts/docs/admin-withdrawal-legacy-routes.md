# 旧平台提现目录、人工审核与内部备注

[路由清单](../audit/legacy-route-authority.json)中的 `UserExtract/index`、`refuse`、`adopt`、`remarkForm` 和 `remarkUpdate` 通过平台 Admin 独立数据库会话执行。认证失败和业务失败均不允许缓存。普通订单、财务流水、供应商提现和旧 API 数字菜单均不授予用户提现权限。

| 方法和旧路径 | 权限 | 输入与结果 |
| --- | --- | --- |
| GET `/adminapi/finance/extract` | `extract.view` | 采用[提现目录合同](admin-withdrawal-directory-contract.md)的查询、列表、统计和媒体可用性字段。HEAD 同权。 |
| PUT `/adminapi/finance/extract/adopt/:id` | `extract.manage` | 原资料可接受空 JSON 对象或数值 `status=1`，登记人工审核通过。[更正后需版本](#收款资料更正后的审核)。 |
| PUT `/adminapi/finance/extract/refuse/:id` | `extract.manage` | 要求 `fail_msg` 非空，最多 255 个字符。可附数值 `status=2` 或 `-1`，最终状态为 `-1`。[更正后需版本](#收款资料更正后的审核)。 |
| GET `/adminapi/finance/extract/remark/:id` | `extract.manage` | `UserExtract/remarkForm` 返回内部备注编辑表单，HEAD 同权。 |
| PUT `/adminapi/finance/extract/remark/:id` | `extract.manage` | `UserExtract/remarkUpdate` 仅接收 `mark` 和隐藏的 `revision`，保存成功返回 `data: null`。 |

查询保留两个统计范围。状态只筛列表。提现中和已通过金额分别合计净额与手续费，遵循渠道、关键词和日期条件。佣金收入只受日期限制，排除退款和提现失败退回项。关联用户缺失时仍保留提现记录。目录不签发收款码，也不读取图片内容。

审核只能使用路径中的规范申请 ID，正文限 2048 字节 UTF-8 JSON。重复键、相反状态、客户端金额、替代用户或收款渠道都会被拒绝。新旧调用共用 `UserWithdrawalService.review`。旧路径在锁定的 Admin 权限事务内复核身份、角色和有效期，审核、账本、通知待处理记录及不含拒绝正文的操作日志原子提交。账户先于申请加锁，拒绝按原扣款毛额退回佣金，批准仅按净额登记资金流。相同结论可重放，反向决定和不同拒绝理由不能覆盖原结论。成功响应与[当前审核调用端](../../view/admin-ts/src/api/finance.ts)一致，`data` 为空。

微信人工通过要求平台 `brokerage_type` 只有一条明确的手工配置 `0`。缺失、歧义、自动或异常配置均不允许标记成功。审核在锁内使用 `FOR SHARE` 重新读取配置，沿用现有 Admin 的 `system_config` 读写权限。测试以独立内存角色核验该锁，不改授权计划。处理器不调用打款、消息投递或支付服务。

[合成测试](../test/admin-withdrawal-legacy-http.test.ts)覆盖两套统计范围、权限、非法输入、审核重放、缺失扣款、受限配置锁及操作日志失败导致的整笔回滚。

## 收款资料更正后的审核

[审核列表](../src/controllers/api/v1/AdminCrudController.ts)的 `GET /adminapi/extract/list` 及 `/api/admin/extract/list` 在每行提供 `reviewVersion`。它绑定审核员、密码版本、会话到期时间、申请、原金额和收款字段。与提现目录的媒体 `revision` 及资料更正表单的 `revision` 分开。审核通过和拒绝两种操作都可在 JSON 正文传 `reviewVersion`，旧版 PUT 和新版 POST 共用同一核对逻辑。

[资料更正](admin-finance-and-point-form-evidence.md#申请人确认的收款资料更正)保留初次申请的请求指纹。[审核服务](../src/services/user/UserWithdrawalService.ts)锁定申请后，核对页面提交的[版本](../src/services/admin/WithdrawalReviewVersion.ts)。旧客户端没带版本时，对带原请求键和指纹的申请重算初次申请内容，兼容申请时未填姓名而以昵称补全的情形。无法还原原指纹或提供的版本不匹配时返回 409，要求刷新列表。无请求指纹的历史申请无法走资料更正，保留原审核流程。已完成的同结果重放不产生新流水。

[后台页面](../../view/admin-ts/src/pages/finance/ExtractReview.vue)打开确认框时保留当时的版本。通过前可核对姓名和账号。拒绝确认使用打开时的申请快照。[合成测试](../test/admin-withdrawal-correction-http.test.ts)覆盖新旧两条审核链、过期页面、其他管理员、丢失版本、刷新后提交和结果重放。人工通过只记一笔净出账，拒绝只退回一笔原佣金。

## 备注的归属和适用范围

路由清单第 734、736 行分别明确表单与更新动作。[管理端目录](../../view/admin-ts/src/pages/finance/AdminExtractList.vue)直接把 `mark` 标为“备注”，[目录查询](../src/services/admin/AdminWithdrawalDirectoryService.ts)和[原有审核列表](../src/controllers/api/v1/AdminCrudController.ts)读取同一 `user_extract.mark`。现有管理员列表仍能按其原授权看到备注，因此不得填入收款资料或其他敏感信息。用户的[提现回执](../src/services/user/UserWithdrawalApplicationService.ts)、[分销流水](../src/services/user/DistributionLedgerRead.ts)和[旧版用户流水](../src/services/user/V2UserCompatibilityService.ts)只取提现状态和拒绝原因，流水自己的 `mark` 属于另一张表。[结果通知](../src/services/user/WithdrawalEffectsService.ts)使用审核事件中的拒绝理由。此入口不更新这些内容。

采用受限的 TS 表单合同。[历史页面审计](../scripts/admin-cross-module-frontend-parity-audit.ts)确认旧备注操作，未证明旧字段别名、表单原样式或全部历史状态。当前管理页面继续走原目录和审核接口。仅凭 `extract.view`、供应商提现管理或指向旧备注路径的数字菜单不能编辑。原有 `extract.manage` 及其管理、查看继承保持不变。

- 路径 ID 为不带前导零的正 int32，禁止查询串。仅处理 UID 为正、净额为正、手续费非负的银行、微信、支付宝及余额提现。已知状态为待审、已通过和已拒绝，余额方式限已通过。缺失或异常记录返回 404。
- [表单服务](../src/services/admin/AdminLegacyWithdrawalRemarkService.ts)在只读可重复读快照核权，先由 SQL 计算摘要。只接受空值、[申请服务](../src/services/user/UserWithdrawalService.ts)生成且与当前渠道一致的默认说明，或可由本动作最新审计签名确认的内部备注。其他历史非空文本不会传给表单，不可覆盖。日志丢失、签名密钥轮换或审计不一致将使既有自定义备注返回 409，需单独核实来源。
- 客户端按 `data.rules` 的字段和值向 `/adminapi/` 加 `data.action` 提交 PUT。正文仅允许 4096 字节内的 UTF-8 JSON 对象，重复键、未知字段、查询和伪造身份均拒绝。备注去除首尾空白，非空且输入至多 512 个 Unicode 字符，与列宽一致。拒绝控制字符、标签、带协议的链接及访问参数，不允许改写为系统默认说明。已有默认值原样提交不写入。
- 表单版本为专用 HMAC，绑定管理员及其会话、记录 ID、行版本、原备注摘要和全部其他字段的摘要。目录里的媒体版本不能用于写入。PUT 在权限事务内锁定该记录，只更新 `mark`。相同会话对仍为当前结果的一次相同请求可重放。不同管理员、其他记录、状态或版本变化均需刷新表单。后续独立审核不影响已签名备注的来源证明。
- 实际变化写 `system_log`，记录动作、操作者、时间、记录 ID 和带密钥的校验值，不记录备注原文、支付参数和申请请求号。立即执行延迟约束，回读审计，核对其余字段摘要、权限及会话截止时间。失败整体回滚。此动作不写账户、佣金、资金流水、消息、支付意图或供应商提现，不调用任何微信服务。

[专项回归](../test/admin-legacy-withdrawal-remark-http.test.ts)使用隔离合成数据，通过真实 JWT 请求表单、提交、回执和分销流水，并核对修改前后的用户可见字段、财务表和事件。覆盖无权、跨记录、陈旧版本、相同值更新、伪造历史、审计失败、事务中撤权和延迟约束改写。未使用真实支付或外部服务。

## 提现资料与充值退款的处理边界

- 第 726、728 行的 `GET /adminapi/finance/extract/:id/edit` 与 `PUT /adminapi/finance/extract/:id` 对应收款资料变更。[旧页面审计](../scripts/admin-cross-module-frontend-parity-audit.ts)只证实编辑入口，仍缺可安全回显的字段、各渠道和审核状态允许修改的范围、收款人确认及变更审计要求。[申请服务](../src/services/user/UserWithdrawalService.ts)的请求指纹绑定用户和标准化收款资料，同一请求键改参返回 409。必须先明确如何保留原申请意图与重放语义。[目录媒体版本](admin-withdrawal-directory-contract.md)和内部备注版本都不能授权变更收款人。
- 第 744、746 行的 `GET /adminapi/finance/recharge/:id/refund_edit` 与 `PUT /adminapi/finance/recharge/:id` 对应充值退款。[充值合同](admin-recharge-order-contract.md)记录旧全额退款、扣余额及赠送额处理，[第一百六十八批](admin-recharge-legacy-reads.md#充值退款表单与提交)使用现行版本协议承接两个入口，原始 PHP 表单字段未核实。旧 GET 不能替代[现行退款 POST](../src/routes/admin-recharge-refunds.ts) 的安全要求。[控制器](../src/controllers/api/v1/AdminRechargeRefundController.ts)和[准入服务](../src/services/admin/AdminRechargeRefundAdmission.ts)要求独立的 `recharge_order.refund`、操作者绑定与协议版本，执行时还需明确选择 `recoverGift`、校验报价签名、账户批准与幂等键。浏览表单不得推断退款意图、扣款或调用支付方。第 195 批仅接入[经审批的未付充值单删除](admin-recharge-legacy-reads.md#经审批的未付充值单删除)，未安装审批和留档设施时禁止执行。

本节中只有第 726、728 行的提现收款资料编辑和提交仍待补，均未退役。
