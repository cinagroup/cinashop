# 用户来源表头

[Admin 路由清单第 2201 行](../audit/legacy-route-authority.json#L13102)将 GET `/adminapi/user/user/type_header` 指向 user/type_header。现有[用户列表](../../view/admin-ts/src/pages/user/UserList.vue#L161)用 user_type 逐项请求，[来源标签](../../view/admin-ts/src/utils/userDirectoryFilters.ts#L20)给出顺序、值与名称。[商品表头](../src/services/admin/AdminProductCatalogReadService.ts#L302)有同类 list、type、name、count 格式。这里给出 TS 的兼容合同，未取得旧用户表头原始响应。

[来源统计](../src/services/admin/AdminUserListService.ts)与 GET `/adminapi/user/user` 共用输入校验和 SQL 条件。即使输入选中了一个来源，也返回全组数字。用户列表的 page、limit、user_type 仍校验，均不限制统计。data.list 中每项只有 type、name、count，依次为全部（空串）、微信公众号（wechat）、微信小程序（routine）、H5（h5）、PC（pc）和 APP（app）。空来源和导入的其他来源只计入全部。每个用户只计一次，停用账号默认参与，is_del 非零或 delete_time 非空的账号始终排除。

一条聚合查询计算六项。标签限平台关系，地区条件保持原有或逻辑，以 EXISTS 避免微信多行和标签重叠导致重复。时间按东八区解释，注册和访问统计沿用原目录严格开区间，visitno 只计严格早于起点或晚于终点的账号。搜索、等级、付费会员、消费次数、分组和推广员等条件均沿用列表。

[用户读取服务](../src/services/admin/AdminLegacyUserReadService.ts)在同一只读快照内复核 user.view 及会话，保留现有管理权继承和目录数字菜单权限。拒绝重复字段、非法编码、未知条件和带正文请求，响应禁止缓存。[隔离 HTTP 测试](../test/admin-legacy-user-source-header-http.test.ts)逐项对照目录 count，另验时间边界、同一用户多条微信档案、角色撤销、无外发和记录不变。没有启用用户同步、批处理或扩展资料读取。
