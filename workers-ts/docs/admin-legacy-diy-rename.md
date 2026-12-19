# 普通装修页重命名

[旧路由清单](../audit/legacy-route-authority.json#L6477)记录原第 536 行的 `POST /adminapi/diy/update/name/:id` 及目标 `v1.diy.Diy/updateName`。[现有页面编辑器](../../view/admin-ts/src/pages/content/DiseList.vue#L359)在只改名称时发送独立元数据补丁，保存接口仍为 `/dise/save`。本次为旧路径提供有版本保护的单字段更新，未更改现有编辑器，也没有认定历史客户端原本会携带版本。

## 请求与结果

使用 `dise.manage` 和当前登录的总平台管理员身份。数字菜单延续原 GET 查看、POST 管理的含义。普通装修查看、作者目录、关联商家或事业部账号不能使用。所有响应均为 `private, no-store`。

从[装修目录](admin-legacy-diy-selectors.md)读取目标的 `id` 与 `version`。只接受规范正整数路径编号及至多 4 KiB 的 UTF-8 JSON 对象。示例中的版本应原样替换为同一行的真实版本。

```json
{"name":"夏季选品","expected_version":"draft-v7"}
```

名称沿用[现有保存校验](../src/controllers/api/v1/AdminCrudController.ts#L2089)，去除首尾空白后非空且最多 255 个 UTF-8 字节。拒绝尖括号、控制字符和孤立代理项。禁止同名键、额外字段、查询参数及正文中的 ID。原版本必须是非空、无首尾空白和控制字符的字符串，最多 255 个码点。无版本的导入行本入口不写，调用端不能用空串猜测。

成功时 `data` 仅含 `id`、`version`、`update_time`。输入无效返回业务状态 400，找不到允许改名的目标统一为 404。版本冲突、原组件数据损坏或更新时间溢出返回 409，不含现有名称、版本或正文。数据库和审计失败回滚。

## 修改范围与重试

- 与[普通页面保存](../src/controllers/api/v1/AdminCrudController.ts#L2253)共用装修目录写锁，再锁定目标行。套用[页面默认保护](../src/controllers/api/v1/AdminCrudController.ts#L2154)，仅限非 1 号、未删、`is_diy=1`、类型 1 或 2、模板名严格为空且 `status=0` 的普通页面。编辑器[以 status 判定已发布](../../view/admin-ts/src/pages/content/DiseList.vue#L296)，`is_show` 属于页面外观，保持原值。
- 只接受不超过 2,000,000 字节的原始组件数组。拒绝重复字段和过深结构，调用原元数据保存校验，丢弃其规范化结果，保留已导入的 JSON 字节、标题、独立正文、素材引用和发布状态。
- [授权写事务](../src/services/admin/AdminAuthorityWriteService.ts)内核验实时角色与凭据，在目录锁和行锁下比较版本，并将旧版本写入更新条件。实际变化只更新 `name`、随机新版本与单调递增的秒级更新时间。权限、事业部与令牌时效在提交前复核。
- 每次实际修改写一条 `system_log.type=diy_rename`，记录操作者、固定路径、目标 ID、新版本与原版本摘要。日志不存名称、原标题、内容或原版本。检查延迟约束后回读审计、名称和新版本，并比对其余列的摘要，任一不符即回滚。
- 当前版本同名请求不写。携带旧版本重试时，只有同一操作者、同一目标和名称、与现版本匹配的同一原版本审计记录才能复用成功结果。其他旧版本均冲突。另一编辑器改动后必须重新读取。
- [页面链接目录](../src/services/content/PageNavigationService.ts#L159)直接取新名称。[既有导航项](../../view/admin-ts/src/utils/diyNavigationEditor.ts#L71)分别保存目标 ID 和选取时的文字，改名不改写其他页面的文案或链接。[前台版本响应](../src/controllers/api/v1/DiyHomeController.ts#L18)禁止缓存，[客户端加载器](../../view/uniapp-ts/src/utils/diy.ts#L232)先比较版本再复用缓存，重新装载时复核版本。显式 ID 的版本改变，页面正文和已启用首页选择保持原样。没有强制刷新已打开的页面或外部缓存。

## 相邻的删除和首页启用

[原第 532、534 行](../audit/legacy-route-authority.json#L6459)中的 `DELETE /adminapi/diy/del/:id` 仍待补，`PUT /adminapi/diy/set_status/:id` 已按[切换首页合同](admin-legacy-diy-home.md)接入。

- [通用删除](../src/controllers/api/v1/AdminCrudController.ts#L2329)只软删、停用并更新版本。前台[按 ID 取页面与版本](../src/services/content/DiyHomeCompatibilityService.ts#L402)并未按删除或启停标志剔除目标。现有组件可保留微页引用，未找到完整反查、替换或阻止孤立链接的合同。单独软删不能证明前台页面失效。
- 原路由标为“使用DIY模板”。第 105 批要求确认启用及前后两个页面的版本。前台首页按启用、类型 1、DIY 标志取一行，[导航读取](../src/services/product/PublicCatalogService.ts#L259)按未删和启用筛选并按 ID 倒序取一行，[另一页面读取](../src/services/content/V2PublicCompatibilityService.ts#L125)按 ID 正序选择。存在多个候选时拒绝切换。未改变这些读取与通用保存行为。

[合成专项](../test/admin-legacy-diy-rename-http.test.ts)使用隔离 PGlite、Hono、JWT 和真实角色解析，覆盖权限、目录取版本、前台读取、两次竞争提交、审计重放和触发器导致的回滚。竞争用例验证同一内存实例中的两个请求结果，不代表原生 PostgreSQL 多连接锁验收。
