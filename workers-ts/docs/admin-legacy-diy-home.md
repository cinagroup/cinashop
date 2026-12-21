# 切换平台装修首页

[旧清单第 534 行](../audit/legacy-route-authority.json#L6469)对应 `PUT /adminapi/diy/set_status/:id`。已提交的[路由原文和来源检查](../test/legacy-api-continuation-ledger.test.ts)标为“使用DIY模板”。[现有编辑器](../../view/admin-ts/src/pages/content/DiseList.vue#L361)以 status=1 表示启用。没有原控制器请求与返回样本。以下是兼容入口的限定写入合同，未改动现有编辑器。

## 调用

平台管理员需要 `dise.manage` 和独立的 `diy_home.manage`，保留总管理员规则。数字菜单只能保留原有权限。关联商家、事业部不可切换。[装修目录](admin-legacy-diy-selectors.md)提供目标行和当前启用的类型 1 首页的 ID 与版本。目录最多显示 100 行，若未见当前行，不能据此断定站点没有首页。必要时通过已授权的原编辑器核对。响应禁止缓存。

使用正整数路径 ID，无查询串，正文为最多 4096 字节的 UTF-8 JSON，严格五个字段。每次新操作生成小写 UUIDv4，示例版本请替换为实际值。

```json
{"status":1,"expected_version":"draft-2","current_id":1,"current_version":"home-1","request_id":"f977cde4-e7b3-4ac8-8dfa-97241e8a0731"}
```

仅当确实没有启用行，current_id 和 current_version 才能取 0 和空串。两个 ID 不能相同。版本只允许 1 至 255 位字母、数字、下划线和连字符。不提供单独停用。返回 id、version、update_time、previous_id、previous_version、request_id、replayed。客户端可在同一登录期间原样重发请求，切换后任何一行被编辑或再次切换，旧请求均冲突。审计保存请求号、操作人、目标 ID 及绑定会话和前后状态的摘要，不写页面正文。

## 一致性与限制

- 与[通用保存](../src/controllers/api/v1/AdminCrudController.ts#L2253)共用装修目录写锁。按[V2 无名称读取](../src/services/content/V2PublicCompatibilityService.ts#L125)核对全部已启用类型 1 行。多行、有删除标记、非 DIY 或专用模板均拒绝。仅允许普通空模板名及精确的 default。默认模板可以重新选用，不删除或重命名。
- 目标必须已停用。页面正文沿用保存校验和 2 MB 限制，拒绝需要重新规范化的素材、重复键、未知组件、重复页脚、超过 200 个组件或没有可见正文组件的页面。校验组件名及显示标志不能保证每个组件的内容、商品和素材均可用，作者仍需预览。
- 同一事务内轮换两行版本并推进更新时间，只改状态、版本、时间。审计后重新检查权限、会话期限、行摘要和唯一首页。输入错误为 400，不可选目标为 404，版本、选择或内容冲突为 409。旧首页、目录和审计随失败一同回滚。
- [首页与版本](../src/services/content/DiyHomeCompatibilityService.ts#L402)、V2 和[导航](../src/services/product/PublicCatalogService.ts#L255)在本次提交后选中同一行。显式 ID 和按名称读取仍遵循原规则。此接口不强制刷新已打开的页面，不约束其他写入路径以后如何设置状态。

[HTTP 专项](../test/admin-legacy-diy-home-http.test.ts)使用隔离 PGlite、真实登录和权限服务、编辑器组件和三个读取服务，验证初次启用、切回、竞争请求、撤权及触发器回滚。单实例请求竞争没有覆盖原生 PostgreSQL 多连接调度。未对真实站点执行切换。
