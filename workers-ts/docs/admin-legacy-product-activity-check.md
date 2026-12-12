# 商品编辑前的活动关联检测

[旧路由清单](../audit/legacy-route-authority.json#L10402)第 1569 源行指定 `GET /adminapi/product/product/check_activity/:id`，控制器目标为 `StoreProduct/check_activity`。[已提交的 API 包装夹具](../test/fixtures/php-admin-source/src/api/product.js#L370)说明用途为添加商品时检测活动存在，调用只传商品 ID。旧调用者如何解析返回值、如何决定阻断以及是否包括其他活动类别缺少样本。本次提供有明确检测范围的只读结果。现有后台商品编辑器和保存端继续执行原有校验。

## 访问与响应

- 需要平台管理员的 `product.manage`。读取采用可重复读的只读快照，复核管理员、当前角色与权限，返回前再检查会话有效期。分区管理员（`division_id` 非零）、读取角色、普通活动管理员及复制的数字菜单不能执行该检测。快照中发生锁冲突或超时时，沿用管理端错误转换，分别返回 409 和 503。
- ID 是原文十进制正 int32，不接收查询参数或请求体。HEAD 同权且无正文。只处理 `type=0`、`relation_id=0`、`pid=0`、`is_del=0` 的平台根商品。渠道副本、已删除商品和缺失记录均返回业务码 404。格式错误返回 400，异常读取返回脱敏错误，失败不返回否定结果。成功及失败使用 `private, no-store`。
- [处理器](../src/controllers/api/v1/AdminLegacyProductActivityController.ts)返回标准信封。`data.checked_types` 是本次核对的活动规格类型。其余两个值均为布尔量。没有商品名、活动名、价格、成本、规格字符串、库存、供应商资料、卡密或关联记录清单。

| 字段 | 含义 |
| --- | --- |
| `checked_types` | 固定为 `[1,2,3,4,5,7]`。 |
| `direct_activity_reference` | 至少一条下列活动记录的 `product_id` 指向该商品。缺少规格、规格不匹配、活动已停用或仍有软删除记录时，直接关联仍计入。 |
| `matching_activity_sku` | 在这些直接关联中，活动规格的类型、活动记录 ID 和基础商品规格组合 `suk` 均匹配。两侧保留的退役规格也计入。 |

[依赖检查实现](../src/services/admin/AdminLegacyProductActivityService.ts)与[已有 SKU 退役检查](../src/services/product/ProductSkuRetirementService.ts#L142)使用相同的活动表和规格组合关联。活动规格 `store_product_attr_value.product_id` 指向下表记录 ID。普通规格要求 `type=0` 且 `product_id` 指向请求的商品。不同活动的主键可能相同，必须同时核对类型。

| 类型 | 直接关联表 |
| --- | --- |
| 1 秒杀 | `store_seckill` |
| 2 砍价 | `store_bargain` |
| 3 拼团 | `store_combination` |
| 4 积分 | `store_integral` |
| 5 套餐 | `store_discounts_products`，使用商品条目主键，不能把套餐父 ID 当作条目 ID |
| 7 新人 | `store_newcomer` |

两个布尔量都为 false 只说明本次快照内六类关联均未命中。促销赠品、辅助关系、抽奖奖品、门店规格、订单与购物车等有[各自的阻断条件](../src/services/product/ProductSkuRetirementService.ts#L220)，检测结果不能授权删除、改名、退役或覆盖库存。[现有规格作者](../src/services/product/ProductSkuEditorService.ts#L677)继续保护已存在的规格。

[Admin 运行权限计划](../src/migrations/runtimeBusinessPrivilegePlan.ts#L167)为相关业务表提供 SELECT。[合成 HTTP 测试](../test/admin-legacy-product-activity-http.test.ts)通过仓库锁定的 `checkActivityApi` 调用包装生成请求，传输层在内存中转发给真实 Admin 路由。保留既有菜单 105 的商品管理授权，菜单 620 的详情读取权不能执行该检测。另测六类映射、只有商品关联的情形、ID 碰撞、不同规格、角色撤权、只读角色和活动表缺权。隔离数据库中的 NOLOGIN 角色只用于验证查询边界，无法据此确认生产或托管登录权限。

## 另行核查的积分记录

[旧路由源行 1118、1119](../audit/legacy-route-authority.json#L8591)分别指向 `UserPoint/pointRecord` 与 `pointRecordRemark`。[积分日志服务](../src/services/admin/AdminIntegralLogService.ts#L45)读取 `user_bill.category='integral'`。这份证据可支持[现有流水与统计](admin-legacy-ledger-entry.md)，仍无法证明独立记录来自相同表、记录 ID 等于流水 ID、备注应落到哪个字段以及对应的授权。两条路径继续保留，避免误读或修改积分流水。
