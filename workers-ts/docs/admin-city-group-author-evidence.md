# 地区与数据组定义的待补合同

本次核对 10 个旧入口，前缀均为 `/adminapi/setting/`。两项城市 GET 有已签入的前端请求证据，但未取得表单返回规则及可用的保存合同。两项数据组 GET 只能确认资源路由。上述为初次核对结论。第五十一批按已有运营图片组定义和消费端接入创建表单及新建共两项。第九十九批接入[名称和简介编辑](admin-legacy-group-catalog.md#编辑数据组名称和简介)两项。地区五项和定义删除一项仍待补。

## 地区定义

[路由清单](../audit/legacy-route-authority.json#L11382)将以下动作分别指向 `v1.other.CityArea` 的 add、edit、save、delete、clean_cache。[已签入的 setting.js](../audit/express-author-source-binding-20261026.json#L13) 的 `raw_utf8` 共 22,820 字节，本次按 UTF-8 重算 SHA-256 与记录一致，值为 `e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3`。下表的前端行号按这份 JS 字符串计。

| 旧方法、路径及原路由行 | 请求依据 | 未确认的业务要求 |
|---|---|---|
| GET `city/add/:parent_id`，1798 | 530–535 行 `cityAddApi(id)` 把参数放入路径，无查询参数，注释标明添加表单。 | 缺表单字段、隐藏父级、层级及编码规则。列表使用 0 作为根，无法据此确定根下可创建范围或代码如何生成。 |
| GET `city/:id/edit`，1800 | 541–546 行 `cityApi(id)` 使用记录 ID 路径参数，无查询参数，注释标明修改表单。 | 缺编辑表单预填、只读列、改名与移动权限、保存标识及冲突处理。未找到旧页面实际消费的表单响应。 |
| POST `city/save`，1802 | 仅有动作映射。上述两个 JS 函数均只发 GET。 | 缺创建和修改的区分、提交键名、编码唯一性及祖先路径、排序和子树维护规则。 |
| DELETE `city/del/:city_id`，1804 | 路由使用 `city_id`，编辑路由使用 `id`。 | 缺两种编号的对应、下级与地址引用处置、删除方式及运费快照保护。 |
| GET `city/clean_cache`，1806 | 707–712 行 `cityCleanCacheApi()` 发无参数 GET。 | 缺缓存命名空间、作用域、失效与失败恢复规则，不能作为普通 GET 读取或空成功处理。 |

[前端调查](../scripts/admin-setting-frontend-parity-audit.ts#L1474)只指向旧 `cityDada/index.vue`。当前[运费模板选择器](../../view/admin-ts/src/api/shipping.ts#L85)消费 `city_id` 树，[配送设置选择器](../../view/admin-ts/src/api/shippingSettings.ts#L160)按 `pid` 请求候选；两者均未定义行政区提交字段。[两份地区表](../src/models/schema/geography.ts)分别为三层 `system_city` 和四层 `city_area`。已挂的[子级目录](../src/services/admin/AdminLegacyGeographicDefinitionService.ts#L61)校验后者到根的祖先链，只返回选择器字段。不能把两套主键、树结构或展示名称直接互换。

[地址校验](../src/services/order/OrderDeliveryAddress.ts#L86)按叶节点路径核实各级编号与名称，[运费快照](../src/services/order/ShippingTemplateSnapshot.ts#L39)读取 `city_area.path`。[迁移定义](../scripts/data-migration/manifest.ts#L85)明确保留祖先路径和创建时间。仅写名称、编号或硬删一行无法证明这些引用仍然有效。

[管理员数据库权限](../src/migrations/runtimeBusinessPrivilegePlan.ts#L84)对 `city_area` 只有 SELECT 与锁行所用的 UPDATE(id)，管理写表清单未授权 INSERT、更新业务列或 DELETE。[请求授权](../src/services/admin/AdminLegacyGeographicDefinitionInput.ts#L15)仅放行子级读取。数字菜单仍保留原[配置组推导](../src/services/admin/AdminPermissionService.ts#L1528)，不能据此开放写操作。[现有回归](../test/admin-geographic-definition-compatibility.test.ts#L32)在第 75、153 行分别检查这五项不授予请求权限、即使具备 `config.manage` 也未挂载。

## 系统数据组定义

[第 1934 行资源路由](../audit/legacy-route-authority.json#L12066)指向 `v1.system.config.SystemGroup`。[已签入的 system.js](../audit/config-class-author-source-binding-20261025.json#L28) 的 `raw_utf8` 共 13,203 字节，重算 SHA-256 为 `4e46fe5beffb82ac8d44923e4d9b545b03834fed13fe438ba67b922bc2b4ff5a`，与记录一致。

| 旧方法与路径 | 已证实的调用 | 未确认的业务要求 |
|---|---|---|
| GET `group/create`、GET `group/:id/edit` | JS 第 107–135 行只固定了列表和 `group/:id` 详情。第 155–175 行是组内条目函数，接收外部 URL。 | 缺组定义的两个表单调用、字段类型和参数、默认值、隐藏项及预填规则。[系统页调查](../scripts/admin-system-frontend-parity-audit.ts#L157)仅指向 `groupFrom.vue`，未提供其表单实现。 |
| POST `group`、PUT `group/:id` | 第 119–125 行 `groupAddApi(data)` 转发调用方的 `url`、`method`、`datas`，没有固定目标或字段。 | 缺允许使用的配置键、分类归属、动态字段校验、版本冲突和存量数据迁移规则。 |
| DELETE `group/:id` | 仅有资源映射。 | 缺固定配置组、业务引用和历史条目的删除保护。 |

[存储模型](../src/models/schema/catalog_templates.ts#L137)对配置键设唯一约束。[迁移合同](../scripts/data-migration/manifest.ts#L44)分开保存 `system_group.fields` 与 `system_group_data`，保留异常历史文本。[详情只读投影](../src/services/admin/AdminLegacyGroupCatalog.ts#L18)仅返回字段名、键和类型，省略选项、默认值和原文。用它回填编辑表单会丢失字段信息。[现有授权测试](../test/admin-legacy-group-catalog-http.test.ts#L48)明确 `group_definition.view` 只支持目录和详情，独立于组内运营条目。

[默认管理员权限计划](../src/migrations/runtimeBusinessPrivilegePlan.ts#L204)允许组表 SELECT、INSERT 与锁行用的 UPDATE(id)，不允许更改定义列或删除。现有 INSERT 用于[签到](../src/services/admin/AdminSignDayConfigService.ts#L200)、[个人中心](../src/services/admin/AdminUserCenterDesignService.ts#L76)及 [PC 横幅](../src/services/admin/AdminPcBannerService.ts#L231)等已知配置初始化。[运营图表单](../../view/admin-ts/src/api/operationalGroupData.ts#L7)操作 `group_data` 条目，不提供通用组定义的写权限或结构。[目录路由](../src/routes/adminapi.ts)中的 `group/:id` 仍要求正整数，第五十一批在它前面单独注册了[运营图片组创建表单](admin-legacy-group-catalog.md#创建运营图片组定义)。

第九十九批编辑仅接收 name 和 info。提交时绑定完整字段原文，绝不从只读投影重新生成字段。数据库写权限使用另行核验的两列授权。配置键、分类、字段结构更改和删除仍缺存量引用处置依据。
