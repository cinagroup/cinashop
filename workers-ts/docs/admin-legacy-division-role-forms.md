# 事业部、代理商和员工编辑表单

旧清单的三条 GET 使用正 int32 用户 UID，对应当前[事业部页面](../../view/admin-ts/src/pages/agent/DivisionManagement.vue#L90)的已有角色编辑。按[编辑加载与保存](../../view/admin-ts/src/pages/agent/DivisionManagement.vue#L163)及[后台 API](../../view/admin-ts/src/api/division.ts#L69)生成能提交给现有写端的 `{title,action,method,rules}`。未找到这三条旧页面的逐字段响应样本。只适配编辑已分配角色，不将 UID 0 解释成新建或通用用户选择器。

| 清单原行与路径 | POST action | 可编辑字段 |
| --- | --- | --- |
| [309 · /adminapi/agent/division/form/:uid](../audit/legacy-route-authority.json#L5398) | `agent/division/save` | 事业部名称、比例、到期时间和状态 |
| [311 · /adminapi/agent/division_agent/form/:uid](../audit/legacy-route-authority.json#L5416) | `agent/division_agent/save` | 当前事业部固定，允许编辑代理商名称、比例、到期时间和状态 |
| [313 · /adminapi/agent/division_staff/form/:uid](../audit/legacy-route-authority.json#L5434) | `agent/division_staff/save` | 本部代理商、比例和状态，到期时间由代理商决定 |

表单只用于平台管理员，要求 `division.manage`。GET 和 HEAD 同权，单有旧数字菜单的 GET 路径不会把查看权提升为管理权。表单禁止缓存，不接受查询、正文、编码或非规范 UID。未新增移动端别名。管理权和事业部范围在[只读快照](../src/services/division/AdminDivisionRoleRead.ts)中复核。非超级管理员仅能操作自己当前绑定的事业部，未绑定返回 404。角色不存在、类型错误、停用或删除的用户、异常归属及跨部访问统一返回 404。角色自身的事业部状态开关可编辑，它不同于用户账号是否有效。

隐藏主键 `uid` 随表单提交。名称 `division_name` 限 32 字，`division_percent` 为 0 至 100 的整数，`division_status` 为 0 或 1。到期字段 `division_end_time` 对应北京时间的日期，空串表示长期。不存在的公历日期或超出非负 int32 秒数的值拒绝提交。历史时间未落在当天最后一秒时保留精确 Unix 秒数，避免编辑名称时意外延长有效期。代理商的 `division_id` 只列当前所属事业部。员工的 `agent_id` 只列同一事业部的有效代理商，不回退到用户昵称或个人信息。当前上级缺失、停用、归属矛盾时不返回可误提交的表单。超过 1000 个候选时拒绝，避免截断后提交错误的上级。

## 事业部账号保护

三张表单均不含用户手机号、邀请码、账号、角色授权、密码、口令摘要或其他用户资料。编辑事业部前，按保存端相同顺序选择首个未删除、平台类型且无外部关联的事业部管理员。复核账号启用状态、超级管理员保护与原角色可委派性。关联授权超出范围、格式错误、包含无法识别的规则时拒绝回显账号信息。匹配失败时，不改选后续账号。缺少关联可管理账号时不提供事业部编辑表单。这条只编辑事业部资料的提交只同步管理员显示名，保留登录名、手机号、身份、角色和密码。新增管理员及修改登录信息继续由现有管理页的显式操作负责。

[桌面与移动端原详情](../src/controllers/api/v1/AdminDivisionController.ts#L102)仍使用原有 `division.view` 权限。返回的 `role` 仅含 UID、事业部关系、名称、比例、到期时间和状态。查看者的 `admin` 为 null。具有事业部管理权、可编辑关联账号的操作者，才可获得当前桌面编辑器实际读取的 `admin.account,admin.phone,admin.roles`。不返回登录凭证，也不把同事业部的供应商或外部关系账号当作平台账号。

## 原归属与提交校验

[保存端](../src/services/division/DivisionManagementService.ts)使用实时角色、权限表屏障和用户行锁。修改角色前必须同时核对原所属事业部、目标事业部、原代理商和拟分配代理商，不能通过请求中的目标上级直接把其他事业部的代理商或员工调入。跨部变更没有下级关系和权限迁移合同，本批不开放直接跨部调动。对无角色但仍有归属残留的用户也拒绝直接重绑。原有空归属普通用户可继续经现有接口新建角色。审批代理商申请时同样在锁定申请人后核对[原角色归属](../src/services/division/AdminDivisionRoleScope.ts)。

保存时继承原比例、上级、期限、管理员角色和身份保护规则。员工比例允许等于上级。提交前执行延期约束，复核锁定的用户关系、实际管理员记录和操作者实时权限。权限变更、写入被忽略或角色被改到其他部门时整体回滚。表单没有独立版本号，对同一部门内的普通字段没有新增并发版本协议。

[合成 HTTP 回归](../test/admin-legacy-division-form-http.test.ts)覆盖真实旧表单提交、两条后台前缀的原接口、实际编译的桌面 `api/division.ts` 和 Axios 请求层、受保护登录列、跨部及审批旁路、原角色错配、撤权和延期篡改。使用隔离内存 PostgreSQL，不连接外部服务，不替代原生 PG16 多连接验证。

## 代理商申请审核表单

[清单原行 318 和 319](../audit/legacy-route-authority.json#L5479)分别给出 GET `/adminapi/agent/division/apply/examine/:id/:type` 和已有 POST `/adminapi/agent/division/apply/examine/save`。依据[现行页面](../../view/admin-ts/src/pages/agent/DivisionManagement.vue#L169)的 openReview 和 submitReview，id 为待审申请主键，type 为 1 通过或 0 拒绝。持久化拒绝状态为 2，不能用它充当请求参数。这里提供只读表单，未假定旧 GET 有直接审批权限。

- 仅允许 GET 和 HEAD，不接受查询、正文或编码的编号。两种方法都需要 division.manage，响应禁止缓存。重复读快照内复核管理员等级、事业部和会话。非超级管理员只能处理所绑定事业部的有效待审记录。无权跨部查看或处理已删除、已审核的申请。不返回联系人、电话、图片、邀请码、用户详情或账号。
- 表单返回隐藏的申请编号和决定类型。通过表单校验申请人、上级身份与启用状态、期限、角色归属和名称容量。比例上限为当前事业部比例，默认 0，状态默认启用，到期默认沿用上级期限，精确到秒的历史值保留。拒绝表单只需填写原因，不要求用户仍能转入。
- [HTTP 测试](../test/admin-legacy-division-form-http.test.ts)使用真实 POST 消费两份表单，验证持久化、比例越界、跨部拒绝、重复审批及权限变化。[保存事务](../src/services/division/DivisionManagementService.ts#L1006)继续执行归属、待审状态与角色校验。现行 POST 没有表单版本回执，未改变其保存合同。
