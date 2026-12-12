# 平台事业部订单导出

[旧路由清单](../audit/legacy-route-authority.json)记录了第 647 行的 `GET /adminapi/export/divisionOrderExport`，对应 `v1.other.export.ExportExcel/divisionOrderExport`。[页面调查](../scripts/admin-supplier-agent-frontend-parity-audit.ts#L156)记录了导出动作，未保留旧文件的确切列和编码。此实现依据[现行订单页](../../view/admin-ts/src/pages/agent/DivisionManagement.vue#L55)、[查询控制器](../src/controllers/api/v1/AdminDivisionController.ts#L166)和[订单列表服务](../src/services/division/DivisionManagementService.ts#L730)提供受限的 CSV 数据清单。页面继续调用原列表，接口不调用文件服务，不创建持久文件。

## 范围与授权

- 限平台管理员并要求 `division.export` 和 `division.view`。原事业部管理权可满足查看条件。仅有管理权、业务统计权、其他导出权或指向本路径的数字菜单都不足以导出。超级管理员保留原有授权。
- 在可重复读的只读事务中核对管理员、会话、角色和两项权限。入口与事务内的账号级别、绑定事业部不一致时拒绝。返回前在同一快照再核权。每次翻页都重新授权，角色或绑定变化后不能续读原范围。
- 与订单列表相同，只读取 `store_order.pid = 0 AND division_id > 0` 的订单，按 ID 倒序。保留未支付、退款和删除标记的记录，排除拆分父单、子单和普通平台订单。超级管理员可选 `division_id` 缩小范围。其余管理员固定为账号绑定事业部，传入其他事业部 ID 无法切换，未绑定时返回空清单。
- GET 和 HEAD 按相同权限处理，禁止缓存和来源转发。拒绝请求正文、重复参数、无效编码、控制字符和未知字段。授权失败、查询超时、金额异常或快照不符均返回错误和空数据。

## 筛选与返回

`division_id` 和代理商筛选 `division_agent_id`（别名 `agent_id`）接受规范的正 int32，空值或 0 表示不额外筛选。`keyword`（别名 `real_name`、`field_key`）去首尾空白，最多 80 个字符，按订单号、收货人姓名或电话做不区分大小写的子串搜索。导出把百分号、下划线和反斜线当作普通字符。每组参数只能使用一个名称。`time` 接受 `YYYY-MM-DD - YYYY-MM-DD`，按上海时区包含起止两日，最长 366 天，时间范围受订单的非负 int32 秒值限制。

清单使用 `header,filekey,filename,export`。十一列为订单号、实付、事业部 ID、代理商 ID、员工 ID、事业部佣金、代理商佣金、员工佣金、三项佣金合计、支付状态和下单时间。金额使用数据库十进制相加并输出两位小数字符串。下单时间以上海时区显示到分钟。收货人、电话、用户 UID、地址、交易号及虚拟交付内容均不导出，筛选命中时也不返回搜索内容。

[共享财务导出逻辑](../src/services/admin/AdminFinancialExportManifest.ts)按[充值和佣金导出规则](admin-finance-legacy-exports.md)保护公式前缀、计算 CSV 大小并核对全量有序摘要。首请求默认 `page=1&limit=1000`，每页最多 1000 条，总计最多 100000 条、16 MiB，单次响应上限 4 MiB。后续请求须保持同一管理员、绑定范围、筛选和页长，携带返回的 `snapshot` 并递增页码，直到 `has_more=false`。快照失效时丢弃已拼接内容，重新请求第一页。

[合成 HTTP 测试](../test/admin-division-order-export-http.test.ts)在隔离的内存 PostgreSQL 中以不同授权、不同绑定及超级管理员逐项对照实际订单列表。覆盖撤权、改绑与提权、日期边界、大额佣金的十进制相加、敏感字段、跨页漂移及 CSV 字节数，并核对订单原状和无外部请求。
