# 企微客户群发和客户群群发历史详情

[旧路由快照](../audit/legacy-route-authority.json)登记了 GroupTemplate 的两项读取。[页面能力记录](../scripts/admin-work-frontend-parity-audit.ts#L135)、[导入清单](../scripts/data-migration/manifest.ts#L803)和[现有群发目录](../src/services/work/EnterpriseWechatCatalogService.ts#L1323)给出任务类型、列表、筛选和预览依据。

| Admin GET | 本地表 work_group_template | 对应列表 |
| --- | --- | --- |
| `/adminapi/work/group_template/:id` | 客户群发，type 为 0 | `/adminapi/work/group_template?type=0` |
| `/adminapi/work/group_template_chat/:id` | 客户群群发，type 为 1 | `/adminapi/work/group_template_chat` |

[处理器](../src/controllers/api/v1/AdminLegacyWorkTemplateHistoryController.ts)只接收规范正整数本地 ID，不接收查询参数。不存在或任务类型不符均为业务 404。[历史授权](../src/services/admin/AdminLegacyWorkHistoryRead.ts)要求平台范围，非超级管理员须显式持有 work_history.view 并有 enterprise_wechat.view，后者可由目录管理权继承。仅有旧数字菜单或目录权限无法打开详情。读操作在同一只读快照内核验角色和会话期限，响应禁止缓存。

返回本地任务名称、类型、调度和时间、筛选及失败标志。员工、包含和排除的标签以及失败收件人各自按 JSON 数组或逗号分隔项计数，保留重复，空值为 0。无法解析的数组、空条目和超过 64 KiB 的输入返回 null，不能把导入异常当作无人接收。普通正文预览按 Unicode 码点截取 180 个，另给截断和隐藏标志。结构化内容、链接、疑似令牌及长数字不作预览。此规则只用于限制展示，不能证明任意自由文本已匿名。外部 ID 列表、失败原文和时间条件原文不返回。

[合成 HTTP 测试](../test/admin-legacy-work-template-history-http.test.ts)覆盖按类型隔离、权限撤销、归档异常、无外发、数据不变和原有不可用写路径。这里没有恢复旧编辑器或发布权限。[运行角色表清单](../src/migrations/runtimeBusinessPrivilegePlan.ts)尚未给 Admin 读取 work_group_msg_task 及 work_group_msg_relation 的权利，员工和收件人明细四项仍待核实，不从任务计数推算。

## 按群主选择客户群

清单第 165 行的 GET `/adminapi/work/group_template_chat/getOwnerChatList` 对应[群群发创建页](../scripts/admin-work-frontend-parity-audit.ts#L155)的群主和群聊选择。固定路径优先于模板编号。此处提供[本地历史查询](../src/services/admin/AdminLegacyWorkOwnerChats.ts)，不证明实时群状态，也不签发发送权限。

- 沿用平台 work_history.view 与 enterprise_wechat.view 两项授权、限时只读快照、期限复查和禁止缓存。平台企业配置必须唯一有效。仅核对企业标识，既不查询应用密钥也不调用远端。成员或群目录已切换到新来源、已有当前投影、成员别名或群同步记录时拒绝历史回退。
- 群主为启用且状态为 1 的成员，同一企业的群 owner 必须精确匹配其唯一 userid。企业内重复群标识、空标识、越界状态和负人数排除。可按本地成员主键 owner_id 和导入的原始 status 0 至 255 筛选。找不到可用群主返回 404。有效成员没有群时是空列表。
- 按更新时间、群记录主键降序。page 默认 1、limit 默认 20 上限 100，偏移至多 10000。返回范围内群数 count、去重群主数 owner_count、分页和 list。每项含本地群及成员编号、过滤过的群名、历史人数、状态及更新时间。不传企业号、外部员工或群标识、负责人资料、公告和管理员列表。
- [合成 HTTP 回归](../test/admin-legacy-work-owner-chats-http.test.ts)核验静态路径、数字菜单隔离、撤权、企业与群标识冲突、来源变化、无写入和缺表错误。发送和群发投递结果仍各自待核。
