# 管理员订单和售后备注

本批补齐[第八批履约复核](admin-pending-fulfillment-evidence.md)中三项允许安全写入的范围。仅平台管理员可用，供应商登录令牌不能用于代管入口。两项售后都以申请主键定位，订单以订单主键定位，均为正 int32。不会按订单号、售后号、原始订单或兄弟单号重试查询。

| 旧路由清单中的 PUT 入口 | 事务内权限 | 可写目标及获取原值的渠道 |
| --- | --- | --- |
| [2358](../audit/legacy-route-authority.json#L13795) `/adminapi/refund/remark/:id` | `refund.manage` | 平台自营订单的未取消申请。管理端 `GET /api/admin/refund_order/list` 或 `/api/admin/refund_order/detail/:uni` 的 [remark](../src/services/kefu/KefuOrderService.ts#L346) |
| [2487](../audit/legacy-route-authority.json#L14290) `/adminapi/supplier/order/remark/:id` | `order.manage` | 明确归属正供应商的订单。[GET /adminapi/supplier/order/info/:id](../src/services/admin/AdminLegacySupplierOrderService.ts#L90) 的 [remark](../src/services/admin/AdminLegacyOrderReadSupport.ts#L26) |
| [2560](../audit/legacy-route-authority.json#L14569) `/adminapi/supplier/refund/remark/:id` | `refund.manage` | 明确归属正供应商的未取消申请。[GET /adminapi/supplier/refund/detail/:id](../src/services/admin/AdminLegacySupplierRefundReadService.ts#L68) 的 [remark](../src/services/admin/AdminLegacySupplierRefundReadService.ts#L19) |

普通桌面 [GET /adminapi/refund/detail/:id](../src/controllers/api/v1/AdminCrudController.ts#L1004) 核实了申请主键，但其[详情投影](../src/services/admin/AdminRefundReadService.ts#L85)没有提供备注。读取移动管理端[列表或详情](../src/services/admin/AdminMobileRefundService.ts#L245)后必须核对申请 `id`、原单 `store_order_id` 及主体，尤其是数字售后号可能命中另外一行。拿不到同一对象的原值时，不能用空串猜测或无条件覆盖。不得把买家留言 `mark`、退款说明、拒绝原因或订单备注当作申请备注。

## 输入和版本

只接收规范无查询串路径与 8 KiB 内 UTF-8 JSON 对象。只允许非空字符串 `remark` 和可选字符串 `expected_remark`。禁止重复键、控制字符（允许换行、回车、制表）、未配对代理码位、纯空白、变更作用域或指定操作人。售后新值按[平台移动服务](../src/services/admin/AdminMobileRefundService.ts#L147)去两端空白，最多 255 个 UTF-16 码元。订单按[现有平台主键 PUT](php-ts-admin-legacy-order-remarks-20261113.md)保留两端空白，最多 512 个 Unicode 码点，单独的 `"0"` 无效。本批不提供清空、恢复或给已删记录加注的能力。

第一次给空备注加注可沿用 `{"remark":"已核对商品"}`。修改非空值须提交原文，例如 `{"remark":"已核对清单","expected_remark":"已核对商品"}`。原文精确比较，不裁剪、不做 Unicode 归一化。参照[现有流水备注](../src/services/admin/AdminSupplierCapitalScreenService.ts#L221)的比较写入方式，在目标行锁内核对并在 UPDATE 条件中绑定原值。期望值不符时返回业务码 409，既有内容不会出现在冲突信息中。同一对象已是目标值则成功且无重复审计，即使重复提交的是同一笔修改前的原文。若期间发生了不同修改，过时的请求会因原值不匹配而失败。这里使用内容比较，没有独立的操作回执号或单调版本，不能识别期间曾被改过又改回相同值的历史。

成功返回 `status=200, data=null`。失败不返回业务数据，禁止缓存。明确的同名调用证据来自[订单页面](../../view/supplier-ts/src/pages/Orders.vue#L403)、[售后页面](../../view/supplier-ts/src/pages/Refunds.vue#L212)、[订单客户端](../../view/supplier-ts/src/api/supplier.ts#L1364)和[售后客户端](../../view/supplier-ts/src/api/supplier.ts#L1453)。这些调用以行主键和 `{remark}` 写入，期望空回执。[供应商订单](../src/services/supplier/SupplierService.ts#L611)、[供应商售后](../src/services/supplier/SupplierAfterSaleService.ts#L273)和[客服售后](../src/services/kefu/KefuOrderManagementService.ts#L432)也按行主键写同一字段。没有在签入材料中找到三项旧桌面请求的完整样本。上述输入取自同名调用、现有平台主键详情、平台写入器和数据列，原值条件及更窄的写域是本次安全限制。移动端按售后号 POST 的定位方式、租户服务的授权和清空规则均保持原样。此次没有修改客户端。

## 锁定范围与失败处理

[写服务](../src/services/admin/AdminLegacyRemarkService.ts)通过[平台写事务](../src/services/admin/AdminAuthorityWriteService.ts)取得权限表屏障，在业务操作前后核对令牌、管理员和实时角色。先对商品表取得 SHARE NOWAIT，避免仅锁已有行而漏掉新商品。申请和目标订单使用 FOR UPDATE NOWAIT，供应商和拆单父行使用 FOR SHARE NOWAIT。行锁或权限锁冲突返回 409，语句超时返回 503。该商品表锁可能与其他订单的商品写入冲突。

- 售后先核未删、未取消的申请，再核已付原单，双方买家、门店和供应商必须逐一一致。平台售后沿用[自营配货定义](admin-order-picking-sheet.md)及[共同过滤器](../src/services/admin/AdminSelfOperatedOrderScope.ts)，只允许无子单、未分配门店履约的自营实物快递整单。账本存在但无法核对时拒绝。
- 代管写入限定有未删除供应商记录、无门店归属、无下级订单、分配状态为 0 或 2 的订单。拆单只操作指定子行，父行必须未删、同一买家，且同属供应商或为已完成分配的混合付款根。代管售后还应用[供应商财务读取条件](../src/services/admin/AdminSupplierFinanceScope.ts)，要求父行支付和渠道相符。单独给供应商订单加注不要求已支付。
- 全部订单要求未删、买家有效、商品齐全，逐条校验买家、数量、唯一购物车标识、赠品标志、商品和归属，数量和必须与订单一致。最多 200 条，每个快照 64 KiB，合计 8 MiB，代管售后的合计上限为 512 KiB。代管商品仅接受类型 0 或 2 且明确指向该供应商的行。读取可接受的全 0 历史归属在写入时不足为据。
- 只更新目标行的 `remark`，并给关联订单增加一条 `admin_order_remark` 或 `admin_refund_remark` 审计。消息仅含平台操作者和动作。立即执行延期约束后再次核对目标行、父行、明细摘要、审计和权限，缺失或异常则整体回滚。不触发退款、支付、发货、外部网络或状态推进，原有[售后退役入口](admin-refund-legacy-retirement.md)不变。

[隔离合成 HTTP 测试](../test/admin-legacy-remarks-http.test.ts)使用实际 Hono、JWT、角色和内存 PostgreSQL。覆盖路径、复制菜单、跨域、数字编号撞主键、读取原文、同值重放、并发提交、撤权、受保护列的 UPDATE OF 触发器、模拟锁冲突、延期修改父单、订单、申请、明细和审计时回滚。两个 HTTP 请求在单连接 PGlite 中由驱动串行执行，锁错误用 SQLSTATE 55P03 验证响应和回滚。未验证原生 PG16 独立连接锁竞争、运行角色授权或外部服务。
