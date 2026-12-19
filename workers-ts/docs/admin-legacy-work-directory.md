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

## 渠道码名称和归档

[路由第 212 行](../audit/legacy-route-authority.json#L5001)给出 ChannelCode 资源的修改与删除。[旧页面调查](../scripts/admin-work-frontend-parity-audit.ts#L100)记录名称、分类、状态和删除操作。[客户事件处理](../src/services/work/EnterpriseWechatContactActionService.ts#L375)按 channelCode- 加本地 ID 关联未删除渠道。以下为本地目录兼容范围，尚无旧完整表单或远端撤销凭据。

- 先用 [GET /adminapi/work/channel/code/:id](admin-legacy-work-history.md) 取得响应头 ETag，写入时原样放入 If-Match。版本签名绑定会话、渠道码和分类行版本。仅限平台根分类下未归档的渠道，要求平台管理员同时持有 work_history.view、enterprise_wechat.manage 和对应的单项权限。单凭菜单编号不能授权。
- PUT 同路径需要 work_channel_name.manage，最多 512 字节 JSON，仅含 name。名称 1 至 50 字符，沿用详情的安全名称规则并拒绝与其他现役渠道同名。仅更新本地名称和更新时间。同名重提无变化，不增加日志。
- DELETE 需要 work_channel_archive.manage，空正文。限状态 0、固定类型 0、无远端配置编号或二维码、无成员或备用成员、无欢迎内容、标签、上限和客户计数的本地表头。[写事务](../src/services/admin/AdminLegacyWorkChannelWrite.ts)锁定渠道和两张客户关联表，存在历史或当前关联即拒绝。仅写入删除与更新时间，保留分类、轮值、限额和历史行，不更改企业微信状态。
- 两项返回 id、changed、archived、remote_modified。写后回读目标、分类、审计和授权，失败回滚。[隔离 HTTP 测试](../test/admin-legacy-work-channel-write-http.test.ts)核对并发版本、权限分离、拒绝远端字段、客户关联及触发器篡改。未开放 POST 创建、轮值编排或远端写入，原下划线路径的 501 保护不变。
