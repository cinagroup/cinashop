# 管理员会话导航

[旧路由快照](../audit/legacy-route-authority.json)区分 SystemMenus/menus 与 Common/menusList。已接入前者。旧菜单客户端没有可复核的独立响应样本，返回内容采用[现有登录服务](../src/services/admin/AdminAuthService.ts)的 menus 数组，导航由[同一个菜单生成器](../src/services/admin/AdminPermissionService.ts)计算。未将另一个 Common 动作推断成相同的列表。

| 路径 | 行为 |
| --- | --- |
| GET `/adminapi/menus` | 只读取当前登录管理员的菜单。在只读事务内复核账号和角色，按最新权限生成可见菜单，包含已有下级管理员和角色入口。不返回完整系统菜单、权限树、其他管理员或凭据。角色没有可见页面时返回空数组。 |
| GET `/adminapi/logo` | 按[旧客户端无参请求](../test/fixtures/php-admin-source/src/api/common.js#L54)读取平台 logo 和 logo_square。使用[站点资产服务](../src/services/system/PublicBrandingService.ts)过滤不安全地址并签名私有附件。只读事务结束后使用公共配置读取与常规缓存回填。门店配置不会覆盖平台值。 |

两个入口均要求平台管理员身份，不要求控制台或系统管理权限。拒绝任何额外路径目标、查询字段及正文，成功和拒绝都禁止缓存。GET 和 HEAD 同权。管理端现有登录、退出和公开品牌读取调用未更改。见[隔离的 HTTP 回归](../test/admin-legacy-header-http.test.ts)。

## 平台开关、版权展示及本人退出

| 路径 | 授权和返回 |
| --- | --- |
| GET `/adminapi/erp/config` | `config.view`。仅返回布尔值 `open_erp`，由[现有开关](../src/services/system/ErpCapabilityService.ts)解析。不读取 ERP 连接或状态凭据。 |
| GET `/adminapi/copyright` | `config.view`。只取公开展示配置 `copyright_context,copyright_image,image_site_url`。不写入授权或版权设置。 |
| GET `/adminapi/setting/admin/logout` | 有效平台会话本人。逐次校验唯一 Bearer 及 `X-Admin-Confirmed: logout-current-admin`，成功返回空数据及“退出成功”。 |

两项展示读取均拒绝正文和参数。GET 和 HEAD 先在只读事务内复核角色，再经应用连接读取普通配置及缓存，返回前复核会话时限。字段沿用 `/api/admin/erp/config` 与 `/api/get_copyright`，旧接口未取得逐字段响应样本。保留现有调用端和权限。

[退出操作](../src/controllers/api/v1/AdminLegacyLogoutController.ts)拒绝 HEAD、额外账号、跨站、预取及导航。只读事务内复核账号与密码版本，之后仅用鉴权层确定的会话键撤销本次登录。不修改密码、其他令牌或角色。未配置令牌存储返回不可用，令牌不存在、已失效或存储失败均不能返回退出成功。现行[管理端会话管理](../../view/admin-ts/src/stores/auth.ts)的本地退出流程未变。[合成退出测试](../test/admin-legacy-logout-http.test.ts)使用隔离账号和内存令牌，不操作真实登录。展示读取见[管理导航测试](../test/admin-legacy-header-http.test.ts)。
