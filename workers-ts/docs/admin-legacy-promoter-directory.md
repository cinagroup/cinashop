# 平台推广员名册与当前下级

[旧菜单调查](../scripts/admin-supplier-agent-frontend-parity-audit.ts#L141)记录了日期、昵称、下级查询和导出。[现行页面](../../view/admin-ts/src/pages/agent/AgentList.vue)展示注册时间和推广人数，继续请求原来的 /spread/list。该列表的缓存人数不能证明推广资格。[申请审核](../src/services/agent/PromoterApplicationService.ts#L391)通过时写入 is_promoter，[会员推广查询](promoter-people-contract.md)以当前 spread_uid 区分一级、二级。下列后台合同组合使用这些证据，未取得旧 PHP 的逐字段样本。

## 访问和数据范围

五个 GET 均使用后台身份、独立明示权限 `promoter_directory.view`，并要求 `distribution.view` 和 `user.view`。后两项沿用管理权继承。旧数字菜单不会产生新权限。按现行规则超级管理员免角色键检查，所有人都必须是平台范围。只读快照内复核管理员和会话，返回前再核对期限，响应禁止缓存。未登录、跨身份、缺权、参数错误和不可见主体分别保留原有错误。

只读未删除的普通平台用户，两种删除标记同时检查。事业部、代理商、员工、关联管理员及合作方在每一层都排除。排除本人和返回直接上级的畸形关系。仅按当前关系计数，不读历史推广流水。疑似联系方式、链接、控制字符等昵称显示为空。为避免用关键词和总数推断隐藏值，搜索仅匹配不含联系方式特征、由可打印 ASCII 及约定中日韩字符组成的昵称。其他文字仍可在无关键词查询时显示。账号、电话、头像、佣金、消费和订单均不在响应中。

## 参数与结果

所有路径以 /adminapi 为前缀。page 默认 1，最大 500。limit 默认 20，最大 100。统计校验分页但忽略分页结果。keyword 或 nickname 至多给一个，最长 64 个字符，百分号和下划线按字面匹配。start 和 stop 同时传上海整日闭区间秒值或双零。拒绝未知键、重复键、非规范整数和越界值。

| GET 路径 | 口径和响应 |
| --- | --- |
| /agent/index | 仅 is_promoter=1，含停用状态。按注册 add_time 和 UID 降序，返回 count、分页和 list。每行含 UID、昵称、状态、注册秒值、当前直属人数，时间和人数有两种命名。 |
| /agent/statistics | 同名单、同筛选。返回总人数、启用和停用人数，以及 spread_open=1 人数。 |
| /agent/stair | 必传已启用推广员 uid。grade 取 0 或 1，默认一级，1 对应二级。按建立关系的 spread_time 和 UID 降序，返回下级 UID、昵称、状态、推广资格、注册及建立关系时间。 |
| /agent/stair/statistics | 同下级范围和日期，count、enabled、disabled 为筛选后人数。total 与 total_level 为未筛选的一、二级人数。 |
| /user/spread_list/:id | 已启用平台用户详情仅查直属下级，允许查看已退出推广的用户当前关系。不能用 uid 或 grade 覆盖主体和层级。 |

[实现](../src/services/admin/AdminLegacyPromoterDirectory.ts)和[合成 HTTP 回归](../test/admin-legacy-promoter-directory-http.test.ts)覆盖从申请审核到名册、无下级与缓存误差、跨主体、日期端点、匿名和撤权、会话释放及无外发。两条[下级订单报表](admin-video-agent-legacy-evidence.md)还缺订单与佣金归属证据，继续待补。
