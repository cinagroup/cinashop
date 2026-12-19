# 后台赠送普通会员等级

## 依据与边界

[路由清单第 2203、2205 行](../audit/legacy-route-authority.json#L13110)分别指定 `give_level` 和 `save_give_level`。[已签入的前端 JS](../audit/level-author-source-binding-20261026.json#L25)中 `view/admin/src/api/user.js` 第 234–243 行把 `giveLevelApi(id)` 的参数称为会员 ID。第 594–603 行另有赠送会员时长的调用。这里的路径 ID 取用户 UID，表单选项取普通等级定义 ID。

普通等级采用[移动管理端类型 1 的用户与等级参数](../src/services/admin/AdminMobileUserService.ts#L156)、[等级选择目录](../src/services/admin/AdminMobileUserService.ts#L500)和[单用户等级事务](../src/services/user/MobileUserManagementCore.ts#L41)。旧 JS 没有逐字段保存样本。此次采用当前可验证的 `level` 字段、服务端签名和现有动态表单格式，收紧到不会减少现有权益的普通等级升级。未新增批量、补发或回溯入口。

## 请求与响应

- GET `/adminapi/user/give_level/:id` 返回 `data.title`、`method=PUT`、相对动作 `user/save_give_level/<uid>` 和 `rules`。隐藏规则 `version` 保存小写十六进制签名。选择规则 `level` 初值为空，选项只给出可赠送等级的 ID 和名称，按级别、ID 升序。无候选返回 404，不默认选择第一项。HEAD 同样验权，无正文。
- PUT `/adminapi/user/save_give_level/:id` 仅接受 `version` 和所选 `level`。UTF-8 JSON 对象最多 1024 字节，禁止重复字段。路径 UID 为 1 到 2147483647 的规范十进制正整数，正文等级 ID 可用该范围的整数或规范十进制字符串。不接受查询参数、额外用户编号、时间、经验值、价格、折扣、支付或奖励参数。成功返回 `data=null`、`msg=赠送成功`。
- 两条入口均不缓存。需要平台管理员的 `user.manage` 和 `level.manage`，应用原有角色继承。事业部管理员、单独的用户管理、普通等级查看、分销等级或付费会员权限均不足以赠送。用户菜单不新增权限。

## 资格、事务与回读

[服务](../src/services/admin/AdminLegacyUserLevelGrantService.ts)仅处理启用、未删除、已激活且无付费会员标记或付费时长的普通平台用户。事业部、代理、员工、合作方或管理员归属不清的用户不进入候选范围。现有等级事务会设置 `level_status=1`，故只处理原本已为 1 的记录，避免绕过[会员激活及奖励链](../src/services/user/UserLevelService.ts#L424)。不会发放积分、余额、券或补写之前的激活记录。

[普通等级定义](../src/models/schema/user_level.ts#L18)须可见、未删除、归属平台、免费、金额为零、永久且无期限。级别及经验门槛须为正数，折扣介于 0 和 100。排除重名、同级别、重复经验门槛及含控制符、尖括号或超过 220 个 UTF-16 单位的名称，避免在现有等级记录的 255 字符备注中截断。目标的级别及门槛须高于当前等级，门槛不得低于用户已有经验。按[实际折扣读取](../src/services/user/UserLevelService.ts#L277)将 0 视为原价，目标实付比例不得上升。

未取得等级的用户须无取得记录。已有等级时要求唯一相符的活动记录，历史记录须为已停用且软删的更低级别。核对归属、有效期、级别、折扣和记录唯一性。旧记录的整数折扣沿用核心服务的四舍五入，用户实际价格仍读取定义中的十进制折扣。历史指向失效、付费、限时或非平台定义及重复或不一致的记录均拒绝操作。不会把先前取得的等级重新激活。等级目录和该用户的历史各限 5000 条，超出拒绝输出局部结论。

表单在只读、可重复读快照内复核资格。签名绑定操作者、用户状态、目录、历史及行版本。提交时重新核权，在管理员写事务内先保护目录和历史表，再以 NOWAIT 锁定用户及该用户已有的等级历史行。历史表没有 UID、等级 ID 联合唯一约束，保存期间需要防止并发插入。事务只调用普通等级分支，执行 `SET CONSTRAINTS ALL IMMEDIATE` 让延迟约束触发器先执行。随后核对用户等级、经验及其余列摘要，核对每一条旧记录的留存、唯一新记录、目录和审计回读，再次复核权限及会话。审计使用 `system_log.type=user_level_grant`，动作只记录用户编号摘要和原、目标等级 ID。原始用户行、扩展资料、昵称和历史备注不进入表单或日志。

无效输入或非候选等级返回 400，用户不可用返回 404，版本过期、历史冲突和锁冲突返回 409。成功后的旧签名重发会因版本变化拒绝，重新获取的候选也不包含已得等级。超时或容量超限返回 503，审计写入或回读失败返回 500，失败回滚。[专项合成 HTTP 测试](../test/admin-legacy-user-level-grant-http.test.ts)覆盖真实表单到事务、用户端折扣回读、二次升级、角色组合、越权、重放、历史冲突和即时与延迟触发器造成的失败。并发提交两个同版本请求用于核对仅有一个选择生效。内存 PostgreSQL 夹具只有单一连接，不能证明原生 PG16 的跨会话锁调度。

## 清除普通会员等级

清单第 2211 行 DELETE `/adminapi/user/del_level/:id` 按 UID 清除普通等级。[已签入的 UserLevelServices.php](../audit/level-author-source-binding-20261026.json#L43) 第 75 至 92 行的 `delUserLevel` 将该用户等级记录置为 `is_del=1,status=0`，将其经验账单置为 `status=-1`。存档未证实原控制器如何同步账户、页面怎样确认或完整成功响应。以下是迁移后的调用约定。

1. 普通平台管理员须有 `user.manage`、`level.manage` 和直接授予的 `user_level_remove.manage`。数字菜单不授予清除权。调用 `GET /adminapi/user/give_level/:id?action=remove` 读取用户编号、当前等级编号、有效等级数、经验、有效经验账单数、提交路径、方法和版本。无参数的原赠送表单不变。
2. 核对后向上述 DELETE 路径发无正文、无查询的请求，将版本用双引号包裹放入 `If-Match`，以独立 UUID v4 作为 `Idempotency-Key`。版本绑定管理员、会话、用户、等级目录、历史及全部经验账单。成功返回 `uid,cleared,replayed`。同一会话凭原请求重试时仅在回执和清除后的状态仍匹配时重放。输入错误返回 400，用户不符合条件或无等级返回 404，版本、历史、账单或回执冲突返回 409。
3. [服务](../src/services/admin/AdminLegacyUserLevelRemoval.ts)只处理已激活、无付费权益的普通账户，拒绝重复、归属不明和待处理的经验记录。目录、个人等级历史和个人经验账单各最多 5000 行，超限拒绝。写事务用 NOWAIT 保护等级目录，对 `user_level` 和 `user_bill` 取表级 SHARE ROW EXCLUSIVE 锁，防止核对时插入新行。这会与其他用户的并发写入冲突。锁定用户及关联记录后重验版本，停用全部有效等级并使有效经验账单失效。保留账单原额、事件键、非经验记录及已失效历史。审计只写回执摘要和操作元数据。立即执行延迟约束，再回读核对并复核权限，异常整体回滚。

[同类账户清除](../src/services/out/OutUserService.ts#L519)提供了等级和经验归零的依据。本入口保留 `level_status=1`，因为[激活流程](../src/services/user/UserLevelService.ts#L453)会向未激活用户发放余额、积分和优惠券。清除等级不能重新开放领取。经验明细只读取有效账单。以后重新达到门槛时，[订单奖励](../src/services/order/OrderRewardService.ts#L547)可重新启用历史等级，不恢复旧经验账单。该流程可能同时保留多个等级，折扣取整也与手工赠送不同。

[合成 HTTP 测试](../test/admin-legacy-user-level-removal-http.test.ts)调用实际订单奖励函数构造多等级，验证全部清除、赠送校验不变、越权、过期确认、重试、账单及账户异常回滚。另由用户端服务读取本人和他人的经验账单，确认无法重复激活。模拟增加新经验后重新检测等级，核对只有达标等级恢复，旧清除回执不能覆盖新等级。PGlite 不证明原生 PG16 下的多连接互斥或结算计价锁。

## 相邻动作

第 2207、2209 行见[赠送会员时长](admin-legacy-membership-duration.md)。普通等级定义详情、快速编辑及其余七项任务见[任务证据复核](admin-ordinary-level-task-evidence.md)。
