# 管理端城市、上传偏好与分类读取

登记依据为 `audit/legacy-route-authority.json` 中的四个 Admin 条目。读取限 `/adminapi`，GET 和 HEAD 使用同一管理员权限，成功和拒绝均禁止缓存。管理权限继承同模块查看权限。沿用既有数字菜单规则，单独的 `city`、上传方式和用户标签分类详情菜单不授予新权限，附件分类沿用 `attachment.view`。不改变管理页面的现代请求或授权。

| 路径 | Admin 行号与权限 | 输入和返回 |
| --- | --- | --- |
| `/city` | 103，`config.view` | 可选 `pid`，省略或 0 取根目录。按 ID 升序返回直接子地区数组。 |
| `/file/get/way_data` | 688，`attachment.view` | 无参数。返回当前管理员的 `is_way`、图片上限 `upload_file_size_max`（KiB）、`upload_type`、`storage_type` 和公开的绑定名称 `binding`。 |
| `/file/category/:id` | 694，`attachment.view` | 可选 `file_type` 为 1 或 2，必须与记录一致。返回一个 `{id,pid,name,title,type,relation_id,file_type}`。 |
| `/user/user_label_cate/:id` | 2334，`label.view` | 无查询参数。返回一个 `{id,pid,name,sort,isShow}`，保留可维护的隐藏分类。 |

## 来源与范围

- Admin 和 Supplier 第 47 行均指向 `Common/city`。按 `SupplierController.city` 和 `SupplierCompatibilityService.cityChildren` 的 `pid` 及返回字段，在 `AdminLegacyGeographicDefinitionService` 已校验的 `city_area` 即时子项上补 `name`。每项提供 `id,value,pid,level,label,name,parent_name`，有下级时附带懒加载标记。层级、父链、重复子项和 1000 项上限与 `/setting/city/list/:parent_id` 共用。未访问物流树、门店、地址、地图或缓存刷新服务。
- 上传偏好采用 Admin 与 Supplier 对应目标 `SystemAttachment/getAdminsData`、`AttachmentController.supplierUploadWayData` 和 `uploadType` 的字段。读取本人的 `system_admin.is_way`，0 本地、1 网络、2 扫码。使用当前 `AttachmentService.MAX_IMAGE_BYTES` 和 `R2_IMAGE_TYPE`，不读取对象、存储密钥或其他账号。返回的偏好不表示外部导入或扫码流程已开通。
- 两个分类详情采用资源路由和已提交目录的单项字段，未验证旧 PHP 逐字节响应。附件以 `view/admin-ts/src/api/attachment.ts`、`adminAttachmentScope()`、`AdminAttachmentCategoryEditFormService` 为依据。仅开放 `type=1,relation_id=0`，有上级时必须是同文件类型的平台根分类。用户标签分类取自 `view/common/labelAuthor.ts`、`AdminUserLabelAuthorService`、`docs/php-ts-user-label-author-20261026.md`。仅开放 `type=relation_id=owner_id=group=0`，上级须同属平台用户标签目录。只投影必要字段，排除企业微信映射、同步状态和其他标签。保留 `create`、`all`、编辑表单和 PUT、DELETE 原处理器。
- 商品标签分类 `GET /product/label_cate/:id` 仍未接入。`docs/admin-product-label-catalog-20261013.md` 和 `docs/parallel-product-catalog-migration-20261013.md` 明确记载未证实的加密基类继承行为，已有 `/:id/edit` 和列表不足以确认该目标。继续保留其拒绝断言。

## 失败和验证

拒绝额外参数、重复参数、非法编码、正文、路径替换和超出正整数范围的 ID。读取在有超时限制的只读可重复读事务中复核活跃管理员、凭据及角色。无权为业务状态 400011，参数或地区层级错误为 400，记录缺失或不属平台为 404，异常分类关系或非法上传偏好为 409。读取不会写回默认值。

`test/admin-legacy-directory-http.test.ts` 通过隔离 PGlite、合成账号和实际 JWT，覆盖四个入口的权限、数据库投影、外域隔离、撤权、异常值和无副作用。地区、提货开关和退款原因的旧缺席守卫改验准确的权限与行为，保留未开放写操作及相邻路径的拒绝断言。托管 PG16 守卫仅更新断言，未在本地执行。

## 保存当前管理员的上传偏好

[旧路由清单](../audit/legacy-route-authority.json)的 Admin 第 690 行对应 `GET /adminapi/file/set/way_data/:is_way` 和 `SystemAttachment/setAdminsData`。目标仅限已验证的平台管理员本人。选项来源见[账号字段](../src/models/schema/admin.ts)和上方已验证的读取。无旧成功正文快照，兼容响应采用 `保存成功` 和上述 `GET /file/get/way_data` 同一投影。供应商、顾客入口保持原状。

- 使用 `attachment.manage`。路径最后一段只能为字面量 `0`、`1`、`2`。调用端必须使用同源后台 Bearer 和 `X-Admin-Confirmed: upload-way:1`（末位换成路径值）。拒绝 HEAD、预取、导航、跨站、冲突令牌、正文、查询串、编码别名及不支持的操作 ID 或版本声明。所有响应禁止缓存。
- [实现](../src/services/admin/AdminLegacyDirectoryService.ts)在管理员权限写事务中锁定授权源并复核账号、密码版本、角色和有效期。仅更新本人的 `is_way`，不切换存储或请求网络，不创建上传会话。已是目标值时返回现值且不重复写审计。历史偏好超出枚举时返回 409。变更后记录 `system_log`、复核权限和回读值，失败一并回滚。
- [合成 HTTP 测试](../test/admin-legacy-upload-way-http.test.ts)使用本地隔离数据库，覆盖三种选择、按人隔离、菜单、确认头、身份及撤权、异常历史值、审计和回读失败。

## 移动图片分类表单

[归档的管理路由](../audit/bargain-records-source-binding-20261027.json)第 664 行的注释和 real_name 均指向移动图片分类表单，对应[路由清单](../audit/legacy-route-authority.json#L6946)的 GET `/adminapi/file/file/move`。[附件客户端](../../view/admin-ts/src/api/attachment.ts#L115)按升序提交 1 至 50 项图片编号和目标 pid，[现有控制器](../src/controllers/system/AttachmentController.ts#L186)也接受 images。未取得旧页面 GET 请求或表单原样，以下是按这些调用证据提供的兼容合同。

- 仅平台管理员，需 attachment.manage。数字 GET 菜单只能推导 attachment.view。GET 与 HEAD 禁止缓存和正文。查询使用 ids 或 images，传逗号分隔的 1 至 50 个不重复正整数，如 `?ids=2,1`。拒绝租户覆盖、额外参数、重复键和前导零。
- [只读服务](../src/services/admin/AdminLegacyAttachmentMoveForm.ts)在同一快照复核当前会话、权限、平台图库和图片分类。只读 type=1、relation_id=0、module_type=1 的图片。任一图片不可见，整批按未找到处理。只列平台图片分类，最多一万项，原分类、父级或名称异常时整单拒绝。不会读取文件对象或输出路径、令牌等元数据。
- 返回 title、method、action 和 rules。隐藏字段 ids 已排序；目标 pid 的选项含未分类 0 和当前两层目录，初始 -1 强制先选目标。显式提交至 PUT `/adminapi/file/file/do_move`，例如 `{"ids":[1,2],"pid":11}`。[现有写入事务](../src/services/system/AttachmentService.ts#L1048)重新检查选中项和源、目标分类。表单不锁定资源，不承诺阻止期间其他有效移动。
- [合成 HTTP 验证](../test/admin-legacy-attachment-move-form-http.test.ts)覆盖两种输入、权限变化、混合选择、坏目录和目标消失，按表单实际 action 与 method 提交并核对仅选中项变更。
