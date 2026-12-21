# CinaShop PHP → TypeScript 迁移复审

2026-12-20，洛杉矶时间。审计对象为 [GitHub main 的 943540b8](https://github.com/cinagroup/cinashop/commit/943540b8ac8d39703b0274c6508954e6437deffc)，包含 [D336 合并](https://github.com/cinagroup/cinashop/commit/11b92426f2024a43755cfe591e9acc03b2f10bdb)。本地工作区另列。[逐项证据与复算结果](php-ts-reaudit-20261220.json)包含 47 条静态差额、9 条额外的菜单问题、16 条退役记录和本次验证摘要。

**主线已覆盖大部分旧 HTTP 路由，尚不足以通过整体迁移验收。** 排除正式退役项后，1,841 / 1,888 条通过仓库的静态可执行判定，覆盖率 **97.5%**。在本地装配应用后，又有 **9 条**旧菜单路由的处理函数为空。扣除它们，具备可调用处理函数的静态候选降至 **1,832 / 1,888（97.0%）**。两项指标都不能表示业务完成率。

建议暂缓整体切流。最先要处理菜单注册、企微页面请求与实际路由不一致，以及同一提交的[迁移检查失败](https://github.com/cinagroup/cinashop/actions/runs/50745026430)。旧链接、定时任务、支付退款和 ERP 还需按实际业务流程验收。

## 进度及分母

| 代码版本 | 静态可执行 | 已注册但脚本排除 | 未注册且未退役 | 排除退役后的覆盖率 |
| --- | ---: | ---: | ---: | ---: |
| D336 起点 `ed9f1272`，按现行脚本重算 | 1,139 | 25 | 724 | 60.3% |
| 本地提交 `4e599caa` | 1,554 | 25 | 309 | 82.3% |
| 本地含未提交改动 | 1,560 | 25 | 303 | 82.6% |
| GitHub 主线 `943540b8` | **1,841** | **25** | **22** | **97.5%** |

本地 `main` 比主线落后 534 个提交。两份提交之间净增 **287** 条，其中后台 269、供应商 16、商城 2。工作区额外接入的 6 条海报操作在主线均已注册，不能再加一次。主线与本地含改动版本相差 281 条。此次未合并或重置本地代码。

| 接口域 | PHP | TS 已匹配旧路由 | 静态可执行 | 已注册但脚本排除 | 未注册且未退役 | 退役 | 有效覆盖率 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 商城 API | 457 | 456 | 450 | 6 | 0 | 1 | 98.7% |
| 管理后台 | 1,153 | 1,135 | 1,120 | 15 | 18 | 0 | 97.1% |
| 供应商 | 182 | 166 | 166 | 0 | 4 | 12 | 97.6% |
| 客服 | 63 | 60 | 60 | 0 | 0 | 3 | 100% |
| 对外 API | 41 | 41 | 41 | 0 | 0 | 0 | 100% |
| ERP | 8 | 8 | 4 | 4 | 0 | 0 | 50% |
| **合计** | **1,904** | **1,866** | **1,841** | **25** | **22** | **16** | **97.5%** |

[审计器](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/scripts/route-parity-audit.ts#L454-L485)按请求方法和规范化路径去重，展开资源路由，排除通配兜底。以全部 1,904 条计算，注册匹配率为 98.0%，静态可执行率为 96.7%。总计 38 条未匹配，其中 16 条有[退役决定及替代说明](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/audit/legacy-route-decisions.json)。TS 的额外接口不进入分子。安装、升级及站点回退所在的 [zroute.php](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/route/zroute.php) 不在这六组 API 内。

### 历史数字为何不同

[续作台账](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/docs/legacy-api-continuation-20261211.md#L5-L19)按当时不扫描 ERP 的口径记为 1,837 条可执行、21 条不可用、30 条待补。逐项比较，差异恰好是八条 ERP。[现行脚本](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/scripts/route-parity-audit.ts#L91-L97)纳入全部八条，再用[固定列表](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/scripts/route-parity-audit.ts#L281-L288)排除其中四条。因此待补从 30 调为 22，排除从 21 调为 25，可执行增加 4。这四条属于统计口径变化。按相同口径计算，D336 净增 702 条，分别来自后台 671 条、供应商 27 条、商城 4 条。

[根清单](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/MIGRATION_CHECKLIST.md)和[根审计](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/MIGRATION_AUDIT.md)的最后提交均在 10 月 30 日。根清单中有 259 行已勾选、159 行未勾选。父子任务、旧批次、上线验收和不适用项混排，不能据此估算整体完成率。

## 47 条静态差额的处理建议

| 类别 | 数量 | 复核结果及下一步 |
| --- | ---: | --- |
| 后台商业授权、版权和服务商交易 | 11 | [Common](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/app/controller/admin/Common.php#L51-L125)中有 5 个直接声明，另 6 个在该类和直接父类未找到同名声明。先核实服务商身份、站点授权、订单归属、实际请求与回执。现有申请解析器不足以开放写入。 |
| 供应商收银与测试地址 | 4 | [`offline_scan`、`scan_list`](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/route/supplier.php#L388-L390)及 [`code`、`index`](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/route/supplier.php#L27-L28) 指向的两个控制器文件在固定 PHP 树中均缺失。收银需明确商户范围，两个测试地址需查真实调用方。 |
| PHP 空动作 | 7 | 后台 [`Test/index`](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/app/controller/admin/Test.php#L28-L37) 只有注释，六个设置资源的 [`SystemGroupData/read`](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/app/controller/admin/v1/system/config/SystemGroupData.php#L152-L155) 为空。核对客户端后决定是否退役，本次仍保留在 22 条待补内。 |
| 企微远端操作 | 15 | 朋友圈 2、客户 3、群及成员同步 2、自动拉群 3、欢迎语 3、群发模板 2。旧地址仍由 [`remoteWriteUnavailable`](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/api/v1/AdminEnterpriseWechatController.ts#L50-L58) 返回业务码 501。需逐项验证真实企业归属、权限、投递及重试。 |
| 旧验证码和管理员退款 | 6 | [验证码 3 条](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/api/v1/LoginController.ts#L259-L268) 返回业务码 410，引导使用 Turnstile。[旧退款写入 3 条](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/api/v1/AdminRefundOperationController.ts#L20-L25) 在鉴权后返回 HTTP 410。先验证替代流程、拆单与历史回执，再决定兼容策略。 |
| ERP 审计器固定排除 | 4 | [商品导入](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/erp/ErpController.ts#L37-L47)有带参预览及确认逻辑，发货有履约路径，取消及退仓保留人工核对和资金边界。用真实渠道验证成功、重复、冲突与未决状态，再更新分类。 |

前三组共 22 条，其中 15 条涉及第三方授权、交易或缺失的 PHP 控制器。后三组共 25 条，包含明确关闭、限制执行和审计器固定排除的情形。这 47 条只描述静态报告中的差额。下列兼容问题也存在于已计入覆盖的部分。

## 运行时抽查

### P0　后台菜单路由的处理函数为空

直接从 [`createApp()`](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/app.ts#L19-L23) 装配 Hono，逐条比对六组路由。对 1,904 条旧记录各取一个完整路径，1,866 条的首个匹配同一 HTTP 方法的具体路由符合预期，另 38 条无对应模板。对 19 条末尾参数可选的记录再测短路径，其中 16 条匹配、2 条协议路径未匹配、1 条已退役。动态参数使用 `123`，`ANY` 只抽查 POST。匹配阶段未执行所有请求的鉴权和业务逻辑。

[后台菜单的 11 条路由](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/routes/adminapi.ts#L1921-L1931)虽然有路径记录，最后一个处理函数都是 `undefined`。其中 9 条在 PHP 范围内，涉及 `ruleList`、菜单列表、创建表单、编辑表单、详情、创建、显示状态、修改和删除。另外两条是新服务的目录、回执。在独立环境分别用 esbuild 0.28.2 对 `src/app.ts` 做压缩和非压缩构建，不注入任何测试替身。初次使用 Hono 4.13.13，复测使用主线锁定的 4.13.18，四次都复现这 11 项。另一个 `/api/admin` 前缀下的对应处理函数均可调用。这是本地装配证据，未对已部署的 Worker 实例发起请求。

问题与模块加载顺序有关。应用先加载 [v1 路由](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/routes/v1/index.ts#L100)，它引入[菜单控制器](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/api/v1/AdminPlatformMenuController.ts#L5-L20)，[菜单服务](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/admin/AdminPlatformMenuService.ts#L12-L25)又导入后台路由读取目录。后台路由此时取用了控制器里尚未初始化的函数。建议在路由装配结束后注入目录读取函数，并从实际应用入口运行回归测试，逐条断言最后一个处理函数可调用。对 `/adminapi` 和 `/api/admin` 两个前缀分别检查。现有[菜单专项测试](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/admin-platform-menu-author.test.ts#L7-L22)先导入服务再自行挂载路由，加载顺序与应用入口不同。

可在独立 Vitest 文件复现空处理函数。只导入应用入口，避免提前加载菜单服务。

```ts
import { expect, it } from "vitest"
import { createApp } from "@/app"

it("checks every handler in the assembled application", () => {
  const unbound = createApp().routes
    .filter(route => typeof route.handler !== "function")
    .map(route => `${route.method} ${route.path}`)
  expect(unbound).toEqual([])
})
```

**按本次本地装配结果再扣这 9 条，剩 1,832 / 1,888 条（97.0%）同时满足静态可执行和末位处理函数可调用。** 静态差额 47 条与这 9 条不重叠。下文的两条短路径问题是同一操作的不同参数形式，未再从分母中增减。

### P1　企微页面请求与 Worker 注册不一致

[动作列表页面](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/admin-ts/src/pages/operations/EnterpriseWechat.vue#L675-L691)调用[独立请求封装](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/admin-ts/src/api/contactActionRead.ts#L33-L55)。应用实际装配后，`GET /adminapi/work/contact_action/scoped-list?page=1&limit=20`、`GET /adminapi/work/contact_action/123/decision-context` 和 `GET /adminapi/work/contact_action/reservation` 都没有对应处理链。三次匿名请求均落入[后台兜底](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/routes/adminapi.ts#L2556-L2559)，HTTP 200、业务码 **501**。[候选绑定函数](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/api/v1/ContactActionObservedBinding.ts#L16-L19)已存在，主应用未调用。

[欢迎语列表](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/admin-ts/src/api/welcomeScopedList.ts#L82-L85)请求的 `/adminapi/work/welcome/list` 在主应用命中[详情模板 `:id`](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/routes/adminapi.ts#L554-L559)。[详情处理器](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/api/v1/AdminWelcomeReadController.ts#L13-L18)拒绝分页查询参数。后台严格扫描只检查特定调用写法，漏掉了这里的独立客户端。这些路径不在 47 条旧 API 差额内。应先对齐已开放的读取范围和 UI，再按企业归属、权限及回执条件逐项验收候选写入。

### P1　协议短路径和响应格式

[PHP 路由](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/route/api.php#L77-L78) 允许省略协议类型，[控制器](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/app/controller/api/v1/PublicController.php#L614-L633) 默认取 1。[静态审计器](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/scripts/route-parity-audit.ts#L103-L111) 的第二次替换会抹掉参数可选标记，因此 [TS 只注册带参数的路径](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/routes/v1/index.ts#L246-L247) 也能得分。在隔离存储下实际发起请求，`GET /api/user_agreement` 和 `GET /api/agreement` 均返回 HTTP 200、业务码 **404**。给两条路径追加 `/1`，以及分别使用 `/user`、`/2`，均返回业务码 200。三个旧验证码入口均返回 HTTP 200、业务码 410。仅检查 HTTP 状态会漏掉这些差异。

[旧 PC 登录](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/view/PC/pages/login.vue#L194) 和 [UniApp](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/view/uniapp/api/user.js#L681-L700) 的已查调用显式传参，未证明它们在该处受阻。补短路径时，[通用协议服务](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/user/PublicAgreementService.ts#L20-L35)也要处理默认值。另一个差异是 [TS 用户协议](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/api/v1/PublicController.ts#L85-L100) 返回 `content,type`，PHP 返回 `content,uid,name,avatar`。应先查调用方实际需要哪些字段，再决定是否保留个人信息。

两项写入说明了静态分类的边界。

- [公众号会员卡写入](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/api/v1/AdminWechatCardSaveController.ts#L8-L15)缺少授权配置时返回业务码 501。
- [供应商发票处理](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/controllers/supplier/SupplierInvoiceProcessController.ts#L10-L21)在有权限的调用方只给编号且无请求体时返回业务码 501，要求完整版本和操作号。

## 客户端与旧链接

路径复核使用新前端的 Vue Router 路由记录和内存历史，替换页面组件后执行 `resolve`。这能核对匹配结果，未运行完整登录、页面渲染或线上网关重写。旧地址失效时，新入口仍可能提供对应的业务功能。

| 客户端 | 本次验证 | 需要跟进 |
| --- | --- | --- |
| 后台 | [严格 API 扫描](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/scripts/admin-frontend-api-audit.ts)在 API 模块和页面脚本中识别 985 处 `request.get/post/put/delete/patch` 调用，1,023 个路径变体全部有注册，未解析项为 0。[页面扫描](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/scripts/admin-frontend-parity-audit.ts)识别旧、新业务路由记录 274、139 条。旧记录中 260 条以 `/admin/` 开头，取其中 198 条无动态参数路径，38 条直接匹配或命中别名，8 条命中跳转，**152 条命中 [404 兜底](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/admin-ts/src/router/index.ts#L992-L1001)**。 | 旧 `/admin/order/list`、`/admin/pages/diy` 等需要显式映射或说明弃用。新订单页在 `/order`。页面存在合并和拆分，不能用 139 除以 274 估算业务进度。 |
| PC | 按旧 Nuxt 目录推导，30 个页面文件对应 29 个不同地址样本。合并 `user.vue` 与 `user/index.vue`，商品 ID 取 42。7 个能匹配，**22 个命中[跳回首页的兜底](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/pc-ts/src/router/index.ts#L14-L59)**。 | 旧[商品详情](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/view/PC/pages/goods_detail/_id/index.vue#L466)、[购物车和确认订单](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/view/PC/pages/shoppingCart.vue#L188)相关的 `/goods_detail/42`、`/shoppingCart`、`/order_confirm?cartId=1` 均回首页。新路径为 `/goods/42`、`/cart`、`/checkout`。先核对商品、购物车和订单参数语义再加跳转。 |
| 供应商 | [旧清单](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/audit/supplier-frontend-parity.json)去重后有 19 个业务页面，[当前旧路径白名单](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/supplier-ts/src/router.ts#L28-L68)有 13 个。 | 其余 6 个涉及配货单、账单、转账申请、编辑商品、小票打印和小票配置。白名单仅接受指定格式，需另测带查询参数和权限不足场景。 |
| 客服 | [路由](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/kefu-ts/src/router/index.ts#L7-L16)保留移动列表、聊天别名和 PC 列表跳转。 | 还要验证不同角色的登录、连接恢复、会话转接和文件消息。 |

### UniApp

对 [PHP 清单](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/view/uniapp/pages.json)、[当前清单](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/uniapp-ts/src/pages.json)、[客户端规则](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/uniapp-ts/src/config/navigation.ts)与[服务端规则](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/content/FabRouteRegistry.ts)独立复算。主应用 151 条旧路径，TS 注册 181 条，均有对应页面文件。两端注册集合和规则相同，规则目标均已注册。下表优先计入同路径注册，每条旧路径只计一次。

| 旧路径去向 | 数量 |
| --- | ---: |
| TS 注册了相同路径 | 57 |
| 仅有候选替代规则 | 53 |
| 仅有部分替代规则 | 35 |
| 既无同路径也无通用规则 | 6 |
| 合计 | 151 |

116 条规则中，73 条标为候选覆盖、43 条标为部分替代，其中 28 条也存在同名页面。无通用规则的 6 条里，旧订单核销还有[专门解析器](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/common/customerWorkRoute.ts#L107-L117)，无参数时转到 `/pages/operator/writeoff`。另外 5 条在空查询下没有目标，涉及注销、支付宝唤起、外部网页、收银和组合支付。比如[账号注销](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/docs/account-cancellation-boundary.md#L1-L8)已有受限自助入口。支付类跳转还需校验来源和订单归属，不能仅按路径替换。

用固定 PHP 清单重跑 `uniapp-frontend-parity-audit.ts --merged-work-branches-followup` 失败。[10 月旧缺口清单](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/audit/uniapp-frontend-parity-merged-work-branches-20261015.json#L102)与[现有规则](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/uniapp-ts/src/config/navigation.ts#L308)同时包含 `/pages/annex/record_list/index`，触发[台账重复断言](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/scripts/uniapp-frontend-parity-audit.ts#L144-L155)。此错误发生在拼接台账时，两份页面清单本身均无重复。仓库内 [UniApp 历史清单测试](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/uniapp-frontend-parity.test.ts)的 20 项断言通过，其验证范围与该命令不同。

## 定时任务与数据库

**企微渠道码换班仍缺少闭环。** 旧版 [SystemTimer](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/app/listener/system/timer/SystemTimer.php#L152-L156) 会调用[渠道码服务](https://github.com/cinagroup/cinashop-php/blob/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5/app/services/work/WorkChannelCodeServices.php#L342-L366)，按班次重新计算启用中的轮值成员并更新二维码。TS [创建流程](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/docs/admin-legacy-work-directory.md#L35-L50) 能按当班成员创建，[修改和删除](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/admin/AdminLegacyWorkChannelWrite.ts#L37-L86)只允许本地改名及归档满足条件的未启用记录。核对 [Worker 调度](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/index.ts#L912-L974)、[维护任务](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/order/ScheduledMaintenanceService.ts#L49-L64)和[企微接口调用](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/work/EnterpriseWechatProviderClient.ts#L540-L550)，未找到按班次持续更新远端接待成员的调用链。验收应覆盖跨班次、无人当班、远端超时和重试。

[旧任务目录](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/system/LegacyRuntimeCatalogService.ts#L43-L90)列出 18 项，映射中 3 项独立实现、2 项部分实现，另 13 项[默认标为未迁移](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/system/LegacyRuntimeCatalogService.ts#L335)。其中 `reminder_unverified_remind` 在[当前调度服务](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/services/order/ScheduledMaintenanceService.ts#L225-L226)已有执行分支。应逐项对照调度入口、队列消费者和实际副作用，无法从目录直接推断缺了 13 项。

D336 起点至本次主线，`workers-ts/src/migrations` 新增 25 个文件、改动 1 个。独立安装脚本仍需核对目标库和角色权限。比如[供应商足迹 0210](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/docs/supplier-api-remaining-evidence.md#L226)缺表返回 503，[普通等级任务 0211](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/docs/admin-ordinary-level-task-evidence.md#L45)缺表影响读写，[企微渠道码建表](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/src/migrations/adminWorkChannelCreate.ts#L1-L4)需单独安装。隔离 PostgreSQL 测试通过无法证明这些脚本及授权已在目标环境生效。

## 同一提交的交付检查

[GitHub Actions 运行 50745026430](https://github.com/cinagroup/cinashop/actions/runs/50745026430) 包含 23 个任务，11 个通过、12 个失败。[Worker 汇总检查](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156591844564)和[UniApp 汇总检查](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156591839415)都计入了失败数。下表分开记录直接失败点，避免把汇总失败重复算作故障。

| 检查 | 核对结果 | 优先处理 |
| --- | --- | --- |
| Worker 单测 [1/2](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906116)、[2/2](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906034) | 两个分片都在取固定 PHP 提交时收到 `not our ref 8ed2a5b1…`，未进入完整单测。 | 恢复 CI 对原提交或经过同等校验的归档的访问，保留固定树与文件摘要校验。 |
| [Worker 类型](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906220) | 8 个错误，均位于 [`welcomePendingStore.ts`](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/admin-ts/src/utils/welcomePendingStore.ts#L53-L73)，涉及 IndexedDB 和 Web Locks。 | [HTTP 测试](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/admin-welcome-detail-http.test.ts#L7) 导入前端协议，协议又引入浏览器存储。拆分公共协议与浏览器适配层，复跑两套 TypeScript 检查。 |
| [企微迁移测试](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588905827) | 907 通过、3 失败、1 跳过。三项都在同一列表测试，日志指向 [auth 替身](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/admin-ts/migration-test/enterprise-wechat-load-state.test.ts#L13) 缺 `getAdminSession`。 | 补齐会话替身，复核列表筛选、过期会话和切换后的迟到响应。 |
| [Admin 构建任务](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906095) | [旧异常页测试](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/view/admin-ts/scripts/exception-page-runtime.test.cjs#L47) 校验 `stores/auth.ts` 固定字节失败。期望摘要与登录验证码改动前的对象一致，实际摘要与本次主线一致。 | 显式还原历史输入并单测现有登录行为。该断言本身不能证明登录或构建产物有故障。 |
| [PC](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906204)、[客服](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906424)、[UniApp](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906268) | 前两者均停在依赖审计，日志标记 Vite 的 `GHSA-p4f5-76q4-ffq7`。UniApp 在 D3 检查遇到未登记的 `glob` 公告 1251594。 | 核对锁文件和受影响范围，处理后重跑构建全链。 |
| [Gitleaks](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906176) | 扫描当前及历史提交共报告 16 条命中，尚未逐项定性。 | 在受限环境逐项复核并处置，避免在报告中记录敏感值。 |
| [Worker 原生编译器诊断](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906157) | 验证两套候选配置的步骤退出码 1，日志未列出具体诊断项。 | 从同次运行保留的诊断产物核对原因，单独跟踪。 |

已通过的独立任务包括 [PostgreSQL 16 迁移目录](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906236)、[workerd 运行时](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906334)、[供应商构建](https://github.com/cinagroup/cinashop/actions/runs/50745026430/job/156588906136)和[秒杀二维码投递 PG16 专项](https://github.com/cinagroup/cinashop/actions/runs/50745026390)。这些通过项的范围有限。

### 本地定向复跑

在固定主线的 `workers-ts/test` 选取 **28 个文件、433 个用例**，结果为 **427 通过、4 失败、2 跳过**。路由核对与 D336 增量分派断言通过。ERP 路由、授权和商品导入共 167 项通过，退款创建及操作共 70 项通过，[两个要求独立 PostgreSQL 16 连接的退款并发用例](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/admin-refund-creation-http.test.ts#L321-L342)因未设置本地测试库而跳过。支付回调、账号注销、供应商发票及顾客、等级任务、渠道码、Turnstile 和调度专项的此次选取用例均通过。

首轮使用现有依赖，其中 Hono 4.13.13、ws 8.21.0 早于主线锁定的 4.13.18、8.23.0。用匹配主线锁文件的依赖单独复跑 3 个有失败的文件、旧接口分派测试及临时装配探针，复现全部 4 项失败，路由匹配、无处理函数的记录、企微路径、协议与验证码响应、UniApp 清单结果均与首轮一致。重跑及临时探针不计入上述 433 个用例。

| 失败位置 | 发现 |
| --- | --- |
| [后台页面清单](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/admin-frontend-inventory.test.ts#L111-L114)，1 项 | 仓库[当前清单](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/audit/admin-frontend-inventory-current.json)记录 116 条页面路由，本次识别 139 条。差 23 条，包括异常页与通配页。 |
| [后台 API 复算](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/admin-frontend-api-audit.test.ts#L232-L234)和[来源比对](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/admin-frontend-api-audit.test.ts#L421-L435)，2 项 | 历史输入还原在[输入文件清单校验](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/helpers/membershipLiveAuditHistory.ts#L116-L124)遇到文件集差异，另一项在 `src/routes/index.ts` 的摘要比对失败。直接读取[已存 API 快照](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/audit/admin-frontend-api-contracts.json)为 867 个变体，当前扫描为 1,023 个。不能由此判定 ERP 接口本身故障。 |
| [企微页面约束](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/test/enterprise-wechat-migration.test.ts#L152-L169)，1 项 | 断言仍查找旧 `get("/work/contact_action"` 调用片段。前端已换用按权限范围读取的客户端，主应用缺少该列表处理链。只改断言会漏掉前述 501。 |

## 验收顺序

1. **先修复后台菜单装配和企微读路径。** 消除菜单服务对路由对象的循环依赖，验证两套前缀。对企微按权限范围读取的列表、详情和预留查询补齐从实际页面到 Worker 的集成测试。未获授权的远端写入保持关闭。
2. **恢复同一提交的整套验证。** 先处理 PHP 来源、Worker 类型与企微测试，再处理前端历史断言、依赖和扫描命中。两个 Worker 分片实际执行后，保留通过、失败和跳过的独立数量。
3. **处理旧客户端兼容问题。** 优先回归两条协议的省略参数请求、旧 PC 链接及订单参数。对有意停用的操作逐条确认替代入口、调用方升级和退役依据。给 ERP、定时任务和 UniApp 建立可从当前代码重算的清单，保留旧快照。
4. **按业务结果验收。** 在隔离的目标角色及渠道环境，验证支付回调、退款、企微换班及 ERP 的成功、撤权、超时、重复与部分失败。以订单、资金、库存和第三方回执为准。完成这些核对后再作切流判断。

## 复核边界

- 用本地 Git 对象还原独立的 [PHP 8ed2a5b1](https://github.com/cinagroup/cinashop-php/commit/8ed2a5b139f9170dd11b0dff91803f2fd59e40a5)，经 [`verify-legacy-php-input.ts`](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/scripts/verify-legacy-php-input.ts) 完整校验，14,664 个文件、313,865,557 字节、26 份路由依据及安装 SQL 均匹配。没有执行旧 PHP 代码。主线从固定提交导出到独立目录，先使用本地已有依赖，再按锁文件复核关键结果。所有 Vitest 检查均串行、单 worker。
- 在 `workers-ts` 中设置 `CINASHOP_PHP_ROOT` 指向该 PHP 副本，用 `node --import tsx scripts/route-parity-audit.ts`、`node --import tsx scripts/admin-frontend-api-audit.ts --strict` 和 `node --import tsx scripts/admin-frontend-parity-audit.ts` 复算。D336 起点用主线扫描器重算，本地与主线扫描器的 SHA-256 摘要相同。临时 Hono 探针仅在副本运行，协议请求使用空查询结果与示例缓存。
- 未执行完整本地测试矩阵、真实浏览器或真机全流程、生产数据库检查、第三方实单操作或部署。按项目[新系统数据范围](https://github.com/cinagroup/cinashop/blob/943540b8ac8d39703b0274c6508954e6437deffc/workers-ts/audit/data-migration-scope.json#L1-L8)，本次不把历史 MySQL 业务数据搬迁列为阻塞项。
