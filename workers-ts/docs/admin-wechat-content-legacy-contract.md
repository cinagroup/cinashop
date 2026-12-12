# 公众号本地图文与关键词回复

旧路径和目标取自 `audit/legacy-route-authority.json` 的 Admin 第 383 至 395 行。输入和返回值采用已提交的 `WechatContentService`、`view/admin-ts/src/api/wechatContent.ts` 及 `pages/content/WechatContent.vue` 的本地编辑合同。没有据此推定其他旧 PHP 表单字段。管理页面继续调用现代 `/wechat` 接口。

| 方法和后缀，前缀为 `/adminapi/app/wechat` | 权限 | 输入和结果 |
| --- | --- | --- |
| GET `/news` | `wechat_content.view` | 返回 `{list,count}`。可选 `page`、`limit`、`status`、`cate_name` 或 `cateName`。名称按字面值匹配，排序值和组 ID 降序。列表只带首篇的 ID、标题、摘要。 |
| GET `/news/:id` | `wechat_content.view` | 无查询参数。返回 `{info}`，其中 `articles` 按组内顺序列出编辑字段。主表正文为空时回退到 `article_content`。 |
| POST `/news` | `wechat_content.manage` | `{id,sort,status,list}`，省略 ID 或 0 新建。返回 `{id,articleIds}`。每组 1 至 8 篇文章。 |
| DELETE `/news/:id` | `wechat_content.manage` | 只删除组，保留原文章和正文，返回 `null`。 |
| POST `/keyword/:id` | `wechat_content.manage` | 路径 0 新建，正整数编辑。提交 `{key,type,data,status}`，可用 `keys` 替代 `key`。返回 `{id}`。 |
| PUT `/keyword/set_status/:id/:status` | `wechat_content.manage` | 0 停用，1 启用。重新启用前复查已存关键词、快照与素材来源。返回 `null`。 |
| DELETE `/keyword/:id` | `wechat_content.manage` | 同时删除可编辑回复和关键词关联，返回 `null`。 |

管理权限继承查看权限。旧数字菜单、微信菜单、会员卡和普通 CMS 权限均不新增授权。既有 GET `/keyword/:id` 仍归原读取器处理。读接口支持 HEAD，全部响应禁止缓存。拒绝重复、未知或非法参数，分页默认第 1 页 20 项，上限每页 100 项和偏移 10000。写入不接受查询参数。POST 只接收不含重复字段的 UTF-8 JSON 对象，最大 512 KiB。PUT 和 DELETE 不接收正文。

## 数据范围与事务

只读事务使用可重复读，复查当前管理身份和权限。计数和分页共用完整的组成员判定。组状态只能为 0 或 1，`new_id` 必须由 1 至 8 个不同的正整数构成。每篇都须符合 `cid=mer_id=product_id=0`、已启用、未删除且未隐藏的本地图文条件。非本组、缺失或不合格的数据不会通过 ID 直接读出。详情与保存沿用发布 HTML 白名单。封面和链接限稳定的站内路径或 HTTPS 地址，不接受用户信息、签名查询、私有附件入口。文章支持 `id,title,author,synopsis,content,imageInput,image_input,url,sort,status`，单篇状态只能为 1，两个封面别名必须一致。

回复支持文字、图文、图片和语音。图片和语音只接受与本地已导入永久素材的类型、素材 ID、公开路径均一致的引用。图文快照必须匹配当前已启用组的首篇文章。缺少链接时保留现有按文章 ID 生成站内链接的行为。拒绝编辑隐藏回复、抢占其他回复的关键词、混用或更换 `subscribe` 与 `default`，也不能通过普通列表删除或切换保留回复。

写入使用管理员权限事务和现行图文、回复目录锁。复用现行服务更新文章、正文、组或回复及关键词，编辑共享文章时复制副本。事务内回读结果，以操作和 ID 记入 `system_log`，提交前复查权限。失败整体回滚，不记录正文、关键词或素材 ID。参数错误返回业务状态 400，无权为 400011，缺失或范围外的记录为 404。未引入外部请求、素材上传、发送任务或远程同步。

## 保留缺项和验证

- 第 377 行 `GET /code_reply/:id` 的目标为 `Reply/code_reply`。现有调用端先查询本地二维码状态，再按需申请生成。状态可能包含票据地址，缺少旧接口只读语义和可公开字段的依据。
- 第 475 行 `GET /card` 的目标为 `WechatCard/info`。现有 `WechatMemberCardCatalogService.cards` 提供脱敏历史分页，缺少其与原单项信息合同等价的依据。第 477 行保存及图文推送涉及远端能力。本批均未挂载。
- `test/admin-legacy-wechat-content-http.test.ts` 在合成 JWT 和隔离 PGlite 数据上验证七条入口，包括禁用网络、权限、范围、查询、正文、媒体、回读及审计失败回滚。`test/admin-seckill-wechat-read-compatibility.test.ts` 和托管 PG16 微信回复守卫保留无关拒绝断言。本地未执行托管用例。
