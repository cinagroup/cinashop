# 商品选择与批量操作

方法与路径采用 `audit/legacy-route-authority.json` 的五条商品路由。旧调用端可对照 `test/fixtures/php-admin-source/src/api/product.js`、`src/pages/product/productList/index.vue`（同一夹具）。不依赖外部 PHP 库。

| /adminapi/product 下的路径 | 数据和权限 |
|---|---|
| GET `user_label` | `product.view`。零参数。按启用的平台标签分类组织，隐藏其他主体、禁用标签和内部同步标识 |
| PUT `product/set_show/:id/:is_show` | `product.manage`。正文必须为空，启停只取路径中的 0 或 1 |
| PUT `product/product_show` | `product.manage`。只上架已审核的有效平台根商品 |
| PUT `product/product_unshow` | `product.manage`。按同一选择规则下架 |
| PUT `product/setDeliveryType` | `product.manage`。仅接受该页面提供的快递、自提及两者组合 |

选择器保留当前编辑器使用的 id、name，也提供 label、label_name 和 value。分类下的 children、未分类节点是本地 TS 展示结构。现有调用夹具能确认 GET 无参数和用途，不能确认旧响应的每个键。无权的普通标签维护角色不能据此获得商品管理权。

## 全选的兼容边界

- 当前页 `all=0` 使用显式 ids。旧下拉框同时会产生字符串 "0"。最多 100 个不重复的正整数，任何无效、回收或非平台商品使整批失败。
- 跨页 `all=1` 以 ids 为排除集。只在 where 同时携带 cate_id、excel、store_name、type、store_id、supplier_id、brand_id 和 store_label_id 时受理，门店及供应商范围必须为空或零。品牌和标签必须显式声明数组。匹配 0 项或超过 100 项均拒绝。筛选复用实际列表行谓词，保留目录原本对 0、百分号及下划线的搜索语义。
- 旧列表的 `artFrom` 包含以上筛选，但旧上下架按钮只提交前四项，配送全选完全没有 where。这两种请求均拒绝，避免将未显示的商品纳入批量写入。旧调用端可提交明确选中的 ID，跨页操作需要补齐筛选条件。本批未改旧夹具和当前管理端。
- 写前锁定账号与角色，再按 ID 排序加锁、复核完整范围并调用现有商品事务逻辑。上下架同步未支付购物车和分类关系，配送回读核对写入结果。每件商品的操作日志与写入同一事务，结束前再次核验操作者。未引入自动重放。

隔离回归见 `test/admin-legacy-product-selection-http.test.ts`，含真实 JWT、菜单继承、筛选边界、回收与跨主体拒绝、日志插入失败回滚，以及 101 条全选上限。
