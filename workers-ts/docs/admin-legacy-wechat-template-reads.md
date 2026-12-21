# 小程序订阅模板和公众号消息模板的本地目录与创建表单

## 怎样确认资源

[旧路由清单](../audit/legacy-route-authority.json)第 425 行将 `app/routine` 资源交给 `v1.wechat.RoutineTemplate`，第 435 行将 `app/wechat/template` 资源交给 `v1.wechat.WechatTemplate`。[旧公众号页面](../scripts/admin-app-frontend-parity-audit.ts#L115)与[小程序页面](../scripts/admin-app-frontend-parity-audit.ts#L153)复用模板列表组件，按路径区分渠道。第 421、423 行另列下载信息和源码下载，第 348、350 行另列同步。两类目录均可从已迁移的本地数据读取。

- [迁移清单](../scripts/data-migration/manifest.ts#L444)按原主键将 `template_message` 导入 `notification_template`，其中 `type` 对应 `legacy_type`，`tempkey` 对应 `mark`，`name` 对应 `title`，`add_time` 转为整数。[迁移 0038](../migrations/0038_legacy_content_notifications.sql#L26)证实保留模板字段。[表定义](../src/models/schema/notification.ts)把模板、事件目录 `system_notification` 和通知记录分别存储。
- [现有管理端](../../view/admin-ts/src/pages/setting/NotificationList.vue#L46)按标题、标识、渠道、提供商模板 ID 及启停状态维护模板。[调用端](../../view/admin-ts/src/api/notifications.ts#L297)经 `notification/list` 与 `notification/save` 读写本地目录。[现有服务](../src/services/order/OrderNotificationAdminService.ts#L283)创建和保存时同步写入数值及文本渠道。小程序组团成功标记可为数字串 `3098`，不能强制为字母开头或按标记合并历史多条记录。
- [投递选择](../src/services/order/OrderNotificationOutboxService.ts#L907)与[小程序模板选择](../src/services/system/PublicBootstrapCompatibilityService.ts#L84)均以数值渠道约束模板。旧导入数据的文本 `type` 可能仍为默认 `wechat`。本入口只认 `legacy_type=0` 小程序、`legacy_type=1` 公众号。未归类的 -1、其他未知值及非正主键不进入任一目录。启用和停用记录均可审阅，是否允许实际投递由原投递服务判断。

## 只读合同

| GET 路径，省略 `/adminapi/` | 独立权限 | 返回的 data |
| --- | --- | --- |
| `app/routine` | `routine_template.view` | 小程序 `{list,count}` |
| `app/routine/:id` | `routine_template.view` | 小程序单条元数据 |
| `app/wechat/template` | `wechat_template.view` | 公众号 `{list,count}` |
| `app/wechat/template/:id` | `wechat_template.view` | 公众号单条元数据 |

没有旧页面逐字段响应快照。[本实现](../src/controllers/api/v1/AdminLegacyWechatTemplateController.ts)按原模板字段与当前目录顺序投影 `id,type,tempkey,name,status`，附加 `tempid_configured` 表示本地是否存有非空白提供商 ID。详情另返回 `add_time`。SQL 仅计算 ID 存在性，不返回原 ID、示例、正文、关键词列表或关联通知号。该标志无法确定提供商是否已开通或模板是否可用。

列表只接受 `page` 和 `limit`，默认 1 和 20，limit 上限 100，偏移上限 10000。按 mark 升序、id 降序，按渠道独立计数。详情要求规范正 int32 路径参数，无查询。重复参数、编码路径、越界参数、正文和额外字段返回业务 400。缺失和另一渠道的记录统一为 404。详情与列表使用同一渠道过滤条件。

两项独立权限列于通知配置下。通知配置、微信基础配置、其他渠道和数字 API 菜单都不代授。读取在可重复读只读事务内核对管理员身份、密码版本、角色及有效期。GET 和 HEAD 均校验权限并禁止缓存。没有修改 `/api/admin`。新列表的权限不能调用原通知管理接口。

## 本地模板创建表单

第 425、435 行还包含两个静态创建入口，在各自的数字详情前匹配。GET 返回 `{title,action,method,rules}`，HEAD 使用相同鉴权。拒绝正文、查询串、指定旧 ID、预填提供商参数和类型覆盖。创建页在只读快照内复核 `notification.manage` 与对应渠道权限，既不查模板表，也不读取提供商配置。

| 表单 | 所需授权 | 隐藏字段 `type` |
| --- | --- | --- |
| `GET /adminapi/app/routine/create` | `notification.manage` 和 `routine_template.view` | `routine` |
| `GET /adminapi/app/wechat/template/create` | `notification.manage` 和 `wechat_template.view` | `wechat` |

字段来源为[管理端模板编辑器](../../view/admin-ts/src/pages/setting/NotificationList.vue#L105)及[保存校验](../src/services/order/OrderNotificationAdminService.ts#L210)。输入为空，不提供 `id` 控件。必填标题 `title`、通知标识 `mark`、提供商模板 ID `tempid` 的长度上限依次为 128、128、100。可选字段映射 `content` 和示例 `example` 采用页面和写入端都接受的上限 4000、300。兼容表单的 `status` 默认 0 停用，启用须由操作者主动选择。现有页面的默认值保持不变。

提交时用各条规则的 field 和当前值组成 JSON，发到 action 指定的 `POST /adminapi/notification/save`。该[现有接口](../src/controllers/api/v1/AdminNotificationController.ts#L67)另验通知管理权限，按提交内容决定新增或更新。创建表单只生成无 ID 的新建请求，不改变通用保存接口的编辑权限或入参。隐藏渠道字段用于填写新建参数，原保存服务继续验证渠道、通知标识以及同一渠道和标识下启用模板的唯一性。第十二批补入[旧资源新增与启停](admin-legacy-wechat-template-writes.md)，两种保存路径共同核查数字和文字标识的冲突。表单仍提交到现有编辑器的通用接口。

## 仍待核实的动作

[第八批复核](admin-pending-integration-evidence.md)记录当时两组模板资源、开关及同步共 18 项缺口。第十二批末已接入 4 个目录读取、2 个创建表单、2 个新增和 2 个启停。第十三批补入[两种渠道的编辑及更新](admin-legacy-wechat-template-edit.md)。第一百零四批补入[停用模板删除](admin-legacy-wechat-template-writes.md#删除本地停用模板)。后续已接入[小程序下载信息和下载](admin-pending-integration-evidence.md#小程序下载页和源码包)及[两种渠道的模板同步](admin-legacy-wechat-template-writes.md#同步微信账号的模板编号)。静态 GET 在数字 ID 详情之前匹配，不能使用普通目录查看权执行同步。

[合成 HTTP 回归](../test/admin-legacy-wechat-template-http.test.ts)使用真实管理端保存接口和隔离数据库，对照导入行、现代创建行、未分类行、停用和同标识行。覆盖权限隔离、事务前撤权、静态动作、分页、查询失败、最小字段及无写入。另在模板表不可用时验证表单不读取历史行，恢复后按返回的方法和字段提交、确认新增行默认停用并核对跨渠道拒绝。未访问外部服务、真实通知或生产库。
