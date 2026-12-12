# 管理员会话导航

[旧路由快照](../audit/legacy-route-authority.json)区分 SystemMenus/menus 与 Common/menusList。已接入前者。旧菜单客户端没有可复核的独立响应样本，返回内容采用[现有登录服务](../src/services/admin/AdminAuthService.ts)的 menus 数组，导航由[同一个菜单生成器](../src/services/admin/AdminPermissionService.ts)计算。未将另一个 Common 动作推断成相同的列表。

| 路径 | 行为 |
| --- | --- |
| GET `/adminapi/menus` | 只读取当前登录管理员的菜单。在只读事务内复核账号和角色，按最新权限生成可见菜单，包含已有下级管理员和角色入口。不返回完整系统菜单、权限树、其他管理员或凭据。角色没有可见页面时返回空数组。 |
| GET `/adminapi/logo` | 按[旧客户端无参请求](../test/fixtures/php-admin-source/src/api/common.js#L54)读取平台 logo 和 logo_square。使用[站点资产服务](../src/services/system/PublicBrandingService.ts)过滤不安全地址并签名私有附件。只读事务结束后使用公共配置读取与常规缓存回填。门店配置不会覆盖平台值。 |

两个入口均要求平台管理员身份，不要求控制台或系统管理权限。拒绝任何额外路径目标、查询字段及正文，成功和拒绝都禁止缓存。GET 和 HEAD 同权。管理端现有登录、退出和公开品牌读取调用未更改。见[隔离的 HTTP 回归](../test/admin-legacy-header-http.test.ts)。
