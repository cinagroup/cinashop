# 微信客服管理旧路径复核

[已提交旧清单](../audit/legacy-route-authority.json)的源行 399 至 419 有 11 条 `/adminapi/app/wechat/kefu` 路由。[旧页清单](../audit/admin-legacy-setting-route-parity.json)的 `/admin/setting/store_service/index` 仍标为部分承接，并明确列出人员目录、添加、编辑、状态及会话记录筛选的缺口。以下均保持待核实，未注册、未计入已迁移、未判为退役。

| 旧动作 | 已有证据和缺项 |
| --- | --- |
| `GET /`（清单中为无尾斜杠的根路径） | `StoreService/index` 对应后台人员目录。当前 [Admin 权限](../src/services/admin/AdminPermissionService.ts) 的 `service.view` 属客服会话，留言和话术另有权限。没有人员目录的独立角色映射、门店或商户范围、筛选条件及响应字段证据。[客服账号表](../src/models/schema/admin.ts) 含密码、账号、手机号及身份标识，不能按表全量返回。 |
| `GET /create`、`GET /add`、`GET /:id/edit` | 清单区分三个动作。需核实新建表单、候选用户选择或编辑的具体用途、授权、可见字段与动作目标。当前 [Admin 客户端](../../view/admin-ts/src/api/kefu.ts) 只描述会话列表、聊天记录和回复。 |
| `GET /record/:id`、`GET /chat_list` | 对应 `chat_user` 和 `chat_list`。[身份域审计](admin-kefu-route-parity.md)、[管理员控制器](../src/controllers/api/v1/AdminController.ts) 及[身份回归](../test/admin-kefu-frontend-parity.test.ts)均不允许 Admin 读取客服私有会话。旧设置清单中关于新版可浏览会话的描述不能覆盖控制器实际的 501 拒绝。缺少独立管理员监督权限、会话归属和脱敏规则。 |
| `GET /login/:id` | 旧动作 `keufLogin` 涉及身份切换。现有客服工作台要求独立客服身份，禁止仅凭管理员 ID 模拟或签发快捷登录。 |
| `POST /`、`PUT /:id`、`DELETE /:id`、`PUT /set_status/:id/:status` | 缺少人员管理角色、账户归属、密码生命周期、状态切换对会话和在线状态的影响、撤权及删除的完整合同。当前反馈和话术写入均不授予这些动作。 |

客服工作台的 [转接服务](../src/services/kefu/KefuTransferService.ts) 基于已验证客服的转接目标做选择。这一选择器及其在线条件不能直接用作管理员人员目录，也不能证明管理员能读取离线、停用或跨商户账号。此轮未调用客服登录、会话或外部服务。
