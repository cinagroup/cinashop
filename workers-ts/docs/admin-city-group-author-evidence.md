# 地区与数据组定义的待补合同

本次核对 10 个旧入口，前缀均为 `/adminapi/setting/`。两项城市 GET 有已签入的前端请求证据，但未取得表单返回规则及可用的保存合同。两项数据组 GET 只能确认资源路由。上述为初次核对结论。第五十一批按已有运营图片组定义和消费端接入创建表单及新建共两项。第九十九批接入[名称和简介编辑](admin-legacy-group-catalog.md#编辑数据组名称和简介)两项。第一百四十九批接入地区新增表单、修改表单和保存。地区删除、清缓存和数据组定义删除三项仍待补。

## 地区定义

[路由清单](../audit/legacy-route-authority.json#L11382)将以下动作分别指向 `v1.other.CityArea` 的 add、edit、save、delete、clean_cache。[已签入的 setting.js](../audit/express-author-source-binding-20261026.json#L13) 的 `raw_utf8` 共 22,820 字节，本次按 UTF-8 重算 SHA-256 与记录一致，值为 `e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3`。下表记录初查时的证据缺口，前端行号按这份 JS 字符串计。已实现的三项及其兼容范围见下文。

| 旧方法、路径及原路由行 | 请求依据 | 未确认的业务要求 |
|---|---|---|
| GET `city/add/:parent_id`，1798 | 530–535 行 `cityAddApi(id)` 把参数放入路径，无查询参数，注释标明添加表单。 | 缺表单字段、隐藏父级、层级及编码规则。列表使用 0 作为根，无法据此确定根下可创建范围或代码如何生成。 |
| GET `city/:id/edit`，1800 | 541–546 行 `cityApi(id)` 使用记录 ID 路径参数，无查询参数，注释标明修改表单。 | 缺编辑表单预填、只读列、改名与移动权限、保存标识及冲突处理。未找到旧页面实际消费的表单响应。 |
| POST `city/save`，1802 | 仅有动作映射。上述两个 JS 函数均只发 GET。 | 缺创建和修改的区分、提交键名、编码唯一性及祖先路径、排序和子树维护规则。 |
| DELETE `city/del/:city_id`，1804 | 路由使用 `city_id`，编辑路由使用 `id`。 | 缺两种编号的对应、下级与地址引用处置、删除方式及运费快照保护。 |
| GET `city/clean_cache`，1806 | 707–712 行 `cityCleanCacheApi()` 发无参数 GET。 | 缺缓存命名空间、作用域、失效与失败恢复规则，不能作为普通 GET 读取或空成功处理。 |

[前端调查](../scripts/admin-setting-frontend-parity-audit.ts#L1474)只指向旧 `cityDada/index.vue`。当前[运费模板选择器](../../view/admin-ts/src/api/shipping.ts#L85)消费 `city_id` 树，[配送设置选择器](../../view/admin-ts/src/api/shippingSettings.ts#L160)按 `pid` 请求候选；两者均未定义行政区提交字段。[两份地区表](../src/models/schema/geography.ts)分别为三层 `system_city` 和四层 `city_area`。已挂的[子级目录](../src/services/admin/AdminLegacyGeographicDefinitionService.ts#L61)校验后者到根的祖先链，只返回选择器字段。不能把两套主键、树结构或展示名称直接互换。

[地址校验](../src/services/order/OrderDeliveryAddress.ts#L86)按叶节点路径核实各级编号与名称，[运费快照](../src/services/order/ShippingTemplateSnapshot.ts#L39)读取 `city_area.path`。[迁移定义](../scripts/data-migration/manifest.ts#L85)明确保留祖先路径和创建时间。仅写名称、编号或硬删一行无法证明这些引用仍然有效。

[管理员数据库权限](../src/migrations/runtimeBusinessPrivilegePlan.ts#L84)对 `city_area` 只有 SELECT 与锁行所用的 UPDATE(id)，管理写表清单未授权 INSERT、更新业务列或 DELETE。[请求授权](../src/services/admin/AdminLegacyGeographicDefinitionInput.ts#L15)仅放行子级读取。数字菜单仍保留原[配置组推导](../src/services/admin/AdminPermissionService.ts#L1528)，不能据此开放写操作。[选择器回归](../test/admin-geographic-definition-compatibility.test.ts)同时核实配置管理员缺少专用权限时不能使用三个新入口，删除和清缓存仍返回 501。

### 地区新增、编辑和保存

[安装 SQL 快照](../audit/product-unit-author-source-binding-20261026.json)中 `public/install/crmeb.sql` 第 8973–8978 行记录管理菜单，第 11690–11713 行给出 `city_area` 结构、子级个数 `snum` 和北京四层样本。[合同测试](../test/admin-city-definition-http.test.ts)固定文件摘要、四种类型和前缀路径。旧 JS 证实两个无查询参数的 GET。旧表单完整规则和保存报文缺少逐字段证据，以下为本次采用的受限合同。

[后台调用模块](../../view/admin-ts/src/api/cityDefinition.ts)从 `city/add/0` 新增省级，正数指定父级，`city/:id/edit` 预填既有节点。返回标题、保存地址、层级、类型、路径、父级名称、子级数与六条规则。调用端仅向 `setting/city/save` 提交 JSON 的 `name`、`code`、`id`、`parent_id`、`revision`、`request_id`。新建使用 0 作为 id。网络失败后可原样重试。此处增加 API 模块与真实路由联调，未新建页面。

[维护服务](../src/services/admin/AdminCityDefinition.ts)限定平台总管理员，或同时具有 `city_definition.manage` 和 `config.manage` 的平台管理员。数字菜单 444–446 不会授予专用权限。GET 使用只读快照，签名绑定登录令牌、权限版本、过期时间、操作编号和地区数据。POST 在管理员权限写事务内复查版本、权限和截止时间，锁定现有节点与父级，拒绝同级重名、重复编码、路径异常、子级数不符和选择器超限。根据安装样本采用两位省码及十二位下级编码，下级继承上级前 2、4 或 6 位。编码必须由调用方填写，不推算空缺编号。禁止迁移层级、改变父级或修改创建时间。

新增同步增加直接父级的子级数。改名需取得地区表排他锁，并核查地址、用户、门店和供应商引用。同名地址也可能导致保守拒绝。不会改写订单或运费历史。保存和日志同事务，日志只记录编号和签名摘要。同一请求号下内容或结果版本变化返回冲突。默认运行身份没有写权限，权限不足返回 503。本次未改运行授权和锁行触发器。隔离合成库验证了新增所需的插入、序列及父级计数权限，改名需额外满足表锁和各引用表读取权限。正式启用前仍须独立核验写入身份、外部并行写入约束和 PG16 行为。

## 系统数据组定义

[第 1934 行资源路由](../audit/legacy-route-authority.json#L12066)指向 `v1.system.config.SystemGroup`。[已签入的 system.js](../audit/config-class-author-source-binding-20261025.json#L28) 的 `raw_utf8` 共 13,203 字节，重算 SHA-256 为 `4e46fe5beffb82ac8d44923e4d9b545b03834fed13fe438ba67b922bc2b4ff5a`，与记录一致。

| 旧方法与路径 | 已证实的调用 | 未确认的业务要求 |
|---|---|---|
| GET `group/create`、GET `group/:id/edit` | JS 第 107–135 行只固定了列表和 `group/:id` 详情。第 155–175 行是组内条目函数，接收外部 URL。 | 缺组定义的两个表单调用、字段类型和参数、默认值、隐藏项及预填规则。[系统页调查](../scripts/admin-system-frontend-parity-audit.ts#L157)仅指向 `groupFrom.vue`，未提供其表单实现。 |
| POST `group`、PUT `group/:id` | 第 119–125 行 `groupAddApi(data)` 转发调用方的 `url`、`method`、`datas`，没有固定目标或字段。 | 缺允许使用的配置键、分类归属、动态字段校验、版本冲突和存量数据迁移规则。 |
| DELETE `group/:id` | 仅有资源映射。 | 缺固定配置组、业务引用和历史条目的删除保护。 |

[存储模型](../src/models/schema/catalog_templates.ts#L137)对配置键设唯一约束。[迁移合同](../scripts/data-migration/manifest.ts#L44)分开保存 `system_group.fields` 与 `system_group_data`，保留异常历史文本。[详情只读投影](../src/services/admin/AdminLegacyGroupCatalog.ts#L18)仅返回字段名、键和类型，省略选项、默认值和原文。用它回填编辑表单会丢失字段信息。[现有授权测试](../test/admin-legacy-group-catalog-http.test.ts#L48)明确 `group_definition.view` 只支持目录和详情，独立于组内运营条目。

[默认管理员权限计划](../src/migrations/runtimeBusinessPrivilegePlan.ts#L204)允许组表 SELECT、INSERT 与锁行用的 UPDATE(id)，不允许更改定义列或删除。现有 INSERT 用于[签到](../src/services/admin/AdminSignDayConfigService.ts#L200)、[个人中心](../src/services/admin/AdminUserCenterDesignService.ts#L76)及 [PC 横幅](../src/services/admin/AdminPcBannerService.ts#L231)等已知配置初始化。[运营图表单](../../view/admin-ts/src/api/operationalGroupData.ts#L7)操作 `group_data` 条目，不提供通用组定义的写权限或结构。[目录路由](../src/routes/adminapi.ts)中的 `group/:id` 仍要求正整数，第五十一批在它前面单独注册了[运营图片组创建表单](admin-legacy-group-catalog.md#创建运营图片组定义)。

第九十九批编辑仅接收 name 和 info。提交时绑定完整字段原文，绝不从只读投影重新生成字段。数据库写权限使用另行核验的两列授权。配置键、分类、字段结构更改和删除当时仍缺存量引用处置依据。

## 撤销新增地区

[路由正文](../audit/pc-base-author-source-binding-20261028.json)第 1804 行的 `CityArea/delete` 和[安装 SQL](../audit/product-unit-author-source-binding-20261026.json)第 8978 行的菜单 447 确认删除城市数据的入口。旧方法体、历史地区的引用处置与编号映射仍缺证据。这里的 `DELETE /adminapi/setting/city/del/:city_id` 仅能撤销当前会话通过[地区保存](../src/services/admin/AdminCityDefinition.ts)新增的非根叶节点。`city_id` 必须是回执中的 `city_area.id`，拒绝只传编号的旧请求。`system_city` 和历史数据不参与删除。

- 平台根管理员或同时有 `city_removal.manage`、`city_definition.manage` 和 `config.manage` 的平台管理员可操作。菜单 447 不授予撤销权。拒绝查询参数、请求正文、主体和方法覆盖。
- [后台请求模块](../../view/admin-ts/src/api/cityRemoval.ts)核对已确认的编号，使用新增回执的 `undo` 作为 `If-Match`，原 `request_id` 作为 `Idempotency-Key`。凭据绑定管理员、会话、原始创建日志和行版本。新增省级和编辑不返回该凭据。没有恢复旧管理页面。
- 只有在可立即取得地区独占锁和引用表共享锁时才进行删除。检查父链、同级、子级数量、残留路径、地址、用户、门店、供应商及三类运费规则，包括旧序列化选择。保守匹配同名记录可能阻止撤销。删除、直接父级计数减一、操作日志和最终复核在同一事务中完成。重复提交仅确认同一回执，编号被重新使用时拒绝重放。没有重写历史订单或刷新全局缓存。
- [内存数据库联测](../test/admin-city-definition-http.test.ts)覆盖实际 Hono 和客户端、数字菜单隔离、改名、发单区域引用、失效回执、权限不足、审计异常及重复提交。没有向默认数据库角色增授权限。额外锁与删除权限不足时返回 503，真实多连接锁竞争和托管身份未验证。

## 撤销新增运营图片组

第一百五十四批在[运营图片组创建合同](admin-legacy-group-catalog.md#撤销本次创建的空组)下接入 `DELETE /adminapi/setting/group/:id`，只撤销同一会话新建且尚未投入使用的六种图片组定义。旧资源的通用删除仍缺依据。既有组、旧回执和历史条目保持受保护。当时未发现旧地区缓存的命名空间。第一百七十二批依据现有商城的公开响应缓存接入下述清理操作，十项入口都有受限的可执行实现。

## 商城地区缓存清理

第 1806 行 `GET /adminapi/setting/city/clean_cache` 和旧 `cityCleanCacheApi()` 证实清理动作及无参数请求。未取得 PHP 的缓存键、原始回执或手工清理后的保证。当前[商城地址选择器](../../view/uniapp-ts/src/api/addressBook.ts)通过 `/api/city` 按父级从 `city_area` 取子项。[公开控制器](../src/controllers/api/v1/PublicController.ts)原有浏览器 300 秒、共享缓存 1800 秒的策略。迁移端清理这个目录的带标签共享缓存，不能清浏览器已有副本、其他 CDN、未带标签的旧响应、后台目录或 `system_city` 运费树。

- [后台请求模块](../../view/admin-ts/src/api/cityCache.ts)要求确认文字、UUIDv4 请求号和原登录会话。无查询、无正文，`Idempotency-Key` 是请求号，`X-Admin-Confirmed` 是 `clear-city-cache:` 加请求号。不会自动重试。普通平台管理员需同时具有 `config.manage`、`city_definition.manage`、`city_cache.manage`，禁止事业部、数字菜单代授、预取和跨站请求。旧调用端需要补确认头。此次提供调用模块，未增加后台按钮。
- [标签和清理服务](../src/services/system/CityAreaCache.ts)使用每个部署独立的 `CITY_CACHE_NAMESPACE`。仅对规范的公开地区读取加 `cinashop-city-area-v1-` 加命名空间的 [Cache-Tag](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-tags/)。旧调用的非规范 pid 保留原返回规则并禁止缓存。实际缓存还取决于站点规则。另需 `CITY_CACHE_ZONE_ID` 和仅对目标区域授权清理的 `CITY_CACHE_PURGE_TOKEN`。未配置则后台清理返回 503。没有改部署配置。
- [清理服务](../src/services/admin/AdminSystemCache.ts)在管理员写事务内先记录操作意图，再次校验权限后才发出一次固定地址、单个标签的 [Cloudflare API 请求](https://developers.cloudflare.com/api/resources/cache/methods/purge/)。等待上游时不持有事务。回执只确认受理，返回 `request_id`、`scope=city_area` 和 `accepted=true`，不推算命中数。响应无效、超时、权限变化或回执写入失败都不报成功。操作记录只存请求标识、阶段和目标摘要。同一管理员同一请求号保留记录期间返回 409。只有 planned 或结果为 unconfirmed 时，上游可能已受理，需核对后再决定是否重发。
- [本地联测](../test/admin-city-cache-http.test.ts)使用隔离数据库、真实鉴权和合成 HTTP 回执，覆盖标签范围、客户端、缺配置、撤权、重复提交、审计失败和异常回包。托管 PG16 夹具仅补上对已有权限边界的断言，未在本机模拟托管身份，未访问真实缓存服务。
