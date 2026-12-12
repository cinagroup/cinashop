# 后台订单核销记录和商品预览

以下两个旧入口只在 `/adminapi` 挂载。动词、大小写与目标来自 [旧路由清单](../audit/legacy-route-authority.json) 的 Admin 来源行 1445 和 1342。仓库没有桌面 PHP 逐字段响应样本，参数和返回字段按下述已提交调用与同领域业务校核。现有移动后台、客服和门店各自保留原来的权限、方法与路径。

| GET 路径 | 权限 | 输入和结果 |
| --- | --- | --- |
| `/order/writeoff/records/:id` | `order.view` | `StoreOrder/writeOffRecords`。内部履约单主键，支持 `page`、`limit`、`product_type`。返回 `{count,list,time}`。 |
| `/order/writeOff/cartInfo` | `order.manage` | `StoreOrder/orderCartInfo`。只接受 `oid` 内部履约单主键。返回可核销的当前订单和 `cart_info` 商品明细。 |

两条都要求规范正整数主键，支持 HEAD，拒绝重复、未知或损坏的参数、请求体和非规范路径。响应禁止缓存。原有数字 GET 菜单仍只推导订单查看权。门店管理、商户核销订单报表 `writeoff_order.view` 和其他身份不能代替平台订单权限。请求鉴权后，在只读、可重复读、限时事务内读取前后复核平台管理员、会话、角色与所需权限。

## 记录

移动 Admin 兼容端 `POST /api/admin/order/wirteoff/records/:id` 和 `AdminMobileOrderOperationService` 对应同名方法。复用其参数解析与单条记录投影。页码默认 1，最多 10000。每页默认 10，最多 100。偏移最多 10000。按核销时间、记录主键倒序，上海时区精确到分钟。

- 缺省或 `product_type=0` 表示全部记录。返回匹配总数、本页列表和本页去重时间。普通商品和次卡可附名称前十个字符、公开图片和价格。卡密、手工虚拟等类型只保留记录标量。
- `product_type=4` 仅返回次卡。沿用移动后台的特殊响应，列表有记录时仍为 `count: 0`、`time: []`，不附商品快照。

会核对整个查询范围的记录与订单、买家、订单商品行、商品 ID、商品类型、门店或供应商关系以及核销数量。分页外存在不一致的记录也拒绝返回部分结果。已完成订单仍可查看历史，不能据此推断允许继续核销。

## 商品预览

旧客服同名 GET 和 `view/kefu-ts/src/api/kefu.ts` 使用 `oid`。移动门店的 `orderCartInfo` 同样按 `oid` 查询。`view/admin-ts/src/pages/order/OrderDetail.vue` 通过 `order.manage` 展示核销预览，现代 `POST /order/writeoff_info` 和 `AdminWriteoffPreview` 提供了管理员身份、订单号、商品主键和次数等字段依据。此旧入口不接收购买人、客户端权限、核销码或待写数量。

预览先校验订单中存储的 12 位核销码有效且未与其他可见订单重复，再以指定主键调用 `StoreOrderWriteoffService.infoByOrderId`。保留门店自提和指定配送的订单状态、付款、拆单、售后及拼团限制。仅展示普通商品及次卡，排除虚拟发货。返回界面所需的订单、脱敏电话、展示商品、数量、剩余次数和时间范围。预览不签发操作凭据，不执行核销或结算。

## 共同边界

按[现行订单详情归属合同](admin-order-legacy-detail-reads.md)排除已删除订单、支付父单、孤儿或错买家子单。普通父子单须同门店和供应商。已完成分配的平台支付父单可有不同归属的子单。购物车逐行校验买家及显式门店、供应商，全旧零归属兼容按单判断。单笔最多 200 行，每行快照 64 KiB，合计 8 MiB。显式快照身份与实际商品或订单不一致时拒绝读取。

不返回原始快照、核销码、虚拟交付内容、签名图片、操作人账号或交易流水。不可见订单返回业务状态 404，归属、输入或业务条件异常返回 400，未知 SQL 失败返回通用 500。`test/admin-legacy-order-writeoff-http.test.ts` 使用合成 PostgreSQL、真实 HTTP 路由及角色校验，覆盖跨订单错误、权限变更、核销状态、分页、脱敏和读取后数据不变。
