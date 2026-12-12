# 小程序订阅和公众号消息模板编辑

## 资源和调用方

[旧路由清单](../audit/legacy-route-authority.json)中的源行 425、435 分别声明 `v1.wechat.RoutineTemplate` 和 `v1.wechat.WechatTemplate` 两个资源。[迁移清单](../scripts/data-migration/manifest.ts#L444)保留 `template_message` 主键，将原渠道 `type` 写到 `notification_template.legacy_type`，把 `name` 和 `tempkey` 写到 `title` 和 `mark`。沿用[渠道目录](admin-legacy-wechat-template-reads.md)和[创建、启停约束](admin-legacy-wechat-template-writes.md)。导入的小程序模板可能保留文本列 `type` 的默认值 `wechat`，因此只按主键和数值渠道定位。

[管理端编辑器](../../view/admin-ts/src/pages/setting/NotificationList.vue#L107)和[填表、保存逻辑](../../view/admin-ts/src/pages/setting/NotificationList.vue#L178)确认了可编辑字段、开关和保存操作。现有页面继续使用[通知模板 API](../../view/admin-ts/src/api/notifications.ts#L297)。仓库缺少旧版表单的完整响应样本，以下为两个资源的兼容合同。版本、留空和显式清空规则用来保护存量数据，仅操作本地模板，不访问微信、不同步目录、不发送通知。

| 渠道 | GET 表单 | PUT 保存 | 非超级管理员须同时持有 |
| --- | --- | --- | --- |
| 小程序 0 | `/adminapi/app/routine/:id/edit` | `/adminapi/app/routine/:id` | `notification.manage` 和 `routine_template.view` |
| 公众号 1 | `/adminapi/app/wechat/template/:id/edit` | `/adminapi/app/wechat/template/:id` | `notification.manage` 和 `wechat_template.view` |

两端仅接受十进制正整数 ID，最大 2147483647，拒绝前导零、编码 ID 和查询参数。读取拒绝请求体，HEAD 沿用读取鉴权且响应无正文。请求进入时检查管理权，读取快照和写入事务分别复核当前身份与两个权限。复制数字菜单、持有另一渠道权限或只有查看权限都不能编辑。响应使用 `Cache-Control: private, no-store`。

## 从表单提交

[读取端](../src/controllers/api/v1/AdminLegacyWechatTemplateController.ts)返回 `data.title`、`method`、`action`、`rules`。方法为 `PUT`，动作形如 `app/routine/211` 或 `app/wechat/template/212`。将各条规则的 `field` 与用户填写的值组成一个 JSON 对象，提交到 `/adminapi/` 加该动作。正文上限 96 KiB，只接受以下九个字段，均须提供。字段名不得重复，禁止从正文另传主键、渠道、关联 ID、关键词、`name` 或 `tempkey`。

| 规则顺序 | 默认值与约束 |
| --- | --- |
| `version` | 隐藏的 64 位小写十六进制版本，按原值提交，覆盖整行，包括未返回的列。 |
| `title` 和 `mark` | 当前标题和通知标识，必填，各最多 128 字符。新标识须以英文字母开头，后续可含英文字母、数字、点、下划线和短横线。 |
| `tempid`、`content`、`example` | 表单始终返回空字符串。提交空字符串保留原有提供商模板 ID、字段映射、示例。提交非空文本则替换对应值，依次最多 100、4000、300 字符。纯空白输入无效。 |
| `clear_content` 和 `clear_example` | 默认 0，设为 1 时将对应列写成空字符串。清空和替换同一列互斥。没有清空提供商 ID 的开关。 |
| `status` | 当前启停值。三个开关都接受 0、1、对应数字字符串或布尔值。 |

导入的数字标识允许原样保留，禁止改填另一个数字。小程序改用语义标识 `order_user_groups_success` 时按现有规则保存为 `3098`。启用要求提供商模板 ID 有效且同渠道、同一来源没有其他已启用记录，包含已知别名。保存保留原渠道、关键词、关联和创建时间。

## 一致性和失败

[编辑服务](../src/services/admin/AdminLegacyWechatTemplateEdit.ts)锁定来源和目标记录，核对版本后执行带版本条件的更新。成功仅返回 `data = { id, type, status }`，其中 `type` 为数值渠道。新版本须重新打开表单取得。相同值不更新、不记审计。[写入事务](../src/services/admin/AdminLegacyWechatTemplateWrite.ts)在发生变更时写入 `system_log.type = template_write`，动作仅含上述三项。提交前回读模板和审计并再次验证权限。模板 ID 指的是数据库主键，提供商模板 ID、原映射、示例均不进入表单回显、回执或审计。

- 缺少权限、身份错误走原管理端认证错误。参数无效返回业务码 400，记录不存在、渠道不符或未归类返回 404。
- 版本过期或启用来源冲突返回 409，需重新读取表单核对。审计失败或回读不符返回脱敏错误 500。失败时数据与审计一起回滚。
- [合成 HTTP 专测](../test/admin-legacy-wechat-template-edit-http.test.ts)从真实 GET 获取规则和动作后用 PUT 提交，覆盖渠道隔离、撤权、空值与清空、版本冲突、别名冲突、审计故障和无变化免写。测试仅使用内存数据库，禁止外部请求。
