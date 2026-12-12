# 平台供应商订单统计、资金流水旧路径

本轮仅在 `/adminapi` 增加下列路径。旧路由清单见 `audit/legacy-route-authority.json`，调用端路径及方法见已提交的 JS 夹具 `test/fixtures/php-admin-source/src/api/supplier.js`。筛选及响应使用[订单统计合同](admin-supplier-order-statistics-contract.md)与[资金流水合同](admin-supplier-capital-contract.md)中已核对的口径。现代页面继续由 `view/admin-ts/src/api/supplierOrderStatistics.ts`、`supplierCapital.ts` 访问各自专用接口。旧路径与现代页面共用服务，旧图表字段的逐字序列化没有独立快照。

| 方法与路径 | 权限 | 结果与限制 |
| --- | --- | --- |
| GET `supplier/home/header` | `supplier_order_statistics.view` | 统计已付未退款订单，含拆分父单。退款用退款行的 `refund_price` |
| GET `supplier/home/order` | 同上 | 四条趋势序列，排除拆分父单，退款取订单的 `refund_price` |
| GET `supplier/home/order_channel` | 同上 | 按订单数量统计五个渠道 |
| GET `supplier/home/order_type` | 同上 | 按支付金额统计九种订单类型 |
| GET `supplier/home/supplier` | 同上 | 可见供应商分页，退款用退款行的 `refunded_price` |
| GET `supplier/flowing_water/list` | `supplier_capital.view` | 按流水 ID 倒序返回平台备注及可编辑标志 |
| GET `export/supplierWaterExport` | `supplier_capital.view` | 返回同范围完整八列清单，不接受分页 |
| PUT `supplier/flowing_water/mark/:id` | `supplier_capital.manage` | 仅更新平台 `remark` 并记入 `system_log`，保留供应商 `mark` |

数字 API 菜单不产生新授权。每个 GET 在可重复读只读事务内执行，支持 HEAD，响应私有且禁用缓存。统计要求上海自然日 `time`，最多 366 天，次日零点排除。流水 `data` 按上海时间筛 `add_time`，午夜终点扩一天后仍取闭区间。两组的 `supplier_id=0` 含义不同，统计表示全部正数供应商，流水仅匹配供应商 0。

旧导出调用端传 `date`，服务端原先只接收 `data`。现在只允许二者之一，均按流水列表的日期条件过滤，避免扩大导出范围。最多 5000 行、2 MiB，表格公式起始字符加引号，软删用户的昵称不展示也不参与搜索。未知支付方式返回“其他方式”。

旧备注客户端曾通过查询串提交，调用方需改用不超过 2048 字节的 JSON `{remark,expected_remark}`，参照现有页面。锁内比较旧值，过期返回 HTTP 409。不能覆盖或写入拆单、退款系统血缘 JSON。仅记操作者、路径、记录 ID 和长度，日志写失败则备注一同回滚。没有改账、结算或发送通知的操作。

`test/admin-supplier-reports-legacy-http.test.ts` 用合成 JWT 及内存 PostgreSQL 执行真实路由、角色解析和 SQL，对照当前页面响应，验证金额差异、权限、错误边界及事务回滚。
