# 管理员会话导航

[旧路由快照](../audit/legacy-route-authority.json)区分 SystemMenus/menus 与 Common/menusList。前者返回菜单树，后者提供[本人菜单搜索](#本人菜单搜索与待办提醒)。旧菜单客户端没有可复核的独立响应样本，树形菜单采用[现有登录服务](../src/services/admin/AdminAuthService.ts)的 menus 数组，导航由[同一个菜单生成器](../src/services/admin/AdminPermissionService.ts)计算。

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

两项管理端展示读取均拒绝正文和参数。GET 和 HEAD 在只读事务内复核角色，返回前复核会话时限。ERP 开关仍用应用连接读取普通配置和缓存。版权展示拒绝身份选择头，在同一只读事务中读取平台配置。

### 版权展示字段

[管理端](../src/controllers/api/v1/AdminLegacyHeaderController.ts)和[商城端](../src/controllers/api/v1/PublicController.ts)曾直接返回三项通用配置的缓存值，可能展示旧文案或带凭据的地址。现在与[供应商](../src/controllers/supplier/SupplierCopyrightController.ts)和[平台设置](../src/controllers/api/v1/AdminCopyrightSettingsController.ts)共用[版权展示读取](../src/services/system/CopyrightDisplay.ts)，只取平台优先级最高的三项，不读取或回填通用缓存。正文仅返回纯文本，图片允许公开相对路径或 HTTPS 地址，站点地址仅返回 HTTPS 源。缺失或不符合条件的值返回空字符串，不回退到低优先级旧行。PC 页脚字段仍仅由设置页读取。

[合成回归](../test/admin-legacy-header-http.test.ts)分别请求 `/adminapi/copyright` 和 `/api/get_copyright`，核对缓存与数据库不一致、门店同名行、带令牌的图片、含账号的站点地址、HEAD 和配置只读性。展示字段沿用现有商城响应，旧后台调用未给出逐字段响应样本。保存和服务商授权另见[缺失合同](admin-pending-common-evidence.md#商业授权的查询和申请)。

[退出操作](../src/controllers/api/v1/AdminLegacyLogoutController.ts)拒绝 HEAD、额外账号、跨站、预取及导航。只读事务内复核账号与密码版本，之后仅用鉴权层确定的会话键撤销本次登录。不修改密码、其他令牌或角色。未配置令牌存储返回不可用，令牌不存在、已失效或存储失败均不能返回退出成功。现行[管理端会话管理](../../view/admin-ts/src/stores/auth.ts)的本地退出流程未变。[合成退出测试](../test/admin-legacy-logout-http.test.ts)使用隔离账号和内存令牌，不操作真实登录。展示读取见[管理导航测试](../test/admin-legacy-header-http.test.ts)。

## 本人菜单搜索与待办提醒

第六十三批接入旧后台两次无参读取。[旧管理端调用](../test/fixtures/php-admin-source/src/api/common.js#L44)确认消息提醒发无参数 GET。[旧路由清单](../audit/legacy-route-authority.json#L4417)第 73、99 行的 Common/jnotice 和 Common/menusList 与[供应商清单](../audit/legacy-route-authority.json#L14706)第 45、49 行的相应动作同名。平台旧页面的完整响应仍无样本。以下受限兼容采用已提交的 Common 返回字段和平台现行数据源，不要求管理端切换调用，不跨用供应商的权限或待办口径。

- GET `/adminapi/menusList` 按[同名搜索接口](../src/services/supplier/SupplierPermissionService.ts#L409)返回供本地搜索使用的扁平选项。仅展开[本人可见的登录菜单](../src/services/admin/AdminPermissionService.ts#L1819)，保留 id、pid、sort 和父子次序，把 name、path 映射为 menu_name、menu_path。type 为 0，unique_auth 取所属组查看权限，下级管理员与角色两个独立入口保留各自的查看权。分销员申请沿用分销父项权限。优惠券模板与发布共用路径，拼团商品与导出也共用路径，逐项绑定原权限，不按路径合并。编号仅供本次导航，不能用于设置角色。原登录响应和 GET `/adminapi/menus` 仍为原树形字段。
- GET `/adminapi/jnotice` 按[现行待办铃铛](../../view/admin-ts/src/layouts/AdminTodoBell.vue#L52)顺序生成待发货订单、库存预警、待回复评价、待审核提现提醒，分别按 order、product、reply、extract 的 view 权限过滤，保留管理权限继承。使用[现行计数查询](../src/services/admin/AdminNewPushService.ts#L30)的同一组条件。只对非零计数返回标题及平台页面链接。按[同名提醒接口](../src/services/supplier/SupplierCompatibilityService.ts#L207)沿用 type、icon、iconColor、read 和 time 的展示值。read 和 time 均为 0，表示无独立已读时间记录。没有读取或确认消息事件，不展示订单、申请人或评论内容。没有可见待办时返回空数组。现行 `/adminapi/new_push` 继续返回计数对象。

[处理器](../src/controllers/api/v1/AdminLegacyHeaderController.ts)仅接受本人平台会话，不接受事业部、代入其他主体、正文或查询参数。GET 和 HEAD 均校验。在同一限时只读快照复核管理员、密码、角色归属、有效权限和会话期限。账号或角色数据冲突、计数来源缺失时拒绝，禁止缓存。没有新增可分配的 URL 权限，数字菜单不能借这两个入口获得其他能力。[合成 HTTP 测试](../test/admin-legacy-navigation-search-notices-http.test.ts)对照菜单树和前端计数解码，覆盖同路径多授权、角色撤销、外部身份、只读、零记录和缺表。
