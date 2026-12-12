# 平台供应商账单旧路径

旧路由来源为 `audit/legacy-route-authority.json`，旧请求方法与路径由提交的 `test/fixtures/php-admin-source/src/api/supplier.js` 中 `supplierFlowingWaterFundRecord`、`supplierFfundRecordInfoApi`、`exportfundRecordApi` 确认。分组、结算、软删、日期、八列导出及旧 `GROUP_CONCAT` 风险见[原只读合同](admin-supplier-bill-read-contract.md)。

新增的三条 GET 只挂载于 `/adminapi`，均需独立的 `supplier_bill.view`，支持 HEAD，每次请求使用可重复读只读事务，响应私有且禁止缓存。供应商流水管理、供应商提现管理和数字 API 菜单均不新增此权限。

| 路径 | 请求与响应 |
| --- | --- |
| `supplier/flowing_water/fund_record` | 沿用 `timeType,data,supplier_id,status,page,limit` 分组。每组在现有字段上增补服务端计算的完整 `ids`，以英文逗号连接，按流水 ID 降序 |
| `supplier/flowing_water/fund_record_info` | 携带原分组条件和完整 `ids`，可加 `period,keyword,page,limit`。完成组校验后再搜索、分页 |
| `export/supplierWaterRecord` | 携带原分组条件和完整 `ids`，可加 `period`。返回整个分组的八列清单，防止表格公式执行，不接受分页及关键词 |

`supplier_id=0` 在账单中表示全部。显式供应商须存在，保留软删供应商的历史流水。仅显式 `status=1` 按结算时间分组，日期始终按创建时间过滤。上海自然日、月及日历年周号均复用同一表达式。用户任一删除标志生效时，昵称不参与查询，显示为“游客”。

旧详情和导出不按来路 ID 串任意挑选流水。服务端先在请求范围内定位所属周期，若另传 `period` 必须一致。随后按该范围和周期取出完整 ID 集合，同传入的唯一正整数集合比较，顺序不限。缺项、跨组、软删、分组变化、越界或混入其他范围时直接失败，均不返回流水内容。验证后以同一快照的范围与周期重新查询。调用端需传回完整分组及筛选条件，不能只传详情页当前可见的几行。

为满足查询字符串上限 8192，旧列表每组最多 500 个有符号 32 位正整数 ID，每页至多 5000 个 ID，超限整次失败，不截断。当前 `view/admin-ts/src/api/supplierBill.ts` 的现代页面继续按 `period` 请求，拒绝 `ids`，保留原 5000 行及 2 MiB 导出限制。没有旧页面逐字段响应快照。

`test/admin-supplier-bills-legacy-http.test.ts` 用合成 JWT 和数据库比较旧、新响应，并模拟跨年、已结算、归属错误、过期集合、超限和导出。未使用真实供应商记录。
