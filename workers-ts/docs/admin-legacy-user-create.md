# 平台普通用户建档

[管理端 user.js](../audit/admin-profile-source-binding-20261025.json)第 481 行的 getUserSaveForm 取得添加用户表单。[路由资源第 2324 行](../audit/legacy-route-authority.json#L13651)提供 GET `/adminapi/user/user/create` 和 POST `/adminapi/user/user`。另一个 POST `/adminapi/user/user/save` 指向 save_info，仍需核对其调用合同。

- 平台管理员同时持有 user.manage 和独立的 user_registration.manage。事业部身份、直接查看、只有旧用户菜单的角色无法建档。保留原 GET 用户列表、用户详情和昵称编辑授权。
- 在可重复读的只读事务中读取注册标记和普通等级激活设置。GET 返回相对目标 user/user、方法 POST 及 rules。表单携带服务端生成的 request_id 和 revision，后者绑定管理员、会话、请求号、平台开关与数据版本。资料字段为手机号 phone 和昵称 nickname。POST 只接受上述四项，正文为 1024 字节以内的 JSON。拒绝查询、租户头、自设密码、权限、推广人、金额和等级等字段。
- [注册服务](../src/services/user/LoginService.ts#L175)和[外部用户目录](../src/services/out/OutUserService.ts#L739)给出了手机号身份、首单和新人标记、[等级激活条件](../src/services/user/RegistrationLevelActivation.ts)与社区资料的依据。[平台建档](../src/services/admin/AdminLegacyUserCreate.ts)共用外部目录的事务锁和登录注册使用的手机号锁。手机号按 11 位规则校验，昵称沿用[资料编辑](admin-legacy-user-profile.md)的 16 字限制。任何已有记录的账号或手机号冲突都拒绝，包括已停用和历史删除的身份。
- 此入口不代领注册赠礼。新人活动开启且启用了赠金、赠积分或赠券时，表单和提交均返回 409，保留本人注册流程。开关重复、格式不明或提交前发生变化时同样拒绝。仅使用事务内平台 SQL，未读取门店配置或缓存。开关缺失按已有注册默认值处理。
- 新记录为普通 H5 用户。使用随机不可取回的初始化密码，沿用用户表验证格式。持有人可通过现有手机号验证入口登录。未签发令牌，也不模拟登录、绑定推广关系或读取外部头像。同步写入社区身份，余额、积分、等级和登录时间等列保持用户模型初始值。审计只含请求号、UID 和带密钥的请求摘要。数据库回读核对两张表的每个列值、配置版本、权限与回执，失败一起回滚。
- 提交返回 uid 和 replayed。原管理员相同请求重送会复用原收据，重用请求号更改内容则拒绝。新表单不可复用已存在的身份。[合成测试](../test/admin-legacy-user-create-http.test.ts)对照已有注册标记读取函数的八种开关组合，覆盖建档、用户详情回读、菜单隔离、历史账号冲突、配置变化与触发器篡改。没有调用真实短信、账号或支付服务。
