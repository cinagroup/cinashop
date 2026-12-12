# 平台客服话术旧写入接口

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
- 两个资源的 `GET /create` 和分类的 `GET /:id/edit` 只有路由清单。现有页面在浏览器初始化创建表单，分类编辑从分类行复制值。尚无旧服务端表单的返回字段、校验规则或提交动作凭据，以上三项仍待核实。
