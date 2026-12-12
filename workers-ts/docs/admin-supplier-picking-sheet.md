# 供应商配货单的后台预览

`GET /adminapi/supplier/order/distribution_info` 对应[旧清单](../audit/legacy-route-authority.json)第 2548 行 `v1.supplier.StoreOrder/distributionInfo`。[旧平台调用](../test/fixtures/php-admin-source/src/api/supplier.js#L110)通过 `ids` 请求打印数据。[供应商端调用](../../view/supplier-ts/src/api/supplier.ts#L1329)、[配货单解码器](../../view/supplier-ts/src/utils/pickingSheet.ts)及[原读取服务](../src/services/supplier/SupplierPickingSheetReadService.ts)确定选择格式、返回顺序和零售金额含义。平台的旧响应缺逐字段样本，此处提供可核对的商品和金额预览。没有启动打印、发货或面单任务，也不接管已有供应商页面。

## 权限和选择

- 只接受平台管理员，要求 `supplier_picking_sheet.view` 和 `order.view`。原订单管理权只能满足查看条件。供应商 JWT、目录管理、数字菜单的复制路径或同名标记不授予新增权限。HEAD 同权，禁止缓存。
- GET 仅接受一个 `ids`，值为 1 至 10 个互不相同的正 int32 内部订单主键，以逗号分隔。逗号后允许空格。拒绝前导零、空项、重复键、其他查询项、请求体、非规范路径及无效编码。
- 在限时、只读、可重复读事务内，读取前后核对平台管理员、登录状态和两项授权。按[平台订单合同](admin-supplier-orders-legacy.md)排除用户及系统删除、普通平台订单、拆分父单、跨买家及错误父子归属。已完成分配的平台支付父单只核对归属，不能借它取其他供应商的子单。请求中的订单须全部属于同一未删除供应商，结果按请求顺序返回。一项缺失、错属或混选即整批 404。允许未支付记录，预览不授予发货资格。
- [商品归属及大小校验](../src/services/supplier/SupplierReadSupport.ts)统一检查整批数据，累计最多 200 行、每行快照不超过 64 KiB，总计最多 8 MiB。逐单校验买家、供应商、数量总和、赠品标记和快照显式标识，仅整单均为旧零归属时兼容。缺商品、买家不符、无有效零售价格、快照损坏、超限或错误合计均整批拒绝。

## 数据

`supplier.name` 提供供应商名称。`list` 含主键、订单号、付款时间和类型、运费、优惠、会员节省、积分与抵扣、实付和 `items`。商品名称和规格取历史快照，数量取实际 SQL 行。按分精确计算单价、小计和会员节省，混合促销按原分配段核对。禁止以结算价代替零售价。原数据结构必需的电话、地址、收件人和留言等字符串留空。SQL 不查询这些订单和供应商联系列。响应不含原始快照、卡密、支付流水或用户 UID。

[隔离 HTTP 测试](../test/admin-supplier-picking-sheet-http.test.ts)通过实际解码器校验批次及混合促销小计，并覆盖权限撤销、同一支付单下不同供应商、归属错配、缺失及超限明细、敏感字段、订单原状及无网络调用。测试使用合成账号和内存 PostgreSQL。
