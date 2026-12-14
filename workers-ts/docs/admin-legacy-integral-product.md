# 旧积分商品的创建、编辑、上下架与删除

## 证据与权限

[路由清单](../audit/legacy-route-authority.json#L8537)记录的目标分别是 `StoreIntegral/save`、`set_show` 和 `delete`，旧路由源行 1103、1107、1109。 [活动页](../../view/admin-ts/src/pages/activity/ActivityList.vue#L328)按 `activity.manage` 控制单品操作，[客户端](../../view/admin-ts/src/api/activity.ts#L75)和[现有控制器](../src/controllers/api/v1/AdminCrudController.ts#L1785)确认了操作、字段与返回值。列表、商品详情、分类、批量添加、积分流水与订单保留[既有权限](admin-integral-legacy-operations.md)。旧安装菜单 958 不能视作批量授权，复制旧单品 API 菜单也不授予活动管理权。

缺少旧单品表单的完整提交样本。下表记录迁移后的兼容协议，现有页面继续使用原来的 `activity` 接口。所有写操作都在锁定的事务内复核平台管理员、角色和活动管理权，创建还复核批量添加权。成功及失败响应均使用 `private, no-store`。没有新增 `/api/admin` 别名。

| 方法和路径，省略 `/adminapi/marketing/integral/` | 普通管理员权限 | 成功 data |
| --- | --- | --- |
| POST `0` | `activity.manage` 与 `integral_batch.manage` | 单个商品的完整批量回执，含新 `integral_id` |
| POST `:id` | `activity.manage` | `{id}` |
| PUT `set_show/:id/:is_show` | `activity.manage` | `null` |
| DELETE `:id` | `activity.manage` | `null` |

只允许创建时传字面量 `0`。其他 ID 为正 int32 十进制原文，显隐值为 0 或 1。不收查询参数，JSON 正文拒绝重复键、未知键和错误编码。

## 单品创建

[已核实的批量链](admin-integral-batch.md#L9)按来源商品分组调用单件创建，且积分商品需要独立的 type 4 规格。单品入口使用[批量服务](../src/services/admin/AdminIntegralBatchService.ts#L111)的 `request_id`、`is_show`、`products` 合同，正文不超过 768000 字节，严格限定 `products` 恰好一项。调用方从 `GET /adminapi/activity/integral-batch/products/:productId` 取得来源 `revision` 和真实规格，按批量合同提交 `product_id`、`revision`、`skus`。创建不接受额外活动版本头。来源、所属方、商品与规格状态、媒体归属、运费模板、兑换次数和价格均沿用批量检查。每个新规格独立分配标识，来源库存不扣减、不预占。旧活动和旧订单均保留。

[单品服务](../src/services/admin/AdminLegacyIntegralProductService.ts)将原批量服务的事务用作同一连接上的保存点，提交前复核单项和总回执、管理员及两项权限。请求号和载荷摘要与批量入口共用，同管理员原样重试可跨入口恢复，改载荷或换管理员拒绝。失败整笔回滚。不会走仅写活动根、缺少实际兑换规格的简化创建。

## 存量操作与库存

从 `GET /adminapi/marketing/integral/:id` 取得响应头 `X-Admin-Revision`，原有详情正文保持不变。编辑、上下架和删除均须原样回传该头。它是活动根全部字段的 SHA-256 摘要。写事务加行锁再复核，因此读取后发生销售、库存变化、其他管理员修改时都需刷新。变更成功后重新读取以获取下次提交版本。

- 编辑用最多 4096 字节的 JSON 对象提交至少一个字段。支持 [页面](../../view/admin-ts/src/pages/activity/ActivityList.vue#L198)和[作者](../src/controllers/api/v1/AdminCrudController.ts#L1893)已使用的 `storeName`、`sort`、`num`、`onceNum`、`status`。名称去除首尾空白后须有 1 至 256 字符，排序为非负 int32。两个购买上限为 -1 或非负 int32，状态为数字 0 或 1。缺省值保留。拒绝换来源、改所属方、传旧 ID、改价、改库存或重建活动规格。尚无证据可将单一根价格、额度或库存安全地分配给历史多规格。
- **创建后仍需设置购买上限才能兑换。** [当前购买准入](../src/services/activity/IntegralPurchaseAdmission.ts#L17)与[详情](../src/services/activity/IntegralProductReadService.ts#L77)将 -1 解释为不限，0 会阻止购买。原批量克隆将累计上限 `num` 和每单上限 `onceNum` 都设为 0。[创建参数校验](../src/services/admin/AdminIntegralBatchData.ts#L51)未开放这两项。早期批量文档中“0 不限购”的说明与现行代码有差异。即使创建时 `is_show=1`，两个上限仍会阻止购买。需要开放兑换时，先通过回执中的 `integral_id` 读取当前详情和版本，再向正 ID 提交两个上限，分别填写 -1 或业务允许的正整数。
- PUT 和 DELETE 不带正文或提交 1 KiB 内的空 JSON 对象。显隐变更遵循[现有活动操作](../src/controllers/api/v1/AdminCrudController.ts#L1252)，同时设置 `status` 和 `isShow`。编辑及上架复核已锁定的基础商品、所属方、履约类型和运费模板。上架另核对表单与限购值，保留[已售罄商品可展示](../src/services/activity/IntegralPublicCatalogPolicy.ts)的规则。来源失效仍允许单独下架或删除。
- 删除只写 `isDel=1`，与[现有保留测试](../test/admin-activity-preservation.test.ts#L94)一致。保留原库存、兑换次数、销售历史、创建时间、规格、订单和购物车快照。相同版本的重复删除成功，已删除记录不能修改或重新上架。同值操作免写。实际变更写入 `system_log`，类型 `integral_product`，只记录 ID、操作与状态。提交前回读活动与审计并复核权限。

参数或版本格式错误返回业务码 400，记录不存在或已删除后再编辑返回 404，版本过期或来源状态冲突返回 409，审计和回读失败返回脱敏错误 500。[合成 HTTP 测试](../test/admin-legacy-integral-product-http.test.ts)覆盖双权限、旧菜单边界、跨入口重试、真实 SKU 复制、禁止篡改库存、保留历史订单、软删除、撤权和回滚。内存 PostgreSQL 测试不证明原生多连接竞争、生产权限或部署。

## 积分基础配置另行保留

[来源调查](admin-marketing-config-legacy-source-20260930.md#L26)和[已登记缺项](admin-legacy-sign-day-contract.md#L40)表明 `marketing/integral_config/edit_basics` 和 `save_basics` 共享系统配置控制器。菜单 79 指向 tab 11，另一旧页面曾以同一地址读取站点 tab 26。尚无 tab 11 的完整字段、保存权限、缓存和其他业务副作用清单。第四十九批按[五个抵扣字段](admin-finance-and-point-form-evidence.md#第四十九批的积分抵扣表单)受限接入这两条路径，单品管理不授予设置权。
