# 企微渠道码和自动拉群历史详情

[旧资源清单第 212 行](../audit/legacy-route-authority.json#L4993)和[第 169 行](../audit/legacy-route-authority.json#L4813)登记了下列两项。路径里的 `:id` 为已导入记录的本地主键，不接受外部配置号、企业标识或用户账号。

| Admin GET | 详情来源 | 业务范围 |
| --- | --- | --- |
| `/adminapi/work/channel/code/:id` | [work_channel_code](../src/models/schema/work.ts#L20) 和 [category](../src/models/schema/catalog_templates.ts#L20) | 名称、分类名、类型、状态、分配成员条目数、是否配置备用成员、验证和上限开关、欢迎语类型、配置标志、新增客户数、创建及更新时间 |
| `/adminapi/work/group_chat_auth/:id` | [work_group_chat_auth](../src/models/schema/work.ts#L187) | 规则名、自动拉群设置、群名、原记录的 `group_num`、是否配置群选择和标签、创建及更新时间 |

[前端能力对照](../scripts/admin-work-frontend-parity-audit.ts#L100)记录了旧页面的渠道码配置和[自动拉群设置](../scripts/admin-work-frontend-parity-audit.ts#L118)。[现有目录服务](../src/services/work/EnterpriseWechatCatalogService.ts#L1110)提供本地字段及未删除语义。没有证据表明旧页面的完整编辑协议与这些读取字段一致。这里提供独立可查的历史详情，没有增设写入或承诺原页面的编辑、下载及同步流程。

## 范围和授权

- 仅限平台 Admin。非超级管理员需单独授予 `work_history.view` 并具有 `enterprise_wechat.view`。目录查看、管理、分类管理、数字菜单或单独历史权都不能替代两项能力。拒绝事业部、外部关联和非管理端身份。共用[只读授权](../src/services/admin/AdminLegacyWorkHistoryRead.ts)在同一只读可重复读事务内校验账号、权限、令牌和到期时间。
- GET 和 HEAD 同权，响应禁止缓存。要求规范正 int32 ID，不接受查询参数或正文。无效输入返回 400。未找到、已删除或归属不合的记录均返回 404。两表均严格要求 `delete_time IS NULL`，历史零值不视作未删除。
- 渠道分类必须存在，主键为正数，且同时满足 `group=4, type=0, owner_id=0, relation_id=0`。跨分类域、无分类或缺分类的渠道不回退到全局目录。自动拉群表没有可用于关联当前企业的身份列，详情仅读本地平台记录，不用群号或配置号推定企业归属，不关联企业现况表。
- 两者都标识 `catalog_authority=postgresql_imported_history`、`remote_write_authority=not_migrated_requires_idempotent_outbox` 和 `pii_display=masked`。不返回源主键、外部 ID、成员账号、标签内容、配置号、码图、URL、票据或欢迎语原文。展示名称只接受常见文字、数字和有限标点，疑似链接、联系方式、结构化载荷及长密钥样式省略为留空。已有列表的字段合同未随详情调整。

## 计数和未开放部分

[查询实现](../src/services/admin/AdminLegacyWorkHistory.ts)中，`assigned_member_count` 只统计渠道表头 `userids` 的非空 CSV 项或合法 JSON 数组条目。重复值分别计数，空字段为 0，无法解释的结构返回 null。统计不证明当前人员身份或可接待性。备用成员、欢迎语、群选择和标签只在 SQL 中判断有无非空白内容。配置标志不证明远端有效，也不解读原始内容。自动拉群的 `group_num` 直接取历史列，不推算实时成员数或剩余容量。

[导入清单](../scripts/data-migration/manifest.ts#L510)要求轮值和限额按多重集保留重复行，轮值沿用原列名 `wokr_time`。当前 [Admin 运行权限](../src/migrations/runtimeBusinessPrivilegePlan.ts#L70)能读取渠道、分类和[自动拉群](../src/migrations/runtimeBusinessPrivilegePlan.ts#L97)，没有读取 `work_channel_cycle` 和 `work_channel_limit` 的授权。本次不查询或变更这两表，也不虚构空明细、推导轮值时间和限额，详情只提供渠道表头已有的上限开关。远端操作仍受既有写入边界约束，没有调用企业微信、读凭据或新增投递。

[隔离合成 HTTP 测试](../test/admin-legacy-work-history-http.test.ts)挂载真实路由、JWT 和授权，只建立所需业务表及权限表。覆盖两项独立授权、撤权、平台范围、分类归属、删除时间、重复条目、敏感载荷、缺表、原写入拒绝、无外联及业务数据不变。

## 单群统计概览

`GET /adminapi/work/group_chat/statistics?id=21&time=2024/02/29-2024/03/01` 按本地群主键查询。要求平台 work_history.view 与 enterprise_wechat.view，复用群目录的企业配置与历史来源检查。企业不符、同企业重复群标识或当前投影已存在时不返回统计。不输出群名、成员标识或联系方式，不调用远端。

按 PHP `WorkGroupChatServices::getChatStatistics` 及 `WorkGroupChatMemberDao`，两条序列均按 **join_time** 分组，status=1 和 0 分别计数。因此 `toDayReturn` 是今天加入且当前为退群状态的记录数，不能解读为今天实际发生的退群事件。群总数取导入群记录，今日卡片独立于趋势筛选。使用上海时区，today/yesterday 按小时、year/last year 按月、week/last week/month/last month 和自定义日期按日。日期区间含末日，最多 366 天。未传 time 或空串时读取历史，超过 366 个日期拒绝而非截断。两条序列按时间并集对齐，单侧缺失补零。见[隔离测试](../test/admin-legacy-work-chat-statistics-http.test.ts)。

## 相邻读取的证据和进度

[页面对照记录](admin-work-route-parity.md#L22)指出，旧渠道和客户群按钮的查询参数 `id` 与服务端合同仍需核实。以下操作按各自来源复核。

- [渠道关联客户](../audit/legacy-route-authority.json#L4957) `GET /adminapi/work/channel/code/client` 的目标是具体渠道的客户清单。运行角色可读渠道、[跟进历史](../src/models/schema/work.ts#L105)和本地客户。渠道行缺企业标识，跟进记录中的 `state` 不能单独证明同一企业。[回调状态解析](../src/services/work/EnterpriseWechatContactActionService.ts#L184)识别 `channelCode-N`，但[来源验证](../src/services/work/EnterpriseWechatCallbackAppliedSource.ts#L66)还要求同企业生效绑定。没有可供该读取使用的已授权绑定证据，也缺客户去重、已删除跟进及筛选口径。[成员累计跟进数](../src/services/work/EnterpriseWechatChannelCodeContract.ts#L54)包含其他渠道和已删除跟进，不能据此还原渠道客户。
- `GET /adminapi/work/group_chat/statisticsList` 对应 `WorkGroupChatStatisticServices::getChatStatisticsList`，依赖独立日统计表。表已在[导入清单](../scripts/data-migration/manifest.ts#L792)登记，但[运行角色](../src/migrations/runtimeBusinessPrivilegePlan.ts#L175)未获 `work_group_chat_statistic` 的 SELECT。第九十七批按[每日统计快照](#每日统计快照)接入。原始运行角色仍拒绝这张表，未执行任何真实授权。
- [欢迎语详情](#欢迎语详情)在第一百零九批接入。企业身份、正文及附件权限和版本按已提交的编辑器协议验证。

## 每日统计快照

[旧路由第 151 行](../audit/legacy-route-authority.json#L4714)将 `GET /adminapi/work/group_chat/statisticsList` 映射到 `GroupChat/chatStatisticsList`。[统计页面记录](admin-work-route-parity.md#L18)要求单群每日新增和退群明细。[控制器](../src/controllers/api/v1/AdminLegacyWorkHistoryController.ts)和[查询](../src/services/admin/AdminLegacyWorkChatStatistics.ts)与趋势概览共用企业配置、历史来源与本地群唯一性检查。平台账号需历史详情和企微目录查看权限，数字菜单不授予历史详情。当前投影已存在、来源切换、跨企业、同企业标识重复或群不存在时拒绝。GET 与 HEAD 禁缓存。

* `id` 必填，为本地群主键。`time` 沿用上方概览的上海时区、日期对及预设范围。查询独立统计表的 `create_time`，按时间及记录主键倒序，保留同日多条原始记录。`page`、`limit` 默认 1、20，每页最多 100，最大偏移 10000。查询总量和分页共用只读快照。字段名采用[导入模型](../src/models/schema/work.ts#L233)，未取得逐字段 PHP 响应。
* 返回 `list,count,page,limit,time_basis,catalog_authority`。每条保留记录 ID、日期、四个计数和创建、更新时间。不输出外部群号、成员或企业编号。群成员加入时间不能反推当日退群数。仅有效群无匹配记录返回空列表。来源缺表、无 SELECT 或所选范围有负数计数等异常时返回 503。
* [可选权限检查](../src/migrations/adminWorkDailyReader.ts)只在独立后台连接审计显式传入 `ADMIN_WORK_DAILY_READER` 时启用。检查维护者、表结构、角色和唯一的 SELECT 授权，再接受该项参与整体权限对账。普通审计、历史版本、App 和默认建库均未扩权。该选项不授予数据库权限。正式启用仍需独立授权并在目标 PG16 连接验收。
* [HTTP 合成测试](../test/admin-legacy-work-chat-statistics-http.test.ts)检查跨企业、时间边界、授权撤销、来源变更和异常快照。[权限测试](../test/admin-work-daily-reader.test.ts)在隔离内存库检查越权、结构变化与默认权限。

## 欢迎语详情

冻结的 admin.php 第 179、182 行确认 `GET /adminapi/work/welcome/:id` 和“获取创建欢迎语”。[处理器](../src/controllers/api/v1/AdminWelcomeReadController.ts)采用[仓库中的编辑器读取协议](../../view/admin-ts/src/utils/welcomeCrudProtocol.ts)。没有旧 PHP 正文和旧页面消费版本的证据，不能据此宣称逐字段等价。

- 仅平台管理员可读。除平台超级管理员，需直接授予 `work_welcome_detail.view` 和 `enterprise_wechat.view`（后者可由管理权限继承）。数字菜单不授予详情权。事务内在权限屏障及菜单锁下重验会话、实时角色及归属。
- 编辑器先取 `GET /adminapi/work/welcome/context` 返回的本人、企业与配置摘要，再以 `GET /adminapi/work/welcome/reservation` 查询本人未完成的操作。第二步沿用恢复流程的 `enterprise_wechat.manage` 要求，有未完成操作时客户端暂停读取。这两条 TS 辅助路径单列，不计入旧接口。只读调用方可以直接用上下文请求详情。
- 详情只接受规范正整数 ID 和带双引号的 `If-Welcome-Context`。锁内核对配置，调用 `wcb_welcome_read_v220` 校验企业所有权及摘要。响应包含版本 ETag、所有权摘要、正文、附件、成员和排序。所有成功响应均保留 `authorization=HOLD`，禁缓存。拒绝查询参数和外部指定企业。配置摘要变化返回 409，归属校验失败或记录不可用返回 404，缺失数据库前置条件或回执不合法返回 503。不按裸 ID 回退。
- [合成测试](../test/admin-welcome-detail-http.test.ts)使用真 JWT、权限、配置表、菜单锁、客户端协议和隔离 SQL 函数替身。未安装 PG16 专用所有权及预留函数，未验证托管身份或真实授权。缺少对应配置或授权时拒绝服务。未接通页面写入、预留写入、外部媒体或发送。
