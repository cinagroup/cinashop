# 管理端订单、售后、供应商、运费与门店的待补合同

第七十五批接入第 2360、2562 行两条 GET 表单。第一百二十批接入第 2362、2564 行两条 PUT。下表保留最初调查的证据缺口。

## 平台整单和拆单发货

[路由快照](../audit/legacy-route-authority.json)第 1352、1356、2481、2473 行对应下面四条 PUT。[旧后台调用快照](../audit/delivery-author-source-binding-20261026.json)的 `view/admin/src/api/order.js` 第 174 至 198 行中，`putDelivery` 和 `splitDelivery` 将数字订单主键拼入自营路径并提交 `data.datas`。[来源核对](../test/legacy-api-continuation-ledger.test.ts)校验文件摘要、路由和调用方式。代管供应商的完整旧客户端、所有表单字段及原响应尚无证据。下列输入与回执结合[移动端发货](../src/services/admin/AdminMobileFulfillmentService.ts)、[面单读取](admin-legacy-waybill-read.md)和[现有拆单服务](../src/services/supplier/SupplierFulfillmentService.ts)制定。旧页面需附加幂等键，未验证完整旧页面直连。

| PUT 路径 | 普通平台管理员在 `order.manage` 之外须直接持有 |
| --- | --- |
| `/adminapi/order/delivery/:id` | `order_dispatch.manage` |
| `/adminapi/order/split_delivery/:id` | `order_split_dispatch.manage` |
| `/adminapi/supplier/order/delivery/:id` | `supplier_order_dispatch.manage` |
| `/adminapi/supplier/order/split_delivery/:id` | `supplier_order_split_dispatch.manage` |

- [入口](../src/controllers/api/v1/AdminLegacyDispatchController.ts)只接受正整数主键和最多 32 KiB 的 JSON 对象，禁止覆盖身份和方法。`Idempotency-Key` 或 `request_key` 必填 UUID v4，两处同时给出时必须一致。数字菜单不授予专用权。自营和代管互斥，可选 `supplier_id` 仅用于核对代管订单。保留现有 POST 及其权限。
- [字段](../src/services/admin/AdminLegacyDispatchInput.ts)按渠道互斥。手工快递使用 `type=1`、`delivery_name`、`delivery_id` 和可选 `delivery_code`，要求唯一启用公司和有效运单。`type=2` 由 `delivery_uid` 或 `sh_delivery_uid` 读取有效平台配送员，服务端生成核销码。供应商配送员尚无对应核销主体，拒绝此分支。`type=3` 使用 `fictitious_content`，仅允许符合条件的整单手工虚拟交付。拆单须提交 1 至 200 条互异的 `cart_ids`，每项只有 `cart_id` 和 `cart_num`，不能超量。
- [归属检查](../src/services/admin/AdminLegacyDispatchScope.ts)锁定结算根、实际包裹、商家和商品行，检查已付、待发、退款、商品快照和履约归属。拒绝用付款父单代选某个子包裹。[事务](../src/services/admin/AdminLegacyDispatch.ts)复用已有履约、分账及通知逻辑。首次拆分保留父单金额，复核子单数量、金额和积分，原提醒留在原单。重试核对管理员会话、权限、命令与写入证据。成功返回 `order_id, remaining_order_id, split, queued, idempotent, request_key`。无效输入返回业务码 400，越范围订单 404，已变化的回执或待发状态 409。
- `type=1, express_record_type=2` 追加 `waybill.manage`，代管还需 `supplier_directory.view`。可选 `carrier_id, delivery_code, express_temp_id, to_name, to_tel, to_addr`，地址别名 `to_add` 不可同时给出。[面单任务](../src/services/waybill/OrderWaybillJobService.ts)记录实际管理员，代管仅读该供应商配置。返回 `queued, duplicate, job_id, status`，提交后交由既有调度处理。受理时不签发、不发货，不向调用方暴露发件资料。

[隔离测试](../test/admin-legacy-dispatch-http.test.ts)覆盖四条入口、跨域拒绝、余单、金额和商户待结算权益、日志写入后触发器改写子单或父单的回滚、不同仓库配置与幂等重放。测试不调用外部服务。

## 手动批量快递发货

[签入的 order.js](../audit/delivery-author-source-binding-20261026.json)第 443 至 449 行的 handBatchDelivery(data) 将参数送到 GET。第 455 行另有自动批量 POST。[菜单 890](../audit/product-unit-author-source-binding-20261026.json)对应手动操作。[历史任务类型](../src/services/system/LegacyRuntimeCatalogService.ts)把手动快递、电子面单、配送员、虚拟发货分为 7 至 10，[历史导出](admin-remaining-export-evidence.md#平台批量快递发货历史)对快递使用订单号、承运商和运单号。没有完整旧文件或提交样本。这里按现有整单快递发货执行，旧客户端要适配确认步骤，不接受文件地址或历史队列 ID。

| GET 路径 | 必需查询 | 非超级管理员还需直接授予 |
| --- | --- | --- |
| /adminapi/order/hand/batch_delivery | ids | order_dispatch.manage、manual_dispatch.manage |
| /adminapi/supplier/order/hand/batch_delivery | ids、supplier_id | supplier_order_dispatch.manage、supplier_manual_dispatch.manage |

两个入口均限平台管理员，拒绝事业部。普通角色还须有 order.manage。数字菜单不能代授。仅向代管入口传单个正整数供应商主键。每批 1 至 10 个不同的同商家订单主键，逗号分隔。仅限已付、未发货、无有效退单的普通实物快递包裹，核对结算根、委派状态和每条商品的归属。不能拆件、替换订单、申请电子面单或切换商家。

1. [预览](../src/controllers/api/v1/AdminManualBatchDispatchController.ts)以管理员会话请求，带 `X-Dispatch-Scope: v1:admin:8100` 和 `X-Dispatch-Manifest: 70:LOCAL:TEST-70,71:LOCAL:TEST-71`。示例的管理员为 8100，查询为 `?ids=70,71`。每项依次是订单主键、快递编码和运单号。清单和选择集须一一对应，禁止重复单号。不要把运单号放进 URL 或日志。
2. 逐笔核对返回的 orders、商家、件数和运单。预览与提交共用锁和校验，预览不落业务数据。明确确认后，保持请求与身份不变，把 ETag 原样放入 If-Match，confirmation 原样放入 X-Confirm-Dispatch，另带这一批专用的 UUID v4 Idempotency-Key。禁止 HEAD、预加载、方法和主体覆盖、缺少部分确认头、正文及额外查询。不要让自动重试器生成新键。
3. [发货事务](../src/services/admin/AdminManualBatchDispatch.ts)锁定并重新核对订单、商品版本和承运商。按订单主键排序调用[履约服务](../src/services/supplier/SupplierFulfillmentService.ts)，写入包裹状态、动态、通知发件箱和一条整批审计。提交前核对每笔结果、权限和会话。任一失败整批回滚。批次直接落库，历史 PHP 队列表保持只读，不创建历史执行记录。
4. 返回 request_key、supplier_id、count、order_ids 和 idempotent。回复丢失时同一会话按原键和原确认内容重试。回执绑定清单、商家及每单发货证据，内容或结果不一致时拒绝。身份失效或订单后续状态变化时核对当前订单，不自动重提。[合成 HTTP 测试](../test/admin-legacy-dispatch-http.test.ts)覆盖两条路径和写后破坏回滚。

## 自营自动批量发货

[旧桌面端快照](../audit/delivery-author-source-binding-20261026.json)中 `view/admin/src/api/order.js` 第 452 至 461 行的 `otherBatchDelivery(data)` 直接 POST 表单。第 440 至 449 行的手动批量发货则调用 GET。[旧路由和安装菜单](../audit/pc-base-author-source-binding-20261028.json)中 `route/admin.php` 第 1438 行、`public/install/crmeb.sql` 第 9303 行分别确认自动发货目标和原菜单 891。未找到自动表单完整样本，以下为基于电子面单调度实现的受限协议，不接受任意文件、全选、旧队列编号或外部链接。

- `POST /adminapi/order/other/batch_delivery` 要求平台管理员。普通管理员必须具备 `order.manage`、`waybill.manage`，并直接持有 `order_dispatch.manage` 和 `order_batch_dispatch.manage`。与单笔发货相同，旧菜单编号不能授权。
- [调用](../src/controllers/api/v1/AdminLegacyDispatchController.ts)使用不超过 8 KiB 的 JSON 对象。批次 UUID v4 由 `Idempotency-Key` 或 `request_key` 提供。`orders` 数组每项传 `id` 和独立的 `request_key`，1 至 10 个不同自营订单主键，所有请求键互异。顶层可指定 `carrier_id`、`delivery_code` 和 `express_temp_id`。每单使用平台发件配置。
- [受理](../src/services/admin/AdminLegacyDispatch.ts)按主键排序，对每笔整单执行与单笔电子面单一致的权限和包裹核对，每个任务写入单独的回执。批次回执落库后，重新核对全部任务、订单和管理员权限。任一失败整批回滚。相同会话、批次键、逐单键和参数可重试，顺序不同不重复建单。混用单笔和批量回执或修改集合时拒绝。
- 返回 `request_key, queued, duplicate, count, jobs`，按主键升序给出 `order_id, job_id, status`。受理事务不改变发货状态。提交后的签发、失败与恢复仍由各个任务独立处理，批次回滚保证只适用于本地受理。[测试](../test/admin-legacy-dispatch-http.test.ts)以真实中间件和合成订单覆盖权限、跨域、后续行拒绝、日志写后破坏早期任务及重放。

## 供应商发货提醒

[路由快照](../audit/legacy-route-authority.json)中第 1442、2455 行的两个 PUT 均指向 `v1.supplier.StoreOrder/deliverRemind`。[旧后台调用](../test/fixtures/php-admin-source/src/api/supplier.js#L88)仅传供应商和订单主键。第一百二十二批采用供应商后台站内提醒，旧资料没有证明外部发送渠道、冷却时间或响应体。回执表示提醒已写入后台，不代表已读、短信或推送送达。

- [两条入口](../src/controllers/api/v1/AdminSupplierDeliveryReminderController.ts)只接受规范正整数路径，无查询、正文和身份覆盖。限平台管理员，普通角色需同时有 `order.manage` 和直接授予的 `supplier_delivery_reminder.manage`。数字菜单不授予专用权。
- [写入事务](../src/services/admin/AdminSupplierDeliveryReminder.ts)锁定结算根、目标包裹、供应商和商品行。只处理有效供应商名下已付、未发货、未填写运单的普通实物快递叶单，核对拆单根和每行归属。排除委派、事业部、退款处理中和已有退款数量的明细。两条路径共用一条提醒，首次写入 `is_remind`、商户对应的订单动态和管理员操作日志，提交前复查订单、权限和写入结果。标记与动态冲突时拒绝，未发货时重试返回原提醒。
- 返回 `id, supplier_id, notification_id, reminded_at, channel, replayed`。供应商 `jnotice` 使用业务待发货口径，包含部分发货，排除原始状态 1 的已发货单。[订单页面](../../view/supplier-ts/src/pages/Orders.vue)使用 `delivery_reminders=first`，在分页前优先排列有效提醒并显示标记。未传该参数的客户端保持原字段和排序。发货或进入售后后不再显示待办标记，历史动态仍可查看。

[接口测试](../test/admin-supplier-delivery-reminder-http.test.ts)覆盖跨商户、拆单、权限变化、防重和写入异常回滚。[页面测试](../test/supplier-order-filters-frontend.test.ts)覆盖筛选与刷新后的标记。

## 按售后单号同意退货

[签入的路由原文](../audit/bargain-records-source-binding-20261027.json)第 2356 和 2558 行明确为商家同意、等待买家寄回。[原页面调查](admin-refund-legacy-retirement.md)确认旧订单列表调用 GET。[同名 Out 动作](../src/services/out/OutApiService.ts#L2654)以售后申请单号定位，并且与[供应商审批](../src/services/supplier/SupplierAfterSaleService.ts#L292)及[退货事务](../src/services/order/StoreOrderRefundService.ts#L1502)的状态转移一致。未取得旧 Admin 控制器的编号解析和完整响应，以下采用公开售后单号和显式二次确认。原页面的一次 GET 不会直接完成审批。退货地址仍由原售后流程读取，审批响应不披露收件人信息。

| 当前会话 | GET 路径 | 新增直接权限 |
| --- | --- | --- |
| 平台自营 | `/adminapi/refund/agree/:order_id` | `return_approval.manage` |
| 平台代管供应商 | `/adminapi/supplier/refund/agree/:order_id` | `supplier_return_approval.manage` |

1. [入口](../src/controllers/api/v1/AdminLegacyReturnApprovalController.ts)只接受平台管理员，排除事业部。普通角色还需对应域的审批表单和提交直接权限、`refund.manage` 及订单查看权限。数字菜单不授予新动作。以 `X-Refund-Operation-Scope: v1:admin:<管理员ID>` 发送无正文、无查询的 GET。路径参数精确匹配 `store_order_refund.order_id`，包括纯数字和前导零。拒绝重复单号、错属及隐藏申请。没有按商品订单号或主键的回退。
2. 展示返回的售后单号、原单号、数量、金额与待寄回动作。用户明确确认后向同一路径发送 GET，保留身份头，将 ETag 原样放入 `If-Match`，将 `data.confirmation` 原样放入 `X-Confirm-Return`，并设置独立 UUID v4 `Idempotency-Key`。确认信息绑定会话、业务域、版本、申请与原始决策状态。HEAD、预取和残缺的确认不允许写入。响应禁止缓存。
3. [审批服务](../src/services/admin/AdminLegacyReturnApproval.ts)在只读快照中复核身份和单号。新提交在原订单、申请锁内复核权限、商品、数量、渠道和商家版本。单号只有普通索引，复核唯一性时另取售后表 SHARE ROW EXCLUSIVE NOWAIT 锁，有并发写入时可能拒绝操作。只允许申请类型 2 或 3、状态 0、1 或 2 进入等待寄回的状态 4。沿用[退货审批回执](admin-refund-operation-http.md)，审批历史、申请、订单和回执同一事务提交。无收货确认、支付渠道调用或退款结算。
4. 同一操作者凭原请求重放，与现行操作协议共用原请求摘要和放弃标记。核实 `receipt.outcome` 为 `return-approved` 才能认定同意退货。`abandoned` 表示该操作已放弃。单号、会话、版本或权限变化后应先用原操作号按既有查询协议核对，不能另开操作强行重试。[合成 HTTP 测试](../test/admin-legacy-refund-decision-http.test.ts)覆盖两域、现代回执重放、供应商状态变化、数字菜单、错号、预取、重复单号和回执写入失败回滚。

## 按售后申请提交审批

[路由快照](../audit/legacy-route-authority.json)确认两个 PUT 路径。只有 GET 包装和现行审批协议可核实，旧 PUT 的完整请求与响应样本仍缺。这里采用受限的版本化提交协议。旧页面无操作号的提交不兼容，现行后台及 GET 表单指向的操作地址不变。

| 申请范围 | 先 GET 核对再 PUT 提交 | 表单权限 | 提交权限 |
| --- | --- | --- | --- |
| 平台自营 | `/adminapi/refund/refund/:id` | `refund_review_form.view` | `refund_review_submit.manage` |
| 平台代管独立供应商包裹 | `/adminapi/supplier/refund/refund/:id` | `supplier_refund_review_form.view` | `supplier_refund_review_submit.manage` |

[提交入口](../src/controllers/api/v1/AdminLegacyRefundDecisionController.ts)要求平台管理员，排除事业部和供应商会话。普通角色还需 `refund.manage` 和订单查看权限，数字菜单不授予上表的直接权限。仅接受售后申请主键。切换身份或授权变化后重新核验，不能更换申请归属。

1. 用当前会话和 `X-Refund-Operation-Scope: v1:admin:<管理员ID>` 读取同路径表单。保留响应头 `ETag` 和 `data.defaults`。本次版本绑定操作者、登录版本、到期时间、业务域、订单、申请、商品和供应商快照。
2. 展示单号、数量、申请金额、动作及验收要求。操作者明确确认后在 defaults 顶层追加 `confirmed: true`，仅在要求且已实际验收时设置 `decision.received: true`。在发送前持久保存原命令、`ETag`、身份及新生成的 UUID。PUT 携带同一身份头、`If-Match` 原值和 `Idempotency-Key` 原 UUID，正文限 4096 字节 UTF-8 JSON。不能补传金额分摊、账号、商家或支付参数。
3. [操作服务](../src/services/admin/AdminRefundOperationService.ts)在每个短事务内重新核权，锁定申请及订单后复查商品数量、预占、申请阶段和版本。审批退货、余额结算分别同事务记录 `return-approved`、`balance-settled`。渠道申请先提交 `provider-admitted` 再进行外部调用，受理不保证成功。
4. 返回 `version,receipt,replayed,execution`。丢失响应时用[既有回查协议](admin-refund-operation-http.md)查询原键。身份和命令相同的重复 PUT 只读已存在的回执，含 `abandoned` 和 `provider-admitted`，不重新向渠道发请求。回查、放弃和现代提交沿用同一份 defaults 决策与原键，`confirmed` 和表单版本仅用于 PUT 准入。异参复用返回 409。无回执不能推断失败，不自动换键重试。旧 POST 仍为 410。

[隔离 HTTP 用例](../test/admin-legacy-refund-decision-http.test.ts)用合成订单和模拟支付核对权限撤销、商家归属变化、过期版本、验收、回执写入失败回滚、跨接口恢复及渠道响应丢失。

## 按售后申请核对审批表单

[自营 GET 调用记录](admin-refund-legacy-retirement.md)和[供应商 JS](../test/fixtures/php-admin-source/src/api/supplier.js#L267)证明两个表单入口。供应商注释只写了订单 ID，按[售后表单](../src/services/supplier/SupplierAfterSaleService.ts#L365)和[现行审批](../../view/admin-ts/src/pages/refund/RefundList.vue#L64)选择售后申请主键。未取得完整旧表单响应。`GET /adminapi/refund/refund/:id` 与 `GET /adminapi/supplier/refund/refund/:id` 均不尝试同号商品订单，也不根据查询或头部切换归属。

- [表单](../src/controllers/api/v1/AdminLegacyRefundFormController.ts)使用平台会话及绑定本人的 `X-Refund-Operation-Scope`，快照内复核 `refund.manage`、订单读取和各自显式的 `refund_review_form.view`、`supplier_refund_review_form.view`。事业部和商家账号排除，保留超级管理员约定。拒绝请求正文、额外参数、方法覆盖和操作键，禁止缓存。
- [只读核对](../src/services/order/OrderRefusalReview.ts)复用订单归属、唯一申请、金额、商品数量、退货预占和历史检查。仅限可核实的已付实物订单，排除委派、既有退款渠道尝试、取消或拒绝历史。供应商申请必须有本单的预占明细且供应商启用。与按商品订单发起申请的报价表单分开。
- 初始 0、1、2 阶段仅退款给出 `refund`，需退货则给出 `return`。订单批准退货后，寄递申请须到 5，到店申请须在 4 或 5。`decision.received` 初始始终为 false，验收确认必须由操作者明确给出。仅限申请全额，不代表整笔订单金额。[新操作合同](admin-refund-operation-http.md)要求另行确认、保存原请求及幂等键并再次按锁内状态校验。表单不判断既有请求结果，不颁发操作键，不调用支付。旧 POST 仍返回 410。
- [合成 HTTP 测试](../test/admin-legacy-refund-review-http.test.ts)核对权限、主键、域隔离、可用阶段、待验收、超额、撤销和快照前后业务数据。

第七十四批接入第 2467 行 `GET /adminapi/supplier/order/delivery/list`。原表记载的是接入前的证据缺口。组合[平台代查面单的供应商范围](admin-legacy-waybill-read.md)、[供应商自身的配送员目录](../src/services/supplier/SupplierDeliveryList.ts)和[配送员查询](../src/services/order/SupplierDeliveryDirectory.ts)实施受限读取。旧客户端参数全样本缺失，因此明确要求单个 `supplier_id`，不依据请求头推断商家。

[平台入口](../src/controllers/api/v1/AdminSupplierDeliveryController.ts)排除事业部，非超级管理员必须同时具备 `supplier_delivery.view`、订单管理和供应商目录读取权限。核对启用、未删且名称有效的供应商后，在同一只读快照内按 `type=2`、归属、启用、未删除和有效人员编号查总数和倒序分页。只返回 `list,count`，行内只含 `id,uid,wx_name,phone`。默认第 1 页每页 10 条，最多 100 条，偏移至多 10000。禁止缓存和引用来源泄露，无派单或第三方调用。[隔离测试](../test/admin-supplier-delivery-list-http.test.ts)覆盖同号异域、跨供应商、停用、空集、授权撤销及参数拒绝。

第四十六批接入[平台拒绝供应商订单售后](admin-legacy-order-refusal.md#平台拒绝供应商订单售后)的第 2503、2505 行。仅处理同一供应商名下唯一且已预占的待审申请。

第四十五批接入[平台修订供应商手填快递](admin-legacy-order-tracking.md#平台修订供应商手填快递)两项。平台不代入供应商会话，单独核对平台修订权限及供应商、订单和商品归属。

第四十四批接入[平台自营手填快递修订](admin-legacy-order-tracking.md#自营手填快递修订)的 GET、PUT。原始状态 5、已有通知或受管履约的包裹仍排除。

第三十八批按[平台订单拒绝售后合同](admin-legacy-order-refusal.md)接入第 1382、1384 行的 GET 与 PUT。只允许平台自营订单中唯一待审申请。当时第 2503、2505 行的代管入口仍待核对。

本页保留当时的数字与证据。已接入的后续动作见[第十至十三批记录](legacy-api-continuation-20261211.md#第十至十三批的实际变更)，当前待补项以[逐条清单](../audit/legacy-api-continuation-20261211.json)为准。

第十七批和第二十一批已分别接入[自营和供应商本地运单读取](admin-legacy-order-tracking.md)。以下原表两条 express/:id 路径的动态轨迹、外部渠道调用和整单聚合仍缺证据。

另核对[签入的旧管理端 order.js](../audit/delivery-author-source-binding-20261026.json#L19)第 277 至 288 行及 679 至 699 行。orderExpressTemp 传快递公司编号查询电子面单模板。orderBusinessApi 对应商家寄件业务类型，orderPriceApi 计算寄件金额。这能区分用途，仍缺模板和寄件提供方的字段、授权和响应。未将这些路径映射到普通快递公司目录。

以第八批提交 `cbbd8b55` 的[逐项清单](../audit/legacy-api-continuation-20261211.json)中 `surfaces.admin.actionableRemaining` 为基线，对照[旧路由快照](../audit/legacy-route-authority.json)、已签入的客户端、服务、测试及调查文档。旧行号指快照中的 `line`，同一资源行可展开多个方法和路径。只核对 `/adminapi` 下五个一级前缀，供应商自用接口另见[供应商清单](supplier-api-remaining-evidence.md)。没有重读旧 PHP、连接私库或试调支付和履约渠道。

| 前缀 | 旧清单总数 | 第八批待补 | 本轮已补 | 仍待核 |
| --- | ---: | ---: | ---: | ---: |
| order | 65 | 36 | 0 | 36 |
| refund | 7 | 4 | 0 | 4 |
| supplier | 78 | 39 | 3 | 36 |
| freight | 9 | 0 | 0 | 0 |
| store | 10 | 4 | 0 | 4 |
| 合计 | 169 | 83 | 3 | 80 |

本轮可凭现有证据直接落地的是目录建档和编辑表单、单一供应商配货预览。余下 80 项中，快递公司和供应商发票写入两项在原台账已有缺口归档，另 78 项由本文补记。按方法和路径去重，不把受控拒绝、待核合同或既有现代入口计为旧接口迁移成功。`freight` 的 9 项均属快递公司资源，详见[快递公司表单与详情](admin-legacy-express-resource.md)和[目录管理](php-ts-express-author-20261026.md)。不能把 `order` 下的面单或模板缺口重复记在 `freight`。

以下各组并列表明同一业务约束。带 `supplier` 前缀的代管请求始终需要平台管理身份，入参中的供应商 ID 只能缩小范围。[平台订单](admin-supplier-orders-legacy.md)及[财务读取](admin-supplier-finance-legacy.md)已经分别约束普通履约单和已付申请，但二者都不授予写入权。可先继续核实售后备注标识、供应商订单备注的清空规则、已发货包裹修订凭证。

## 本轮已补

| 旧行号 | 方法与路径 | 证据与边界 |
| --- | --- | --- |
| 2397 | `GET /adminapi/supplier/supplier/create`<br>`GET /adminapi/supplier/supplier/:id/edit` | [供应商目录表单](admin-supplier-directory-legacy-forms.md)。资源行展开两项。已有 [16 字段编辑器](../../view/admin-ts/src/pages/supplier/SupplierDirectory.vue#L144)、[目录主账号及修订校验](../src/services/admin/AdminSupplierDirectoryService.ts#L218)和[旧调用端](../test/fixtures/php-admin-source/src/api/supplier.js#L22)。沿用 `supplier_directory.manage`，密码留空，编辑提交原账号和版本。 |
| 2548 | `GET /adminapi/supplier/order/distribution_info` | [供应商配货单](admin-supplier-picking-sheet.md)。[旧调用](../test/fixtures/php-admin-source/src/api/supplier.js#L110)传 `ids`，[同类服务](../src/services/supplier/SupplierPickingSheetReadService.ts)和[解码器](../../view/supplier-ts/src/utils/pickingSheet.ts)支持 1 至 10 个内部主键和精确小计。平台要求独立预览权及订单查看权，只限同一供应商实际履约单，不传联系方式或备注。 |

## 账户与供应商归属

| 旧行号 | 方法与路径 | 证据与边界 |
| --- | --- | --- |
| 1223 | `GET /adminapi/store/erp/shop` | 第 144 批依据已签入的旧服务接入[ERP 门店目录](#erp-门店目录)。读取平台授权的远端目录，未更改本地提货点和门店绑定。 |
| 1229 | `GET /adminapi/store/store/login/:id` | [供应商目录合同](admin-supplier-directory-application-agreement-contract.md)明确旧空密码捷径可能绕过停用状态。第 2407 行的供应商入口已接入[主账号独立登录](admin-supplier-directory-application-agreement-contract.md#供应商主账号独立登录)。第 216 批接入[门店主管理员登录](#门店主管理员登录)，使用一次性登录码、独立商城会话和门店密码。 |
| 1231、1233 | `GET /adminapi/store/store/reset_admin/:id`<br>`POST /adminapi/store/store/reset_admin/:id` | 第 145 批已接入[门店管理员凭据](#门店管理员凭据)。独立授权和二次确认，仅写指定门店的管理员账号，不代登录。 |
| 2467 | `GET /adminapi/supplier/order/delivery/list` | [平台配送员目录](../src/services/store/StoreOperationsService.ts#L731)不能证明平台代某供应商查询时可列的配送员。缺供应商和门店、人员及启用状态的联查规则，不能返回全平台姓名和电话。 |
| 2534、2536 | `GET /adminapi/supplier/order/offline_scan`<br>`GET /adminapi/supplier/order/scan_list` | 第 278 批按[供应商统计页的平台收银](#供应商统计页的平台收银)接入。两项均指向平台 `v1.order.OtherOrder`。[平台收银合同](admin-offline-order-read.md)的 `type=0/1` 区分原始码与海报，列表的 [`other_order.type=3`](../src/services/admin/AdminOfflineOrderReadService.ts#L88) 是独立线下消费。[表结构](../src/models/schema/paid_membership.ts#L87)含门店和店员，缺供应商外键。未证实供应商可见平台全量收款或共用收款入口，也没有供应商收款主体、码归属和结算凭据映射。不能向供应商发放平台码、拉取平台小程序码或将商品线下支付代入。 |

## 供应商统计页的平台收银

[签入的多店版路由正文](../audit/product-rule-author-source-binding-20261026.json)中，`route/admin.php` 第 2534、2536 行与第 1402、1404 行去除缩进后逐字相同。两组均调用管理员的 `v1.order.OtherOrder`。前两条位于第 2395、2463 行的分组内，第 2569 至 2574 行要求平台管理员身份和角色检查。相邻的供应商商品订单使用 `v1.supplier.StoreOrder`。本批据此保留平台收银语义，未推断供应商有权查看平台账本。[供应商端同名入口](supplier-api-remaining-evidence.md#线下收银2-项未接入)仍缺归属依据。

[管理端](../../view/admin-ts/src/components/PlatformCashier.vue)仅在供应商统计页未选择具体供应商时展示独立收银区，标明收款方是平台。由用户明确触发，发送 `X-Admin-Cashier-Scope: platform`。这是新增限制，未带范围确认的旧请求会被拒绝。[控制器](../src/controllers/api/v1/AdminOfflineOrderController.ts)禁止跨站、预取、租户或人员覆盖。普通管理员须有 `order.view`、`supplier_order_statistics.view`，另按操作分别要求 `platform_cashier_records.view` 或 `platform_cashier_code.view`。禁止事业部身份和普通管理员旧数字规则。结果携带 `scope=platform`，页面切换账号或选择供应商时收起。

- `GET /adminapi/supplier/order/scan_list` 遵循[旧列表的筛选与凭据区分](admin-offline-order-read.md#旧合同与本次范围)。按[标准版文档](https://doc.crmeb.com/uploads/single/crmeb_v4/doc/houduan.html)中同目标的 `order/scan_list` 接收完整订单号 `order_id`、昵称子串 `name`、创建日期 `add_time`、`page` 和 `limit`。日期为北京时间单日或起止日，含首尾。单页上限 20，页号上限 10000。[只读快照](../src/services/admin/AdminPlatformCashier.ts)内按同一条件查询数量与明细，限定 `type=3, paid=1, store_id=staff_id=0`。按 ID 倒序，姓名无匹配返回空列表。逐条复用平台凭据核验，未核实的记录保留原支付标记并显示原因，不返回手机号、商户流水、支付凭证或交易原文。数量是原标记行数。
- `GET /adminapi/supplier/order/offline_scan` 只接受 `type=0` 原始码或 `type=1` 海报，默认海报。沿用[平台收银服务](../src/services/admin/AdminOfflineScanService.ts)的固定 H5 路径、小程序配置和异常状态。平台 H5 未就绪则拒绝，第三方调用期间不持有数据库事务，返回前重查专用授权。二维码只用于打开收银台。
- [HTTP 测试](../test/admin-platform-cashier-http.test.ts)使用合成数据库、JWT 和本地生成的收银码，隔离门店、店员、未付款及其他业务记录，验证延迟撤权。[调用端测试](../test/admin-platform-cashier-frontend.test.ts)覆盖页面按需查询、收起、拒绝错误范围和会话替换。

## 平台确认订单线下收款

第 182 批补入 POST `/adminapi/order/pay_offline/:id` 与 POST `/adminapi/supplier/order/pay_offline/:id`。[原始登记](../audit/legacy-route-authority.json)第 1386、2507 行和[已签入的路由正文](../audit/bargain-records-source-binding-20261027.json)分别指向订单与供应商订单的线下支付。未取得旧控制器报文。本次采用下列受限 TS 合同，不保证无正文旧请求可直接提交。下表保留最初核查的缺项。

- [管理端](../src/controllers/api/v1/AdminLegacyOfflinePaymentController.ts)只接受平台管理员，拒绝事业部、身份覆盖头、查询、重复键和额外字段。除超级管理员外须有 `order.manage` 和对应的 `order_offline.manage` 或 `supplier_order_offline.manage`，两项独立授权不能从数字菜单继承。操作者始终为平台管理员，供应商编号只选择订单归属。
- [订单详情](../../view/admin-ts/src/pages/order/OrderDetail.vue)使用[确认组件](../../view/admin-ts/src/components/AdminOfflineCollection.vue)和[请求模块](../../view/admin-ts/src/api/orderOffline.ts)。以订单主键和 `{action:"preview",supplier_id}` 发起只读预览，自营填 0，代管须提供确切的正整数。返回主键、供应商、订单号、应收金额、随机请求编号、到期时间及签名版本。版本绑定当前会话、归属、订单和商品、历史及待处理事件，最长五分钟。操作者重新输入两位小数的实收金额。确认提交 `action, supplier_id, order_no, amount, revision, request_id, expires_at, cash_received`，带同一编号的 Idempotency-Key 和 `X-Admin-Confirmed: order-offline`。正金额要求明确收妥，零元必须确认无需实收。状态未知时只重送同一请求，返回原核对结果或提示查账。
- [平台核验](../src/services/admin/AdminLegacyOfflinePayment.ts)要求未付、无交易号、结账时已选 offline、买家有效、未发货的普通实物快递订单。仅处理订单号唯一、未拆分、未委派门店、无售后、无退款或已有付款证据的独立单，供应商必须有效且每行明确同属。拒绝独立线下消费保留号段、付款主单与履约子单混用、关键表行级过滤和不完整证据。锁定管理员和角色、付款准入、结算、订单与明细后复核，不能以付款预览覆盖新发起的外部支付或回调。
- [共同结算](../src/services/order/OfflineOrderSettlement.ts)沿用[供应商原流程](../src/services/supplier/SupplierOfflinePaymentService.ts)的商品财务、促销、赠分与积分校验，调用 [applyStoreOrderPayment](../src/services/order/StoreOrderPayService.ts)。平台写入与[退款来源检查](../src/services/order/CustomerManualOfflineOrigin.ts)匹配的 admin_order_offline 记录。订单、积分、发票、付款事件和 system_log 的签名回执同一事务核验，回执或最终权限异常整体回滚。相同请求重放需重新鉴权并匹配原账证，不能更改金额或再次派发。仅在提交后尝试发送事件，发送失败保留待处理记录。供应商自用权限和专用回执仍走原流程。
- [合成 HTTP](../test/admin-legacy-offline-payment-http.test.ts)覆盖两种归属、零元、原请求重放、外部支付记录、清单变化、撤权、过滤证据、审计失败回滚和队列失败。[客户端测试](../test/admin-offline-collection-client.test.ts)覆盖错属、实收金额、回执不匹配和会话失效。PGlite 18 比 PG16 多五条非空约束目录行。先验证未适配的目录拒绝付款，随后仅在测试内精确核对并去除这五条重复目录事实，继续运行原准入检查。未验证多连接 PG16 锁竞争、实际运行账号授权或真实外部交易。

## 价格、收款、开票及订单编辑

第一百一十六批从签入的 Express 服务核实第 1328 和 1332 行的[商家寄件目录与询价](admin-legacy-merchant-shipment.md)。以下各表保留接入前的记录。

| 旧行号 | 方法与路径 | 证据与边界 |
| --- | --- | --- |
| 1332 | `POST /adminapi/order/price` | 目标是 `StoreOrder/getPrice`。移动[绝对改价](php-ts-admin-unpaid-price-proof-20261113.md)是另一动作 `admin.order.StoreOrder/price`，以 `order_id` 和 `price` 改写未付订单。缺本入口询价还是改价、商品范围、费用参数与返回明细，不调用写服务代替。 |
| 2519、2521 | `GET /adminapi/supplier/order/edit/:id`<br>`PUT /adminapi/supplier/order/update/:id` | [平台六字段编辑](php-ts-admin-desktop-order-edit-20261113.md)及[供应商未付编辑](../src/services/supplier/SupplierUnpaidOrderEditService.ts)均有依据。前者按主键读写和修改赠送积分，后者绑定供应商操作者及回执。缺平台代管能否修改同一组金额和积分、可改订单代际及专属回执范围。必须在签发表单与锁内保存时校验同一供应商和订单，防止预查后换属。 |
| 1386、2507 | `POST /adminapi/order/pay_offline/:id`<br>`POST /adminapi/supplier/order/pay_offline/:id` | [供应商线下收款](../src/services/supplier/SupplierOfflinePaymentService.ts)依赖供应商身份、原始付款依据、操作回执及恢复流程。缺平台代收主体、支付单与履约单的唯一选择、实收凭证及并发回调排他证据。不能只改 paid，也不能调用独立线下消费服务。 |
| 2542 | `POST /adminapi/supplier/order/invoice/set/:id` | 平台[发票处理](admin-invoice-legacy-routes.md)按申请主键校验 `revision,request_id,is_invoice,invoice_number,remark`。[供应商发票读取](admin-supplier-finance-legacy.md)限制已付履约单、买家和唯一申请，列表不签发处理令牌。第八十一批已补[独立授权、受限版本和处理回执](admin-supplier-finance-legacy.md#平台代处理发票)，只记录已有的开票结果。 |
| 2487 | `PUT /adminapi/supplier/order/remark/:id` | [供应商调用](../../view/supplier-ts/src/api/supplier.ts#L1364)传主键和 `remark`，[供应商服务](../src/services/supplier/SupplierService.ts#L611)去空白并允许清空。旧[平台备注](php-ts-admin-legacy-order-remarks-20261113.md)保留原文，拒绝空串和 `0`，可处理删除项。缺代管时应执行哪组清空和删除规则，写事务还需锁定供应商、父子单、审计及权限。 |

## 售后、退款和积分

第六十八批接入下表第 1366 和 2495 行的两条 GET，见[自营与供应商主动退款表单](admin-legacy-refund-form.md)。旧 PUT 的后续实现和第二百零四批 open/refund 的按件退款范围见下表。

| 旧行号 | 方法与路径 | 证据与边界 |
| --- | --- | --- |
| 1358、1366、1368、2495、2497 | `POST /adminapi/order/open/refund/:id`<br>`GET /adminapi/order/refund/:id`<br>`PUT /adminapi/order/refund/:id`<br>`GET /adminapi/supplier/order/refund/:id`<br>`PUT /adminapi/supplier/order/refund/:id` | [旧供应商包装](../test/fixtures/php-admin-source/src/api/supplier.js#L154)标明主动退款。两组 GET 和 PUT 见[剩余商品主动退款](admin-legacy-refund-form.md#确认剩余商品主动退款)。第 1358 行的[自营订单按件退款](admin-legacy-refund-form.md#自营订单按件退款)按商品件数分配库存和资金，原订单保留。实物分单和旧客户端直接互通未验证。 |
| 2360、2362、2562、2564 | `GET /adminapi/refund/refund/:id`<br>`PUT /adminapi/refund/refund/:id`<br>`GET /adminapi/supplier/refund/refund/:id`<br>`PUT /adminapi/supplier/refund/refund/:id` | [售后申请表单调用](../test/fixtures/php-admin-source/src/api/supplier.js#L270)与商品订单主动退款不同。[现行决策](admin-refund-operation-http.md)和[旧写退役记录](admin-refund-legacy-retirement.md)要求复核申请、阶段、金额、版本、操作号及渠道结果。第七十五批和第一百二十批分别接入[表单](#按售后申请核对审批表单)和[审批提交](#按售后申请提交审批)。受控拒绝 POST 另计。 |
| 1382、1384、2503、2505 | `GET /adminapi/order/no_refund/:id`<br>`PUT /adminapi/order/no_refund/:id`<br>`GET /adminapi/supplier/order/no_refund/:id`<br>`PUT /adminapi/supplier/order/no_refund/:id` | [拒绝表单包装](../test/fixtures/php-admin-source/src/api/supplier.js#L282)只传 `id`。[退款预留](refund-quantity-reservation.md)规定拒绝时释放申请数量。缺订单与多个售后申请的唯一对应、拒绝原因和回执格式、代管主体及待执行支付冲突规则。 |
| 1388、1390、2509、2511 | `GET /adminapi/order/refund_integral/:id`<br>`PUT /adminapi/order/refund_integral/:id`<br>`GET /adminapi/supplier/order/refund_integral/:id`<br>`PUT /adminapi/supplier/order/refund_integral/:id` | [退积分调用](../test/fixtures/php-admin-source/src/api/supplier.js#L292)证明表单入口。[按行退款](refund-line-finance.md)和[收益处理](refund-earned-income.md)涉及不同账目。缺退抵扣积分或撤回赠分、可退上限、拆分分摊、账本幂等及表单确认依据。 |
| 2356、2558 | `GET /adminapi/refund/agree/:order_id`<br>`GET /adminapi/supplier/refund/agree/:order_id` | 第一百三十批按[售后单号同意退货](#按售后单号同意退货)。普通 GET 只供核对，须带原确认信息方可改变退货阶段。 |
| 2358、2560 | `PUT /adminapi/refund/remark/:id`<br>`PUT /adminapi/supplier/refund/remark/:id` | 最接近的低风险写。[移动平台备注](../src/services/admin/AdminMobileRefundService.ts#L349)以售后号 `order_id` 找未取消未删申请、更新并审计。[供应商调用](../../view/supplier-ts/src/api/supplier.ts#L1453)和[服务](../src/services/supplier/SupplierAfterSaleService.ts#L273)按申请行主键写 `remark`。尚缺桌面路径 `:id` 的标识证明与代管行范围。不得按号码和主键回退匹配，需在同一事务内锁定申请、订单和当前角色并记审计。 |

## 手动退积分的账本边界

[安装库存档](../audit/product-unit-author-source-binding-20261026.json)第 8804 至 8806 行分别列出退积分页面、GET 表单和 PUT 修改，未列字段或允许退回的种类。第 2360 至 2361 行区分 `use_integral` 和 `back_integral`，后者为给用户退回的积分。这个区分与[现有退款处理](../src/services/order/OrderRewardService.ts#L331)的抵扣返还一致。另有两种不能合并的处理。

| 业务 | 现有证据 |
| --- | --- |
| 退回下单抵扣 | 按已完成退款和商品行核定目标，用 `back_integral` 与有效 `pay_product_integral_back` 已记账总数的较大值扣除已退部分。 |
| 退回积分商品支付 | `pay_integral` 和 `order_integral_refund` 单独计算。 |
| 撤回已发放的奖励 | 按发放事件核对已冲销的 `integral_refund`，方向为扣减。 |

[拆单前置条件](../src/services/order/OrderSplitFinance.ts#L177)要求已返还抵扣积分为零。[退款商品拆分](../src/services/order/RefundOrderGeneration.ts#L169)还会冻结两种返还账单的原始 ID。直接按订单的剩余积分增加余额会改变后续拆分资格，也可能在商品退款时重复返还。第 141 批按下述已完成整单退款的差额补退合同接入平台自营和平台代管四个入口。供应商独立身份另计。

## 旧订单扫码整单核销

[路由原文](../audit/legacy-route-authority.json)第 1340、2527 行均为 `write_order`。[调用快照](../audit/delivery-author-source-binding-20261026.json)中 `view/admin/src/api/order.js` 第 246 至 254 行的 `putWrite(data)` 将核销内容直接 POST 到 `/order/write`。[通知触发规则](php-ts-writeoff-batch-notices-20261103.md)区分旧扫码与后来的按单、卡项核销。未取得供应商旧表单、完整响应和会员码直接写入的证据。这里按订单核销码处理，会员码查单仍由[查询服务](../src/services/admin/AdminMobileFulfillmentService.ts)负责。

- 平台 `POST /adminapi/order/write` 和代管 `POST /adminapi/supplier/order/write` 分别需要 `order_scan.manage` 和 `supplier_order_scan.manage` 直接权限。普通平台管理员还需要 `order.manage`，卡项另需 `card_writeoff.manage`。旧菜单和按单 PUT 的权限不授予此动作。
- [输入](../src/controllers/api/v1/AdminLegacyOrderVerificationController.ts)为 12 位订单码的纯文本、JSON 字符串或带 `code` 的 JSON 对象。上限 2 KiB，须附 UUID v4 请求键，字符串请求放在 `Idempotency-Key`。代管对象可附 `supplier_id` 作为一致性检查。拒绝明细数组、指定订单号、请求方提供的通知开关及身份覆盖。
- [整单写入](../src/services/admin/AdminLegacyOrderVerification.ts)核对唯一可见码、已付状态、订单明细及归属、有效期、预售可履约时间和退款。已部分使用的订单须改走按单流程。首次执行扣完全部可用次数，逐行记录核销数量、金额和实际管理员，清空订单码，调用同一结算服务并写入管理员日志。全部写入共用事务，不生成新版 `order.writeoff.notice`。
- 返回 `order_id, completed, status, record_ids, replayed`。同一会话重试通过原回执定位订单并复核原核销记录，核销码即使已清空也不会再次扣减或结算。请求键不能在 POST 和 PUT 间混用。[合成测试](../test/admin-legacy-order-verification-http.test.ts)验证独立权限、重码、跨商户、冲突、最终结算及审计后回滚，确认扫码不调用新版通知启用探针。

## 按订单号核销

[旧路由](../audit/legacy-route-authority.json)第 1344、2529 行均标为订单号核销，分别指向 `v1.order.StoreOrder/wirteoff` 和 `v1.supplier.StoreOrder/write_update`。[旧桌面端快照](../audit/delivery-author-source-binding-20261026.json)的 `view/admin/src/api/order.js` 第 271 至 276 行 `writeUpdate(id)` 无正文，第 658 至 664 行 `putWriteUpdate(id, data)` 提交表单。[来源测试](../test/legacy-api-continuation-ledger.test.ts)校对方法与调用。结合[同名客服入口](../src/services/kefu/KefuFulfillmentService.ts)和[平台核销服务](../src/controllers/api/v1/StoreOrderWriteoffController.ts)，路径 `order_id` 按公开订单号精确查找，纯数字也不回退到数据库主键。未找到代管端完整表单或原始应答，以下是本次实现的协议。

- `PUT /adminapi/order/write_update/:order_id` 面向平台，`PUT /adminapi/supplier/order/write_update/:order_id` 面向代管供应商。普通平台管理员需要 `order.manage` 和分别直接授予的 `order_writeoff.manage` 或 `supplier_order_writeoff.manage`，含卡项还要 `card_writeoff.manage`。不从数字菜单授予。拒绝身份覆盖与查询参数。
- [输入](../src/services/admin/AdminLegacyOrderVerificationInput.ts)要求 UUID v4 操作键（`Idempotency-Key` 或 `request_key`）和顾客当前 12 位订单核销码（`code`、`verify_code`、`verifyCode` 或 `X-Writeoff-Code` 任选其一）。旧无正文请求需补齐两个请求头。仅代管端可附 `supplier_id` 核对商户。支持 `items` 的 `order_cart_id,quantity` 和 `cart_ids` 的 `cart_id,cart_num`。省略列表按全部剩余次数核销。空数组、别名重复、同一行多次选择、超量均拒绝。
- [事务](../src/services/admin/AdminLegacyOrderVerification.ts)锁定付款根与履约单，核对商户、买家、门店或配送员和售后。拒绝付款父单、跨商户、失效门店和委派单。[商品行](../src/services/admin/AdminLegacyWriteoffLines.ts)核验商品归属、历史已核销次数、单价与数量。支持旧 `productInfo` 及[现行结账](../src/services/order/StoreOrderCreateService.ts)的 `product` 快照，两者并存时同时核对。卡项表单复用同一检查。
- 调用[核销核心](../src/services/order/StoreOrderWriteoffService.ts)扣次、换码、结算，并按[已启用的批次通知](php-ts-writeoff-batch-notices-20261103.md)记录待发事件。回传 `order_id, completed, status, record_ids, replayed`。同一管理员会话的原请求可核对原记录后重试，即使后来已核销剩余次数也只重放该批结果。冲突回执或失效码返回业务码 409。
- [合成 HTTP 测试](../test/admin-legacy-order-verification-http.test.ts)覆盖数字编号冲突、选择与整单、代管商户分账、权限、重放、错误归属及后置异常回滚。通知启用探针使用替身，实际写入核销记录和通知，不访问真实通道。

## 门店卡项核销表单

第 126 批接入 `GET` 和 `POST /adminapi/order/write/form/:id`。旧路由第 1360、1362 行分别指向 `writeOrderFrom` 和 `writeoffFrom`。[桌面调用原文](../audit/delivery-author-source-binding-20261026.json)的 `view/admin/src/api/order.js` 第 646 至 653 行把 `orderWriteForm(id)` 标为订单列表卡项核销。[来源测试](../test/legacy-api-continuation-ledger.test.ts)同时校对这三处证据。[核销通知历史](php-ts-writeoff-batch-notices-20261103.md)将这一对入口与旧 `POST order/write` 分开。旧表单控件和提交样本尚未完整核实。本次按当前[商品预览](admin-order-writeoff-legacy-reads.md)采用内部订单主键，客户端需适配下列确认协议。

- [入口](../src/controllers/api/v1/AdminLegacyCardWriteoffController.ts)要求平台管理员，普通角色须有 `order.manage` 和直接授予的 `card_writeoff.manage`。两个方法均拒绝身份覆盖、查询参数和非规范主键。GET 在一致的只读快照内返回 `id, method, action, version, items`。每个可选项包含 `order_cart_id, title, remaining, write_end`。表单不提供核销码、会员码、买家信息或原始商品快照。
- 只支持独立普通门店自提单，要求有效门店、已付款、无进行中售后、全部明细都是该店次卡且仍有有效次数。核验明细所属会员、门店、类型、有效期、已使用次数和实际核销记录。GET 返回的版本绑定管理员会话、订单及商品明细。读取预览不会预占次数。
- POST 携带 `Idempotency-Key`（UUID v4）和最多 2 KiB 的 JSON 对象。`version` 沿用表单版本，`code` 是顾客当前出示的 12 位订单核销码，`order_cart_id` 指明一行，`quantity` 指明本次核销次数。禁止省略选择或全选。[事务](../src/services/admin/AdminLegacyCardWriteoff.ts)取得结算锁，复核归属、表单版本和码，调用[核销服务](../src/services/order/StoreOrderWriteoffService.ts)实际扣次。部分核销更换码并进入状态 5，全部核销清空码并结算到状态 2。结算配置在同一事务内读取。记录、按数据库合同启用的通知、结算及管理员日志共同提交。
- 回执为 `id, record_id, order_cart_id, quantity, completed, replayed`。重试核对原记录、管理员会话和完整指令。审计记录不写入明文核销码。跨域或明细归属不符返回业务码 404，版本、核销码或回执冲突返回 409，超量等无效提交返回 400。
- [合成 HTTP 测试](../test/admin-legacy-card-writeoff-http.test.ts)覆盖未授权、错误归属、过期、售后、历史不一致、部分和最终核销、重放及后置异常回滚。PGlite 对 PG16 的通知启用探针使用测试替身，核销与通知实际落库。原生目录条件仍由[原生测试](../test/writeoff-notice-native.test.ts)独立验证。

## 核销与确认收货

第一百一十五批按[平台确认收货合同](admin-legacy-order-receipt.md)接入第 1350 和 2485 行的 PUT。以下保留原始缺项。

| 旧行号 | 方法与路径 | 证据与边界 |
| --- | --- | --- |
| 1340、2527 | `POST /adminapi/order/write`<br>`POST /adminapi/supplier/order/write` | [批次通知复核](php-ts-writeoff-batch-notices-20261103.md)明确 `write_order` 走旧路径，触发器与新批次不同。第一百二十八批接入[旧订单扫码整单核销](#旧订单扫码整单核销)，只处理顾客订单核销码。 |
| 1344、2529 | `PUT /adminapi/order/write_update/:order_id`<br>`PUT /adminapi/supplier/order/write_update/:order_id` | 旧平台目标拼为 `wirteoff`，供应商目标为 `write_update`。[当前平台执行](../src/controllers/api/v1/StoreOrderWriteoffController.ts#L154)接受 `code,items`，[预览合同](admin-order-writeoff-legacy-reads.md)按内部 `oid` 且不签发凭据。第一百二十七批接入[按订单号核销](#按订单号核销)，须额外提交当前核销码。 |
| 1360、1362 | `GET /adminapi/order/write/form/:id`<br>`POST /adminapi/order/write/form/:id` | [核销服务](../src/services/order/StoreOrderWriteoffService.ts)区分核销码与会员码并处理明细次数。第一百二十六批接入[门店卡项核销表单](#门店卡项核销表单)，提交须另行提供顾客核销码。 |
| 1350、2485 | `PUT /adminapi/order/take/:id`<br>`PUT /adminapi/supplier/order/take/:id` | [订单代际](admin-order-generations.md)区分付款主单和实际履约单。[供应商拆分账](supplier-split-ledger.md)约束归属。缺 `take_delivery` 的平台代收货授权、有效状态、售后并发排他、财务结算与积分或通知幂等，不能按路径直接置已收货。 |

## 物流查询、配货、面单及打印

| 旧行号 | 方法与路径 | 证据与边界 |
| --- | --- | --- |
| 1328 | `GET /adminapi/order/kuaidi_coms` | [平台快递公司选择器](admin-order-legacy-detail-reads.md#快递公司选择器)的旧目标为 `express`，此处为 `getKuaidiComs`。未证实是否是电子面单服务商、可签约编码还是启用承运商目录，不能复制 `express_list`。 |
| 1372、2477 | `GET /adminapi/order/express/:id`<br>`GET /adminapi/supplier/order/express/:id` | [供应商查物流合同](php-ts-supplier-order-tracking-20261019.md)按具体包裹读取 `delivery_name,delivery_id,result`，涉及缓存或承运商查询及前后两次独立授权。[买家物流](php-ts-buyer-order-logistics-20261113.md)另有买家范围。平台当前缺能否触发渠道调用、权限撤回复核及父单聚合范围；运输记录不能替代承运商轨迹。 |
| 1370、2479、1432、2546 | `GET /adminapi/order/express/temp`<br>`GET /adminapi/supplier/order/express/temp`<br>`GET /adminapi/order/expr/temp`<br>`GET /adminapi/supplier/order/expr/temp` | 清单分别指向 `express_temp` 与 `expr_temp`，第 2546 行还是平台控制器。[供应商余项](supplier-api-remaining-evidence.md)也未确定两类模板的来源、公司参数以及返回文件还是清单。不能依据拼写把它们合并或用运费模板替代。 |
| 1400、2475 | `GET /adminapi/order/sheet_info`<br>`GET /adminapi/supplier/order/sheet_info` | `getDeliveryInfo` 缺是否需要订单或网点标识、已签发面单内容及敏感列授权。[面单任务](../src/controllers/system/WaybillJobController.ts#L57)的创建会入队，任务查询无法证明此处需返回的服务商、网点或发件信息。 |
| 1444 | `GET /adminapi/order/distribution_info` | 与第 2548 行分属不同控制器。[配货单依据](admin-supplier-picking-sheet.md)只证明单供应商打印数据。缺普通平台订单与多主体混选时的表头、分组、选择方式及敏感字段权限。 |
| 1334、2483 | `GET /adminapi/order/print/:id`<br>`GET /adminapi/supplier/order/print/:id` | [当前打印任务](../src/controllers/system/PrintJobController.ts#L53)经 POST 提交请求键及打印机选择，涉及外设和重试。初查缺旧 GET 的凭证和幂等范围。第九十一批接入[自营订单确认打印](#自营订单确认打印)。第九十三批接入[平台代管供应商订单打印](#平台代管供应商订单打印)。 |
| 1434、2513 | `GET /adminapi/order/order_dump/:order_id`<br>`GET /adminapi/supplier/order/order_dump/:order_id` | 第九十四批结合路由原文、任务签发、发货快照和面单链接消费方接入[已签发电子面单](admin-legacy-waybill-read.md#已签发电子面单)。 |

## 履约写入、取消和删除

| 旧行号 | 方法与路径 | 证据与边界 |
| --- | --- | --- |
| 1352、2481 | `PUT /adminapi/order/delivery/:id`<br>`PUT /adminapi/supplier/order/delivery/:id` | [平台 POST 发货](../src/controllers/api/v1/AdminCrudController.ts#L446)支持 `express,send,fictitious`，按公开单号和具体配送字段受理。[供应商履约](../src/services/supplier/SupplierFulfillmentService.ts)另有租户约束。第一百二十四批已接入[平台整单和拆单发货](#平台整单和拆单发货)。 |
| 1356、2473 | `PUT /adminapi/order/split_delivery/:id`<br>`PUT /adminapi/supplier/order/split_delivery/:id` | [可拆商品读取](admin-order-legacy-detail-reads.md)只返回剩余量；[拆单财务](order-split-finance.md)和[供应商分账](supplier-split-ledger.md)要求订单、商品和金额共同守恒。第一百二十四批已接入[平台整单和拆单发货](#平台整单和拆单发货)。 |
| 1378、1380、2523、2525 | `GET /adminapi/order/distribution/:id`<br>`PUT /adminapi/order/distribution/:id`<br>`GET /adminapi/supplier/order/distribution/:id`<br>`PUT /adminapi/supplier/order/distribution/:id` | [旧供应商配送表单](../test/fixtures/php-admin-source/src/api/supplier.js#L303)确认 GET。[供应商自身修订合同](php-ts-supplier-order-distribution-20261019.md)限制已发货叶子包裹，需 `expected_revision` 及与履约通道匹配的字段。平台代修缺相应的签名范围、部分履约状态、面单与配送员限制，不能借用供应商身份或返回无保存端的表单。 |
| 1442、2455 | `PUT /adminapi/order/deliver_remind/:supplier_id/:id`<br>`PUT /adminapi/supplier/order/deliver_remind/:supplier_id/:id` | 第一百二十二批接入[供应商发货提醒](#供应商发货提醒)。两条入口共用商户订单动态和待办提醒。 |
| 1436、2501、1438 | `GET /adminapi/order/hand/batch_delivery`<br>`GET /adminapi/supplier/order/hand/batch_delivery`<br>`POST /adminapi/order/other/batch_delivery` | [旧批量页面](../scripts/admin-user-order-frontend-parity-audit.ts#L115)及[历史任务类别](../src/services/system/LegacyRuntimeCatalogService.ts)可证存在批量处理。第一百二十五批接入[自营自动批量发货](#自营自动批量发货)。第一百三十三批按快递清单和整批确认接入两个[手动 GET](#手动批量快递发货)。历史任务不能当成可重新执行的指令。 |
| 1330 | `POST /adminapi/order/shipment_cancel_order/:id` | `shipmentCancelOrder` 不能仅按名称对应同城取消或面单撤销。[面单流程](../src/services/waybill/OrderWaybillJobService.ts)有独立的签发与结果确认。[一号通 SDK](../audit/express-author-source-binding-20261026.json#L70) 第 117 至 125 行使用 `task_id` 和 `order_id`。第 198 批接入[取消平台商家寄件](admin-legacy-merchant-shipment.md#取消平台商家寄件)，按唯一寄件标识、远端订单与回调状态复核。费用结算仍以服务商为准。 |
| 1450、1451、1452 | `GET /adminapi/order/delivery_order/cancelForm/:id`<br>`POST /adminapi/order/delivery_order/cancel/:id`<br>`DELETE /adminapi/order/delivery_order/:id` | [同城读取](admin-city-delivery-records-legacy-contract.md)中的 ID 是发单尝试记录。[取消复核](admin-city-delivery-cancellation-contract-review-20261001.md)明确渠道的可取消时点、理由与收费方式各异，尚缺锁价、账户、超时恢复与原单状态回退依据。第 199 批已接入[同城配送记录归档](admin-city-delivery-records-legacy-contract.md#同城配送记录归档)，仅移出后台目录，保留费用和回调凭证。第 206 批接入[配送取消原因表单](admin-city-delivery-records-legacy-contract.md#配送取消原因表单)。表单不报价，不能通过隐藏记录实现取消。第 229 批接入[达达配送取消](admin-city-delivery-records-legacy-contract.md#达达配送取消)，只允许核验到原始发单的达达记录，UU 外部取消仍缺依据。 |
| 1396、2515、1398、1440、2517 | `DELETE /adminapi/order/del/:id`<br>`DELETE /adminapi/supplier/order/del/:id`<br>`POST /adminapi/order/dels`<br>`POST /adminapi/order/batch/del_orders`<br>`POST /adminapi/supplier/order/dels` | [平台详情](admin-order-legacy-detail-reads.md)过滤买家删除与系统删除，[供应商记录](supplier-order-generations.md)的历史可见性不同。两条自营批量 POST 均指向 `del_orders`。第一百一十三批按安装库的平台删除标志和现行取消记录接入[单条和批量平台删除](admin-legacy-order-deletion.md)，仅允许已取消的独立未付单。已付款、拆分单及原 PHP 批次协议仍待核实。 |

## 平台配送修订复核

[已签入的管理端调用](../audit/delivery-author-source-binding-20261026.json)中，`view/admin/src/api/order.js` 第 229 行按订单编号请求配送表单。与供应商后台的 GET 一样，这条请求不能确定 PUT 的完整字段和代修权限。四条路径仍在待补清单。

- [自营包裹读取](../src/services/admin/AdminLegacyOrderTrackingService.ts)和[供应商包裹校验](../src/services/admin/AdminSupplierTrackingScope.ts)能核对归属、商品和当前运单。查询权本身不允许修改运单号、变更承运商或重发货。
- [供应商本人修订](../src/services/supplier/SupplierOrderDistributionService.ts#L105)在写入前锁定结算根单。平台需要明确的代修权限和绑定管理员、租户、叶子包裹及当前配送信息的版本。不能复用供应商的会话与版本。
- 仍需确认部分发货、退款、面单、配送员、第三方回调和改号冲突的处理方式。对同城任务需在根单锁内使用[现有冲突检查](../src/services/order/CustomerCityFulfillmentFence.ts#L12)，缺少读取权限或仅安装部分结构时不能把查询失败当作没有任务。未授予附加的运行角色权限。

## 平台电子面单复核

第三十三批通过签入的订单 JS 及平台既有发货服务交叉核对，接入[第 1370 和 1400 行](admin-legacy-waybill-read.md)。上表保留此前的缺项。第 1328 行对应的 orderBusinessApi 在同一份 order.js 第 685 行注释为商家寄件业务类型，无参数。尚缺有效类型目录、与承运商签约服务的映射及授权。不能直接返回快递公司列表。

## 第五十批补充，平台修改供应商未付订单

第 2519、2521 行的两个入口采用[六字段订单合同](php-ts-admin-desktop-order-edit-20261113.md)与[供应商编辑资格](../src/services/supplier/SupplierUnpaidOrderEditService.ts#L78)的交集。未取得旧代管表单的逐字段请求样本。使用[平台编辑服务](../src/services/admin/AdminOrderEditService.ts)和现有 PG16 管理员回执，不以供应商身份执行。平台原桌面入口的既有权限、签名和六字段重试行为保持原状。

* GET 或 HEAD `/adminapi/supplier/order/edit/:id` 按内部主键读取。返回六条 rules、精确字符串 values、supplier_id、独立 revision、method 和 action。PUT `/adminapi/supplier/order/update/:id` 只接受上述六字段和 revision，UTF-8 JSON 限 4096 字节，不能指定租户。订单号、商品总价及原始和实际邮费须与当前订单一致，只能调整实际支付金额与赠分。成功返回修改成功及空 data。
* 平台管理员须有 supplier_order_edit.manage、order.manage 和 supplier_directory.view。事业部身份、供应商令牌和旧数字菜单不获新权限。限可见、独立、未支付且无支付对账记录的供应商普通快递订单。核验所有商品行和快照、归属、整单数量、促销、拆单及售后记录。拒绝委派单和跨主体改价。
* 表单签名绑定平台管理员会话、供应商版本、订单行和商品快照。写锁内重新核验，原值未变仍须本域有效签名。请求结果不明时重开表单核对，旧版不自动重试。变更时使用现有订单事务、赠分来源证明和受保护的 admin_order_edit_operation_v1，核对 actor_id、supplier_id 和订单范围，写入订单历史和价格变动任务，回查归属和权限。缺少受保护回执环境则拒绝落账。
* [合成 HTTP 用例](../test/admin-supplier-order-edit-http.test.ts)验证独立权限、原桌面兼容、跨域签名、换属和回执缺失。[原生 PG16 用例](../test/admin-order-edit-native.test.ts)另验受限登录下的成功改价、历史、回执、通知任务及过期版本拒绝。此轮未运行该原生用例。

## 自营订单确认打印

[签入路由原文](../audit/bargain-records-source-binding-20261027.json)第 1333–1334 行将 `GET /adminapi/order/print/:id` 标为“打印订单”，目标为 `v1.order.StoreOrder/order_print`。沿用[现行后台手工打印](../../view/admin-ts/src/api/printing.ts#L238)的订单主键、显式打印机选择与每次操作独立的 UUID。未取得旧 PHP 响应或旧浏览器请求样本。此处为有显式确认的 TS 兼容入口，现行后台继续走 POST。不会因访问链接、HEAD 或预取自动打印。

- [请求](../src/controllers/api/v1/AdminLegacyOrderPrintController.ts)必须有管理员 Bearer、同源操作上下文、`X-Printer-Id` 正整数、`X-Admin-Operation-Id` 小写 UUIDv4 和 `X-Admin-Confirmed: order-print:<订单主键>:<打印机主键>:<本次 UUID>`。不接受查询、正文或主体切换。返回 `duplicate,job_id,order_id,printer_id,status`，不含设备参数、订单号、收件人和请求键。PENDING 只表示已建任务。
- [事务](../src/services/admin/AdminLegacyOrderPrint.ts)核对平台管理员身份及 `order_receipt.manage`、`order.manage`、`print.manage`，保留超级管理员规则，拒绝事业部。数字菜单 670 不授予新权限。和现行 POST 共用请求键锁与任务表，仅选一个平台设备。相同操作者、订单、打印机与版本可重复查询该次任务状态，键冲突拒绝。只在首次创建写操作审计。提交前复核任务、版本、授权和令牌有效期。
- [范围校验](../src/services/printing/PlatformReceipt.ts)限制为已付、无退款的自营普通实物快递订单。核对商品数量和归属、拆分及门店委派记录、打印机状态、模板及配置。队列事件绑定订单、商品行和打印机行的版本。[定时派发](../src/services/order/ScheduledMaintenanceService.ts#L375)在提交后处理，消费者在只读快照内再次核对范围及版本，变更后停止该任务，需重新确认。供应商、门店及代管订单单独保留。
- [隔离回归](../test/admin-legacy-order-print-http.test.ts)用合成订单、设备、队列和模拟打印服务核对重复提交、重复消费、订单归属变化及审计后撤权。未连接外设。

## 平台代管供应商订单打印

第 2483 行对应 `GET /adminapi/supplier/order/print/:id`，原路由正文标注“打印订单”。本次依据[平台手工打印的设备归属](../src/controllers/system/PrintJobController.ts#L16)、[供应商订单配货权限与选单](admin-supplier-picking-sheet.md)和[供应商包裹归属规则](../src/services/admin/AdminSupplierTrackingScope.ts)，实现独立的平台代管入口。未取得旧 PHP 请求和响应样本。平台仍使用平台打印机，绝不代入供应商操作员或使用供应商设备。现行后台的 POST 调用保留。

- [请求](../src/controllers/api/v1/AdminLegacyOrderPrintController.ts)沿用自营打印的同源、令牌、方法、打印机与 UUID 校验。另需明确给出 `X-Order-Supplier` 供应商主键，`X-Admin-Confirmed` 为 `supplier-order-print:<供应商主键>:<订单主键>:<打印机主键>:<本次UUID>`。供应商主键只用于核对订单归属，不能改变登录主体。响应字段和状态与自营入口一致。
- [管理权限](../src/services/admin/AdminLegacyOrderPrint.ts)要求 `supplier_order_receipt.manage`、`supplier_picking_sheet.view`、`order.manage` 与 `print.manage`，保留超级管理员规则，拒绝事业部。自营打印权限与历史数字菜单均不能代替代管权限。
- [任务](../src/services/printing/ConfirmedReceiptJob.ts)校验启用供应商、订单、父单和完整商品集，限制与[供应商自用打印](supplier-api-remaining-evidence.md#供应商确认打印)相同。任务和设备归平台，审计额外记录所选供应商。派发后在只读快照复核订单归属与版本，即使商品一致转给另一个有效供应商也停止原任务。重试和回滚沿用自营打印的事务边界。
- [隔离回归](../test/admin-supplier-order-print-http.test.ts)检查专用权限、确认头、跨供应商商品、设备隔离、模拟小票内容、归属变更、幂等及后置撤权。

## 已退款订单补退抵扣积分

[第 1388、1390、2509、2511 行](../audit/legacy-route-authority.json#L9610)及[旧表单调用](../test/fixtures/php-admin-source/src/api/supplier.js#L292)证实目标为订单 ID，GET 取表单、PUT 确认。旧表单字段和授权不完整，以下为基于[实际扣款](../src/services/order/StoreOrderCreateService.ts#L3131)、[退款结算](../src/services/order/StoreOrderRefundService.ts#L739)和[抵扣返还](../src/services/order/OrderRewardService.ts#L497)的兼容约定。未开放任意调账。

| GET、PUT 路径 | 额外独立权限 |
| --- | --- |
| /adminapi/order/refund_integral/:id | order_integral_refund.manage |
| /adminapi/supplier/order/refund_integral/:id | supplier_order_integral_refund.manage |

平台管理员同时需要 order.view、refund.manage、integral_log.view。拒绝事业部、租户选择和数字菜单代授新权限。自营范围核对全部商品行。代管范围要求独立的有效供应商订单，订单、每笔售后、全部商品行及商品快照的归属必须一致。拒绝门店分配、拆单、赠品、积分商品支付和未退完的实物或款项。

- [核对服务](../src/services/order/OrderIntegralRefund.ts)要求整单已支付且全额退款、全部商品行已退完、退款申请均已成功，金额和数量合计与原单一致。余额退款逐笔核对 pay_product_refund 流水。微信与支付宝逐笔核对已成功的渠道、退款单号、原金额和退款金额。只读本地证据，不重新申请付款或退款。
- 以唯一有效的 order_integral_deduction 账单核实 use_integral。按订单编号和退款单号查已退流水，其总和必须与 back_integral 完全相等。只准补齐正差额。缺少原扣款事件、记录冲突、超过 100 笔退款、200 行商品或 512 条相关账单均拒绝。不会撤回赠分或操作现金。
- [表单与提交](../src/services/admin/AdminLegacyOrderIntegralRefund.ts)使用独立的会话签名，包含本次订单、归属、会员、退款和账单版本。GET 无参数，PUT 使用 action 和 method，取 rules 中 revision 与 integral 作为完整 JSON，限 512 字节。将 request_id 和 operation_scope 原样传到 Idempotency-Key 和 X-Refund-Operation-Scope 请求头。拒绝额外字段、过期版本或改量。
- 写事务内锁定订单、退款、商品、会员和账单，复核权限与证据。更新会员积分、订单 back_integral，插入 pay_product_integral_back 流水并记录请求摘要。回读不符整笔回滚。成功只返回 order_id、integral、bill_id、replayed。原操作者用相同请求可重取回执。换键重试仍受累计已退上限约束。
- [合成 HTTP 回归](../test/admin-legacy-order-integral-refund-http.test.ts)核对多次退款、已有部分返还、两个供应商权限边界、重复提交、撤权及审计异常回滚。未使用真实资金、提供商或生产数据，单连接测试不证明原生并发时序。

## ERP 门店目录

[旧门店源码快照](../audit/store-author-source-binding-20261026.json)中 SystemStore 第 337–339 行仅调用 erpShopList。SystemStoreServices 第 237–257 行读取页码和页长，开关关闭时返回空数组，开启时按页调用 getShopList，取 data.datas。旧服务曾缓存 60 秒，异常也可能返回空数组。没有取得逐字段的旧门店样本。当前协议沿用[连接绑定](../src/services/erp/ErpConnectionService.ts)的店铺编号和名称。

- [GET /adminapi/store/erp/shop](../src/controllers/api/v1/AdminErpShopController.ts) 只接受 page 和 limit，默认 1、20，上限 1000、50。HEAD 同权，响应禁止缓存。平台管理员须同时持有 `store.manage`、`erp.connection.manage` 和 `erp_shop.view`，超级管理员沿用平台范围。旧数字菜单不产生新权限。客户端不能指定企业、连接、门店或供应商。
- [服务](../src/services/admin/AdminErpShopDirectory.ts)在 ERP 关闭或未设开关时返回 `[]`。开启后，检查已安装的 ERP 生命周期表、权限与写入保护触发器，按平台应用及凭据指纹找到唯一未撤销的连接。只允许已授权的待绑定连接和有效连接，核实授权回调已消费、凭据状态与期限、店铺观测摘要和已有门店、供应商绑定。门店管理员可在绑定前选择店铺，查询不会创建绑定或授予履约权限。
- 在两个只读快照之间，通过[既有服务商客户端](../src/services/erp/ErpProviderPolicy.ts)向固定的门店查询地址提交 page_index 和 page_size。按远端顺序只投影 `shop_id,shop_name`，接受旧驱动的 datas 或连接客户端的 shops。返回前重新确认管理员、应用配置、关联账号和凭据版本。授权变化时丢弃结果。为避免以空列表误报成功，查询失败、重复店铺、超出页长或异常结构均明确报错。没有刷新令牌、修改库存、操作订单或写入业务数据。
- [合成 HTTP 测试](../test/admin-legacy-erp-shops-http.test.ts)使用独立内存数据库、实际 [0181 生命周期 SQL](../src/migrations/maintenance/0181_erp_connection_lifecycle.sql)、临时加密凭据和模拟网络响应，覆盖分页、权限、配置冲突、过期、停用、缺失保护、跨请求变更和零写入。[来源测试](../test/legacy-api-continuation-ledger.test.ts)核对已签入源文件及行号。未访问真实 ERP 账户，未对目标数据库执行初始化。

## 门店管理员凭据

[已签入的旧源码](../audit/store-author-source-binding-20261026.json)中，SystemStore 第 119、136 行和 SystemStoreServices 第 219 行给出表单、保存和账号选择规则。旧提交按输入的 staff_id 直接更新，未证明提交时仍为同店主管理员。新接口重新核对门店和身份。

- [GET 或 HEAD](../src/controllers/api/v1/AdminStoreAdministratorController.ts)只接受路径中的门店正整数编号。平台管理员同时需要 `store.manage` 和独立的 `store_account.manage`，保留平台超级管理员权限，拒绝事业部和数字菜单代授。只读当前营业且未删除的门店，按同店、未删除、level 为 0、is_admin 和 is_manager 均为 1 唯一选择主管理员。停用、未核销授权或身份冲突时拒绝。没有该身份时给出 staff_id 为 0 的创建表单。
- [POST](../src/services/admin/AdminStoreAdministrator.ts)限 4096 字节 UTF-8 JSON。旧字段 staff_id、account、password、true_password 之外，必须回传表单 revision 并以 admin_password 验证当前平台管理员。账号为 3 至 50 位，英文字母或数字开头，可含点、下划线和连字符。密码两次一致，至少 12 字符、最多 72 字节，与平台密码不同。bcrypt 成本为 12，在锁外计算。
- 签名绑定调用者、凭据版本、会话截止、门店和店员快照。按平台权限、ERP 范围、店员写入、门店和店员表的顺序加锁。锁内重新核对角色、版本及所有未删除店员的账号唯一性，忽略大小写和两端空格。创建时不绑定顾客，更新仅改账号和密码散列。审计与写入同事务，回读完整字段。相同表单和凭据重试只确认原回执。账号、密码和密码散列均不入审计。
- [普通店员编辑](../src/services/admin/AdminStaffAuthorService.ts)禁止转移主管理员的用户或门店，也不能恢复其停用或核销权限。现行[移动端管理](../src/services/store/StoreManagerScope.ts)以顾客 UID 识别身份。这里没有签发登录令牌、重置顾客密码或接入旧收银端会话。旧会话撤销和代登录仍需单独的身份合同。当前后台页面未发现这两个请求的调用，本批只接入 API。调用方应保留表单返回的 revision，用同一令牌提交并在重试时保持原字段。
- [HTTP 回归](../test/admin-store-administrator-http.test.ts)通过受限角色和合成数据核对表单、越权、跨店、重复提交、旧版本、凭据保密和审计失败回滚。单连接测试未模拟多个原生 PG 会话竞争。

## 门店主管理员登录

[已签入的 SystemStore](../audit/store-author-source-binding-20261026.json)第 320 至 330 行按门店 ID 选择 level 为 0、is_admin 为 1 的店员，再以空密码调用门店登录。第 216 批保留目标门店和主管理员的选择，改由主管理员在自己的商家端验证身份。旧调用方需要适配两端流程，不能凭平台令牌取得店员或顾客令牌。

1. [后台提货点列表](../../view/admin-ts/src/pages/operations/StoreCatalogAuthor.vue)在营业门店提供[确认申请](../../view/admin-ts/src/components/PrimaryStoreLogin.vue)。[GET /adminapi/store/store/login/:id](../src/controllers/api/v1/PrimaryStoreLoginController.ts)要求同源管理员 Bearer 和 X-Admin-Confirmed 值 `store-login:<门店编号>`。平台普通管理员同时需要 store.manage 与 store_login.manage。沿用平台超级管理员规则，拒绝事业部、数字菜单代授、导航、预取、HEAD、参数、正文和身份覆盖。
2. [服务](../src/services/store/PrimaryStoreLogin.ts)按门店唯一选择未删除的主管理员。门店必须营业且启用门店功能，账号需有效、全局唯一，具有主管、核销及订单权限，并绑定有效商城用户。未绑定用户的账号即使已设置密码也不能使用。仅接受现行账号格式及成本 10 至 12 的 bcrypt 密码。事务内记录申请，回读审计并复核角色与目标。审计记载申请，不代表已经登录。
3. 事务提交后在 Redis 以 NX 写入一次性校验值，期限最长 120 秒且不超过发起会话截止时间。返回 store_id、code 和 expires_at。随机码仅在页面内存展示，管理员应仅交给该店主管理员。缓存键绑定码和 UID，缓存值绑定门店、店员、版本和管理范围。缓存错误不下发登录码，申请记录保留。关闭页面清除显示，未消费的码到期失效。
4. 主管理员先用自己的商城账号登录，在[门店经营统计](../../view/uniapp-ts/src/pages/merchant/statistics.vue)输入登录码和门店密码。[商家端](../../view/uniapp-ts/src/components/merchantOrders/PrimaryStoreLogin.vue)以当前用户令牌 POST `/api/store/manager/order/login`，只发送 code 和 password。此辅助请求单独计入 TS 路由。一次性取删校验值，每码只有一次验证机会。错误用户无法消耗他人的码。密码验证前后在两个只读快照中复核当前用户、门店和主管理员，不跨密码计算持有事务。失败后须重新申请。
5. 验证成功返回 actor_uid、staff_id、store_id，商家端核对所选身份后重新读取门店上下文和统计，沿用[移动端管理权限](../src/services/store/StoreManagerScope.ts)。此流程不创建收银台会话，不增加原有用户权限，也不改变普通店员的登录方式。平台端不接触门店密码。

[HTTP 回归](../test/admin-store-login-http.test.ts)使用合成 JWT、PGlite 和一次性缓存替身。另见[后台页面](../../view/admin-ts/scripts/primary-store-login-runtime.test.cjs)与[商家端](../../view/uniapp-ts/scripts/primary-store-login-runtime.test.cjs)测试。未连接真实门店、Redis 或外部服务。

## ERP 门店目录和绑定结果的一致性

旧目录使用 `data.datas`，绑定原先只读 `data.shops`。现在[共享门店页校验](../src/services/erp/ErpShopPage.ts)只接受其中一种，限定数量、整数 ID、名称及分页标志。不能通过名称返回上游访问令牌或应用密钥。只读目录仍允许翻页，遇到授权记录不完整或读取期间变化，丢弃结果。绑定必须在同一批查询内取得且只取得所选门店，不能混合两个批次或接受未读完的结果。

[绑定测试](../test/legacy-erp-authorization-http.test.ts)在授权完成后从旧格式绑定门店，核对连接和凭据的观测摘要。失败时核对连接、凭据、审计记录均未变动。[目录测试](../test/admin-legacy-erp-shops-http.test.ts)另核对不完整授权不访问上游、授权变化不交还门店列表。
