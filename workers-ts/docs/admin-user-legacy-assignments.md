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

## 同目录仍待核实

- `edit_other/:id` 的 GET 现已和对应 PUT 表单联测，见[用户状态与账户调整](admin-user-legacy-account.md)。
- `give_level`、`give_level_time`、`del_level` 及提交动作需确认普通等级、付费会员时长和历史记录的各自语义。付费会员独立权限不能由旧用户菜单推导。`user/extend_info`、通用用户编辑和创建还缺扩展字段可见性、账号唯一性及有效写字段依据。
- [普通会员等级作者记录](php-ts-level-author-20261026.md) 已说明原 PHP 普通等级定义的 task/read 目标缺失，任意 set_value 也未恢复，不作为已实现接口。推广列表缺口见[读取记录](admin-user-legacy-reads.md)。
