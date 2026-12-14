# 旧促销列表、详情与删除

`audit/legacy-route-authority.json` 收录的旧 Admin 路由 1137、1139 和 1147 行对应 GET `/adminapi/marketing/promotions/list/:type`、GET `/adminapi/marketing/promotions/info/:id` 和 DELETE `/adminapi/marketing/promotions/del/:id`。操作使用现有四类促销服务和各自编辑器的版本合同。

| 类型 | 业务与依据 | 读权限 | 删除权限 |
| --- | --- | --- | --- |
| 1 | [限时折扣](admin-time-discount-route-contract.md) | `time_discount.view` | `time_discount.manage` |
| 2 | [第 N 件 N 折](admin-nth-discount-route-contract.md) | `nth_discount.view` | `nth_discount.manage` |
| 3 | [满减满折](admin-full-discount-route-contract.md) | `full_discount.view` | `full_discount.manage` |
| 4 | [满送](admin-full-gift-route-contract.md) | `full_gift.view` | `full_gift.manage` |

模板路径在 Admin 身份校验后要求具备至少一个相应域的权限。模板使用的准入标记不能分配给角色。旧 API 数字菜单、普通活动和装饰活动权限不增加任何授权，原有准确配对的页面菜单映射保留。控制器通过普通连接再次解析该管理员的权限。列表核对实际类型，详情和删除先在允许的类型集合中查找平台根记录，所属领域服务再按自己的类型及根条件复核。查询限定 `type=1, store_id=0, pid=0`，跨域和不存在的 ID 均返回业务 404。没有任何相应域权限时在打开管理连接前返回 400011。

读取不接受请求体、非法编码、重复键和非规范路径参数。列表沿用各类型已有查询、筛选和分页上限，含 `page`、`limit`、`status`、`name`，类型 2 另接受 `n_piece_n_discount`，类型 3 和 4 另接受 `threshold_type`。列表数据为 `{ list, count, page, limit }`。详情无查询参数，数据为 `{ info }`。各领域在独立的只读可重复读快照中生成商品数量、活动规则、已付统计和 `revision`。

删除无查询参数，UTF-8 JSON 正文限 1024 字节，仅含 UUID `request_id` 和当前 `revision`。根记录与同类型子记录同事务软删，写入操作日志。删除分发允许同域已软删根 ID 进入幂等日志复核，相同操作者和载荷重试仍返回 `{ id }`。新标识重复删除返回 404，冲突的标识或陈旧版本返回 HTTP 409。审计写入异常整笔回滚。

`test/admin-promotions-legacy-read-http.test.ts` 与 `test/admin-promotions-legacy-delete-http.test.ts` 使用合成 JWT、菜单、角色与内存 PostgreSQL 核对权限、领域数据、订单统计、版本检查与失败边界。后续已经接入[确认式启停](admin-legacy-offer-status-contract.md#四类促销)。下节补充保存时的类型分工。

## 保存单根折扣与满减满折

[第 1141、1143 行路由](../audit/legacy-route-authority.json#L8708)和[已签入管理端 marketing.js](../audit/bargain-records-source-binding-20261027.json)第 894 至 917 行分别以 saveDiscount 提交折扣、savePromotions 提交满减。按现有促销列表和资料的类型编号选择服务。[限时折扣](../src/services/admin/AdminTimeDiscountService.ts#L504)和[第 N 件折扣](../src/services/admin/AdminNthDiscountService.ts#L534)均明确 save_discount 是单根规则。[满减满折](../src/services/admin/AdminFullDiscountService.ts#L546)以首层作根，其他阶梯独立保存。缺少完整旧表单的请求样例，本批采用既有编辑器的输入协议和版本。满送在这两个方法中的位置没有证实，仍走专用编辑器。

| 旧 POST 后缀 | 业务与管理权 | 主要专有字段 |
| --- | --- | --- |
| `save_discount/1/:id` | 限时折扣 time_discount.manage | discount、is_limit、limit_num |
| `save_discount/2/:id` | 第 N 件折扣 nth_discount.manage | n_piece_n_discount、threshold、discount |
| `save/3/:id` | 满减满折 full_discount.manage | promotions_cate、threshold_type、promotions 数组 |

- 前缀为 `/adminapi/marketing/promotions/`。采用 0 新建、规范正 int32 更新。UTF-8 JSON 最多 768000 字节。复用各域的名称、上海时间区间、状态、排序、商品与规格范围、叠加和标签规则。每次传 UUID request_id。更新还须提供详情或列表的 revision。拒绝查询、租户覆盖、重复字段、错域规则和过期版本。
- [写服务](../src/services/admin/AdminLegacyPromotionSave.ts)在权限事务内以实际促销类型复核管理权和平台身份。领域服务以保存点运行，复用下单共用的目录锁、申请回执和创建或更新事务。平台根以外的更新返回 404。成功返回 id。跨新旧入口同操作、操作者、请求编号和载荷只生效一次。写后回查目标归属、回执和权限，失败整体回滚。
- [合成联测](../test/admin-promotions-legacy-save-http.test.ts)核对三个类型的创建、详情、换规格、重试、阶梯历史留存、数字菜单、错域与审计回滚。由[商城报价服务](../src/services/activity/OrderPromotionQuoteService.ts)核对变更前后具体规格的优惠金额。
