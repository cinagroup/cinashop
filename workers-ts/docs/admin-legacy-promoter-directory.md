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

## 推广员名册导出

[旧导出清单第 613 行](admin-remaining-export-evidence.md)和分销管理页的导出动作对应 `GET /adminapi/export/userAgent`。本次提供名册导出，不提供佣金、订单、账号、电话或下级身份。保留原页面和现代列表。没有证据证明旧文件表头和格式与当前投影逐字一致。

- 在三项名册权限之外还要求显式 `promoter_directory.export`。入口和只读事务内分别校验，导出权限不反授名册、用户或分销权限。旧菜单地址和数字编号不能授予导出。HEAD 等同授权并省略正文。
- 和名册共用同一筛选、注册日期、当前关系人数与顺序。只收 keyword 或 nickname 以及 start、stop。不允许分页、指定用户、改列或传主体。超过 1000 行整份拒绝，空名单返回表头和空数组。结果行数与受限计数不一致时失败。
- 复用[物流及答卷](admin-legacy-reference-export.md)的[完整文件响应](../src/services/admin/AdminLegacyBoundedExport.ts)。返回 filename、header、filekey、export、bounded。五列依次为 UID、昵称、上海注册时间、账号状态和直属推广人数。单元格阻止公式执行，响应大小上限 4 MiB，不生成外部文件或下载地址。
- [名册测试](../test/admin-legacy-promoter-directory-http.test.ts)覆盖授权组合、事务时撤权、无下级和停用人员、精确列值、脱敏、公式及 1000 与 1001 条边界。[导出授权测试](../test/admin-legacy-export-permissions.test.ts)同时核对菜单、授权树和不可越权转授。

## 下级付款订单

旧清单第 255、257 行和[旧菜单核对](admin-supplier-agent-route-parity.md)记录了推广员下级订单和统计。现在 GET `/adminapi/agent/stair/order` 和 GET `/adminapi/agent/stair/order/statistics` 提供范围一致的平台付款查询。选择以下口径是为了能按支付单核对当前下级的消费。旧页面所有查询参数、统计字段和佣金算法仍无完整证据。

- 普通管理员在名册权限外还须有 order.view 和独立的 promoter_orders.view。数字菜单不新增后者。入口、同一只读快照中的权限复核、账号和到期校验与名册相同。
- 使用下级列表的 uid、grade、分页、昵称和上海日期参数。日期改用付款时间 pay_time。grade 为 0 时必须是当前一级，订单 spread_uid 同时等于指定推广员。grade 为 1 时当前两跳要和订单 spread_uid、spread_two_uid 同时相符。不追溯已改绑的历史下级，不要求下级账号仍启用。
- [推广人员消费](promoter-people-contract.md)按 pid 为 0 或 -1 的付款记录汇总。[分销订单](promoter-orders-contract.md)另查实体单和佣金。这里按付款记录计数，限平台自营普通已付单，付款时间为正、状态 0 到 5、未删除、退款状态及类型为 0 或 3 且退款额为零。排除门店、商户、供应商、分配中或已分配、事业部及代客订单。未拆单不能有子单。拆单父记录必须有子单，每一笔须符合相同资格、买家和两级归属，且无孙单。所有子单实付额相加必须等于父单。任何不一致都会排除整个付款组。
- 明细返回 owner_uid、grade、date_field、count、page、limit 和 list。按 pay_time、内部订单编号倒序，投影编号、买家 UID 和脱敏昵称、实付、支付时间、状态、退款状态及子单数。不返回外部单号、支付流水、联系方式、地址或佣金。统计忽略分页，返回相同范围的付款笔数 count、去重买家数 buyer_count、实付合计 pay_price 和拆分的父单数 split_count。金额用 PostgreSQL decimal 聚合后传两位小数字符串。
- [合成 HTTP 测试](../test/admin-legacy-promoter-orders-http.test.ts)对照大小金额、跨日期边界、错层、混归属、异常拆单与分页，验证无写入、无外部请求、缺表和晚期撤权都按预期处理。
