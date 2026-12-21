# 平台后台订单详情、拆单历史和可拆商品

[旧路由清单](../audit/legacy-route-authority.json) 的 `StoreOrder/order_info`、`split_order`、`split_cart_info` 对应下列三个桌面 Admin GET。依据[平台订单代际合同](admin-order-generations.md)、`AdminOrderReadService`、现有移动 Admin `AdminMobileOrderReadService.splitCartInfo` 及共用的 `SupplierFulfillmentService` 校核订单、子单和购物车的关系。

三条均要求 `order.view`，沿用原数字菜单的订单查看权。GET 与 HEAD 统一私有缓存控制、规范正整数内部主键和快照内管理员权限复核。仅挂载于 `/adminapi`。现代页面 `view/admin-ts/src/api/order.ts` 按公开订单号访问的详情和 `/api/admin/order/split_cart_info/:id` 的现有移动入口都保持原调用。

| GET 路径 | 输入和响应 |
| --- | --- |
| `order/info/:id` | 仅接收路径主键。返回订单标量、`cart_info` 原商品明细和 `split_order` 子单摘要。数字公开订单号不会覆盖同号主键 |
| `order/split_order/:id` | 支付父单展开可见子单，按 ID 升序附各单 `cart_info`。指定普通单或子单只返回该单。可选 `page,limit` 在完整校验后分页，不传则返回完整数组 |
| `order/split_cart_info/:id` | 仅接收路径主键。读取当前订单可拆分的正数剩余商品。父单只在同供应商和门店内定位待发货子单，多个候选要求先核对，无候选或已完成返回空数组 |

所有读取排除用户删除、系统删除、孤儿或错买家子单。普通父子单需同供应商和门店。只有已完成分配的平台父单可以关联不同供应商的子单。父单原始商品不会自动当成可发余量。查询明细前核对购物车所属买家及显式门店或供应商。全旧零归属兼容按单判断。平台分配父单只允许与可见子单匹配的额外归属。

每次请求在独立的可重复读只读事务中执行。子单和购物车最多各 200 行，单条商品快照上限 64 KiB，快照合计上限 8 MiB，越界或损坏明确失败。投影商品名称、图片、规格、件数、赠品与可拆余量，不直接返回原始 JSON、虚拟卡密、核销码、交易流水号或 IP。

可拆商品读取会拒绝未支付、核销、人工虚拟商品、售后冲突、异常数量及重复购物车标识。返回的是当前可见余量，不签发配送凭证，不触发发货、支付、电子面单或外部请求。实际发货仍由写入流程重新审核全部资格。

`test/admin-legacy-order-read-http.test.ts` 使用合成身份和内存 PostgreSQL 跑真实权限、SQL、商品归属、父子单隔离和失败边界。仓库没有三个桌面旧响应的逐字段快照，字段依据已提交的业务合同和现有同类读取实现，未复刻未经证实的关联数据。

## 快递公司选择器

`GET /adminapi/order/express_list` 的旧目标为 `v1.order.StoreOrder/express`。与[平台供应商订单](admin-supplier-orders-legacy.md)的同名方法共用全局承运商目录和订单权限快照。平台履约写入使用配送名称，旧选择器返回 `id, code, name` 数组，只包含启用并展示的公司，不按用户或订单分页。拒绝筛选参数和超过 2048 行的结果。`/adminapi/order/kuaidi_coms` 已另按[商家寄件业务类型](admin-legacy-merchant-shipment.md)接入。没有调用运单、打印或物流提供方。两个入口的真实路由及 SQL 验证在 `test/admin-supplier-fulfillment-legacy-http.test.ts`。
