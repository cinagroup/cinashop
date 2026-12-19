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

[原第 532、534 行](../audit/legacy-route-authority.json#L6459)中的 `DELETE /adminapi/diy/del/:id` 已按[普通页面删除](#普通页面删除)接入，`PUT /adminapi/diy/set_status/:id` 已按[切换首页合同](admin-legacy-diy-home.md)接入。

- [通用删除](../src/controllers/api/v1/AdminCrudController.ts#L2329)只软删、停用并更新版本。第一百一十批同步修正[前台按 ID 取页面与版本](../src/services/content/DiyHomeCompatibilityService.ts#L402)仍展示已删除页面的问题。未删除的停用页继续支持显式编号读取。
- 原路由标为“使用DIY模板”。第 105 批要求确认启用及前后两个页面的版本。前台首页按启用、类型 1、DIY 标志取一行，[导航读取](../src/services/product/PublicCatalogService.ts#L259)按未删和启用筛选并按 ID 倒序取一行，[另一页面读取](../src/services/content/V2PublicCompatibilityService.ts#L125)按 ID 正序选择。存在多个候选时拒绝切换。切换接口未改变通用保存行为。

[合成专项](../test/admin-legacy-diy-rename-http.test.ts)使用隔离 PGlite、Hono、JWT 和真实角色解析，覆盖权限、目录取版本、前台读取、两次竞争提交、审计重放和触发器导致的回滚。竞争用例验证同一内存实例中的两个请求结果，不代表原生 PostgreSQL 多连接锁验收。

## 普通页面删除

[旧路由第 532 行](../audit/legacy-route-authority.json#L6460)确认 `DELETE /adminapi/diy/del/:id` 的目标是 `v1.diy.Diy/del`。[现行管理页](../../view/admin-ts/src/pages/content/DiseList.vue#L399)确认后按记录 ID 删除，期望空数据，继续使用现代入口。原 PHP 的完整校验和错误文案未确认。旧入口采用下列删除合同。

- [旧入口](../src/controllers/api/v1/AdminLegacyDiyDeleteController.ts)只接受正整数路径，不收查询、租户覆盖或正文。调用者从 `GET /adminapi/diy/get_list` 取版本，确认删除时在 `If-Match` 中回传双引号包围的版本。版本只含字母、数字、下划线或连字符，最长 255。原调用者须补传请求头。普通平台管理员须有 `dise.manage` 和独立的 `diy_delete.manage`，数字菜单不产生新授权。
- 只允许未启用、未删、`is_diy=1`、类型 1 或 2 且模板名严格为空的普通页。1 号、默认页、专用模板及范围外记录返回 404。锁定装修目录及页面链接表后检查版本和引用，冲突为 409。保留正文和素材，只修改删除标记、版本和更新时间。成功返回空数据，重复删除为 404。提交前验证审计、未改列摘要、引用、实时角色和会话，失败整体回滚。
- 检查其他未删页面的 `value` 和 `default_value` 中[微页选项卡](../../view/uniapp-ts/src/utils/diyCarouselConfig.ts#L7)、`/pages/diy/detail` 和旧 `/pages/annex/special/index` 的 ID 链接，也检查 `page_link` 的网址、参数及示例。每类最多 2048 行，组件原文合计最多 400 万字节。超限或结构化组件无法解析时拒绝操作。不能保证识别其他业务表、脚本拼接或外站保存的链接。不会自动改写引用。
- [前台读取器](../src/services/content/DiyHomeCompatibilityService.ts#L402)对已删页返回空数组和空版本，不以默认页代替。真正不存在的编号仍按旧规则回退到未删默认页。首页与版本选择也排除已删行。不会远程清除旧设备缓存或强制关闭已打开的页面。
- [合成 HTTP 测试](../test/admin-legacy-diy-delete-http.test.ts)覆盖真实 JWT、角色、目录取版、页面读取、链接阻止、越权拒绝、竞争请求和延迟触发器回滚。单实例 PGlite 测试不证明原生多连接调度。未删除真实页面。
