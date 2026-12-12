# 积分分类与优惠券动态表单

平台管理员端先恢复三条表单读取，第二十二批根据签入的旧客户端补入优惠券新增表单。旧路径、目标和提交动词取自[签入的路由清单](../audit/legacy-route-authority.json)，字段与约束采用当前管理端能实际提交的合同。下面的路径省略 `/adminapi/marketing/`。仅 GET 返回表单，HEAD 执行相同鉴权与读取但不返回正文。

| 旧路由行 | 读取 | 提交 | 管理员权限 |
| --- | --- | --- | --- |
| 1077、1079 | `integral/category/create` | POST `integral/category` | `integral_category.manage` |
| 957、959 | `coupon/create/:type` | POST `coupon/save` | `coupon_template.manage` |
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

## 通用、品类和商品券模板

以前缺少路由行 957 的类型枚举。复核[已签入的管理端 marketing.js](../audit/bargain-records-source-binding-20261027.json#L20)后，确认该段 JS 的第 24 至 34 行中 couponCreateApi(type) 发起不带查询的 GET，注释把 0、1、2 分别定义为通用、品类和商品。该片段 SHA-256 为 `bef418a916c1b5df20399b882593755dd7da13d630a98d888c09cb7853728f73`。这三种范围共用一条模板路由。只对这个入口允许 0 类型，其他 ID 校验维持原约束。平台管理员还须有独立模板管理权。发行管理、模板发布、相邻数字菜单和模板只读均无权打开此表单。

表单按[当前模板编辑器的初始值](../../view/admin-ts/src/pages/marketing/CouponTemplates.vue#L47)返回标题、固定 scope_type、category_id、product_ids、面额、使用门槛、有效天数、排序、状态和本次 request_id。面额、大于等于零的门槛使用十进制字符串，有效期为 1 至 3650 天。模板创建不发行实例或发券。原 JS 能确定创建入口和范围，不能证明旧动态表单的全部控件和原对象序列化。兼容调用端需按[当前写入合同](../src/services/admin/AdminCouponTemplateInput.ts)传编号。

- 通用券表单隐藏分类和商品，提交 0 和空数组。
- 品类券在同一快照使用[活动分类树](../src/services/admin/AdminSeckillActivityData.ts#L18)投影可见平台分类。选项提供编号、名称及父级，提交一个正整数。父级隐藏的子项不允许选择。
- 商品券在 product_ids 规则的 source 提供现行 GET `marketing/coupon-templates/products` 的分页选项，按 keyword、page、limit 查找，使用 list 行的 store_name 显示、id 作为值。提交去重的数字编号数组，最多 100 个，逗号连接后至多 500 字符。禁止直接提交对象、已删商品或分类与商品混用。

调用 POST `marketing/coupon/save` 时服务端重新校验当前分类和商品。打开表单不保留写权限或锁定候选，request_id 用于创建请求重放。表单类型控制初始编辑范围，既有保存动作仍按模板管理权验证完整请求，不把隐藏字段作为授权凭据。新增合成联测从三个 GET 读取初值，选取真实候选，提交并核对持久化、请求重放、范围变化冲突、无发行副作用和错误权限。
