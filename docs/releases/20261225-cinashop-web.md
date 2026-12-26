# CinaShop 前端生产域名和发布记录

> 本文保留首次发布时的地址和版本。当前正式域名、移动端 API 地址和回退步骤请查阅[分层域名发布记录](20261225-cinashop-domains.md)。

2026-12-25（太平洋时间）发布简体中文、繁體中文、English，以及浅色、深色和跟随系统。五个 Web 前端使用同一份 [语言和外观配置](../../view/common/presentation/README.md)。用户偏好和登录状态按浏览器来源保存，首次换域名访问时可能需要重新登录或设置。

## 生产入口

| 前端 | 对外地址 | 兼容地址 |
| --- | --- | --- |
| PC 商城 | [shop.cinaseek.si](https://shop.cinaseek.si/) | [shop.cinaseek.ai](https://shop.cinaseek.ai/) · [cinashop-pc.pages.dev](https://cinashop-pc.pages.dev/) |
| 海内产品和服务目录 | [shop.cinaseek.si/hainei/](https://shop.cinaseek.si/hainei/) | [shop.cinaseek.ai/hainei/](https://shop.cinaseek.ai/hainei/) |
| 移动商城 H5 | [shop-h5.cinaseek.si](https://shop-h5.cinaseek.si/) · [登录](https://shop-h5.cinaseek.si/#/pages/auth/login) | [cinashop-h5.pages.dev](https://cinashop-h5.pages.dev/) |
| 管理后台 | [shop-admin.cinaseek.si/login](https://shop-admin.cinaseek.si/login) | [cinashop-admin.pages.dev](https://cinashop-admin.pages.dev/login) |
| 供应商中心 | [shop-supplier.cinaseek.si/login](https://shop-supplier.cinaseek.si/login) | [cinashop-supplier.pages.dev](https://cinashop-supplier.pages.dev/login) |
| 客服工作台 | [shop-kefu.cinaseek.si/login](https://shop-kefu.cinaseek.si/login) | [cinashop-kefu.pages.dev](https://cinashop-kefu.pages.dev/login) |

平台客服的专用入口为同域的 `/service-login`，需从管理端选择客服并打开带有效签名的链接。日常访问请使用表中的普通登录页。

微信小程序和原生 App 直接请求 `https://cinashop-api.cinagroup.workers.dev`，共用 [移动端请求配置](../../view/uniapp-ts/src/utils/request.ts)。这两端需要平台分发，仓库 [manifest.json](../../view/uniapp-ts/src/manifest.json) 中的 AppID 为空。本次只发布 Web 产物。

## 托管与更新

- 前端源码快照为 `420cc0634e97301e9cb65fe54b65e7b88aef12ff`，源自 `201b7f28`。域名和 HTTPS 配置为 `ca4a19eb99a08127ac96f71998fc48a49493edc3`。两次提交保存在本地分支 `codex/cinashop-web-20261225`。未纳入独立开发中的 CinaSeek 账号绑定路由及后端修改。
- Cloudflare Pages 的 `cinashop-pc`、`cinashop-admin`、`cinashop-supplier`、`cinashop-kefu` 和 `cinashop-h5` 使用 `production/main`。从各自的 `view/*-ts` 目录发布，保留同级 `functions/`。前四项使用 `dist`，H5 使用 `view/uniapp-ts/dist/build/h5`。不向网站上传原生应用或小程序包。
- [PC 专用 Worker](../../view/pc-ts/wrangler.si.toml) 只负责 `shop.cinaseek.si`，使用相同的 PC 构建目录和接口处理函数。更新 PC 时需同时更新这个 Worker 与 PC Pages。
- [域名配置](../../view/domains/wrangler.toml) 与 [路由处理](../../view/domains/frontends.mjs) 由 `cinashop-frontends-si` 提供。四个新域名各自固定到对应的 Pages 生产站点，浏览器保留品牌地址。登录、业务请求及 WebSocket 使用同源路径。只有核对过的同源请求头会映射到相应的 Pages 来源，跨站写入会被拒绝。正常更新四个站点只需发布其 Pages 项目。
- `shop.cinaseek.ai` 保留原 Pages 域名。该区域会缓存根页面一小时，当前账号不能直接清缓存。为此仅将 `https://shop.cinaseek.ai/` 精确路由到生产站点的公开首页，要求浏览器重新验证。其他路径仍由原 Pages 处理。路由切换时曾短暂返回 HTTP 500，已改为手动处理上游重定向并在上游不可用时回退到原站。仍在浏览器本地缓存期内的旧页面可以强制刷新。
- 未重发业务 API，未迁移数据库，未改第三方登录、支付回跳和分享域名。PC 线下支付回跳仍指向 `shop.cinaseek.ai`，H5 回跳、默认扫码确认和原生分享仍使用 `cinashop-h5.pages.dev`。跨域回跳时浏览器不会共享本地会话。

## 验收与回滚

本次 20 项本地检查、41 项线上只读检查和 11 个 Chrome 入口验证全部通过。五个 Pages 项目使用相同源码版本，两个前端 Worker 均为单版本 100% 流量。11 个线上域名的入口 JavaScript 均与本地发布包一致。三个 PC 域名另核对了 24 份海内目录脚本、样式和数据文件。浏览器逐项验证了三种语言、三种显示模式、系统配色变化和刷新后保留设置。

使用 [只读检查脚本](../../workers-ts/audit/probe-full-test-redeploy.mjs) 时，在对应源码快照中保留五端生产构建目录，运行 `node workers-ts/audit/probe-full-test-redeploy.mjs`。脚本会比较入口 JavaScript 的 SHA-256，检查 HTTPS 跳转、公开数据、后台匿名拒绝和跨域策略。线上浏览器验证使用无登录态的新会话。实付、真实微信授权和登录后业务写入未执行。

逐站部署 ID、前一版本和验收结果见 [发布清单](20261225-cinashop-web.json)。需要回退某个站点时，在对应 Pages 项目恢复清单中的前一生产部署。PC 的独立 Worker 也要恢复到匹配的版本。品牌域名自动跟随对应的 Pages 生产别名。域名路由配置独立更新，停用时仅移除本次新增的四个自定义域名与精确首页路由，保留原有 PC 域名和业务 API。
