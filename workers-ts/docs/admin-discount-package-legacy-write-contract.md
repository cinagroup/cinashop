# 优惠套餐旧写入接口

`audit/legacy-route-authority.json` 中旧 Admin 1126、1134 行对应以下两条路径。业务字段取自 `AdminDiscountPackageService`、`view/admin-ts/src/api/discountPackage.ts` 和 `DiscountPackageManager.vue` 的提交逻辑。两条路径均需 `activity.manage`，限定 `/adminapi`，原有旧营销菜单编号不获得新权限。响应禁止缓存。

- POST `/adminapi/marketing/discounts/save` 接受最多 512 KiB 的 UTF-8 JSON 对象。省略 `id` 或传 0 新建，正整数定位编辑。名称、图片、固定或搭配类型、限量、时间、标签、排序、包邮、启用、退款和商品范围沿用现有套餐服务。时间数组按上海自然日计算，库存和基础规格由数据库核实。搭配套餐需要主商品，商品、规格和用户标签不能重复。允许 `skus/base_unique` 或 `attr/unique` 表达基础规格，拒绝冲突别名、未知字段和重复 JSON 键。成功返回服务读取的套餐详情。
- DELETE `/adminapi/marketing/discounts/del/:id` 仅接受规范正整数路径，不带请求体。原子更新尚未删除的套餐，保留历史商品和规格快照，成功返回 `{ id }`。缺失和重复删除均为业务码 404。

保存使用服务内的事务锁和行锁，套餐、商品关系、类型 5 规格和属性结果一起提交。编辑保留已有规格标识和销量。事务结束后再读取详情，客户端在响应丢失时应先查询结果。该合同没有版本字段或自动重试。[旧 GET 启停](admin-legacy-marketing-status-contract.md) 另要求同源显式确认。

`test/admin-discount-package-legacy-write-http.test.ts` 使用真实挂载、合成 JWT 与 PGlite 数据验证权限、库存、规格归属、数据修改、软删除和异常回滚。通过在写入属性快照时注入数据库异常，验证套餐、商品和既有规格都保持原值。
