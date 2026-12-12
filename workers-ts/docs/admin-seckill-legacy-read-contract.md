# Admin 秒杀旧路径只读合同

[旧路由清单](../audit/legacy-route-authority.json) 对应 `admin.php` 第 1036、1041、1067、1069、1071 行。以下路径均相对 `/adminapi/marketing/seckill`，只接 GET 和无响应体的 HEAD。沿用 Admin 鉴权、普通连接查账号和权限、鉴权后打开 Admin 数据库连接的顺序。请求开始即设置私有禁缓存头，包含拒绝、参数错误和查无记录。有效的管理权限只继承同组的查看权限。旧数字菜单 URL 仍由 `legacySeckillWechatReadNamespace` 隔离，授权以现有角色规则为准。

| 路径 | 已有权限 | 查询与结果 |
| --- | --- | --- |
| `/time_list` | `seckill_activity.view` | 无查询参数。直接返回父表单 `/activity/seckill-activities/options` 的 `times` 数组，只含 `id,title,start_time,end_time,status,valid`。按 ID 升序，保留隐藏和损坏项，最多 1000 项，超过上限则拒绝。 |
| `/product` | `activity.view` | 与 `/activity/seckill` 共用子商品目录。按 `store_seckill.is_del=0`、启停状态 `status=0/1` 和名称 `keyword` 查询，通配符按字面处理，按 `sort DESC,id DESC` 排序。有 `page` 或 `limit` 时返回 `{list,count,page,limit}`，默认 20 条，最多 100 条，偏移不超过 10000。无分页参数时沿用最多 100 条的数组。 |
| `/statistics/head/:id` | `seckill_statistics.view` | 无查询参数。按子商品查询。返回 ID、名称、去重下单与付款人数、已付且 `refund_type IN (0,3)` 的金额和 `pay_rate`（剩余额度/展示总额度）。 |
| `/statistics/people/:id` | `seckill_statistics.view` | 允许 `page,limit,real_name`。对已支付主单按 UID 汇总商品件数、订单数、实付总额、最新姓名和下单时间，按最新下单时间、UID 倒序。 |
| `/statistics/order/:id` | `seckill_statistics.view` | 同参与人分页，可额外给 `status`（空值或 0–4）。列表和总数使用相同的已支付主单条件，故未付筛选 0 为空。保留历史退款、删除状态。 |

统计 ID 为规范的正整数，最大 2147483647。查无对应秒杀子商品返回业务码 404。订单归属是 `type=1,activity_id=store_seckill.id,pid IN (0,-1)`，排除拆分子单。参与人查询姓名、手机号和 UID，订单还查询订单号。结果不返回手机号。统计分页默认第 1 页、每页 15 条，最多 100 条，页码上限 10000，偏移不超过 100000。统计新旧入口共同拒绝重复、未知、非规范数字、控制字符和跨栏目参数，参与人不接受订单状态。参数错误业务码 400。各读取在独立的只读 REPEATABLE READ 事务中完成，商品存在性、统计数据和总数使用同一快照。

## 调用端依据与待核对项

- [父表单调查](admin-seckill-parent-contract.md#2-旧页面与-api-实际接线)将 `time_list` 指向场次选项。[SeckillActivities.vue](../../view/admin-ts/src/pages/activity/SeckillActivities.vue) 使用父表单选项中的 `times`，因此按父活动查看权限投影，避免读取分类、标签或时段管理明细。独立时段管理仍走 `/time` 和 `seckill_time.view`。
- [营销屏映射](../scripts/admin-marketing-frontend-parity-audit.ts)将旧 `StoreSeckill/index` 的商品页对应到 [ActivityList.vue](../../view/admin-ts/src/pages/activity/ActivityList.vue) 的秒杀子商品 tab。父活动 `StoreActivitySeckill/index` 和基础商品选择器使用各自的服务。旧商品页的时间状态、完整搜索范围和默认 15 条分页与当前目录仍有差异。
- [SeckillStatistics.vue](../../view/admin-ts/src/pages/activity/SeckillStatistics.vue) 与 [统计客户端](../../view/admin-ts/src/api/seckillStatistics.ts) 已按三个现代入口分栏访问。保留[统计口径](admin-marketing-route-parity.md)中对旧列表总数的修正，未扩展到旧通用 DAO 的用户、地址、基础商品或活动标题关联搜索。
- 当前证据支持路径、实体、权限隔离和上述 TypeScript 数据合同。旧 PHP 字段包装、场次状态过滤和子商品完整筛选缺少可复核的线上响应样本。这里记录为兼容读取候选，不能据此将旧子商品整屏提升为已完成。现有 Admin 客户端继续使用现代路径。后续时段和父活动的保存、启停与删除单列于[旧写入路径合同](admin-seckill-legacy-write-contract.md)。

本地合成 HTTP 回归见 [admin-seckill-legacy-read-http.test.ts](../test/admin-seckill-legacy-read-http.test.ts)，只替换 Admin 数据库连接，使用 PGlite、合成 JWT 和真实权限解析。托管 PG16 的对应案例位于 [admin-seckill-activity-read-compatibility-pg16.spec.ts](../hosted-test/admin-seckill-activity-read-compatibility-pg16.spec.ts)，汇总依赖 `0021_repository_schema_parity.sql` 提供的 `store_order.refund_type`。本地回归与托管执行分开记账。
