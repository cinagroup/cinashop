# 商品采集接口选择

[旧路由第 1543 行](../audit/legacy-route-authority.json#L10285)指向 `CopyTaobao/getConfig`。[桌面端 product.js 第 237 至 242 行](../audit/product-ensure-author-source-binding-20261026.json#L19)的 `copyConfigApi()` 无参调用 `GET /adminapi/product/copy_config`。商品地址获取与采集入库由[其他操作](../test/fixtures/php-admin-source/src/api/product.js#L244)负责，采集读取见[一号通商品采集](#一号通商品采集)。

[安装元数据](../audit/product-ensure-author-source-binding-20261026.json#L85)第 8098、8117、8388 行将平台分类 41 标为 `copy_product`，`system_product_copy_type` 的 1 表示一号通，2 表示 99Api。[SystemConfigServices.php 第 151 至 156、1849 至 1852 行](../audit/wechat-base-author-source-binding-20261027.json#L83)只在选项 2 展开 `copy_product_apikey`。

## 返回值

[控制器](../src/controllers/api/v1/AdminLegacyProductCopyConfigController.ts)读取唯一启用的平台分类及选择项。未取得旧控制器的完整成功响应。这里沿用原配置键并补充展示名称及密钥配置状态，字段约定如下。

| system_product_copy_type | provider | api_key_configured |
| ---: | --- | --- |
| 1 | 一号通 | null，第三方密钥不适用 |
| 2 | 99Api | 布尔值，表示平台历史密钥字段是否已填，缺项时为 false |

配置项的显示状态不用于选择服务商。只有平台定义生效，门店同名字段不参与。平台定义重复、分类错误、选择项缺失或不识别返回业务码 503。数据库只向 Worker 返回密钥是否已填，不传递原值。不会读取服务商账号、尝试认证、查询额度、发起商品采集或写入商品。返回值不证明服务已开通或凭据有效。

## 权限与验证

普通平台管理员需独立 `product_copy_config.view`、`product.manage` 和 `config.view`。数字菜单不代授独立权限，拒绝事业部和门店身份。使用已认证的后台会话，在可重复读的只读事务内复核权限和时限。拒绝查询参数、正文、租户或方法覆盖。禁止缓存，HEAD 无正文。

[合成 HTTP 测试](../test/admin-legacy-product-copy-config-http.test.ts)校验签入的桌面调用、配置元数据和服务源码摘要，覆盖两种服务商、空值、错误配置、权限撤销、敏感字段隔离、无外联与配置不变。

## 一号通商品采集

旧后台第 1547 行的 `POST /adminapi/product/copy` 指向 CopyTaobao/copyProduct。[已签入的 product.js](../audit/product-ensure-author-source-binding-20261026.json)第 248–254 行由 crawlFromApi(data) 获取商品，第 260 行起另用 crawlSaveApi 保存。未取得旧请求的字段样本和完整返回。本次按[一号通商品采集协议](https://api.crmeb.com/docs/商品采集/API/商品采集.html)实现获取资料与规格预览。与现有商城内部商品复制分开处理。

- [控制器](../src/controllers/api/v1/AdminLegacyProductCopyConfigController.ts)要求平台身份。普通角色同时需要 product_collect.manage、product_copy_config.view、product.manage 和 config.view。数字菜单 182 不代授。只有平台分类和选择项能决定服务商，字段显示标志不用于选择服务商。未绑定采集应用、配置异常或选择 99Api 时返回 503，不尝试切换渠道。
- [管理端调用](../../view/admin-ts/src/api/productCollection.ts)传入最多 2048 字节的 UTF-8 JSON。仅允许 url、request_id 和 confirm。request_id 为小写 UUIDv4。同一次操作使用同一个请求号，confirm 须为“确认有权采集并消耗一号通额度”。[共用校验](../../view/common/productCollection.ts)只接受京东、淘宝、1688 和苏宁的规范 HTTPS 商品详情链接，限固定主机和数字编号。拒绝短链接、附带跟踪参数的链接及店铺地址。旧端调用需要适配确认和请求号。
- [提供方调用](../src/services/admin/AdminProductCollectionProvider.ts)使用专用 CRMEB_ONEPASS_COPY_ACCESS_KEY、CRMEB_ONEPASS_COPY_SECRET_KEY。按[应用授权](https://api.crmeb.com/docs/应用管理/获取授权TOKEN.html)及[授权头约定](https://api.crmeb.com/docs/快速入门/API概况.html)向固定 HTTPS 服务申请短期令牌，之后只调用一次 copy/goods，正文只含 url。不直连商品站点，不跟随重定向，不重试。两阶段分别限时 5 秒和 15 秒，响应上限为 16 KiB 和 1 MiB。
- 先在只读快照检查权限、配置版本和既有记录。取令牌后，在管理员写事务中锁定授权和配置，按请求号加事务锁，重新确认权限、配置和请求号。在 system_log 落实 claimed 后才提交采集请求。管理员编号和请求号相同的重试均返回 409。记录只保存请求号、状态和摘要，不写商品资料、链接原文或密钥。不在数据库事务内等待网络响应。
- 通过检查的回执记 received，调用失败或结果不符记 unknown 并返回 502。未能通过最终权限或配置检查、日志失败或中断时保留 claimed，不能推断是否已经扣费。须核对提供方记录。去重依赖日志保留且限当前管理员和请求号，不能以更换请求号作为自动重试手段。
- 成功 data 含 request_id、url 和 product。返回标题、简介、关键词、单位、金额、库存、图片引用、规格项及 variants，金额用两位小数字符串，缺失可选数值返回 null。按 items 检查每行规格选择和唯一性。远端返回来源链接时必须与请求一致。不返回远端 HTML、密钥、审核状态或本地商品标识，不下载图片或写入商品。客户端再次检查会话、请求号、来源与商品字段。
- [合成 HTTP 测试](../test/admin-product-collection-http.test.ts)使用隔离 PostgreSQL 兼容库和模拟上游。未使用实际账号、第三方数据或采集额度。未验证真实多连接竞争和服务商响应。第 185 批的独立 `POST product/crawl` 见[采集预览](#采集预览与商品列表)。99Api 的请求协议仍待核对。预览完成后另行调用[采集商品保存](#采集商品保存)。

## 采集商品保存

旧后台路由第 1549 行把 `POST /adminapi/product/crawl/save` 指向 CopyTaobao/save_product。[旧调用](../test/fixtures/php-admin-source/src/api/product.js#L260)只证明 crawlSaveApi 提交 data。未找到完整表单和响应样例。以下是 [TS 调用端](../../view/admin-ts/src/api/productCollectionSave.ts)与[保存控制器](../src/controllers/api/v1/AdminLegacyProductCopyConfigController.ts)的约定，旧端需适配。

- 仅平台管理员可用。普通角色在采集所需权限之外还要直接获得 product_collect_save.manage。旧数字菜单不能代授。会话、采集权限和配置在写入前及提交前重新检查。
- 发送不超过 512 KiB 的 UTF-8 JSON。原样带回采集返回的 request_id、url、product，另选 1 至 64 个启用的平台分类编号 cate_id 和 1 至 10 张平台轮播图 slider_image。图片均用 `/api/assets/正整数`。[共用校验](../../view/common/productCollectionSave.ts)允许按预览顺序传 sku_images，缺省使用主图。ERP 开启时需提供 code 和逐行 sku_codes。校验拒绝附加字段和非规范预览。
- received 记录附带服务端签名，绑定管理员编号、认证版本、过期时间、请求号、链接、配置版本和规范化预览。缺失、未完成、旧版无签名、被篡改或配置已改写的记录不能保存。重试要求相同账号、会话信息、配置、预览和本地选择。仅保留摘要和编号，依赖日志留存。
- [商品保存事务](../src/services/admin/AdminLegacyProductSaveService.ts)只允许新建平台下架实物，已有未删除商品占用同一链接时返回 409。使用预览的名称、简介、关键词、单位及规格价格、库存、成本、划线价和条码，缺失可选数值按零处理。单规格缺少 variants 时使用顶层价格和库存。采用快递包邮，详情使用简介或标题文本。拒绝超过商品编辑器容量的字段及不合法的规格。远程图片、详情 HTML、上游运费和审核状态均不写入。素材需先按平台上传流程取得并通过归属检查。
- 商品、规格、库存、分类、审计、保存回执及事件同事务写入。回执写入后再次核对分类、素材及来源链接的唯一性，提交后才尝试派发事件。成功返回 data.request_id、正整数 id 和 replayed。相同请求重试只返回原保存编号，变更本地选择后重放返回 409。保存不访问上游，不消耗采集额度。
- [合成测试](../test/admin-product-collection-save-http.test.ts)使用真实路由、JWT、隔离内存 PostgreSQL 兼容库和模拟上游、消息队列。覆盖旧数字菜单、跨账号、来源和素材校验、单规格和多规格、同链接冲突、迟到的会话变化、触发器修改素材归属及上架状态后的回滚。未连真实服务商，未验证真实多连接竞争。

## 采集预览与商品列表

[签入的路由](../audit/legacy-route-authority.json)源行 1545 将 POST `/adminapi/product/crawl` 指向 CopyTaobao/get_request_contents，描述为获取采集商品数据。[安装文本](../audit/product-ensure-author-source-binding-20261026.json)第 8766 行在同一条菜单 182 上保存接口 product/copy、旧地址 /adminproduct/crawl 和权限标记 product-crawl-save。下一条 183 是独立保存动作。[旧商品列表](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L123)用该标记显示采集按钮，[onCopy](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L1445)转到新增页的 type=-1 模式。旧 JS 实际调用 copy，尚未找到单独调用 crawl 的完整报文。这里按同一采集业务恢复预览，采用以下 TS 字段。

- [处理器](../src/controllers/api/v1/AdminLegacyProductCopyConfigController.ts)按前述一号通权限、授权确认和请求号协议接收 request_id、url、confirm，独立校验来源、查询串和平台身份。只向预设一号通地址提交规范链接。与 copy 共用请求记录和预览签名。两入口交叉提交同一个请求号也只能受理一次。响应字段重复或内容异常时记为 unknown，不重试。没有 99Api 协议依据时拒绝走另一服务商，不用历史密钥替代。
- 成功返回 request_id、url、product 和 [summary](../../view/common/productCrawl.ts)。多规格按实际 variants 计算平台、规格数、最低价、最高价以及库存总和，未返回的库存以 null 区别于 0。单规格无 variants 时使用顶层数值。摘要不入库。预览不下载外站图片，不执行 HTML，不写入商品。
- [商品列表](../../view/admin-ts/src/pages/product/ProductList.vue)从工具栏打开[采集对话框](../../view/admin-ts/src/components/ProductCrawl.vue)。只有明确勾选额度确认才能发起一次请求。[调用端](../../view/admin-ts/src/api/productCrawl.ts)复核来源、会话、请求号和摘要。额度状态未知时保留请求编号供核对，不提供自动重发。具有独立保存权限时可选择平台分类和本地轮播图片，有素材查看权限还可使用分页图库。ERP 开启时需补全商品和每个规格的编码。保存使用原 crawl/save，默认所有规格以首张本地图片作封面。保存结果未确认时冻结原内容，重试不再取商品或扣采集额度。
- [HTTP 测试](../test/admin-product-collection-http.test.ts)覆盖权限、错误源、金额与库存、重复键和跨路径请求号。[组件联测](../test/admin-product-collection-save-http.test.ts)用合成响应串联 Vue、Axios、Worker 和隔离 PostgreSQL 兼容库，模拟保存后丢失响应及切换会话。未使用实际服务商账号、真实商品、采集额度或原生多连接数据库。
