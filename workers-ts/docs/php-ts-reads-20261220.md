# PHP 到 TypeScript 迁移跟进

2026-12-20，基于 `943540b8ac8d39703b0274c6508954e6437deffc` 的本地分支 `codex/php-ts-migration-d337`。本轮涉及菜单注册、企微只读查询、公开协议和审计回归。验证复用本机与锁文件匹配的依赖。未改动数据库结构、部署配置或线上权限。

## 覆盖范围

| 指标 | 复审基线 | 本轮本地验证 |
| --- | ---: | ---: |
| 扣除 16 条退役记录的 PHP 路由数 | 1,888 | 1,888 |
| 通过静态可执行判定 | 1,841 | 1,841 |
| 静态候选中匹配到可调用末位处理函数 | 1,832（97.0%） | 1,841（97.5%） |
| 已注册但静态排除 | 25 | 25 |
| 未注册且未退役 | 22 | 22 |

[菜单服务](../src/services/admin/AdminPlatformMenuService.ts)在读取目录或验证菜单操作时才载入后台路由，避免模块初始化时从尚未加载完成的控制器取值。[入口测试](../test/admin-platform-menu-assembly.test.ts)从 `createApp` 启动，对两个后台前缀逐个检查 11 个菜单处理函数的顺序和身份。其中 9 个操作进入 PHP 分母。新增企微专用路径与省略参数的协议路径均不增加旧操作计数。

在本地以 esbuild 打包应用入口，分别检查压缩和未压缩结果。两者的 8,417 个注册项均绑定函数（含中间件）。按 [PHP 清单](../audit/legacy-route-authority.json) 逐条构造路径，排除[静态检查](../scripts/route-parity-audit.ts)列出的未注册与不可用项。使用 Hono 匹配具体路径，忽略通配兜底，`ANY` 用 POST 探测。1,841 条的分布为商城 450、后台 1,120、供应商 166、客服 60、对外 41、ERP 4。这个步骤验证分派，不调用全部业务逻辑。

## 页面与接口

[企微只读路由](../src/routes/admin-work-reads.ts)挂载在 `/adminapi`，先于旧的 `/work/welcome/:id` 和通配兜底。以下均为 GET 请求。

| 相对路径 | 读取条件 | 数据库函数 |
| --- | --- | --- |
| `/work/contact_action/scoped-list` | `enterprise_wechat.view`，从服务端确定企业 | `wcb_action_list_v229` |
| `/work/contact_action/:id/decision-context` | `enterprise_wechat.manage`，携带列表返回的带引号上下文 | `wcb_action_context_v229` |
| `/work/contact_action/reservation` | `enterprise_wechat.manage`，限当前管理员和企业 | `wcb_action_discover_v231` |
| `/work/welcome/list` | `work_welcome_detail.view` 和 `enterprise_wechat.view`，先取欢迎语上下文 | `wcb_welcome_list_v224` |

12 月 21 日补查了[后台 Pages 转发](../../view/admin-ts/functions/adminapi/%5B%5Bpath%5D%5D.ts)。企微概览、页面目录、欢迎语和动作查询的指定 GET 与 HEAD 请求保留 `/adminapi` 前缀。来源校验在转发前执行。未将全局欢迎语、全局动作列表和处置写入加入转发清单。

[HTTP 回归](../test/admin-work-reads-http.test.ts)在隔离数据库中使用测试函数，验证认证、平台范围、上下文与返回结构。当前查询保持 `HOLD`，不注册新的预留写入、人工处置或主动发送。缺少函数或返回证据无效时拒绝查询，不切换到全局数据。欢迎语列表支持分页和重复的 `userids`，只支持 PHP 没有生效过滤规则的配置。需要执行 PCRE 的环境返回 503，时间筛选尚未开放。上线前仍需在目标 PostgreSQL 环境核实上述函数、执行权限、企业归属及并发锁行为。

[公开协议测试](../test/public-agreement.test.ts)验证 `/api/agreement` 和 `/api/user_agreement` 分别等价于对应的 `/1`。前者查协议表，后者走用户协议缓存并保留 TS 既有的 `content` 和 `type`。PHP 的 `uid`、`name` 和 `avatar` 未添加，仍需按调用方需求确认。

## 验证与证据

[当前后台清单](../audit/admin-frontend-inventory-current.json)含 139 条页面路由和 1 条布局记录，组件未解析数为 0。PHP 权威清单保持原样。后台静态扫描有 985 处调用、1,023 个路径变体，均能匹配。对于扫描未覆盖的调用，另外验证了动作接口的请求格式和欢迎语列表客户端的端到端读取。

[历史比对数据](../test/fixtures/php-ts-reads-predecessor-20261220.json)只供测试使用。先校验完整当前文件，再按字节还原并核对原记录。菜单数据库能力的旧版本来自两份独立的 10 月输入归档，均与[原审计](../audit/platform-menu-source-binding-20261025.json)的 42,154 字节和 SHA-256 一致。现有 45,057 字节的实现保留了后续收银员权限检查。历史复算还补录了会员卡保存客户端，保留当前 API 报告对其调用和文件摘要的检查。

| 本地检查 | 结果 |
| --- | --- |
| Worker 菜单、权限、企微、协议、分派、清单和历史报告 | 合并去重后 20 个文件，608 项通过。历史复算在默认 5 秒时有三项超时，本次命令用 `--testTimeout=30000`，未修改全局超时。 |
| 企微迁移套件 | 910 项通过，1 项因 Node 缺少原生 IndexedDB 跳过。 |
| 独立 Chrome 存储检查 | 临时浏览器配置和随机数据库中，Web Locks、欢迎语预留与确认、企业间历史隔离、动作记录冲突与清理通过。该检查单独运行，未计入 Vitest 数量。 |
| 后台 `vue-tsc` | 通过。已将欢迎语协议的纯数据校验与浏览器存储访问拆分。 |
| Worker 运行时类型 | 仓库的 `tsconfig.runtime-test.json` 通过。 |
| Worker 单测类型 | 全量 `tsc --noEmit` 在 8 GiB 堆限制下中断。分组检查源码、脚本和相关测试通过，最终改动另做 TypeScript 定向诊断，不能据此确认整个测试目录通过。 |

在 `workers-ts` 下可复跑以下检查。复审使用的 PHP 副本通过 `CINASHOP_PHP_ROOT` 指定，未设置时路由脚本可使用本仓库的固定清单。此机器在各命令前加 `bash /home/cina/cinagroup/tools/validate-serial.sh` 串行执行。

```bash
node --import tsx scripts/route-parity-audit.ts
node --max-old-space-size=7168 node_modules/typescript/bin/tsc -p tsconfig.runtime-test.json --noEmit
node --import tsx scripts/admin-frontend-api-audit.ts --strict --summary
node --import tsx scripts/admin-frontend-parity-audit.ts --current --summary
node node_modules/vitest/vitest.mjs run --config migration-test/vitest.config.ts --maxWorkers=1
node node_modules/vitest/vitest.mjs run --maxWorkers=1 --testTimeout=30000 \
  test/{admin-work-pages,admin-login-captcha-http,app-legacy-operations-predecessors}.test.ts \
  test/admin-platform-menu-{assembly,author,write-capability,source-binding}.test.ts \
  test/{admin-permission,admin-work-reads-http,admin-welcome-detail-http,enterprise-wechat-migration}.test.ts \
  test/{public-agreement,route-parity-audit,legacy-api-dispatch,legacy-api-continuation-ledger}.test.ts \
  test/admin-frontend-{inventory,api-audit,api-audit-main-history}.test.ts \
  test/{legacy-browser-entry-admin-audit,reviewed-route-tail-source-binding}.test.ts
```

以上是本地结果。未运行远端 CI、安装数据库函数、发起真实企微请求或切换流量。
