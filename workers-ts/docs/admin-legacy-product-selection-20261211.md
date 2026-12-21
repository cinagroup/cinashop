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

## 商品快速编辑排序

[旧路由第 1519 行](../audit/legacy-route-authority.json#L10177)声明 `PUT /adminapi/product/product/set_product/:id`，动作名为“商品快速编辑”。[旧商品列表](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue)展示 sort，[完整编辑输入](../src/services/admin/AdminLegacyProductInput.ts)支持整数排序，[目录服务](../src/services/admin/AdminProductCatalogReadService.ts)按排序值和 ID 降序读取。缺少原快捷编辑的完整白名单和请求样本，兼容实现只开放排序。名称、价格、库存、上架和规格等字段一律拒绝。未改动原编辑器。

从 `GET /adminapi/product/product` 的目标行读取 id、sort 和 add_time。登录的平台管理员须有 `product.manage` 和独立的 `product_sort.manage`，总管理员沿用原规则。数字菜单不授予此直接权限。可编辑已审核、未删除、无父商品的自营商品，包括仓库内商品。关联商家、事业部及其他所有者的商品排除在外。

以正整数 ID 调用，不带查询串，正文是最多 1024 字节的 UTF-8 JSON。需填写原排序、创建时间、不同于原值的新排序以及小写 UUIDv4。新排序范围为 0 至 2147483647。

```json
{"expected_sort":2,"expected_add_time":1234,"sort":11,"request_id":"234a3b29-53e1-4652-95f3-75279fabe59e"}
```

事务获取商品写锁后按当前排序和创建时间核对，只写 sort。首次操作只比较这两个字段和商品归属、审核、删除条件，不能检测先改动再恢复原排序的历史。写入后校验其他列摘要、权限及审计。响应包含 id、sort、request_id、replayed，禁止缓存。同一登录会话重发相同请求，仅在写后行版本仍匹配时回放。过时或冲突返回 409，未找到可用目标返回 404，字段错误返回 400。

[隔离 HTTP 测试](../test/admin-legacy-product-quick-http.test.ts)核对真实目录顺序、不同所有者、隐藏状态、冲突、审计回放及触发器回滚。未触发整商品保存、SKU 写入或外部同步。
