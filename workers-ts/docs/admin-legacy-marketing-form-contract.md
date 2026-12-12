# 积分分类与优惠券动态表单

本批在平台管理员端恢复三条表单读取。旧路径、目标和提交动词取自[签入的路由清单](../audit/legacy-route-authority.json)，字段与约束采用当前管理端能实际提交的合同。下面的路径省略 `/adminapi/marketing/`。仅 GET 返回表单，HEAD 执行相同鉴权与读取但不返回正文。

| 旧路由行 | 读取 | 提交 | 管理员权限 |
| --- | --- | --- | --- |
| 1077、1079 | `integral/category/create` | POST `integral/category` | `integral_category.manage` |
| 965、967 | `coupon/issue/:id` | POST `coupon/issue/:id` | `coupon_template_issue.manage` 和 `coupon_template.view` |
| 971、973 | `coupon/released/:id/status` | PUT `coupon/released/status/:id` | `coupon.manage` |

[读取控制器](../src/controllers/api/v1/AdminLegacyMarketingFormController.ts)拒绝查询参数。动态 ID 使用规范十进制正整数，最大 2147483647，拒绝前导零、百分号编码别名、带正文或错误长度的读取请求。成功和失败均设置 `private, no-store`。旧数字菜单、一般活动管理和仅查看权限不授予表单管理权。

[表单服务](../src/services/admin/AdminLegacyMarketingFormService.ts)在同一可重复读、只读事务内重新检查平台管理员身份、角色与所需权限，并从该快照取得模板或发行版本。模板发布额外要求模板查看权，沿用现有权限继承和超级管理员处理。读取不预占请求号，不写业务、关系或日志表。每次打开生成新的 UUID。提交时写端重新鉴权并校验请求内容、版本和事务条件。一次提交失败后需要按实际原因修正，已成功的同一请求可使用相同请求号及原参数重放。

## 调用方式

现有管理端继续使用现代接口。兼容调用端从 `data` 读取 `title`、`action`、`method` 与 `rules`，按各规则的 `field` 和编辑后的 `value` 生成 JSON，保留数字类型、隐藏的 `request_id` 以及已有对象的 `revision`。向 `/adminapi/` 加上 `action` 指定的相对路径提交。仅供展示的 `template` 或 `issue` 不参与序列化。读取本身不创建分类、不发行优惠券、不切换状态。

- **积分分类**。按[分类编辑器](../../view/admin-ts/src/pages/marketing/IntegralCategories.vue)和[分类服务](../src/services/admin/AdminIntegralCategoryService.ts)提供名称、最低和最高积分、显隐、排序。名称限 1 至 30 字，起点严格小于终点。写端固定 `category.group=5`，拒绝跨组参数与区间重叠。
- **发布模板**。按[模板编辑器](../../view/admin-ts/src/pages/marketing/CouponTemplates.vue)、[模板合同](admin-coupon-template-contract.md)和[输入校验](../src/services/admin/AdminCouponTemplateInput.ts)要求有效、未删除、范围可用的启用模板。模板 ID 仅取自 URL。展示模板名称、适用范围及金额等摘要。允许提交领取方式、是否不限量、数量、领取起止 UTC 时间、赠送券满赠门槛和发行状态。限量数量为正，不限量时填 0。领取时间同时留空或成对填写。模板金额与范围不可覆盖。提交成功后可核对发行、不可变模板来源版本与商品关联。
- **发行状态**。按[发行合同](admin-coupon-issue-contract.md)保留旧动态编辑仅接受当前状态 0、1 的边界。已删除返回 404，已失效的 -1 不返回表单。过期或定义无效的开启项只允许关闭，关闭项无法启用时拒绝返回表单。只允许提交状态、版本及请求号，保留原发行金额、库存和来源。列表的确认式直接状态命令仍有独立语义，不能借用它对 -1 的恢复能力。

## 验证与未决项

[合成 HTTP 测试](../test/admin-legacy-marketing-form-http.test.ts)使用真实 JWT、角色、Hono 路由、内存 PostgreSQL 和提交服务，覆盖跨权限、读取前撤权、禁止缓存、只读快照、规范 ID、过期与已删对象、提交重放、版本冲突及写入结果。相邻历史测试把 `category/create` 与数字详情分开，区分发布读取和同路径提交，保留其他未支持动作的拒绝。托管 PG16 两个读取夹具保留原有身份和无写入断言。发行直接状态命令已独立支持，夹具中持有 `coupon.manage` 的 Bearer 缺少确认时应返回 400。

路由行 957 的 `GET coupon/create/:type` 仍待核实。现有依据能确认旧模板有通用、品类、商品三类范围，也能确认现代保存使用 `scope_type=0/1/2`。签入资料没有给出旧 URL 参数的可选值或它与范围的映射，且旧选品对象与当前商品 ID 数组不同。保留待补，继续索取原调用参数与表单提交转换的证据，不将该项列为退役或已支持。
