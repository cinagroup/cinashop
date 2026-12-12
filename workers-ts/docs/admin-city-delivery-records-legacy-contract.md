# 同城配送旧记录查询

[旧清单](../audit/legacy-route-authority.json)中 `line` 1448 和 1449 指向 `StoreDeliveryOrder/index` 与 `StoreDeliveryOrder/detail`。以下两个旧入口沿用[同城配送记录合同](admin-city-delivery-records.md)与[管理客户端](../../view/admin-ts/src/api/cityDeliveryRecords.ts)的有界查询和响应。现有页面继续使用现代路径。

| 旧 GET 路径 | 现代 GET 路径 | 成功数据 |
| --- | --- | --- |
| `/adminapi/order/delivery_order/list` | `/adminapi/city_delivery/records` | `items,total,page,limit` |
| `/adminapi/order/delivery_order/info/:id` | `/adminapi/city_delivery/records/:id` | `record,metadata` |

- 两个 GET 及对应的 HEAD 只接受既有 `city_delivery_record.view` 权限，保留已核验的同城配送记录页面菜单授权。原始数字 API 菜单按原有订单域解释，普通订单、门店或同城设置权限不授予上述读取。未增加旧路径的 `/api/admin` 别名。
- 列表支持 `page,limit,keyword,station_type,status,store_id,date_from,date_to`，拒绝重复、未知或格式错误的参数。分页上限 100，偏移上限 100000。状态 1 保留历史歧义，未知状态可检索。起止时间为成对、包含边界的 Unix 秒。详情 ID 是发单尝试的正整数记录 ID，最大 2147483647，拒绝附加参数。
- 每次读取在独立的可重复读、只读事务中执行。原订单号仅在原单 ID、用户和归属可信时展示或参与检索。门店和供应商的相同 ID 不得混用。详情额外返回收件人快照，取货码、坐标和银行字段不返回。响应使用 `private, no-store`。错误输入返回业务码 400，无权限为 400011，未找到详情沿用 HTTP 404 与业务码 404。
- [隔离 HTTP 测试](../test/admin-city-delivery-records-legacy-http.test.ts)使用真实 JWT、PGlite 查询和事务状态检查，比对旧路径与现代路径，验证数字角色、越权、历史订单遮罩、关键词、投影、无业务写入和无网络调用。原生 PG16 受限角色及并发证明仍由原有独立套件负责。
- 旧接口原始请求包和逐字段响应尚无独立证据。这里读取本地快照，不向配送平台实时查单。取消表单、取消、删除、外部费用及原订单恢复保持未开放，[取消合同缺项](admin-city-delivery-cancellation-contract-review-20261001.md)仍需单独核实。
