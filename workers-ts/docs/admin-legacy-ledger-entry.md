# 旧财务与积分入口

本批只在 `/adminapi` 挂载。路由依据为已提交的 `audit/legacy-route-authority.json`。输入和响应沿用现行 Admin 调用端，旧 PHP 的动态日期、表单、XLSX 或未记录的字段不在已验证范围。新旧入口由同一角色权限控制，旧数字菜单解析仍独立。

| 方法与相对路径 | 权限与数据口径 | 对照 |
| --- | --- | --- |
| GET `finance/finance/list` 和 `bill_type` | `bill.view`。列表读 user_money，排除四种业务类型，类型目录保留所有类型的最新标题 | [资金记录合同](admin-user-money-ledger-route-contract.md) |
| GET `finance/finance/commission_list`、`user_info/:id`、`extract_list/:id` | `commission.view`。按用户聚合、详情净额、用户佣金流水。路径 ID 对应 UID。提现申请只参与列表累计 | [佣金合同](admin-commission-read-contract.md) |
| GET `finance/flow/get_list` | `capital_flow.view`。按交易类型、关键词、流水 ID 和秒区间筛选 capital_flow。保留现有单页 export 投影 | `AdminCapitalFlowController`、`CapitalFlowService` |
| POST `finance/flow/set_mark/:id` | `capital_flow.manage`。只接受 mark 字符串，不超过 200 个 UTF-16 单元，空串清除。备注和不含内容的操作日志同一事务 | `/flow/set_mark/:id` |
| GET `marketing/integral` 和 `marketing/integral/statistics` | `integral_log.view`。仅读 user_bill 的 integral 分类，默认 15 行 | [积分日志合同](admin-speechcraft-user-point-route-contract.md) |
| GET `export/userFinance` 和 `export/userPoint` | 分别独立要求 `bill.export`、`integral_log.export`。逐页快照和 CSV 防公式处理仍由原服务执行 | `view/admin-ts/src/api/userMoneyLedger.ts` 与现行积分导出调用端 |

多查询列表在可重复读只读事务中运行。读取拒绝重复字段、畸形编码、控制字符、非规范路径和请求正文。写入拒绝额外字段、重复 JSON 键、查询参数以及请求体指定的操作目标。旧菜单 311、312 和 617 的原有资金查看或独立导出语义保留。新增请求映射不扩大以往无法解析的数字权限。

`test/admin-legacy-ledger-http.test.ts` 在隔离的 PGlite 实例上比较新旧响应，检查菜单授权、快照漂移、跨账本隔离、鉴权失败和审计写入失败回滚。现行客户端仍使用原 TypeScript 路径。

快照中 `UserPoint/index` 和 `integral_statistics` 对应同一日志目录及统计卡。第二百零三批已按[独立内部备注合同](admin-finance-and-point-form-evidence.md#积分记录和内部备注)接入 `pointRecord`、`pointRecordRemark`。初次核对时，缺少其记录来源、备注目标和授权证据，保留两项缺口。
