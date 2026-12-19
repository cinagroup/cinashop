# 平台后台供应商发票与售后读取

[旧路由清单](../audit/legacy-route-authority.json)中第 2538、2540、2544 行复用平台的 `v1.order.StoreOrderInvoice`，第 2556、2566 行使用 `v1.supplier.RefundOrder`。供应商订单范围依据[平台订单读取](admin-supplier-orders-legacy.md)、[供应商拆单合同](supplier-split-order-reads.md)和 [SupplierProactiveRefundService](../src/services/supplier/SupplierProactiveRefundService.ts) 的整单数量检查。以下五项只服务于平台后台。

| GET 路径 | 所需权限 | 标识与结果 |
| --- | --- | --- |
| `/adminapi/supplier/order/invoice/list` | `invoice.view` | 分页申请摘要，区分申请行 `id`、订单主键 `order_db_id`、公开订单号 `order_number` 和模板 `template_id` |
| `/adminapi/supplier/order/invoice/chart` | `invoice.view` | 同条件的全量状态统计 |
| `/adminapi/supplier/order/invoice_order_info/:id` | `invoice.view` | 按发票申请行 ID 读取这一张订单及其商品 |
| `/adminapi/supplier/refund/list` | `refund.view` | 分页售后摘要，区分申请行 `id`、售后单号 `refund_order_id`、订单主键 `store_order_id` 和订单号 `order_id` |
| `/adminapi/supplier/refund/detail/:id` | `refund.view` | 按售后申请行 ID 读取申请、退回说明和商品证据 |

对应管理权限继承查看权限。普通订单权限、供应商目录和账单权限均不能代替财务权限。数字菜单继续按原规则解析，新增 URL 不授予财务权限。每个请求经平台 JWT 鉴权，在同一可重复读只读事务中于查询前后再次核对管理员、会话和权限。HEAD 同权，响应禁止缓存。拒绝正文、重复键、无效编码、非规范 ID 和未声明的查询字段。

## 共同范围

`supplier_id` 仅缩小平台查询范围，缺省、空值或 0 表示全部正数供应商。传正整数只查指定供应商。两类详情只允许这一项查询参数。范围在计数、排序和分页之前生效。详情越界与不存在均返回相同的业务 404。

只读取已付款、未删除的实际履约单。拆单必须有同买家、同支付方式、已付款且未删除的支付主单。主单须与子单同供应商和门店，或为已完成分配且供应商和门店均为 0 的平台主单。不能以主单代替子单。跨供应商兄弟单各自独立归属。

订单要求 1 至 200 条商品行，买家一致、赠品标识有效、每行数量为正且合计等于订单总件数。单条快照 1 字节至 64 KiB，合计上限 512 KiB。行归属沿用供应商读取合同，显式关联的每行必须归属于这一供应商。旧的 type 和 relation_id 均为 0 的记录只允许整单一致时使用。上述证据不齐时从列表和统计排除，不能按 ID 绕过。

## 发票

沿用[平台发票读取合同](admin-invoice-legacy-routes.md)的搜索、日期、分页、状态及统计口径。额外要求申请已付、未删除、类别为 order、买家与履约单相同，且本单与其支付父单合计只有这一条有效申请。列表不携带银行、开户账号、联系方式和处理版本。订单弹窗保留现有游客保护、会员关联检查、商品快照解析和字段投影。只返回命中的履约单，拒绝借模板或订单主键回退查找。

## 售后

[旧调用](../test/fixtures/php-admin-source/src/api/supplier.js)的 `orderRefundList` 和 `getRefundDataInfo` 证实路径及调用形式。[页面台账](../audit/admin-legacy-supplier-agent-route-parity.json)记录供应商、日期、状态和订单筛选。售后行 ID 及申请商品结构依据[现用调用端](../../view/supplier-ts/src/api/supplier.ts)、[供应商售后服务](../src/services/supplier/SupplierAfterSaleService.ts)和[申请商品核验](php-ts-supplier-refund-application-review-20261019.md)。

- 申请必须未取消、未删除，与履约单的买家、供应商、门店完全一致。返回 `supplier_id`，仅从未删除的供应商目录补充名称。目录缺失或已删除时名称为 null。
- 按售后 ID 降序返回 `list,count,page,limit`。默认 20 行，最多 100 行，偏移不超过 10000。支持 `refund_type` 或 `status` 0 至 6、`apply_type` 1 至 4、精确 `refund_reason`。按 `order_id` 或 `keyword` 在售后单号和订单号中按字面搜索，最多 64 字符。申请日期 `time` 或 `data` 沿用供应商订单上海自然日 `YYYY/MM/DD-YYYY/MM/DD`，最多 366 天。每组别名互斥。
- 详情的 `application_review` 校验本次申请的商品、规格、数量等。失效证据标为 unavailable，已实体拆单的完成记录只按 `refundHistory` 的受保护归档还原。禁止用当前剩余订单明细补写历史。响应不含原始快照、收件人、附件密钥、支付渠道回执或供应商联系方式。

已提交材料未提供这些 PHP 页面逐字段的原始响应，以上为本次明确的兼容读取字段。上述读取本身不负责写入。第八十一批的平台发票处理单列在下文，供应商自用开票、退款审批、外部签发和支付不在本合同范围内。

[专项测试](../test/admin-supplier-finance-legacy-http.test.ts)使用合成 JWT、真实 HTTP 路由与隔离内存 PostgreSQL，覆盖入口后撤权、混合主单、错属兄弟单、缺失商品、重复发票、统计与分页、售后历史证据、无业务写入和无外联。

## 平台代处理发票

第八十一批接入[源行 2542](../audit/legacy-route-authority.json)的 `POST /adminapi/supplier/order/invoice/set/:id`。操作对象为申请行，按[后台发票处理](admin-invoice-legacy-routes.md)记录开票结果，不向外部税务或支付系统发出请求。下述为兼容调用约定，未找到原页面逐字段的提交样本。

1. 平台管理员调用 `GET /adminapi/supplier/order/invoice_order_info/:id?supplier_id=7`。总平台范围、实时具有 `invoice.manage` 和独立 `supplier_invoice.manage` 的管理员或平台超级管理员才可获得 `data.processing`。数字菜单和原发票管理权限不能代授新增动作。省略供应商选择、历史商品无明确归属或金额证据不全时不提供动作，保留原有查询权限和字段。列表不提供版本。
2. 根据 `processing.action` 和 `method` 发送最多 4096 字节的 UTF-8 JSON。携带数字 `supplier_id`、`revision`、新 UUID `request_id`、数字 `is_invoice`（-1、0 或 1）、`invoice_number`（已开票为 8 至 20 位数字，其他状态为空）和 `remark`。同次重试保留全部原字段。拒绝查询串、覆盖身份或方法的请求头、重复键及金额等其他字段。
3. [版本签名](../src/services/admin/AdminSupplierInvoiceGuard.ts)绑定管理员与会话、供应商、实物履约单、拆单主单、每条商品和发票。仅支持注册买家、供应商启用、明确归属且商品快照一致的普通快递单。混合支付主单本身、门店、事业部、退款中或申请重复等情形不开放操作。
4. [写事务](../src/services/admin/AdminInvoiceService.ts)复用全局请求锁、主子单结算锁、商品与申请锁、金额核对和发票历史采集。请求摘要区分供应商及普通发票操作。写后复核申请、归属、回执和权限，异常回滚。成功及同请求重放仅返回 `id,order_db_id,supplier_id,request_id,receipt_is_invoice,committed,idempotent`，不返回通用处理版本、银行及联系字段。回执表示该次提交结果，当前状态需重新读取。重试也要校验当前权限与归属。

[合成 HTTP 回归](../test/admin-supplier-invoice-process-http.test.ts)使用隔离数据库和禁用外联的真实路由。供应商自己的 `/supplierapi` 不使用这个平台动作。
