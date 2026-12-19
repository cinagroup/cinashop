# 赠送分销等级

[旧路由清单](../audit/legacy-route-authority.json)原第 297、299 行及[菜单 1000、1001](../audit/wechat-menu-author-source-binding-20261027.json)确认 `AgentManage/getLevelForm` 和 `giveAgentLevel` 是分销等级赠送。[自动升级服务](../src/services/agent/AgentLevelTaskService.ts)按用户 `agent_level` 关联的等级序号计算已获等级。展示等级任务时，达到该等级即可按已获得处理。它与[普通会员等级](admin-legacy-user-level-grant.md)及付费时长分开。未取得旧批量请求或逐字段响应样本。本次按以下单个用户的兼容合同执行。

## 调用

- 从[平台推广员目录](admin-legacy-promoter-directory.md)选择一个 UID 后，GET `/adminapi/agent/get_level_form?uid=17`。表单含隐藏的 `uid` 和 `revision`、单选 `level_id`、相对路径 `agent/give_level` 和方法 POST。不回显用户账号、余额、联系方式、任务明细或佣金金额。
- POST `/adminapi/agent/give_level` 使用表单三项值，UTF-8 JSON 对象最多 1024 字节。两个编号可用正整数或对应的规范十进制字符串。禁止额外字段、重复键、查询参数、主体头和批量 UID。成功返回 `uid,level_id`。重发旧版本返回冲突，调用端可重新读表单或用户等级核对结果，不会二次赠送。
- 仅总平台身份。普通账号须同时持有 `agent_level_gift.manage`、`distribution.manage`、`agent_level.manage` 和 `user.manage`。新增权限无数字菜单别名，获取表单与提交同权。所有响应禁止缓存。

## 事务

[处理服务](../src/services/admin/AdminLegacyAgentLevelGift.ts)只面向启用、分销开放、未删除且无事业部、员工等关联的已认定推广员。全局分销开关必须开启，两个比例必须唯一、有效，计入分销等级的最高上浮后合计不超过百分之百。最多 200 个未删除等级、1000 个未删除任务、2048 条该用户的任务记录。超过容量、当前分销等级引用异常或[目录](../src/services/admin/AdminDistributorLevelService.ts)出现重复级别、任务错属或阈值顺序异常均阻断。只提供启用且序号严格升高的目标等级，按级别比较，不能按主键大小替代。

- 只读快照签发的版本绑定管理员和会话、UID、用户行、等级与任务、已有完成记录和分销设置。写入时保护配置，按自动升级相同的目录共享锁、用户事务锁和用户行锁顺序重新读取并验证。目录和任务的并发写入仍须遵守同一锁协议。
- 仅更新 `user.agent_level`。审计写入管理员、目标 UID 和前后等级编号，变更后重新检查权限、其他用户列和关联数据。审核记录被改动、目标漂移及提交前撤权都会回滚。
- 不生成任务完成记录，不改余额、推广关系、普通会员等级、既有订单和佣金。后续[订单计算](../src/services/order/OrderBrokerageService.ts)根据当时有效的分销等级读取上浮。此处未调用任何交易服务。
- [合成 HTTP 回归](../test/admin-legacy-agent-level-gift-http.test.ts)用真实权限和 SQL 检查资格、输入、旧版本、重试、事务回滚及赠送后的升级算法。未验证多连接原生 PostgreSQL 的并发时序。
