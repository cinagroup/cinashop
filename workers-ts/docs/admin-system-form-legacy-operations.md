# 管理端旧系统表单操作

依据是 `audit/legacy-route-authority.json` 中的旧路由记录（行号 2170、2172、2174、2176、2182）、现有 `SystemMetadataService` 和管理端 `view/admin-ts/src/api/systemForms.ts`、`pages/config/SystemForms.vue`。答卷格式来自订单采集服务及 `view/common/order-system-form.ts` 的 `collectedJson`。这里只对已有证据的字段、动作和响应提供兼容。

| 路径（前缀 `/adminapi/system/form/`） | 请求 | 成功时的 data |
| --- | --- | --- |
| `POST save/:id` | JSON 中的 name、value。ID 为 0 时新增，正整数时更新 | `{id}` |
| `POST update_name/:id` | JSON 中只有 name | `null` |
| `DELETE del/:id` | 无请求体，软删除 | `null` |
| `GET set_show/:id/:is_show` | 明确确认的状态变更，1 启用、0 停用 | `null` |
| `GET data/:id` | 分页、来源、用户、关联记录及时间筛选 | `{list,count,page,limit}` |

五条都需要 `config.manage`，禁止缓存。原有 `index`、`info/:id`、`all_system_form` 三条定义读取继续使用 `config.view`。旧 API 数字菜单不产生新的权限。现代 `/adminapi/form/` 路径及其既有授权保持原状。

## 写入

保存或改名只接收 JSON 对象，禁止查询串、重复键、越界大小及非白名单字段。value 接受组件数组、以数字时间戳为键的对象及对应 JSON 字符串。沿用现代编辑器组件配置和服务端校验，最多 100 项，最终定义最多 1,000,000 字节。组件 value 只能为空，不接受答卷、上传归属或额外管理字段。

在写事务中复核当前会话、账户和角色，再调用现有表单服务。定义变更、同名检查、商品引用检查、写后核对和审计使用同一事务。删除和停用均拒绝仍被商品、秒杀、拼团、砍价或积分商品使用的模板。审计失败会回滚，不删除历史答卷。

## 旧状态变更的显式确认

旧入口 `GET /adminapi/system/form/set_show/:id/:is_show` 会修改数据库。调用方须在管理员确认目标后发起同源请求，提供单一 Bearer 令牌和专用请求头 `X-Confirm-System-Form-Status`。确认值必须匹配路径中的十进制表单 ID 和目标状态，例如停用表单 7 要求头值 `7:0`。不接受查询串、正文、编码或前导零路径、HEAD、页面导航、预加载、跨站请求、其他业务的确认头或单独的 Cookie。服务没有版本或操作回执协议，拒绝 `X-Admin-Revision` 和 `X-Admin-Operation-Id`。

通过确认检查后，在授权表写入屏障内复核管理员、密码版本、有效期和 `config.manage`，再调用 `SystemMetadataService.setFormStatus`。表单加锁、引用保护、状态回读与审计均在同一事务中。已删除或不存在的表单返回业务错误 404，目标状态未发生变化返回 400。成功仅记录一次 `system_form.enable` 或 `system_form.disable`，不更新定义内容或已有回答。不可自动重放旧确认请求。

## 提交数据

查看与 CSV 使用列表行的 `value` 显示实际回答。这个旧入口只允许管理角色查看部分结构化回答，避免把现代接口的原始用户资料复制到另一条路径。事务使用只读可重复读快照，在事务内复核管理授权。

- 只查未删除模板。停用模板仍可查看历史数据。只查 `system_form_id` 精确匹配十进制 ID 的未删除提交，来源 type 为 1 或 2，按记录 ID 降序。
- page 默认为 1，最大 10000。limit 默认为 20，最大 100。偏移上限 100000。可选 uid、type、relation_id、start_time、end_time 采用闭区间秒级时间和精确数字条件。拒绝未知键、重复键、非法编码、逆序区间和带正文的读取请求。
- 返回记录 ID、UID、来源、关联 ID、时间、模板 ID 和名称。nickname、phone、avatar 固定为 null，不读取用户表。模板项 ID 唯一且标题和类型一致时，允许返回模板选项内的选择、合规的日期与时间范围、短正数。显示标题来自模板。隐藏自由文本、联系信息、身份证件、图片与附件、未知或不再匹配的字段。隐藏字段用 `已隐藏` 标记，字段及记录提供 redacted 标识。无效 JSON 的记录保留，内容返回空数组并标为已隐藏。
- 单页原始回答和返回列表分别限 2 MiB。先检查原始文本字节总数，再读取本页内容。超限返回业务错误 400。无效或已删除模板返回 404。

本地合成验证覆盖真实路由、JWT、角色、SQL、答卷筛选及脱敏、审计失败回滚。专用测试为 `admin-system-form-legacy-write-http.test.ts`、`admin-system-form-legacy-data-http.test.ts` 和 `admin-form-definition-compatibility.test.ts`。托管 PG16 仍仅在原有身份限制内执行。
