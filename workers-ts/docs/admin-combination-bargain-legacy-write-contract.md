# Admin 拼团及砍价旧写入路径

[已提交的旧路由清单](../audit/legacy-route-authority.json)记录了以下六个动作。源行号取自清单的 `line`，路径相对 `/adminapi/marketing`。

| 业务与权限 | 保存 | 删除 | 启停 | 源行号 |
| --- | --- | --- | --- | --- |
| 拼团 `combination.manage` | `POST /combination/:id` | `DELETE /combination/:id` | `PUT /combination/set_status/:id/:status` | 1009、1011、1013 |
| 砍价 `activity.manage` | `POST /bargain/:id` | `DELETE /bargain/:id` | `PUT /bargain/set_status/:id/:status` | 985、987、989 |

保存时以路径字面值 `0` 创建，其余目标必须是十进制正整数 ID，最大 2147483647。启停状态仅取路径中的 `0` 或 `1`。不接受查询、编码别名、正文覆盖目标、额外字段或重复的 JSON 键。登录与角色校验通过后才建立管理数据库会话。只读、统计、参与记录或另一个模块的管理权限均不能写入。保留旧数值菜单原有的未映射状态，包含 `set_status` 模板和具体 URL。未新增 `/api/admin/marketing` 别名。

## 拼团

沿用[拼团完整表单合同](admin-combination-contract.md)与[当前客户端](../../view/admin-ts/src/api/combination.ts)。保存正文为 UTF-8 JSON，最多 768000 字节。创建和编辑使用完整的商品、起止时间、规则、配送及 `skus` 列表。创建时活动规格 ID 必须为空，不能复制历史消费量。现有活动不能更换基础商品。

所有操作必须提供 UUID `request_id`，编辑、启停和删除还需提供当前 `revision`，可由 `GET /adminapi/marketing/combination/:id` 获取。启停和删除仅允许这两项，最多 1024 字节。成功时 `data` 为 `{id}`。当前管理服务在同一事务中更新商品、规格和日志。请求标识按管理员隔离，旧路径与现代路径共用重试记录。内容、版本或操作不同的重复请求被拒绝，日志写入失败则回滚业务变更。

关闭活动时，正在拼团的记录提前到期。已完成的团维持原截止时间。删除仅标记 `is_del=1`，保留上架状态、规格和团记录。启用时重新检查来源商品和额度。实际结算、退款、通知与支付仍走原有流程，写入入口不直接调用这些操作。

## 砍价

[当前管理页面](../../view/admin-ts/src/pages/activity/ActivityList.vue)通过[活动接口](../../view/admin-ts/src/api/activity.ts)调用砍价服务。旧专用路径省去通用分发字段 `type` 和正文的活动 `id`。保存最多接收 65536 字节的 UTF-8 JSON，成功时 `data` 为 `{id}`。启停及删除不带正文，成功时 `data` 为 `null`。

- [基础字段](../../view/admin-ts/src/api/bargainEdit.ts)包含 `productId,storeName,image,price,minPrice,stock,quota,num,people,sort,status,startTime,stopTime`。金额用十进制字符串，时间用带毫秒的 UTC 字符串。编辑只提交变更字段。库存或额度变更时需提交原有 `expected.stock` 与 `expected.quota`。原值不符拒绝覆盖。
- [规格选择](../../view/admin-ts/src/api/bargainSkuEdit.ts)要求创建或提交商品、起价、库存、额度时带 `sku.baseUnique`。更新规格时还需 `sku.expected` 的 `id,unique,stock,quota`，原本没有活动规格时才传 `null`。多规格存量不能自动缩减为单规格。规格冲突时活动行与相关写入一并回滚。
- [展示字段](../../view/admin-ts/src/api/bargainContentEdit.ts)包括 `images,title,info,unitName,description`。[配送](../../view/admin-ts/src/api/bargainShippingEdit.ts)使用 `shipping.deliveryType,freight,postage,tempId`，编辑配送时需提供原始 `shipping.expected`。服务端从来源商品读取归属，校验模板范围。
- 砍价沿用当前业务的字段原值和事务锁。没有活动级 `revision` 或基于请求标识的创建重放保护。启停与删除先取得对应活动的规则锁。删除只标记退役，重复删除同一记录仍成功，后续启停或编辑不能恢复它。参与记录、帮助记录、规格和既有订单保留。

## 验证与证据边界

响应沿用 HTTP 200 与业务 `status` 信封。成功为 200，字段、冲突或砍价记录无效为 400，拼团记录不存在为 404，权限不足为 400011，未处理的数据库错误为 500 且不返回内部信息。响应使用 `private, no-store`。

[合成 HTTP 测试](../test/admin-combination-bargain-legacy-write-http.test.ts)通过已注册路由、真实 JWT 和角色鉴权，在隔离 SQL 数据中检查越权、冲突、原值、退役、重放与回滚。托管读取用例仅检查拒绝路径和快照，保留独立的托管身份限制。此处不据本地内存测试推断原生并发或托管运行结果。

旧清单确认了路径与动作，当前客户端和业务服务提供可复核的读写字段。两条旧保存路径都只有一个动态 ID，按同类活动的 `0` 新建约定处理。旧页面实际提交包、旧表单字段编码、复制参数和逐字段响应尚无直接证据。保留当前管理客户端的既有调用地址。不自动补版本、推断规格、代填归属，也不据路由覆盖推断旧页面已完成逐字段验收。
