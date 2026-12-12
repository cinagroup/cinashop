# 平台供应商目录建档和编辑表单

[旧资源清单](../audit/legacy-route-authority.json)第 2397 行为 `SystemSupplier` 注册建档与编辑两个 GET。[签入的旧调用端](../test/fixtures/php-admin-source/src/api/supplier.js#L22)确认供应商主键及 POST、PUT 保存目标。未发现原动态表单的逐字段响应样本。这里依据[现行目录页](../../view/admin-ts/src/pages/supplier/SupplierDirectory.vue#L55)、[表单校验与写入参数](../../view/admin-ts/src/api/supplierDirectory.ts#L29)以及[目录合同](admin-supplier-directory-application-agreement-contract.md)提供可提交的 `title,action,method,rules`，前端仍可用原详情与保存接口。

| GET 路径 | 保存方式 | 初始值 |
| --- | --- | --- |
| `/adminapi/supplier/supplier/create` | `POST supplier/supplier` | 16 个可编辑字段。字符串为空，区域和排序为 0，默认关闭 |
| `/adminapi/supplier/supplier/:id/edit` | `PUT supplier/supplier/:id` | 同一批字段及隐藏的 `expected_revision`、`expected_account` |

两条仅允平台管理员的 `supplier_directory.manage`，HEAD 同权。数字页面 1458 和仅指向 GET URL 的数字菜单不能取得管理权，既有显式管理授权延续原规则。静态 create 注册在通用详情参数之前，未在移动别名下注册。拒绝查询参数、请求体、非规范 ID 和非法编码。禁止缓存，使用独立的可重复读只读事务，查询前后复核会话与角色。

[实现](../src/services/admin/AdminLegacySupplierDirectoryForm.ts)调用[目录详情](../src/services/admin/AdminSupplierDirectoryService.ts)核对未删供应商及对应 `admin_type=4` 主账号。停用供应商可编辑。编辑时仅提供名称、联系人、电话、邮箱、地区、地址、备注、登录用户名、排序和显示状态等建档字段。密码和确认密码始终为空，不回传哈希、银行账号或授权令牌。新建要求两次输入一致，密码须符合现有 12 至 72 字符且 UTF-8 不超过 72 字节的限制，编辑两项同时留空保留密码。以现有写端作为最终校验，原账号或修订值冲突返回 409。

`regions` 给出 `GET supplier/supplier/cities?pid=` 和从省、市、区到街道的顺序。初始选项直接取[现有地区服务](../src/services/system/PublicLocationStoreService.ts#L283)当前各级子项，每级上限 1000，未选择的父级不预加载。变更上级后清空下级，按父 ID 懒加载，并按现有页面规则拼接可编辑的地址。根目录为空返回 503，已保存的非零地区不在当前父级下返回 409，不静默改选。

[隔离 HTTP 测试](../test/admin-supplier-directory-form-http.test.ts)检查目录详情和地区选项一致性、原始权限与撤销、主账号错属、无读取副作用，并用合成管理员按描述提交到实际 POST 和 PUT。覆盖密码保留、修订冲突和目录审计，不调用外部系统或代登录。
