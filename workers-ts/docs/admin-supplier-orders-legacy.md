# 平台后台供应商订单读取

依据 [Admin 供应商与推广员台账](../audit/admin-legacy-supplier-agent-route-parity.json) 中 `/admin/supplier/orderList/index` 的筛选缺项和权限、[路由清单](../audit/legacy-route-authority.json) 的 `v1.supplier.StoreOrder` 动作，以及已提交的 [JS 调用端](../test/fixtures/php-admin-source/src/api/supplier.js) 中 `getList`、`orderInfo`、`getOrderRecord`、`splitOrder`，在 `/adminapi` 下提供四条订单与记录 GET。另两条选择器见下文。现代管理页面和供应商自用入口维持原路径。

六条路由均需平台 `order.view`，管理权按现有规则继承，供应商目录、订单统计、账单和数字 API 菜单不产生新的订单查看权。HEAD 同权。每次请求在可重复读只读事务内重新核对管理员、有效期和权限。私有响应禁止缓存。

## 范围与输入

- `supplier/order/list` 按内部 ID 降序返回 `list,count,page,limit`，默认 20 行，上限 100 行、偏移最多 10000。仅列实际履约单，不混入拆分支付父单。可传 `supplier_id`，空或 0 表示全部正数供应商，正整数仅筛该供应商。日期接受 `time` 或 `data` 的上海自然日范围 `YYYY/MM/DD-YYYY/MM/DD`，首尾均含、最多 366 天，也可用 `start_time,end_time` 闭区间秒值，不混用。
- `type,paid,pay_type,status` 分别筛订单类型、支付标记、支付方式和业务状态。`status=1` 表示待发货，含符合退款、配送条件的部分发货订单。可传等价的 `business_status`，二者互斥。按[现有筛选规则](php-ts-supplier-order-filters-20261019.md)支持 `field_key` 配合 `real_name` 或 `order`，也可单传精确 `order_id` 或 `uid`。平台默认隐藏用户删除和系统删除订单，拒绝 `status=-4`。
- `supplier/order/info/:id` 查询内部订单主键。返回订单标量及原购物车快照中的商品、规格、数量、赠品标记等，不返回原始 JSON、虚拟卡密、交易流水号或核销码。
- `supplier/order/status/:id` 使用[平台订单记录合同](php-ts-admin-order-history-20261113.md) 的五字段时间升序数组，先验证供应商范围。仅查当前订单，验证旧分页参数后仍返回完整记录。最多 2000 条、2 MiB。
- `supplier/order/split_order/:id` 同时校验供应商、用户、门店及父单，按子单主键升序返回。同一平台分配父单下的其他供应商和门店不会出现在响应中。普通单返回自身。传入 `page,limit` 时先校验完整集合，再分页。子单及整个响应的购物车各最多 200 条。

四个带 ID 的入口也支持 `supplier_id` 约束。不能直接请求平台父单，只有完成分配且买家一致的子单才能通过主单号检索。缺失、越界、父单错属及已删除记录均拒绝。复用[拆单归属合同](supplier-split-order-reads.md)的购物车校验，单条 64 KiB、合计 8 MiB，错属或过大直接失败。

`test/admin-supplier-orders-legacy-http.test.ts` 覆盖合成 JWT、真实角色与只读 SQL、支付分配、跨供应商和门店隔离、记录顺序和错误边界。已提交材料没有平台旧响应的逐字段样本，列表保持现有平铺履约视图。批量打印、配送、退款、核销与其他写操作均另行核实。

## 快递公司和可拆分商品

旧路由清单第 2469、2471 行分别对应 `v1.supplier.StoreOrder/express` 和 `split_cart_info`。响应依据为已提交的 `view/supplier-ts/src/api/supplier.ts` 中 `getExpressList` 和 `getSplitCartInfo`、供应商履约读取服务及平台现有 `/adminapi/order/split_cart_info/:id`。平台路径使用独立的管理员会话和权限，不使用供应商令牌。

- `GET /adminapi/supplier/order/express_list` 不接受查询参数。返回全局启用且显示的公司数组，按 sort 降序、id 升序，仅含 id、code、name。超过 2048 条拒绝整次读取。查询不加载网点、账号或密钥，不发起物流查询。
- `GET /adminapi/supplier/order/split_cart_info/:id` 仅可附加上述 supplier_id 筛选。访问已分配平台付款单下的履约子单时严格检查买家及父单状态，不展开兄弟单。供应商付款父单只选自身供应商、买家和门店下唯一未完成退款的待发货子单。多个候选返回 400，没有候选、已发货或已完全退款返回空数组。平台订单、错属和已删除订单返回 404。
- 未付款、核销单、手工虚拟商品、异常退款状态和进行中的售后拒绝读取待拆分明细。先校验整个购物车集合的归属、赠品标记、快照和数量，再返回未完全拆分且仍有可拆分数量的行。响应为当前平台商品投影的数组，surplus_num 取拆分剩余件数，重复或无效的待发货快照 ID 返回 400。未返回原始商品快照或虚拟卡密。选择器不执行业务写入，发货时仍须按履约流程重新检查。
- `test/admin-supplier-fulfillment-legacy-http.test.ts` 使用合成订单和 JWT 验证两条选择器的授权边界、精确输入、承运商排序及字段、混合订单、归属和售后冲突、无写入和无外联。

第二十一批另接入[供应商本地运单](admin-legacy-order-tracking.md#平台代查供应商包裹)，需在原平台订单权限外显式授予供应商运单查看权。
