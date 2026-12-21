# 旧提货点入口

旧清单中 SystemStore 的 index、get_info、select_address、save、set_show 和 delete 采用[提货点作者合同](php-ts-store-author-20261026.md)。[ERP 门店查询](admin-pending-fulfillment-evidence.md#erp-门店目录)单独授权。[门店管理员凭据](admin-pending-fulfillment-evidence.md#门店管理员凭据)另有独立表单和提交权限。提货点资料写入仍不处理 ERP 绑定、代登录、管理员重置或密码字段。

| 方法及 /adminapi/store/store 下的路径 | 权限和约束 |
| --- | --- |
| GET 根路径及 /get_info/:id | store.view。按 page、limit、keyword 或 keywords、type 过滤，包括 type=2 的回收站。关键词拒绝通配符。详情不接受查询。两者从同一只读快照返回当前请求的数据和 revision，不返回结算账户或店员口令。 |
| GET /address | store.manage。仅返回先前地图配置服务准许的浏览器 key。 |
| POST /:id | store.manage。0 新建，正整数编辑。沿用名称、图片、地区、营业时段与坐标校验，未展示的历史字段不允许修改。 |
| PUT /set_show/:id/:is_show | store.manage。路径状态 0 或 1，联动有效店员，不接受正文。 |
| DELETE /del/:id | store.manage。无正文，按原目录版本回收或恢复。现存订单保护与店员状态联动在原服务事务内完成。 |

所有写入均要求 X-Store-Revision（列表或详情的 revision）和 Idempotency-Key（小写 UUIDv4）。在合并字段前及锁内检查版本。旧版 DELETE 根据当前状态决定回收或恢复，所以丢失响应时不能自动换版本重发。版本过期返回 409，原账号可使用已有 `GET /adminapi/merchant/store/author/receipt/:operationId` 查证。新路径只绑定 Admin，数字角色菜单仍采用原有解释。

`test/admin-store-author-http.test.ts` 和 `test/admin-store-author.test.ts` 使用本地隔离的数据表、受限角色、真实 JWT 与不可变回执。验证了定长坐标读回、历史扩展保留、受保护的地图配置、回收重试与重用创建编号拒绝。
