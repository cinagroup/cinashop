# 企业微信旧目录入口

[路由记录](../audit/legacy-route-authority.json)区分 Department/index、GroupChat/chatMember、ChannelCode 资源和 GroupTemplate 资源。按[旧页面审计](admin-work-route-parity.md)、[页面证据](../scripts/admin-work-frontend-parity-audit.ts)和[现有目录服务](../src/services/work/EnterpriseWechatCatalogService.ts)接入四个 GET。当前管理端仍可使用原有目录。接口沿用 TS 的脱敏投影，未取得旧响应逐字段样本，未改变管理页面。

| 路径 | 筛选及边界 |
| --- | --- |
| `/adminapi/work/department` | 按可选的 corp_id 读取部门目录，保留父部门、排序、负责人数量和截断标记。最多 500 条。公司标识脱敏，不公开负责人清单。与 Member/getMemberTree 这一独立动作分开。 |
| `/adminapi/work/group_chat/member` | 旧按钮有以查询参数传 id 的记录，旧参数对应关系存在疑点。当前明确要求 id 或 group_id 其中一个，代表目录本地正整数群 ID，支持 status 和分页。用户标识与 unionid 脱敏，不返回邀请人。 |
| `/adminapi/work/channel/code` | 有效渠道码只取未删除数据。按类别浏览，名称或 type 搜索时跨类别，显式 type=0 也是搜索。支持 status 和分页，沿用渠道码目录的字段投影，隐藏账号列表和远端配置编号。 |
| `/adminapi/work/group_template_chat` | 在客户群发历史内固定 type=1，不能混入发给单个客户的 type=0 历史。支持名称、客户范围、分页和[上海时区历史时间过滤](../../view/common/workGroupTemplateHistoryTime.ts)。只返回失败标记，不返回外部联系人标识或服务商错误详情。 |

权限为平台管理员 `enterprise_wechat.view`，沿用原有管理权继承与数字菜单规则。入口不增加授权，角色、账号归属和会话在可重复读的只读事务中复核。部门及群成员均走原有当前数据校验。存在新同步记录且当前来源未获启用时，返回受阻标记，禁止退回过期导入记录。只读接口不连接外部服务，不触发欢迎语、同步、发信或加群操作。

分页默认 20，最大 100。不接受正文、未知字段、冲突 ID、坏编码或任意重复键。仅允许群发历史用成对的 time[] 指定范围，不能混用不同的时间写法。详见[真实路由、合成角色及 PostgreSQL 测试](../test/admin-legacy-work-directory-http.test.ts)。

第十四批已接入[本地渠道分类及批量归类](admin-legacy-work-channel-category.md)。第十五批增加[渠道码和自动拉群详情](admin-legacy-work-history.md)、[两类群发详情](admin-legacy-work-template-history.md)和[朋友圈投递记录](admin-legacy-work-moment-results.md)。历史查询要求额外的历史查看权，投递记录还要逐项验证企业、员工和客户来源。

单群[趋势概览和每日统计快照](admin-legacy-work-history.md#每日统计快照)已分别按加入时间和统计记录读取。[群发员工和收件记录](admin-legacy-work-template-history.md#员工任务和收件记录)按企业和消息关系核验。[渠道关联客户](admin-legacy-work-history.md#渠道关联客户)使用已核验的导入历史，[欢迎语详情](admin-legacy-work-history.md#欢迎语详情)使用当前企业的所有权证明。远端同步、群发与客户变更另需确定企业身份、执行权限和幂等回执。这里不从全局统计反推任一对象的历史。
