# 微信、小程序和 H5 账号切换

第 205 批接入 `POST /api/switch_h5`。[旧调用和服务测试](../test/legacy-switch-h5-contract.test.ts)校验两份已签入的源码快照。旧调用只传 `from`，旧服务按手机号或账号查找目标，更新目标登录类型并签发目标令牌，控制器把原账号放在 `userInfo`。现有[手机号唯一索引](../migrations/0099_out_user_write_replay.sql)排除了两个有效账号共用非空手机号的情形。仅凭账号名相同也无法证明归属。

## 调用约定

[处理器](../src/controllers/api/v1/AccountSwitchController.ts)仅接受无查询参数的 JSON 请求，最多 512 字节，拒绝重复字段。两步各用一个有效的商城登录令牌，响应禁止缓存。

1. 发起方提交 `{"from":"routine","prepare":true}`，也可使用 `wechat` 或 `h5`。来源须与当前账号类型一致。返回 `ticket` 和 Unix 秒数 `expires_time`，最长 60 秒。此步不搜索目标，不披露是否存在配对账号。
2. 在用户确认后，使用独立登录的目标令牌提交 `{"from":"routine","ticket":"第一步返回的票据","confirmed":true}`。票据按来源类型绑定并由 Redis 一次性取走。确认失败须重新发起。令牌只通过认证头传递。
3. 返回 `token`、`expires_time`、目标 `uid` 和仅含原 `uid`、`user_type` 的 `userInfo`。新令牌的到期时间不超过目标会话的原有期限。原有两次登录仍然有效。

[UniApp 调用函数](../../view/uniapp-ts/src/api/accountSwitch.ts)要求调用端已独立取得目标登录和用户确认。核对两次响应、当前登录版本、持久化身份、发起人与目标 UID 后才切换本地登录。未增加登录页面或替用户登录。只传 `from` 的旧客户端需适配。仅有手机号登录且没有独立 H5 会话的用户不能使用此入口。

## 配对与失败处理

[服务](../src/services/auth/AccountSwitchService.ts)要求微信或小程序账号绑定手机号，H5 的账号名等于该号码且自身手机号为空。反向也以此配对，区别于旧服务直接读取 H5 手机号。两边均须启用、未删除、令牌签名和 Redis 记录一致、密码版本有效。排除额外候选、缺失或多重微信绑定、跨 UID 的 unionid。不得通过请求指定 UID。服务没有新增或合并账号的能力。

事务按 UID 顺序锁两名用户，检查来源快照及现有配对，更新目标登录类型、时间和 IP。按旧服务从 H5 返回时写入 `wechat`。提交前重查两个会话、身份及绑定，失败回滚并尝试撤销本次新签的令牌。Redis 与 SQL 无跨库事务，缓存撤销失败时仍不给调用者返回新令牌。登录后的代理等级评估在提交后执行。

[合成测试](../test/account-switch-http.test.ts)使用内存 PostgreSQL、真实手机号索引和签名、模拟 Redis，并让 UniApp 调用经过本地 HTTP 路由。覆盖双向切换、越权和歧义拒绝、过期、重放、撤销、延迟约束失败及旧响应保护。未连接真实身份渠道、Redis 或生产数据库。
