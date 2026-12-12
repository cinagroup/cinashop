# 旧 Admin 主题与悬浮窗的受限兼容

`audit/legacy-route-authority.json` 中的旧 Admin 路由 556、558、587、589 分别指向 `Diy/colorChange`、`getColorChange`、`getSuspendedDiy` 和 `saveSuspendedDiy`。本次仅在桌面 `/adminapi` 接入。现代 Admin 仍用 `/setting/theme-style` 和 `/setting/fab`，公开 Uniapp 读取路径保持不变。

## 已确认范围

- [主题合同](admin-theme-settings.md) 与 [悬浮窗合同](admin-fab-settings.md) 给出了固定主题名、六种配色、悬浮窗六个配置键、素材校验、版本与回执的依据。
- `test/admin-pickup-feature-gate-compatibility.test.ts` 记录了 `get_color_change/color_change`，`test/admin-theme-settings-http.test.ts` 记录了 `color_change/3/color_change`。它们是历史拒绝用例，能确认曾检查这些 URL。尚无依据证明任意类型或无版本写入都可安全支持。仅允许 `:type` 为字面 `color_change`。数据库 `system_dise.type=3` 不作为 URL 值。
- 旧路径采用带版本的保存合同。保留现有 TS 的管理员 UUID 回执、目录锁、回放与版本冲突机制。没有把未携带版本的旧提交视为成功，也没有为其代生成版本或请求 ID。

| 请求 | 权限 | 行为 |
| --- | --- | --- |
| GET `/adminapi/diy/get_color_change/color_change` | `theme_settings.view` | 只读主题版本、状态和诊断。已配置时返回 `status=1..6`，异常或缺失时为 0 且 `configured=false`。旧入口缺行时 `editable=false`，客户端红色回退不入库。 |
| PUT `/adminapi/diy/color_change/:status/color_change` | `theme_settings.manage` | 仅路径决定方案 1–6。UTF-8 JSON 最多 4096 字节，仅 `revision` 和 `request_id`。锁定目录、比对版本后，缺行或身份异常时拒绝。现有现代 POST 仍可显式初始化。 |
| GET `/adminapi/diy/get_suspended_window` | `fab_settings.view` | 顶层返回六个可编辑字段及 `revision/present/editable/issues/image_previews`。无法解析的目录仅提供状态及诊断。按钮含用于回写的 `source_id`，不返回任意历史扩展、原始对象或表级开关。 |
| POST `/adminapi/diy/save_suspended_window` | `fab_settings.manage` | UTF-8 JSON 最多 64 KiB。顶层六键 `is_show/index/shifting/main_ago_image/main_after_image/button` 和 `revision/request_id`。每个按钮为 `source_id/img/url`，新按钮明确传 null 来源。复用已有完整样式、图片归属、链接及历史扩展合并校验。 |

两个域分别授权。1035、1075 和 1612 等旧页面菜单仍须符合精确路径、鉴权标识与有效状态等条件，只授予相应查看权。旧 API 数字菜单继续按旧装修权限解释，不能取得专用管理权。所有读写都拒绝查询参数并禁止缓存。读取不初始化记录，不允许通过名称探查其他装修模板。

两种保存均在共用操作日志中先查回执，再核对版本。相同管理员以同一 UUID 和规范化载荷经现代或兼容路径重试可回放，跨管理员或载荷变化被拒绝。仅专用服务确认在业务写入前回滚时，才返回真实 HTTP 409 版本冲突或 400 确定拒绝及操作摘要。输入错误、回执冲突与日志写入失败不附带该证明。旧主题保存记录实际 PUT 方法，不改变现代 POST 的行为。

`test/admin-legacy-design-settings-http.test.ts` 使用真实路由、合成角色和内存 PostgreSQL 检查六值往返、缺行、模板重复、按钮重排、私有素材、请求重放、跨管理员冲突及日志失败回滚。自提功能的权限隔离测试继续拒绝把主题和悬浮窗作为装修权限的别名。原生 PG16 和托管测试保持原有身份限制，未在本批本地运行。
