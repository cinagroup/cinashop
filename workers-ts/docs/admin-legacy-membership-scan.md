# 后台付费会员激活入口

路由快照第 2304 行的 `GET /adminapi/user/member_scan` 对应 MemberCardBatch/member_scan。操作对象为公开激活页面，和顾客的身份会员码、付款码或指定卡号无关。可核实的调用端为 `view/admin-ts/src/api/membership.ts` 与 `PaidMembership.vue`，现行页面继续调用 `/adminapi/member_scan`。参见[会员码边界](member-code-recovery.md)。

入口需要 `paid_membership.view`。拒绝查询、正文和无关数字菜单。用同一只读快照复查管理员并读取全局 site_url，以 sort、id 降序选一行。域名必须通过站点地址校验，不从请求头、其他门店或旧配置推断，禁止凭据、查询及片段。站点路径之后固定附加 `/pages/annex/vip_active/index`，返回 wechat_url 及本地生成的 SVG 数据地址 wechat_img。

GET 在事务结束后通过现有 `WechatMiniProgramCodeService.createMembershipActivationDataUrl` 读取或生成同一页面的小程序码，沿用账号版本绑定和缓存隔离。routine 有有效图片时 routine_status 为 ready。缺配置为 not_configured，渠道失败或非法图片为 unavailable，后两种均返回空 routine 和独立的 H5 码。HEAD 不调用渠道。不自动制卡、发卡、领取、激活或扣款。

`test/admin-legacy-membership-scan-http.test.ts` 使用隔离数据库、真实角色与本地 H5 二维码生成，将小程序方法替换成合成响应，禁止实际网络。旧定义的未授权和错误参数检查在本地及托管用例保留，托管用例不请求真实小程序码。
