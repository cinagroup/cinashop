# 平台自营订单的本地快递运单

[旧管理端路由清单](../audit/legacy-route-authority.json)第 1372 行记录 `GET /adminapi/order/express/:id`，目标为 `StoreOrder/get_express`。[旧 Order 公用方法与查询物流调用](php-ts-supplier-order-tracking-20261019.md)说明按具体包裹查询，响应有 `delivery_name`、`delivery_id` 及 `result[{time,status}]`。[现有物流服务](../src/services/order/ExpressService.ts)在未配置轨迹服务时展示商家填写的运单，并明确标示数据来源。

本入口只覆盖平台自营包裹的本地分支。当前[订单详情](admin-order-legacy-detail-reads.md)返回 `id`、`order_id` 和配送字段。调用方使用内部主键 `id`，例如 `GET /adminapi/order/express/11`。不能提交公开单号、供应商身份、查询参数或请求体。旧桌面页面全部展示字段、实时渠道访问权限与拆单根聚合方式仍缺直接证据。

## 授权和包裹归属

- 仅平台 Admin 可读。中间件校验独立的 `order_tracking.view`，只读事务中复核该权限和 `order.view`，沿用既有订单管理继承与超级管理员判定。拒绝其他主体和分区账号。旧数字菜单、承运商选择器与配货单权限不自动授予运单读取权。
- 按[自营订单范围](../src/services/admin/AdminSelfOperatedOrderScope.ts)过滤，只查普通实物、未删、已付、快递且原始状态 1、2、3 的独立订单。排除拆单根、子单、已有子单的记录、供应商、门店、分销事业部、配送员、代履约及待分配记录。委派表存在时核对目标与根，撤销后也不能当作从未委派。无法确认委派目录可读性时拒绝。
- 校验全部商品行与买家、订单、商品、数量和自营快照一致。单单最多 200 行，单个快照至多 65536 字节，总量至多 8 MiB。空明细、拆分标记、其他主体、重复购物车标识、损坏或不明确的商品数据均失败。
- 使用可重复读只读事务、SQL 时限和响应前会话期限复核。GET 与 HEAD 的成功和失败响应均禁止缓存。不修改任何记录或派发任务，不调用物流提供方或访问 KV。

## 返回内容和未支持分支

单包裹返回实际单号、快递公司、快递代码、商家填写的运单号及商家发货或订单收货状态。同时提供 `order`、单个 `packages`、旧字段 `delivery_name`、`delivery_id`、`result` 和现行 `express`。沿用 `ExpressService` 的未配置分支，`trackingSource=merchant`、`trackingState=not_configured`、`lastUpdatedAt=0`。轨迹数组为空，消息明确说明仅展示商家运单。不会从订单收货状态推断承运商签收，也不把支付或发货日志作为扫描节点。

平台 `logistics_type` 通过同一事务的 `SystemConfigDao` 读取，沿用平台排序及 JSON 标量解析。只支持缺省、0、1。配置为 2 或未知值时返回 HTTP 与业务码 503，不伪装成渠道未配置。只读该选择值，不读取提供方凭据。若包裹没有真实运单、字段疑似联系方式、命中了本单的姓名、地址、手机号、核销码或支付单号，或不在自营范围，返回业务码 404。参数和损坏商品快照按既有校验返回 400。拒绝时无数据。响应不包含买家联系方式、收件地址、内部备注、商品快照、电子面单原文或付款资料。

[专项 HTTP 回归](../test/admin-legacy-order-tracking-http.test.ts)用合成 JWT、角色、内存 PostgreSQL 和真实路由，比对现有物流服务的未配置分支，检查撤权、主体边界、委派目录异常、字段脱敏、渠道开启后的拒绝、零出站和表内容一致。

## 相邻路径仍待补

- 第 1370、1432 行的 `/order/express/temp` 与 `/order/expr/temp` 指向不同目标。第三十三批已接入[按公司编码查询平台面单模板](admin-legacy-waybill-read.md)。后一动作仍待核实。`temp` 不作为包裹 ID。
- 第 1378、1380 行的 `/order/distribution/:id` 已接入[自营手填快递修订](#自营手填快递修订)。带发货通知、履约任务或外部回执的记录仍需独立处理。
- 第 1450、1451 行的同城取消表单及提交仍缺[各渠道的可取消时点、费用、理由和失败恢复](admin-city-delivery-cancellation-contract-review-20261001.md)。第 1382、1384 行已按[单一待审申请](admin-legacy-order-refusal.md)接入拒绝售后。第 1360、1362 行的核销表单仍缺目标、用户在场凭证、次数及重放处理。详情见[履约待核证据](admin-pending-fulfillment-evidence.md)。同城取消和核销表单继续待补。

## 平台代查供应商包裹

第二十一批补入[原第 2477 行](../audit/legacy-route-authority.json#L14245)的 `GET /adminapi/supplier/order/express/:id`，对应 v1.supplier.StoreOrder/get_express。沿用[平台查询供应商订单](admin-supplier-orders-legacy.md)的订单主键、履约子单归属与删除过滤，按[供应商包裹解码器](../../view/supplier-ts/src/api/orderTracking.ts)核对可显示的单包裹及旧响应字段。没有更改供应商客户端地址和供应商身份认证流程，平台旧响应未获逐字段样本。

- 平台管理员必须有单独的 `supplier_order_tracking.view` 和 `order.view`，订单管理继承查看。自营运单、供应商配货单、数字菜单均不能授予该能力。事务中再查角色及平台范围。可选唯一的正整数 supplier_id 只收窄目标，不作授权依据。拒绝其他查询、请求体和指定主体的请求头。
- [供应商范围](../src/services/admin/AdminSupplierTrackingScope.ts)只认已启用、未删的供应商及已付、未删、已发货或已收货的实物快递履约单。只取指定包裹，不按父单选择或拼接兄弟单。父单须未删、已付、同一买家，属于同供应商同店，或为已完成供应商分配的平台支付父单。排除门店、员工、配送员、事业部和有委派记录的订单或父单。
- 每条商品明细须有当前供应商归属。原列表可展示的无归属历史行不能单独证明包裹归属。复核整单数量、买家、购物车标识及商品快照，不使用商品或收货信息补全运单。空集合、错属、超限及损坏的记录均失败。查询和运单返回使用与自营一致的只读快照和本地渠道规则。
- [合成联测](../test/admin-legacy-supplier-tracking-http.test.ts)用平台订单详情作为输入，编译现行供应商解码器检查包裹一致性。替换同一支付父单下的订单号会被拒绝。另测权限撤销、越界主体、未完成分配、已删除供应商、明细混属、委派、渠道不可用、无写入和零外发。电子面单模板和实时查询仍未开放。

## 自营手填快递修订

第 1378、1380 行分别为 GET 和 PUT `/adminapi/order/distribution/:id`。[已提交的旧管理端 order.js](../audit/delivery-author-source-binding-20261026.json)第 229 行以订单主键打开配送信息表单，第 591 行另以 distribution_info 打印配货单。采用[已发货包裹修订的四个字段](php-ts-supplier-order-distribution-20261019.md)，平台独立核权、签名及审计。没有原管理员表单的完整字段样例，客户端须按实际返回的规则提交。

- 需平台 order_distribution.manage、order.manage 和 order_tracking.view。旧数字菜单不能单独授权。GET 在只读一致快照内返回当前订单号、相对 action、PUT 和四条 rules。提交 expected_revision、目录内的 delivery_name、delivery_id、空 fictitious_content。拒绝重复字段、查询、额外主体、公司代码、联系方式、虚拟内容和通道切换。快递代码从唯一启用的公司目录读取。
- 只处理符合[自营归属](../src/services/admin/AdminSelfOperatedOrderScope.ts)的已付、待收货、独立实物快递单。买家、明细归属、数量、分配标记与本地查询渠道都须成立。拒绝拆单、代履约、任一售后或退款支付行、ERP、面单、第三方配送、已有发货通知或专用履约回执。包括发货时写入 isStockUp 的现代订单。缺失必须的渠道表、受行策略约束或无法读取时关闭入口。历史数据不能排除系统之外的通知，本入口不补发、不撤回。
- [写事务](../src/services/admin/AdminLegacyOrderDistribution.ts)复核身份，使用订单结算锁、订单行锁及辅助表短时共享锁。共享锁使用 NOWAIT，争用时整笔拒绝。版本覆盖操作人、会话、订单、商品明细和公司目录。只改三个快递字段，回读检查其余列、渠道、目录、审计和权限。订单轨迹只记修订动作，管理员日志记订单、公司及轨迹编号。成功返回 id、changed 和新 revision。同一版本无变化时不写入，旧版本提交须重新打开。
- [合成 HTTP 用例](../test/admin-legacy-order-distribution-http.test.ts)将表单提交结果经原 express 接口回读。覆盖篡改与撤权、面单、分配、通知及外部回执冲突、无效目录、缺表、整单及两份日志回滚。没有调用物流或支付，也未修改首次发货流程。

## 平台修订供应商手填快递

[旧管理端供应商调用](../test/fixtures/php-admin-source/src/api/supplier.js#L303)按订单编号打开表单。[路由清单第 2523、2525 行](../audit/legacy-route-authority.json#L14443)把 GET 和 PUT `/adminapi/supplier/order/distribution/:id` 分别映射到配送表单和提交。仅限平台管理员。供应商自身 `/supplierapi/order/distribution/:id` 的权限、签名、处理器和可编辑范围保持原状。

- 与上一节同样的四字段合同，另需独立的 supplier_order_distribution.manage、supplier_order_tracking.view 和 order.manage。自营入口的权限不可替代。服务端按具体订单定位供应商，表单返回 supplier_id，拒绝提交时选择或覆盖供应商。版本签名包括入口范围、订单、供应商编号和目录行版本。
- 只允许独立、原始状态 1 的普通实物手填单。沿用[供应商运单归属校验](../src/services/admin/AdminSupplierTrackingScope.ts)，写入时要求每行都是 type=2，有明确同一供应商关联且没有拆单来源。供应商必须启用、未删除且名称非空，写事务内锁定目录行。原有可读的历史无归属行与拆单包裹无法通过此表单修改。
- 沿用自营的渠道、通知、订单结算锁、权限及双审计检查，平台日志区分路径、类型并增加供应商编号。[联测](../test/admin-legacy-order-distribution-http.test.ts)验证经平台供应商查询接口回读、目录变更、事中停用、历史商品归属不明、双入口隔离和跨主体拒绝。
