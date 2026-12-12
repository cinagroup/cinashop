# 旧消息管理目录与详情

`GET /adminapi/setting/notification/index` 和 `GET /adminapi/setting/notification/info` 对应旧清单第 1997 和 1999 行的 SystemNotification。参考[旧设置页面清单](../audit/admin-legacy-setting-route-parity.json)、`src/models/schema/notification.ts` 和 `view/admin-ts/src/pages/setting/NotificationList.vue`。页面现有九类通知、提供方模板和投递记录继续走各自接口。旧目录覆盖导入的 `system_notification` 行，会员消息 type=1、平台消息 type=2，含非订单事件。按行 ID 区分重复的 mark。

两条要求 `notification.view`，使用同一快照读取管理员和角色后查业务表。列表返回 list、count，每行仅含目录字段和六个渠道标志。type 默认 1，按主键升序，page 默认 1，limit 默认 20、最多 100，最大偏移 10000。详情用正整数 id，允许以 type 限定目录，不能只凭 mark 取任一行。目录外、类型不符和不存在均返回业务 404。详情还返回行内模板引用、站内及企业微信文案、短信说明、变量、跳转和添加时间。查询不读取提供方凭据、投递及用户记录，也不会发起测试发送。

没有逐字段的旧客户端请求或响应快照。分页、排序、字段命名和类型默认值按现有数据表与管理端惯例约定，不能据此认定旧页面已无差异。现行编辑服务按有限事件标记和渠道策略写入，旧 `save` 和 `set_status/:type/:status/:id` 的完整可写字段、渠道编号、企业微信编辑和外部模板关联仍需确认，未映射到通用写入。测试见 `test/admin-legacy-notification-http.test.ts`。
