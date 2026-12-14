# 旧 API 迁移续作记录

工作树为 `codex/php-ts-migration-d336`，起点为 `ed9f12727f793abb7ced65de568c4eb1f739dde0`。本记录只覆盖代码、测试及本地核对。尚未完成全部旧接口。

## 计数办法

依据 [PHP 路由快照](../audit/legacy-route-authority.json)，以请求方法和路径为一条记录。路由报告以快照为输入，显式指定不存在的本地 PHP 根目录。本批基线与第 336 号记录的公开统计一致。已有六条拼团读取包含在起点内。新增项逐条关联实际处理函数，不能用原有 501、已退役动作、其他接口别名或前端调用次数抵数。

| 接口域 | 旧路由 | 原待补 | 本轮新增 | 现可执行 | 已注册但不可用 | 退役 | 现待补 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| api | 457 | 4 | 0 | 446 | 6 | 1 | 4 |
| admin | 1153 | 689 | 360 | 809 | 15 | 0 | 329 |
| supplier | 182 | 31 | 5 | 144 | 0 | 12 | 26 |
| kefu | 63 | 0 | 0 | 60 | 0 | 3 | 0 |
| out | 41 | 0 | 0 | 41 | 0 | 0 | 0 |
| erp | 8 | 8 | 0 | 0 | 0 | 0 | 8 |
| 合计 | 1904 | 732 | 365 | 1500 | 21 | 16 | 367 |

[逐条清单](../audit/legacy-api-continuation-20261211.json)中的 addedExecutable 对应新增处理器，actionableRemaining 是全量剩余项。openContractSubsetByDocument 将每个剩余项指向一份主要的合同或证据文档，互斥且覆盖全部 367 项。文档可能讨论相邻操作或历史分母，不能重复加总。confirmedEmptyActions 和 erpRuntimeReview 分别标记六个已证实的空方法和八条 ERP 漏扫记录，都属于余项的子集。前十三个检查点累计补入 120、155、166、179、198、201、217、227、238、261、265、270、274 条，剩余 612、577、566、553、534、531、515、505、494、471、467、462、458 条。带 supplier 前缀的平台后台接口仍要求管理员身份。第六批的三条和第三十四批的两条位于供应商独立接口域。后续各批相对上一个检查点的增量和剩余量列在下文。

## 供应商自用接口

[供应商发票与余项](supplier-api-remaining-evidence.md)列出五条已补读取和其余 26 条的证据。列表、状态统计和按申请 ID 取订单使用 `supplier.order.view`，租户只取自已验证的供应商会话。先筛已付款的自有履约单和完整商品集，确认归属、发票唯一性和归档状态。付款主单、其他供应商子单、其他用户或模板 ID 不能代替指定申请。见[独立的合成租户测试](../test/supplier-invoice-legacy-http.test.ts)。

第三十四批的[面单发件设置及模板](supplier-api-remaining-evidence.md#供应商自用电子面单)另需供应商设置读取和面单管理权。配置只取会话所属供应商，不能回退到平台或同号门店。见[隔离测试](../test/supplier-waybill-legacy-http.test.ts)和[源码还原测试](../test/supplier-owned-metadata-route-predecessor.test.ts)。后者从面单恢复到发票，再恢复到自有元数据和原 Hono 入口。

## 平台后台的 360 条入口

| Admin 路径首段 | 数量 | 业务边界和记录 |
| --- | ---: | --- |
| marketing | 66 | [指定名单赠券](admin-legacy-coupon-grant.md)、[积分分类、优惠券模板创建、发布及发行状态表单](admin-legacy-marketing-form-contract.md)、[秒杀读](admin-seckill-legacy-read-contract.md)和[写](admin-seckill-legacy-write-contract.md)、[拼团砍价](admin-combination-bargain-legacy-write-contract.md)、[积分](admin-integral-legacy-operations.md)、[优惠券](admin-legacy-coupon-export-20261211.md)、[分域促销](admin-promotions-legacy-contract.md)、[套餐](admin-discount-package-legacy-write-contract.md)、[边框背景](admin-decorative-legacy-write-contract.md)、[状态确认](admin-legacy-marketing-status-contract.md)和[发行券、分域促销启停](admin-legacy-offer-status-contract.md)、[积分商品写入](admin-legacy-integral-product.md)、[短视频、评论读取和删除、推荐和展示](admin-legacy-short-video.md) |
| user | 40 | [普通建档](admin-legacy-user-create.md)、[时长赠送](admin-legacy-membership-duration.md)、[用户目录及足迹](admin-user-legacy-reads.md)、[分组、标签及批量操作](admin-user-legacy-assignments.md)、[状态与账户](admin-user-legacy-account.md)、[付费会员](admin-legacy-membership-20261211.md)、[会员卡与套餐状态](admin-legacy-membership-status.md)、[权益](admin-membership-right-legacy-write-contract.md)、[协议](admin-legacy-membership-agreement.md)、[激活码](admin-legacy-membership-scan.md)、[标签分类详情](admin-legacy-directory-contract.md)、[来源统计](admin-legacy-user-source-header.md)、[昵称与自定义单选资料编辑](admin-legacy-user-profile.md)、[直属下级](admin-legacy-promoter-directory.md)、[普通会员等级赠送](admin-legacy-user-level-grant.md) |
| supplier | 31 | [代审订单售后拒绝](admin-legacy-order-refusal.md#平台拒绝供应商订单售后)、[手填运单修订](admin-legacy-order-tracking.md#平台修订供应商手填快递)、[订单及售后备注](admin-legacy-remarks.md)、[统计及资金流水](admin-supplier-reports-legacy.md)、[账单](admin-supplier-bills-legacy.md)、[凭证表单](admin-supplier-transfer-form.md)、[订单和拆单](admin-supplier-orders-legacy.md)、[供应商发票和售后](admin-supplier-finance-legacy.md)、[目录表单](admin-supplier-directory-legacy-forms.md)和[配货单预览](admin-supplier-picking-sheet.md)、[供应商包裹运单](admin-legacy-order-tracking.md#平台代查供应商包裹) |
| app | 46 | [消息模板目录和创建表单](admin-legacy-wechat-template-reads.md)、[新增与启停](admin-legacy-wechat-template-writes.md)、[编辑与版本保护](admin-legacy-wechat-template-edit.md)、[话术](admin-speechcraft-legacy-write-contract.md)、[渠道码报表、编辑信息、启停和软删除](admin-wechat-qrcode-legacy-contract.md)、[反馈](admin-feedback-legacy-contract.md)、[本地图文与关键词](admin-wechat-content-legacy-contract.md)、[微信客服人员管理](admin-wechat-kefu-legacy-evidence.md) |
| finance | 14 | [充值](admin-recharge-legacy-reads.md)、[佣金及资金账本](admin-legacy-ledger-entry.md)、[提现](admin-withdrawal-legacy-routes.md) |
| cms | 15 | [栏目和内容](admin-cms-legacy-write-contract.md) |
| order | 20 | [自营订单售后拒绝](admin-legacy-order-refusal.md)、[自营配货单](admin-order-picking-sheet.md)、[订单详情、拆分和快递公司](admin-order-legacy-detail-reads.md)、[发票](admin-invoice-legacy-routes.md)、[同城配送记录](admin-city-delivery-records-legacy-contract.md)、[核销预览与历史](admin-order-writeoff-legacy-reads.md)、[自营包裹运单读取及修订](admin-legacy-order-tracking.md)、[平台发件设置和面单模板](admin-legacy-waybill-read.md) |
| diy | 15 | [个人中心](admin-legacy-member-design-20261211.md)、[商品设计](admin-product-design-legacy-write-contract.md)、[主题和悬浮窗](admin-design-settings-legacy-contract.md)、[作者目录、普通草稿与访客预览](admin-legacy-diy-selectors.md)、[普通页面重命名](admin-legacy-diy-rename.md) |
| store | 6 | [提货点、地图、营业及回收](admin-legacy-pickup-store-20261211.md) |
| setting | 38 | [数据组定义](admin-legacy-group-catalog.md)、[签到天数组](admin-legacy-sign-day-contract.md)、[运费模板](admin-legacy-shipping-writes-20261211.md)、[外部接口目录及账号操作](admin-legacy-out-read.md)、[存储元数据](admin-legacy-storage.md)、[会员及平台通知目录与受限站内信配置](admin-legacy-notification-catalog.md)、[配置分类、导航及站点展示字段](admin-legacy-config-class-reads.md)和[本人退出](admin-legacy-header.md)、[商城标志和缩略图配置](admin-legacy-presentation-settings.md)、[注册、等级激活与付费会员设置](admin-legacy-user-settings.md) |
| system | 5 | [系统表单、受限答卷和状态操作](admin-system-form-legacy-operations.md) |
| product | 7 | [商品范围、上下架、配送和标签选择](admin-legacy-product-selection-20261211.md)、[商品活动关联检查](admin-legacy-product-activity-check.md)、[普通和活动商品规格](admin-legacy-product-attributes.md) |
| export | 16 | [平台商品](admin-legacy-product-export-contract.md)、[事业部订单](admin-division-order-export.md)、[快递公司和脱敏答卷](admin-legacy-reference-export.md)、[秒杀、砍价和积分订单](admin-legacy-catalog-export.md)、[充值、佣金及发票](admin-finance-legacy-exports.md)、[资金和积分](admin-legacy-ledger-entry.md)、[拼团](admin-legacy-coupon-export-20261211.md)、[供应商流水](admin-supplier-reports-legacy.md)和[账单](admin-supplier-bills-legacy.md)、[推广员名册](admin-legacy-promoter-directory.md#推广员名册导出) |
| agent | 14 | [等级和任务明细测试](../test/admin-legacy-distributor-detail-http.test.ts)、[推广员审核](admin-promoter-legacy-review-contract.md)、[事业部角色和申请审核表单](admin-legacy-division-role-forms.md)、[推广员名册、下级、付款订单和统计](admin-legacy-promoter-directory.md) |
| file | 3 | [附件分类与本人上传方式读写](admin-legacy-directory-contract.md) |
| work | 16 | [企业微信部门、群成员、渠道码和客户群群发](admin-legacy-work-directory.md)、[渠道分类](admin-legacy-work-channel-category.md)、[渠道码与自动拉群](admin-legacy-work-history.md)、[群发详情和群主选群](admin-legacy-work-template-history.md)、[朋友圈投递](admin-legacy-work-moment-results.md) |
| menus、logo、erp、copyright | 4 | [本人菜单、标识、ERP 开关与版权展示](admin-legacy-header.md) |
| freight | 2 | [快递公司详情和创建表单](admin-legacy-express-resource.md) |
| refund | 1 | [平台自营售后备注](admin-legacy-remarks.md) |
| city | 1 | [地区子级选择](admin-legacy-directory-contract.md) |

本轮合计 228 条 GET、53 条 POST、54 条 PUT 和 30 条 DELETE。GET 包含明确确认后才会执行的旧状态操作。独立权限、数字菜单原有涵义、调用方法和作用域以各模块文档及 HTTP 测试为准。充值列表可筛未支付，汇总始终限已付。余额和积分调整共用同一幂等账本，GET 状态操作必须显式确认，部分表单和设计操作要求版本与操作编号。商品全部选择缺筛选范围时拒绝，避免误选。答卷默认隐藏自由文本及个人资料，微信人工提现在无法确认手工配置时拒绝。本轮未发起支付或供应商外部请求。旧页面未提供完整的请求或响应样本时，使用已提交的编辑器、解码器或同业务服务核对字段，未声称逐字段一致。商品导出按请求读取一致快照，旧客户端没有携带跨页标识，并发变更可能导致不同页数据变化。

## 第四十三至四十六批的实际变更

| 批次 | 路由提交 | 新增 | 待补 | 范围 |
| --- | --- | ---: | ---: | --- |
| 43 | `b36448c6` | 4 | 373 | [站点展示字段](admin-legacy-config-class-reads.md#站点展示字段目录及排序)。限制在平台系统分类 26 的八个字段，列表、编辑表单、排序及显隐不返回配置值。 |
| 44 | `f7d8e781` | 2 | 371 | [自营手填运单](admin-legacy-order-tracking.md#自营手填快递修订)。按已发货独立实物订单修订快递公司和单号，排除受管任务及已有发货通知。 |
| 45 | `4e58a866` | 2 | 369 | [供应商手填运单](admin-legacy-order-tracking.md#平台修订供应商手填快递)。平台独立授权，逐行核对供应商归属并绑定供应商版本。 |
| 46 | `d58b108c` | 2 | 367 | [平台代审供应商订单](admin-legacy-order-refusal.md#平台拒绝供应商订单售后)。只允许拒绝唯一且已预占的待审申请，核验释放、通知任务与回执。 |

按第九批分组，平台后台剩余 329 条，系统及外部服务 148、用户和营销 56、履约 64、公共组 35、其他 26。另有商城 4、供应商 26 和 ERP 8 条。第四十五、四十六批的供应商路径属于平台后台，不能用来抵扣供应商自己的待补接口。

## 第三十七至四十二批的实际变更

| 批次 | 路由提交 | 新增 | 待补 | 范围 |
| --- | --- | ---: | ---: | --- |
| 37 | `b13d9911` | 4 | 385 | [外部接口账号](admin-legacy-out-read.md)。新增、编辑、启停和删除，限制一次性签发及凭据轮换。 |
| 38 | `0b58513e` | 2 | 383 | [拒绝自营订单售后](admin-legacy-order-refusal.md)。按订单主键定位唯一可处理申请，释放预占，保存通知任务及回执。 |
| 39 | `bc8717f3` | 2 | 381 | [会员时长赠送](admin-legacy-membership-duration.md)。正数天数，须确认计入免费会员领取。 |
| 40 | `b8cc9637` | 1 | 380 | [指定名单赠券](admin-legacy-coupon-grant.md)。核对发行版本、库存、已领记录和每笔用户券。 |
| 41 | `11da6611` | 2 | 378 | [平台普通建档](admin-legacy-user-create.md)。防止占用已有手机号，启用注册赠礼时拒绝代建。 |
| 42 | `9d4e9243` | 1 | 377 | [用户批量操作](admin-user-legacy-assignments.md#按明确名单批量操作)。等级和时长限单人，赠券使用指定名单，分组与平台标签先预览再替换。 |

按第九批分组，平台后台剩余 339 条，系统及外部服务 152、用户和营销 56、履约 70、公共组 35、其他 26。另有商城 4、供应商 26 和 ERP 8 条。上述接口依据旧调用和现有业务服务限定输入。账号编辑、拒绝售后、赠送权益、建档和批量替换均需要客户端提交版本或确认信息。

## 第三十二至三十六批的实际变更

从 `3fa4b963` 的 397 条余项继续，新增 6 个 GET、1 个 POST 和 1 个 DELETE。第三十五批的三类设置共享同一对入口，按方法只计两条。

| 批次 | 提交 | 新增 | 剩余 | 受理范围 |
| --- | --- | ---: | ---: | --- |
| 32 | `c5a30558` | 1 | 396 | [平台短视频评论删除](admin-legacy-short-video.md)。只允许删除已核实归属、没有子回复的评论，软删除和计数同事务提交。 |
| 33 | `b9fd7ba9` | 2 | 394 | [平台面单](admin-legacy-waybill-read.md)。发件默认资料和按快递公司查询模板，读取前后复核授权与配置。 |
| 34 | `7e1261f6` | 2 | 392 | [供应商面单](supplier-api-remaining-evidence.md#供应商自用电子面单)。调用方必须具备登录租户的三项权限，未开放平台代查。 |
| 35 | `fd426f25` | 2 | 390 | [用户设置](admin-legacy-user-settings.md)。注册奖励及协议、显式版本匹配的新人商品替换、普通等级激活、付费会员开关。 |
| 36 | `1239dcf3` | 1 | 389 | [普通装修草稿详情](admin-legacy-diy-selectors.md#普通草稿详情)。只读隐藏且停用的普通页面，完整校验标题、辅助空白和辅助线，拒绝私有素材及未知组件。 |

按第九批分组，平台后台剩余 351 条，系统及外部服务 156、用户和营销 62、履约 72、公共组 35、其他 26。另有商城 4、供应商 26 和 ERP 8 条。专项复核见[地区与数据组定义](admin-city-group-author-evidence.md)、[财务表单和积分](admin-finance-and-point-form-evidence.md)及[普通等级任务](admin-ordinary-level-task-evidence.md)。前端有调用但缺提交语义、权限或数据来源的动作仍在待补集合中。

## 第二十五至三十一批的实际变更

从 `096e2bac` 的 411 条余项继续，新增 12 个 GET、1 个 PUT 和 1 个 POST。下表的提交对应每次接线路由和复核证据的检查点，上一提交含该模块的业务实现与测试。

| 批次 | 提交 | 新增 | 剩余 | 受理范围 |
| --- | --- | ---: | ---: | --- |
| 25 | `44d5ebb8` | 2 | 409 | [短视频推荐和展示](admin-legacy-short-video.md#推荐和展示)。两个 GET 均需明确确认及版本。恢复展示限同一管理员持有的隐藏回执。 |
| 26 | `daa6550d` | 4 | 405 | [微信客服人员管理](admin-wechat-kefu-legacy-evidence.md#平台人员管理)。目录、候选、编辑和改名，不授予客服身份。 |
| 27 | `ec8c5f09` | 2 | 403 | [推广员下级订单和统计](admin-legacy-promoter-directory.md#下级付款订单)。当前关系与付款归属必须匹配，普通平台订单和完整拆单按付款主单计一次，不推算佣金。 |
| 28 | `01498c7f` | 2 | 401 | [扩展资料读写](admin-legacy-user-profile.md#自定义单选资料)。仅用户可见、可选且未绑定业务的单选项，保留其余资料及数值精度。 |
| 29 | `d6469fa4` | 1 | 400 | [按群主选群](admin-legacy-work-template-history.md#按群主选择客户群)。要求企业归属唯一，静态选择器优先于模板编号。不调用发送接口。 |
| 30 | `b79a16c7` | 1 | 399 | [申请审核表单](admin-legacy-division-role-forms.md#代理商申请审核表单)。按事业部和待审状态返回表单。通过和拒绝均用既有 POST 落库。 |
| 31 | `9e983112` | 2 | 397 | [平台图片配置](admin-legacy-presentation-settings.md)。按名查询只允许 pc_logo，缩略图只投影指定尺寸和商城实际使用的中图配置。 |

## 第十七至二十四批的实际变更

从 `95225482` 的 437 条余项继续，新增 21 个 GET、2 个 POST、3 个 PUT。下表的提交是每批接入实际路由、授权和来源证明的检查点。处理器和专项回归按模块单独提交。

| 批次 | 新增 | 余项 | 检查点 | 业务范围 |
| --- | ---: | ---: | --- | --- |
| 十七 | 7 | 430 | `388d63a5` | 商品多类型规格 1、装修选择器和预览 5、自营运单 1。 |
| 十八 | 5 | 425 | `0d101a1d` | 装修页改名 1、普通用户昵称表单与更新 2、会员站内信配置与启停 2。 |
| 十九 | 5 | 420 | `93b6b470` | 推广员名册、下级、两组人数统计和用户当前直属下级。 |
| 二十 | 1 | 419 | `c179e622` | 平台推广员名册导出。 |
| 二十一 | 1 | 418 | `58124acc` | 平台代查供应商单个快递包裹。 |
| 二十二 | 1 | 417 | `62ff2abb` | 优惠券模板新增表单，通用、品类和商品共用一条类型路由。 |
| 二十三 | 2 | 415 | `e93b8bcc` | 普通会员等级赠送表单和事务提交。 |
| 二十四 | 4 | 411 | `adf88edc` | 已公开短视频列表、指定视频详情、一级评论和回复列表。 |

- 商品规格区分普通、秒杀、砍价、拼团和积分。装修选品授权与普通目录查看分离。改名限停用的普通非默认页面，保留原组件内容和外部引用。昵称更新只接受该字段、版本及可选的同一 UID。站内信仅处理八种有实际消费方的会员事件，必须匹配会话版本，不改站外渠道。
- 推广员资格按审核结果，推广关系按当前上级计算。名册与下级的日期锚点分别为注册、建立关系时间。额外授权的五列导出不含佣金或下级身份，超过 1000 条拒绝。第二十七批补充了下级订单和实付统计。
- 自营和供应商包裹使用不同授权，均只读现有运单。核对分配、委派和完整商品集合。无承运商轨迹时明确标识商家运单来源。配置为需外发查询的渠道时返回 503。
- [管理端旧 JS](../audit/bargain-records-source-binding-20261027.json#L20)确认模板类型为 0、1、2。[普通会员赠送](admin-legacy-user-level-grant.md)只允许已激活的普通账号升级至免费永久等级，防止顺带激活、重复取得、降级或影响付费权益。
- 当时的视频读取仅处理无关联主体、已审核、已展示的内容。评论单独授权，校验根评论和所属视频，隐藏用户身份列，正文按规则过滤常见联系方式。封面与 MP4 必须为归属正确的本地附件。没有开放审核、发布及代用户发言。

## 第十四至十六批的实际变更

本次从 `28c2aa27` 继续，按原清单减少 21 条。每项均以真实路由、数据库操作和业务测试核对。缺少旧 PHP 返回样本的地方按签入的调用端和 TS 服务确定兼容范围，分项记录差异。

| 批次 | 新增 | 余项 | 本地核对范围 |
| --- | ---: | ---: | --- |
| 十四 | 14 | 444 | 提现内部备注 2、事业部角色表单 3、积分商品保存与显隐及软删除 3、企微渠道分类与批量归类 6。 |
| 十五 | 5 | 439 | 企微渠道码及自动拉群 2、客户和客户群群发 2、朋友圈投递结果 1，均为导入历史查询。 |
| 十六 | 2 | 437 | 用户来源统计、平台商品活动关联检查。 |

- 提现备注使用管理会话及记录版本签名。来源不明的旧备注拒绝覆盖，不改提现状态、收款资料或钱包。事业部表单和保存端都检查原归属和目标上级，详情不再暴露管理员账号及其他无关字段。
- 积分商品创建复用已验证的单品克隆和请求回执。初始限额为 0，当前兑换端暂不可兑。存量编辑、显隐和删除须回传详情的版本头，未开放价格、库存或 SKU 改写。
- 本地渠道分类维护和历史查看分别有独立授权，均限平台范围。客户及员工的投递归属需要完整可验证，目录已切换、同名多条或不完整时不从旧档案推断。未开启企微远端写入或消息投递。
- 来源表头共用目录过滤条件，逐来源核对计数。商品检测分别返回六类直接关联和同货号 SKU 关联，包含停用记录，不作商品可编辑结论。

按第九批的分组，平台后台剩余 397 条，系统及外部服务 166、用户和营销 92、履约 76、公共组 35、其他 28。仍有商城 4、供应商 28 和 ERP 8 条，已注册但不可用和退役项保持独立。

## 第十至十三批的实际变更

| 批次 | 新增 | 余项 | 本地核对范围 |
| --- | ---: | ---: | --- |
| 十 | 23 | 471 | CMS 5、话术 3、账户调整表单 1、消息模板读取 4、营销表单 3、系统数据组定义读取 3、自营配货 1、订单和售后备注 3。 |
| 十一 | 4 | 467 | 用户分组和标签各 1 个 POST 选择表单，两个消息渠道各 1 个 GET 创建表单。 |
| 十二 | 5 | 462 | 两个渠道各 1 个 POST 新增、1 个 PUT 启停，另有渠道码编辑信息读取 1 项。 |
| 十三 | 4 | 458 | 两个渠道各 1 个 GET 编辑表单和 1 个带版本的 PUT 更新。 |

这四批从 `1997d2cf` 续作，原有 494 条分成 36 条已补和 458 条余项。按第九批表格的相同分组，系统及外部服务组从 187 降到 166，用户和营销组从 106 降到 100，履约组从 80 降到 76，公共组仍有 40 条，其他组从 41 降到 36。平台后台合计 418 条。其余接口域共 40 条，另列于顶部总表。

- 备注仅接受对应主体的内部主键。修改已有备注要核对原值。同值不再写入。自营配货预览排除门店、代管、拆分和已分配主体。实际调用与旧桌面请求缺样的范围见[备注合同](admin-legacy-remarks.md)和[自营配货单](admin-order-picking-sheet.md)。
- 用户标签只展示可用的平台标签，表单和提交分别核验选中用户。账户调整表单不返回当前余额。系统数据组详情不读配置值。CMS、话术、营销和用户表单均用返回规则构造实际提交测试。
- 两个渠道按导入的数值类型识别。启用前检查当前使用者实际读取的数字和语义标识，现代通知保存也参加同一互斥检查。仅保存本地模板，不同步外部系统，不产生投递。后续事件选择可能随本地启停改变。删除、外部同步、下载以及会话票据仍缺业务依据。
- 截至第十三批，代理商和员工表单仍需核实既有角色、目标上级和跨事业部调整范围。第十四批已完成这项复核并接入表单。当时普通等级的旧 read 和 task、商品标签分组详情、推广列表统计均待核。第十九批已按当前关系实现推广员人数统计。

## 未决范围

第九批对第八批末的 465 条平台后台待补记录按业务范围复核。新增只统计有实际处理器和回归的 11 条。下表按首段分组，和机器清单逐条关联的文档存在交叉，数字以路由为准。

| 复核组 | 第八批末 | 新增 | 余项 |
| --- | ---: | ---: | ---: |
| [系统、设置、文件及外部服务](admin-pending-integration-evidence.md) | 191 | 4 | 187 |
| [用户、推广、营销、商品和装修](admin-pending-growth-evidence.md) | 108 | 2 | 106 |
| [履约、供应商、退款、门店和物流](admin-pending-fulfillment-evidence.md) | 83 | 3 | 80 |
| [公共入口、登录、商业授权、直播及部分企微](admin-pending-common-evidence.md) | 42 | 2 | 40 |
| 其他企微 19、导出 7、财务 7、内容 5、队列 3 | 41 | 0 | 41 |

- [签到及配置证据](admin-legacy-sign-day-contract.md)单列六条旧空方法、未确认配置名的别名和积分基本设置。现行签到奖励不会被天数组的编辑覆盖。
- [导出证据](admin-remaining-export-evidence.md)记录既有导出支持、数据范围和卡密限制。独立导出权无法通过新增路径或数字菜单获取，参见[权限回归](../test/admin-legacy-export-permissions.test.ts)。
- [商城四条路径](cart-computation-contract-20261013.md)分别涉及公开媒体来源、H5 账户切换、注销的完整事务、缺少批量领券目标。没有开放任意地址代理或通过 GET 清空账户。
- [微信客服原有 11 项](admin-wechat-kefu-legacy-evidence.md)，第二十六批接入人员目录、候选、编辑表单及改名，仍余 7 项，含私聊及代登录。现有管理员身份不能代替客服。二维码的原始回复内容与生成、凭据签发、任意地址推送仍需各自授权合同。
- point_record 及备注未证明等价于已有积分日志。促销的 save 与 save_discount 尚无可区分的完整旧入参。用户推广列表不能凭单一 spread_uid 推断关系历史或层级。
- 平台代查和供应商自用的发票读取都已接入，写入仍缺签发权限及防重合同。后台筛选条件不能替代供应商的租户身份。
- [短视频管理与分销报表](admin-video-agent-legacy-evidence.md)原有 21 项。第十九和二十四批各接入 4 项，第二十五和二十七批各接入 2 项。第三十二批接入删除无子回复的评论。余 8 条视频操作仍缺发布、审核或身份等证据。提现收款资料编辑、未核实的通知和存储配置写入、商品标签分类详情仍需相应的状态和权限证据。
- PHP 的定时和队列执行器在现行系统中没有相同执行语义，保留既有只读检查。[ERP 八项](admin-pending-common-evidence.md)在静态脚本中没有配置 TS 文件，实际应用已挂载。三项授权与一项库存处理已有服务，三项订单或售后回调尚待业务映射，商品导入返回 503。[库存事务](../src/services/erp/ErpStockService.ts)已修复 SQL 结果附加属性导致的最终复核失败，[运行时测试](../test/legacy-erp-runtime-inventory.test.ts)覆盖库存提交、冲突、重放与三类待核回执。表中按原静态口径保留全部八条，不计为本轮新增。
- 待补记录也可能有部分现代实现。仍需逐个确认旧调用协议与授权或补齐事务效果，未以证据不足作为退役理由。

## 验证范围

核对第 336 号公开报告后，原待补集合减去新增集合与当前余项逐条相等。未补项的方法、路径、目标和原始来源不变。严格前端扫描为 `scripts/admin-frontend-api-audit.ts --strict`，静态扫描为 `scripts/route-parity-audit.ts`，两者均在没有旧 PHP 根目录的条件下执行。

第十至十三批只在已有实际入口处替换原先的缺席断言。CMS、话术和营销的托管用例改验静态表单优先、授权与无写入。已落地的优惠券启停用例改验带凭证但未确认返回 400、空数据和禁止缓存。渠道信息和消息模板用例另验跨域与越权拒绝。其余未接入操作保留原检查。托管身份限制没有变化，本地没有运行托管 PG16。

通知管理服务在起点和 App 历史清单之间已有差异。按 Git 字节逐一比对，索引 3458 的原摘要对应 `0cae32bd`。来源测试先还原 `ed9f1272`，再按该文件、索引及提交还原历史原文并复核签入清单，拒绝改写或跨块使用。

第九批的[确认式启停](admin-legacy-offer-status-contract.md)把原先两份相邻测试中的三处未注册或无授权断言改为精确管理权、缺失凭证、未经确认的拒绝和无写入断言。其他未开放动作的断言、旧摘要、静态扫描口径和托管身份约束保留。配置导航先于动态菜单匹配。供应商配货单同时要求专用读权和订单查看权，姓名、电话及备注不随预览返回。

[清单测试](../test/legacy-api-continuation-ledger.test.ts)核对总量、方法、路径、互斥分类和旧清单摘要。[路由运行测试](../test/admin-legacy-live-handlers.test.ts)逐条加载后台实际处理函数、对照鉴权中间件并发起无凭证的拒绝测试。[Admin 源码还原](../test/legacy-browser-entry-admin-audit.test.ts)保留原有路由及顺序，核对每条新增的处理器、鉴权和来源。[App 字节还原](../test/app-legacy-operations-predecessors.test.ts)按文件复核已签入的原始清单，拒绝截断、替换和跨块输入。Admin 前端严格检查仍有 831 处调用、869 个路径变体，均指向可执行接口。

[合成建库测试](../test/admin-combination-hosted-migrations.test.ts)在隔离库核查建库顺序。原先的错误依次为缺少 p.nickname 和 o.refund_type，建库步骤已补入 [0021 和 0030](../../.github/workflows/worker-seckill-qr-delivery-pg16.yml#L69)。按同一测试建库清单至 0032 的六组新旧读取逐项比对。托管任务身份和 PG16 见证仍保留，未在本机模拟托管身份。

使用共享串行脚本和 Vitest 单 worker。局部测试结果不能替代全仓门禁。此前历史 App 完整运行通过 1340 项，失败 130 项，本轮抽查的 15 个块中有 9 项摘要差异，首个失败文件分别与起点相同。分类 categoryScopes 的页面检查依赖旧 categoryQuery，起点页面已改用 ordinaryCatalogue。额外的供应商商品标签历史校验有 16 项失败，其中 13 项所需日志未签入起点，另三项分别涉及 checkoutPricingLock、.gitattributes 和企业微信前端摘要或字节数，这三个文件均与起点相同。没有修改这些检查的预期。整仓类型检查因内存压力中止，另对变更文件做针对性诊断。

第六批合并复核覆盖 29 个文件、559 项测试，全部通过。对起点以来变更的 215 个 TypeScript 文件按项目配置单独诊断，未发现类型错误。

第七批的源码、路由和清单复核覆盖 29 个文件，561 项通过。快递回归 115 项、导出权限回归 34 项、签到回归 34 项、活动导出回归 40 项和财务导出专项 8 项分别通过。

第八批的来源与路由复核 29 个文件、561 项通过。企业微信及导出权限 87 项、管理导航和权限 44 项、商品导出及目录 54 项、物流公司和答卷相关 35 项、事业部与财务导出 14 项分别通过。各项含交叉回归，不能简单相加。

第九批的来源还原、清单、实际路由、ERP 和拼团夹具复核覆盖 30 个文件，568 项通过。按项目 TypeScript 配置检查本轮变更的 262 个源码、测试及托管测试文件，未发现诊断。隔离库存回调在修复前返回 400，修复后提交一次，重复推送未增加库存流水。

第九批最终业务联测覆盖 16 个文件，156 项通过。范围包括充值、供应商表单与配货单、促销和发券、上传与配置、导航与退出、导出权限以及 ERP。两组统计都包含 ERP 运行时测试，不能直接相加。68 份变更文档中的 616 个本地链接均已核对文件存在。

第十和第十一批各有 30 个来源及路由相关文件，分别通过 570 项。第十二和第十三批加入通知管理服务的原文还原，各通过 571 项。对照第 336 号公开报告，剩余动作的方法、路径、目标和来源均能回到原条目。各检查点保留已经计入的处理器，清单没有重复抵扣。

第十至十三批的业务联测在隔离环境运行 24 个文件，220 项通过，范围包括配货、备注、营销、账户和分组、系统数据组、CMS、话术、渠道码及通知模板。备注的 6 文件回归通过 82 项。渠道码与相邻内容管理的 7 文件回归通过 59 项。营销表单与邻近接口通过 47 项，另有 14 项按独立 PostgreSQL 环境条件跳过。两个渠道的模板读写和提现通知回归通过 30 项，另有 1 项原生 PG16 并发审批跳过。各组存在重叠。备注的并发请求和锁冲突使用合成数据、单连接 PGlite 和数据库错误分支，仍缺原生多连接持锁见证。

最终模板读写及编辑联测 3 个文件、27 项通过，含旧版本冲突、隐藏列变化、跨渠道和两次授权核验。分组标签与系统数据组联测 2 个文件、13 项通过。按项目配置对 `ed9f1272` 以来变更的 295 个 TypeScript 文件单独检查，诊断为零。逐项检查 75 份变更文档中的 774 个本地链接，目标文件均存在。

### 第十四至十六批的复核

对照公开报告和三个本地检查点，新增 13 条 GET、3 条 POST、3 条 PUT、2 条 DELETE。剩余集合按原始方法、路径、目标和来源逐项一致，六条已确认的空方法没有被计入新增。严格前端扫描覆盖 831 个调用位置的 869 种路径，均已注册并能执行。前端扫描只覆盖当前可见的调用点，全部旧路由的余项仍按顶部表格统计。

最终联测的 16 个业务文件通过 167 项。原生 PostgreSQL 并发提交下的目录快照用例按条件跳过，未提供外部数据库地址。另有 30 个来源、路由、台账、ERP 和拼团夹具相关文件，574 项通过。对照起点以来变更的 83 份文档，904 个本地链接的目标文件均存在。

- 第十四批把原先未接入的分类写入和积分商品写入断言改为检查精确路由、现有读取权限和无权拒绝。保留其他未开放路径的业务 501。事业部与审批联合测试 78 项通过，原生环境用例 5 项条件跳过。积分商品及邻接用例 45 项通过，3 项条件跳过。提现备注及关联用例 24 项通过。
- 第十五批的 30 个来源及路由相关文件共 573 项通过。渠道和群发详情沿用已有的不可用远端写入响应。朋友圈的错误方法仍进入 Admin 统一兜底，HTTP 200、业务 501、空数据。移动端未挂载路径返回 HTTP 404。朋友圈的 9 项合成回归通过。
- 第十六批把用户来源表头与实际桌面筛选器、来源标签和目录 count 逐组核对。商品活动依赖的 9 项专测包含旧请求包装、仅有读取权的合成角色和缺表读取授权时的失败。商品原读写 HTTP 测试 10 项通过。不同组有交叉，不能合计为独立测试数。
- 使用本地 Git 内容分别复原两份用户目录服务。Admin 筛选历史对应 `ed9f1272` 的 13174 字节，App 索引 3286 对应 `0cae32bd` 的旧版本。只有指定文件及历史读取端使用相应逆向变更。现有测试继续核对完整 SHA-256、Git blob、索引和篡改拒绝。用户统计、历史及台账复测 5 文件 104 项通过，旧筛选器的目录来源独立断言复测通过。按项目 TypeScript 配置检查本次续作以来变更的 328 个文件，未发现诊断。

### 第十七至二十四批的复核

- 以第 336 号报告的完整路径集为基线。正式接线后按每批重新生成并验证 Admin 路由前驱和全量差集。现有前端 831 个位置的 869 种路径严格检查通过。对照 `0d101a1d` 的视频和推广报表 21 项，精确扣除四条人数及目录查询、四条视频和评论查询。其余 13 项逐条保留。
- 本次最终业务联测 21 个文件中 20 个通过，共 259 项通过。优惠券模板原生 PG16 权限组的 8 项需独立数据库连接，未提供连接，条件跳过。另有 30 个路由、来源、台账、ERP 和拼团建库文件，574 项通过。按项目配置对 `ed9f1272` 以来变更的 357 个 TypeScript 文件逐项诊断为零。全仓历史阻塞另列。
- 原站内信相邻用例在已实现的两个路径上检查无正文和未知渠道的拒绝，未开放操作仍检查原响应。无令牌测试对站内信路径使用已支持的 is_system 渠道。合成测试覆盖昵称与等级延迟触发器篡改回滚、同版本并发冲突、模板读写重放、授权撤回和错误主体拒绝。PGlite 单连接无法证实原生跨会话锁时序。
- 营销 JS 按 SHA-256 复核旧创建请求和三种标签，再用实际表单提交，核对候选失效、持久化和无发行副作用。运单测试用现有供应商解码器和平台详情检查同一包裹。短视频首次测试发现通用图片策略会保留 HTTPS，已增加原始本地附件验证，并回归外链、签名复制、跨主体、同视频根评论和无播放量写入。

### 第二十五至三十一批的复核

- 每次接线后重新生成路由和前端报告，复核历史输入还原及精确增量。每次 30 个文件共 574 项通过。最终对 `ed9f1272` 以来 371 个变更的 TypeScript 文件按项目配置检查，诊断为零。原 21 条不可用、16 条退役和待补中的六个已知空方法保持原分类。
- 七批联测 16 个文件共 160 项通过。包含视频隐藏和恢复、客服人员修改与越权拒绝、单选资料过期版本拒绝、拆单去重、群主归属、审批实际提交和图片在商城的读取。超长配置用 2731 个汉字构造 8193 字节，越过应用长度上限同时满足数据库列长。
- 使用隔离的合成数据。未触发远端 CI 或托管 PG16，未据此重判此前 App 历史检查的 1340 项通过和 130 项失败。没有修改身份限制和原有门禁。

### 第三十二至三十五批的复核

- 分批重建两份路由报告和历史输入。30 个文件分别通过 574、574、576、579 项。供应商授权服务在 App 原清单索引 3656 的来源对应 `3bff515e`，先恢复到迁移起点，再逐字节恢复到该版本。既有发票、元数据和 Hono 历史证据继续参与测试。
- 第二十五至三十五批合并运行 28 个文件共 279 项通过。除前七批，还覆盖评论与计数回滚、两类面单调用、管理员和供应商隔离、用户设置的三种分支、触发器撤权、回执重试、商城奖励回读和新人商品的版本冲突。模板服务使用合成应答。未发货、签发面单或操作实际支付。
- `ed9f1272` 以来变更的 389 个 TypeScript 文件按项目配置单独诊断为零。合并回归与下方单独列出的历史失败分开统计。没有运行托管 PG16，也没有重判此前全量 App 历史检查。

### 第三十六批的复核

- 装修作者三个文件共 20 项通过。用现有组件创建函数和页面设置代码校验旧读取、现代编辑及改名回读。对旧数字菜单、撤权、额外字段和重复时间标识分别验证拒绝。新入口没有接管发布、删除或整页保存。
- 相对 `096e2bac`，第二十五至三十六批接入 20 条管理端和 2 条供应商接口，按方法计 18 条 GET、2 条 POST、1 条 PUT、1 条 DELETE。合并运行 31 个文件，299 项通过。下方的移动履约旧源码失败单列。
- 重新运行路由及历史来源检查，30 个文件的 579 项通过。严格前端报告覆盖 831 个调用点、869 个路径变体。相对迁移起点的 391 个 TypeScript 文件按项目配置检查，未产生诊断。

### 第三十七至四十二批的复核

- 相对 `e9e5e3f0`，接入 12 条平台后台操作，按方法计 3 条 GET、5 条 POST、3 条 PUT 和 1 条 DELETE。账号、订单、会员、券、用户与相邻服务合并运行 20 个文件，238 项通过。拒绝售后检查通知任务入库，未发送通知或操作支付。账号测试使用合成凭据。
- 旧用户入口与批量入口共享时长和券的操作回执。分别以两种方向跨入口重试，核对只有一份业务记录和审计。分组和标签验证预览后变动、操作中撤权与回读不符时的整批拒绝。
- 重新生成严格管理端调用报告及各域路由报告。来源、历史及路由检查共 30 个文件，580 项通过。外部用户服务提取手机号锁与唯一冲突识别，新增对应历史还原校验。保留原新人礼服务和首单来源证明，按八种开关组合核对建档限制。相对迁移起点的 411 个 TypeScript 文件按项目配置检查，无诊断。
- 本次没有运行远端托管测试或重跑完整 App 历史套件。下列既有失败仍独立记录。

### 第四十三至四十六批的复核

- 第四十三批第一轮专项中，新权限匹配误拦了基础设置导航。改为仅识别具体编辑表单和写操作，保留原有按名读取及导航权限。七个文件的 127 项复测通过。配置测试按表单生成 PUT，检查同键排序歧义、站点与门店隔离、旧值保护、撤权及回滚。
- 第四十四批的运单及相邻检查 79 项通过，第四十五批扩展至 91 项通过。第四十六批的订单拒绝专项 39 项通过。供应商的运单和拒绝复用独立订单及商品归属检查，拒绝时另查唯一申请及数量预占。
- 相对 `e9e5e3f0`，第三十七至四十六批合计接入 22 条平台后台操作，按方法计 8 条 GET、5 条 POST、8 条 PUT 和 1 条 DELETE。合并运行 29 个业务文件，425 项通过。按项目配置对迁移起点以来改过的 417 个 TypeScript 文件进行诊断，结果为零。
- 每批重新生成旧路由和管理端调用报告，历史、来源、路由及台账各项共 30 个文件、580 项通过。核对本地提交、路径、实际处理器、前驱快照和分组，退役、不可用与六个确认空方法的分类未变。测试采用隔离内存数据库和合成请求，未核验托管 PG16 的运行角色与锁权限，也未重跑完整 App 历史检查。

### 未解决的旧断言

以下用例仍有失败。相关输入在 `ed9f1272`、`28c2aa27` 和本次工作树中均已对照。没有变更原始预期或扩大权限来通过检查。

- [移动履约源码检查](../test/admin-mobile-fulfillment-migration.test.ts#L248)单文件 7 项通过、1 项失败，连同其他四个相关文件共 32 项通过、1 项失败。断言查找固定的 `SET LOCAL lock_timeout = '2s'`，下一行还检查固定的 10 秒语句超时。[实际实现](../src/services/supplier/SupplierFulfillmentService.ts#L817)在两个写事务中使用 pg_catalog.set_config，把非零现有限制与 2000、10000 毫秒分别取较小值，保留更短的限制。测试和实现的 Git 对象分别为 `8c43ecaf`、`656f16a4`，三个检查点相同。保留原断言和超时保护。
- [企微页面旧断言](../test/enterprise-wechat-migration.test.ts#L159)检查前端是否请求 contact_action。[实际客户端](../../view/admin-ts/src/api/enterpriseWechat.ts#L214)因企业范围和会话绑定不足关闭了列表和处置调用。没有重新启用这组功能。
- [规格退役测试](../test/product-sku-retirement.test.ts#L170)要求供应商编辑器使用 this.container.db，[当前代码](../src/services/supplier/SupplierProductManagementService.ts#L881)传入事务连接 tx。这组 10 项通过、1 项失败。
- [等级](../test/admin-level-definition-source-binding.test.ts)和[用户筛选](../test/admin-user-filter-source-binding.test.ts)的旧报告输入清单各有 11 和 9 项失败。固定清单包含 329 个输入，现有完整目录和路由文件共 344 个，多 15 个，缺 0 个。筛选测试另有 3 项旧订单 API 源码检查，签入的 [order.ts](../../view/admin-ts/src/api/order.ts) 为 7383 字节，历史要求 6017 字节。未截短文件或排除额外输入。
