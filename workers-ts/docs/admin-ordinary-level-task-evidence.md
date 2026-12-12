# 普通会员等级定义及任务待补证据

[普通等级作者原记录](php-ts-level-author-20261026.md#L11)已明确旧任务入口注释、任务及读取目标缺失和任意值修改未恢复。以下逐项结合[普通等级路由](../audit/legacy-route-authority.json#L13228)、[签入的列表 Vue、任务 Vue 和 JS](../audit/level-author-source-binding-20261026.json#L13)复核。`index.vue` 第 54–69 行的任务菜单处于注释中，第 268–270 行的实际编辑调用 `createApi({id})`。任务子组件保留只能证明原先设计的请求形状。现有[普通等级模型](../src/models/schema/user_level.ts)只有定义和用户取得记录，[分销等级任务](../src/models/schema/agent_level.ts#L33)有独立的归属和完成记录。

| 原路由行 | `/adminapi/user/user_level/` 后缀 | 已知行为及未接原因 |
|---|---|---|
| 2230 | GET `read/:id` | 无已证实的有效旧处理目标和调用。已接的 `create?id=...` 表单和现代 `level/:id/edit` 详情都有[各自响应](../src/controllers/api/v1/AdminLevelAuthorController.ts#L14)，无法据此确定此处的返回值。 |
| 2238 | PUT `set_value/:id` | `user.js` 第 144–149 行保留无正文请求，列表使用另一个表单。没有具体可写键或更新语义。[现有授权测试](../test/admin-level-author.test.ts#L55)明确拒绝该路径及修改隐藏收费字段。 |
| 2240 | GET `task/:level_id` | `task.vue` 第 78–83、185–197 行保留名称、显示状态、分页及 `list/count`，缺普通等级任务实体及权威查询来源。 |
| 2242 | PUT `set_task/:id` | 缺可改任务字段、任务归属和已完成记录处理规则。 |
| 2244、2246 | PUT `set_task_show/:id/:is_show`、`set_task_must/:id/:is_must` | 子组件第 34–45 行有显隐和全部完成或达成其一的开关，缺有效任务及启停和资格计算依据。 |
| 2248 | GET `create_task` | 子组件第 157–175 行区分新增空 ID 与编辑 ID 并附 `level_id`。缺有效表单定义、任务类型和保存规则。 |
| 2250 | POST `save_task` | 无可核对的提交字段、单位和阈值约束，缺有效写端。 |
| 2252 | DELETE `delete_task/:id` | 子组件第 232–245 行可核对方法和任务 ID，缺任务及关联完成记录的保留规则。 |

以上九项未新增路由或调整既有拒绝断言。没有使用分销任务数据、伪造空列表或把普通等级定义当作任务返回。
