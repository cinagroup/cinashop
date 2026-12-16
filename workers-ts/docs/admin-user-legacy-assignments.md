# 旧 Admin 用户分组与标签赋值

`audit/legacy-route-authority.json` 的 `user/save_set_group`、`user/save_set_label`、`user/label/:uid` 对应 `save_set_group`、`save_set_label`、`setUserLabel`。沿用 `AdminCrudController` 的 `adminUsersSetGroup`、`adminUsersSetLabel`、`adminUserLabelsSet` 和 `UserSegmentationService` 已提交的字段、增删语义和成功响应。现代 `/adminapi/save_set_group`、`/adminapi/save_set_label`、`/adminapi/label/:id` 及移动端路径保持原状。

| 请求 | 参数和范围 |
| --- | --- |
| PUT `/adminapi/user/save_set_group` | `uid` 或 `uids`，必传 `group_id`。指定已有分组，明确的 0 才可取消分组。 |
| PUT `/adminapi/user/save_set_label` | `uid` 或 `uids`，`label_id` 或 `label_ids`。为整批用户追加缺失的标签，不替换其他关系。 |
| POST `/adminapi/user/label/:uid` | 正整数 UID。按 `label_id` 或 `label_ids` 追加，按 `un_label_ids` 取消。至少一项，增删不能交叠。UID 0 仅用于 [GET 标签目录](admin-user-legacy-reads.md)。 |

三个入口均需平台管理员 `user.manage`。两处标签写入还在同一事务内校验 `label.manage`。数字用户菜单仍只按原有的用户权限解析，单独的标签作者无权改用户。用标准正整数、逗号列表或数组传编号，按旧服务去重和升序处理，每次最多 500 个用户、每组标签 200 个。请求必须是最多 16 KiB 的 UTF-8 JSON 对象，拒绝多余查询、别名冲突、重复键、非法编号及其他写字段。

事务使用管理员权限写锁，目标用户按 UID 升序加行锁。分组须存在，新增和取消的标签均须为可见平台分类下的启用标签。任一用户缺失或遭软删时整批拒绝。只改当前平台关系，追加保留历史重复，取消移除该用户及该标签的全部平台重复行。不引入历史数据无法满足的唯一索引。读回并复核权限，发生实际变更时在同一事务内写入操作人、路径模板、数量和请求摘要。重复提交相同状态不再写关系或审计，不提供跨中间变更的请求回执。冲突、权限撤销、回读或审计失败均回滚。

`test/admin-legacy-user-assignment-http.test.ts` 使用真实 Hono 路由、合成 JWT、数字菜单和内存 PostgreSQL，覆盖两种权限的独立拒绝、跨平台与隐藏分类、整批失败、重复关系、重复提交、事务中撤权和审计写失败。

## POST 选择用户并准备表单

[旧路由清单](../audit/legacy-route-authority.json)将 `set_group` 与 `save_set_group`、`set_label` 与 `save_set_label` 分成 POST 和 PUT 两个动作。沿用上面的保存合同与[平台标签目录可见范围](admin-user-legacy-reads.md)，为明确勾选用户提供以下表单适配。没有原表单响应样本，未实现通过筛选条件全选。

| 只读请求 | 额外约束与输出 |
| --- | --- |
| POST `/adminapi/user/set_group` | 需要 user.manage。分组选项按正 ID 升序，另加明确的 0 取消分组。目标为 PUT `user/save_set_group`。 |
| POST `/adminapi/user/set_label` | 同时需要 user.manage 和 label.manage。选项按平台可见分类、标签排序，排除隐藏、停用和其他主体。目标为 PUT `user/save_set_label`，最多选 200 个标签。 |

两条均使用只读事务，请求体仅接受 uid 或 uids 之一，沿用前述编号、数量和 JSON 限制。最多 5000 个目录项，超限返回 503，标签没有可选项时返回 404。任一用户缺失或已删除即整批 404。只核对用户 ID，不读取联系方式、原分组或当前标签关系。rules 携带去重升序的隐藏 uids 以及初值为空的 group_id 或 label_ids。表单读取不写入业务或审计。提交时独立复核权限和目标，空选择不执行变更。

[HTTP 测试](../test/admin-legacy-user-assignment-http.test.ts)从返回规则生成提交数据，覆盖取消分组、停用标签后拒绝、重复提交和保留原有重复关系。另在合成库移走关系表，检查准备表单仍可用，空标签目录和超限分组不会生成不完整的表单。

## 按明确名单批量操作

[旧路由清单](../audit/legacy-route-authority.json)第 2195 行与[签入的旧管理端 user.js](../audit/admin-profile-source-binding-20261025.json)第 735 行确认 POST `/adminapi/user/batch_process`。类型编号按 [AdminMobileUserService](../src/services/admin/AdminMobileUserService.ts) 的批处理解析器。旧调用仅转交 data，未保存完整请求和回包。客户端需按以下受限协议适配。

平台管理员需 `user_batch.manage` 和 `user.manage`，另核各操作的原有权限。旧数字用户菜单不附带批处理权限。只接受 4 KiB 内的 JSON 对象，uid 是 1 至 100 个不重复正整数的数组，type 是单个整数。拒绝筛选全选、其他主体、额外查询、重复键与混合写入。

| type | 目标与额外字段 | 成功时的行为 |
| --- | --- | --- |
| 1 | 单人，提交[普通等级表单](admin-legacy-user-level-grant.md)的 level 和 version | 校验 level.manage 与升级条件，新增等级记录并返回 changed。 |
| 2 | 单人，days_status 固定为 1，附[时长表单](admin-legacy-membership-duration.md)的 days、revision、confirm_free_claim 和 request_id | 仅赠送正数天，计入免费会员领取。 |
| 3 | 提交[赠券](admin-legacy-coupon-grant.md)的 coupon_id、revision、request_id | 按明确名单一次发放，库存不足或有人不符合条件则整批失败。 |
| 4 | group_id 为正整数 | 替换分组，不清空。 |
| 5 | label_id 为 1 至 100 个不重复正整数的数组，需 label.manage | 替换平台标签，保留其他主体的关系。追加标签使用上面的 PUT。 |

类型 2、3 与各自专用入口共享请求号与回执，返回 type 和原操作结果。更换路径重试不会再次赠送。实际写入按真实入口记录审计。

类型 4、5 先带 `mode=preview` 在只读一致快照内取得 current、replace_with、options、selected、changed 和 revision。仅接受在用、无特殊归属的平台用户。名单的关系共限 10000 条，涉及的目录合计限 500 项。遇到重复、超限或不可见的原平台标签时不能替换标签。再带相同名单与目标、`mode=commit`、`confirm_replace=true` 和 revision 提交。版本绑定会话、目标、用户、关系和目录。按 UID 升序加锁并核对版本，标签替换还锁关系表防止并发插入。保留目标已一致的用户原关系，只对实际变更写审计，回读验证其他字段、其他主体和权限，异常整批回滚。提交回传选中人数与变更人数，重试已变更的旧预览需重新预览。

[HTTP 测试](../test/admin-legacy-user-batch-http.test.ts)覆盖五种动作、专用入口间重试、空选与越权、预览后目录及用户变化、撤权、审计或数据被触发器更改时的回滚。

## 同目录后续核实

- `edit_other/:id` 的 GET 现已和对应 PUT 表单联测，见[用户状态与账户调整](admin-user-legacy-account.md)。
- 普通等级与付费时长的赠送已分别接入。`del_level` 仍需核实目标与历史处理。另见[昵称及扩展资料](admin-legacy-user-profile.md)与[普通用户建档](admin-legacy-user-create.md)，通用资料保存仍需独立核对。
- [普通会员等级作者记录](php-ts-level-author-20261026.md) 已说明原 PHP 普通等级定义的 task/read 目标缺失，任意 set_value 也未恢复，不作为已实现接口。推广列表缺口见[读取记录](admin-user-legacy-reads.md)。
