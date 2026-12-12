# 分销员申请旧审核与删除

[旧路由清单](../audit/legacy-route-authority.json) 收录了 admin.php 第 330、331 行的 applyExamine、applyDelete。请求语义以[既有分销员申请记录](admin-supplier-agent-route-parity.md)、PromoterApplicationController 和 PromoterApplicationService 为依据。旧清单只证明路由、方法和处理器，以下显式确认头是迁移时新增的约束。

| 旧入口 | 操作 | 约束 |
| --- | --- | --- |
| `GET /adminapi/agent/promoter/apply/examine/:id/:uid/:status` | 1 通过，2 拒绝 | 必须提交下述确认头。拒绝可省略原因 |
| `DELETE /adminapi/agent/promoter/apply/del/:id` | 软删除申请 | 不接受查询参数。无正文沿用旧语义，带正文必须验证版本 |

两项均要求后台身份和 `distribution.manage`，列表所需的 `distribution.view` 不准写入，旧数字 API 菜单不自动授予管理权。ID 和 UID 只收无前导零的十进制正整数，最大 2147483647，拒绝百分号编码的路径变体。响应设置 `Cache-Control: private, no-store`。

## GET 确认

这条 GET 会修改资格。调用方仅在操作者确认后发起同源请求，不能把链接放入菜单、图片、预加载列表或自动重试队列。审核申请 101、用户 11、通过时需要 `X-Confirm-Promoter-Review: 101:11:1`。该值按路径中的 `id:uid:status` 逐字核对。只接受一个 Bearer 管理员 JWT，使用 `Authorization` 或历史拼写 `Authori-zation`。拒绝 HEAD、请求正文、WebSocket 子协议、缺少或冲突的令牌和确认头。预取标记、导航、跨站及不同源的 Origin、Referer 会在审核前被拒绝。无浏览器来源头的服务端调用同样需要 Bearer 和显式确认。本次未扩大 CORS 许可。

通过时禁止查询参数。拒绝时可提供一次 `refusal_reason`，按既有服务去空白后要求 1–1000 字并检查控制字符。旧页省略原因时保留空字符串。查询串长度上限 12288，拒绝错误编码。原因可能出现在请求 URL 中，含敏感材料的处理继续使用现有 POST。

## 一致性和调用端

带正文删除只接受最多 1024 字节的 UTF-8 JSON 对象，唯一字段 `revision` 必须是 64 位小写十六进制版本摘要，拒绝重复字段、空对象和过期版本。声称有正文却未收到内容时不降级到无版本删除。GET 确认绑定申请、用户与决定，不能防止同一申请在确认期间重提材料。旧无正文删除也没有版本前置条件。[现有 Admin 调用端](../../view/admin-ts/src/api/promoterApplication.ts) 继续使用带版本的 POST 审核和 DELETE，拒绝原因必填，不切换到无版本操作。

复用申请人的事务级咨询锁与申请行锁，核对申请和 UID 后才允许从待审转入终态。首次审核需要锁定有效用户，通过才写入分销员资格。相同决定和原因重放不重复记录，不允许反转结果。删除在取锁后再次核对申请人，仅设置删除标记，已授予资格保持不变。带版本删除重放仅在版本匹配或审计可证明该次删除已完成时成功。操作和 system_log 在同一事务写入，审计只记录管理者、方法、目标、状态变化和版本等信息，不写电话或拒绝原因。

成功沿用 HTTP 200 的 `{ status: 200, msg, data: null }`，消息分别为“审核通过”“拒绝成功”“删除成功”。无效参数和冲突对应业务码 400，申请或有效用户不存在为 404，缺少令牌为 410000，无权限为 400011。审计写入失败时返回业务码 500，申请、用户及日志一并回滚。

[旧路径测试](../test/admin-promoter-legacy-review-http.test.ts) 使用独立合成账户、角色和数据库，通过完整 Admin 路由验证确认、授权、重放和审计失败。相邻列表及数字菜单检查见 [HTTP 测试](../test/admin-promoter-list-legacy-http.test.ts) 和[权限测试](../test/admin-promoter-list-legacy-permission.test.ts)。
