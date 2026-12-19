# 旧装修页面保存接口

[冻结路由](../audit/legacy-route-authority.json#L6487)中第 538 行 POST `/adminapi/diy/save/[:id]` 指向 `v1.diy.Diy/saveData`。已签入的[安装菜单快照](../audit/pc-base-author-source-binding-20261028.json)的 `public/install/crmeb.sql` 第 9129 行中，665 号菜单把 `diy/save/<id?>` 标为“保存和修改页面”。未取得原 PHP 保存方法的字段和冲突响应。以下行为按[现行装修编辑器](../../view/admin-ts/src/pages/content/DiseList.vue#L336)及[共用输入校验](../src/controllers/api/v1/AdminCrudController.ts#L2089)实现。现行页面继续使用 `/dise/save`。

## 调用要求

[旧路径控制器](../src/controllers/api/v1/AdminLegacyDiySaveController.ts)仅允许平台管理员。非超级管理员须具备 `dise.manage` 和独立的 `diy_save.manage`。数字菜单不增加后者。请求为 UTF-8 JSON 对象，不接受查询参数和租户覆盖。每次保存需携带小写 UUIDv4 的 `Idempotency-Key`。

| POST 路径 | 必需数据 | 行为 |
| --- | --- | --- |
| `/adminapi/diy/save` | `create_kind=diy_page`、非空 `name` 和 JSON 字符串 `value`。无 `id` 和 `If-Match`。 | 新建隐藏、停用、类型 1 且模板名为空的普通装修页。标题缺省取名称。 |
| `/adminapi/diy/save/:id` | 正整数路径 ID，带双引号的 `If-Match` 使用[目录](../src/controllers/api/v1/AdminLegacyDiySelectorController.ts#L28)返回的版本。正文中的 ID 如有必须一致。 | 仅修改未删、停用、类型 1 或 2 的普通装修页。拒绝 1 号、专用模板、发布中的页面和非装修行。 |

- 省略 ID 表示新建。路径 0、空尾段、在无 ID 路径通过正文指定已有记录均不用于更新。旧客户端需采用上述身份、版本及请求头约定。
- 使用编辑器的名称、标题、独立正文、组件字符串、显隐、背景和颜色字段。整个请求最多 4,100,000 字节，组件与独立正文各最多 2,000,000 字节。创建时 `status`、`is_show` 只能为 0 或省略。编辑不允许启用，发布另用[切换首页](admin-legacy-diy-home.md)。
- 提交组件时校验数组、组件名称、单页脚、重复键、嵌套深度和媒体规范化规则，最多 200 个组件。仅改元数据时不重写原组件字节。专用的[草稿详情](admin-legacy-diy-selectors.md#普通草稿详情)仍只返回其允许的文字和排版字段。保存成功不表示所有组件都可在该详情接口回显，也不证明外部素材可用。
- [微页面引用](../src/services/admin/AdminDiyPageReferences.ts)与[软删除](admin-legacy-diy-rename.md#普通页面删除)共用解析。提交新组件时复核选项卡和两种详情 URL 指向的页面，拒绝直接自引用、缺失、已删除、非装修目标和超过 200 个不同目标。没有递归展开整个站点的链接，也不替换外部书签。

## 事务与验证

在管理员权限屏障和装修目录锁下比较版本。实际写入换新版本，更新时推进时间戳。校验写回列，记录操作者、请求 ID、目标 ID 和摘要。审计不记录正文、名称、素材或凭据。提交前回查页面、日志、引用、授权和会话。任何一步失败均回滚。

成功数据为 `id`、`version`、`update_time`、`request_id`、`replayed`。审计记录仍存在时，同管理员在同一会话原样重试且记录状态未变化，可取得相同回执。请求键冲突、原版本失效、页面被改动或引用失效返回 409。范围外的首次编辑返回 404，参数错误返回 400。调用方不能将清理日志后的请求当成永久去重凭据。

[隔离 HTTP 测试](../test/admin-legacy-diy-save-http.test.ts)使用真实登录、菜单和权限、客户端组件工厂、PGlite、草稿详情和前台读取，检查同键并发、修改竞争、触发器篡改、撤权和回滚。没有进行原生多连接或真实站点写入。浏览器扫描将 Hono 的 `:id?` 记为 `:id`，所以同时验证物理路由的问号、两种请求和原 PHP 的方括号拼写，只计一条旧路由。

## 设置和还原默认组件

[原路由行 548 和 550](../audit/legacy-route-authority.json#L6532) 与安装菜单第 9393、9394 行的 1014 和 1015 号记录共同确认两个 GET 的动作。[安装表结构](../audit/pc-base-author-source-binding-20261028.json)中 `public/install/crmeb.sql` 第 821、822 行将 `value` 标为页面数据，将 `default_value` 标为默认数据。[迁移映射](../scripts/data-migration/manifest.ts#L425)保留两列。未取得旧 PHP 逐字段的写入及响应证据。这里限定为同一普通草稿内的组件复制。

| GET 路径 | 另外要求的权限 | `X-Admin-Confirmed` 示例 | 操作 |
| --- | --- | --- | --- |
| `/adminapi/diy/set_default_data/:id` | `diy_default.manage` | `diy:set_default_data:2` | 用当前组件覆盖默认组件。 |
| `/adminapi/diy/recovery/:id` | `diy_restore.manage` | `diy:recovery:2` | 用默认组件覆盖当前组件，保留默认组件。 |

- [操作控制器](../src/controllers/api/v1/AdminLegacyDiyDefaultsController.ts)沿用上述编辑范围和保存权限。非超级管理员还需表中对应权限。旧数字菜单仅解析为查看权限。示例中的 2 必须替换为路径中的同一页面编号。
- 这是两个写操作。要求单一管理员 Bearer 令牌、同源后台明确确认、带双引号的 `If-Match` 原版本和 UUIDv4 请求键。禁止正文、查询、预取、导航、HEAD 或租户覆盖。返回禁止缓存。旧客户端须适配这些请求头。
- 保留组件原始字节，只另行更新版本和时间。标题、独立正文、外观、显示和启用状态保持不变。当前组件和已有非空默认组件须通过现行数组和媒体校验。还原时没有默认组件、组件与独立正文相同、引用无效或版本冲突均返回 409。安装数据中还存在用对象键索引的旧组件，现行渲染器按数组取值，暂不转换或覆盖这类布局。
- [共用事务](../src/services/admin/AdminDiyLayoutMutation.ts)返回与保存相同的回执。两个动作共用请求键范围，互换动作不能重放。删除微页面前同时检查当前组件和默认组件的引用。
- [合成 HTTP 测试](../test/admin-legacy-diy-defaults-http.test.ts)覆盖设置、编辑、还原和前台读取，验证原字节、旧菜单、跨站请求、默认引用、竞争写、重试、篡改和撤权回滚。
