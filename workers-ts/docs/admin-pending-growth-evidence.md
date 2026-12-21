# 管理端用户、分销、营销、商品和装修的待补合同

第四十二批接入[用户批量操作](admin-user-legacy-assignments.md#按明确名单批量操作)。类型 1、2 仅接受单人，类型 3 接受指定名单，类型 4、5 按预览版本替换，不支持筛选全选。

第四十一批接入[普通用户建档](admin-legacy-user-create.md)的表单及资源提交。仅在无需代领注册赠礼时建档。第一百零三批根据第 2197 行的添加用户声明补入[独立的 save_info 表单和提交](admin-legacy-user-create.md#独立建档表单)。第二百零八批接入[撤销未使用的平台用户档案](#撤销未使用的平台用户档案)。有使用记录的账号仍不支持删除。

第四十批接入[指定用户赠券](admin-legacy-coupon-grant.md)。第 979 行只向明确选中的用户发放独立的普通通用赠送券，复用现有发行与领取记录查询。

第三十九批接入[赠送会员时长](admin-legacy-membership-duration.md)两项。普通等级、会员时长和收费购买各自沿用独立流程。

第二十五、二十七、二十八和三十批接入了 7 项，涉及[短视频](admin-legacy-short-video.md)、[推广员下级付款](admin-legacy-promoter-directory.md)、[用户扩展资料](admin-legacy-user-profile.md)及[代理商申请审核表单](admin-legacy-division-role-forms.md)。下表保留初次分组时的分母。

第三十二批接入[没有子回复的评论删除](admin-legacy-short-video.md)，第三十六批接入[普通装修草稿详情](admin-legacy-diy-selectors.md#普通草稿详情)。富文本、视频和其他组件不能靠删掉字段后回传来代替草稿详情。

本页保留当时的数字与证据。已接入的后续动作见[第十至十三批记录](legacy-api-continuation-20261211.md#第十至十三批的实际变更)，当前待补项以[逐条清单](../audit/legacy-api-continuation-20261211.json)为准。

第十七至十九批补入[商品规格](admin-legacy-product-attributes.md)、[装修选择器](admin-legacy-diy-selectors.md)、[页面重命名](admin-legacy-diy-rename.md)、[用户昵称](admin-legacy-user-profile.md)和[推广名册及下级](admin-legacy-promoter-directory.md)。

第二十二批根据签入的旧营销客户端确认[三种优惠券模板表单](admin-legacy-marketing-form-contract.md#通用品类和商品券模板)的类型映射。

第二十三批已接入[普通等级赠送](admin-legacy-user-level-grant.md)，另见[普通等级任务证据](admin-ordinary-level-task-evidence.md)。第二十四批接入[公开短视频和讨论](admin-legacy-short-video.md)。

第十四批已增加[事业部三种角色表单](admin-legacy-division-role-forms.md)和[积分商品](admin-legacy-integral-product.md)的保存、显隐与删除。第十六批另见[用户来源统计](admin-legacy-user-source-header.md)和[商品活动依赖](admin-legacy-product-activity-check.md)。

## 核对口径

以第八批本地提交 `cbbd8b55` 的[逐条台账](../audit/legacy-api-continuation-20261211.json)中 `surfaces.admin.actionableRemaining` 为分母，逐个方法及路径对照[路由快照](../audit/legacy-route-authority.json)。表中行号均为该快照记录的原 Admin 路由行号。只使用已提交的清单、TypeScript、文档和前端夹具，未读取旧库。

本次核对共 108 项，占第八批管理端 465 项待补的一部分。仅两项开关有足够证据接入确认式 GET。下表保留第八批计数，后续实装以总账为准。待核项均未据此转为退役、占位或已实现。现代相邻动作可以证明部分字段或业务约束，不能直接证明旧接口的入参与响应。

| 前缀 | 第八批待补 | 本次确认可接 | 仍待核 |
|---|---:|---:|---:|
| `/adminapi/user` | 29 | 0 | 29 |
| `/adminapi/agent` | 21 | 0 | 21 |
| `/adminapi/marketing` | 31 | 2 | 29 |
| `/adminapi/product` | 13 | 0 | 13 |
| `/adminapi/diy` | 14 | 0 | 14 |
| 合计 | 108 | 2 | 106 |

## 用户与权益

各路径相对于 `/adminapi/user/`。可对照[用户与订单逐屏复核](admin-user-order-route-parity.md)、[已有读取范围](admin-user-legacy-reads.md)及[权限和赋值事务](admin-user-legacy-assignments.md)。

| 行 | 方法与路径 | 已证实范围与缺项 |
|---|---|---|
| 2195 | POST `batch_process` | 旧列表有批量分组、标签、等级、赠券等功能。[移动端更新](../src/services/admin/AdminMobileUserService.ts#L156)规定类型 1 至 5，前两种只收单用户，另有时长与赠券回执。桌面 `batchProcess` 的类型编号、全选筛选及排除集、逐域权限和重试范围均待核。 |
| 2197、2324 | POST `user/save`、POST `user`、PUT `user/:id`、DELETE `user/:id` | 前者为 `save_info`，其余为资源路由。[现有编辑](../src/controllers/api/v1/AdminCrudController.ts#L754)只处理部分基础字段及关系。第 208 批仅允许[撤销未使用的平台用户档案](#撤销未使用的平台用户档案)，保留订单、钱包及操作历史。普通已使用账号的注销合同仍待核。 |
| 2199、2201 | GET `user/syncUsers`、GET `user/type_header` | 同步目标为 `syncWechatUsers`，第一百八十六批接入[公众号用户同步](#公众号用户同步)。表头统计需明确用户来源、时间和删除筛选及各项计数，现有目录筛选选项不足以确定数字。 |
| 2203、2205、2207、2209、2211 | GET `give_level/:id`、PUT `save_give_level/:id`、GET `give_level_time/:id`、PUT `save_give_level_time/:id`、DELETE `del_level/:id` | [普通等级](php-ts-level-author-20261026.md)、[收费会员运营](admin-legacy-membership-20261211.md)和[权益内容](admin-membership-right-legacy-write-contract.md)分域。已接权益文案编辑不包含个人授予。待核 ID 对应用户还是授予记录、等级来源、时长起点、永久会员、扣减或撤销、订单与历史记录、缓存失效和逐项权限。 |
| 2213、2320、2322、2324 | GET `edit_other/:id`、GET 与 POST `user/extend_info/:id`、GET `user/create`、GET `user/:id/edit` | [账户调整](admin-user-legacy-account.md)有严格金额、积分和幂等约束。旧表单展示余额、积分或时长的范围、动态字段来源、输入类型、校验与提交动作待核。不能把含联系方式、密码摘要或完整扩展资料的用户行传给动态表单。 |
| 2223 | GET `spread_list/:id` | 现有详情仅提供上级和人数。直接关系、历史关系、层级、时间及独立分销授权未决，不能直接提供下级账号与手机号。 |
| 2230、2238、2240、2242、2244、2246、2248、2250、2252 | GET `user_level/read/:id`、PUT `user_level/set_value/:id`、GET `user_level/task/:level_id`、PUT `user_level/set_task/:id`、PUT `user_level/set_task_show/:id/:is_show`、PUT `user_level/set_task_must/:id/:is_must`、GET `user_level/create_task`、POST `user_level/save_task`、DELETE `user_level/delete_task/:id` | [等级作者记录](php-ts-level-author-20261026.md#L11)记载旧普通等级任务入口已注释，task/read 目标缺失。需有效目标、任务模型、等级归属和允许修改的具体字段。分销等级任务及普通等级编辑服务不可混用。 |
| 2262、2276 | POST `set_group`、POST `set_label` | 已接 PUT `save_set_group` 和 `save_set_label`。旧 POST 的选人参数、动态表单和提交目的未定，不能另行追加标签或覆盖分组。 |

## 分销与事业部

各路径相对于 `/adminapi/agent/`。[分销员名单复核](admin-video-agent-legacy-evidence.md#L23)区分推广资格、当前下级、历史流水和佣金归属。

| 行 | 方法与路径 | 已证实范围与缺项 |
|---|---|---|
| 245、249、251、253、255、257 | GET `index`、`statistics`、`stair`、`stair/statistics`、`stair/order`、`stair/order/statistics` | `adminSpreadList` 仅按推广人数筛选且带账号电话。[本人下级](promoter-people-contract.md)和[本人订单](promoter-orders-contract.md)在付款根单、履约子单和返佣口径上不同。管理员名单资格、层级、订单归属、筛选与指标分母待核。 |
| 247、259、261 | PUT `spread`、`stair/delete_spread/:uid`、`stair/delete_system_spread/:uid` | 第八十八批接入[取消指定推广资格](#取消指定推广资格)。第八十九批接入[上级关系变更](#上级关系变更)，与资格操作独立授权。 |
| 263、265、267 | GET `look_code`、`look_xcx_code`、`look_h5_code` | 第八十七批接入[已发布的三个渠道推广码](#推广员已发布的渠道推广码)，只查经过验证的本人发布，不代发。 |
| 269、271、334 | GET `config/edit_basics`、POST `config/save_basics`、GET `promoter/mode/:type` | [基础配置来源](admin-marketing-config-legacy-source-20260930.md#L143)指出绑定模式变化可能触发重置任务。第八十三批已补[返佣设置子页](admin-legacy-brokerage-rates.md)两种方法。绑定模式和提现设置仍须独立核验。第 241 批按厂商功能说明区分推广方式与上下级绑定，接入[查看已发布的推广方式](#查看已发布的推广方式)。 |
| 297、299 | GET `get_level_form`、POST `give_level` | 第八十五批根据[等级与任务](admin-distributor-levels.md)的获赠判定，接入[单个推广员的赠送表单及提交](admin-legacy-agent-level-gift.md)。批量名单、降级和历史重算不在范围内。 |
| 309、311、313、318 | GET `division/form/:uid`、`division_agent/form/:uid`、`division_staff/form/:uid`、`division/apply/examine/:id/:type` | [现有事业部控制器](../src/controllers/api/v1/AdminDivisionController.ts#L103)有角色详情、分角色提交与独立 POST 审核。缺新建 UID 约定、上级可选范围、比率与截止时间的表单规则，`applyExamine` 是表单还是直接审批也未证实。[推广员审核](admin-promoter-legacy-review-contract.md)属于另一实体。 |

## 营销、放券和积分

第五十七批将旧营销 JS 的保存方法与单根折扣及阶梯规则交叉核实，接入[保存单根折扣与满减满折](admin-promotions-legacy-contract.md#保存单根折扣与满减满折)。下表保留初查记录。

各路径相对于 `/adminapi/marketing/`。确认可实施的两个入口都会变更状态，需显式同源确认、管理权限、版本和请求标识。旧客户端自动访问或浏览器预取不得触发变更。

| 行 | 方法与路径 | 已证实范围与缺项 |
|---|---|---|
| 949 | GET `coupon/status/:id/:status` | **可接入。** [发行合同](admin-coupon-issue-contract.md#L9)确认原列表直接变更发行状态，未删除的 -1 可改为 0 或 1。[发行服务](../src/services/admin/AdminCouponIssueService.ts#L353)提供 `coupon.manage` 下的版本、回执、有效期和范围校验。单参数 PUT 同名前缀仍为模板失效。 |
| 957、965、971 | GET `coupon/create/:type`、`coupon/issue/:id`、`coupon/released/:id/status` | 模板创建、发布和发行编辑的动态表单缺类型枚举、字段与选项。未绑定的发行编辑表单有 -1 限制，不能等同直接启停。[已接操作](admin-legacy-coupon-export-20261211.md)分别要求模板、发布、发行权限。 |
| 979 | POST `coupon/user/grant` | 目标为 `StoreCouponUser/grant`。移动端 [type 3 赠券](../src/services/admin/AdminMobileUserService.ts#L594)有管理员与请求回执，但未证明桌面选人、券来源、受众限制、领取限额、重复领取及授权相同。GET `coupon/grant` 只列发行，不发券。 |
| 1077、1095、1097 | GET `integral/category/create`、GET `integral_config/edit_basics`、POST `integral_config/save_basics` | 现有组 5 分类添加已接，未获旧动态表单。配置菜单 79 是 type 3、tab 11，[已核实缺口](admin-legacy-sign-day-contract.md#L40)包括专用字段、保存授权和副作用。拒绝跨 tab 或用通用配置代写。 |
| 1103、1107、1109 | POST `integral/:id`、PUT `integral/set_show/:id/:is_show`、DELETE `integral/:id` | [批量添加](admin-integral-batch.md#L24)区分批量 935 与单品 958，前者无权代写。需单品建改 ID、活动及基础 SKU 身份、限量、启用资格、历史兑换订单、软删和事务回执。现有[兑换详情](integral-product-detail.md#L35)仅能佐证读取与库存约束。 |
| 1118、1119 | GET `point_record`、POST `point_record/remark/:id` | 第二百零三批已按[积分记录和内部备注](admin-finance-and-point-form-evidence.md#积分记录和内部备注)接入。原调查中，[积分操作合同](admin-integral-legacy-operations.md)只证实 UserPoint 日志与统计。独立记录实体、记录主键和备注归属未明，不允许直接改积分流水。 |
| 1141、1143 | POST `promotions/save_discount/:type/:id`、POST `promotions/save/:type/:id` | [限时折扣](../src/services/admin/AdminTimeDiscountService.ts#L504)和[第 N 件折扣](../src/services/admin/AdminNthDiscountService.ts#L534)的注释都将单根规则关联到 `save_discount`。仍缺两种保存动作完整的类型分工、新建 ID 约定、阶梯和循环规则的旧提交证据。 |
| 1145 | GET `promotions/set_status/:id/:status` | **可接入。** [四类分域](admin-promotions-legacy-contract.md)可在获准管理的类型内定位平台根记录。四个服务均有 `mutate('status')`，启用前分别校验时段、范围与规则。满送还同步有效的同域平台子层级。 |
| 1151、1153、1155、1157、1159、1161、1163、1165 | GET `video/index`、`video/info/:id`，POST `video/save/:id`，GET `video/set_status/:id/:status`、`video/set_recommend/:id/:recommend`、`video/verify/:id/:verify`、`video/take_down/:id`，DELETE `video/del/:id` | [短视频证据](admin-video-agent-legacy-evidence.md#L5)记录后台归属、审核、推荐、下架及删除状态机未明。前台详情会排除给定 ID 再随机推荐，无法作为管理详情。 |
| 1168、1170、1172、1174、1176、1178、1180 | GET `video/comment`，GET 与 POST `video/comment/reply/:id`，GET `video/comment/get_reply/:id`，DELETE `video/comment/:id`，GET `video/comment/fictitious/:video_id`，POST `video/comment/save_fictitious` | 缺回复对象、评论树、后台删除及虚拟评论的身份和审核合同。用户本人评论删除、商品评价及上传权限不可替代。 |

## 商品变更、来源及库存

各路径相对于 `/adminapi/product/`。

| 行 | 方法与路径 | 已证实范围与缺项 |
|---|---|---|
| 1493、1610 | PUT `category/set_category/:id`、GET `label_cate/:id` | 第 106 批按[分类快捷编辑](admin-product-category-catalog-20261013.md#platform-category-quick-edit)接入版本化的单字段修改。第 108 批按已冻结的资源声明及目录字段补入[商品标签分组详情](admin-product-label-catalog-20261013.md#商品标签分组详情)。继承方法的原始响应仍未确认。 |
| 1499 | POST `import_erp_product` | [旧控制器](#商品导入与清理的证据边界)读取 A 列 SPU 并去重，实际派发已注释。已接入[平台商品预览及原子导入](#从聚水潭导入平台商品)。 |
| 1507 | GET `product/attrs/:id/:type` | [库存合同](php-ts-admin-stock-migration-20261015.md#L9)与[调用夹具](../test/fixtures/php-admin-source/src/api/product.js#L547)只证明单 ID 的普通 SKU。带类型目标为 `get_attrs`，类型域、活动身份和可见字段未明，不能忽略路径类型。 |
| 1513、1519 | DELETE `product/thorough/:id`、PUT `product/set_product/:id` | [回收服务](../src/services/admin/AdminProductRecycleService.ts#L50)只处理回收与恢复。第 207 批按[彻底删除回收站自营商品](#彻底删除回收站自营商品)接入无业务引用的普通商品。第 107 批接入[单商品排序](admin-legacy-product-selection-20261211.md#商品快速编辑排序)，其他快捷变更字段仍缺依据。 |
| 1543、1545、1547、1549 | GET `copy_config`，POST `crawl`、`copy`、`crawl/save` | [前端夹具](../test/fixtures/php-admin-source/src/api/product.js#L237)表明涉及第三方商品获取和提交。[本地复制](../src/services/admin/AdminProductCopy.ts)验证内部来源商品和归属。第 119 批已接入[平台采集接口选择](admin-legacy-product-copy-config.md)。第 160 批接入[一号通商品采集](admin-legacy-product-copy-config.md#一号通商品采集)。第 161 批接入[采集商品保存](admin-legacy-product-copy-config.md#采集商品保存)，使用已验证预览和平台素材新建下架商品。第 185 批接入[采集预览](admin-legacy-product-copy-config.md#采集预览与商品列表)，沿用一号通，原始 PHP 报文仍未取得。99Api 未接入。 |
| 1567、1569、1571 | GET `product/get_temp_keys`、`product/check_activity/:id`、`product/import_card` | 已接入[活动检查](../src/routes/adminapi.ts#L523)及[商品卡密文件读取](#商品卡密文件读取)。[上传及活动包装](../test/fixtures/php-admin-source/src/api/product.js#L351)和[导入包装](../test/fixtures/php-admin-source/src/api/product.js#L617)可与[旧控制器](#商品导入与清理的证据边界)对照。[视频上传凭证](product-video-temporary-keys.md)已接入当前分片服务。 |

## DIY 读取和页面操作

各路径相对于 `/adminapi/diy/`。

| 行 | 方法与路径 | 已证实范围与缺项 |
|---|---|---|
| 528、530 | GET `get_list`、GET `get_info/:id` | [现代装修列表](../src/controllers/api/v1/AdminCrudController.ts#L2189)只取近 100 个未删、排除专用模板的页面，含原始 value 和 content。缺旧列表分页、模板与发布状态筛选、单页可编辑范围及私有素材投影，不能直接返回原始配置。 |
| 532、534、536、538 | DELETE `del/:id`、PUT `set_status/:id`、POST `update/name/:id`、POST `save/[:id]` | [页面设置](php-ts-diy-page-settings-20261023.md)和现有行级保护只证明部分现代写入。[普通页面删除和改名](admin-legacy-diy-rename.md#普通页面删除)与[切换首页](admin-legacy-diy-home.md)已分别接入。第一百一十一批按[保存和修改页面](admin-legacy-diy-save.md)接入可选 ID。缺少原 PHP 的完整字段及错误响应。 |
| 542、544、552、554 | GET `get_category`、`get_product`、`get_by_category`、`groom_list/:type` | [现有作者选择器](php-ts-diy-list-author-20261024.md#L15)提供可选公开目标。缺旧动作对应的分类实体、商品查询、按类取数、推荐类型枚举、分页和价格口径。`get_product_category` 保存的是分类样式配置。 |
| 548、550、560 | GET `recovery/:id`、`set_default_data/:id`、`get_routine_code/:id` | 第一百一十二批按页面数据与默认数据两列接入[设置和还原默认组件](admin-legacy-diy-save.md#设置和还原默认组件)。第一百三十五批接入[可见装修页小程序预览码](#可见装修页小程序预览码)。 |
| 593 | GET `newcomer_list` | [前台入口](../src/controllers/api/v1/DiyHomeController.ts#L53)把访客 UID 及查询传给新人服务。缺管理员选品与预览语义，不能借用登录用户资格或把 UID 固定为 0。 |

## 推广员已发布的渠道推广码

第八十七批接入[第 263、265 和 267 行](../audit/legacy-route-authority.json#L5155)。[旧管理路由注释](../audit/bargain-records-source-binding-20261027.json)明确三条是查看公众号、小程序和 H5 推荐码。[个人分享码](legacy-share-code-20261013.md)要求发布者本人生成，商城用[不透明场景标识](../../view/uniapp-ts/src/utils/spreadPoster.ts)进入落地页。旧管理页面的参数和响应样本尚缺，以下为新版兼容调用约定。

| GET 路径 | channel | 校验的发布来源 |
| --- | --- | --- |
| `/adminapi/agent/look_code` | official | 公众号浏览器生成的本人推广码，启用公众号取码并有对应票据。 |
| `/adminapi/agent/look_xcx_code` | routine | 用户通过 routineCode 发布的长期小程序码。 |
| `/adminapi/agent/look_h5_code` | h5 | 普通浏览器发布的本人推广码，图片由本地编码的落地页生成。 |

三个动作只接受一个正 int32 查询参数 uid。[后台目录](../src/services/admin/AdminLegacyPromoterDirectory.ts)在同一只读快照内复核平台管理员和有效的普通平台推广员，要求 is_promoter 和 spread_open 均为 1。普通管理员同时需要 promoter_code.view、promoter_directory.view、distribution.view 和 user.view。数字菜单不能授予新增权限。

[分享码服务](../src/services/other/LegacyShareCodeService.ts)复用发布时的站点、应用、类型 -1、主体、浏览器及期限策略计算唯一索引。只接受签名、描述、场景资料均一致的有效已发布记录。不在后台生成、续期、调用外部服务或使用其他渠道兜底。缺少目标、渠道未发布或索引不匹配返回 404。签名错误或参数非法返回 400。

成功返回 uid、channel、url、scene_expires_at。url 是 15 分钟有效的站内签名图片路径，场景可能更早到期，scene_expires_at 为 0 表示场景无固定期限。不得记录完整图片地址或作为永久素材保存。图片仍走现有签名下载和配置复核，查看不会建立推荐关系。[隔离测试](../test/admin-legacy-promoter-code-http.test.ts)用合成的渠道响应预置三种本人发布，逐一验证图片、落地场景和只读性。未验证线上服务商和设备扫码。

本批在第八十六批提交 `161a5cf0` 单独复现个人取码旧测试的 400 与 200 差异。[小程序运行配置](../src/services/wechat/RoutineRuntimeConfig.ts)从同一 SQL 快照取凭据，已不读取旧 cfg_* 缓存。[个人取码回归](../test/legacy-user-routine-code.test.ts)参照[私有码测试](../test/legacy-share-private-mini.test.ts)，在写入待发布记录后、取得外部凭据前更换合成 SQL AppID，断言 400、没有外发、没有发布。另外单独检查缓存值过期时不读旧键，合成渠道只收到 SQL 配对的账号和凭据。没有更改运行时凭据来源。

## 取消指定推广资格

[旧路由注释](../audit/bargain-records-source-binding-20261027.json)将源行 259 的 delete_spread 标为清除上级，261 的 delete_system_spread 标为取消推广资格。[申请审核](../src/services/agent/PromoterApplicationService.ts)通过时写入 is_promoter。[个人资料](../src/services/user/UserProfileService.ts)和[佣金计算](../src/services/order/OrderBrokerageService.ts)还会根据模式 2 或 3 独立决定资格。本次仅接入指定分销模式下未开展推广的独立账号。原页面确认步骤和响应样本未取得。

1. 普通平台管理员须有 promoter_revoke.manage、promoter_directory.view、distribution.manage 及 user.manage，后两项沿用对应查看权继承。数字菜单不授予取消权。通过 `GET /adminapi/agent/index?action=revoke&uid=编号` 取得单人确认信息，包括目标 uid、action、method、revision 和 confirm。新版确认信息绑定目标行、分销设置、管理员凭据及会话期限。
2. `PUT /adminapi/agent/stair/delete_system_spread/:uid` 只接受 revision 和 confirm 两个 JSON 字段，确认文本为“取消推广资格”。[写事务](../src/services/admin/AdminLegacyPromoterRevoke.ts)持有权限及配置表锁，使用申请、绑定与升级服务的锁并锁定用户。要求平台分销已开启、模式为 1、目标为有效的普通平台推广员且开放推广。事业部、代理商、管理及员工身份不适用。排除未删除的申请、已有等级或任务履历、直接下级及历史推广记录、两级订单归因、佣金余额或流水。保留现有上级和全部历史记录。
3. 仅将 is_promoter 从 1 置 0 并追加 promoter_revoke 审计。复核其他字段、配置、关联、权限及会话，异常整体回滚。成功 data 为空。重复取消返回 404，关联或版本冲突返回 409。不会删除推荐码、清除绑定、重算佣金或禁止将来按新资格重新申请。
4. [隔离测试](../test/admin-legacy-promoter-revoke-http.test.ts)检查权限、版本串用、模式切换、确认后新增业务、后置撤权和审计时的数据篡改。使用单连接合成数据，未证明原生并发时序。

## 上级关系变更

[管理路由和菜单](../audit/bargain-records-source-binding-20261027.json)第 247、259 行及菜单 805、270 分别表示修改和清除上级推广人。[外部接口的人工更正](../src/services/out/OutUserService.ts)和[用户注册绑定](../src/services/user/UserFinanceService.ts)都维护上下级、直属人数、推广事件与好友。人工更正不触发注册抽奖。旧管理端逐字段请求和响应没有留样，本次保留旧路径和方法，客户端需要先核对关系并传回版本。

- 修改上级先请求 `GET /adminapi/agent/index?action=parent&uid=1&spread_uid=3`。清除上级先请求 `GET /adminapi/agent/index?action=unlink&uid=1`。示例的 1 和 3 分别是用户及新推广人的 UID。返回 uid、previous_uid、spread_uid、action、method、revision。签名绑定管理员会话、目标、上级和新祖先链的行版本及业务摘要。
- `PUT /adminapi/agent/spread` 接收 uid、spread_uid、revision，要求 promoter_parent.manage。支持首次指定和更换。新上级须为目录中有效且开放推广的普通平台推广员。`PUT /adminapi/agent/stair/delete_spread/:uid` 只接收 revision，要求 promoter_unlink.manage。两者均要求平台管理员及 user.manage、distribution.manage、promoter_directory.view。数字菜单及取消资格权限均不能授予这两项操作。
- [关系服务](../src/services/admin/AdminLegacyPromoterRelation.ts)共用注册和外部更正的事务锁，按 UID 排序锁定用户、原上级和新祖先链，禁止跨事业部、循环、断链、超过 100 层和计数溢出或下溢。修改后原上级直属人数减一，新上级加一，记录绑定时间、操作者和历史事件，已存在好友不重复创建。清除只解除当前上级，绑定时间置零。保留原有好友、历史、下级、资格和佣金。新订单归因沿用[结算时的行锁和事实复核](../src/services/order/CheckoutBrokerageAuthority.ts)，不回写历史订单。
- 成功 data 为空。相同关系或旧版本返回 409。审计后复核账户、绑定事件、好友、权限和会话。异常整体回滚。[合成测试](../test/admin-legacy-promoter-relation-http.test.ts)验证权限隔离、循环、版本漂移、历史订单与佣金不变及后置撤权。单连接测试没有覆盖原生多连接争用。

## 可见装修页小程序预览码

[已提交的旧路由及安装菜单](../audit/bargain-records-source-binding-20261027.json)中，route/admin.php 第 560 行和 crmeb.sql 第 9427 行（菜单 1286）证实 GET `/adminapi/diy/get_routine_code/:id` 用于小程序预览。[小程序详情页](../../view/uniapp-ts/src/pages/diy/detail.vue)读取 options.id 并根据 is_show 决定能否显示。固定使用 `pages/diy/detail?id=正整数`，不接收任意路径、scene、环境、额外查询或请求体。返回 data 仅含数字 id 和 PNG 或 JPEG 的 data URL 字段 url。这是供调用端适配的响应约定，尚无旧 PHP 响应样本。

[处理器](../src/controllers/api/v1/AdminLegacyDiyCodeController.ts)仅限平台管理员。非超管同时需要直接授权 diy_preview.manage 和 dise.manage，数字菜单不能带出预览权限。只对存在、未删除、可显示的普通装修页生成正式版路径码，按首页相同规则验证可见组件。显式 ID 可以访问未选作首页的普通微页面，隐藏草稿、特殊模板和不存在时的默认页回退均被拒绝。该码指向动态页面，扫码时仍由前台按最新页面状态渲染。

[微信适配层](../src/services/wechat/WechatMiniProgramCodeService.ts)仅向固定目标发送路径及制码参数，使用凭据版本与页面 ID 隔离缓存，不传装修内容。只读事务在外部请求前结束，返回前重新检查管理员、页面行版本及凭据来源。期间撤权、页面变化、凭据轮换或上游异常均不交付图片。成功响应禁止共享缓存。无本地发布、订单或资金写入，真实取码会消耗渠道配额。

[合成 HTTP 测试](../test/admin-legacy-diy-code-http.test.ts)使用本地 PostgreSQL 兼容引擎、真实路由、JWT 与拦截的微信请求，未调用真实微信服务或使用真实密钥。

## 商品导入与清理的证据边界

[后台商品控制器原文](../audit/product-rule-author-source-binding-20261026.json#L70)和[逐项核对](../test/admin-product-import-source.test.ts)提供了四个入口的处理步骤。控制器属于平台后台，不能推断供应商的授权。以下保留最初核查记录。现已接入卡密文件读取、视频临时凭据和受限的平台商品清理，ERP 导入仍待补。

- 第 700–704 行的 getTempKeys 将工作委派给 UploadService。没有提供方、允许操作、对象前缀或有效期，不在 GET 返回长期密钥。
- 第 764–774 行的 import_card 接收 file，交给 readProductCardExcel 读取第 2 行起的数据并返回结果。没有直接入库。现行[两列模板](../src/controllers/api/v1/AdminLegacyProductExportController.ts#L15)可证明卡号可空、卡密必填和文本格式，[现有库存服务](../src/services/product/VirtualProductInventoryService.ts#L170)记录了旧编辑器的 key、value 行格式。原解析器的逐行错误及其他工作簿格式尚未证实。
- 第 783–803 行的 import_erp_product 以 path 指向的表格 A 列提取 SPU，去空、去重后遍历。唯一的 ProductSyncErp 派发调用已注释，随后删除文件并返回已入队提示。该提示不能证明同步成功。[现有 ERP 商品编码](php-ts-platform-erp-product-codes-20261112.md)也不能确定导入归属、覆盖策略或重试边界。
- 第 841–849 行的 thoroughDelete 在商品存在且已回收时委派给 SystemClearData 的 recycleProduct。清理服务原文未找到，不能以硬删除主行代替，也不能重复执行软删除来宣称完成。

## 从聚水潭导入平台商品

[管理端导入](../src/controllers/api/v1/AdminErpProductImportController.ts)采用显式确认的新合同。POST /adminapi/product/import_erp_product 提交 UTF-8 JSON，sheet 是单列文本，首行 SPU 或款式编码，后续最多 1000 行，去空及去重后 1 至 10 款。旧路径参数不接受，不打开或删除服务器文件。GET /erpapi/product/syncProduct 使用逗号分隔的 spu_str。两个入口均须有 connection、request_id、cate_id 和 cover_id，且 Idempotency-Key 为同一请求 UUID。只接受同源后台显式确认，X-Admin-Confirmed 绑定 erp-product-import、preview 或版本摘要、请求 UUID，三者以冒号分隔。确认提交再附带双引号包裹的 If-Match 预览版本。

平台非超管须有独立的 product_erp_import.manage、erp.connection.manage、product.manage 和 attachment.view，保留 manage 对 view 的继承。拒绝分区和带数字菜单的普通管理员。仅使用独占平台默认店铺的活动连接及有效加密凭据。[普通商品资料查询](https://openweb.jushuitan.com/dev-doc?docId=14&docType=2)的 i_ids 是款式编码数组。[投影](../src/services/erp/ErpProductCatalog.ts)只接受完整单页、启用同步的普通成品，单款至多 50 种规格，整批至多 100 个 SKU。款式和规格分别写入商品及 SKU 的 code，本地 spu 仍独立生成。使用本地平台分类和图片，不下载外部图片或导入远端 HTML。

[导入服务](../src/services/erp/ErpProductImport.ts)在事务外查询，预览及提交均前后重验授权、绑定、凭据、分类和素材。确认版本覆盖会话、输入、上下文和目录投影，资料变化要求重新预览。仅新建下架、零库存自营实物，已占用的款式或 SKU 使整批失败。复用商品保存事务与持久化事件，写入完整回执后重读每件商品、规格、审计、事件及权限。同会话同请求确认重试返回原编号，不再次查询提供方。跨入口、篡改回执或改变参数均拒绝。见[隔离合成测试](../test/admin-erp-product-import-http.test.ts)和[商品列表入口](../../view/admin-ts/src/components/ProductErpImport.vue)。

两条导入入口共用[聚水潭目录读取](../src/services/erp/ErpProviderPolicy.ts)。仅商品目录的 sale_price、cost_price 和 market_price 要求原始 JSON 数值能精确到分。按十进制有效位和指数判定，允许等价的尾零和指数写法。小于一分的差异即使在转为 JavaScript 数字后消失，也会导致预览或确认失败，不能使用旧预览入库。[双入口回归](../test/admin-erp-product-import-http.test.ts)同时核对商品、规格、审计、通知和操作回执。

## 商品卡密文件读取

[控制器](../src/controllers/api/v1/AdminVirtualCardFileController.ts)将文件传输和旧的 GET 读表分开。平台非超级管理员须同时具有 `product.manage` 和独立授权的 `product_card_import.manage`。不接受数字菜单代授、事业部、商户或门店覆盖参数。空白表下载、库存导出另有权限。

1. [库存页面](../../view/admin-ts/src/pages/product/VirtualInventory.vue)选择文件后由[请求模块](../../view/admin-ts/src/api/virtualCardFile.ts)将 UTF-8 文件原文发至 `POST /adminapi/product/product/import_card/file`。服务验证字段和行数后只返回 file、count、expires_at。这是新增的 TS 上传入口，单列于 adminSupportingUploads，不计入旧接口新增。
2. [暂存服务](../src/services/admin/AdminVirtualCardFile.ts)按当前管理员和完整令牌隔离槽位，仅存最后一份文件。文件经 AES-GCM 加密后写入 Redis，最长 90 秒。每份文件的密钥绑定会话与随机文件编号。存储失败返回 503。文件编号不包含卡号、卡密或原文件名。
3. 用户核对 SKU 和行数后，`GET /adminapi/product/product/import_card?file=…` 接收同一会话的编号，返回按原顺序排列的 `{key,value}` 数组。HEAD 同权。过期、错会话、文件替换、密文损坏均拒绝。读写缓存前后核验平台授权，返回前再检查登录令牌。响应禁止缓存，GET 不改库存或写入审计正文。取消确认、换账号或切换 SKU 时停止提交。
4. [读表规则](../src/services/admin/AdminVirtualCardSheet.ts)支持现有[Excel XML 模板](admin-remaining-export-evidence.md#模板和敏感凭据)和两列 TSV。首行必须为卡号和卡密，第二行起读取 1 到 1000 行，文件上限 2 MiB。卡号可空，卡密必填，沿用库存字段的长度和去首尾空白规则。保留前导零、重复行与文本转义。拒绝公式单元格、非文本数据、外部实体和压缩工作簿。不会请求任意网址、读取服务器路径或使用公共素材库。
5. 页面把确认后的卡密交给原有 SKU 导入接口，由其校验库存、排除重复并返回实际结果。转换后的 JSON 若超过库存接口的 512 KiB 限额，页面在写入前提示拆分，整批不提交。手工粘贴仍独立可用。[合成 HTTP 测试](../test/admin-virtual-card-file-http.test.ts)使用实际模板、编译后的 Vue 页面逻辑、后台 Axios 模块和内存数据库。只有令牌桶和 Redis 使用隔离替身。页面读取实际库存、提交卡密并重新加载，核对同一文件重传、不同规格和库存上限失败后的事务回滚。未连接真实卡库。
6. [库存查询](../src/services/product/VirtualProductInventoryService.ts)在返回 SKU 时去掉数据库 CHAR(8) 右侧填充的空格，以匹配卡密表的变长标识。测试覆盖两个短标识的独立库存和遮蔽后的列表。

## 公众号用户同步

[签入的用户分组来源](../audit/user-group-author-source-binding-20261026.json)包含三个相关入口。`route/admin.php` 第 2199 行将 GET `/adminapi/user/user/syncUsers` 交给 `syncWechatUsers`。`view/admin/src/api/user.js` 第 471 行的 `userSynchro()` 不接受自选 OpenID、用户号或目标渠道。安装 SQL 第 9214 行把菜单 759 命名为“同步公众号用户”。[路由快照](../audit/legacy-route-authority.json#L13093)与此一致。未获得旧控制器方法体、队列实现或完整响应样本。以下分批、确认和回执为迁移时的设计。

- [后台用户列表](../../view/admin-ts/src/pages/user/UserList.vue)按登录身份和权限展示[同步面板](../../view/admin-ts/src/components/WechatFollowerSync.vue)。每次确认处理一批，可暂停和继续。关闭面板会保留当前页内的进度，离开列表或切换会话后需重新开始。[调用端](../../view/admin-ts/src/api/wechatFollowerSync.ts)核对请求号、总量和每一项计数。响应未确认时重试同一编号。
- [请求入口](../src/controllers/api/v1/AdminWechatFollowerSyncController.ts)保留原 GET 路径。要求显式 Bearer、UUIDv4 的 `Idempotency-Key` 及 `X-Admin-Confirmed`。确认值是 `sync-followers:请求号:start`，后续把 start 改成前一批请求号并同时传 `X-Sync-Previous`。不得附查询或正文，拒绝预取、HEAD、跨站、主体覆盖及方法覆盖。仅平台管理员可执行，保留根管理员规则。其他管理员必须同时具备 `wechat_user_sync.manage`、`user.manage`、`user_registration.manage`，数字菜单不代授。
- [目录读取](../src/services/wechat/OfficialFollowerDirectory.ts)先取当前公众号的[关注者列表](https://www.php.cn/course/342_11283.html)，再按[批量获取用户基本信息](https://developer.cloud.tencent.com/article/1051322)核验一批至多 100 个账号。使用现有按凭据版本隔离的令牌缓存。仅访问固定微信端点，拒绝重定向、重复 JSON 键、超量或漏项、多余或错配身份。令牌、目录和资料共享 15 秒期限，同时受当前登录期限约束。目录页内分段用整页摘要核对原顺序与游标，页间沿用微信返回的游标，校验总量。不同时间取得的微信分页并非跨页一致快照。未返回和已取关的身份不会触发删除或取消关注。
- [同步事务](../src/services/admin/AdminWechatFollowerSync.ts)在网络请求前后复查权限与配置，不跨网络等待持有数据库事务。提交时核对实际绑定行版本，复用社交身份锁。只更新同一有效公众号绑定的关注状态和时间，不改原用户资料、UnionID、推荐关系或钱包。已删除、停用、冲突、其他渠道的关联以及没有首关时间的 OAuth 记录不代为绑定。已有未完成的关注事件、更新的取消关注事实或不匹配的应用也会跳过，保留[扫码首关处理](../src/services/wechat/SeckillQrSubscriberReferral.ts)。
- 对未绑定身份，本次为回调预留一天，关注不足一天计入跳过，可稍后重扫。历史关注者可以批量建立无手机号、随机登录凭据的公众号账号、社区档案和微信绑定。不接收外部昵称、头像、手机号或密码。沿用[管理员建档](../src/services/admin/AdminLegacyUserCreate.ts)的新人和等级激活设置。若注册赠礼生效，含新建账号的整批拒绝，不能代用户领奖或跳过监听后直接建档。
- [回执](../src/services/admin/AdminFollowerSyncReceipt.ts)随建档事务写入。成功返回请求号、下一批请求号、是否重放、本批扫描、新增、更新、已一致、跳过、累计核对和总人数。前一批位置和微信游标封存在服务端，绑定凭据版本、操作者、会话及请求号。重试读取原回执，不再次调用微信。下一批编号由服务器确定，回执损坏、登录身份或配置变化时拒绝续传。各批独立提交，后续失败不撤回已核验的批次。
- [目录合成测试](../test/official-follower-directory.test.ts)和[HTTP 及客户端测试](../test/admin-wechat-follower-sync-http.test.ts)使用模拟微信和隔离 PGlite。没有请求真实微信、修改生产账号或授予数据库权限。尚未验证真实公众号的接口权限和原生 PG16 多会话争用。

## 彻底删除回收站自营商品

第 207 批接入 DELETE `/adminapi/product/product/thorough/:id`。[旧路由和控制器](../test/admin-product-import-source.test.ts)只允许回收站商品，[列表操作](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L1320)传商品 ID。[供应商服务](../src/services/supplier/SupplierProductRecycleService.ts)提供了按来源区分基础规格、活动规格及保留退役凭据的项目内先例。没有取得 SystemClearData 的完整级联规则。这里采用受限平台合同，未复用供应商的删除凭据。

- [入口](../src/controllers/api/v1/AdminProductPurgeController.ts)仅接受同源、显式确认、无正文和查询串的 DELETE。限平台超级管理员或同时持有 `product.manage`、`product_purge.manage` 的平台账号。数字菜单不代授。旧的回收和恢复操作保持原行为。
- [商品列表](../../view/admin-ts/src/pages/product/ProductList.vue)在确认 ERP 关闭后显示入口。[确认框](../../view/admin-ts/src/components/ProductPurge.vue)先核对名称、商品 ID、SPU 和规格数量，要求手输 ID。[客户端](../../view/admin-ts/src/api/productPurge.ts)使用 UUID v4 作为 Idempotency-Key。X-Admin-Confirmed 为 `product-purge:<id>:preview:<key>`。提交以版本替换 preview，If-Match 传同一带双引号的版本。未确认结果可按原参数重试，登录和页面变化使预览失效。
- [清理事务](../src/services/admin/AdminProductPurge.ts)只接受已下架、已回收、无子商品的自营普通商品。检查真实销量、库存、累计入库量、退役状态、订单行、购物车、虚拟库存、库存流水、活动、优惠券适用范围、社区和其他引用。已启用 ERP、引用尚在、回收事件未完成、关联超限或范围不明时拒绝。`is_sold` 是售罄提示，不能用于推断实际销量。
- 只读预览按七个集合计算版本，绑定账号会话、权限、请求号、完整内容及行版本。提交重新核权，先取得砍价来源、规格分配、商品写入和 ERP 配置锁，随后以 NOWAIT 表锁排除并发引用。每个集合最多一万行。只清理基础属性、属性结果、基础规格、基础详情、商品分类等关联、商品附赠券配置和主记录。按行数和内容摘要核对删除结果。保留同号活动数据、其他商品、共享媒体及历史记录。写入独立回执和系统日志，回读、延迟约束或权限复核失败均回滚。
- [独立安装脚本](../src/migrations/adminProductPurge.ts)须由有权锁定相关表且与运行时隔离的所有者在单个事务内安装。第 265 批扩展旧关联保护。运行角色需要专用模式 USAGE、fence() 和 label_bound(integer) 的 EXECUTE、回执表 SELECT 和 INSERT、七张清理表 SELECT 和 DELETE、引用表 SELECT，以及既有管理权限和日志写入权限。不可授予专用模式 CREATE 或回执改写、删除和清空权限。固定无参函数只在提交时锁定清理表和引用表，持锁期间短暂影响其他写入。另一个函数只返回旧标签关联是否阻止删除，不向运行角色授予辅助表商品 ID 读取权。已有安装由所有者在同一事务使用 `ADMIN_PRODUCT_PURGE_GUARDS_SQL` 更新保护函数并单独授权，保持原回执。未接入启动安装。
- [合成测试](../test/admin-product-purge-http.test.ts)使用隔离数据库、受限角色及真实 JWT。未在业务数据库执行安装或删除，未取得原生 PG16 并发验证。

## 撤销未使用的平台用户档案

签入的 Admin 路由第 2324 行定义 user 资源。第 208 批接入 DELETE `/adminapi/user/user/:id`，范围限定为[两条后台建档入口](admin-legacy-user-create.md)建立、至今未改动且无业务关联的普通 H5 用户。旧删除控制器的完整处理范围仍缺证据。此操作不处理消费者注销、已使用账号或批量清理。

1. [后台用户列表](../../view/admin-ts/src/pages/user/UserList.vue)提供撤销操作。仅平台管理员可用，非超级管理员须同时拥有 user.manage、user_registration.manage 和 user_removal.manage。旧数字菜单和原有编辑授权不会授予撤销权限。
2. [调用端](../../view/admin-ts/src/api/userRemoval.ts)使用空正文、规范正整数 UID、UUID v4 Idempotency-Key 和 X-Admin-Confirmed。首次以 `user-removal:UID:preview:请求号` 只读预览，核对昵称、手机号末四位和建档时间。输入完整 UID 后用版本摘要替换 preview，同时以带引号的 If-Match 提交。响应丢失时只重试原请求。
3. [服务](../src/services/admin/AdminUserRemoval.ts)核验用户、社区身份和原建档日志具有相同创建事务号，核对两张表完整字段、初始余额和注册值。旧档案、缺日志、同号冲突、使用记录或订单、客服转接、支付、资金流水、访问历史、权益等关联均阻断。预览与确认之间的账号、授权或身份变化使确认失效。
4. 确认事务取得手机号目录锁和固定表锁，再次核验。停用两条身份、软删除并清空昵称、账号及手机号，替换原密码值，保留 UID 和历史。回执绑定操作者、会话、请求号和撤销结果，独立保留。审计或终态核对失败则回滚。不能用旧建档回执取回已删除的 UID。
5. [可选安装 SQL](../src/migrations/adminUserRemoval.ts)需由专用所有者在事务内安装，运行角色仅获该模式 USAGE、固定加锁函数 EXECUTE 和回执 SELECT、INSERT，另须能读取用户、社区身份和日志，检查关联表只需所用的关联列，例如资金流水和访问历史仅需 SELECT(uid)。须具备限定列更新与日志写入权限。前提不满足返回不可用。[合成 HTTP 测试](../test/admin-user-removal-http.test.ts)覆盖受限角色和前端重试。本批未对真实库执行安装。

## 查看已发布的推广方式

[旧路由正文](../audit/bargain-records-source-binding-20261027.json)第 334 行将 `GET /adminapi/agent/promoter/mode/:type` 指向 AgentManage/promoterMode，业务名为“分销推广方式”。[CRMEB 多门店功能清单](https://doc.crmeb.com/pro/rmebprov4_1/42747)区分商品详情链接、商品海报与分销推广二维码。[分销规则](https://doc.crmeb.com/single/v56/20599)也将分享途径与推广资格和上下级绑定分开。已签入的 SystemConfigServices 第 1270 至 1285 行处理绑定状态变更，不能据此让该 GET 修改关系。尚无旧控制器、类型编号或完整响应样本。以下是本次迁移的只读约定。

[推广人列表](../../view/admin-ts/src/components/PromotionModeColumn.vue)按 uid 和渠道查询本人已发布的有效分享场景。类型 1 只接受 h5 和 product_id，返回可复制的商品分享落地页链接。类型 2 要求 product_id，按 h5、official 或 routine 返回当前商品名称、核验过的商品图和已发布的对应渠道二维码，组成商品海报预览。类型 3 只接受 uid 和渠道，复用[本人推广码](#推广员已发布的渠道推广码)的三种来源。海报和个人码返回经校验的内嵌图片，不另行发放图片访问凭证。关闭、换账号或切换筛选后清除预览，最长展示十五分钟，场景提前过期则提前清除。

[目录授权](../src/services/admin/AdminLegacyPromoterDirectory.ts)在同一只读快照中复核平台身份、推广资格和渠道授权。普通角色需持有 promoter_mode.view、promoter_code.view、promoter_directory.view、user.view 和 distribution.view。商品途径另需 product.view，只接受当前公开的自营商品。[分享服务](../src/services/other/LegacyShareCodeService.ts)核对发布索引与场景记录、签名、站点、渠道、产品和所有者，没有可复用的发布则拒绝。不代用户发码、发送消息、续期或改动上下级。见[合成回归](../test/admin-promotion-mode-http.test.ts)。

## ERP 商品目录和历史回执的归属

[普通商品查询](../src/services/erp/ErpProductCatalog.ts)仍使用平台专用账号。服务商未附带 shop_id 和 app_key 时沿用账号范围，若整页或任一规格声明了这两项，必须与当前平台店铺和应用一致。名称、单位、规格、编码、条码、修改时间等投影字段中含本次查询的访问令牌或应用密钥时整批拒绝，不进入预览、商品草稿和回执。

[导入服务](../src/services/erp/ErpProductImport.ts)将原始绑定、范围版本、凭据和已消费授权纳入第二版回执签名。相同发起人使用相同请求号和版本重试时，必须通过当前授权及原归属核对。只轮换回调地址或后续编辑商品不影响历史结果。原授权或绑定发生变化后返回 409，不再查询商品，也不改写原回执。旧版缺少该证明的本地候选回执同样不能重放或重新写入。

[合成联测](../test/admin-erp-product-import-http.test.ts)覆盖 GET /erpapi/product/syncProduct 和 POST /adminapi/product/import_erp_product。页面及规格归属冲突、多个文本字段夹带凭据时，分别核实预览及确认失败后没有商品、规格、导入回执、审计和事件。
