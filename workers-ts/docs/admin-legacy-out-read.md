# 管理端旧外部 API 目录与账号管理

`audit/legacy-route-authority.json` 记录旧路径（行号 2011、2013、2028、2032）。`AdminOutApiController`、`OutApiService` 和 `view/admin-ts/src/api/externalApi.ts`、`view/admin-ts/src/pages/system/ExternalApi.vue` 提供当前业务行为和调用依据。第一批读取涵盖以下 `/adminapi/setting/system_out/` 读取。

| 方法与路径 | 成功时的 data |
| --- | --- |
| `GET index` | 账号列表 list 与符合条件的 count，按 ID 倒序 |
| `GET info/:id` | 单个未删除账号的状态、授权接口编号和凭据状态 |
| `GET interface/list` | 按 pid、id 排序的未删除接口目录，一级项目含 children，忽略孤立子项 |
| `GET interface/info/:id` | 未删除接口的元数据、运行状态和过滤后的参数、请求、响应及错误示例 |

查询要求 `external_api.view`，其管理角色沿用现有查看权。普通系统配置角色不可查看。旧数字菜单在 `setting/` 下仍按旧授权规则推导 `config.view`，不会新增外部 API 权限。每次查询在只读可重复读快照内复核会话和角色，响应禁止缓存，无外部网络调用或凭据签发。

- 只允许规范正数 ID。仅账号列表接受筛选，name 与 keyword 二选一，最长 100 字符，按 AppID 和标题作字面量包含匹配。status 为空或 1、2。page 默认 1，最大 100000。limit 默认 20，最大 100。偏移上限 100000。拒绝未知或重复参数、非法编码和 GET 正文。
- SQL 仅投影账号 ID、AppID、描述、状态、权限编号、时间与凭据状态。哈希标记、明文重复列存在标记及推送配置标记在 SQL 内计算。密码、密钥、登录 IP、外部账号和推送地址不会进入 DTO。账号授权列表最多读取 64 KiB 并使用既有 `parseOutRules`。AppID 是现有管理端展示和用于搜索的公开识别符。
- 接口目录最多 2048 行，超限拒绝整次查询。沿用运行时 `outRuntimeStatus`。仅返回已识别的本地模板及两条本地认证路由的路径。外部 URL、协议相对地址和未知模板的地址留空。不向返回地址发起请求。
- 详情文档各字段最多 64 KiB。示例仅保留允许的字段结构、类型和有限的演示值。未知键、历史自由文本和凭据值不会作为示例回显。非法、重复键或超大 JSON 字段返回 null。现代接口维持原有 DTO。
- 账号管理见下节。第一百八十四批接入[受控推送设置与令牌测试](#受控推送设置与令牌测试)。显示名变更、接口目录保存和软删除分别见下文。

本地 `test/admin-legacy-out-read-http.test.ts` 使用合成表、真实 JWT 与路由验证查询、权限隔离、结果投影、错误边界、无写入及无网络调用。该测试不访问真实账号或外部服务。

## 账号管理

旧路由第 2015、2017、2019 和 2021 行与[现行账号表单](../../view/admin-ts/src/pages/system/ExternalApi.vue#L228)、[管理客户端](../../view/admin-ts/src/api/externalApi.ts#L172)确定了四项操作。以下为此路径的受限客户端协议。老页面需要适配版本和请求号，不能直接重送旧表单。

- 只限平台管理员。普通角色需要 external_api.manage 和独立的 external_account.manage。数字菜单不能授予后者。两者齐备的操作者从 GET info/:id 响应头取得带引号的 ETag，绑定操作者、会话、完整账号行与版本。对已有账号的写请求以 If-Match 原样回传。状态、隐含字段或版本变化均需重新核对。
- 使用规范正整数 ID，无查询和租户头。16 KiB 以内的 JSON 对象必须包含小写 UUIDv4 的 request_id。内容及结果禁止缓存。不接收自定义密钥、密码或推送设置。
- POST save 和 POST update/:id 另外提交 appid、title、status、rules 和布尔 rotate_secret。新建不带 If-Match，rotate_secret 为 false，状态 1 启用、2 停用。编辑时 AppID 和状态须与原值一致。授权最多 512 项，仅限未删、已支持、无重复的本地接口。改变授权必须明确轮换密钥。AppID 按不区分大小写的键与现代入口共用事务锁。
- PUT set_status/:id/:status 另传 rotate_secret。停用为 false，重新启用为 true。DELETE delete/:id 只传 request_id，仅允许对停用账号软删，成功返回空 data。
- [事务服务](../src/services/admin/AdminLegacyOutAccount.ts)与[现行外部服务](../src/services/out/OutApiService.ts)共用随机签发及 bcrypt 验证。成功签发只在首次响应提供 issued_secret。修改会清空历史明文副本，保留已有推送配置且不发请求。停用后下一次认证失败，经此入口重新启用时轮换使原令牌失效。现代入口保留自身启用策略，未做全局令牌清理或中止在途请求。
- 日志按管理员和请求号保存回执，核对请求、签名摘要、授权、目录和实际账号变更。原请求重试不重复签发或回显密钥。若首次响应丢失，需重读版本、用新请求号主动轮换。不同操作占用同一号或版本冲突返回 409。现代入口编辑、启停和删除在提交时比对先前读取的可编辑字段及验证值，阻止旧快照覆盖新变更。
- [合成路由测试](../test/admin-legacy-out-account-http.test.ts)覆盖真实授权、凭据比对、令牌复核、两入口交错、审计和推送字段被异常修改后的回滚。没有连接外部服务或使用真实账号。单连接交错验证不证明多会话锁时序。

## 接口目录写入依据

[旧 setting.js](../audit/pc-base-author-source-binding-20261028.json)第 926、938、949 行分别确认按 data.id 保存接口、以 PUT 修改名称和按 ID 删除。客户端透传对象，未给出名称更改的确切字段、一级分组和子接口的写入范围、授权引用处置或受保护路由策略。[运行权限清单](../src/migrations/runtimeBusinessPrivilegePlan.ts#L88)将 out_interface 置于可读目录，out_account 的管理写入不包含这张表。现有账号权限不能改写接口目录。

## 修改外部接口显示名

[原第 2034 行](../audit/legacy-route-authority.json#L12589)将 PUT `/adminapi/setting/system_out/interface/edit_name` 指向 editInterfaceName。[管理页面](../../view/admin-ts/src/pages/system/ExternalApi.vue#L117)在授权树内分别显示名称、方法和路径。[授权判定](../src/services/out/OutApiService.ts#L1337)按编号、方法和路径匹配。以下采用目录的 id、name 作为标识和展示值。未得到旧提交体和逐字段响应样本。

- 仅平台管理员可操作。非超级管理员须同时持有 external_api.manage 及独立的 external_interface_name.manage。账号管理、数字菜单均不能代授。GET `/adminapi/setting/system_out/interface/info/:id` 原有只读返回不变，具备改名资格时额外给出 ETag。只允许生效的一级分组，以及父级有效、已接入并能由本地注册表识别的二级接口。不向外部地址、认证端点、孤立项或已删除记录签发改名版本。
- 原样回传带引号的 If-Match。仅接收 4096 字节内的 UTF-8 JSON，字段为正整数 id、name 和小写 UUIDv4 request_id。名称须为 1 至 255 个码点，沿用目录 500 个 UTF-16 单元的展示上限。允许字母、数字、空格、括号、间隔号、顿号、下划线与短横线，拒绝首尾空白、疑似凭据、长数字和同级重复名。没有更改请求方法、地址、说明示例、账号权限或推送行为。现代文档写入入口仍返回原有 501。
- [事务处理](../src/services/admin/AdminLegacyOutInterfaceName.ts)锁定管理员权限和目录写入，版本绑定管理员、会话、接口行及父级版本。文档内容只在数据库内参与摘要。审计后复核权限、期限及所有非名称字段，失败回滚。返回 id、name、request_id、replayed。仅相同会话、请求和最终版本允许重试，冲突返回 409。
- [列权限检查](../src/migrations/adminCatalogWriters.ts)默认不接受写入。ADMIN_OUT_NAME_WRITER 仅核验 out_interface.name。若需同时核验数据组两列，显式选择 ADMIN_CATALOG_WRITERS，任一项缺失都不通过。未执行部署或真实授权。目标 PG16 尚需独立验收。
- [HTTP 测试](../test/admin-legacy-out-name-http.test.ts)使用合成目录，检查两个层级的修改、权限撤销、版本变化、故障回滚、原授权不变以及无网络访问。[权限测试](../test/admin-group-metadata-writer.test.ts)覆盖缺失和超出范围的列权限。单连接合成验证不证明多会话下的锁时序。

## 维护外部接口目录

[旧路由第 2030、2036 行](../audit/legacy-route-authority.json#L12571)与前述 setting.js 记录了新增和编辑共用 data.id 路径，以及按编号无正文删除。字段依据[导入结构](../migrations/0075_external_api.sql)与现有详情、[运行时注册表](../src/services/out/OutApiService.ts#L72)。未取得完整旧编辑器请求样本。以下为当前[兼容处理器](../src/controllers/api/v1/AdminLegacyOutInterfaceController.ts)的调用合同。路径中的 0 表示新增，现有记录需要强版本和请求号，旧调用需适配。

| 后台方法与路径 | 请求 | 处理范围 |
| --- | --- | --- |
| POST `/adminapi/setting/system_out/interface/save/0` | UTF-8 JSON。id 为数字 0、request_id 为小写 UUIDv4，另传 pid、type、name。禁止 If-Match。 | 一级分组 type 和 pid 均为 0，方法和地址留空。子项 type 为 1，pid 指向生效的一级分组，需大写 method 和注册表中的规范 url，例如 GET 与 /category/list。不可使用认证端点、外部地址或别名。 |
| POST `/adminapi/setting/system_out/interface/save/:id` | 正整数路径编号与正文 id 一致，另传 request_id、If-Match 头以及要更新的名称或文档。 | 只变更明确提交项。pid、type、method、url 如提供必须与原记录完全相同。绑定账号的接口也不能变更运行目标。 |
| DELETE `/adminapi/setting/system_out/interface/del/:id` | 正整数编号、If-Match 和小写 UUIDv4 的 Idempotency-Key 头，无正文。 | 软删。存在生效子项、账号引用或无法判读的授权数据时拒绝。不删除子项、账号或历史文档。 |

- 仅平台管理员。普通角色同时需要 external_api.manage、external_interface_name.manage、external_catalog.manage。数字菜单和账号管理权限均不能代授。编辑和删除先从 GET interface/info/:id 获取 ETag。版本绑定会话、完整记录及父级版本。禁止额外查询参数、租户头和缓存。POST 限 64 KiB。名称沿用上一节限制。describe 为目录读取允许的说明，request_params、return_params、request_example、return_example、error_code 为结构化 JSON，必须能经原有安全投影完整回读。明确传 null 清除该字段。省略时既有内容逐字保留。
- [事务服务](../src/services/admin/AdminLegacyOutCatalog.ts)检查同级重名和规范路由重复。目录上限 2048 行。新编号不能接管孤立子项或历史账号规则。检查未删除账号时包含停用账号，逐页核实 JSON 数组和历史逗号分隔编号，不按登录时的权限数量截断。现代账号写入在[事务内重新核对](../src/services/out/OutApiService.ts#L3110)所选接口，与目录操作使用同一把事务锁。旧账号入口继续使用管理员权限屏障。未增加任何外呼。
- 成功返回 id、request_id、replayed。重复请求复核原操作、当前权限及落库版本，不重复插入或删除。审计后核对目录、授权引用和期限，冲突返回 409，事务失败整笔回滚。凭据与文档原文不写入审计。
- [独立角色检查](../src/migrations/adminCatalogWriters.ts)的 ADMIN_OUT_CATALOG_WRITER 核对新增、序列 USAGE、名称、说明、五列文档和软删除列，拒绝整表 UPDATE、DELETE 及身份或地址列修改。ADMIN_GROUP_AND_OUT_CATALOG_WRITERS 同时要求数据组两列。改名专用和默认配置不接纳扩权。目标 PG16 尚需单独授权和验收。
- [HTTP 合成测试](../test/admin-legacy-out-catalog-http.test.ts)覆盖读写和删除、停用账号、跨页遗留引用、目录竞争、重复请求、仅列授权、操作回滚和现有账号保存交错。[权限测试](../test/admin-group-metadata-writer.test.ts)覆盖独立授权、超额列权限、序列与委托范围。单连接交错测试不证明多个真实连接的锁等待顺序。

## 受控推送设置与令牌测试

签入的 [admin.php 与 setting.js](../audit/pc-base-author-source-binding-20261028.json)分别在 2023、2025 行和 876–895 行标明设置推送接口和测试令牌。前者用 data.id 组成 PUT 路径，后者向固定路径 POST。依据[导入结构](../migrations/0075_external_api.sql)中开关、令牌地址和五种业务回调实现。未取得旧控制器的完整报文与客户认证协议。以下为本次 TS 约定。旧客户端需适配，不能再提交明文密码和任意 URL。

- [后台账户页](../../view/admin-ts/src/pages/system/ExternalApi.vue)桌面和移动列表可打开[推送设置](../../view/admin-ts/src/components/OutPushSettings.vue)。仅允许平台管理员。非超级管理员同时需要 external_api.manage、external_account.manage 和 external_push.manage。旧菜单编号不授予新增能力。所有路径均在 `/adminapi/setting/system_out` 下。
- GET `info/:id` 保留原有读取。仅对有上述权限的人返回 push_editor。只显示当前开关、已填事件、可选事件及凭据 request_id、revision、expires_at。此处的凭据只用于后台操作，绑定会话、账号行版本、配置和最多十分钟有效期。无符合条件的目标时仍可关闭开关。
- POST `text_out_url` 只接收 id 和上述三项凭据。[处理器](../src/controllers/api/v1/AdminOutPushController.ts)要求无查询、同源和最多 2048 字节的 UTF-8 JSON。禁止身份或方法覆盖。先在管理员写事务内建立请求记录，释放事务后再访问预设令牌地址。在独立事务内复核授权、账号与版本，写入验证结果。已受理的请求重试时仅核对回执。存在受理记录且结果不明时返回 409，不自动再次取令牌。缺少目标返回 503，验证失败返回业务状态 502。不回传或存储令牌。
- PUT `set_up/:id` 的正文另含 push_open 和 events。路径与正文编号必须相同。开关 1 要求同一表单验证成功，选择至少一个可用事件。用预设地址替换令牌和选中事件的地址，清空未选事件。开关 0 要求空事件列表，只关闭开关并保留原配置。禁用账号或有历史推送账号、密码的记录不能开启。未删除记录才可操作。[事务服务](../src/services/admin/AdminOutPush.ts)锁定账号，核对权限、受影响列、其他字段与签名回执。触发器干扰、审计失败和版本冲突回滚。重试核对原提交与结果行。不会签发、轮换或修改对外 API 访问密钥。
- [调用模块](../../view/admin-ts/src/api/outPush.ts)不传入外部凭据或地址，响应丢失后沿用原请求。会话变化时取消未完成的页面操作。两个新入口保持独立于现代 `/system_out` 路径。

### 目标和令牌合同

[目标校验](../src/services/admin/OutPushTarget.ts)仅接受服务端私密绑定 OUT_PUSH_TARGETS 中的 JSON 数组，最多 64 个目标。每项由唯一账号 id、唯一 appid、client_id、client_secret、token_url 和 callbacks 组成。id 与 appid 须同时吻合。callbacks 是 user_update_push、order_create_push、order_pay_push、refund_create_push、refund_cancel_push 的非空子集。值必须为与令牌地址同源、不同于令牌地址的完整 HTTPS 路径。禁止端口、查询、片段、用户信息、IP 字面量和跳转。仅可预置经审核的公共服务，域名归属、解析和出站网络限制需要在接入前核实。不会由数据库或前端选择出站地址。

本次采用 [OAuth 2.0 客户端凭据流程](https://www.rfc-editor.org/rfc/rfc6749#section-4.4) 的 Basic 认证，超时 8 秒，限 16 KiB 的 JSON 响应且要求有效 Bearer 令牌。凭据始终在服务端。仅测试获取令牌，保存开关不发送用户、订单或售后数据。运行时仍返回 push_runtime=not_migrated、delivery_active=false。真实事件投递仍须按 OUT-005 核实客户协议、签名、事件版本、事务发件箱、去重和对账。未改运行授权、未配置真实凭据。

[隔离测试](../test/admin-out-push-http.test.ts)使用合成账号与模拟目标，核对归属、权限、响应丢失、重定向、超限、历史凭据、重新授权、目标变更与审计回滚。未验证真实客户接口或原生 PG16 多连接争用。
