# 平台自营普通订单配货预览

`GET /adminapi/order/distribution_info` 见[旧路由清单第 1444 行](../audit/legacy-route-authority.json#L9862)的 `v1.order.StoreOrder/distributionInfo`。这次针对[第八批履约复核](admin-pending-fulfillment-evidence.md)留下的普通订单问题，只接入可逐单核对的自营商品预览。

## 证据和限制

[旧后台页面清单](../audit/admin-frontend-inventory-current.json#L529)中的配货辅助页在供应商目录下。[签入的后台调用](../test/fixtures/php-admin-source/src/api/supplier.js#L110)也只证明供应商同名方法使用 `ids`。未找到普通订单旧页的请求包、逐字段响应、混合主体表头或明文收件信息权限。普通入口沿用[供应商配货预览](admin-supplier-picking-sheet.md)已验证的选择格式、商品金额和脱敏结构，限一个归属。表头“平台自营”是[现有后台归属标签](../../view/admin-ts/src/pages/product/VirtualInventoryAlerts.vue#L103)，不读取商家联系人。没有为此新增页面按钮或调用第三方服务。

- 仅平台管理员，同时要求独立 `order_picking_sheet.view` 和 `order.view`。管理订单只满足查看条件。供应商专用配货授权、普通目录管理或仅复制 API URL 和动作名的数字菜单都不能赋予新权限。两个配货入口不能互相代替。
- GET 只接受一个 `ids`。传 1 至 10 个互不相同的正 int32 内部订单主键，以逗号分隔，逗号后可带空格。按原顺序返回。拒绝公开订单号、前导零、空项、其他参数、重复键、正文和非规范路径。HEAD 同权，禁止缓存。
- [只读服务](../src/services/admin/AdminLegacyOrderPickingSheet.ts)在一个限时可重复读快照内，查询前后均复核有效会话和授权。只读普通实物快递整单，要求 `type=0,product_type=0,shipping_type=1,pid=0` 且没有任何子单，买家 UID 为正，未删除，现有配送方式为空或快递。订单的供应商、门店、商户、员工、核销员和配送员 ID 均为 0。排除等待供应商分配的订单，仅接收分配标记 0 或 2，继续核实所有明细。与同类配货预览一致，不按付款状态筛选。清单显示购买商品，不表示可发数量或收款证明。
- [平台订单归属](../src/services/admin/AdminLegacyOrderReadService.ts#L33)将 `type=0,relation_id=0` 且订单门店与供应商均为 0 的商品识别为平台商品。[供应商分配服务](../src/services/order/OrderSupplierAllocationService.ts#L70)表明显式的供应商来源可能因停用而回落到平台，因此仅检查订单头不够。所有行必须符合平台归属，买家一致、拆分状态为 0、没有旧购物车引用、无店员或配送归属。快照中显式标注的商品、订单、买家及主体也要与本单相符。
- [门店履约分配](admin-fulfillment-assignment-author.md)保留零财务归属。若已安装分配账本，只读核对 `order_id` 和 `root_order_id`，有分配历史即排除，包含已撤销记录。账本不可读、有行过滤或仅余受托履约回执时拒绝。部署声明已启用分配而缺账本时也拒绝。未安装相应表且未启用分配的环境不依赖该可选扩展。此检查不授予门店履约权。
- 整批最多 200 条商品，单行快照上限 64 KiB、合计最多 8 MiB。每单校验购物车标识不重复、数量总和等于订单总件数，使用[同类商品投影](../src/services/supplier/SupplierPickingSheetReadService.ts)的零售单价、按分计算的小计、促销分段及会员节省。任意订单或商品缺失、归属矛盾、明细异常、金额不可核对或超限均整批拒绝。

[共享响应](../src/services/admin/AdminPickingSheetProjection.ts)使用 `supplier,list` 结构，订单按选择顺序给出订单号、付款信息、运费、优惠、积分、实付和商品。必需的收件人、地址、电话和留言字符串均为空。查询不加载这些订单联系列，响应不包含用户 UID、快照原文、虚拟商品凭据、交易号、核销码或结算价。没有打印任务、发货操作或库存预留。

[合成 HTTP 测试](../test/admin-order-picking-sheet-http.test.ts)对照真实平台订单详情与[配货单解码器](../../view/supplier-ts/src/utils/pickingSheet.ts)，覆盖两个独立角色、权限撤销、整批归属、可选分配账本、敏感字段、混合促销小计、上下限和业务数据不变。隔离内存 PostgreSQL 中的最小分配表仅用于验证排除行为，未替代正式安装和运行角色验证。
