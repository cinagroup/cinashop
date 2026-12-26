# CinaShop 分层域名发布记录

2026 年 12 月 25 日（太平洋时间），CinaShop 的各端统一使用 `shop.cinaseek.si` 下的独立域名。前一次发布见[多语言和外观版本](20261225-cinashop-web.md)。

| 入口 | 正式地址 | 保留的入口 |
| --- | --- | --- |
| PC 商城 | [shop.cinaseek.si](https://shop.cinaseek.si/) | [shop.cinaseek.ai](https://shop.cinaseek.ai/) · [PC Pages](https://cinashop-pc.pages.dev/) |
| 海内产品和服务目录 | [shop.cinaseek.si/hainei/](https://shop.cinaseek.si/hainei/) | [shop.cinaseek.ai/hainei/](https://shop.cinaseek.ai/hainei/) |
| 手机商城 H5 | [m.shop.cinaseek.si](https://m.shop.cinaseek.si/) | [shop-h5.cinaseek.si](https://shop-h5.cinaseek.si/) · [H5 Pages](https://cinashop-h5.pages.dev/) |
| 管理后台 | [admin.shop.cinaseek.si](https://admin.shop.cinaseek.si/login) | [shop-admin.cinaseek.si](https://shop-admin.cinaseek.si/login) · [管理 Pages](https://cinashop-admin.pages.dev/login) |
| 供应商中心 | [supplier.shop.cinaseek.si](https://supplier.shop.cinaseek.si/login) | [shop-supplier.cinaseek.si](https://shop-supplier.cinaseek.si/login) · [供应商 Pages](https://cinashop-supplier.pages.dev/login) |
| 客服工作台 | [kefu.shop.cinaseek.si](https://kefu.shop.cinaseek.si/login) | [shop-kefu.cinaseek.si](https://shop-kefu.cinaseek.si/login) · [客服 Pages](https://cinashop-kefu.pages.dev/login) |
| 业务 API 健康检查 | [api.shop.cinaseek.si/health](https://api.shop.cinaseek.si/health) | [Workers 原地址](https://cinashop-api.cinagroup.workers.dev/health) |

本次在 Cloudflare Workers Custom Domains 中逐一绑定五个新主机，没有升级套餐或购买证书。复核时，五个主机均通过 TLS 证书校验，证书由 Google Trust Services 签发。各主机的明文 HTTP 读取请求均返回 308 并指向原路径的 HTTPS 地址。

## 登录与外部链接

- 旧入口继续在原域名提供服务。登录状态、语言和外观偏好按浏览器来源存储，切换到新地址时可能需要重新登录或选择偏好。
- PC 和客服新生成的登录二维码指向 `https://m.shop.cinaseek.si/#/pages/auth/scanLogin`。客服日常登录走 `/login`，专用的 `/service-login` 仍需管理端签发的有效链接。
- 五端继续走同源代理，Pages Functions 及 PC Worker 的默认目标改为 `https://api.shop.cinaseek.si`。独立的管理、客服、供应商和商城入口不共享会话。转发层仅重写通过同源检查的来源头，保留既有 API 登录与跨域访问策略。
- 原生 App 和小程序的[请求配置](../../view/uniapp-ts/src/utils/request.ts)已使用新 API 地址。本次仅发布 Web 和域名配置。小程序发布前需确认微信平台的请求、上传、下载和 WebSocket 合法域名包含新主机。
- 未重发 API 业务代码，数据库和第三方平台配置保持原状。支付回跳保留 `shop.cinaseek.ai`、`cinashop-h5.pages.dev`，服务端生成的 H5 分享链接仍使用原 Pages 地址。第三方授权及支付回跳跨域时可能需要重新登录。

## 部署与回退

源代码和发布配置在本地分支 `codex/cinashop-web-20261225` 的 `35821a5f`。完整的 Pages 部署 ID、Worker 版本、绑定及验证数据见[上线清单](20261225-cinashop-domains.json)。

1. [API Worker](../../workers-ts/wrangler.toml) 的 HTTPS 域名直接绑定现有 `cinashop-api`。保留 `workers_dev = true`。首次上线单独增加域名绑定，无需替换生产脚本或密钥。
2. [域名 Worker 配置](../../view/domains/wrangler.toml)和[转发规则](../../view/domains/frontends.mjs)由 `cinashop-frontends-si` 承载。四对新旧域名分别使用同一 Pages 生产项目。API 的明文 HTTP 只允许将 GET 或 HEAD 重定向到 HTTPS。原 `.ai` 首页路由保持不变。
3. 五个生产站点从各自的 `view/*-ts` 目录发布到原 Pages 项目的 `main` 生产分支，并保留 `functions/`。PC 的同一份构建还需发布到 [cinashop-shop-si](../../view/pc-ts/wrangler.si.toml)。H5 只上传 `dist/build/h5`。
4. 回退时先按清单恢复对应 Pages 和 PC Worker 旧版本，保留新旧入口，避免已发出的二维码或缓存页面失效。需要完全撤回分层域名时，等客户端停止使用新地址，再解除 API 新域名绑定，恢复上一版前端域名代码与路由配置。仅回滚 Worker 代码不会自动恢复域名和路由。全程保留旧域名、原 API 地址和原 `.ai` 路由。

## 验收

在保留五端构建目录的发布快照中运行 `node workers-ts/audit/probe-full-test-redeploy.mjs`，检查新旧域名入口脚本的 SHA-256、HTTPS 跳转、API 健康状态、跨域预检、匿名访问和支付返回页的安全跳转。浏览器使用无登录态会话，未进行真实扣款、微信授权或登录后的业务写入。

- 线上 78 项只读检查通过，覆盖 15 个前端地址、新旧 API 及同源限制。首次请求 H5 Pages 旧地址时连接中断，随后完整重跑通过。
- Chrome 在 12 个入口逐项验证三语、三种外观模式、系统主题切换和刷新后保留偏好。检查范围包含手机扫码确认页，未使用真实登录凭据。
- 三个 PC 地址的 24 份目录资源校验通过，PC 与客服的六个登录入口使用新扫码地址。客服的三个域名均拒绝未登录的 WebSocket 连接。
- 本地完成域名及代理 17 项、PC 551 项、供应商 85 项、API 110 项检查。移动端首次大批量测试中途终止，补全测试用的路由表和偏好设置组件后，分批通过 447 项回归测试、3 项请求地址测试和 274 项平台相关测试。测试补充见 `42a76ce6`，线上源码版本仍为 `35821a5f`。
