# 平台充值、佣金和发票导出

[已提交旧路由清单](../audit/legacy-route-authority.json)的 `ExportExcel` 三项 GET 在平台后台单独授权。相关页面和新旧列表仍走原有读取路径。此批提供可直接交给 CSV 生成器的 JSON 数据清单，不创建持久文件、下载链接或异步任务。

| 路径及旧行号 | 必需权限 | 范围 |
| --- | --- | --- |
| `GET /adminapi/export/userRecharge`，611 | `recharge_order.view` 与 `recharge_order.export` | 筛选后的全部充值订单，允许未付款 |
| `GET /adminapi/export/userCommission`，607 | `commission.view` 与 `commission.export` | 筛选后的全部用户佣金汇总 |
| `GET /adminapi/export/invoiceExport`，643 | `invoice.view` 与 `invoice.export` | 仅本次请求指定的发票页 |

## 授权与失败

导出是额外的角色动作。仅有查看、退款、发票管理或其他模块的导出权均不足以导出。旧数字菜单的 URL 或写入同名动作不能产生新增授权。路由按具体动作拦截，在业务事务查询前后重新核对平台管理员、会话和同一数据域的两项权限，超级管理员沿用原有权限规则。使用可重复读只读事务和最长 5 秒的语句期限。失败返回错误和空数据，禁止把失败结果当空表。

三项仅挂载在 `/adminapi`，HEAD 同权。禁止缓存，拒绝正文、非规范路径、未知参数、控制字符、重复键及无效编码，不调用外部支付、税务或文件服务。

## 两种分页方式

[服务](../src/services/admin/AdminLegacyFinanceExportService.ts)返回 `header,filekey,export,filename,count,page,limit,has_more,snapshot,csv_bytes,max_rows,max_bytes,timezone`。依照 `filekey` 顺序取字符串单元格，UTF-8 BOM 开头，字段包双引号，内嵌双引号写两次，逗号分隔，每行以 CRLF 结束。文本开头的公式标记、前置空白或控制字符后的公式、制表符和换行均在 CSV 引用前加单引号防护。金额使用数据库十进制运算与两位小数字符串。导出金额异常时拒绝，不做舍入修正。时间按上海时区显示至分钟，时间值 0 显示破折号。

- 充值、佣金默认从 `page=1&limit=1000` 开始，可减小页长。先计算有上限的匹配总数，最多 100000 行。SQL 对有序全量输出生成 SHA-256 摘要并核算 CSV 字节数，仅把请求页数据传回。总文件上限 16 MiB，响应上限 4 MiB。页长、筛选、列、管理员或任一页投影变化会使旧快照失效。后续页必须携带上页 `snapshot`，保持相同条件及页长，以 `has_more=false` 结束。快照不符时丢弃已拼接内容，从第一页重新开始。此约束替代旧浏览器循环到空页的终止方式。
- 发票沿用列表分页，默认 10 行、最多 100 行、偏移上限 10000。只导出指定页，`count` 和 `csv_bytes` 均对应本页，`has_more` 恒为 false。返回的摘要仅标识该页，不接受跨页快照参数。

## 业务口径

- [充值合同](admin-recharge-order-contract.md)与[当前页面](../../view/admin-ts/src/pages/finance/RechargeOrders.vue)对应 `paid,keyword,start_time,end_time`。复用充值列表过滤，按 ID 倒序。未支付单、关联用户缺失和未知支付状态保留。导出订单主键、会员 ID、昵称、订单号、本金、赠送金额、支付状态、充值类型和支付时间。未知状态标注“状态异常”，未知类型标注“其他充值”。不套用只算已付的统计查询。已提交材料缺旧导出完整列名，以上采用现行页面可核实的摘要，不携带交易号、手机、认证码、渠道参数或备注。
- [佣金合同](admin-commission-read-contract.md)和[当前页面](../../view/admin-ts/src/pages/finance/CommissionRecords.vue)对应 `keyword,price_min,price_max,start_time,end_time`。按每位用户汇总，按匹配的最大流水主键、UID 依次倒序。无日期筛选保留无流水用户。区间筛当前佣金，时间只筛匹配的佣金流水，显示该范围内的最近时间。提现总额独立汇总所有待审核和已通过的金额及手续费，避免多笔流水连接重复相乘。总佣金等于当前佣金加累计提现。采用旧六列 `nickname,sum_number,now_money,brokerage_price,extract_price,time`，昵称不拼接手机号。两种导出的查询时间均按上海分钟区间处理并包含结束分钟。
- [发票合同](admin-invoice-legacy-routes.md)与[当前页 CSV 生成函数](../../view/admin-ts/src/api/invoiceManagement.ts)对应 `field,keyword,status,start_time,end_time`。按申请时间、申请 ID 倒序，限已支付未删除申请。八列依次是订单号、订单金额、发票类型、抬头类型、抬头名称、下单时间、开票状态、订单状态。金额取订单实付，时间取下单时间，筛选日期仍用申请时间。缺失订单标为“关联订单异常”，不导出票号、税务证件、银行账号、联系方式或处理令牌。原页面的本地 CSV 调用仍保留。

[隔离 HTTP 用例](../test/admin-finance-legacy-exports-http.test.ts)使用合成账号、菜单和订单，验证权限对、撤权、公式防护、全量快照、时段筛选、十进制计算和八列 CSV 内容。测试使用内存 PostgreSQL，未验证生产库容量、旧 PHP 文件字节或外部渠道。
