# Admin CMS 文章与分类旧入口

[旧路由清单](../audit/legacy-route-authority.json)的 `line` 489、491、493 分别记录文章关联、取消关联和分类启停，497 与 507 记录分类和文章资源路由。本批新增 10 条。另有 3 条已实现的列表或文章详情读取，5 条待核实。路径均相对 `/adminapi/cms`。

| 方法与路径 | 权限 | 输入及成功结果 |
| --- | --- | --- |
| `GET /category/:id` | `article.view` | 无查询，返回现有分类列表中单行的完整字段和图片预览 |
| `POST /category`、`PUT /category/:id` | `article.manage` | 提交分类表单，返回 `{category,verified}` |
| `PUT /category/set_status/:id/:status` | `article.manage` | 状态只取路径中的 0 或 1，返回 `{id,status,verified}` |
| `DELETE /category/:id` | `article.manage` | 无正文，返回 `{id,deleted,verified}` |
| `POST /cms`、`PUT /cms/:id` | `article.manage` | 提交文章表单，返回 `{article,verified}` |
| `PUT /cms/relation/:id` | `article.manage` | 仅允许 `{product_id}`，返回 `{id,product_id,verified}` |
| `PUT /cms/unrelation/:id` | `article.manage` | 无正文，清除商品关联，结果的 `product_id` 为 0 |
| `DELETE /cms/:id` | `article.manage` | 无正文，返回 `{id,deleted,verified}` |

## 业务与校验

沿用[现有管理客户端](../../view/admin-ts/src/api/article.ts)、[文章页面](../../view/admin-ts/src/pages/content/ArticleList.vue)和[已核验的 FE-001D2 范围](../../MIGRATION_CHECKLIST.md)。客户端仍使用现代地址。上述结果位于 HTTP 200 的 `data`，业务码 200 表示成功。参数错误、对象缺失、已删除或分类仍被引用时业务码为 400，权限不足为 400011。未处理的数据库错误只返回业务码 500 和通用提示。响应使用 `private, no-store`。登录、角色检查完成后才建立管理数据库会话。旧数字菜单仍保留之前的未映射状态。

- ID 只允许十进制正整数，最大 2147483647。创建无需路径 ID。拒绝编码路径别名、查询参数、重复 JSON 键、未定义字段、正文中的记录 ID 和其他归属字段。分类启停、两类删除及取消关联只允许空请求。其余写入只接收 UTF-8 JSON 对象。
- 分类正文最多 16 KiB。编辑用完整的 `title,intr,image,status,sort`。只维护平面分类。标题最长 20 个字符，图片和简介必填。创建可省略状态和排序，默认为启用和 0。分类写入取得分类独占锁，仍有未删除文章时不能删除分类。
- 文章正文最多 1 MiB。编辑用完整的 `cid,title,author,content,synopsis,status,image_input,share_title,share_synopsis,sort,url,product_id,is_hot,is_banner`。创建必填分类、标题、正文和封面。数字字段使用 JSON 整数，状态为 0 或 1。沿用现有媒体路径解析、链接限制和 HTML 清洗。保存前复核分类和平台商品，事务内同步文章与镜像正文并回读。删除将记录标记为已删除、未发布，保留历史正文。
- 独立关联正文最多 1024 字节，商品 ID 为正整数。旧清单确认 `Article/relation` 与 `Article/unrelation` 两个动作。当前文章页面的可选关系是关联商品，使用 `product_id` 字段，空关系值为 0。两个动作都使用文章服务的事务锁，仅修改关联商品与操作人。关联时与完整编辑共用事务内商品共享行锁，要求平台商品、`relation_id=0` 且未删除。现有商品候选包含未上架商品，不以此操作改变商品发布状态。
- 写入在同一事务内检查返回值并写管理日志，日志不保存标题或正文。完整表单沿用原有服务的日志路径。关联命令记录独立路径和目标 ID。当前 CMS 服务没有版本号或请求标识重放合同。失败重试前需确认创建结果，避免重复创建。

## 证据与保留项

[本地 HTTP 测试](../test/admin-cms-legacy-write-http.test.ts)在独立 PGlite 数据库中验证真实 JWT、角色、精确路径、字段、外部商品归属、正文双表、分类引用、退役和日志故障回滚。[读取回归](../test/admin-cms-read-compatibility.test.ts)覆盖原有分类和文章读取及数值菜单。[托管 PG16 读取用例](../hosted-test/admin-cms-read-compatibility-pg16.spec.ts)继续保留托管身份限制和无写入快照，不能由本地用例替代托管执行结果。

以上为旧路径与当前可核验业务字段的适配。旧 PHP 的完整请求包、响应字段及独立关联动作的原始字段拼写尚缺直接样本。以下 5 个 GET 暂未注册。

- `/category_list` 有独立的 `categoryList` 动作。现有分类分页不能确定其是否仅列启用项、是否返回选项或使用其他响应格式。
- `/category/create`、`/category/:id/edit`、`/cms/create`、`/cms/:id/edit` 由资源路由展开。缺少实际页面调用、表单结构、校验规则及提交方式的独立证据。现有分类详情、文章详情不替代动态表单。
