# 平台赠送会员时长

[路由清单第 2207、2209 行](../audit/legacy-route-authority.json#L13127)与[已提交的 user.js](../audit/admin-profile-source-binding-20261025.json)第 600 行说明这是按会员 ID 取回的赠送时长表单。保存正文采用下列受限协议。[移动管理端的类型 2](../src/services/admin/AdminMobileUserService.ts)还支持扣减，当前旧入口仅接受正数赠送，不代为购买、取消订单或调整普通等级。

- 平台管理员需同时具备 user.manage、paid_membership.manage 和专用 membership_duration.manage。事业部身份和旧数字菜单不能取得专用权限。只接收正常、未删除且无后台或事业部归属的用户。永久会员、异常到期时间和未完成的付费套餐订单均不接入。
- GET `/adminapi/user/give_level_time/:id` 在只读可重复读快照内返回 uid、is_money_level、overdue_time、free_claim_used、revision、action、method 和输入规则。签名绑定管理员、会话、用户版本、用户行和免费领取状态。
- PUT `/adminapi/user/save_give_level_time/:id` 使用 1 KiB 以内的 JSON，传正整数 days、原 revision、confirm_free_claim 为 true 和小写 UUIDv4 的 request_id。两条路由均禁止缓存、查询、指定租户和额外请求键。当前接口需要调用方明确确认赠送会计入免费领取历史。[免费套餐](../src/services/user/PaidMembershipService.ts#L274)会检查该用户是否已有任意 is_free 记录，这会影响后续领取资格。
- [服务](../src/services/admin/AdminLegacyMembershipDuration.ts)在管理员授权屏障内复用[移动端时长事务](../src/services/user/MobileUserManagementCore.ts#L217)。从当前时间和原到期时间中较晚者起增加整天，每天 86400 秒，截止时间不得超出 int32。保留既有会员类型，首次赠送使用类型 3。写入一条类型 4、零元、免费、admin 渠道的业务记录和一条 admin_adjust 状态记录。不会改动余额、积分、普通等级或现有收费记录。
- [回执](../src/services/admin/AdminLegacyUserGrant.ts)和移动端共用管理员、操作和请求号的事务锁与唯一键。请求摘要区分入口。同一管理员原请求重试返回原 order_id、uid、overdue_time 和 replayed，不重复增加天数。不同载荷复用号或不同请求沿用已提交的版本返回 409。提交时核对用户其他字段摘要、预期到期时间、调整记录、状态行、授权和审计，失败整笔回滚。
- [合成 HTTP 测试](../test/admin-legacy-membership-duration-http.test.ts)通过会员记录接口回读，覆盖过期会员、有效卡会员、免费领取影响、并发旧版本、移动端请求号冲突和触发器异常。单连接合成环境没有验证原生多连接锁时序，也没有真实支付。
