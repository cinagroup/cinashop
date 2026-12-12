# Admin 客服留言旧路径

[已提交的旧路由清单](../audit/legacy-route-authority.json)在源行 465 展开 `StoreServiceFeedback` 的 4 个动作。它们使用[旧页处理合同](admin-lottery-feedback-route-contract.md)、[现有前端的留言表单与响应](../../view/admin-ts/src/api/feedback.ts)及 [CustomerServiceCatalogService](../src/services/message/CustomerServiceCatalogService.ts)。原有管理客户端继续使用 `/feedback`。

| 旧入口 | 授权 | 业务 |
| --- | --- | --- |
| `GET /adminapi/app/feedback` | `feedback.view` | 留言分页，返回 `data,count,page,limit` |
| `GET /adminapi/app/feedback/:id/edit` | `feedback.view` | 返回查看与处理弹窗共用的留言记录 |
| `PUT /adminapi/app/feedback/:id` | `feedback.manage` | 更新备注或标记已处理 |
| `DELETE /adminapi/app/feedback/:id` | `feedback.manage` | 删除指定 ID 的单条记录 |

## 权限与校验

留言中有填写人提供的电话。只接受现有独立留言权限，保留旧页面 `/admin/setting/store_service/feedback` 和 `admin-setting-store_service-feedback` 的成对授权。只读角色不能处理或删除，客服会话或话术角色不能据此读取留言，旧 API 数字菜单也不产生新的授权。登录、角色检查通过后才打开后台数据库会话，所有响应均标记 `private, no-store`。

- ID 为 1 至 2147483647 的规范十进制整数。旧路径只由 `/adminapi` 提供。详情不接收查询，处理或删除时不能通过查询或正文指定另一个目标。通过 GET 的编辑入口不修改状态，也不生成授权或动态表单。
- 列表接受 `page,limit,title,status,time`，拒绝重复及额外参数。第一页默认 15 条，显式 `limit` 为 1 至 100，最大偏移 10000。按留言 ID 倒序。搜索词去首尾空白后最多 100 个字符，在姓名、电话、正文及 UID 中做字面匹配。保留匿名留言及没有关联账号的历史留言。状态筛选为未指定、0、1。日期使用上海时区的 `today,yesterday,month,year`、滚动 `lately7,lately30` 或 `YYYY/MM/DD-YYYY/MM/DD`。旧自定义日期包含结束日次日的零时。
- 列表与总数在同一个可重复读、只读事务内执行。详情为单行查询。响应仅包含 `id,uid,rela_name,phone,content,make,status,add_time`，内容保留原有转义。当前查看与处理弹窗只读这一行，旧 PHP 动态表单的完整编码和元数据未取得直接证据。
- PUT 使用至多 4096 字节的 UTF-8 JSON 对象，至少含 `make` 或 `status` 之一。备注去首尾空格后最多 255 个 UTF-16 码元，空串可清空备注。状态只能提交数字 1，不能退回 0。拒绝重复键、非法类型及覆盖身份的字段。DELETE 不接收正文。
- 修改和删除各用一条按主键限定的 SQL 及 `RETURNING` 确认操作对象。修改只写提交字段，不回放其他状态。删除为物理删除，重复删除返回未找到。没有行版本号及请求重放日志。成功均为 HTTP 200 的业务码 200，写入结果 `data` 为 `null`。参数、未找到、越权、数据库未知错误分别使用业务码 400、404、400011、500。未处理的 SQL 故障不返回数据库细节。

[合成 HTTP 用例](../test/admin-feedback-legacy-http.test.ts)在隔离 PGlite 中检查 JWT、权限、日期及关键词、只读事务、单向状态、删除、故障回滚和禁止对外请求。旧角色真实配置、原生并发和生产数据不在本次验证范围。
