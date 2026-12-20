# 直播商品重新提审与撤回

[旧路由快照](../audit/legacy-route-authority.json)和 [Admin 路由原文](../audit/pc-base-author-source-binding-20261028.json)的 808、810 行分别指向 `LiveGoods/audit` 与 `LiveGoods/resetAudit`。撤回路径沿用 `resestAudit` 拼写。未取得旧方法体或完整的旧回执样本。以下为本地兼容合同，确认头、请求编号和回执字段由本次迁移明确规定。

| GET 路径 | 允许的本地和远端状态 | 微信操作 | 核验成功后的本地状态 |
| --- | --- | --- | --- |
| `/adminapi/live/goods/resestAudit/:id` | 1 审核中 | 按微信商品号、审核单号撤回 | 0 未审核，保留本次单号 |
| `/adminapi/live/goods/audit/:id` | 0 未审核且有历史单号 | 按微信商品号重新提审 | 1 审核中，写入新单号 |

请求依据为公开的[商品状态查询](https://www.xbcit.com/docs/60l074ijwxj0.html)、[重新提审](https://www.xbcit.com/docs/vkjl9f9695d6.html)与[撤回审核](https://www.xbcit.com/docs/7t8d5ly7asdd.html)接口存档。尚未对接真实账号。同步任务每次最多查询 20 条，按本地行版本、状态和微信商品号更新，跳过删除或已变化的行。现代直播目录接口和定时任务仍只向微信读取。

## 调用与授权

[商品详情](../../view/admin-ts/src/pages/marketing/WechatLiveCatalog.vue)从已加载的商品读取本地编号、微信商品号、审核单号及状态，二次确认后通过[独立客户端](../../view/admin-ts/src/api/liveGoodsReview.ts)发起同源 GET。要求管理员 Bearer、无查询和正文、UUID v4 的 `Idempotency-Key` 及 `X-Admin-Confirmed`，格式为 `live-review:<操作>:<本地编号>:<微信商品号>:<审核单号>:<原状态>:<请求编号>`。禁止预取、HEAD、主体覆盖和跨站调用。成功的 data 包含 `id`、`goods_id`、`audit_id`、`audit_status`、`request_id`。重复请求返回当次回执，当前状态以重新读取为准。

仅平台超级管理员，或同时持有 `live_broadcast.manage` 和独立 `live_goods_review.manage` 的平台管理员可操作。数字菜单不能授予审核能力。导入商品缺少小程序归属列，故须独立核对并将 `LIVE_GOODS_REVIEW_APP_ID` 绑定到导入目录所属的小程序。未绑定或与 SQL 当前账号不符时拒绝操作。本次未配置任何运行环境。仅接受唯一未删除的微信商品，预检核对同一账号下的商品号、状态、名称、页面路径及远端提供的归属和审核单号。

## 不确定结果

[审核服务](../src/services/admin/AdminLiveGoodsReview.ts)在管理权限写屏障内复核凭据版本、授权和商品行，先提交 `system_log` 中的 `live_review_intent`，再由该次请求在事务外发送一次 POST。路径记录微信商品号和请求编号，摘要绑定账号、操作和各编号。第二个事务重新复核上述条件，并将审核状态和 `live_review_ack` 一同写入并回读。日志不保存原始商品、访问令牌、密钥或上游响应。

两类操作记录须一起长期保留，不得清理或按时间自动解锁。请求中断、上游拒绝、回执异常、权限或商品变化、第二次事务失败均可能留下单独的发送记录。此时同商品两种操作、不同管理员和新编号都不能重发，返回 409。需按账号、微信商品号、审核单和请求编号人工核对微信与本地记录。当前没有自动补发或解除待核对状态的入口。首次提审、驳回后编辑、新建与删除商品、创建直播间和挂载商品尚未接入。

[隔离 HTTP 联测](../test/admin-live-goods-review-http.test.ts)使用合成数据库、真实路由和模拟上游，覆盖 Vue 确认、访问控制、发送前后变化、损坏回执、重入和回滚。
