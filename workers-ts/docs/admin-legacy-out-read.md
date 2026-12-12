# 管理端旧外部 API 只读目录

`audit/legacy-route-authority.json` 记录旧路径（行号 2011、2013、2028、2032）。`AdminOutApiController`、`OutApiService` 和 `view/admin-ts/src/api/externalApi.ts`、`view/admin-ts/src/pages/system/ExternalApi.vue` 提供当前业务行为和调用依据。此次只接入以下 `/adminapi/setting/system_out/` 读取。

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
- 原旧路由中的账号创建、修改、启停、删除仍待单独校验写入权限、签发与轮换、撤销、并发及审计合同。配置推送、测试外部 URL 缺少可安全执行的调用合同。接口编辑和删除缺少对应的现代管理写入依据。本批不注册这些路径。

本地 `test/admin-legacy-out-read-http.test.ts` 使用合成表、真实 JWT 与路由验证查询、权限隔离、结果投影、错误边界、无写入及无网络调用。该测试不访问真实账号或外部服务。
