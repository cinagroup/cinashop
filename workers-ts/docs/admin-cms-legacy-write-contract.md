# Admin CMS 文章与分类旧入口

[旧路由清单](../audit/legacy-route-authority.json)的 `line` 489、491、493 分别记录文章关联、取消关联和分类启停，497 与 507 记录分类和文章资源路由。先前补入 10 条，另有 3 条现行列表或文章详情读取。第十批接入剩余 5 条编辑器相关 GET。路径均相对 `/adminapi/cms`。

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

以上为旧路径与当前可核验业务字段的适配。旧 PHP 的完整请求包、响应字段及独立关联动作的原始字段拼写尚缺直接样本。

## 第十批的分类选项和编辑表单

[文章页面](../../view/admin-ts/src/pages/content/ArticleList.vue#L155)把停用分类也列为选项，并在标题后标明停用。新建时取排序后首个启用分类，编辑保留原分类。[字段定义](../../view/admin-ts/src/api/article.ts#L47)、[页面默认值](../../view/admin-ts/src/pages/content/ArticleList.vue#L334)和[已接通的旧保存路径](../src/controllers/api/v1/AdminArticleController.ts)共同确定表单。这里沿用其他管理表单的 `title,action,method,rules` 结构，不声称已恢复原始 PHP 渲染器的全部属性。

| GET 路径 | 权限 | 数据与提交 |
| --- | --- | --- |
| `/category_list` | `article.view` | 不分页的平面分类选择器，按 sort 降序和 id 升序返回非删除根分类，仅含 id、title、status、value、label。最多 500 条，超限整体拒绝。 |
| `/category/create`、`/category/:id/edit` | `article.manage` | 分类名称、简介、图片、排序和状态，提交至 `POST cms/category` 或 `PUT cms/category/:id`。 |
| `/cms/create`、`/cms/:id/edit` | `article.manage` | 文章编辑器的 14 个可写字段，提交至 `POST cms/cms` 或 `PUT cms/cms/:id`。不从请求指定商户、管理员或正文 ID。 |

[读取服务](../src/services/admin/AdminLegacyCmsForm.ts)在限时只读快照内校验身份、角色和凭据。所有入口拒绝正文、查询、非规范路径，并在成功及失败时禁止缓存。空分类目录可独立读取，缺少分类时不生成无法保存的文章表单。停用项仅在显式选择或保留原值时使用。文章编辑仅限未删除的平台记录，商品引用须是未删除的平台商品。正文主表为空时使用镜像正文，复用保存时的清洗、链接和图片规则，移除过期图片签名。编辑器不返回管理员、浏览量等非提交字段。历史记录无法通过当前约束时拒绝，避免截断后误保存。

[新旧表单回归](../test/admin-legacy-cms-form-http.test.ts)使用合成数据实际提交全部四种表单并核对文章双表及审计。原先的未注册及路径拒绝断言改为选择器、管理权、无权和错误目标检查，其他未接入写法仍拒绝。托管 PG16 断言保留原身份与完整无写入快照，本机未执行托管任务。
