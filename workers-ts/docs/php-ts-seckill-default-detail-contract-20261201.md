# PHP 秒杀默认详情迁移合同

本文记录 `2f3dc4d4` 的源码状态与仍需实现的默认响应。它不是部署或完整兼容性验收。

## 两个现有视图

`GET /api/seckill/detail/:id/:time?` 经过可选认证，Controller 从上下文取 UID。显式 `view=skus` 调用 `SeckillSkuCatalogService`；无 view 时调用 `ActivityService.seckillDetail`。两者已有 private/no-store，并在读取时检查当前源商品资格。认证用户还在只读 RR 快照内重查有效状态。

已检查的 Uni `src/api/seckill.ts` 和 PC `src/api/activity.ts` 均显式请求 `view=skus`，并解析 selection DTO。补默认响应不能改写或替换这个 DTO。限定目录内的搜索没有枚举旧部署、动态调用和第三方消费者，不能据此声称默认视图没有消费者。

## PHP 返回值与来源

原 PHP `StoreSeckillServices::seckillDetail` 返回下列 13 个顶层字段。Worker 默认视图目前返回安全的扁平展示投影，尚未组装该 envelope。

| 字段 | 原始来源与要求 |
| --- | --- |
| `storeInfo` | 秒杀记录、父活动、原商品、品牌、配送、标签、DIY、保障、图片、收藏、UID、库存进度、时段状态和二维码。须逐项选出公开字段，不能返回内部 DAO 全行。 |
| `buy_num` | 订单 `SUM(total_num)`，见下方精确条件；不是已支付订单条数。 |
| `reply` | DIY 开启评价时，读取原商品评价并处理图片；关闭时为空数组。 |
| `replyChance` | 同一原商品的评价统计，需核对原格式与数值类型。 |
| `replyCount` | 同一原商品的评价总数。 |
| `productAttr` | `getProductAttrDetailCache(id, uid, 0, 1, product_id, productInfo)` 的属性结果。 |
| `productValue` | 同一调用的规格结果；不能把当前 selection 的 `skus` 直接改名。 |
| `routine_contact_type` | PHP 配置值，默认 0；需保留实际值的转换合同。 |
| `store_func_status` | PHP 配置转整数，缺省 1。 |
| `store_self_mention` | 门店开启时配置转整数、缺省 0；门店关闭时为 0。 |
| `site_name` | 配置，缺省空字符串。 |
| `share_qrcode` | 配置，缺省 0；也参与二维码分支选择。 |
| `product_poster_title` | 配置，缺省空字符串。 |

订单数量的实际 DAO 条件是同 `uid`、`type = 1`、`activity_id = id`、`pid IN (0, -1)`，以及 `paid = 1 OR (paid = 0 AND is_del = 0)`。汇总 `total_num`，NULL 回退 0。PHP 对 UID 0 也调用这个查询；未证明其记录集必空，不能直接以匿名用户为由返回常量 0。

`StoreNewcomerService` 中存在相近查询和 envelope，但使用 type 7，且跳过 UID 0。它可作实现参考，不能直接当作秒杀等价实现。

PHP 在 quota 正数时以一位小数显示 `(quota_show - quota) / quota_show * 100`，并用 quota 作为显示 stock；quota 非正时 percent 为 100、stock 为 0。例如 quota=2、quota_show=3 的 PHP 呈现为 33.3，当前 Worker 为整数 33。舍入、无效分母、弱标量、异常和序列化边界尚需独立验证，不能只改这一例后宣称完整兼容。

## 可复用内容与尚未闭合的部分

`readActivityDetailDesign` 已读取活动描述、DIY、评价、保障和受限媒体。默认秒杀调用目前传 UID 0，不能直接声称保留用户个性化。普通商品详情与新人专享已有配置及收藏查询，但仍需核对 PHP 值类型、排序、缓存语义和同一快照边界。

PHP 的时段状态依赖请求上下文、配置时段、当前时区时间和活动状态；不得将当前 schedule DTO 与旧字段默认视为等价。旧的规格结果也需要分别对照 activity/base SKU 身份、价格、会员处理及字段类型。

PHP 二维码会按分享配置和微信请求选择临时微信二维码或二维码图片路径。`ActivityJoinService.activityDetailCode` 在另一接口构造站点 URL/SVG，尚未证明能替代这里的微信二维码及缓存效果。

PHP 最后异步派发 seckill visit，job 执行 `createLog` 和 `setView`，捕获并记录错误。排队成功不证明 job 已执行。当前 `ProductExperienceService.recordVisit` 使用 product 类型和自己的事务，不能冒充 seckill 访问记录或在只读事务里完成写入。

## 实现与验收边界

下一步应实现专门的默认详情 assembler，在同一只读 RR 快照内获取真实 type=1 购买数量、收藏、公开活动/原商品数据、内容和配置，保留现有资格、可信 UID、no-store 与独立 SKU 分支。每个输出字段都要有实际数据来源与原 wire 类型依据。

属性/规格、配置转换、时段、二维码、图片和 seckill visit 是这份合同的组成部分。不能用伪造的数量、空二维码、商品访问记录或 type 7 数据凑齐响应。读快照之外的媒体、二维码和访问派发需分别明确其授权、幂等与错误行为，再通过实际消费者和允许的对照验证。局部测试不证明原生数据库、队列或生产部署验收。

## 已读源码身份

- PHP `app/services/activity/seckill/StoreSeckillServices.php`：SHA256 `d8ac515b2b90b4abd4df0cd34d57d1dbb5dd7a6a9415ee7ca4d59d3bb4fcca91`，详情方法 480–638 行。
- PHP `app/dao/order/StoreOrderDao.php`：SHA256 `b9a69a31b55ff6b10e6bf0c3a80762f089d6daaaf3cef4a79bdfa0aee3213503`，数量查询 629–641 行。
- PHP `app/jobs/product/ProductLogJob.php`：SHA256 `36951f249bdb16d27d19cbc6463e02804bca7ea004ab47284b0b1366a7dc55be`。
- 当前 TS：`UserActivityController.ts`、`ActivityService.ts`、`SeckillSkuCatalogService.ts`、`StoreNewcomerService.ts`、`ProductDetailDesignData.ts`、`ActivityJoinService.ts`、`ProductExperienceService.ts` 及上述两个客户端 API。

受保护 PHP 仅作静态读取。本合同未执行 PHP、数据库、外部服务或队列，也未据此关闭完整活动迁移项。
