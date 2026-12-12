# 平台商品清单导出

## 已核实的旧调用

[路由清单](../audit/legacy-route-authority.json#L6810) 将 GET `/adminapi/export/storeProduct` 绑定到 `v1.other.export.ExportExcel/storeProduct`。已签入的 [GET 包装](../test/fixtures/php-admin-source/src/api/product.js#L362) 和 [商品列表按钮](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L188) 指向同一动作。旧按钮独立使用 `export-storeProduct`。

[原页面的选择计数](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L272) 在跨页全选时从总数减去已取消项，普通选择直接取勾选数量。[导出处理器](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L1337) 对 ID 做逗号拼接，自第 1 页逐页请求，收到空数组才把累计记录写入 Excel。每一页的成功 `data` 只含 `filename`、`header`、`filekey`、`export`。这里不创建文件或下载令牌。卡密模板和虚拟库存的明文下载均独立于此操作。

## 授权和范围

- 入口为专属权限 `product.export`。普通管理员还须能读商品目录，已有 `product.manage` 可覆盖 `product.view`。目录读写权限、旧数字菜单和其他业务导出均不能单独取得商品导出权限。保留平台超级管理员规则。
- [导出服务](../src/services/admin/AdminLegacyProductExportService.ts) 在同一只读、可重复读事务内复查平台管理员身份、凭据版本、角色及两项权限，结束前核对会话有效期。认证失败和成功响应均使用 `private, no-store`。
- 每次查询同时限定 `store_product` 的 `type`、`pid`、`relation_id`、`mer_id`、`is_del` 全部为 0。平台有权导出的范围只含未删除的平台原始商品。显式选择及全选排除项中只要有一个 ID 不存在、超出权限范围或不符合当前筛选，整次请求即失败，后续空页也会复核。

## 参数合同

| 参数 | 处理 |
| --- | --- |
| `ids` | 必传，逗号分隔，最多 100 个不重复的规范正整数，每项不超过 2147483647。普通勾选时非空。全选时为空表示没有取消项 |
| `all` 省略或为 0 | 按 ID 直接选择，只允许附带 `page` |
| `all=1` | 按列表实际筛选结果去掉 `ids`，要求同时提交 `cate_id`、`type`、`store_name`、`supplier_id`、`excel=0`。未知参数和缺失字段会失败 |
| `store_id`、`supplier_id` | 仅接受空串或 0。旧导出器省略了 `store_id`，该字段在页面初始化及重置时为空。门店和供应商身份不会从请求推导 |
| `cate_id`、`brand_id`、`store_label_id` | 空串或规范正整数，也接受 `name[]` 和 `name[0]` 形式的数组。每组最多 100 个唯一正整数。禁止混用形式、索引断档、重复项和空数组成员。品牌和标签在[初始表单](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L792)中是空数组，允许序列化时省略这两组 |
| `type` | 允许 -2 强制下架、-1 拒绝、0 待审、1 在售、2 下架、3 已审核、4 售罄、5 库存预警。拒绝回收站及包含回收项的状态 |
| `store_name` | 空串表示无关键词。沿用目录名称、关键词、商品简介、ID 和条码匹配。拒绝纯空白、去空白后等于 0、百分号、下划线和反斜杠，避免触发忽略筛选或通配匹配 |
| `page` | 默认 1，固定每页 100 项。按排序值和商品 ID 依次降序。最多导出 10000 项，超限请求失败，恰好达到上限时第 101 页返回空数组 |

[商品目录服务](../src/services/admin/AdminProductCatalogReadService.ts) 的 `productCatalogSelection` 构建列表谓词，分类、品牌、标签、状态和关键词条件共同生效。品牌需同时匹配主表和关联表。旧分类统计可能省略其他条件，导出的容量检查和行查询均使用列表谓词。查询参数禁止重复，唯独该路径的上述三类 `[]` 数组可重复键名。

## 兼容投影与已知限制

旧调用可以确认四个响应字段，无法据此证明 PHP 原文件名、精确列序和每页大小。当前采用固定文件名“平台商品”，选用[可见结果表格](../test/fixtures/php-admin-source/src/pages/product/productList/index.vue#L285)中的九个标量列，依次为商品 ID、商品名称、商品来源、商品类型、商品售价、销量、库存、排序、状态。商品类型按[库表定义](../src/models/schema/product.ts#L31)显示。页面中另一个 `exportData` 方法使用其他列表接口，其七列未用作本动作的证据。

所有单元格均为字符串。售价保留两位小数，销量用实际销量，库存汇总普通 SKU 的 `type=0` 数量，无普通 SKU 时留空，真实零库存显示为 0。来源固定为“平台”，状态取商品上下架开关。名称中的可执行公式前缀加单引号保护。金额、商品类型、状态、销量或库存汇总不合法时拒绝整页。无图片、成本、供应商结算、卡密、网盘、内部资料或附件字段。

每个请求独立校验并读取一致的数据库快照。旧调用没有传递跨页快照标识，导出期间如并发调整排序、商品内容或筛选命中范围，跨页结果可能变化。固定分页大小、容量上限和仅平台的限定属于本地兼容合同。

[隔离 HTTP 回归](../test/admin-legacy-product-export-http.test.ts) 使用内存数据库、合成管理角色和真实 JWT，覆盖权限撤销、数字菜单隔离、敏感字段、过滤完整性、数组限制、非法请求、异常数据、容量边界和空页结束，每项复核业务表只读且没有网络调用。
