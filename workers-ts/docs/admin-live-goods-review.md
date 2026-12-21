# 直播商品重新提审与撤回

[旧路由快照](../audit/legacy-route-authority.json)和 [Admin 路由原文](../audit/pc-base-author-source-binding-20261028.json)的 808、810 行分别指向 `LiveGoods/audit` 与 `LiveGoods/resetAudit`。撤回路径沿用 `resestAudit` 拼写。未取得旧方法体或完整的旧回执样本。以下为本地兼容合同，确认头、请求编号和回执字段由本次迁移明确规定。

| GET 路径 | 允许的本地和远端状态 | 微信操作 | 核验成功后的本地状态 |
| --- | --- | --- | --- |
| `/adminapi/live/goods/resestAudit/:id` | 1 审核中 | 按微信商品号、审核单号撤回 | 0 未审核，保留本次单号 |
| `/adminapi/live/goods/audit/:id` | 0 未审核且有历史单号 | 按微信商品号重新提审 | 1 审核中，写入新单号 |

请求依据为公开的[商品状态查询](https://www.xbcit.com/docs/60l074ijwxj0.html)、[重新提审](https://www.xbcit.com/docs/vkjl9f9695d6.html)与[撤回审核](https://www.xbcit.com/docs/7t8d5ly7asdd.html)接口存档。尚未对接真实账号。同步任务每次最多查询 20 条，按本地行版本、状态和微信商品号更新，跳过删除或已变化的行。现代直播目录接口和定时任务仍只向微信读取。

## 调用与授权

[商品详情](../../view/admin-ts/src/pages/marketing/WechatLiveCatalog.vue)从已加载的商品读取本地编号、微信商品号、审核单号及状态，二次确认后通过[独立客户端](../../view/admin-ts/src/api/liveGoodsReview.ts)发起同源 GET。要求管理员 Bearer、无查询和正文、UUID v4 的 `Idempotency-Key` 及 `X-Admin-Confirmed`，格式为 `live-review:<操作>:<本地编号>:<微信商品号>:<审核单号>:<原状态>:<请求编号>`。禁止预取、HEAD、主体覆盖和跨站调用。成功的 data 包含 `id`、`goods_id`、`audit_id`、`audit_status`、`request_id`。重复请求返回当次回执，当前状态以重新读取为准。

仅平台超级管理员，或同时持有 `live_broadcast.manage` 和独立 `live_goods_review.manage` 的平台管理员可操作。数字菜单不能授予审核能力。导入商品缺少小程序归属列，故须独立核对并将 `LIVE_GOODS_REVIEW_APP_ID` 绑定到导入目录所属的小程序。未绑定或与 SQL 当前账号不符时拒绝操作。本次未配置任何运行环境。仅接受唯一未删除的微信商品，预检核对同一账号下的商品号、状态、名称、页面路径及远端提供的归属和审核单号。

## 不确定结果

[审核服务](../src/services/admin/AdminLiveGoodsReview.ts)在管理权限写屏障内复核凭据版本、授权和商品行，先提交 `system_log` 中的 `live_review_intent`，再由该次请求在事务外发送一次 POST。路径记录微信商品号和请求编号，摘要绑定账号、操作和各编号。第二个事务重新复核上述条件，并将审核状态和 `live_review_ack` 一同写入并回读。日志不保存原始商品、访问令牌、密钥或上游响应。

两类操作记录须一起长期保留，不得清理或按时间自动解锁。请求中断、上游拒绝、回执异常、权限或商品变化、第二次事务失败均可能留下单独的发送记录。此时同商品两种操作、不同管理员和新编号都不能重发，返回 409。需按账号、微信商品号、审核单和请求编号人工核对微信与本地记录。当前没有自动补发或解除待核对状态的入口。首次提审、驳回后编辑、新建商品和创建直播间尚未接入。删除和导入见下节。

[隔离 HTTP 联测](../test/admin-live-goods-review-http.test.ts)使用合成数据库、真实路由和模拟上游，覆盖 Vue 确认、访问控制、发送前后变化、损坏回执、重入和回滚。

## 删除和导入直播商品

[Admin 路由原文](../audit/pc-base-author-source-binding-20261028.json)第 812、824 行分别为 `LiveGoods/delete` 和 `LiveRoom/addGoods`。微信侧采用公开存档中的[删除商品](https://www.xbcit.com/docs/d07478wql393.html)、[导入商品](https://www.xbcit.com/docs/44jlelk9d8b7.html)、[商品库查询](https://www.xbcit.com/docs/60l074ijwxj0.html)和[直播间列表](https://www.xbcit.com/docs/7het86998d0j.html)协议。未取得完整旧控制器与请求样本，下列请求和回执是本次迁移定义的兼容合同。验证使用模拟微信回复，未调用真实微信服务。

[后台页面](../../view/admin-ts/src/pages/marketing/WechatLiveCatalog.vue)和[请求客户端](../../view/admin-ts/src/api/liveCatalog.ts)以当前管理员会话为准。两项操作均要求同源确认、唯一 Bearer、无查询参数、UUID v4 请求号和独立权限。仅限平台超级管理员或具备 `live_broadcast.manage` 及对应专项权限的平台管理员。审核权限、数字菜单和查看权均不能代替专项权限。小程序归属仍须与 `LIVE_GOODS_REVIEW_APP_ID` 一致。

| 路径 | 专项权限 | 操作范围 |
| --- | --- | --- |
| DELETE `/adminapi/live/goods/del/:id` | `live_goods_delete.manage` | 商品详情明确告知会从微信商品库及所有直播间永久移除。无请求体。确认头为 `live-delete:本地ID:微信商品号:审核单号:状态:all-rooms:请求号`。 |
| POST `/adminapi/live/room/add_goods` | `live_room_goods.manage` | 在直播间详情按名称或编号选择已过审商品。JSON 包含本地房间 `id`、微信 `room_id` 和 `goods` 数组，每项仅含本地 `id`、`goods_id` 和 `audit_id`。确认头按顺序为 `live-import:本地房间ID:微信房间号:本地商品ID/微信商品号/审核单号:请求号`，多件商品用冒号分隔。 |

[处理器](../src/controllers/api/v1/AdminLiveCatalogController.ts)拒绝重复键、超过 4 KiB 的正文、空批次、超过 20 件的批次、重复本地或微信编号。审核单号可为历史值 0。[服务](../src/services/admin/AdminLiveCatalog.ts)核对商品归属、名称、链接、审核状态与编号。导入仅允许未开始或直播中的开放货架，核对房间复合主键与微信房间号均唯一。微信列表最多查 10 页，每页 20 间，合计限时 15 秒，无法匹配名称、起止时间、状态或已上架时拒绝整批。单一房间或商品的本地关联核对上限为 5000 条。

发送前记录每件商品的意图，导入还要记录房间意图。与审核共用[操作记录](../src/services/admin/AdminLiveDispatch.ts)，按完整请求路径核对未完成项，孤立回执不能抵消另一笔待核对操作。发送记录与回执的管理员、请求方法和摘要必须一致，审核回执还须携带有效的审核单号。更换请求号也不能绕过校验。微信成功后重新锁定并核验本地快照。删除只隐藏并标记本地直播商品、移除关联，不改商城原商品或其他商品。导入只插入已确认的关联，拒绝已存在的关联，保留其他记录。两项操作的本地业务写入和回执原子提交。回执返回请求号、操作和商品标识，删除另含 `deleted`，导入另含两种房间编号。中断、拒绝、无法确认和本地回滚时需要人工核对，不自动重发。

默认 Admin 已可读取、删除关联。导入还要求 `live_room_goods` 的 INSERT 权限，发请求前检查。仅在显式声明 [ADMIN_LIVE_ROOM_GOODS](../src/migrations/adminLiveRoomGoods.ts) 时，当前 Admin 连接审计才接受这个增量。未改变 App、历史或默认授权配置，未在实际数据库授予权限。[权限测试](../test/admin-live-room-goods-privilege.test.ts)与[隔离联测](../test/admin-live-catalog-http.test.ts)覆盖账户边界、数据库结构变化、同源确认、页面交互、重复请求、并发、外部回执与回滚。

## 生成直播商品

[已签入的旧路由和安装 SQL](../audit/pc-base-author-source-binding-20261028.json)中，`route/admin.php` 第 802、804 行分别为 `LiveGoods/create` 和 `LiveGoods/add`。`public/install/crmeb.sql` 第 9158、9159 行分列菜单 700 生成与 701 保存。第 1483 行的商品表记录商城商品、价格类型、微信商品号及审核单号。未取得原请求与响应，以下为本次迁移的生成合同。名称和三种价格遵循[微信添加并提审商品文档存档](https://www.xbcit.com/docs/7ftjkil1l15l.html)的字段约束。生成只返回草稿，尚未上传临时素材、保存商品或向微信提审。

- [生成入口](../src/controllers/api/v1/AdminLiveCatalogController.ts)接受 POST `/adminapi/live/goods/create`。正文是最多 1024 字节的 UTF-8 JSON，只含 `product_ids`，为 1 至 20 个不重复的正整数。确认头 `X-Admin-Confirmed` 为 `live-draft:11/12` 这样的有序编号。拒绝主体覆盖、查询参数、重复键、价格、链接和素材参数。仅平台超级管理员或同时持有 `live_goods_author.manage`、`live_broadcast.manage` 和商品查看或管理权的平台管理员可用。数字菜单不能授予生成权。
- [生成服务](../src/services/admin/AdminLiveGoodsDraft.ts)在同一只读快照复核管理员、平台原商品、普通规格和平台 R2 附件。商品须审核通过、上架、有库存且未到自动下架时间，排除会员专享和预售。只读未退役的普通规格，每件至多 500 条，整批至多 5000 条。单规格商品须有唯一默认规格。缺货的规格不参与报价，所有规格缺货时不回退到商品表价格。任一商品无效则整批失败。
- 返回 `count` 和按输入顺序生成的 `list`。每条含 `product_id`、`name`、`cover_img`、限时预览 `preview`、商城小程序商品路径 `url`、`price_type`、`price`、可选的 `price2` 和 `revision`。名称取最多 28 个计量字符，非 ASCII 按两个计算。按分比较可售规格价格。不同价取最低和最高价，同价且原价一致并高于现价则展示原价与折扣价，其余为一口价。草稿摘要覆盖输出业务字段及附件行版本，不含临时预览签名。未核验对象实际尺寸或可上传性。
- [后台预览](../../view/admin-ts/src/pages/marketing/WechatLiveCatalog.vue)在输入变更和关闭时丢弃旧结果。[合成测试](../test/admin-live-goods-draft-http.test.ts)覆盖鉴权、真实 Axios 请求、批次顺序、异常商品、权限变化和无外联边界。

## 保存微信直播商品

[原路由与安装 SQL](../audit/pc-base-author-source-binding-20261028.json)第 804 行和菜单 701 指向 `LiveGoods/add`，涵盖添加和修改。与上节生成入口分开。[表结构](../migrations/0074_wechat_live_catalog.sql)保留商品 ID、审核单号和独立显示开关。未取到旧版提交和返回样本，迁移按当前平台目录定义请求与回复。微信侧依据文档存档中的[添加并提审](https://www.xbcit.com/docs/7ftjkil1l15l.html)、[更新商品](https://www.xbcit.com/docs/819g271m6b56.html)、[商品库查询](https://www.xbcit.com/docs/60l074ijwxj0.html)与[临时图片](https://www.xbcit.com/docs/k3cp99au49bk.html)。外部交互仅用模拟数据验证。

[后台](../../view/admin-ts/src/pages/marketing/WechatLiveCatalog.vue)在生成结果中展示已有微信商品和当前报价，按件确认。`current` 为空时可添加，有对应记录时，草稿 `revision` 同时绑定本地行版本和已有商品信息。多个未删除记录指向同一商城商品时拒绝生成。操作限平台超级管理员或同时持有生成所需权限和 `live_goods_publish.manage` 的平台管理员。菜单 701 不自动授予权限。账号仍须匹配 `LIVE_GOODS_REVIEW_APP_ID`。

[保存入口](../src/controllers/api/v1/AdminLiveCatalogController.ts)接受 POST `/adminapi/live/goods/add`，要求同源管理员会话，UUID v4 的 `Idempotency-Key`，不接受查询参数。1024 字节以内的 JSON 仅允许 `product_id`、`revision` 和 `target`。新增时目标为 null，修改时为 `id`、`goods_id`、`audit_id` 和 `audit_status`。确认头为 `live-save:商城商品号:目标:版本:请求号`，目标为 `submit` 或上述四个数字以斜杠连接。服务端根据当前商品和规格重新生成报价，不允许客户端指定素材、标题、账号或价格。

| 当前状态 | 微信侧与本地变更 |
| --- | --- |
| 新增 | 上传封面，提交商品并要求返回有效的商品号与审核单号。本地写入审核中、隐藏，成本列保留默认零值。 |
| 未审核 0 | 核验当前微信商品和原报价，上传主图后再次核验审核状态与归属，更新名称、封面、链接及价格。保留原编号、审核状态及显示设置。重新提审仍须单独确认。 |
| 已过审 2 | 只更新变动的价格类型及价格。不上传封面，不覆盖既有图片、名称、链接和可见性。 |
| 审核中 1、未通过 3 | 不提交修改。未确认审核失败后的重新编辑规则。 |

[封面处理](../src/services/admin/AdminLiveCover.ts)读取已核验的私有平台 R2 对象。限制源图大小、尺寸和像素数，使用 Images 生成最长边 300 像素的 JPEG，复核格式、尺寸、对象版本及 1 MiB 输出上限。处理失败不上传原图。仅向微信固定地址发送，拒绝重定向。临时素材编号不写入数据库。

[提交服务](../src/services/admin/AdminLiveGoodsPublish.ts)先提交操作意图。新增按商城商品号隔离，修改与审核、导入和删除按微信商品号互斥。网络调用期间不持有数据库写锁。上传后复核配置、会话、权限、商品和草稿。发送后重新核对，业务写入、结果编号与确认回执同事务提交。成功回复包含 `request_id`、`product_id`、`id`、`goods_id`、`audit_id` 和 `audit_status`。同一管理员和请求可以重读结果。上传失败、回执不明、外部拒绝、授权变化或本地回滚后保留意图并要求人工核对，不自动重发。

当前 Admin 默认只有商品查询与更新权限。新增还要求 `live_goods` 的 INSERT 和所属 `live_goods_id_seq` 的 USAGE。[独立增量审计](../src/migrations/adminLiveGoodsInsert.ts)仅在当前管理连接显式指定 `ADMIN_LIVE_GOODS_INSERT` 时核验表结构、序列依赖、所有者和授权。未修改实际授权。见[最小权限测试](../test/admin-live-goods-insert-privilege.test.ts)与[保存联测](../test/admin-live-goods-publish-http.test.ts)。

## 创建微信直播间

[路由快照](../audit/legacy-route-authority.json)记录 `route/admin.php` 第 820 行的 `POST /adminapi/live/room/add`，目标是 `v1.marketing.live.LiveRoom/add`。[旧菜单记录](../audit/pc-base-author-source-binding-20261028.json)的 709 项为添加直播间提交。未取得原控制器或请求样本。以下是[管理页](../../view/admin-ts/src/pages/marketing/WechatLiveCatalog.vue)和[服务端](../src/services/admin/AdminLiveRoomCreate.ts)共同采用的迁移合同。

平台管理员在主播列表选择已启用主播，核对手机直播名称、时间、三个图片编号和展示设置。除平台超管外同时要求 `live_room_create.manage`、`live_broadcast.manage` 和 `attachment.manage`。菜单 709 不能授予创建权。使用同源 Bearer、UUID v4 的 `Idempotency-Key` 以及 `X-Admin-Confirmed`，后者绑定有序字段的 SHA-256 摘要和请求编号。

| 请求字段（按确认顺序） | 校验 |
| --- | --- |
| `name` | 标题 6 至 34 个单位，非 ASCII 按两个单位计，受本地列限最多 32 个字符 |
| `anchor_id`、`anchor_name`、`anchor_wechat` | 启用且未删除的唯一匹配主播，昵称 4 至 30 个单位。上传前和发布前按绑定小程序的主播角色核对微信号 |
| `start_time`、`end_time` | Unix 秒，提前超过 10 分钟，保守限制在 180 天内，时长 30 分钟至 24 小时。同主播的既有排期不能重叠，本地删除不解除冲突 |
| `cover_id`、`share_id`、`feeds_id` | 仅允许平台 R2 图片编号。背景、分享、频道图依次裁剪为 1080×1920、800×640、800×800 的 JPEG，上限分别为 2 MiB、1 MiB、100 KiB |

按[微信创建直播间接口资料](https://www.xbcit.com/docs/35617k4q1lg7.html)准备临时素材及手机直播参数。开启商品、点赞、评论、分享，关闭官方收录、回放和客服。沿用 `LIVE_GOODS_REVIEW_APP_ID` 绑定。每次发送前复核会话、权限、排期和数据来源。成功时按微信房间号写入可见的待开播房间，返回 `id`、`room_id`、`request_id`。不保存主播电话、临时素材编号或实名验证二维码。

[回执记录](../src/services/admin/AdminLiveJournal.ts)与商品保存共用。上传前按主播保留意图，外部请求不持有数据库事务。相同管理员、账号及完整请求可重读已确认的结果。回执不明、上传失败、身份变化、同步抢先写入同一微信房间号、本地复合主键出现同号异电话或写入回读失败时，保留意图并阻止该主播自动重发。需人工核对微信侧及本地记录，远端创建不随本地回滚而撤销。见[隔离测试](../test/admin-live-room-create-http.test.ts)。
