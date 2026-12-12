# 小程序订阅模板和公众号消息模板的本地目录

## 怎样确认资源

[旧路由清单](../audit/legacy-route-authority.json)第 425 行将 `app/routine` 资源交给 `v1.wechat.RoutineTemplate`，第 435 行将 `app/wechat/template` 资源交给 `v1.wechat.WechatTemplate`。[旧公众号页面](../scripts/admin-app-frontend-parity-audit.ts#L115)与[小程序页面](../scripts/admin-app-frontend-parity-audit.ts#L153)复用模板列表组件，按路径区分渠道。第 421、423 行另列下载信息和源码下载，第 348、350 行另列同步。两类目录均可从已迁移的本地数据读取。

- [迁移清单](../scripts/data-migration/manifest.ts#L444)按原主键将 `template_message` 导入 `notification_template`，其中 `type` 对应 `legacy_type`，`tempkey` 对应 `mark`，`name` 对应 `title`，`add_time` 转为整数。[迁移 0038](../migrations/0038_legacy_content_notifications.sql#L26)证实保留模板字段。[表定义](../src/models/schema/notification.ts)把模板、事件目录 `system_notification` 和通知记录分别存储。
- [现有管理端](../../view/admin-ts/src/pages/setting/NotificationList.vue#L46)按标题、标识、渠道、提供商模板 ID 及启停状态维护模板。[调用端](../../view/admin-ts/src/api/notifications.ts#L297)经 `notification/list` 与 `notification/save` 读写本地目录。[现有服务](../src/services/order/OrderNotificationAdminService.ts#L234)创建和保存时同步写入数值及文本渠道。小程序组团成功标记可为数字串 `3098`，不能强制为字母开头或按标记合并历史多条记录。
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

## 仍待核实的动作

[第八批复核](admin-pending-integration-evidence.md)记录当时两组模板资源、开关及同步共 18 项缺口。本次只落实上述 4 个读取。旧创建及编辑表单、增改删、启停、同步仍缺旧表单字段、渠道绑定、编辑约束、删除引用保护或提供商同步依据。小程序下载信息和下载也仍未接入。静态 `create`、`routine/info`、`routine/syncSubscribe` 等即使命中动态路由，也在数字 ID 校验时拒绝，不访问模板或启动任务。

[合成 HTTP 回归](../test/admin-legacy-wechat-template-http.test.ts)使用真实管理端保存接口和隔离数据库，对照导入行、现代创建行、未分类行、停用和同标识行。覆盖权限隔离、事务前撤权、静态动作、分页、查询失败、最小字段及无写入。未访问外部服务、真实通知或生产库。
