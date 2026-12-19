# 平台已公开短视频及讨论读取

[旧路由清单](../audit/legacy-route-authority.json#L8746)和[签入的管理端 JS](../audit/bargain-records-source-binding-20261027.json#L20)共同确定了四个管理端 GET。view/admin/src/api/marketing.js 第 956、968、1035、1059 行分别为 videoList、videoInfo、videoComment 和 videoCommentReply。详情只传路径 ID，其他三个函数转交查询对象。回复列表与同地址 POST 提交分开。没有证据将另一动作 get_reply/:id 合并到列表。

本次范围是查看已公开内容及其直接讨论。查询键、排序和公开字段参考[前台短视频与评论服务](../src/services/activity/ShortVideoService.ts)，保留原前台请求和管理端 JS 调用地址。[兼容模型](../src/models/schema/short_video.ts)未得到完整历史建表定义。type=0、relation_id=0 是本次为无关联主体记录设置的保守过滤条件，无法证明它覆盖历史平台的全部发布主体。旧后台的所有筛选和表格列未取得逐项样本。

## 调用和范围

每次请求均须平台 Admin 会话、独立 `short_video.view` 和营销活动查看 `activity.view`。后者支持既有管理权继承。两个评论入口另须 `short_video_comment.view`，持有素材管理、商品管理、社区管理或数字菜单不会获得新权限。沿用超级管理员规则，事业部及关联商家账号无权读取。快照内再次检查权限、登录版本和期限。GET 和 HEAD 禁止正文，响应禁止缓存。旧管理端前缀为 /adminapi/marketing/video。

| GET 后缀 | 输入和返回 |
| --- | --- |
| index | page 默认 1，limit 默认及最大 10。order_type 为 0 时按 sort、id 倒序，1 按 id 倒序，2 仅取推荐并按 sort、id 倒序。返回 list、count、page、limit。 |
| info/:id | 不接受查询，以正整数主键精确定位并返回一个视频对象。前台 info 的随机推荐行为不适用。 |
| comment | 必须传 video_id。查当前视频下 pid=0 的未删评论，按评论 ID 倒序。返回 video_id、pid、分页及每条的直属回复数。 |
| comment/reply/:id | 路径是评论编号。传子回复时先定位其存活根。可附带 video_id 进一步核对。只查同视频、同根、未删且无其他主体的直接回复。返回根 pid 和 video_id、分页、回复行。 |

评论与回复默认第 1 页，limit 默认及最大 20，所有偏移最多 10000。拒绝非规范编号、重复键、混用主体和未知键。平台 video_func_status 按全局 sort 和记录 ID 选值。沿用前台装修组件对缺失配置的默认值，存在时只接受开启值 1 或 true。关闭或值不明确时视频列表为空，精确读取或讨论返回 404。视频还须已审核、展示、未删。详情不回退到其他视频，删除的根、跨视频回复、循环及多层异常关系均不返回记录。所有计数只基于同一只读快照。原有 comment_num 包含范围不明确的计数，评论入口重新计算。

## 字段和素材

- 视频返回编号、描述、排序、显示及推荐审核状态、已有播放和互动计数、上海时间、受控封面和 MP4、可见关联商品。关联串最多 2048 字节、100 项，超过失败。按原顺序去重并过滤为平台未删、审核通过的在架根商品，按编号、商品名、标价投影。未返回原始 CSV、非平台商品或私有资料。
- 两种素材都先要求原始值为规范本地附件路径，再使用[平台图片策略](../src/services/activity/ProductAssetPolicy.ts)与[平台 MP4 策略](../src/services/content/DiyPresentationVideoPolicy.ts)核对归属、类型、MIME 和对象键。只为通过审核的引用签名。外部地址、任意站内路径、供应商文件、复制的访问票据或类型错配返回空串。
- 评论只投影记录和父子标识、视频编号、正文、点赞数、时间和回复数。SQL 不选择用户 ID、昵称、头像、IP、城市或会员资料。正文和描述超过 4096 字节或命中控制字符、链接、常见联系方式标记、长数字时置空并标记 content_hidden 或 desc_hidden。这是规则过滤，不能保证识别自由文本中的所有个人信息。
- [独立后台实现](../src/services/admin/AdminLegacyShortVideoRead.ts)不写播放记录、用户关系、评论或计数，不联络远端或下载素材。[合成回归](../test/admin-legacy-short-video-http.test.ts)以真实 Hono、JWT、PGlite 和现有前台 listDiy 的公开字段验证，覆盖权限撤回、作用域、开关、素材归属、商品过滤、顺序和跨视频评论。

## 推荐和展示

旧管理端 [marketing.js 的已提交副本](../audit/bargain-records-source-binding-20261027.json) 第 993、1004 行分别由 videoSetStatus 和 videoSetRecommend 拼接 GET 路径。取值采用 [ShortVideoService](../src/services/activity/ShortVideoService.ts) 对 is_show 和 is_recommend 的 0、1 语义。只接平台已审核且未删记录，禁止将旧的 take_down 或 verify 当作显隐。这是有意收窄的本地操作合同。

- GET `set_recommend/:id/:recommend` 只对展示中的视频生效。GET `set_status/:id/:status` 可隐藏，恢复时只接受同一操作员隐藏时收到的回执。两项均要求规范正 int32 编号及 0 或 1。推荐开启和显隐只允许无商品关联、平台本地封面和 MP4 均符合现行公开素材规则的记录。已展示视频允许移除旧推荐。
- 仅限平台管理员。普通角色额外明确授予 short_video_curate.manage，并须有 short_video.view 和 activity.manage。目录权限、评论权限、旧数字菜单均不单独授予。具备全部权限的操作者从公开详情取得 revision。普通查看者响应不变。
- 同源管理端需在明确确认后提交单个 Bearer、X-Admin-Revision 和 X-Confirm-Marketing-Status。后者分别为 `video_recommend:编号:目标值` 或 `video_status:编号:目标值`。拒绝 HEAD、预取、查询、正文、操作号和跨站请求。返回编号、两个开关及新 revision。禁止缓存。
- 版本是管理员、视频及整行内容和行版本的 HMAC。隐藏后只在成功响应发放隐藏版本，无法从详情读取。隐藏回执丢失、操作员变化或任何后续修改均不能经本入口恢复。播放计数变化也要求重取版本。旧稿、已审核下架的记录没有这种回执。
- [写事务](../src/services/admin/AdminLegacyShortVideoCuration.ts)在权限屏障内复核全局开关、锁定目标并检查素材，按版本更新单个字段。相同版本和相同状态不重复写日志。回读日志及整行其他字段、检查权限与期限，异常整体回滚。版本冲突为 409。合成 [HTTP 用例](../test/admin-legacy-video-curation-http.test.ts) 还核对前台装修列表和推荐筛选。

当时其余 8 条短视频请求继续按[缺项记录](admin-video-agent-legacy-evidence.md)核对。未开放草稿发布、审核、强制下架、删除视频或代发评论。

## 删除没有子回复的评论

[路由清单第 1176 行](../audit/legacy-route-authority.json#L8854)将 DELETE `/adminapi/marketing/video/comment/:id` 指向 VideoComment/delete。参照[前台新增、删除和计数](../src/services/activity/ShortVideoService.ts#L508)，目标是评论主键，原记录留存，视频评论总数同步减一。没有旧管理端完整正文样例，当前管理端采用下列受限协议。

- 要求平台管理员有独立的 short_video_moderate.manage 以及 activity.manage、short_video.view、short_video_comment.view。数字菜单和视频推荐权限不授予删除能力。仅在评论和回复目录为符合条件的展示正文附加签名 revision，绑定管理员、登录版本、会话到期时间、视频、评论、父级及整行版本。敏感正文、空正文、已有可见回复或有关联商品时不签发。
- 路径使用规范正整数，禁止查询，512 字节以内的 JSON 对象只接受整数 video_id 和 revision。只支持无关联主体、无商品、在展示、已审核的视频下具有正整数用户编号的评论，以及可由创建日志复核的[平台回复和示例](#管理员回复和平台示例)。不对用户当前身份作推断。根评论必须没有存活回复，回复必须直接属于同视频的存活根。已有软删历史保留，出现跨视频的活跃子评论也拒绝，避免孤立回复。混合主体或存活评论数与视频计数不一致时拒绝。
- [写入服务](../src/services/admin/AdminLegacyVideoModeration.ts)锁定管理员权限、平台配置与前台提交共用的视频行，取目标和根行锁时使用 NOWAIT。只改 is_del 和 comment_num。日志仅记录操作标识、视频、评论及父级编号。回读核对计数、数据摘要、授权和审计，失败一起回滚。重复删除返回 404，版本或计数冲突为 409。
- [合成 HTTP 测试](../test/admin-legacy-video-moderation-http.test.ts)从两个目录取版本、实际提交、用商城服务回读讨论，覆盖错组、改文、不可见内容、异常父子、权限撤销和审计丢失。没有把单连接测试作为原生多会话锁验证。

## 强制下架与软删除

[路由清单](../audit/legacy-route-authority.json)第 1163、1165 行分别为 GET take_down 和 DELETE del。[已签入 marketing.js](../audit/bargain-records-source-binding-20261027.json)第 1024 行明确 videoTakeDown 与普通上下架分开。[商城筛选和关联写入](../src/services/activity/ShortVideoService.ts#L110)以 is_show、is_del 和 is_verify 判定可见性。以下是本地受限方案，未取得旧强制下架与删除的完整联动样例。

两项均要求平台身份、short_video.view、activity.manage、short_video_curate.manage 和各自独立权限，只接受已审核、无商品及其他主体关联的本地有效素材。普通数字菜单不能获得两项权限。操作员从 info/:id 读取可见版本，权限、功能开关和素材在事务内复核。

* GET `/adminapi/marketing/video/take_down/:id` 另需 short_video_takedown.manage。要求同源明确确认，X-Confirm-Marketing-Status 为 video_take_down:编号，X-Admin-Revision 为详情版本。HEAD、导航、预取、正文和查询均拒绝。强制关闭展示和推荐，保留原审核结果、计数、评论和用户关联。返回 id、is_show、is_recommend、is_del，不提供普通恢复版本。仅对同时持删除权者返回限本操作员会话的 deletion_revision。
* DELETE `/adminapi/marketing/video/del/:id` 另需 short_video_delete.manage。只传 512 字节以内 JSON 对象的 revision，可用可见详情版本，或本操作员强制下架后取得的删除专用版本。拒绝有评论历史、视频用户关联、非零点赞、收藏、评论或分享计数的目标。关闭展示与推荐、置删除标志，保留原始记录、播放次数和附件。不级联删除用户数据。旧版本冲突返回 409，已删除目标返回 404。
* [事务](../src/services/admin/AdminLegacyShortVideoCuration.ts)与商城评论和关联写入共用视频行锁。更新后复核整行其余字段、审计回执与权限，缺失或漂移回滚。[合成 HTTP 测试](../test/admin-legacy-video-removal-http.test.ts)从详情取得版本，实际回读商城列表，并检验误触发、普通恢复隔离、关联保留及晚期撤权。

## 保存已有视频的描述与排序

[旧路由清单](../audit/legacy-route-authority.json)和[已签入旧管理端 marketing.js 第 979 到 984 行](../audit/bargain-records-source-binding-20261027.json)确认 videoSave(data,id) 向 `POST /adminapi/marketing/video/save/:id` 提交。旧表单正文缺少完整样例，本批仅支持编辑已有视频的描述和排序，不处理创建、替换素材、关联商品或审核。

* 仅平台管理员可用，要求 short_video_edit.manage、short_video_curate.manage、short_video.view 和 activity.manage。先从 info/:id 取 revision。只接受展示中、已审核、无商品和其他主体关联且本地素材有效的视频。
* 不接受查询参数。UTF-8 JSON 对象最多 8192 字节，只收 revision 和 desc、sort 中至少一项。sort 是非负 int32。desc 最多 4096 字节，禁止首尾空白、控制字符、尖括号及[读取时过滤的常见联系方式](../src/services/admin/AdminShortVideoText.ts)。原文被过滤时禁止写入，避免把脱敏后的空白当成原文覆盖。
* [保存服务](../src/services/admin/AdminLegacyShortVideoCuration.ts)在事务内锁定配置和目标，复核版本、素材和权限。相同内容不写入。变更后回读两字段并核对其他列摘要，审计只记录编号和字段变更标志，失败一起回滚。成功返回 id、changed 和最新 revision。
* [合成 HTTP 回归](../test/admin-legacy-video-save-http.test.ts)覆盖权限、输入边界、冲突、无变化、审计失败和商城列表回读。

## 隐藏视频审核通过

[源行 1161](../audit/legacy-route-authority.json)与[签入的 marketing.js](../audit/bargain-records-source-binding-20261027.json)确认 `videoVerify(data)` 使用 GET `/adminapi/marketing/video/verify/:id/:verify`。[商城可见性](../src/services/activity/ShortVideoService.ts)将 1 作为审核通过标志。本次支持从 0 到 1。旧调用样本没有证明其他状态分别表示驳回、撤销或重新提交，这些方向不开放。

1. 普通管理员需同时持有 `short_video_review.manage`、`short_video_curate.manage`、`short_video.view`、`activity.manage`，不能由数字菜单代授新增权限。仅允许总平台身份。普通详情和列表仍不返回隐藏内容。
2. 显式调用 `GET /adminapi/marketing/video/info/:id?review=1`。这个预览模式要求视频功能开启，目标是隐藏、未推荐、未删除、无商品的总平台内容。只接受可安全显示的非空描述、无播放及互动计数、无评论和用户关联历史、归属明确的本地封面与 MP4。返回临时预览地址和专用版本，不记录播放，不返回对象键。版本绑定操作者、会话、视频和两条素材记录。
3. 人工确认后带 Bearer、`X-Confirm-Marketing-Status: video_verify:编号:1` 与 `X-Admin-Revision` 请求返回的 GET 路径。拒绝 HEAD、预取、跨站、附加正文、查询及主体覆盖。审批版本不能用于推荐和展示。成功只返回 `id,is_verify,is_show,is_recommend`，后两个仍为 0。该操作不发布视频，不签发展示令牌。
4. [写事务](../src/services/admin/AdminLegacyVideoReview.ts)锁定开关、视频和素材行，验证审核版本，条件更新 `is_verify` 并记录原值、终值、编号及管理员。写后复核权限、其他列、素材和状态，异常回滚。[合成测试](../test/admin-legacy-video-review-http.test.ts)涵盖门禁、素材替换、撤权、重放、触发器回滚与商城读取隔离，无真实素材访问。

## 管理员回复和平台示例

第九十批依据[路由清单](../audit/legacy-route-authority.json#L8836)源行 1172、1174、1178、1180 和[旧管理端 videoReply](../audit/bargain-records-source-binding-20261027.json)，将管理员的单条回复与用户回复列表分开。参考[商品评价回复](../src/services/admin/AdminProductReplyService.ts)的读取和更新语义，以及[社区管理员评论](../src/services/community/AdminCommunityService.ts)的平台身份。未取得原视频管理端表单序列化样本，以下是当前兼容约定。

| 方法与路径，前缀 `/adminapi/marketing/video/comment` | 行为 | 独立权限 |
| --- | --- | --- |
| GET `get_reply/:id` | 以用户根评论为目标，返回 video_id、pid、question、id、content 和 revision。没有平台回复时 id 为 0 且 content 为空。 | short_video_reply.manage |
| POST `reply/:id` | 以相同根评论编号新建或修改唯一平台回复。 | short_video_reply.manage |
| GET `fictitious/:video_id` | 返回示例表单，包含视频编号、版本、内容输入框及公开标注说明。 | short_video_sample.manage |
| POST `save_fictitious` | 新增根评论，使用固定名称“平台示例”，没有用户身份。 | short_video_sample.manage |

[处理器](../src/controllers/api/v1/AdminLegacyShortVideoController.ts)禁止查询、主体和方法覆盖。额外要求平台管理员具备 activity.manage、short_video.view、short_video_comment.view。旧数字菜单、普通查看及删除角色均不授予发布权。仅接受展示中、已通过审核且无商品关联的独立平台视频。POST 为 4 KiB 以内 JSON，只接收整数 video_id、当前 revision、1 至 500 个码点的 content。拒绝首尾空白、异常字符及触发评论脱敏规则的内容。成功返回 id、video_id、pid、comment_num。

[服务](../src/services/admin/AdminLegacyVideoComment.ts)对管理员、会话凭据、视频、根评论和已有回复做版本校验。与商城发布共用视频评论事务锁，锁定配置、视频、根评论和已有回复，验证实际总数和范围。新增时只增加一次评论总数。编辑仅更新正文，不改发布时间、其他互动数据或总数。平台身份 uid 为 0，昵称固定为“平台回复”或“平台示例”，不能指定真实用户、头像、时间或位置。操作日志只含动作和编号、创建时间等元数据。识别平台身份须有创建回执，不能用同名或 uid 为零的历史记录替代。未知或多条平台回复、状态冲突、版本漂移及计数损坏均拒绝操作。删除仍需独立的 short_video_moderate.manage 和删除版本。

[合成测试](../test/admin-legacy-video-comment-http.test.ts)验证商城读取、创建及更新回复、示例标识、独立审核权、历史来源不明、计数及撤权回滚。单连接验证不覆盖生产连接竞争或旧页面实际渲染。
