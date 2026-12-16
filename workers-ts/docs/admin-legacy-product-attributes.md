# 后台按类型读取商品规格

## 已证实的旧入口和调用边界

[路由记录第 1507 行](../audit/legacy-route-authority.json#L10123)将 GET `/adminapi/product/product/attrs/:id/:type` 交给 `StoreProduct/get_attrs`。[库存入口调查](../audit/catalog-20261014/next-stock-scope-source-scout.json#L403)单列返回 `{info:getProductRules(id,type)}` 和菜单 630、631、632、942。保留[单参数库存接口](php-ts-admin-stock-migration-20261015.md)的权限、字段数组与库存写入规则。现存[库存弹框](../test/fixtures/php-admin-source/src/pages/product/components/stockEdit.vue#L194)只传一个参数，[评价页面](../test/fixtures/php-admin-source/src/pages/product/productReply/index.vue#L225)只有另一个同名导入。这两处没有双参数的完整旧页面交互证据。

本次提供有真实写端依据的规格读取子集。对照[规格表](../src/models/schema/product_relations.ts#L103)、[活动关联](../src/services/product/ProductSkuRetirementService.ts#L141)及各写端，`type` 用于规格表的命名空间，`id` 在该命名空间内解释。两者均取字面十进制，禁止前导零、编码变体、请求体和查询参数。ID 范围为 1 到 2147483647。

| type | ID 对应记录及写端证据 | 在 `product.manage` 之外复查的权限 |
|---|---|---|
| 0 | [普通商品](../src/services/product/ProductSkuEditorService.ts#L287) | 无 |
| 1 | [秒杀子商品](../src/services/admin/AdminSeckillActivityService.ts#L363)，不使用父活动 ID | `activity.view` |
| 2 | [砍价商品](../src/services/activity/BargainAdminSkuService.ts#L146) | `activity.view` |
| 3 | [拼团商品](../src/services/admin/AdminCombinationService.ts#L327) | `combination.view` |
| 4 | [积分商品](../src/services/admin/AdminIntegralBatchService.ts#L190) | `activity.view` |

只接受平台管理员，在同一只读、可重复读快照中复查会话和授权，拒绝事业部身份。菜单数字不会新增授权。权限分别沿用[秒杀子商品](../src/services/admin/AdminLegacySeckillWechatReadInput.ts#L53)、[拼团及砍价](../src/services/admin/AdminLegacyCombinationBargainReadInput.ts#L54)、[积分商品](../src/services/admin/AdminLegacyIntegralCouponDefinitionInput.ts#L43)的读取范围。所有响应带 `private, no-store`。HEAD 按 GET 验权且无正文。未扩展 `/api/admin`。

## 业务口径与失败边界

[读取服务](../src/services/admin/AdminLegacyProductAttributesService.ts)限定未删除的平台根商品。活动行也须未删除、归属平台且履约类型与来源一致，拼团另查商户归属。停用或下架不影响后台核对。每个活动规格按 `suk` 对应唯一的现役基础规格，活动商品仅展示实际选中的 SKU，绝不把来源商品价格、库存或标识替入。普通商品要求完整规格组合。无维度记录的单规格商品只有在确有现役“默认”规格时才提供默认维度。

成功结果为 `data.info.attr` 和 `data.info.value`，均按记录 ID 升序。前者为 `{value,detail[]}` 维度，后者按白名单返回 `id, unique, suk, detail, price, stock`，活动另含 `quota`，积分另含 `integral`。价格保留十进制字符串。只查现役规格。忽略展示缓存中的过期身份和库存，不选取或返回卡密、成本、结算价、条码、图片、私有链接及其他履约数据。未声称复刻旧页的全部可选字段。套餐的明细 ID、新人商品等虽有各自业务关联，尚缺本选择器的调用合同，类型 5、7 等暂不开放。

参数错误返回 400。主体不存在、跨归属、已删除或无现役规格返回 404。规格标识重复、维度不一致或来源规格对应不唯一返回 409。规格超过 500 行、维度超过 10 组、单组超过 100 项或 20000 字符、响应数据超过 1 MiB 时返回 503，不截断。快照超时、锁异常沿用管理员失败边界，业务表无权读取时拒绝输出数据。

[专项测试](../test/admin-legacy-product-attributes-http.test.ts)通过真实 Admin 挂载、JWT、合成 PostgreSQL 数据检查普通编辑器和砍价写端回读、同编号跨类型隔离、退役数据、失效缓存、只读权限和会话变化。数据库表逐项比对前后状态，独立限制只读角色并撤销规格表读取检查失败。原单参数库存的[旧弹框及现代调用测试](../test/admin-product-stock-http.test.ts)保留。

## 同批优惠券证据

- [GET `marketing/coupon/create/:type`](../audit/legacy-route-authority.json#L7990) 的目标是 `StoreCoupon/create`。[模板合同](admin-coupon-template-contract.md#L11)证明旧动态组件向表单附加通用、品类和商品三个范围，商品字段 `image` 是选品对象。[现有创建输入](../src/services/admin/AdminCouponTemplateInput.ts)支持范围字段，但没有建立路由参数与该字段、券种或其他选项之间的映射。保留[现有表单边界](admin-legacy-marketing-form-contract.md#L27)，不猜测 URL 枚举。
- [POST `marketing/coupon/user/grant`](../audit/legacy-route-authority.json#L8089) 的目标是 `StoreCouponUser/grant`。[移动管理员赠券](../src/services/admin/AdminMobileUserService.ts#L594)按操作者和请求标识防止相同调用重放，[赠券事务](../src/services/user/MobileUserManagementCore.ts#L273)限制 `receiveType=3`、锁用户与发行记录、检查窗口和库存、落用户券与领取记录。它未证明不同请求标识下重复赠送同一用户的资格，亦未证明桌面版的选人范围、券来源、身份权限及受众限制。[公开领取](admin-coupon-issue-contract.md#L58)另有限领和领取历史，不能直接移用。第四十批已按[指定用户赠券](admin-legacy-coupon-grant.md)接入明确名单、独立普通通用券和每人限领一次的受限合同。
