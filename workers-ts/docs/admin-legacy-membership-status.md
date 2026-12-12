# 会员卡、卡批次和套餐的旧状态入口

`audit/legacy-route-authority.json` 行号 2292、2294、2298 和现有 `AdminPaidMembershipController` 明确了旧 GET 和查询来源。字段依据为 `view/admin-ts/src/api/membership.ts`、`pages/user/PaidMembership.vue` 与现有 `AdminPaidMembershipService`。现代页面继续调用原 POST。以下为 [会员运营旧入口](admin-legacy-membership-20261211.md) 的后续补充。

| GET 路径（前缀 `/adminapi/user/`） | 完整查询示例 | 同一次操作的 `X-Confirm-Membership-Status` 头值 | 成功 data |
| --- | --- | --- | --- |
| `member_card/set_status` | `card_id=11&card_batch_id=90&status=0` | `card:90:11:0` | `{id:11,card_batch_id:90}` |
| `member_batch/set_value/90` | `field=status&value=0` | `batch:90:all:0` | `{id:90}` |
| `member_ship/set_ship_status` | `id=99&is_del=1` | `plan:99:is_del:1` | `{id:99}` |

- 单卡主键由卡 ID 与批次 ID 共同组成。只允许变更指定批次中的一张卡。批次及会员卡的状态 0 为冻结，1 为启用。套餐的 is_del 含义相反，1 表示停用，0 表示恢复。停用不删除既有付费订单。
- 批次操作须明确确认 `all`，会按既有服务同时设置该批次和所有所属卡片的状态，包括已有领取记录的卡片。保留领取、使用、批次计数和卡密。无批次级标题、备注、排序等任意字段更新。批次本身已是目标状态时拒绝重放，避免覆盖其后单张卡的独立操作。
- 路径和查询使用规范十进制正整数 ID、单一 0 或 1 状态、精确键集合。拒绝额外字段、重复键、编码别名、无确认的 GET、HEAD、预取、导航、跨站、正文和仅使用 Cookie 的请求。要求单一管理员 Bearer 令牌和与操作、目标、状态完全匹配的确认头。所有响应禁止缓存。该协议没有持久操作号或版本校验，拒绝对应请求头，调用方不可自动重放旧确认。
- 三条均需 `paid_membership.manage`。不提升旧数字菜单原有的用户权限。先锁定授权表并复核当前会话、密码版本与角色，在同一事务内锁定目标、使用现有服务变更、回读状态、写入 `paid_membership` 操作日志并再次复核权限。日志只记录路径、操作者、目标与状态等审计字段，不记录原始查询、令牌、卡号或卡密。不发卡、不关联外部付款或扫码。
- 不存在的目标返回业务错误 404。参数无效、状态未变化或旧状态异常返回 400。写后回读不一致或审计写入故障使整个事务回滚，返回通用 500。

`test/admin-legacy-membership-status-http.test.ts` 用合成 JWT 和本地 SQL 验证复合主键、重复批次操作、跨批隔离、套餐恢复、撤权、审计失败和整批写入不完整时的回滚。托管 PG16 入口仍按原身份限制执行，兼容测试只发出不会写入的拒绝请求。
