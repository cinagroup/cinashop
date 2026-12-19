# 后台短视频与分销员报表待核合同

以下路径的动词、参数名和控制器来自 `audit/legacy-route-authority.json`。该文件能确定调用入口，不能确定业务字段和授权。以下保留第九批核对时的 21 项缺口。第十九批已接入[名册、下级及两组人数统计](admin-legacy-promoter-directory.md)，第二十四批已接入[公开短视频及评论读取](admin-legacy-short-video.md)，第二十五批已接入[受限推荐及显隐](admin-legacy-short-video.md#推荐和展示)，第二十七批已接入[下级付款订单及同口径统计](admin-legacy-promoter-directory.md#下级付款订单)。第三十二批已接入[无子回复的评论删除](admin-legacy-short-video.md#删除没有子回复的评论)。第五十二批接入[强制下架和软删除](admin-legacy-short-video.md#强制下架与软删除)。第五十三批接入[描述和排序保存](admin-legacy-short-video.md#保存已有视频的描述与排序)。第八十四批补[隐藏视频审核通过](admin-legacy-short-video.md#隐藏视频审核通过)，当时余 4 条评论操作。以下保留初查时的问题。

第九十批接入[管理员回复和平台示例](admin-legacy-short-video.md#管理员回复和平台示例)四项。原表中 21 个方法和路径均已有业务处理器。下表保留历史调查问题，具体适用范围见各批合同。

## 短视频管理

前缀为 `/adminapi/marketing/video`，共 15 条。表内行号对应清单标注的 Admin 来源行。

| 行号 | 动词和后缀 | 仍需核实 |
| --- | --- | --- |
| 1151、1153 | GET `/index`、GET `/info/:id` | 列表的发布主体、审核筛选、排序、总数和详情的素材访问范围。 |
| 1155 | POST `/save/:id` | 创建标识、主体与商品归属、视频和封面素材约束、保存后审核状态。 |
| 1157、1159 | GET `/set_status/:id/:status`、GET `/set_recommend/:id/:recommend` | 已接入已审核的平台视频。跨主体管理、任意隐藏稿件发布均未授权。 |
| 1161、1163、1165 | GET `/verify/:id/:verify`、GET `/take_down/:id`、DELETE `/del/:id` | 审核值域、下架与隐藏的区别、删除后的关联数据和计数处理。 |
| 1168、1170、1174 | GET `/comment`、GET `/comment/reply/:id`、GET `/comment/get_reply/:id` | 回复表单和回复列表各自的参数、返回字段、用户及位置数据的可见范围。 |
| 1172、1176 | POST `/comment/reply/:id`、DELETE `/comment/:id` | 管理员回复归属、父子评论处理、计数与删除边界。 |
| 1178、1180 | GET `/comment/fictitious/:video_id`、POST `/comment/save_fictitious` | 表单、可用身份、展示标识、授权和审核规则。 |

`src/models/schema/short_video.ts` 注明旧安装脚本和公开数据字典均缺少对应表定义。现有兼容列 `type`、`relation_id`、`is_show`、`is_verify` 等不能推出后台管理权限和状态迁移规则。现有商品视频上传权限与 `CommerceSettings.vue` 的 `video_func_status` 开关也不能授权平台审核或代理用户发言。

`src/services/activity/ShortVideoService.ts` 与 `test/api006-short-video-compatibility-migration.test.ts` 对应前台内容流。普通列表筛选可见视频，前台有播放记录逻辑。`info(id)` 排除给定 ID 后随机推荐另一条视频，不能作后台详情。`deleteComment` 按当前用户身份删除本人评论。直接套用这些处理器会改变对象或权限范围。需先补齐后台调用、权限和变更合同，再为四个有写入语义的 GET 增加显式确认和防预取约束。

## 分销员及下级报表

前缀为 `/adminapi/agent`。下列五条统计及下级查询与相邻列表 `GET /index` 分开核对，均属 `AgentManage`。

| 行号 | GET 后缀 | 仍需核实 |
| --- | --- | --- |
| 245 | `/index` | 推广员资格与名单口径、日期锚点、手机号等字段的可见范围。 |
| 249 | `/statistics` | `get_badge` 顶部指标和列表筛选的关系。 |
| 251、253 | `/stair`、`/stair/statistics` | 目标用户标识、层级、当前上下级关系或历史记录、筛选前后人数和统计金额。 |
| 255、257 | `/stair/order`、`/stair/order/statistics` | 订单归属、拆单、删除、退款、时间范围及佣金处理，统计是否和明细同口径。 |

`audit/admin-legacy-supplier-agent-route-parity.json` 将原菜单 `agent-agent-manage` 对照为部分覆盖，明确列出人群口径和下级、订单查询缺口。现行 `AgentList.vue` 使用推广人、佣金列表。`AdminCrudController` 的 `/spread/list` 以 `spread_count > 0` 筛选且含账号和电话，不能据此推定旧名单或这些下级报表的授权。`docs/admin-division-statistics-read-contract.md` 记录的同名页面对应事业部，权限和统计对象均不同。

`docs/promoter-people-contract.md` 的本人报表以当前 `user.spread_uid` 查关系，用 `spread_time` 筛选人员，消费汇总取 `pid IN (0,-1)`，佣金另取原始 `pid = 0`。`docs/promoter-orders-contract.md` 的本人订单按五类佣金归属查询且取 `pid >= 0`，包含物理子单。两者不能同时充当后台下级订单和徽标的依据。还需后台调用或受控样例确认角色可查询的用户范围、实际参数和列表与统计成对的响应。
