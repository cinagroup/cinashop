# 平台客服话术旧写入与表单接口

`audit/legacy-route-authority.json` 收录的 Admin 资源位于旧路由第 445、455 行。以下六个请求只挂在 `/adminapi/app/wechat` 下，复用已有平台客服话术服务。字段和响应按[话术管理合同](admin-speechcraft-user-point-route-contract.md)、现有 Admin 客户端 `view/admin-ts/src/api/speechcraft.ts` 及 `CustomerServiceCatalogController` 核对。客户端仍使用现行 `/wechat/speechcraft` 接口。

| 旧路径 | 方法 | 请求字段 | 成功时的 data |
| --- | --- | --- | --- |
| `/speechcraft` | POST | `message` 必填，可选 `title`、`cate_id`、`sort` | 新建的 `{id}` |
| `/speechcraft/:id` | PUT | 同上，完整替换可编辑字段 | 原 `{id}` |
| `/speechcraft/:id` | DELETE | 无请求体 | `null` |
| `/speechcraftcate` | POST | `name` 必填，可选 `sort` | 新建的 `{id}` |
| `/speechcraftcate/:id` | PUT | 同上，完整替换可编辑字段 | 原 `{id}` |
| `/speechcraftcate/:id` | DELETE | 无请求体 | `null` |

- 写入需要 `speechcraft.manage`。查看、客服会话和其他微信权限均不代授，旧数字 API 菜单不新增授权。所有路径禁止查询参数，记录 ID 必须是无前导零的正 int32。响应带 `private, no-store`，沿用 `status/msg/data`。
- POST、PUT 接受至多 4096 字节的 UTF-8 JSON 对象，拒绝重复或未知字段。分类 ID 与排序接受非负 int32 或对应的规范十进制字符串，遗漏时为 0。标题可省略或为 null，保存为空串。沿用现行客户端和服务的去首尾空白及 UTF-16 长度上限，标题 100，话术与分类名 255。
- 话术限定 `kefu_id=0`，分类限定 `owner_id=0,type=0,group=1`。新增、更新和分类删除使用既有按 owner 串行的数据库事务，更新和分类删除锁定目标行。话术删除用带 owner 约束的单条 DELETE RETURNING。重复名称或内容、新选无效分类返回业务状态 400，缺失或越权目标返回 404。数据库失败回滚且不回传 SQL 详情。
- 删除平台分类保留历史话术原 `cate_id`。编辑可保留该孤立引用，新增不能使用已删除分类。合成测试覆盖新旧读取互验、权限、非法输入、越权、删除后回读与失败回滚。

## 旧资源表单

第 445、455 行的资源展开还包括以下三个 GET。按[管理端话术编辑器](../../view/admin-ts/src/pages/kefu/Speechcraft.vue#L57)、[默认值](../../view/admin-ts/src/pages/kefu/Speechcraft.vue#L107)、[分类编辑回填](../../view/admin-ts/src/pages/kefu/Speechcraft.vue#L255)和[提交校验](../../view/admin-ts/src/api/speechcraft.ts#L73)重建。旧表单没有完整响应快照。采用[同类服务端表单](../src/services/admin/AdminLegacySupplierDirectoryForm.ts)的 `{title,action,method,rules}` 格式，action 是相对于 `/adminapi/` 的路径。调用方以各规则的 field 和当前值形成 JSON 对象，使用返回的方法和 action，提交到上表已验证的旧写入口。

| GET，省略 `/adminapi/app/wechat/` | 初始字段及规则 | 提交 |
| --- | --- | --- |
| `speechcraft/create` | `cate_id` 默认 0，`title` 和 `message` 默认为空文本，行数 2、5，长度 100、255，内容必填。排序 `sort` 初始为 0。 | `POST app/wechat/speechcraft` |
| `speechcraftcate/create` | `name` 初始为空，必填且最多 255，`sort` 初始为 0。 | `POST app/wechat/speechcraftcate` |
| `speechcraftcate/:id/edit` | 从目标平台分类回填原 `name` 和 `sort`。规则同创建分类。 | `PUT app/wechat/speechcraftcate/:id`，使用原分类的正整数 ID |

- GET 和 HEAD 均按编辑器的 `canManage` 要求 `speechcraft.manage`。不提升旧数字菜单或话术查看权限。原有 `speechcraft/:id/edit` 仍只提供行详情。拒绝请求正文、查询参数、编码路径及非规范 ID。不会从调用方接受任何归属字段。当前 Admin 页面仍在浏览器创建表单，页面选中分类时可自行设置选择值。
- [表单服务](../src/services/admin/AdminLegacySpeechcraftForm.ts)使用有界只读可重复读事务，在事务内复核登录管理员、密码版本、角色和有效期。选项为“未分类”及当前 `owner_id=0,type=0,group=1` 全部分类，包括隐藏项。顺序与[现有目录](../src/services/message/CustomerServiceCatalogService.ts#L355)相同，按 sort、id 降序。服务端表单最多接受 5000 个真实选项，超出返回 503，避免显示截断目录。分类不存在或属于其他范围均为 404。读取不写库、不读取私聊或调用微信。
- [本地 HTTP 测试](../test/admin-legacy-speechcraft-form-http.test.ts)使用隔离数据库，按原规则返回值完成新增分类、编辑分类、新增话术并跨接口回读。覆盖角色撤销、分类归属变化、无分类、超大目录和查询失败。[原路径回归](../test/admin-speechcraft-category-read-compatibility.test.ts)保留数字菜单和相邻拒绝检查。[托管 PG16](../hosted-test/admin-speechcraft-read-compatibility-pg16.spec.ts)仅补充管理员表单读取、查看者拒绝、分类隔离及无写入检查，未在本地执行。
