# 后台旧用户资源的昵称编辑

[资源清单第 2324 行](../audit/legacy-route-authority.json#L13687)记录 GET `/adminapi/user/user/:id/edit` 和 PUT `/adminapi/user/user/:id`。这两项只支持修改昵称，沿用以下已签入行为。

- [用户目录](../../view/admin-ts/src/pages/user/UserList.vue#L102)在详情展示昵称，[现有详情](admin-user-legacy-reads.md)以内部 UID 查用户。
- [后台用户更新](../src/controllers/api/v1/AdminCrudController.ts#L754)的可写字段包含 `nickname`。[用户资料校验](../src/services/user/UserProfileInput.ts#L15)与[保存服务](../src/services/user/CustomerProfileService.ts#L89)限制新昵称为 1 至 16 个 Unicode 码点。
- 表单采用[同域账户调整](admin-user-legacy-account.md)的 `title`、相对 `action`、`method` 和 `rules` 格式。签入资料没有完整旧编辑页逐字段证据，现代目录仍走原有详情请求。

## 调用

两个入口均需平台管理员的 `user.manage`，拒绝事业部管理员。用户资源原 GET 详情仍使用 `user.view`。菜单数字授权继承保持原判定，其他业务域的管理权不能用于修改昵称。UID 必须是 1 到 2147483647 的规范十进制整数。路径不接受编码变体和查询参数，响应禁止缓存。未新增 `/api/admin` 镜像。

仅处理启用、未软删除且删除时间为空的用户。[用户模型](../src/models/schema/user.ts#L30)中的事业部类型、状态、事业部 ID、代理商和员工 ID 均须为 0，另排除 `partner_id`、`adminid` 非零的归属不明记录。不可编辑、已删除或不存在的用户返回 404。

1. GET 编辑表单在可重复读的只读事务内复查会话和权限。响应 `data.action` 为 `user/user/<uid>`，`method` 为 `PUT`。隐藏规则 `version` 是绑定管理员、UID、当前行版本和昵称的签名。文本规则 `nickname` 预填当前可显示昵称。历史空值、超长、控制字符、尖括号、首尾空白以及带邮箱标志或累计 7 个以上数字的旧昵称保持空白。调用端必须输入新值才能提交空白表单。
2. 按规则的 `field` 和 `value` 生成对象，提交 `version` 与 `nickname`。[签入的前端 JS](../audit/level-author-source-binding-20261026.json#L25) 中 `view/admin/src/api/user.js` 第 677–682 行的 `putUserApi(data)` 通过 `data.uid` 组装 URL，再把整个对象提交。兼容该调用时可附加与路径完全相同的整数或规范十进制字符串 `uid`，仍按路径选择唯一用户。PUT 接收至多 1024 字节的 UTF-8 JSON，拒绝重名、额外字段、空昵称、首尾空白、控制字符、双向重排标记和尖括号。无手机号、账号、凭据、实名证件、头像、余额、等级、状态、标签或分组的修改路径。错误输入返回 400。
3. [服务](../src/services/admin/AdminLegacyUserProfileService.ts)在管理员写事务内核权，锁定原 UID 及归属一致的记录，先校验版本。同值不写且不记重复审计。成功沿用 `data: null` 和“修改成功”。原版本跨用户、跨管理员、已失效或在其他写入后重放均返回 409，须重新读取表单。
4. 变更仅更新 `nickname`，并写入同事务的 `system_log.type=user_nickname`。审计只保存操作者、模板路径、动作时间、目标 UID 摘要等元数据。数据库端计算除昵称之外各列的摘要，在审计写入后先执行延迟约束触发器，再复核原归属、昵称、摘要、审计回执和管理员权限。其他列被改写会回滚并返回 409。审计写入或回读失败回滚并返回 500，锁冲突及语句超时沿用 409 和 503。非昵称列的校验摘要、昵称原文、联系方式和扩展资料均不写入审计动作。

[合成 HTTP 回归](../test/admin-legacy-user-profile-http.test.ts)核对表单提交和现有详情回读、仅昵称 UPDATE 的受限角色、动态撤权、账户归属、同值免写、跨用户和跨管理员版本、原始输入、触发器篡改、审计失败与事务回滚。

## 自定义单选资料

[第 2320 和 2322 行](../audit/legacy-route-authority.json#L13633)将 GET 和 POST `/adminapi/user/user/extend_info/:id` 分别绑定到 extendInfoForm 和 saveExtendForm。旧管理端 [user.js 第 723 行](../audit/admin-profile-source-binding-20261025.json)将用户编号放入路径请求补充信息。受限的表单借用[客户资料合同](customer-profile-contract.md)中已验证的自定义单选下标和同名字段更新规则。旧后台可编辑字段全集、原表单结构和原始授权均未完全确认。

- 两种方法均限普通平台用户，目标范围与上文昵称编辑一致。平台非超级管理员必须有 user.manage 和独立的 user_profile_choices.manage。数字菜单不自动授予。GET 和 HEAD 验证只读快照，POST 通过管理员写入屏障。禁止缓存及查询参数。
- [服务](../src/services/admin/AdminLegacyUserChoices.ts)选取全局最高 sort、id 的 user_extend_info 和 level_extend_info。最多 64 项。只开放 use 和 user_show 同时开启、无映射、非必填、没有用于等级激活的自定义 radio。只显示通过文本检查的名称和选项，不发送模板提示、用户原文、联系方式、证件、地址、映射资料或等级值。文本检查不能代替模板发布前的业务审核。没有符合条件的项目时返回 404。历史名称重复、映射变化、已保存选项与模板顺序不符或下标损坏均拒绝。
- 表单返回相对 action、POST 方法、隐藏 version 和按模板位置生成的 choice_N 控件。提交不超过 4096 字节的 JSON 对象，字段名与规则完全一致。值为从字符串 0 开始的选项下标。未填可保留，已选项不可清空。客户端不传字段名映射、历史数据或任意资料对象。
- 对操作者、目标、行版本、资料和两个模板签发 HMAC。保存时按用户、模板顺序锁定，旧版返回 409。在 PostgreSQL 内按历史位置更新 value 或追加新项目，保留所有无关对象、顺序和高精度数值。只写 user.extend_info，最多 128 项及 32768 字节。相同值不新增日志。修改后回查记录、其他列摘要、模板、角色、会话及同事务审计。审计只含目标摘要，不保存选项值。任一环节失败整体回滚。
- [合成 HTTP 回归](../test/admin-legacy-user-choices-http.test.ts)用客户本人资料服务复读选项，覆盖权限组合、跨账号、无效模板和历史、超容量、数字精度、登录身份、审计丢失及后置篡改。未放开文本、必填、标准映射字段或客户等级激活编辑。
