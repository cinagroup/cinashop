# 旧 Admin 导出证据复核

复核基点为本地提交 `29c42f80`。下列 11 条均取自[已提交的旧路由清单](../audit/legacy-route-authority.json#L6766)，方法为 GET，前缀为 `/adminapi/export/`，目标为 `v1.other.export.ExportExcel` 下的同名方法。括号内是清单标注的 Admin 来源行。第八批接入前四项，第二十批接入第 7 项的[平台推广员名册导出](admin-legacy-promoter-directory.md#推广员名册导出)，第五十八批接入[自营普通订单精确导出](#自营普通订单精确导出)，第五十九批接入[平台批量快递发货历史](#平台批量快递发货历史)，第六十五批按已提交的模板合同接入第 10 项，第七十七批接入第 9 项的[提货点导出](#第七十七批提货点导出)。第七十九批接入第 8 项的[微信用户导出](#第七十九批微信用户导出)，第一百七十一批接入[新批次卡密首次交付](#会员卡密首次交付)。运行状态以对应的[路由](../src/routes/adminapi.ts)、专项合同和回归为准。

## 有同类导出或明确调用端

第 1、2 项见[物流公司与答卷导出合同](admin-legacy-reference-export.md)，第 3、4 项见[平台商品导出](admin-legacy-product-export-contract.md)和[事业部订单导出](admin-division-order-export.md)。以下保留复核时的选型依据。

1. **`expressList`（633）**。[供应商同名导出](../src/services/supplier/SupplierExportService.ts#L410) 有完整的两列合同。只读全局 `express_company` 中展示且启用的公司，按 `sort DESC,id ASC`，上限 1000 条，表头为物流公司名称、物流公司编码，键为 `name,code`。[平台承运商选择器](../src/services/admin/AdminLegacyOrderReadSupport.ts) 证实是同一目录，选择器的 2048 上限不取代导出上限。可按该合同单独绑定平台快递查看和导出权限，不接受供应商身份，不调用同步、电子面单或物流服务。
2. **`systemFormDataExport/:id`（645）**。[系统表单页面](../../view/admin-ts/src/pages/config/SystemForms.vue#L607) 按当前模板和筛选逐页读取，每页 100 条、最多 5000 条，浏览器生成九列 CSV。已有明确的导出动作，但页面走的是现代列表。[旧答卷读取](../src/services/admin/AdminLegacySystemFormData.ts) 要求 `config.manage`，只承认未删模板与未删的来源 1、2，依据当前模板核对历史选项，隐藏自由文本、附件和联系方式。可以在独立导出授权下复用[脱敏合同](admin-system-form-legacy-operations.md#提交数据)，保留已隐藏标记，用户和手机号列留空。禁止直接将现代页面的原始用户与提交内容复制到新出口。
3. **`storeProduct`（623）**。[旧前端夹具](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L188) 明确使用 `export-storeProduct` 授权，[点击处理器](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L1337) 经 [GET 包装](../test/fixtures/php-admin-source/src/api/product.js#L362) 传逗号串 `ids` 和页码。全选还传 `all=1,cate_id,type,store_name,supplier_id,brand_id,store_label_id,excel`，消费 `header,filekey,filename,export` 并读至空页。可对照[商品目录](../src/services/admin/AdminProductCatalogReadService.ts)和[批量选择合同](admin-legacy-product-selection-20261211.md)落实受限选择与目录投影。全选时需处理排除集和缺失的门店筛选，不得扩大到其他主体。另一个 `exportData` 方法走 `getGoods`，其七列不能证明当前按钮的表头。[商品读取合同](php-ts-admin-product-read-20261015.md) 中编辑专用的固定交付内容也不应进入导出。

## 有查询服务，需明确导出范围

4. **`divisionOrderExport`（647）**。[旧事业部订单页](../scripts/admin-supplier-agent-frontend-parity-audit.ts#L156) 确认有导出动作。[平台控制器](../src/controllers/api/v1/AdminDivisionController.ts#L166) 和 [orderList](../src/services/division/DivisionManagementService.ts#L730) 有可复用的作用域、关键词、代理商、下单时间与 ID 倒序。现行查询取 `pid=0,division_id>0`，非超级管理员只能读绑定事业部，无绑定返回空。可据此做单独授权、限定订单号和佣金等业务列的安全版本。未证实旧文件列、手机号需求或额外退款和删除规则，不能套用统计页的已付条件。
5. **`storeOrder`（625）**。[旧订单页调查](../scripts/admin-user-order-frontend-parity-audit.ts#L92) 有导出、多维时间、来源、门店、供应商、支付和用户筛选。[现行平台列表](../src/services/admin/AdminOrderReadService.ts) 按当前履约单读取，需区别[支付父单和实体子单](admin-order-generations.md)。[供应商同名实现](../src/services/supplier/SupplierExportService.ts#L262) 还区分普通与发货文件、精确选择和分页，依赖供应商编号。缺平台端选中范围、表格模式、订单代际和个人信息列依据，不能删除供应商谓词后直接开放。
6. **`batchOrderDelivery/:id/:queueType/:cacheType`（631）**。[平台历史队列](../src/services/system/LegacyRuntimeCatalogService.ts#L15) 明确 7、8、9、10 分别对应明细类型 3、4、5、6。[供应商导出](../src/services/supplier/SupplierExportService.ts#L428) 会校验任务、明细和订单归属，按任务类型读取物流单号、配送员电话或虚拟发货正文。平台[旧批量任务页](../scripts/admin-user-order-frontend-parity-audit.ts#L115) 有下载动作。可核对历史状态和任务类型，但尚缺平台跨主体可见范围和敏感列授权。仅凭任务号不能返回虚拟交付内容、联系方式、队列载荷或原始错误，历史任务也不能重放。
7. **`userAgent`（613）**。[旧分销管理页](admin-supplier-agent-route-parity.md) 确有导出。[推广人报表复核](admin-video-agent-legacy-evidence.md#分销员及下级报表) 说明 `spread_count > 0` 名单与旧分销员资格仍未对齐。第十九批依照审核资格和当前关系建立平台目录，第二十批按该范围提供五列名册。原文件的金额与其他用户列仍缺依据。
8. **`wechatUser`（615）**。[旧用户页](../scripts/admin-user-order-frontend-parity-audit.ts#L120) 有用户导出，但未将按钮证明为这个方法。[现行用户查询](admin-user-legacy-reads.md) 与公众号身份资料涉及不同数据集。缺平台用户或微信关注者的对象界定、账号去重、过滤与敏感字段范围。不得将 OpenID、UnionID、电话和账号关联资料带入推测性导出。
9. **`storeMerchant`（627）**。[门店管理调查](../scripts/admin-setting-frontend-parity-audit.ts#L1482) 显示现有平台 `merchant/store` 对应门店、状态和回收管理。[实际页面](../../view/admin-ts/src/pages/operations/StoreOperations.vue) 未将此目录绑定到旧导出。缺证据区分门店、商户主体与订单归属，需确认筛选、地址及联系方式列，不能根据方法名直接复用门店或供应商列表。

## 模板和敏感凭据

10. **`storeProductCardTemplate`（641）**。已接入无参 `GET /adminapi/export/storeProductCardTemplate`。按 PHP `ExportServices.php:555` 和 `addCarMy.vue:118-135` 返回 `header: ['卡号','卡密']`、`filekey: ['card_no','card_pwd']`、空 `export` 和上海时间 `商品卡密模版_YYYYMMDDHHmmss` 文件名。仅当 Accept 明确为 `application/vnd.ms-excel` 时返回 Excel XML 空表，两列采用文本格式，填写说明单独成页。非超级管理员须同时具有 `product.manage` 与 `product_card_template.view`，禁止事业部账号。只查授权，不读库存、不消费[明文导出票据](../test/virtual-inventory-export.test.ts)。见[路由及字段测试](../test/admin-legacy-product-card-template-http.test.ts)。
11. **`memberCard/:id`（629）**。[会员页面调查](../scripts/admin-user-order-frontend-parity-audit.ts#L151) 明确将历史卡密导出收口。[现有下载](../../view/admin-ts/src/pages/user/PaidMembership.vue#L332) 只序列化首次制卡响应的内存结果，关闭即清除。[制卡合同](admin-legacy-membership-20261211.md) 不允许历史读取再次显示密码。保留历史限制。新批次可以选择下述一次性导出，直接交付真实卡号和卡密。

本复核仅引用仓库内路由证据、前端夹具、业务代码、测试和文档。涉及缺口时，可由不含真实数据的字段合同或合成样例补证。

## 自营普通订单精确导出

[已签入的旧调用](../audit/delivery-author-source-binding-20261026.json) 中 `view/admin/src/api/order.js` 的 `storeOrderApi(data)` 将参数原样传给 `GET /adminapi/export/storeOrder`。按[供应商普通文件的选择约定](../src/services/supplier/SupplierExportService.ts#L262)和[平台履约单代际](admin-order-generations.md)实现受限兼容。调用示例为 `?selection=exact&ids=11,12&type=0`。只接受 1 至 250 个互异的规范正整数，`type` 可省略，单页需能容纳全部选中项，重复键、多余筛选、全选、排除和发货文件均拒绝。尚缺原平台表格全列和筛选合同，现代页面调用保持原状。

[服务](../src/services/admin/AdminLegacyOrderExportService.ts) 要求独立的 `order.export` 和订单查看权，拒绝事业部绑定与租户头。数字菜单不转换为导出权。只读可重复读事务内复核当前身份、完整订单集合、[自营归属与分配历史](../src/services/admin/AdminSelfOperatedOrderScope.ts)和商品快照。限没有子单的普通独立快递单，排除付款父单、拆分单、隐删、预分配、门店、供货商、商户、事业部和曾委派履约的订单。商品明细每单最多 200 行、整批 2000 行，快照每行 64 KiB、整批 8 MiB。缺项、越界、错属或异常金额均整批拒绝。

返回 `header,filekey,filename,export` 及数量、CSV 字节数和快照。13 列列出编号、订单号、件数、金额、支付与退款状态和时间，按下单时间和 ID 倒序，保留未付单。无收件资料、备注、交易流水、商品原文及虚拟交付内容。文本按表格公式规则转义。重传 `snapshot` 时校验操作人、选中集、顺序和导出行版本。[HTTP 合成回归](../test/admin-legacy-order-export-http.test.ts) 覆盖角色撤权、越界、混选整批拒绝、历史委派、不可读账本、投影与原表不变，[权限回归](../test/admin-legacy-export-permissions.test.ts) 单独验证权限树和委派。

## 平台批量快递发货历史

[旧订单 JS](../audit/delivery-author-source-binding-20261026.json) 的 `batchOrderDelivery(id,type,catchType)` 按三个路径参数发起无正文 GET。结合[平台队列类型和状态](../src/services/system/LegacyRuntimeCatalogService.ts)、[表结构](../src/models/schema/legacy_runtime.ts)及[供应商文件格式](../src/services/supplier/SupplierExportService.ts#L428)，接入 `GET /adminapi/export/batchOrderDelivery/:id/:queueType/:cacheType`。只支持手动快递 `7/3` 和电子面单 `8/4`，不接触面单原文。配送员和虚拟交付两种文件涉及个人和交付资料，仍不开放。现有管理端历史页保持只读。

- 独立授权 `order_delivery.export`，同一平台管理员还须能查看 `order.view`、`order_tracking.view` 及 `legacy_runtime.view`。数字菜单、普通订单导出权和供应商运单访问权均不授予此权限。沿用平台最高权限角色规则。拒绝事业部身份、租户头、编码路径、筛选或拆页。
- [导出服务](../src/services/admin/AdminLegacyDeliveryExportService.ts) 先按编号检查唯一性。任务表主键含类型和状态，若同号碰撞，连已删除或其他来源的头也算冲突。只接受未删、来源 admin、有结束时间的已完成或失败任务，1 到 1000 条明细。总数、未成功数、明细类型及终态必须相符，订单不得重复。任一明细缺失、未付、错属、含委派或快照不明均整批拒绝。复用前节的只读事务、订单范围、商品校验和版本比对。两种订单导出同时排除手机号形态、与私有字段重合的订单号。
- 五列为 `order_id,delivery_name,delivery_id,status_cn,error`。按明细时间及编号倒序。成功行按[现有运单规则](../src/services/admin/AdminLegacyOrderTrackingService.ts)核验当前包裹，呈现当前承运商和运单号。失败行留空物流字段，异常原因仅为“队列异常”。结果不能证明当年发货时的运单值。不读取队列载荷、原始错误或执行键，不触发服务商、发货或任务重放。
- [HTTP 合成测试](../test/admin-legacy-delivery-export-http.test.ts) 复核两类快递、混合和歧义任务、失败行、原表不变、重复快照和越权。[全入口匿名测试](../test/admin-legacy-live-handlers.test.ts) 对这一模板带入有效的 `7/3`，继续要求统一登录错误、空数据及无网络。

## 第七十七批提货点导出

[旧路由存档](../audit/bargain-records-source-binding-20261027.json#L5)第 627 行明确将 `ExportExcel/storeMerchant` 标为“提货点导出”，消除了第 9 项的主体歧义。按[已接入的提货点目录](admin-legacy-pickup-store-20261211.md)查询 `system_store`，不查询商户、供应商、店员和订单。原导出组件完整请求和列顺序未取得，以下为本地受限合同。

- `GET /adminapi/export/storeMerchant` 需要平台管理员且非事业部。普通账号需要 `store.view` 和显式 `pickup_store.export`。不接受主体覆盖、分页、正文和未知参数。`type` 空值查询未回收的显示和隐藏记录，1 仅显示，-1 仅隐藏，2 单查回收站。`keyword` 或 `keywords` 二选一，按编号、名称、地区和详细地址作字面量包含查询。拒绝通配符，不利用电话、介绍等未导出字段作搜索。
- [导出服务](../src/services/admin/AdminLegacyReferenceExportService.ts)在同一个只读快照中复核权限并按编号倒序产生 `filename,header,filekey,export,bounded`。仅列编号、名称、地区、详细地址、营业时段、状态和北京时间的添加时间。列值逐个做表格公式保护。超过 1000 行或 4 MiB 整次拒绝。无文件持久化、远端调用或写入。
- [隔离 HTTP 测试](../test/admin-pickup-store-export-http.test.ts)核对筛选、显隐与回收、列值、完整性、撤权和上限。[导出授权矩阵](../test/admin-legacy-export-permissions.test.ts)复核数字菜单与授权范围。

## 第七十九批微信用户导出

[旧路由存档](../audit/bargain-records-source-binding-20261027.json#L5)第 615 行将 `ExportExcel/wechatUser` 标为“微信用户导出”。[后台微信用户统计](../src/services/admin/AdminExtendedStatisticService.ts#L394)使用 `wechat_user` 中未删除的 `user_type=wechat`，回调也按同一类型核验关联。[平台用户目录](../src/services/admin/AdminUserListService.ts#L96)排除已删除账号。缺少原按钮、筛选与列的完整样本，本次采用以下可核对的受限合同。

- `GET /adminapi/export/wechatUser` 限平台管理员只读，排除事业部。普通账号同时要求 `wechat_user.export`、`statistic.view` 和 `user.view`。只列有有效关联、非空平台标识、规范关注状态并关联至启用用户的公众号记录。按微信表本地主键倒序，同一 UID 的不同公众号记录分别保留。小程序记录、已删除或未绑定的身份不进入文件。
- 可选正整数 `uid`、`subscribe` 为 0 或 1、成对的 `start_id,end_id` 本地微信记录编号闭区间。无任意搜索、主体覆盖、正文或页码。按筛选后结果一次返回完整表，超过 1000 行或 4 MiB 拒绝。多次查询为各自的只读快照。
- [服务](../src/services/admin/AdminLegacyReferenceExportService.ts)只投影本地记录 ID、用户 UID、关注状态、关注时间及添加时间。时间按北京时间展示，0 对应短横线，导出清单按公式防护规则在短横线前加单引号。无 OpenID、UnionID、头像、昵称、地理位置、联系方式、标签和备注。未执行微信同步或授权操作。[合成回归](../test/admin-wechat-user-export-http.test.ts)覆盖角色撤销、同 UID 多行、跨终端、记录边界和超量拒绝。

## 会员卡密首次交付

[归档路由](../audit/pc-base-author-source-binding-20261028.json)第 629 行确认 GET `/adminapi/export/memberCard/:id` 对应 ExportExcel/memberCard。[现有会员页面](../../view/admin-ts/src/pages/user/PaidMembership.vue)按批次管理，每卡一行，卡号及 12 位卡密只在新制卡时可见。未取得原控制器的响应及旧卡密导出授权规则。此处 id 为本次制卡的批次 ID，旧客户端需要适配以下首发合同。旧批次不能补领密码。

- 创建者须为无事业部、无关联租户的平台管理员。普通角色同时需要 paid_membership.manage 和独立的 membership_card.export。旧菜单编号不能代授导出能力。POST 和 GET 都在事务中复核实时身份、角色及会话。
- [页面调用](../../view/admin-ts/src/api/membershipCardExport.ts)在新建批次时提供“直接下载 CSV”，操作人明确确认后调用 `POST /adminapi/user/member_batch/save/0`，在原字段外带小写 UUIDv4 的 request_id 和 `delivery: "export"`。制卡数量 1 至 6000。成功仅返回 id、issued_count、expires_at 和 ticket。普通制卡的显示流程不变，编辑、历史列表和普通批次没有该凭据。
- 凭据最长 120 秒，不超过登录有效期。GET 无正文、无查询，必须在同一会话提交 `X-Member-Card-Ticket` 和 `X-Admin-Confirmed: export-member-card:批次ID`。拒绝 HEAD、预取、导航、跨站和租户覆盖。响应禁止缓存，数据含 header、filekey、filename 和 export 数组。客户端只接受本批次连续编号、完整数量和合法字符，生成 UTF-8 CSV 后撤销下载链接。切换登录身份或离开页面会取消交付。
- [事务服务](../src/services/admin/AdminMembershipCardDelivery.ts)以本次新随机数、服务端密钥、会话和独立用途生成每张新卡的密码。日志只留操作和凭据摘要，不留随机数、密码和票据。领取时验证创建回执、当前批次和每张卡的行版本、未使用状态和数量。数据库只返回密码指纹用于一致性检查。校验成功后在同一权限锁下记录消费回执，提交成功才发送完整结果。业务写入失败回滚。已提交但响应丢失、用户未保存文件或超时都无法补发，先核对批次，禁止自动重试创建。领取时间窗内要保留创建和消费日志。
- [HTTP 和客户端联测](../test/admin-membership-card-delivery-http.test.ts)使用实际 JWT、路由和 PGlite，核对卡密匹配、并发、批次修改、权限撤销、过期、预取及审计失败。未使用真实会员卡、网络或支付通道。
