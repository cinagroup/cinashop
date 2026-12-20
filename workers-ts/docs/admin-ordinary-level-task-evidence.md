# 普通会员等级定义及任务待补证据

[普通等级作者原记录](php-ts-level-author-20261026.md#L11)已明确旧任务入口注释、任务及读取目标缺失和任意值修改未恢复。以下逐项结合[普通等级路由](../audit/legacy-route-authority.json#L13228)、[签入的列表 Vue、任务 Vue 和 JS](../audit/level-author-source-binding-20261026.json#L13)复核。`index.vue` 第 54–69 行的任务菜单处于注释中，第 268–270 行的实际编辑调用 `createApi({id})`。任务子组件保留只能证明原先设计的请求形状。现有[普通等级模型](../src/models/schema/user_level.ts)只有定义和用户取得记录，[分销等级任务](../src/models/schema/agent_level.ts#L33)有独立的归属和完成记录。

| 原路由行 | `/adminapi/user/user_level/` 后缀 | 首次核对时的行为与证据缺口 |
|---|---|---|
| 2230 | GET `read/:id` | 无已证实的有效旧处理目标和调用。已接的 `create?id=...` 表单和现代 `level/:id/edit` 详情都有[各自响应](../src/controllers/api/v1/AdminLevelAuthorController.ts#L14)，无法据此确定此处的返回值。 |
| 2238 | PUT `set_value/:id` | `user.js` 第 144–149 行保留无正文请求，列表使用另一个表单。[旧控制器](../audit/level-author-source-binding-20261026.json#L37)第 122 行要求 `field` 和 `value`。[旧服务](../audit/level-author-source-binding-20261026.json#L43)第 361 至 368 行直接将所传字段用于更新及缓存，未限定可写键。[既有授权测试](../test/admin-level-author.test.ts#L55)拒绝通过该路径修改隐藏的收费金额。快速编辑仅开放下文列出的九项。 |
| 2240 | GET `task/:level_id` | `task.vue` 第 78–83、185–197 行保留名称、显示状态、分页及 `list/count`，缺普通等级任务实体及权威查询来源。 |
| 2242 | PUT `set_task/:id` | 缺可改任务字段、任务归属和已完成记录处理规则。 |
| 2244、2246 | PUT `set_task_show/:id/:is_show`、`set_task_must/:id/:is_must` | 子组件第 34–45 行有显隐和全部完成或达成其一的开关，缺有效任务及启停和资格计算依据。 |
| 2248 | GET `create_task` | 子组件第 157–175 行区分新增空 ID 与编辑 ID 并附 `level_id`。缺有效表单定义、任务类型和保存规则。 |
| 2250 | POST `save_task` | 无可核对的提交字段、单位和阈值约束，缺有效写端。 |
| 2252 | DELETE `delete_task/:id` | 子组件第 232–245 行可核对方法和任务 ID，缺任务及关联完成记录的保留规则。 |

以上九项中的详情和快速编辑已分别在第七十八批和第一百三十二批接入，原有收费字段拒绝断言保留。当时七个普通等级任务入口仍待补。第 261 批已按下文的独立合同接入，分销任务数据不能用于这些入口。

## 第七十八批普通会员等级详情

第 2230 行的旧目标未找到可执行的 PHP 方法。[签入路由正文](../audit/bargain-records-source-binding-20261027.json#L5)第 2229–2230 行的注释和操作名都明确为“用户等级详情”。据此结合[普通等级的九字段合同](php-ts-level-author-20261026.md)、[当前详情读取](../src/services/admin/AdminLevelAuthorService.ts)和[编辑器字段](../../view/common/levelAuthor.ts)，提供受限的 TS 详情。未取得旧请求和响应样本，原方法缺失的历史结论保留。以上表格为本次接入前记录。此时任意改值及任务相关的八项继续单列。第一百三十二批新增受限的[快速编辑](#普通会员等级快速编辑)，继续拒绝任意列写入。

- [GET /adminapi/user/user_level/read/:id](../src/controllers/api/v1/AdminLegacyLevelDetailController.ts)仅接受规范正整数的普通等级定义主键。平台管理员须有 `level_detail.view` 及 `level.view`，保留超级管理员约定。拒绝事业部、主体覆盖、查询与正文。GET 与 HEAD 同权，响应禁止缓存。
- 在只读快照内查询未删除的 `mer_id=0` 定义，含隐藏项。按 `id,name,grade,discount,exp_num,icon,image,color,is_show,explain` 返回。说明为空时返回空串，超过 64 KiB 拒绝。[图片策略](../src/services/user/LevelAssetPolicy.ts)校验并生成可展示的预览，原图字段和历史签名不透传。无等级授予、任务、会员清单、原始收费参数或写入版本。
- [隔离测试](../test/admin-legacy-level-detail-http.test.ts)覆盖等级主键与级别数字混淆、商户和删除隔离、失效图片、禁用的数字菜单继承、撤权及数据库内容不变。

## 普通会员等级快速编辑

清单第 2238 行 PUT `/adminapi/user/user_level/set_value/:id` 对应等级定义主键。原文见[签入的控制器和服务](../audit/level-author-source-binding-20261026.json)的 `UserLevel/set_value` 和 `UserLevelServices/setValue`。旧 JS 发送无正文的请求，控制器实际要求字段名和目标值。此入口拒绝无正文调用和任意列更新。

1. 非超级管理员要有 `level.manage` 及独立授予的 `level_field.manage`，数字菜单不授予快速编辑权。使用平台管理员会话，拒绝事业部和关联主体。先用 `GET /adminapi/level/:id/edit` 核对当前记录及目录 `revision`。
2. [快速编辑入口](../src/controllers/api/v1/AdminLegacyLevelFieldController.ts)接受无查询 PUT。用带双引号的目录版本作为 `If-Match`，传入 UUID v4 `Idempotency-Key`。JSON 只含 `field` 与 `value`，字段限定为[编辑器已启用](../../view/common/levelAuthor.ts)的 `name, grade, discount, exp_num, icon, image, color, is_show, explain`。拒绝收费信息、有效期、商户归属和删除标志。
3. [等级服务](../src/services/admin/AdminLevelAuthorService.ts)从服务器当前行构造完整编辑内容，保留操作者核对的目录版本。仍需通过平台归属、等级与经验排序、折扣精度、附件发布范围和整行核对。与完整编辑共用排他锁和 `admin_level_operation` 回执。权限在写事务中复核，失败回滚。
4. 原操作号和相同完整内容可以重放。其他字段后来又被修改时，重建的完整内容可能不同，此时使用原操作号读取 `GET /adminapi/level/author/receipt/:operationId`。版本过期或操作号与内容不符返回 409。参见[合成 HTTP 和受限数据库角色测试](../test/admin-level-author.test.ts)。

[签入的安装 SQL](../audit/product-unit-author-source-binding-20261026.json)第 9556 行的菜单 1500 对应等级列表快速编辑，不能代替当前平台授权。原文 SHA-256 核对为 `0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a`。第 9564 至 9566 行还保留任务列表和两种开关菜单，但普通会员实体只找到第 10010 行的等级定义和第 10425 行的用户等级。第 490、508 行分别是分销等级任务和记录。菜单不能证明普通任务仍有业务表。当时已接入详情与快速编辑，余下七项任务读写仍缺普通等级任务实体与完成记录依据。

## 普通等级任务管理

第 261 批接入第 2240 至 2252 行的七条管理员路由。[多店版签入材料](../audit/level-author-source-binding-20261026.json)用于确定调用方法、筛选、列和归属。[V4 后台手册交叉表](admin-legacy-v4-crosscheck.md#L50-L56)可核对保存字段。公开标准版 [v3.2.8 后台类型和命名](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/admin/model/system/SystemUserTask.php#L43-L146)和[保存约束](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/admin/controller/user/UserLevel.php#L230-L318)提供更早的可执行参照。[标准版数据字典](https://www.w3cschool.cn/crmebv4/crmebv4-tszi3n2c.html)、[完成记录](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/models/user/UserTaskFinish.php#L41-L46)和[历史达成判断](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/models/system/SystemUserTask.php#L358-L394)分别提供表字段、完成归属、状态和可见任务的判断方式。

[标准版 v4.4.2 等级控制器](https://github.com/crmeb/CRMEB/blob/v4.4.2/crmeb/app/adminapi/controller/v1/user/UserLevel.php)已经没有相应任务方法。不能据更早的标准版推断本项目历史生产数据或权限。当前实现维护独立普通等级任务、汇总留存的完成记录，在[等级页面](../../view/admin-ts/src/components/LevelTasks.vue)明确说明范围。不会计算用户行为、写入完成记录、授予等级、改动经验或折扣。历史任务数据没有随代码导入。

### 安装边界

[0211](../src/migrations/maintenance/0211_ordinary_level_tasks.sql)供表所有者在有平台等级定义的独立数据库一次性安装。未安装时读取和写入失败，不用空列表表示数据缺失。同名表须先核对，禁止覆盖。除既有普通等级维护、权限检查及日志权限外，写端需要任务表 SELECT、INSERT、UPDATE、DELETE 和 ID 序列 USAGE，完成记录仅 SELECT。只读端对这两表仅需 SELECT。等级软删除或转商户前须先解决保留任务，删除父等级也受外键约束。仅限所有者的历史导入与编辑使用互斥表锁。导入需要独立来源确认，本批只在隔离合成库执行 SQL。

### HTTP 合同

- [控制器](../src/controllers/api/v1/AdminLevelTaskController.ts)只接受平台会话。普通管理员须明确具备 `level.view`、`level_task.view`，写入还需 `level.manage`、`level_task.manage`。拒绝事业部、关联主体、数字菜单或混合数字规则、跨站、身份覆盖和方法覆盖。保留超级管理员约定。GET 和 HEAD 同权，禁止缓存。
- `task/:level_id` 支持 `name` 字面包含、`is_show`、`page` 和 `limit`（默认 20，最多 100），按排序值、创建时间、主键降序，返回 `list/count`。单级超过 500 项拒绝，防止截断后误操作。每条显示当前和归档的去重完成人数，不输出用户身份。可见项含 `is_must=0` 时标为完成其一，否则为全部达成，无可见项单列。
- `create_task` 传 `level_id` 和可选 `id`，空值或 0 为新增，返回可选类型和表单值。积分、消费金额（元）、消费次数、累计签到（最多 365 天）、邀请下线和邀请会员（各最多 1,000 人）都是正整数。名称和单位由[服务端](../src/services/admin/AdminLevelTaskService.ts)生成。
- [调用端](../../view/admin-ts/src/api/levelTasks.ts)将读取所得 `version` 加双引号发为 `If-Match`，并传 `X-Admin-Confirmed` 的 `level-task-` 前缀和对应操作。`save` 提交完整八字段 JSON，禁止换级。`field` 只接受 `sort`、`number` 或 `illustrate`。`show`、`must` 和 `remove` 无正文。拒绝额外字段、重复键和无变化写入。核对版本绑定会话、父级、所有任务及完成统计。过期或重复提交须重新读取。
- 历史版本没有可移植的事后变更合同。TS 保守冻结已有完成记录的整个等级，仅可改说明和排序。事务内复核权限、父级、任务集和写入回执，日志仅记操作及主键。见[合成 HTTP 用例](../test/admin-level-task-http.test.ts)和[组件与真实请求封装测试](../test/admin-level-task-frontend.test.ts)。
