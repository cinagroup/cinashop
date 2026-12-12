# 后台会员协议保存

`POST /adminapi/user/member_agreement/save/:id` 对应旧路由清单中的会员协议保存。字段来源为 `view/admin-ts/src/pages/user/PaidMembership.vue` 与 `src/api/membership.ts` 的协议编辑器。现页面继续使用现行接口。旧入口仅管理 `agreement.type=1`，不修改其他协议，不触发付款、开通或消息推送。

同源后台先以 `paid_membership.view` 请求 `GET /adminapi/user/member/agreement`。原有协议或 null 正文不变，成功响应在 `X-Admin-Revision` 返回整行版本。确认后以 `paid_membership.manage` 发送 JSON 和该版本头。仅在读到 null 时用路径 0 新建，已有协议必须用返回的 id。请求包含 title、content、sort 和整数 status，可选 id 必须与路径一致。成功返回 `{ id }` 和新版本头。若响应丢失，先重新读取核对。旧客户端需要适配版本头。

拒绝重复键、额外字段、主动 HTML、不可用媒体和会被净化器改写的正文。正文最多 20 万个 UTF-16 码元，请求最多 1 MiB。版本包含状态、排序和原始添加时间。出现重复的会员协议、目标不符或版本失效时返回 409，不自行挑一条覆盖。事务中重验当前管理员和角色，锁定协议表协调首次创建，核对目标和媒体，保存并在同一事务写入无正文的操作日志。日志写入失败一并回滚。

[合成 HTTP 测试](../test/admin-legacy-membership-agreement-http.test.ts)通过真实 JWT、角色、SQL 和本地内存数据库验证。会员激活码由[独立入口](admin-legacy-membership-scan.md)处理。
