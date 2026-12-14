# 指定平台用户赠券

[路由清单第 979 行](../audit/legacy-route-authority.json#L8089)指向 StoreCouponUser/grant。[已签入的管理端 user.js](../audit/admin-profile-source-binding-20261025.json)第 76、88 行分别调用领取方式目录和发送动作。请求字段按[移动端类型 3](../src/services/admin/AdminMobileUserService.ts#L156)及[当前发行目录](admin-coupon-issue-contract.md)定义，调用端需要传递明确的收件人列表、目录版本和请求号。

1. GET `/adminapi/marketing/coupon/grant?receive_type=3` 读取发行实例与 revision。领取记录仍按单独的 coupon_record.view 保护。
2. POST `/adminapi/marketing/coupon/user/grant` 提交 4 KiB 以内的 UTF-8 JSON。仅接收 uid、coupon_id、revision 和小写 UUIDv4 的 request_id。uid 是 1 至 100 个不重复的正整数数组。coupon_id 为发行实例 ID。拒绝查询、租户头、附加幂等键、全选筛选、排除集、价格和模板参数。
3. 返回 coupon_id、issued_count 和 replayed。原请求重试可交换用户排列，不再增加券。相同请求号不同载荷、目录版本不符或历史冲突返回 409。审核及提交需平台身份和 user.manage、coupon.manage、coupon_record.view 及独立的 user_coupon_grant.manage，普通用户和券管理角色均不能单独赠券。
4. 通过 GET `/adminapi/marketing/coupon/released/issue_log/:id` 查看领取历史。赠送响应不重复显示个人资料。

[赠送事务](../src/services/admin/AdminLegacyCouponGrant.ts)按用户 ID 升序和发行 ID 依次加锁，经[现有发券逻辑](../src/services/user/MobileUserManagementCore.ts#L274)一次写入用户券、领取记录和库存。仅支持有效的独立发行，普通分类 0 或旧 1、通用范围 0、受众 0、领取方式 3、每人一次。排除来源模板、积分兑换、关注和满赠等附加条件。验证发放窗口、相对或固定有效期，限量券整批扣减，不限量保持零库存计数。发行版本不包含可变库存，实际库存与两份领取历史在事务中另行核对。

任一用户已领取、无效、被删除或存在事业部等特殊归属，均拒绝整批。任一历史孤立、重复或与库存不一致也拒绝。回执与移动端共用操作锁和唯一键，摘要区分入口。同一用户换请求号不能在此入口重复领取。事务末回读用户状态摘要、发行及版本、每个券的所有业务字段、领取时刻、回执、审计和权限，异常一起回滚。

[合成用例](../test/admin-legacy-coupon-grant-http.test.ts)使用真实 JWT 和管理端路由串联目录、发送、领取记录，覆盖不同请求号重复提交、移动端同号冲突、异常库存和回执篡改。没有真实用户或外部发送，也没有跨连接并发证明。
