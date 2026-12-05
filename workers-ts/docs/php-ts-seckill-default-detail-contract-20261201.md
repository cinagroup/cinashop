# PHP 秒杀默认详情迁移合同

本文记录默认响应的迁移合同与仍需实现的部分。它不是部署或完整兼容性验收。

## 两个现有视图

`GET /api/seckill/detail/:id/:time?` 经过可选认证，Controller 从上下文取 UID。显式 `view=skus` 调用 `SeckillSkuCatalogService`；无 view 时调用 `ActivityService.seckillDetail`。两者已有 private/no-store，并在读取时检查当前源商品资格。认证用户还在只读 RR 快照内重查有效状态。

已检查的 Uni `src/api/seckill.ts` 和 PC `src/api/activity.ts` 均显式请求 `view=skus`，并解析 selection DTO。补默认响应不能改写或替换这个 DTO。限定目录内的搜索没有枚举旧部署、动态调用和第三方消费者，不能据此声称默认视图没有消费者。

## PHP 返回值与来源

原 PHP `StoreSeckillServices::seckillDetail` 返回下列 13 个顶层字段。Worker 默认视图当前保持原有安全扁平展示投影，并已接入真实 `buy_num`、`userCollect` 和 `productAttr`；尚未组装完整旧 envelope。

| 字段 | 原始来源与要求 |
| --- | --- |
| `storeInfo` | 秒杀记录、父活动、原商品、品牌、配送、标签、DIY、保障、图片、收藏、UID、库存进度、时段状态和二维码。须逐项选出公开字段，不能返回内部 DAO 全行。 |
| `buy_num` | 订单 `SUM(total_num)`，见下方精确条件；不是已支付订单条数。 |
| `reply` | DIY 开启评价时，读取原商品评价并处理图片；关闭时为空数组。 |
| `replyChance` | 同一原商品的评价统计，需核对原格式与数值类型。 |
| `replyCount` | 同一原商品的评价总数。 |
| `productAttr` | `getProductAttrDetailCache(id, uid, 0, 1, product_id, productInfo)` 的属性结果。 |
| `productValue` | 同一调用的规格结果；不能把当前 selection 的 `skus` 直接改名。 |
| `routine_contact_type` | PHP 批量配置的原值，不在此强转；经实际 `more()` 调用链，缺失或 JSON null 变为空字符串。 |
| `store_func_status` | PHP 批量配置转整数；实际 `more()` 普通 key 调用将缺失或 JSON null 变为空字符串，最终为整数 0，不能只按方法中的 `?? 1` 推断为 1。 |
| `store_self_mention` | 门店开启时配置转整数、缺省 0；门店关闭时为 0。 |
| `site_name` | 配置，缺省空字符串。 |
| `share_qrcode` | PHP 批量配置原值，缺失或 JSON null 经 `more()` 变为空字符串；也参与二维码分支选择，不能预先当作整数 0。 |
| `product_poster_title` | 配置，缺省空字符串。 |

订单数量的实际 DAO 条件是同 `uid`、`type = 1`、`activity_id = id`、`pid IN (0, -1)`，以及 `paid = 1 OR (paid = 0 AND is_del = 0)`。汇总 `total_num`，NULL 回退 0。PHP 对 UID 0 也调用这个查询；未证明其记录集必空，不能直接以匿名用户为由返回常量 0。

`StoreNewcomerService` 中存在相近查询和 envelope，但使用 type 7，且跳过 UID 0。它可作实现参考，不能直接当作秒杀等价实现。

配置默认值须沿真实调用链读取：`SystemConfigService::more()` 的这次普通字符串 key 列表经过 `Arr::getDefaultValue`，每个缺失或 JSON null 值均补为空字符串；异常回退同样如此。非 null 的 JSON 标量、数组或对象保留 PHP 值，不统一转字符串。`routine_contact_type`、`site_name`、`share_qrcode`、`product_poster_title` 在此直接传递，`store_func_status` 转 PHP 整数，后者为真时才把 `store_self_mention` 转整数，否则为 0。内部 `SeckillDefaultConfigProjection` 已接收七键完整 raw/presence frame 并执行上述默认值、条件转换、受支持 PHP 数字前缀及二维码真值，不访问配置库或缓存，不对缺失 frame 伪造结果；超出支持的精确整数及容量时拒绝。另一个配送读取链使用独立的 `sys_config` 调用，不能据此假定其缓存、上下文与批量读取相同。目标库配置原值、读取预算、可读权限、完整 PHP 数字及序列化仍未验收。

内部 `SeckillDefaultDeliveryType` 已接收独立经准入的单配置观测，按真实 PHP model getter 将 null/空字符串/`"0"` 转为空数组（不会因该空数组回退原商品），保留其余逗号成员；按 `getDeliveryType` 的 PHP 真值、门店所属关系可见/未删除/严格 is_store=1 实际读源及 loose 数字字符串比较，只移除首个匹配的 `2`。已在内部同快照 assembler 的有证配置分支接线，不读取未授权配置，也不会用批量配置默认值冒充单读值。购买履约资格继续使用独立门禁。

数据 assembler 已接收完整且单独准入的七键 batch frame，将六个 top-level 字段按真实 raw 解码/默认逻辑投影；site_url 与二维码分支真值仅保留在内部，delivery/VIP/thumbnail/reviewer 与图片发布的各单配置仍需独立观测。补充真实活动的公开配送/库存展示旗标、运费、积分、重量/体积及 `add_time` 上海秒级格式（0 返回空串），不公开成本或 raw custom_form；未证实的 start/stop SQL wire、表单、其他模型字段仍待逐项核对。

## 秒杀属性与规格的具体合同

上述调用固定 `cartNum = 0`、活动 `type = 1`、基础商品 ID 为 `product_id`，并使用默认 `discount = -1`。因此此调用不查询或添加 `cart_num`，也不在这里对价格应用折扣；这不代表完整详情的其他部分不依赖 UID。

1. 属性维度先按秒杀 ID 和 type 1 查询 `store_product_attr`；仅当结果为空且有基础商品 ID 时，回退查询基础 ID 和 type 0。PHP 查询此维度未显式指定排序，不能把新的排序当作已证的原行为。字段对应 TS `storeProductAttr` 的 `id`、`productId`、`attrName`、`attrValues`、`type`，输出分别使用 `id`、`product_id`、`attr_name`、`attr_values`、`type`。
2. 活动规格值按秒杀 ID 和 type 1 查询 `store_product_attr_value`，以 `id ASC` 读取全部模型行；这里没有回退到基础商品规格值。结果以 `suk` 为键，后出现的同键行覆盖前一行。PHP 数字字符串键与空结果的 JSON 形状需要对照验证，不能假定 JavaScript 对象序列化完全相同。
3. 另外按基础商品 ID 和 type 0 读取以 `suk` 为键的 `stock,price`。每个活动值的 `product_stock`、`product_price` 分别来自匹配基础规格的库存和价格，找不到时各回退数字 0。活动行本身的 `stock`、`price`、`quota`、`unique` 仍是活动值；此缓存方法不会用基础库存夹取活动 `stock`。基础同键重复时 `getColumn` 的最终选择尚须核实。
4. `storeProductAttrValue` 能提供 `id`、`productId`、`productType`、`suk`、`stock`、`sumStock`、`sales`、`price`、`settlePrice`、`integral`、`image`、`unique`、`cost`、`barCode`、`otPrice`、`vipPrice`、`weight`、`volume`、`brokerage`、`brokerageTwo`、`type`、`quota`、`quotaShow`、`code`、`diskInfo` 和核销相关列。应按经核验的 PHP 行与 wire 类型显式映射为对应 snake_case，另加 `product_stock`、`product_price` 和 `small_image`；不能直接序列化 TS camelCase 行。TS 的 `isRetired` 等退役审计字段是目标库扩展，不因此成为旧响应字段。PHP 原查询为全模型行；这不证明将成本、佣金或目标库新增字段全部公开是安全的，字段范围及实际旧库序列化仍须核定。
5. PHP 属性模型以 `explode(',', attr_values)` 取得维度选项，保留空项与空白；活动 `suk` 也按逗号拆分并按维度位置收集参与项。维度选项与对应位置活动项的交集非空时，使用重排索引后的交集；交集为空时保留原选项。每个最终选项附 `{attr: 原值, check: false}` 于 `attr_value`。缺失维度位置、重复值和 PHP 数组键边界须用原生对照固定。现有 `parseLegacyProductAttrValues` 会 trim、移除空项并尝试 JSON，不能直接视为此步骤的等价实现；新人详情的空交集处理也不同。

会员价取决于基础 `productInfo.is_vip` 及 `vipIsOpen`：产品开关为真时还检查 `member_card_status`（缺省 1）、会员卡的 `vip_price` 开关和 `svip_price_status`（缺省 1）；条件不成立时将活动行 `vip_price` 设为数字 0。配置的原值解码、会员卡缓存及实际部署权限尚待确认，不应以当前 UID 或常量替代。`small_image` 调用 `get_thumb_water(image)`，现有签名图片处理需另证等价。

内部 `SeckillDefaultVipPrice` 已按 PHP 单读会员配置和 `isOpenMemberCardCache('vip_price', false, ...)` 的实际短路接线；处于 -1 loose 比较分支时需独立再次观察该配置，不用结算的会员门禁代替。冷缓存候选真实查询 active `member_right`，按 sort DESC,id DESC 的首个 vip_price 选择，不读取 number；暖缓存需另经准入首个相应条目（包括禁用 winner），不能将重读数据库假装为暖缓存。开关成立保留活动规格的实际 decimal string，不成立返回数字 0；数据 assembler 仅在条件观测存在时完成该条件字段。未授权的 sys_config/cache 不读。

`SeckillDefaultVipThumbnail` 与 assembler 已实际调用现有签名图片变换：禁用、空图或原字符串有问号时保留已准入图片（目标私有图片仍签名），在已准入 R2 图片/no-watermark 且尺寸满足实际限制时签名 SMALL 设置指定的宽高（现有通用尺寸协议名为 mid）。商品图与 SKU 输出独立 `small_image`，推荐评价的 pics 实际替换为对应小图，avatar 不变；原始问号观察在签名前保留，cover 的 PHP set_file_url 后状态另证。其他旧 provider、远程、旧 GD/水印、站点前缀/https 回写或缓存行为不伪造；无法证明的开启分支拒绝，未声称完整旧图片等价。

PHP 分别以 ID/type/base ID 和 ID/type 缓存维度及活动值，源码中这两项为 600 秒；基础规格另用独立缓存键，当前读取片段未规定有效期。同一 RR 快照的实时读取可以作为可审查的目标实现，但缓存失效、读到旧值及跨缓存一致性是行为变化，须明确验收，不能声称已经复现旧缓存。现有 TS SKU 选择器为安全选购而检查退休状态、唯一性并夹取可购买库存；应继续保留其保护，并单独构造详情投影，明确旧数据不满足目标约束时的行为。

PHP 和 Worker 的默认详情在 quota 正数时以一位小数显示 `(quota_show - quota) / quota_show * 100`，并用 quota 作为显示 stock；quota 非正时 percent 为 100、stock 为 0。实际默认 HTTP 入口和嵌套投影共用 `seckillDetailStock`。例如 quota=2、quota_show=3 时输出 33.3。按 IEEE double 运算，恰好处于中点时取偶，保留超出 0–100 的源结果及序列化后的负零。目标整数列超界、正配额且分母为零均拒绝。真实 PHP 运行环境、历史弱标量与旧缓存仍待对照。

## 可复用内容与尚未闭合的部分

`readActivityDetailDesign` 已读取活动描述、DIY、评价、保障和受限媒体。默认秒杀现在传入同一只读 RR 事务内重新验证的 UID，使评价点赞状态使用实际用户；匿名仍为 0，query 中的 UID 不控制身份。这项接线不等于完整默认响应或认证中间件的生产验收。普通商品详情与新人专享已有配置及收藏查询，但仍需核对 PHP 值类型、排序、缓存语义和同一快照边界。

上句说明的是当前扁平公开接口。完整旧嵌套详情另有独立推荐评价合同：PHP `getRecProductReplyCache` 的 key 是 productId/limit（3600 秒，非访客），真实 DAO order 为 add_time DESC,product_score DESC,service_score DESC（末尾重复 add_time），好评含三个 5 分，非零好评率经 BCMath 得到截断数字字符串、无好评为数字 0、启用但无评论为数字 100；未启用则两值都 0。推荐行无访客点赞、原 star 是三项均值截断字符串，`time_tran` 为相对上海时钟的时间差（等时 null），merchant 回复时间为上海年月日时分，comment 假值用原默认文案。原 UID 附公共会员等级/过期显示来自独立读取；实际会员开关权限/缓存仍待验收。

扁平默认 HTTP 视图的 `replyChance`、`replyCount` 现已共用同一条 `readSeckillDefaultReplyStats` 聚合读源。该 SQL 在原商品已授权的同一只读 RR 快照内只计 `is_del=0,status=1`；三个评分均为 5 时计好评，采用整型乘法/除法避免 `29/100` 的 JavaScript 浮点截断误差。关闭评价时不发起评价查询且两个字段均为数字 0；启用但无评价为数字 100；有评价而无好评为数字 0；有好评始终为十进制字符串（包括截断至 `'0'` 和全部好评的 `'100'`）。真实 uniapp 与 PC 选购入口明确请求 `view=skus`，其数量合同保持原数字（uniapp 布局解析严格校验数字）；其它活动/普通商品未改用这一源 wire。当前默认的访客点赞与原有审核/媒体决定保持不变，不能据此声称旧推荐行合同或缓存已完全接入。

内部 `SeckillDefaultRecommendedReplies` 与 assembler 现通过实际同一快照 SQL 读取专用排序/聚合和实际评价者最小会员字段，保留目标 status=1 审核约束为待接受区别（原 PHP 只检查 is_del），不执行访客点赞或重复旧推荐/保障查询，使用现有头像匿名化策略（尚未找到原 anonymity helper 定义）及经 owner 校验的媒体引用，签名在读取结束后。未公开订单 ID/唯一标识/同步字段，原全模型行的精确允许字段与隐私边界、缓存和复杂 pics 值仍待核定。不使用未批准的配置权力；实际有评价者时必须输入经准入的独立开关证据。

PHP 的时段状态依赖请求上下文、配置时段、当前时区时间和活动状态；不得将当前 schedule DTO 与旧字段默认视为等价。旧的规格结果也需要分别对照 activity/base SKU 身份、价格、会员处理及字段类型。

PHP 的 `activity_id=0` 时 `activity` 为 `[]`。非零 ID 调用 `StoreActivityServices::getInfo`，读取 `id,start_day,end_day,time_id`，查无父行会抛错。嵌套投影现校验该区别。展示时段先对请求 `time_id` 作原整数转换，假值时仅回退父活动的 `time_id`，不回退秒杀子行。内部 `SeckillDefaultDisplaySchedule` 已按实际 DAO 启用条件、`start_time ASC,id DESC` 及上海时钟读取显示状态，保留单条未来为 2、多条都不在当前场为 0 的差别；非零已转换安全整数若超出目标表 int32 ID 域，则无匹配而不错误回退父 ID；它不做父子日期裁剪及购买授权。新增 `SeckillDefaultRequestContext` 对调用方已完成真实兼容过滤的三字段 frame 执行受支持 PHP 数字前缀/字符串转换、`Form-type` 小写精确识别与可信传输 SSL；它不读 `param_filter_*`，不将原始 Hono query 冒充已过滤值，超界/非标量拒绝。默认 HTTP 路由在缺省 `time_id` 时使用 Think Request 已证明的整数 0。扁平详情在原只读快照内读取父活动展示时段，返回 `status`、`last_time`；已有父对象保留原字段并带上旧四字段，未引用父活动继续返回 null。购买资格沿用现有 `schedule`。显式传值（含 PHP 名称别名和数组写法）要先取得真实 `param_filter_data/type` 及过滤器结果。此时以及父行悬空或时段配置超出已验证域时，扁平接口沿用原响应，省略 `last_time`；可据此区分“未计算”和已计算为零。其余展示参数、配置读取和完整弱值语义仍待验收。

PHP 二维码会按分享配置和微信请求选择临时微信二维码或二维码图片路径。`ActivityJoinService.activityDetailCode` 在另一接口构造站点 URL/SVG，尚未证明能替代这里的微信二维码及缓存效果。

已存在的 `LegacyShareCodeService` 提供 type 1、公众号/图片生成及持久 landing 的真实实现，可复用经审查的 provider primitives；其 scene、目的页、缓存键、返回字段和独立事务与本详情不同，不能直接当作 `code_base`。PHP 默认图片分支使用 `goods_seckill_details` 目的页，附件缓存名仅含活动 ID，后续请求可能复用首个 UID/time/status 的图；临时分支会调用公众号并写二维码表。必须明确适配及验收这些实际副作用，不能用空图或另一个 SVG 凑齐响应。

旧 H5 直达地址 `/pages/activity/goods_seckill_details/index`（图片分支）和 `/pages/activity/goods_details/index?type=1`（公众号消息分支）现各有专用 Pages Functions 候选；仅按合法同源路径和活动 ID 跳转至真实注册的 `/#/pages/activity/seckillDetail`，保留安全编码 `time/status/time_id` 和有正值的 `spid` 推荐提示（匿名 0 不触发推荐绑定），通用页面其它活动类型仍交还原处理链。它不发行二维码、接受登录身份或授予购买资格。本地 Wrangler Functions 编译已证明两条精确路径进入路由表，实际 Pages 部署、旧微信/H5 端及推荐归因仍需验收；当前购买页不会将这些显示提示当作购买权限。

`SeckillDefaultWebsiteQrPng` 已使用现有 QR 库真实编码网站分支 canonical URI，采用原 Endroid 配置的低纠错级别、300 内尺寸、10 基础边距（320 外尺寸、整数 block 向下取整、居中）、黑白 PNG。独立 zlib 解压、PNG chunk CRC 与整张像素网格验证通过。该 primitive 不读站点配置、不生成微信码、不写附件、未提供实际扫码/GD 逐字节等价；目标站点来源准入、首图缓存归属及真实签名访问仍需完成。

`SeckillDefaultQrContract` 现按已准入的配置真值、可信 UID 和请求显示上下文明确分流，构造两个独立的源码缓存描述：图片仍以活动 ID 为唯一附件名称（首个实际图跨 UID/time/status 复用），网站 URI 使用另行准入的站点 origin 与可信 SSL；临时码保留 `third_type/third_id` 组合、30 天请求期限、旧消息目标与场景描述。对临时码中会破坏旧分隔符解析的显示值明确拒绝，并标记超出原 varchar(32) 的组合，而非静默截断。图片候选可直接调用真实 PNG primitive；描述并不证明附件存在/归属、公众号 ticket、账号范围、回调权威、缓存复用或任何生产副作用。

新增 `publishSeckillDefaultQrImage` 候选真实实现图片分支：受信成功读收据需绑定活动/原商品/owner/登录版本及单独 site_url 观测（不得用 HTTP Host 或批量值代替），分别独立 RR 读取与 RC 锁定重验真实表/租户/账户，事务外真实 PNG 条件创建不可覆盖的 R2 对象，活动级锁序列化首胜附件和专用 cache row 同一事务确认；再次校验缓存行与附件 owner 元数据、真实对象长度/content type/digest、账号/归属后才签发既有 /api/assets 地址。不接收旧任意附件为 winner，冲突输家仅清理本次确定不提交的独占对象，未知 commit 保留待核验。0205 owner-only DDL 与 module7 专用候选不混用已属于客服的 module2，未安装/授权。既有 signed asset GET 是 15 分钟 bearer link，并非每次重新校验活动归属；实际生产所有 writer/对象权限/清理及线上可访问性必须验收。原 PHP 有前日 module2 poster 清理，因此原首胜仅在缓存行存续期间；当前无可删除/替换的安全清理合同。

`publishSeckillDefaultQrTicket` 在候选表 `0206_seckill_default_qr_ticket.sql` 中按公众号、`third_type` 和 `third_id` 复用票据。签发前会重新核验活动归属、请求人和公众号凭据。服务请求 30 天有效期，按微信实际返回的有效秒数记录到期时间。签发结果未知时保留本次记录以供核对。目标库安装、历史票据归属核验及默认详情入口接入仍待完成。

`readSeckillQrCallbackNews` 在同一只读 RR 快照内读取既有公众号回调凭据，验证加密回调的签名、密文和 AppID，核对 ticket、场景、有效期及活动和原商品归属。根据来源中的时间和状态还原 H5 链接，图片须经归属验证。公众号 webhook 在设置独立核定的站点地址 `SECKILL_QR_CALLBACK_SITE_ORIGIN` 后启用临时秒杀码识别。首次匹配的加密回调在同一事务内写入事件、发件箱和专用发送记录，并将对应票据的扫码数加一。微信重试会取得首次回调的回复。队列消费者重新核验收件人、票据、有效期和商品后，先提交本次发送标记，再通过公众号客服接口发送一条图文。明确未提交的请求可重试，发送结果未知或发送中断的记录保留供核对。定时任务分批重投待处理记录。

部署配置默认关闭此功能。启用前需在目标库核定 `0206` 和 `0207` 表结构与角色权限，并核定旧站点地址。已启用公众号建号时，已验签的秒杀扫码关注可把票据场景中的推广 UID 带入真正创建用户的事务。服务在原公众号凭据下核对微信返回的 OpenID；在注册事务内复核凭据、对应的事件与发送记录，以及当前处理租约。活动票据在回调入库时已经绑定账号、场景和签发代次，因此队列迟到时仍能依据原收据确定推荐人。有效推广关系、绑定时间、推广人数、推广历史与好友行同一事务提交；匿名场景和已删除的推荐人继续无推广关系注册。已绑定同一公众号 OpenID 的账户保留原推荐关系。若该 OpenID 首次绑定、微信返回的 UnionID 唯一对应一个有效账户，身份事务会读取平台分销配置，按永久、临时或严格过期的限期规则以及全部用户绑定开关决定是否记录推荐关系。关系、推广人数、历史、好友与新公众号绑定同次提交。关系锁和祖先行锁阻止成环。邀请经验与佣金、等级评估、通知以及首次关注抽奖仍待验收。

PHP 最后异步派发 seckill visit，job 执行 `createLog` 和 `setView`，捕获并记录错误。排队成功不证明 job 已执行。新增候选 `SeckillVisitService` 在实际独立可写 RC 事务内，按成功读绑定的原商品 ID 追加 `store_product_log`，以可信 UID（含 0）、活动 ID、`product_type='seckill'` 聚合 `store_visit`，插入时关联原商品 ID，已有行仅在严格大于 20 秒时更新 count/add_time，使用 job 执行时钟。锁、重复拒绝和整体回滚是待核定的目标事务增强；不能用普通 `ProductExperienceService.recordVisit` 代替，不能在只读 txn 内写入。

`SeckillVisitEventService` 和 owner-only `0204_seckill_visit_event.sql` 候选提供服务端 UUID、不可变读绑定收据、只包含 ID 的队列消息、消费行锁/原访问写入/处理标记同一事务、已处理幂等返回、待处理有界 keyset 恢复（避免最早卡住事件阻塞同一 sweep 的后续事件）。收据 commit 后才可发队列；发送失败由恢复覆盖，未确认 producer commit 不得盲目换新 ID 重试。Worker 的现有队列入口现已调用持久化消费者。事务成功后才确认消息，失败时按队列退避策略重试。死信回放只接受有效事件 ID，业务身份由数据库中的事件记录提供。五分钟 cron 在受信 Worker 变量 `SECKILL_VISIT_RECOVERY_ENABLED` 为字符串 `true` 时启动恢复；当前发布配置缺省关闭。扫描固定本轮时间上界，每页最多发送 50 个 eventId 和一条续页消息，失败重试。完整详情成功后的事件生产、目标角色与表权限，以及在 PostgreSQL 上的并发和回滚行为仍待验收。未安装该 DDL、未加权限、未执行真实生产副作用。

## 实现与验收边界

`SeckillDefaultBoughtQuantity` 已在现有默认详情同一只读 RR 事务内接线：按原 type=1、可信 UID（包含 0）、活动、父单及支付/删除条件执行 `COALESCE(SUM(total_num),0)::text`，返回规范 int64 十进制文本。它没有使用新人商品的 type=7 或 `::int`，也不夹取负数。`SeckillDefaultDetailWire` 在正常、未压缩 JSON success 信封中按验证后的十进制词元直接输出 JSON 数字；即使大于 JavaScript safe integer 也不经过 Number、不加引号。`SeckillDefaultCollection` 同一快照按可信 UID、原商品 ID、type=collect/category=product 查真实关系，包括 UID 0；不使用请求 UID，不读取其它用户资料。PHP 原执行环境整数位宽/溢出、缓存、压缩信封及实际数据库权限仍待验收。

`SeckillDefaultAttributes` 已提供调用方快照内的完整属性/规格来源读取，预算采用 limit+1 并在溢出时拒绝截断结果。属性维度保留数据库返回次序，规格值按 ID 排序；不增加退休过滤。独立内部投影执行活动维度空时回退基础维度、活动规格不回退、同 suk 覆盖和基础库存/价格关联；空项/空白和非空交集保留。活动分量缺少某维度或基础 suk 重复会拒绝，原 PHP 对这些坏数据的错误处理与最终 wire 尚未证明等价。读取包含成本/佣金等原业务列，不是允许公开这些列的决定；会员配置、缩略图及 PHP 数字键/缓存行为仍需真实接线。

公开默认详情已接入上述 `productAttr`。同一快照内先取活动维度，缺失时才取原商品维度。维度非空时只查询活动 SKU 名称，并按维度位置与允许选项求交，保留原选项顺序、空项和重复项。完整候选和公开视图共用投影。每次读取最多 500 行，单行选项文本最多 20,000 个 UTF-16 码元，所选维度合计最多 100,000 个，溢出时拒绝返回截断结果。旧缓存中的历史值、完整 `productValue` 的会员价和缩略图仍待验收。

已新增内部 `SeckillDefaultDetailData`/render 组合，接入真实数量、收藏、原商品元数据、父活动四列、展示库存/时段、条件标签/保障、属性与规格读源及现有受限媒体、DIY/评价设计读取。在已有快照句柄中读源，输出内部精确数量文本，不公开成本、佣金、结算及退役审计字段。它仍未被完整默认 HTTP envelope 接线；当前扁平默认接口已返回实际购买数、收藏、已认证 UID（匿名 0）、旧 userLike 取值 0、活动库存与进度。它和嵌套投影共用原商品/品牌读源；在同一只读快照校验活动与商品归属，取可见品牌名、原商品 sales + ficti、活动引用的可展示标签。标签按 sort 倒序、id 正序排列，图标按归属核验后签名。SKU 视图仍按其原合同处理。两个读组件不创建事务或确认身份，最终 assembler 必须在已建立的可信 UID、活动/基础商品可见性及同一物理只读 RR 快照内使用。

下一步完成配置读权/真实读取、旧参数转换、VIP/缩略图/评价剩余来源及缓存、目标分销配置与已有账号推广关系验收、邀请奖励及关注抽奖、真实读绑定/图片及访问发布和完整字段准入，再接入旧 13 字段 envelope，保留现有资格、可信 UID、no-store 与独立 SKU 分支。每个输出字段都要有实际数据来源与原 wire 类型依据。

属性/规格、配置转换、时段、二维码、图片和 seckill visit 是这份合同的组成部分。不能用伪造的数量、空二维码、商品访问记录或 type 7 数据凑齐响应。读快照之外的媒体、二维码和访问派发需分别明确其授权、幂等与错误行为，再通过实际消费者和允许的对照验证。局部测试不证明原生数据库、队列或生产部署验收。

## 已读源码身份

- PHP `app/services/activity/seckill/StoreSeckillServices.php`：SHA256 `d8ac515b2b90b4abd4df0cd34d57d1dbb5dd7a6a9415ee7ca4d59d3bb4fcca91`，详情方法 480–638 行。
- PHP `app/dao/order/StoreOrderDao.php`：SHA256 `b9a69a31b55ff6b10e6bf0c3a80762f089d6daaaf3cef4a79bdfa0aee3213503`，数量查询 629–641 行。
- PHP `app/jobs/product/ProductLogJob.php`：SHA256 `36951f249bdb16d27d19cbc6463e02804bca7ea004ab47284b0b1366a7dc55be`。
- PHP `app/services/product/sku/StoreProductAttrServices.php`：SHA256 `dae3878db9eb0392b01f52c5db1d8ba1cbf35456a9ddb081150a1955f87b0de9`；`app/model/product/sku/StoreProductAttr.php`：SHA256 `93a7eda67c3f04a99d3a571968cdc2621b0adb5f7ce0cd3da9326df0ba774a0b`；`app/dao/product/sku/StoreProductAttrValueDao.php`：SHA256 `a6c3f481a168544605185059287e9e86c541a31b296a82d18421725dc05e3b8f`。
- PHP `app/services/product/product/StoreProductServices.php`：SHA256 `edf89202f65c2f6b161dbbccdb7cc68ef6270ae31c11afe91ab26aa285722943`；TS `workers-ts/src/models/schema/product_relations.ts`：SHA256 `fb5649a270f6563f05936d7807f4d2021ac0c87fa958899f49820683481c2efe`。
- 当前 TS：`UserActivityController.ts`、`ActivityService.ts`、`SeckillSkuCatalogService.ts`、`StoreNewcomerService.ts`、`ProductDetailDesignData.ts`、`ActivityJoinService.ts`、`ProductExperienceService.ts` 及上述两个客户端 API。

受保护 PHP 仅作静态读取。本合同未执行 PHP、数据库、外部服务或队列，也未据此关闭完整活动迁移项。
