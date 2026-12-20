# 管理端本地微信模板新增与启停

本批只接入[旧路由清单](../audit/legacy-route-authority.json)中两个模板资源的 POST 和两个独立启停动作。旧路由清单第 348、350 行另列提供商同步路径。第一百七十三批另接入[两种渠道的同步](#同步微信账号的模板编号)。[小程序源码下载](admin-pending-integration-evidence.md#小程序下载页和源码包)使用独立权限。删除见[独立删除合同](#删除本地停用模板)。编辑和替换见[第十三批编辑合同](admin-legacy-wechat-template-edit.md)。这四条操作不请求微信，不发消息，不确认、重试或取消投递。

| 路径 | 权限 | 目标 |
| --- | --- | --- |
| [POST /adminapi/app/routine](../audit/legacy-route-authority.json#L5992) | `notification.manage` 和 `routine_template.view` | 新建小程序订阅模板 |
| [POST /adminapi/app/wechat/template](../audit/legacy-route-authority.json#L6055) | `notification.manage` 和 `wechat_template.view` | 新建公众号消息模板 |
| [PUT /adminapi/app/routine/set_status/:id/:status](../audit/legacy-route-authority.json#L5614) | `notification.manage` 和 `routine_template.view` | 只改小程序模板状态 |
| [PUT /adminapi/app/wechat/template/set_status/:id/:status](../audit/legacy-route-authority.json#L5641) | `notification.manage` 和 `wechat_template.view` | 只改公众号模板状态 |

全部要求平台管理员身份、精确路径和方法、无查询参数，响应为私有且禁止缓存。正文和状态路径均不得改写目标渠道。无权、跨渠道或失败时不返回业务数据。登录身份和管理权限由路由及事务校验，事务还会单独核对渠道权限。复制数字菜单、相邻微信配置权限或只有另一渠道的权限不能代授。没有增加移动端或供应商入口。

## POST 仅创建

[迁移映射](../scripts/data-migration/manifest.ts#L444)确定 `template_message` 到 `notification_template` 的主键、渠道和原字段对应关系。没有找到两个旧 POST 的完整请求和回执样本。新建字段以[现有表单](admin-legacy-wechat-template-reads.md)、[管理端编辑器](../../view/admin-ts/src/pages/setting/NotificationList.vue#L105)和[已用的保存校验](../src/services/order/OrderNotificationAdminService.ts#L200)为依据。创建表单的 action 保持原有 `notification/save`。这两个 POST 也接受同一组无 ID 的表单值，只用于新建。

- [控制器](../src/controllers/api/v1/AdminLegacyWechatTemplateWriteController.ts)只接受不超过 96 KiB 的 UTF-8 JSON 对象。拒绝重复键、未知字段、任何 `id`、`legacy_type`、`notification_id` 和 `kid`。允许的 `type` 只能是对应路径的 `routine` 或 `wechat`。
- 必填 `title`、`mark`、`tempid`，分别限 128、128、100 个 Unicode 码点。标题可用 `name` 代替，标识可用 `tempkey` 代替，同一字段的新旧名称不能同时提交。标识以英文字母开头，可含英文字母、数字、下划线、点和短横线。仅小程序的 `tempkey="3098"` 可直接使用旧数字标识，与 `mark="order_user_groups_success"` 同样保存为 `3098`。新建不接受其他数字标识。
- 可选 `content`、`example` 默认空串，长度上限分别为 4000、300。渠道与已知事件必须符合现有通知策略。`status` 接受 0、1、对应的数字字符串或布尔值，省略时为 0。显式启用要通过下述检查。
- 成功返回 `data={id,type,status}`，其中 `type` 是数字渠道。不会回显提供商模板 ID、标题、映射、示例或关联通知数据。POST 没有操作请求键，停用模板可有多行。请求结果不明时应先核对目录，不可假定重复创建会返回原行。

## PUT 仅启停

`id` 必须是规范正 int32 内部主键，`status` 只能为路径中的 0 或 1。请求不带正文，或提交 1 KiB 内的空 JSON 对象 `{}`。返回 `data=null`。按 `id` 和 `legacy_type` 精确定位，小程序为 0，公众号为 1。缺失、未知渠道及跨渠道一律返回业务码 404。导入的小程序记录可能仍有文本 `type="wechat"`。状态操作按数值渠道锁定行，只写 `status`，保留所有原字段，包括数字标识、旧文本渠道和提供商数据。相同且仍有效的状态重试不会更新行或重复审计。

[写服务](../src/services/admin/AdminLegacyWechatTemplateWrite.ts)与现代保存服务共用[来源锁和冲突查询](../src/services/order/OrderNotificationAdminService.ts#L226)。同一渠道的相同标识只能有一个启用来源。启用时必须有有效标识和非空白的提供商 ID，并符合事件渠道策略。旧接口遇到来源重复、配置缺失或锁冲突返回业务码 409。非法请求或不受支持的事件渠道返回 400。

| 渠道 | 需防止同时启用的来源 | 使用证据 |
| --- | --- | --- |
| 小程序 | `3098` 与 `order_user_groups_success` | [成团投递](../src/services/order/OrderNotificationOutboxService.ts#L1060) |
| 小程序 | `1470` 与 `user_extract` 或 `user_balance_change`。两个文字事件可彼此并存 | [提现通知选择](../src/services/user/WithdrawalEffectsService.ts#L85) |
| 公众号 | `51729` 与 `user_extract` | [提现成功通知](../src/services/user/WithdrawalEffectsService.ts#L145) |

[事务](../src/services/admin/AdminAuthorityWriteService.ts)在权限表屏障内核对登录凭证和实时角色。按确定次序取得同渠道相关标识的事务级 advisory 锁，启停再锁定目标行，变更时只追加一条 `system_log` 记录，类型 `template_write`。动作摘要只有 `id,type,status`。提交前执行延期约束，复核模板、审计、来源唯一性和权限。审计丢失、数据被篡改或撤权都会使业务写入和审计一起回滚。

## 影响和验证边界

本地目录的变化会影响[尚未生成投递记录的事件](../src/services/order/OrderNotificationOutboxService.ts#L907)和[小程序公开订阅模板 ID 查询](../src/services/system/PublicBootstrapCompatibilityService.ts#L84)。启用不表示微信已批准或可用。已写入的[投递记录](../src/services/order/OrderNotificationOutboxService.ts#L988)保留原 `templateCode`，[消费方](../src/services/order/OrderNotificationDeliveryService.ts#L396)仍使用已记录的模板号。停用不会撤回已保存的投递任务。

[专项测试](../test/admin-legacy-wechat-template-write-http.test.ts)通过真实 Hono、JWT、SQL 和隔离内存 PostgreSQL 验证权限、旧表单、回执、导入行保护、重复状态、别名冲突和撤权回滚。使用合成的待处理投递及订单事件，检查事件配置、投递与出站表前后完全一致，禁止网络请求。覆盖两个入口的实际路径与占位路由。单连接测试不作独立连接锁竞争、原生运行角色权限或提供商可用性证明。

## 删除本地停用模板

[归档的路由正文](../audit/bargain-records-source-binding-20261027.json)第 425–443 行明确标注两类模板的删除动作。[导入字段](../scripts/data-migration/manifest.ts#L444)和[现有编辑器](admin-legacy-wechat-template-edit.md)确定本地主键、渠道和当前模板版本。没有旧 DELETE 的完整请求、应答或外部解绑证据。本次只删除所选的本地停用行，不调用微信或改写投递历史。旧页面需适配请求头。

| 方法与路径 | 另需的两个渠道权限 |
| --- | --- |
| DELETE `/adminapi/app/routine/:id` | routine_template.view 和 routine_template_delete.manage |
| DELETE `/adminapi/app/wechat/template/:id` | wechat_template.view 和 wechat_template_delete.manage |

- 非超级管理员还须有 notification.manage。仅限平台身份。数字菜单不授予删除权。打开对应 GET `/:id/edit` 取得响应头 ETag。具备删除权限、模板已停用且 notification_id 为空或 0 时才有机会取得版本。强版本绑定操作者、会话、数值渠道、主键、数据版本和完整行摘要，编辑表单的 version 不能代用。
- DELETE 原样传 If-Match 和小写 UUIDv4 的 Idempotency-Key，无正文、查询参数或租户头。成功返回 id、数值 type、request_id、replayed。相同管理员及会话重发同一请求时，核对回执和原编号仍然不存在。改用其他版本或目标须重新核对。
- [删除事务](../src/services/admin/AdminLegacyWechatTemplateDelete.ts)复核操作者，沿用[通知来源与别名锁](../src/services/order/OrderNotificationAdminService.ts)，按 legacy_type 锁定当前行。锁住通知配置的写入后复核事件、提供商模板编号及本地编号。两端引用字段均检查。通知配置超过 4096 行、编号列表无法辨认或存在引用时拒绝。编辑时停用后又启用再停用的模板也需重新读取。审计后再核对关联、行、权限与回执。冲突返回 409，目标缺失 404，审计不完整回滚。历史订单发送引用的是[独立通知快照](../src/services/order/OrderNotificationOutboxService.ts)，未删除或重排已有任务。
- 默认运行权限不变。管理员数据库连接单独选择 ADMIN_TEMPLATE_DELETE，才会[校验删除授权](../src/migrations/adminTemplateDelete.ts)，核对表结构、所有者、触发器、级联引用及直接且不可转授的唯一 DELETE 增量。无授权执行返回 503。没有对实际数据库授权。
- [合成 HTTP 测试](../test/admin-legacy-wechat-template-delete-http.test.ts)覆盖两类本地删除、撤权、版本变化、关联和回滚。[权限测试](../test/admin-template-delete-privilege.test.ts)检查角色隔离与表结构。单连接测试不能证明原生 PG16 多会话并发。

## 同步微信账号的模板编号

[旧路由原文](../audit/bargain-records-source-binding-20261027.json)第 348 和 350 行分别标明一键同步订阅消息、微信模板消息。[已签入的 app.js](../audit/wechat-menu-author-source-binding-20261027.json)第 29、39 行确认两个 GET 不带参数。[安装 SQL](../audit/product-unit-author-source-binding-20261026.json)第 10049 行起，`template_message` 区分渠道、模板编号、字段内容和微信 ID。预置消息已有字段占位符及业务编号，微信 ID 为空。小程序订阅选择器按业务编号读取启用行的 ID，投递服务也使用配置的微信 ID。未取得旧控制器方法体或完整报文，旧版是否会向微信申请新模板也未证实。本批同步账号中已添加的模板，未向微信新增、删除或发送消息。

| GET 路径 | 额外授权 | 微信目录与 ID 字段 |
| --- | --- | --- |
| `/adminapi/app/routine/syncSubscribe` | `routine_template.view`、`routine_template_sync.manage` | [小程序个人模板列表](https://m.w3cschool.cn/weixinapp/weixinapp-b1fi38xh.html)的 `data[].priTmplId` |
| `/adminapi/app/wechat/syncSubscribe` | `wechat_template.view`、`wechat_template_sync.manage` | [公众号已添加模板列表](https://www.xbcit.com/docs/a61k6vk1j9j9.html)的 `template_list[].template_id` |

- 仅平台管理员可操作。非根管理员还须有 `notification.manage` 和表中对应的两项授权。数字菜单不代授。旧调用方须增加 UUIDv4 的 `Idempotency-Key`，以及 `X-Admin-Confirmed`，取值为 `sync-templates:渠道:请求号`。渠道为 routine 或 wechat。拒绝正文、查询、预取、跨站、主体覆盖及 HEAD。响应禁止缓存。
- [微信目录读取](../src/services/wechat/WechatTemplateDirectory.ts)沿用各自应用凭据及按版本隔离的令牌读取器。只访问固定的微信令牌和目录地址，不跟随重定向。目录最多 500 条、1 MiB。令牌及目录请求共用 15 秒期限，不得超过当前登录有效期。缺配置返回 503，重复 ID、错误信封、越界和网络失败返回业务 502。未验证真实微信账号的接口可用性。
- [同步事务](../src/services/admin/AdminWechatTemplateSync.ts)只处理数值渠道 0 或 1 下的本地行。先在一致快照核对身份、权限、配置及本地目录，再从微信取目录，等待网络时不占数据库事务。取令牌后和写入前重新核对。写入时持有渠道配置共享锁和模板表短时写锁，复核版本和完整目录。账号及模板发生变化、匹配不唯一、编号被占用或与启用的别名冲突，整批拒绝。目录上限 500 条、序列化后 2 MiB。
- 仅在现有 ID 为空或未见于远端目录时，根据标题及完整内容匹配。换行和字段前的中英文冒号作等价处理，字段名、顺序和文案必须一致。同标题或同业务编号不足以改写。未匹配保留原值，已关联 ID 与字段冲突时报错。只更新 `tempid`，启停状态、旧标识、场景、示例及字段映射均保持原样。已启用模板的新 ID 可供后续通知使用。
- 回执含 `request_id,channel,local,remote,updated,current,unmatched`。管理员日志仅存请求标识、渠道和计数。同一管理员同渠道同请求号在日志保留期间再次提交返回 409。写后复核整张渠道目录、凭据、授权和日志，异常回滚。[提供商模板面板](../../view/admin-ts/src/components/WechatTemplateSync.vue)分渠道确认，显示结果并刷新变更，切换会话、撤权或离开页面时丢弃未完成的结果。
- [合成联测](../test/admin-wechat-template-sync-http.test.ts)使用隔离 PostgreSQL、实际后台路由和模拟微信请求。覆盖不同应用和渠道、漏权及撤权、字段错配、提供方异常、审计干扰、重复提交及商城订阅 ID 读回。未联调外部服务或修改运行身份。
