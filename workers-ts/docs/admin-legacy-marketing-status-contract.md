# 活动边框、背景和套餐的旧启停接口

[旧路由清单](../audit/legacy-route-authority.json) 中的三个 setStatus 均为 GET。路径只在 `/adminapi/marketing` 下执行，`id` 为不带前导零的正 int32，`status` 为 0 停用或 1 启用。开关和列表中的时间阶段筛选分开处理。

| 旧路径 | 来源行 | 管理权限 | 成功时的 data |
| --- | --- | --- | --- |
| `activity_frame/set_status/:id/:status` | 1189 | `activity_frame.manage` | `{ id }` |
| `activity_background/set_status/:id/:status` | 1200 | `activity_background.manage` | `{ id }` |
| `discounts/set_status/:id/:status` | 1132 | `activity.manage` | `{ id, status }` |

## 请求与确认

这些 GET 会写入数据库。调用方必须在操作者确认后发送同源请求。不得使用导航、预加载、嵌入链接或自动重试。与[分销员审核](admin-promoter-legacy-review-contract.md)复用的校验要求单个 Bearer 管理员 JWT，并检查来源和预取标记。历史拼写 `Authori-zation` 也可用。禁止 HEAD、查询串、正文、跨站、浏览器页面导航和预取。响应均为 `private, no-store`。不扩展跨域许可。

`X-Confirm-Marketing-Status` 的值严格绑定品类、ID 和状态。例如启用边框 7 时为 `activity_frame:7:1`，相同数值的背景或套餐需要分别改成 `activity_background:7:1` 或 `discounts:7:1`。这是迁移新增的防误触要求，旧路由清单未记录此头。新 Admin 继续分别用 [边框 PATCH](../../view/admin-ts/src/api/activityFrame.ts)、[背景 PATCH](../../view/admin-ts/src/api/activityBackground.ts) 和 [套餐 PUT](../../view/admin-ts/src/api/discountPackage.ts)。

## 事务与失败

- [边框和背景](admin-decorative-legacy-write-contract.md) 还需现有后台操作头 `X-Admin-Operation-Id`（UUID）和 `X-Admin-Revision`（从详情或列表读取的 64 位小写十六进制版本）。两者作为 request_id、revision 交给统一的 status 操作。在各自的事务锁下复核根记录、平台归属、活动类型和范围版本。启用时复核期限、配置和所选商品、品牌或标签资格。只改根记录的开关和更新时间，日志与变更同事务提交。日志使用原服务的规范操作方法 PATCH。同管理者、同品类、同一操作标识及相同载荷重放只返回原结果。版本过期或同标识异载荷均为 HTTP 409。
- [优惠套餐](admin-discount-package-legacy-write-contract.md) 使用既有套餐行锁。启用时核对期限、限量、商品数量、搭配套餐的主商品、上下架状态、基础规格和套餐规格的有效库存。允许提前开启尚未开始的定时套餐。该服务没有版本比对或请求回执，拒绝传入装饰活动使用的两个操作头。只更新套餐开关，保留历史商品和规格。响应不明时先重新读取当前状态。
- 业务成功返回 HTTP 200，`status` 为 200，`msg` 为“操作成功”。无效请求为业务码 400，身份缺失为 410000，越权为 400011，记录缺失或越界为 404。数据库异常返回业务码 500，回滚本次事务，响应中不带内部错误。

本地 [装饰活动测试](../test/admin-decorative-legacy-write-http.test.ts) 和 [套餐测试](../test/admin-discount-package-legacy-write-http.test.ts) 走真实路由、合成 JWT 和隔离 PGlite，覆盖拒绝、库存、跨品类、版本、回执和 SQL 故障。托管读测试继续断言未确认 GET 不触发变更且快照保持一致。托管身份和执行范围维持原限制，不能由本地测试替代。
