# 会员运营旧入口

旧方法和路径见 `audit/legacy-route-authority.json`。会员运营的管理页 `view/admin-ts/src/pages/user/PaidMembership.vue` 和 `view/admin-ts/src/api/membership.ts` 继续使用已有路径。下表为本批挂载在 `/adminapi/user/` 下的路径，依据现有卡批次、会员记录和[套餐目录](admin-member-packages-contract.md)的 TS 合同实现。

| HTTP | 路径 | 业务约束 |
|---|---|---|
| GET | `member_batch/index` | 按标题筛选，保留批次登记数、实际发卡数、已用数和计数偏差 |
| GET | `member_card/index/:card_batch_id` | 仅该批次，允许按卡号、领取人、使用和启用状态过滤，列表永不回显密码 |
| GET | `member/record` | 只取已支付会员订单。按套餐、支付方式、姓名或时间筛选，区分免费领取和卡激活，激活码脱敏 |
| POST | `member_batch/save/:id` | 0 新建批次并制卡，正整数更新旧批次，更新时不再制卡 |
| POST | `member_ship/save/:id` | 0 新建套餐，正整数更新，保留原类型，优惠价不能超过划线价 |
| DELETE | `member_ship/delete/:id` | 只接受路径 ID，软删除，不修改历史订单 |

查询使用 `paid_membership.view` 和只读可重复读事务，分页上限 100，偏移上限 10000。日期支持上海日期对或成对的时间戳秒数。写操作要求 `paid_membership.manage`，同一事务内锁定角色及账号、核验操作者、执行业务写入、写日志及复核身份。旧数字菜单的 `user.view`、`user.manage` 解释不变。所有响应禁止缓存。

新建批次及套餐需额外携带小写 UUID 格式的 `request_id`。在同一管理员、入口和请求编号的历史记录已存在时拒绝重复创建，避免响应丢失后再制卡。默认卡密只出现在首次成功制卡响应中，日志只保存操作、请求路径、操作者及结果 ID。选择[一次性导出](admin-remaining-export-evidence.md#会员卡密首次交付)时，成功制卡只返回领取凭据，日志额外绑定凭据摘要，卡密仅由本次导出交付。这不是对所有旧客户端可直接重放的承诺，清理操作日志后也不能依赖其判断历史请求。既有账户密钥、真实卡、支付和扫码渠道均未使用。

本批之后另补了[状态确认](admin-legacy-membership-status.md)、[权益内容](admin-membership-right-legacy-write-contract.md)和[协议编辑](admin-legacy-membership-agreement.md)。激活导航另见[激活码合同](admin-legacy-membership-scan.md)。原定义读取和相邻拒绝门禁继续覆盖，新增 HTTP、JWT、SQL 和日志失败回滚见 `test/admin-legacy-membership-http.test.ts`。
