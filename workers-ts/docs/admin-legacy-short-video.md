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

其余 9 条短视频请求继续按[缺项记录](admin-video-agent-legacy-evidence.md)核对。未开放草稿发布、审核、强制下架、删除或代发评论。
