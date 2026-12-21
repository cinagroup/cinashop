# 平台删除已取消订单

[旧自营订单](../audit/legacy-route-authority.json#L9646)、[自营批量别名](../audit/legacy-route-authority.json#L9844)和[平台代管供应商订单](../audit/legacy-route-authority.json#L14407)分别映射到 `StoreOrder/del` 与 `del_orders`。[已签入的安装库](../audit/pc-base-author-source-binding-20261028.json)中 `public/install/crmeb.sql` 第 2371、2372 行分别将 `is_del` 和 `is_system_del` 标为用户和平台是否删除。第 8809、8810、9305 行的 225、226、893 号菜单分别对应自营单条及两条批量路径。旧 PHP 方法的状态准入、请求体和批处理回执仍缺原文。这里按现行取消流程和平台标志实现，调用方须适配确认与重试协议。

## 操作流程

[平台入口](../src/controllers/api/v1/AdminLegacyOrderDeletionController.ts)只处理已取消的独立普通实物快递订单。所有路径均相对于 `/adminapi/`。

| 操作 | 自营 | 平台代管供应商 |
| --- | --- | --- |
| 取得删除版本 | GET `order/info/:id?action=delete` | GET `supplier/order/info/:id?action=delete` |
| 单条删除 | DELETE `order/del/:id` | DELETE `supplier/order/del/:id` |
| 批量删除 | POST `order/dels` 或 `order/batch/del_orders` | POST `supplier/order/dels` |
| 专用权限 | `order_delete.manage` | `supplier_order_delete.manage` |

1. 使用订单内部正整数主键，按需逐条核对。预览和提交均要求平台管理员。普通管理员除表中专用权限外还要有 `order.manage`。旧数字菜单不授予专用权限。普通详情仍不显示已删除记录。只读确认仅返回 `id,method,action,supplier_id,cancelled_at,version`，未提供地址、姓名、买家编号、订单号或商品快照。
2. 写入带小写 UUIDv4 的 `Idempotency-Key`。单条无正文，`If-Match` 为加双引号的预览版本。批量仅接收最多 4096 字节 UTF-8 JSON 对象 `{"orders":[{"id":11,"version":"…"}]}`，每次 1 至 20 个不同主键，每项都要提交完整版本。不支持全选、筛选或混合商家。
3. 事务成功后返回 `ids,count,request_id,replayed`，按编号升序。两条自营批量路径共用同一操作。管理员、会话、方法、范围、目标及版本均受回执约束。相同请求在审计仍存在且状态未变时可以重放。命令冲突或旧版返回 409。首次请求中不存在或越界的目标返回 404。任何一项失败均回滚。原库包含批量删除队列类型，本次使用有上限的同步事务，未写旧队列或模拟异步进度。

## 保留范围

- [创建流程](../src/services/order/StoreOrderCreateService.ts#L2721)和[取消流程](../src/services/order/StoreOrderCreateService.ts#L606)将单一供应商与混合分配订单区分，取消时设置 `is_del=1,status=-2` 并在同一事务中[写入取消记录](../src/services/order/StoreOrderCreateService.ts#L875)。[删除服务](../src/services/admin/AdminLegacyOrderDeletion.ts)必须核实创建、取消和可选的买家删除事件及顺序，不从单一标志推断已完成补偿。
- 限未支付、未分配、无父子单、无门店或事业部委派且商品归属可核实的订单。复用[取消明细校验](../src/services/order/UnpaidOrderCancellationEvidence.ts)，逐行核对购物车编号、商品数量、退款预占、拆分、积分快照、商品类型及[自营](../src/services/admin/AdminSelfOperatedOrderScope.ts)或[供应商身份](../src/services/admin/AdminSupplierTrackingScope.ts)。代管还要求供应商有效且同一批只属于一家。
- 拒绝支付回调或对账、发票、核销、退款、履约分支、运单、同城配送或订单事件等关联。缺少必需表、无读取权或行级策略遮蔽时拒绝。写入按编号取得结算锁，锁定订单、支付证据边界、明细和历史，核对签名并在审计写入后复查行、关联、权限和会话。只将 `is_system_del` 从 0 改为 1。保留订单、历史、库存补偿结果及全部财务数据。审计记内部编号的 36 进制表示、请求键和摘要。
- 平台标志也会影响按它过滤的[供应商读取](../src/services/supplier/SupplierOrderTrackingService.ts#L82)。供应商账号自身的 `/supplierapi/order/del/:id` 和 `/supplierapi/order/dels` 由[本店列表删除](supplier-api-remaining-evidence.md#本店取消订单删除)单独授权，不从这里获得权限。[按主键查询的历史](../src/services/admin/AdminOrderHistoryService.ts#L85)仍可独立读取。已付、已退款、拆分、活动及缺少来源记录的旧单尚无充分的平台删除依据。

[隔离 HTTP 测试](../test/admin-legacy-order-deletion-http.test.ts)覆盖真实路由、登录、权限、确认、版本、批量回滚、迟到付款证据和后置篡改。另调用实际取消服务释放库存和购物车，平台删除后核对原库存、购物车与历史接口。使用合成 PGlite，未证明原生 PG16 多连接调度，未调用支付或物流服务。
