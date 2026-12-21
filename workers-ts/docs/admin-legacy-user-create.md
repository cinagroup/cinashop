# 平台普通用户建档

[管理端 user.js](../audit/admin-profile-source-binding-20261025.json)第 481 行的 getUserSaveForm 取得添加用户表单。[路由资源第 2324 行](../audit/legacy-route-authority.json#L13651)提供 GET `/adminapi/user/user/create` 和 POST `/adminapi/user/user`。另一个 POST `/adminapi/user/user/save` 指向 save_info，见下方的独立建档表单。

- 平台管理员同时持有 user.manage 和独立的 user_registration.manage。事业部身份、直接查看、只有旧用户菜单的角色无法建档。保留原 GET 用户列表、用户详情和昵称编辑授权。
- 在可重复读的只读事务中读取注册标记和普通等级激活设置。GET 返回相对目标 user/user、方法 POST 及 rules。表单携带服务端生成的 request_id 和 revision，后者绑定管理员、会话、请求号、平台开关与数据版本。资料字段为手机号 phone 和昵称 nickname。POST 只接受上述四项，正文为 1024 字节以内的 JSON。拒绝查询、租户头、自设密码、权限、推广人、金额和等级等字段。
- [注册服务](../src/services/user/LoginService.ts#L175)和[外部用户目录](../src/services/out/OutUserService.ts#L739)给出了手机号身份、首单和新人标记、[等级激活条件](../src/services/user/RegistrationLevelActivation.ts)与社区资料的依据。[平台建档](../src/services/admin/AdminLegacyUserCreate.ts)共用外部目录的事务锁和登录注册使用的手机号锁。手机号按 11 位规则校验，昵称沿用[资料编辑](admin-legacy-user-profile.md)的 16 字限制。任何已有记录的账号或手机号冲突都拒绝，包括已停用和历史删除的身份。
- 此入口不代领注册赠礼。新人活动开启且启用了赠金、赠积分或赠券时，表单和提交均返回 409，保留本人注册流程。开关重复、格式不明或提交前发生变化时同样拒绝。仅使用事务内平台 SQL，未读取门店配置或缓存。开关缺失按已有注册默认值处理。
- 新记录为普通 H5 用户。使用随机不可取回的初始化密码，沿用用户表验证格式。持有人可通过现有手机号验证入口登录。未签发令牌，也不模拟登录、绑定推广关系或读取外部头像。同步写入社区身份，余额、积分、等级和登录时间等列保持用户模型初始值。审计只含请求号、UID 和带密钥的请求摘要。数据库回读核对两张表的每个列值、配置版本、权限与回执，失败一起回滚。
- 提交返回 uid 和 replayed。原管理员相同请求重送会复用原收据，重用请求号更改内容则拒绝。新表单不可复用已存在的身份。[合成测试](../test/admin-legacy-user-create-http.test.ts)对照已有注册标记读取函数的八种开关组合，覆盖建档、用户详情回读、菜单隔离、历史账号冲突、配置变化与触发器篡改。没有调用真实短信、账号或支付服务。

## 独立建档表单

[签入的路由正文](../audit/bargain-records-source-binding-20261027.json)第 2196、2197 行的注释和操作名明确说明为“添加用户”。[原路由清单](../audit/legacy-route-authority.json#L13084)将 POST `/adminapi/user/user/save` 指向 save_info。旧 user.js 的表单读取只证明添加入口，无法确认 save_info 原始字段、请求样本或响应。这里按上面的平台普通用户规则提供受限建档，禁止指定已有 UID 做资料更新。

1. 有两项建档权的平台管理员请求 GET `/adminapi/user/user/create?target=save_info`。该选择参数是本次适配约定。无参请求保留原表单、地址与版本算法。新表单的 action 为 user/user/save，方法 POST。其他参数、重复 target、租户头均被拒绝。
2. 以 JSON 提交 request_id、revision、phone 和 nickname，正文不能改写目标。新表单的版本与收据均绑定独立用途，收据还校验管理员、凭据版本和期限。两入口不能交换表单或复用收据。原资源建档的收据继续有效。新回执路径为 /user/user/save/request/ 加请求号，保留 uid 和 replayed 响应。
3. [写服务](../src/services/admin/AdminLegacyUserCreate.ts)共用身份唯一性保护和两表建档事务。权限变化、注册赠礼、配置变化、同手机号和审计丢失不能留下部分用户记录。[合成 HTTP 测试](../test/admin-legacy-user-create-http.test.ts)覆盖上述拒绝、回滚、跨入口版本和同入口重试，不发送短信。

## 撤销后的请求重放

两条入口均在建档回执匹配后，以共享行锁核验原 UID 未删除且账号与手机号仍对应本次请求。若已经[撤销建档](admin-pending-growth-evidence.md#撤销未使用的平台用户档案)，即使手机号已由另一账号重新注册，原请求也返回 409，既不恢复旧档案，也不把新 UID 交给旧请求。
