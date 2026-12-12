# 旧 Admin 用户状态与账户调整

`audit/legacy-route-authority.json` 中的 `v1.user.user/set_status` 和 `v1.user.user/update_other` 都是 PUT。两个入口均使用平台管理员 JWT、`privateExactAdminWrite`、`user.manage`，沿用原有用户菜单推断。在管理员权限写锁内核对权限和会话，结束前再核对一次。非规范 ID、额外查询、非授权角色和已删除用户不得写入。

## PUT /adminapi/user/set_status/:status/:id

按用户目录、`AdminCrud.adminUserUpdate` 和 `authMiddleware` 的状态语义，0 禁用，1 启用。只接受无请求体或空 JSON 对象。在用户行锁内仅更新状态，记录目标摘要和新状态，回读不符或审计失败时回滚。重复设置同一状态不增加日志。

已有的用户鉴权中间件逐次核对数据库状态，禁用期间已有用户令牌也会被拒绝。启用后，仍在有效期内且满足原认证条件的令牌可继续使用。此状态操作不重置密码、不签发令牌、不删除 Redis 登录桶。

## PUT /adminapi/user/update_other/:id

`view/admin-ts/src/pages/user/UserList.vue` 及 `view/admin-ts/src/api/order.ts` 的 `apiAdminUserMoney` 保留 POST。旧 PUT 使用同一 `AdminMobileUserService` 的已提交资金和积分合同。正文上限 1024 字节，仅接受 UTF-8 JSON 对象，三个字段均须明确提供。

| 参数 | 合同 |
| --- | --- |
| `status` | 1 增加，2 减少 |
| `type` | 1 余额，0 或 2 积分 |
| `number` | 正数，余额最多两位小数、按整数分运算，积分为整数 |
| `Idempotency-Key` 请求头 | UUID v4。按现有服务规范化，跨动词、跨挂载重用 |

`0119_admin_mobile_user_replay.sql` 的唯一键为管理员 ID、操作类型、请求键。现有 POST 和新增 PUT 共用 `applyAdminUserFinanceInTx`，操作均为 `finance`，按同一维度取 PostgreSQL 事务咨询锁，规范化 UID、账户、方向、数量后生成相同摘要。重复请求只返回 `uid/idempotent`。同一键更改用户、账户、方向或数量时报错。旧 PUT 额外校验回执目标与摘要。

`MobileUserManagementCore.applyMobileUserFinance` 锁住未删除用户，扣减不超过当前可用余额或积分。余额流水写入 `user_money`，积分写入 `user_bill` 并保留管理员事件键。无实际扣减时没有虚假流水，仍保存本次幂等回执。PUT 回读账户、对应流水、回执与审计，首个请求的真实 HTTP 方法保存在现有审计路径下。任何一步失败，账户、账单、回执和日志一并回滚。未修改支付、奖励、外部资金或登录服务。

`test/admin-legacy-user-account-http.test.ts` 使用内存 PostgreSQL 和合成管理员、用户 JWT，覆盖用户鉴权状态、错误角色、输入和上下限、现代与旧接口双向重试、跨账户冲突、零变更、审计失败及事务内权限撤销。未连接真实账户或外部支付。

## GET /adminapi/user/edit_other/:id

[旧路由清单](../audit/legacy-route-authority.json)第 2213、2215 行配对 `edit_other` 与 `update_other`。第十批把已接入的 PUT 和[桌面账户弹窗](../../view/admin-ts/src/pages/user/UserList.vue#L72)、[幂等请求](../../view/admin-ts/src/api/order.ts#L190)对应起来。未取得原 PHP 表单逐字段样本。表单采用现有 `title,action,method,rules`，另提供提交时原样携带的 `headers.Idempotency-Key`。每次读取生成独立 UUID，重试同一次提交要保留同一键。

- [只读服务](../src/services/admin/AdminLegacyUserAccountService.ts)在有时限的可重复读事务内重验平台管理员、账户管理权 `user.manage` 和目标存在性。只查询符合目录删除规则的 UID。成功和拒绝均禁止缓存。GET 和 HEAD 同权，不接受额外查询、非规范 ID 或正文。
- 标题及动作只标记目标 UID，不展示昵称、电话、余额、积分或凭据。方向默认增加，账户默认余额。保留 PUT 的积分选项，初始数量留空，不自动提交。目标、数量、权限及可扣数额以 PUT 事务为准。GET 不生成回执、锁定资金或改变账户。
- [真实路由联测](../test/admin-legacy-user-account-http.test.ts)对合成用户从规则构造两次提交，核对原请求重试、金额冲突、积分扣减、流水和回执。未触达任何外部账户。
