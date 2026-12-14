# 公众号渠道码本地管理与报表

旧路径来自 `audit/legacy-route-authority.json` 的 Admin 第 363 至 371 行。字段及调用方式参照 `view/admin-ts/src/api/wechatQrcode.ts`、`WechatQrcode.vue` 和 `WechatQrcodeAdminService`。现行页面继续使用 `/wechat_qrcode`，旧入口仅挂载在 `/adminapi/app/wechat_qrcode`。

| 方法和后缀 | 权限 | 参数及业务结果 |
| --- | --- | --- |
| POST `/cate/save` | `wechat_qrcode.manage` | UTF-8 JSON 至多 2048 字节。必填 `cate_name`，裁剪后 1 至 30 字，不能与未删除分类同名。可选 `id`，省略或 0 为新增，正数编辑。成功返回 `{id}`。 |
| DELETE `/cate/del/:id` | `wechat_qrcode.manage` | 不接受正文。无在用渠道时软删除，返回 `null`。 |
| GET `/info/:id` | `wechat_qrcode.manage`，素材及图文另需 `wechat_content.view` | 旧 `qrcodeInfo` 对应编辑器读取。返回通过本地来源核验的 `{info}`，符合下文文字保存条件时另发 `version`。不接受查询参数。 |
| POST `/save/:id` | `wechat_channel_text.manage` 和 `wechat_qrcode.manage` | 已有永久文字渠道的完整编辑表单，按本人版本更新名称及文字。 |
| GET `/list` | `wechat_qrcode.view` | 可按 `name` 字面匹配、`cate_id`、`status` 筛选，返回 `{list,count}`。仅显示未删除渠道，按 ID 倒序。 |
| DELETE `/del/:id` | `wechat_qrcode.manage` | `delQrcode` 对应页面 `remove` 和 `apiChannelDelete`。软删除并停用该渠道，返回 `null`、消息“删除成功”。 |
| PUT `/set_status/:id/:status` | `wechat_qrcode.manage` | `setStatus` 对应页面 `toggleStatus` 和 `apiChannelStatus`。按指定值停用（0）或启用（1），返回 `null`、消息“设置成功”。 |
| GET `/user_list/:qid` | `wechat_qrcode.view` | 同一渠道按 UID 去重，取最大关注标志和最后扫码时间。按最后时间、UID 倒序，返回 `{list,count}`。 |
| GET `/statistic/:qid` | `wechat_qrcode.view` | `time` 可指定上海日期段，最多 366 天。累计、昨日指标按记录计数，趋势按日期范围分小时、日或月聚合。没有时间值时沿用现行查询的默认范围。 |

管理权限继承查看权限。旧数字菜单、相邻微信内容及话术权限均不新增授权。读接口支持 HEAD，响应禁止缓存。两个分页接口接受 `page`、`limit`，默认第 1 页 20 条，最多每页 100 条、偏移 10000。拒绝重复或未知参数、非法 ID、路径替换和写请求查询参数。

分类保存和软删除都在事务内执行。删除还与渠道保存使用同一把渠道事务锁，防止校验期间发生新引用。在用分类返回业务状态 400，已删除或不存在返回 404。所有报表使用限时、只读、可重复读事务。访客与统计拒绝已删除或不存在的渠道。

渠道启停、删除仅接受路径参数，ID 为不带前导零的正 int32，不接受查询串和正文。这两个动作沿用现行无版本参数合同，各自在 `WechatQrcodeAdminService` 通过单条带 `id` 和 `is_del = 0` 条件的 `UPDATE ... RETURNING` 执行。启停只写 `status`，重复设置相同值仍成功。删除一次写入 `is_del = 1, status = 0`，保留分类、原回复、扫码明细和票据缓存。两者遇不存在或已删除行返回业务状态 404，不能借启用恢复已删除数据。数据库失败返回通用 500，不外露 SQL 信息。

目录只取展示字段，数据库将票据存在性投影为布尔值。旧入口仅展示无查询串、无凭据的 HTTPS 或站内公开图片地址。目录与访客报表不返回回复正文、签名地址或票据，不触发生成、刷新、队列或网络调用。目录的昨日关注人数按 UID 去重，统计卡的昨日关注量按事件计数。

## 本地渠道编辑详情

[签入的客户端](../../view/admin-ts/src/api/wechatQrcode.ts)使用 `apiChannelDetail(id)` 读取 `{info}`。[编辑页](../../view/admin-ts/src/pages/content/WechatQrcode.vue)的 `openForm` 和 `fillReply` 确定了回填所需字段。旧路径使用这组受限字段，未声称历史响应逐字节相同。当前页面继续走现代接口。

[详情服务](../src/services/admin/AdminLegacyWechatQrcodeInfoService.ts)在同一个限时、可重复读的只读事务内复查管理员身份和权限，返回前核验会话时限。路径必须为不带前导零的正 int32。查询串、错误编码、正文或无效 ID 返回业务状态 400。仅有目录查看权、原始菜单 ID 或其他业务权限无法进入编辑详情。图片、语音、图文还须具备微信内容查看权限。无权返回 400011。

仅对未删除渠道、未删除的渠道分类、启用且未注销的推广员开放。关联的每个标签都必须启用，属于平台且其标签分类可见。拒绝无分类、部分可见、重复、越界或格式异常的标签 ID。启用与停用渠道均可回填。不存在、关系不完整、来源不可信、无法识别的回复统一返回 404，没有局部回填或静默替换。

返回 `info.id/name/uid/cate_id/labelIds/time/status/nickname/avatar/type/data`。头像不满足公开路径要求时留空。无原始 `content`、渠道图片、用户账户、标签名称、票据 URL、扫码人或供应商配置。单份存储快照上限 128 KiB，`content` 和 `data` 均拒绝重复键，两者须分别完全匹配当前渠道写入器规范化后的两种结构。客户端只得到重建的类型化 `data`。

- 文字仅允许纯文本 `content`，排除嵌入链接、标记和访问参数。链接类型只允许无凭据、无查询串或片段的 HTTPS 链接，拒绝私有附件路径及对象存储私有地址。
- 图片、语音仅返回 `media_id` 和 `src`。素材类型、ID、公开路径必须与唯一已导入的永久素材一致。
- 图文返回首篇的 ID、标题、摘要、封面及链接。要求选中来源为启用的本地图文组且全组成员均符合平台文章范围，快照须与首篇一致。允许由相同文章 ID 生成的站内详情链接。复用[现有微信来源校验](../src/services/admin/AdminLegacyWechatContentService.ts)，写端保留组和成员行锁，读取使用一致快照。

[专项合成 HTTP 测试](../test/admin-legacy-wechat-qrcode-info-http.test.ts)验证编辑回填、实际权限撤销、不同来源拒绝、同一事务只读模式、数据库无变化和异常不泄露。旧入口不查询二维码票据缓存，不生成、刷新或排队，不读取外部服务。第 377 行 `/app/wechat/code_reply/:id` 已确认客户端用于下载回复码，但仍缺旧接口是否申请生成、账号归属及票据可见性的证据，参见[本地内容合同](admin-wechat-content-legacy-contract.md#保留缺项和验证)。

## 保存永久渠道码的文字

[旧第 365 行](../audit/legacy-route-authority.json#L5686)指向 `saveQrcode`。[现行页面](../../view/admin-ts/src/pages/content/WechatQrcode.vue#L240)保存 uid、name、cate_id、label_id、type、content、time 及 status。[现行服务](../src/services/wechat/WechatQrcodeAdminService.ts#L434)在缺少图片时会调用 `requestPermanent`，有图时查询供应商状态。旧路径只处理已有图片、未删且 `continue_time=end_time=0` 的文字渠道，不请求生成或查询状态。保留渠道创建时间、统计、图片和关联。未证实原页面逐字段响应，保持现代入口原样。

- [详情](../src/services/admin/AdminLegacyWechatQrcodeInfoService.ts)仅向有独立文字修改权及渠道管理权、未绑定事业部的管理员返回编辑版本。令牌绑定操作者、渠道编号、数据库行版本、当前双份正文和其余列的摘要。数字菜单不授新权。
- [保存](../src/services/admin/AdminLegacyWechatQrcodeText.ts)限规范正整数路径 ID、32 KiB 内的 UTF-8 JSON 对象，使用上述八项加 `version`。类型必须为 `text`，content 仅含纯文字字段 content。拒绝重复键、错序或重复标签、授权主体头、过期版本、标记或带票据的链接。推广员、分类、有序标签、有效期和启用状态只供核对，不能通过此动作修改。
- 事务复核实时角色，与现代保存、删除分类共用渠道锁。锁定目标、用户、分类、标签及标签分类，验证本地快照，保存 name 和同一文字的 content、data 两份表示。写入只含渠道编号的日志并回读，检查其余列、关联和权限。无变化时不写行或日志。成功返回 `id,changed,version,queued=false`，提交过的旧版本重试为 409，须重新读取。返回值不声明图片已生成。
- [合成 HTTP 用例](../test/admin-legacy-wechat-qrcode-save-http.test.ts)覆盖回填、拒绝越权、双份内容、计数变化和触发器导致的审计或权限漂移，验证事务回滚，禁止调用生成器和外部服务。详情测试将原来未挂载的 POST 样例改为缺独立权时明确拒绝，继续验证未登记方法和相邻生成入口的 501。

## 其他操作与限制

仍不开放新建、临时渠道、素材变更和生成入口。`test/admin-wechat-qrcode-legacy-http.test.ts` 使用合成 SQL 校验分类增改删、渠道启停与软删除、权限隔离、报告分页和时间边界，并以数据库约束验证失败时无部分写入。用例禁止外部请求和生成任务，不代表托管 PG16 并发或真实渠道验收。
