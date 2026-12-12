# 平台后台旧发票接口

依据[路由清单](../audit/legacy-route-authority.json)的 `StoreOrderInvoice` 四个动作、[发票管理合同](admin-invoice-management-contract.md)与[旧页记录](../audit/admin-legacy-user-order-route-parity-invoice-followup-20260928.json)，平台旧路径使用下列权限和业务范围。管理端当前的[调用实现](../../view/admin-ts/src/api/invoiceManagement.ts)继续使用 `/order/invoices`，处理结果、版本和请求键在新旧路径间共用。

| 方法和旧路径 | 权限 | 行为 |
| --- | --- | --- |
| GET `/adminapi/order/invoice/list` | `invoice.view` | 返回申请列表、总数、页码和页长。行内 `id` 为申请行 ID，`order_db_id` 为订单主键，`template_id` 为模板 ID。 |
| GET `/adminapi/order/invoice/chart` | `invoice.view` | 在数据库中一次计算全部匹配申请的状态统计，分页参数只做范围校验。 |
| GET `/adminapi/order/invoice_order_info/:id` | `invoice.view` | 按申请行 ID 校验付款、订单归属、有效申请唯一性和商品快照后返回订单信息。 |
| POST `/adminapi/order/invoice/set/:id` | `invoice.manage` | 仅按申请行 ID 处理开票状态，核验版本、权威净额和历史证据，原子保存结果和管理员回执。 |

`invoice.manage` 包含查看权。旧数字菜单沿用订单权限解释，普通订单权限无法读写发票。旧路径只挂载于平台 `/adminapi`。GET 和 HEAD 受相同的查看规则约束。所有响应均禁止缓存。

## 查询和统计

列表及统计均限已付款、未删除的申请，按 `start_time`、`end_time`、`field`、`keyword` 和 `status` 过滤。上海时间区间可用日期或分钟，两端精度须相同，包含结束日或结束分钟。页长默认 10，最高 100，偏移最高 10000。全字段搜索在订单号、收货姓名和电话、发票抬头、开票电话、UID 之外，也覆盖发票邮箱、地址、银行、关联会员昵称和手机号。会员字段仅在正数 UID 同时匹配申请与订单时用于搜索，禁止借游客或错属记录关联账号。关键词里的 `%` 和 `_` 按字面匹配。

统计字段对应列表的六个筛选选项，计数都是数值。每个字段对符合查询条件的所有记录独立计数，空结果各项为零。

| 字段 | 对应列表筛选 |
| --- | --- |
| `all` | 所有匹配行 |
| `pending` | `status=pending`，待开、未处理且未退款 |
| `unissued` | `status=0`，未开票，含历史处理记录 |
| `issued` | `status=1`，已开票且未退款 |
| `rejected` | `status=-1`，已拒绝 |
| `refunded` | `status=refunded`，已退款 |

`pending` 是 `unissued` 的子集，不能累加各项来推算总数。列表和统计各自使用只读可重复读事务。旧页记录证实有全量状态统计请求，但模板没有渲染统计值，已提交证据也未确定原 PHP 序列化字段名。上表记录本次使用的字段，未宣称旧客户端能逐字复用原始响应。当前页面仍明确标示本页计数。

## 处理与失败

请求限 4096 字节 UTF-8 JSON 对象。只接受 `is_invoice`、`invoice_number`、`remark`、`revision`、`request_id`。已开票须填写 8 至 20 位数字票号，其余状态清空票号。拒绝重复键、客户端金额、替代身份和目标字段。相同管理员按相同请求键重放原操作只读取既有回执，换管理员或换内容复用请求键失败。支付或退款状态异常、版本过期、缺少可核验创建基线的零金额申请均不得处理。回执写入失败会一并回滚申请和开票证据。

[隔离测试](../test/admin-invoice-legacy-http.test.ts)执行真实鉴权、旧菜单解析、查询、证据触发器和本地事务，未调用税务或支付服务。平台开票状态记录不代表税务平台上传或交付凭证。
