# 旧秒杀、砍价商品与积分订单导出

[旧路由清单](../audit/legacy-route-authority.json) 在 Admin 来源行 621、617 和 635 分别记录 `ExportExcel/storeSeckill`、`storeBargain` 和 `storeIntegralOrder`。这里只在 `/adminapi` 下恢复按筛选条件分页取完整导出清单的 API，使用现有[拼团 CSV 合同](admin-combination-contract.md#完整筛选-csv-与旧-excel-的差异)。尚无旧 PHP 的三份工作簿或响应样本。下列列名、顺序和文件名是依据相应列表与领域字段定义的 TypeScript 合同，未验证与旧 Excel 逐列相同。现有后台页面没有增加下载按钮。

| GET | 独立授权 | 业务筛选 | 导出字段 |
| --- | --- | --- | --- |
| `/export/storeSeckill` | `seckill_export.view` | `keyword,status` | 编号、秒杀名称、原价、秒杀价、库存、销量、活动状态、开始及结束时间 |
| `/export/storeBargain` | `bargain_export.view` | `keyword,status` | 编号、砍价名称、原价、底价、库存、销量、活动状态、开始及结束时间 |
| `/export/storeIntegralOrder` | `integral_order_export.view` | `uid,order_id,paid,status` | 编号、订单号、商品数量、兑换积分、实付金额、支付状态、订单状态、下单时间 |

上述权限分别在营销活动和订单权限树显式分配。列表、管理、统计、其他导出、旧数字菜单均不能替代本项授权。仅有该项导出权限可以取得对应清单，不获得列表或其他导出能力。三个 GET 支持无正文 HEAD。响应禁止缓存。每页在限时只读可重复读事务内查询，前后按本项权限复核管理员、会话和角色。

## 数据和调用依据

- [营销页面映射](../scripts/admin-marketing-frontend-parity-audit.ts) 的 `store_seckill/index`、`store_bargain/index` 和 [ActivityList.vue](../../view/admin-ts/src/pages/activity/ActivityList.vue) 对应子商品与砍价商品目录。[秒杀父活动调查](admin-seckill-parent-contract.md) 另有注释掉的导出按钮，此处不读取父活动或时段。[AdminActivityListService](../src/services/admin/AdminActivityListService.ts) 规定 `is_del=0`，按 `sort DESC,id DESC`。名称按字面匹配，最多 100 个字符，状态只收 0 或 1。秒杀按 `store_name` 查找，原价和秒杀价使用子商品 `ot_price,price`。砍价同时匹配 `title,store_name`，展示标题为空时取商品名，原价和底价为 `price,min_price`。不拼接参与者、统计或商品编辑正文。
- [积分订单列表](admin-integral-legacy-operations.md) 和 [StoreIntegralOrderService](../src/services/activity/StoreIntegralOrderService.ts) 读取 `store_order.type=4,is_system_del=0`，保留买家侧删除记录，不并入旧独立积分订单表。顺序为 `add_time DESC,id DESC`。UID 和订单号精确匹配，已付标志 0 或 1，状态可为 -2 至 4。沿用积分订单状态名称，兑换积分取建单写入的 `pay_integral`，与普通订单抵扣的 `use_integral` 分开。筛选用 UID 不进入文件。查询不加载购物车快照、收件人、地址、手机、交易流水、核销码和虚拟发货内容。

## 完整性和失败边界

响应 `data` 包含 `header,filekey,export,filename,count,page,limit,has_more,snapshot,csv_bytes,max_rows,max_bytes,timezone`。各单元格均为字符串，金额由数据库保留两位小数，时间使用上海时区。名称及订单号在服务端处理公式前缀，包括空白或控制字符后接 `= + - @` 的值。输出 CSV 按 UTF-8 BOM、每格双引号、内部引号翻倍、逗号分隔、CRLF 结尾精算全量字节数。

默认和最大每页 1000 条，完整集合最多 100000 条、16 MiB，单页 JSON 最多 4 MiB，预留响应包装空间。超限、未知或重复字段、非法金额或状态均显式失败。第一页开始每次重新计算有序集合摘要，绑定记录版本、排序和导出内容、筛选、操作者、类型、列、总行数、总字节和每页数量。后续页要求携带第一页 64 位小写十六进制 `snapshot`。快照变化或页码越界返回业务状态 400，调用端须放弃此前页并重新开始。未知数据库错误只返回通用 500。

[合成 HTTP 回归](../test/admin-legacy-catalog-export-http.test.ts) 通过真实路由、JWT、权限和内存 PostgreSQL 验证字段投影、跨域拒绝、角色变动、筛选与顺序、CSV 转义、快照变更、容量及数据库失败。本次不涉及真实用户数据、文件上传、外部网络或托管数据库。
