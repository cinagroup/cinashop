# FE-003B 账号注销边界

状态：**手机密码账号已接入受限自助注销。旧页面、第三方账号和发布验收仍开放**。

## 旧实现和迁移风险

- 旧 `route/api.php` 注册已登录 `GET cancel/user`。`User::cancelUser` 发出 `user.cancelUser` 事件后返回“注销成功”；`CancelUserServices::cancelUser` 捕获所有异常、只记录日志。调用方可能收到成功，但数据库只完成了部分变更。
- 监听器先解除上下级推广、把当前用户 `integral` 和 `now_money` 清零、解除企微上级，再调用 ThinkPHP `SoftDelete` 的 `destroy`，最后把 `wechat_user` 标记删除并替换身份字段。这些步骤没有共同事务；资金清零也没有在此处写对应资金流水。原样移植会丢失可对账的余额，并留下部分注销状态。
- `app/model/user/User.php` 的软删除列是 `delete_time`，与 `is_del` 分立。目标 `user` 表同样保留两列，活跃手机号唯一索引要求 `is_del=0 AND delete_time IS NULL`。此前 Worker 的登录、UID 鉴权及手机号占用查询只检查 `is_del=0`，与数据库索引和旧删除语义不一致。
- 旧 UniApp `/pages/users/user_cancellation/index` 显示 `user_agreement/cancel`，确认后调用 `cancel/user` 并退出。新端在账户设置的“账号与隐私”中单独确认，普通退出登录不触发注销。

旧源码锚点：`app/controller/api/v1/user/User.php::cancelUser`、`app/services/user/CancelUserServices.php::cancelUser`、`app/model/user/User.php::$deleteTime`、`view/uniapp/pages/users/user_cancellation/index.vue`，位于 `C:/cinagroup/cinashop-php`。

## 本地已收口的保护

`UserDao::findForAuth` 和 `findForLogin`、`LoginService` 的密码/短信登录、注册占用、重置密码、当前用户改绑与目标号码占用、`WechatAuthService` 的身份投影与手机号认领，均只把 **`is_del=0 AND delete_time IS NULL`** 的用户视为活跃。鉴权中间件每个请求调用 `findForAuth`，因此旧 token 在软删除提交后不再得到用户身份，即使 Redis bucket 未过期。此处没有调用外部身份或真实数据库。

`test/user-soft-delete-auth.test.ts` 用实际 PostgreSQL SQL 夹具验证：仅设置 `delete_time` 的旧式软删除立即阻断 UID 鉴权与密码登录；单独设置 `is_del` 也阻断；软删除账号不能重置密码或修改/绑定手机；活跃账号可认领软删除账号原号码。夹具无外部连接时在本地 PGlite 运行；它验证查询和事务语义，不构成多连接竞争或正式渠道验收。

## 第二百一十二批自助注销

[账户设置](../../view/uniapp-ts/src/pages/user/settings.vue)的[账号与隐私](../../view/uniapp-ts/src/components/AccountCancellation.vue)先说明不可恢复的后果。[客户端](../../view/uniapp-ts/src/api/accountCancellation.ts)只向 `POST /api/cancel/user/prepare` 提交当前密码。服务端核实登录、非默认密码、可注销状态和 `user_agreement/cancel` 对应的未过期协议，返回 UID、手机尾号、协议正文、截止时间和一次确认凭据。客户端以文本显示协议，要求勾选并输入“注销”。不保存密码或凭据，不自动重试。

[旧 GET](../src/controllers/api/v1/AccountCancellationController.ts) 要求单一用户令牌、`X-Requested-With: confirm-account-cancellation` 和 `Idempotency-Key` 中的确认凭据，拒绝查询串、预取、导航、身份及方法覆盖。验证和提交分别按 UID 限流。凭据最多有效 180 秒，绑定登录、账号和关联资料快照、协议正文及行版本。旧客户端直接请求不会写库。首提需要仍有效的令牌桶，只有已提交的同一签名请求能在原 JWT 有效期内只读核对回执。

[事务服务](../src/services/auth/AccountCancellation.ts)只接收账号等于唯一活跃手机的 H5 自有密码用户。余额、积分、佣金、会员权益、上下级、第三方身份、扩展资料、订单、提现、地址、足迹等任一未通过检查即拒绝。允许单个无活动的个人社区档案。不能核对协议或所需关联表时停止。此范围不提供结算、解除既有业务关系或清空资产。

[独立安装 SQL](../src/migrations/accountCancellation.ts)要求专用所有者能读取并锁定所列关系。应用对专用 schema 仅需 USAGE、对固定检查函数仅需 EXECUTE、对回执仅需 SELECT 和 INSERT，另需读协议及读写用户与社区档案。禁止应用修改或删除回执。未安装、定义不符或授权错误时失败关闭。确认事务取得目录锁、用户和号码锁，按固定清单尝试锁表并复查，繁忙时拒绝。以行版本更新两种删除标记，停用账号，替换密码，清除个人字段，写入绑定终态、协议摘要和请求的回执并回读。失败一起回滚。提交后清除当前令牌桶，其他会话由数据库鉴权拒绝。客户端只在对应登录仍为当前会话且收到匹配的成功回执时清理本地身份。

[隔离 SQL 和 HTTP 测试](../test/account-cancellation-http.test.ts)使用合成令牌、应用角色与内存数据库，覆盖业务关联、过期、状态变更、回执失败、令牌缓存清理失败、客户端切换登录和丢失响应后同凭据重试。没有安装到真实数据库。

## 仍开放的边界

FE-003B 继续开放。旧独立页面路径、已发布客户端原位升级、第三方身份及有资产或历史业务的账号均未验收。固定锁表清单会与并发业务写入冲突，原生 PostgreSQL 多连接竞争、异步任务和在途回调的后续写入仍需单独验证。未操作真实身份、支付、订单或发布渠道。
