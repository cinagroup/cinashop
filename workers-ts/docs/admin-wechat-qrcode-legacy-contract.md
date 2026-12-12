# 公众号渠道码本地分类与报表

旧路径来自 `audit/legacy-route-authority.json` 的 Admin 第 363、364、367、370、371 行。字段及调用方式参照 `view/admin-ts/src/api/wechatQrcode.ts`、`WechatQrcode.vue` 和 `WechatQrcodeAdminService`。现行页面继续使用 `/wechat_qrcode`，旧入口仅挂载在 `/adminapi/app/wechat_qrcode`。

| 方法和后缀 | 权限 | 参数及业务结果 |
| --- | --- | --- |
| POST `/cate/save` | `wechat_qrcode.manage` | UTF-8 JSON 至多 2048 字节。必填 `cate_name`，裁剪后 1 至 30 字，不能与未删除分类同名。可选 `id`，省略或 0 为新增，正数编辑。成功返回 `{id}`。 |
| DELETE `/cate/del/:id` | `wechat_qrcode.manage` | 不接受正文。无在用渠道时软删除，返回 `null`。 |
| GET `/list` | `wechat_qrcode.view` | 可按 `name` 字面匹配、`cate_id`、`status` 筛选，返回 `{list,count}`。仅显示未删除渠道，按 ID 倒序。 |
| GET `/user_list/:qid` | `wechat_qrcode.view` | 同一渠道按 UID 去重，取最大关注标志和最后扫码时间。按最后时间、UID 倒序，返回 `{list,count}`。 |
| GET `/statistic/:qid` | `wechat_qrcode.view` | `time` 可指定上海日期段，最多 366 天。累计、昨日指标按记录计数，趋势按日期范围分小时、日或月聚合。没有时间值时沿用现行查询的默认范围。 |

管理权限继承查看权限。旧数字菜单、相邻微信内容及话术权限均不新增授权。读接口支持 HEAD，响应禁止缓存。两个分页接口接受 `page`、`limit`，默认第 1 页 20 条，最多每页 100 条、偏移 10000。拒绝重复或未知参数、非法 ID、路径替换和写请求查询参数。

分类保存和软删除都在事务内执行。删除还与渠道保存使用同一把渠道事务锁，防止校验期间发生新引用。在用分类返回业务状态 400，已删除或不存在返回 404。所有报表使用限时、只读、可重复读事务。访客与统计拒绝已删除或不存在的渠道。

目录只取展示字段，数据库将票据存在性投影为布尔值。旧入口仅展示无查询串、无凭据的 HTTPS 或站内公开图片地址。目录与访客报表不返回回复正文、签名地址或票据，不触发生成、刷新、队列或网络调用。目录的昨日关注人数按 UID 去重，统计卡的昨日关注量按事件计数。

旧 `/info/:id` 涉及原始回复体和素材授权，仍缺少可安全返回的字段合同。渠道本身的生成、保存、删除及启停也未在本批开放。合成 SQL 回归覆盖本地分类增改删、被引用时拒绝、权限隔离、报告分页与时间边界，不代表托管 PG16 并发或真实渠道验收。
