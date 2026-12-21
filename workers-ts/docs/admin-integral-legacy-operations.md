# 平台积分旧操作入口

在 `/adminapi/marketing/integral` 下，已提交的路由快照分别指向 UserPoint、StoreIntegralOrder、StoreIntegralCategory 和 StoreIntegral。四个域沿用不同能力。已存在的 Admin 客户端继续使用各自的 TypeScript 地址，历史路径接入相同的显式命令和数据，不承诺旧 PHP 前端二进制兼容。

* GET 根路径及 `/statistics` 使用 `integral_log.view` 和 [积分日志合同](admin-legacy-ledger-entry.md)。统计忽略分页的做法改为显式拒收分页参数。独立的 `point_record` 使用[新版积分流水和内部备注合同](admin-finance-and-point-form-evidence.md#积分记录和内部备注)，旧记录 ID 的对应关系未取证。
* GET `/order/list` 与 `/order/chart` 要求 `order.view`。沿用 `StoreIntegralOrderService`，只读统一订单 type 4 且未系统删除的行。列表可按 uid、order_id、paid、status 筛选，默认 10 行，最多 100 行，偏移最多 10000。图表统计全量，拒绝额外参数。
* POST `/category`、POST 和 DELETE `/category/:id`、PUT `/category/set_show/:id/:is_show` 要求 `integral_category.manage`。数据按现行分类页的 name、integral_min、integral_max、sort、is_show 写入组 5。所有命令携带 request_id，非创建还需详情版本 revision。显隐位只能出现在路径中。服务在分类域锁内校验重叠范围、重放与版本，同事务记录请求。旧动态表单 `/category/create` 没有独立响应证据。
* POST `/batch` 使用 [批量添加合同](admin-integral-batch.md) 的 products、来源版本、SKU、request_id 和 is_show，权限为 `integral_batch.manage`。保留原有数字菜单 935 的严格元数据匹配。两个原商品生成独立 type 4 规格，批量失败整笔回滚，重试归属绑定管理员。不接受无版本的旧 attrs 保存。

对应测试为 `admin-legacy-integral-http.test.ts` 和 `admin-legacy-ledger-http.test.ts`。内存合成 SQL 验证不能替代原生多连接并发或托管权限验证。
