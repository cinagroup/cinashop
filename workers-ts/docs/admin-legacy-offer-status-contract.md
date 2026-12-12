# 优惠券发行与普通促销的确认式启停

## 历史入口和调用要求

[已提交路由清单](../audit/legacy-route-authority.json)的 Admin 第 949、1145 行分别对应 `StoreCouponIssue/status` 与 `StorePromotions/setStatus`。两条 GET 都会写入数据库。后台仅在操作者确认目标后发起同源请求。现代后台沿用现有 POST 和 PATCH，旧入口不镜像到 `/api/admin`。

| 请求路径 | 权限 | `X-Confirm-Marketing-Status` |
|---|---|---|
| GET `/adminapi/marketing/coupon/status/:id/:status` | `coupon.manage` | `coupon:<id>:<status>` |
| GET `/adminapi/marketing/promotions/set_status/:id/:status` | 对应促销类型的管理权 | `promotions:<id>:<status>` |

- 路径 ID 为无前导零的正十进制数，最大 2147483647。状态只能是 0 停用或 1 启用。拒绝查询、正文、HEAD、导航、预取、跨站请求和编码路径。仅接受一个管理员 Bearer 令牌，成功和失败均禁止缓存。
- 与[装饰活动开关](admin-legacy-marketing-status-contract.md)相同，使用 `X-Admin-Operation-Id` 传 UUID 请求键，`X-Admin-Revision` 传当前记录的 64 位小写十六进制版本。请使用小写 UUID，发行服务只接受小写。确认头、请求标识和版本是迁移增加的安全约束。缺少确认的旧链接不会写入。
- [启停处理器](../src/controllers/api/v1/AdminLegacyOfferStatusController.ts)在 READ COMMITTED 管理写事务中检查当前管理员、凭据及具体权限。领域服务在同一连接的保存点内执行原有加锁、版本检查、写入和日志操作。返回前再次校验身份和具体权限，审计失败或事务中撤权均回滚。成功返回 `data={id}`。

## 优惠券发行

[旧列表开关](admin-coupon-issue-contract.md#L9)可把未删除的 -1 发行切换到 0 或 1。路径 ID 唯一指向发行实例，旧 PUT `coupon/status/:id` 仍负责模板失效，动态表单 `coupon/released/:id/status` 仍待核。以 `coupon.view`、`coupon_template.manage` 或模板发布权均不能执行此动作。

使用[原发行命令](../src/services/admin/AdminCouponIssueService.ts#L353)，与 PUT `coupon/released/status/:id`、POST `coupon-issues/:id/status` 共用管理员、请求键和载荷指纹。只有启用才需要重新检查定义、时限和适用范围。保留原发行受众、余量、不可变来源证明、领取历史和用户钱包。旧版本、同键异载荷和已删除发行的新操作均失败。发行冲突沿用原业务码 400。

## 四类促销

[分域处理](../src/controllers/api/v1/AdminLegacyPromotionController.ts#L44)只在当前管理权允许的类型中按 ID 查找 `type=1, store_id=0, pid=0` 的平台根记录。类型取自数据库。入口标记 `marketing.promotion_status_admission` 不可分配给角色。没有任何相应管理权返回 400011，已获某域权限时，越域、子记录和不存在的 ID 均返回同一 404。普通活动及装饰活动管理权不授予此入口，旧数字 API 菜单也不自动升级。

| 类型 | 原有服务与管理权限 | 状态范围 |
|---|---|---|
| 1 | [限时折扣](../src/services/admin/AdminTimeDiscountService.ts) `time_discount.manage` | 根记录 |
| 2 | [第 N 件折扣](../src/services/admin/AdminNthDiscountService.ts) `nth_discount.manage` | 根记录 |
| 3 | [满减满折](../src/services/admin/AdminFullDiscountService.ts) `full_discount.manage` | 根记录 |
| 4 | [满送](../src/services/admin/AdminFullGiftService.ts#L911) `full_gift.manage` | 根记录及同类型、未删除的平台子层级 |

各域复用原 PATCH `status` 操作的目录锁、请求回执和时间、范围、规则校验。同管理员在同域内以同键重试相同命令只返回原结果，不覆盖其后的变更。新请求用过期版本或同键修改载荷均返回 HTTP 409。GET 的写行为只覆盖上述状态变更。两条 POST 保存路由仍待核，见[第八批复核](admin-pending-growth-evidence.md)。

## 回归和历史边界

[隔离 HTTP 测试](../test/admin-legacy-offer-status-http.test.ts)覆盖真实 Hono、合成管理员和用户 JWT、数字菜单、同源确认、错误路径、四域隔离、旧券恢复、过期活动、现代操作回执互认、子层级范围、审计失败和撤权回滚。测试只访问内存 SQL，未运行远程或托管验证。

针对已接入的两条精确路由，原邻接测试有三处预期需要随实现更新。

1. [定义读取测试](../test/admin-integral-coupon-definition-read-compatibility.test.ts)的 `GET coupon/status/1/0` 从未映射改为 `coupon.manage`。HEAD 和超 int32 的 ID 仍无授权。
2. 同一文件的 `GET coupon/status/7/1` 只传测试权限且没有 Bearer，原 501 改为 410000，断言禁止缓存、无数据，既有禁止调用写服务的监视保留。
3. [促销删除测试](../test/admin-promotions-legacy-delete-http.test.ts)的 `GET promotions/set_status/1/0` 已携带管理员令牌但缺确认，原 501 改为 400，断言未开管理连接且业务表与日志未变。

其他未支持的动作及原有 501 断言保持原状。
