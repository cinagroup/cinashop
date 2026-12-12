# 旧平台提现目录与人工审核

[路由清单](../audit/legacy-route-authority.json)中的 `UserExtract/index`、`refuse` 和 `adopt` 通过平台 Admin 独立数据库会话执行。认证失败和业务失败均不允许缓存。普通订单、财务流水、供应商提现和三个旧 API 数字菜单均不授予用户提现权限。

| 方法和旧路径 | 权限 | 输入与结果 |
| --- | --- | --- |
| GET `/adminapi/finance/extract` | `extract.view` | 采用[提现目录合同](admin-withdrawal-directory-contract.md)的查询、列表、统计和媒体可用性字段。HEAD 同权。 |
| PUT `/adminapi/finance/extract/adopt/:id` | `extract.manage` | 接受空 JSON 对象或数值 `status=1`，登记人工审核通过。 |
| PUT `/adminapi/finance/extract/refuse/:id` | `extract.manage` | 要求 `fail_msg` 非空，最多 255 个字符。可附数值 `status=2` 或 `-1`，最终状态为 `-1`。 |

查询保留两个统计范围。状态只筛列表。提现中和已通过金额分别合计净额与手续费，遵循渠道、关键词和日期条件。佣金收入只受日期限制，排除退款和提现失败退回项。关联用户缺失时仍保留提现记录。目录不签发收款码，也不读取图片内容。

审核只能使用路径中的规范申请 ID，正文限 2048 字节 UTF-8 JSON。重复键、相反状态、客户端金额、替代用户或收款渠道都会被拒绝。新旧调用共用 `UserWithdrawalService.review`。旧路径在锁定的 Admin 权限事务内复核身份、角色和有效期，审核、账本、通知待处理记录及不含拒绝正文的操作日志原子提交。账户先于申请加锁，拒绝按原扣款毛额退回佣金，批准仅按净额登记资金流。相同结论可重放，反向决定和不同拒绝理由不能覆盖原结论。成功响应与[当前审核调用端](../../view/admin-ts/src/api/finance.ts)一致，`data` 为空。

微信人工通过要求平台 `brokerage_type` 只有一条明确的手工配置 `0`。缺失、歧义、自动或异常配置均不允许标记成功。审核在锁内使用 `FOR SHARE` 重新读取配置，沿用现有 Admin 的 `system_config` 读写权限。测试以独立内存角色核验该锁，不改授权计划。处理器不调用打款、消息投递或支付服务。

[合成测试](../test/admin-withdrawal-legacy-http.test.ts)覆盖两套统计范围、权限、非法输入、审核重放、缺失扣款、受限配置锁及操作日志失败导致的整笔回滚。[旧筛选与表单记录](../audit/admin-legacy-cross-module-route-parity-recharge-followup-20260928.json)仍缺收款资料编辑、更新、备注表单和备注保存的确切输入、校验及状态边界，未注册这些路径。此处只确认已记录的业务行为和上述收紧后的管理请求格式。
