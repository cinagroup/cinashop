# 旧后台商品设计保存

[旧路由清单](../audit/legacy-route-authority.json) 第 568、572 行对应两条 POST。外层字段和数据来源见[详情装修合同](product-detail-design-contract-review-20261002.md)与[分类样式合同](product-category-style-contract-review-20261002.md)。写入仅挂载在 `/adminapi`。两个既有 GET 和 HEAD 继续在 `/adminapi` 与 `/api/admin` 提供读取。

| 旧方法与路径 | 独立管理权限 | 正文唯一字段 | 存储单例 |
| --- | --- | --- | --- |
| POST `/adminapi/diy/save_product_detail` | `product_detail_design.manage` | `product_detail_diy`，完整 19 键，至多 8192 字节 | `system_dise` 的 `product_detail`，type 3 |
| POST `/adminapi/diy/save_product_category` | `product_category_style.manage` | `product_category_diy`，仅 level 和 index，至多 4096 字节 | `system_dise` 的 `category`，type 3 |

## 保存步骤

1. 同源后台先 GET `/diy/get_product_detail` 或 `/diy/get_product_category`。详情返回 `{ product_detail_diy: ... }`，分类直接返回 `{ level, index }`。成功时从 `X-Admin-Revision` 取得同快照的 64 位小写十六进制摘要。版本不会加入正文。缺失时返回真实缺省值，不初始化数据库。异常或歧义目录返回业务码 400，不提供写入版本。
2. 确认修改后使用上表的 POST。提交 `X-Admin-Operation-Id`（小写 UUID）及 `X-Admin-Revision`（读取时的版本）。这是兼容写入新增要求，服务端不代填操作标识、不用最新版本覆盖用户读到的版本。请求只能是 UTF-8 JSON，不接受查询、额外字段、重复键、错误编码或会丢失精度的数字。字节上限覆盖整个正文。
3. 分类示例为 `{"product_category_diy":{"level":3,"index":2}}`。二级索引 0–5，三级索引 0–3。详情必须按[完整字段定义](../../view/common/productDetailDesign.ts)保存，保留合法的历史 isOpen 顺序和 showPrice，禁止省略字段后使用默认值覆盖。历史安全扩展字段只在服务端合并，合并结果超过 1 MiB 时拒绝。
4. 既有 [Admin 详情调用端](../../view/admin-ts/src/api/productDetailDesign.ts)和[分类调用端](../../view/admin-ts/src/api/productCategoryStyle.ts)继续调用 `/config/product-detail-design` 或 `/config/product-category-style` 下的现代接口。两种地址使用同一领域服务、负载摘要和回执。响应不明时，原管理员通过对应的 `GET /config/…/receipt/:operationId` 查证，仅在明确未提交并重新确认时以原标识、版本和内容重试。

## 授权、事务和失败

旧菜单 1594、1593 在路径和标识准确匹配时只授予相应读取权。通用 DIY、配置、商品管理、另一种设计和历史 API 数字菜单均不能代授专用保存。鉴权失败不打开后台业务会话。所有读写响应禁止缓存。

事务按领域加锁，按管理员、操作标识和摘要核对已提交回执，在目录锁内重新计算完整候选集合版本。只允许更新无歧义的有效单例，或从确认的空集合新建。只改目标行，保留其他元数据及无关模板。日志和配置一起提交。相同管理员、领域、操作标识与载荷的重放返回同一回执。不同管理员不能读取或占用该回执。

成功返回业务码 200 和 `{ operation: "update", id, operationId, payloadHash }`。只有能明确证明写入前拒绝且已回滚的领域错误才返回实际 HTTP 409（版本冲突）或 HTTP 400（模板拒绝）。其 data 含领域错误码、operation、operationId 和 payloadHash。格式错误或标识复用冲突只返回业务码 400 和空 data，缺少权限为 400011，未知数据库错误为业务码 500。缺失回执返回实际 HTTP 404。

[合成 HTTP 测试](../test/admin-product-design-legacy-write-http.test.ts) 使用独立 PGlite、真实 Admin 角色和 JWT，覆盖两个入口、两套读取地址、新旧回执互通、跨角色拒绝、版本冲突、日志失败回滚、历史扩展和体积边界。原生 PostgreSQL 并发、历史数据和生产账号验收另行保留。
