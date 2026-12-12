# 旧装修目录和访客权益预览

本批只在 `/adminapi/diy/` 承接五个 GET。旧路由清单确定请求方法、路径和目标动作。参数与响应采用当前已签入的装修作者合同，历史 PHP 的字段别名、排序和完整返回体没有逐字证据。现有编辑器仍走原来的现代目录及公开预览地址。本批未改前端地址。

| 路径 | 原动作与来源 | 当前业务输入与结果 |
|---|---|---|
| `get_list` | [Diy/getList，原行 528](../audit/legacy-route-authority.json#L6442) | 无参数，按 ID 降序返回最多 100 个普通页面的目录数组。 |
| `get_category` | [Diy/getCategory，原行 542](../audit/legacy-route-authority.json#L6505) | 按父级选取可见的直属商品分类，可额外传固定的 `kind=product_category`。父级默认为根 0。 |
| `get_product` | [Diy/getProduct，原行 544](../audit/legacy-route-authority.json#L6514) | 按商品标题或编号选取平台公开商品。父级默认为 0，传正分类编号时收窄到该分类及其公开子树。 |
| `get_by_category` | [Diy/getByCategory，原行 552](../audit/legacy-route-authority.json#L6550) | 只执行作者先选分类再选商品的查询，必须指定正 `parent_id`，不允许失败后返回所有商品。 |
| `newcomer_list` | [Diy/newcomerList，原行 593](../audit/legacy-route-authority.json#L6721) | 访客预览，只接受 `page`、`limit`，默认 1、10，每页 1 至 10 项。 |

## 权限和快照

页面目录要求 `dise.view`。其余四项沿用 [装修作者选项能力](../src/services/admin/AdminPermissionService.ts#L331) `dise.author_selection_view`。既有 `dise.manage` 或已有精确作者 GET 菜单可读。直接保存虚拟权限字符串、复制本批旧 URL 的数字 GET、普通装修查看、相邻商品或媒体管理均不授予作者能力。没有新增可分配权限。

鉴权前标记 `private, no-store`。拒绝 GET 正文、无效编码、重复键、未知键和越界参数。HEAD 只读且不带响应体。采用同一只读可重复读事务，复核管理员、凭据版本、会话有效期、角色和实时权限，仅平台管理员且事业部为 0。事务内完成计数、筛选和素材审核，出事务后只渲染已验证的图片引用。数据库异常不暴露 SQL、记录或配置。

## 作者依据和范围

- [页面表格与读取](../../view/admin-ts/src/pages/content/DiseList.vue#L15)使用名称、标题、类型、模板、DIY 标志、启停状态、版本、时间与删除保护。[现代列表](../src/controllers/api/v1/AdminCrudController.ts#L2188)、[微页类型](../src/services/admin/AdminFabLinkCatalogService.ts#L133)和[删除保护](../src/controllers/api/v1/AdminCrudController.ts#L2154)定义顺序及保护原因。旧目录仅投影上述元数据，先筛选正编号、未删、`is_diy=1`、类型 1 或 2、状态 0 或 1、模板归一化为空或 default。系统设计、未知模板和正文、原始配置、默认值、封面或背景素材均不进入目录。该数组只能展示列表，不能用作编辑器保存数据。
- [原分类选择材料](../audit/php-ts-diy-navigation-author-20261023.json#L367)把 `product_category` 的编号和名字保存到 `classPage`。[列表作者证据](../audit/php-ts-diy-list-author-20261023.json#L44)与[实际下钻调用](../../view/admin-ts/src/components/content/DiyListSelectionPicker.vue#L57)分别证明商品、分类身份和按分类选商品的 `parent_id`。这与商品分类页面样式 `get_product_category`、导航目录 `get_page_category` 分别属于不同动作。没有证据支持在这里按文章、品牌或商家任意换表。
- 三个选择器遵循[现行查询](../../view/admin-ts/src/api/diyListAuthor.ts#L15)。`page` 和 `limit` 默认为 1 和 15，每页 1 至 100 项，偏移不超过 10000。`parent_id` 为规范十进制，最大 2147483647。`search` 去首尾空白后最多 100 个 Unicode 码点，只匹配字面标题或完整 ID。返回 `list/count/page/limit/issues`，按 sort、id 倒序。每项由 [FAB 目标投影](../src/services/admin/AdminFabLinkCatalogService.ts#L59)构造可导航链接和可选身份 `selection`，不从导入快照恢复权限。分类含父编号和有无子级。商品只展示有效两位小数标价，不代表 SKU、会员或成交报价。
- [公开分类策略](../src/services/product/PublicCategoryPolicy.ts)检查实际三级祖先，拒绝隐藏、孤儿、循环、错层、非平台或不存在的分类。按分类选品只认 `store_product_relation.type=1` 指向公开节点，重复关系只计一次，忽略冗余路径、CSV 与假父级。商品仅正编号、根商品、`type=relation_id=mer_id=0`、已审、展示、未删且类型 0 至 4。不读条码、成本、关键字或表单来扩大搜索。[图片策略](../src/services/activity/ProductAssetPolicy.ts#L15)只允许规范静态位图及匹配平台归属、键、MIME 的受控附件。第三方 URL、复制的票据或供应商图片返回空预览。
- [作者访客流程](../../view/admin-ts/src/api/diyStateAuthor.ts#L3)、[已签入 GET 记录](../audit/php-ts-diy-state-author-20261024.json#L298925)和[权益解析](../../view/admin-ts/src/utils/diyStateProjection.ts#L203)确认 `newVip` 预览只需访客权益。按[新人组件](../src/services/content/DiyHomeCompatibilityService.ts#L527)读取平台开关、赠分与配置指定的优惠券，不接受用户编号，不读账号、订单、领券记录或渠道凭据。总开关关闭时三项均为空数组，开启时积分为非负整数。券和商品分别按编号降序分页。券仅取已启用、未删、普通用户可见且属于[注册新人券](../audit/php-ts-diy-state-author-20261024.json#L298965)（`receive_type=2`）的配置项，保留访客响应中的类型映射、券标题、金额、门槛和数字状态。商品附加校验新人记录与商品同平台、同商品类型，并沿用[新人商品限制](../src/services/activity/StoreNewcomerService.ts#L709)排除会员专享及预售。只返回活动编号、商品编号、名称、预览图和活动价。没有领取、库存、时效或购买资格承诺。

## 验证和保留缺口

[专项合成 HTTP 测试](../test/admin-legacy-diy-selector-http.test.ts)使用真实 Hono 挂载、JWT、菜单与隔离 SQL，逐次核对表快照及连接关闭。测试编译当前装修作者的查询、选择保存和权益解析代码，仅在测试适配器中替换选择器目标地址，保留查询参数和原始响应。使用合成的跨商家、失效分类、重复关系、错配素材及撤权样本，防止漏出或扩大目录。

[此前待证清单](admin-pending-growth-evidence.md#L82)中的 `get_info/:id` 仍缺可编辑内容和私有素材边界。[旧组件审计](../audit/php-ts-diy-commerce-20261021.json#L687)明确指出 `getGroomList` 在注释中，实际组件委托 `goodList`。[前台推荐](../src/controllers/api/v1/ProductController.ts#L251)和[运营图合同](admin-operational-group-data-20261013.md#L11)能确认前台类型 1 至 4 的横幅和会员类型 5 的独立分页，仍缺后台 `groom_list/:type` 对应的调用、横幅范围和会员价口径。保存、改名、删除、状态、恢复、默认数据和小程序码仍需原写入条件、版本保护、渠道授权或确认协议。本批没有接入这些动作。

第十八批已按[停用普通页面的版本化更名合同](admin-legacy-diy-rename.md)接入 update/name/:id。该动作不更改组件内容或发布状态。
