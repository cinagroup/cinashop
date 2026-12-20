# 同城配送旧记录查询

[旧清单](../audit/legacy-route-authority.json)中 `line` 1448 和 1449 指向 `StoreDeliveryOrder/index` 与 `StoreDeliveryOrder/detail`。以下两个旧入口沿用[同城配送记录合同](admin-city-delivery-records.md)与[管理客户端](../../view/admin-ts/src/api/cityDeliveryRecords.ts)的有界查询和响应。现有页面继续使用现代路径。

| 旧 GET 路径 | 现代 GET 路径 | 成功数据 |
| --- | --- | --- |
| `/adminapi/order/delivery_order/list` | `/adminapi/city_delivery/records` | `items,total,page,limit` |
| `/adminapi/order/delivery_order/info/:id` | `/adminapi/city_delivery/records/:id` | `record,metadata` |

- 两个 GET 及对应的 HEAD 只接受既有 `city_delivery_record.view` 权限，保留已核验的同城配送记录页面菜单授权。原始数字 API 菜单按原有订单域解释，普通订单、门店或同城设置权限不授予上述读取。未增加旧路径的 `/api/admin` 别名。
- 列表支持 `page,limit,keyword,station_type,status,store_id,date_from,date_to`，拒绝重复、未知或格式错误的参数。分页上限 100，偏移上限 100000。状态 1 保留历史歧义，未知状态可检索。起止时间为成对、包含边界的 Unix 秒。详情 ID 是发单尝试的正整数记录 ID，最大 2147483647，拒绝附加参数。
- 每次读取在独立的可重复读、只读事务中执行。原订单号仅在原单 ID、用户和归属可信时展示或参与检索。门店和供应商的相同 ID 不得混用。详情额外返回收件人快照，取货码、坐标和银行字段不返回。响应使用 `private, no-store`。错误输入返回业务码 400，无权限为 400011，未找到详情沿用 HTTP 404 与业务码 404。
- [隔离 HTTP 测试](../test/admin-city-delivery-records-legacy-http.test.ts)使用真实 JWT、PGlite 查询和事务状态检查，比对旧路径与现代路径，验证数字角色、越权、历史订单遮罩、关键词、投影、无业务写入和无网络调用。原生 PG16 受限角色及并发证明仍由原有独立套件负责。
- 旧接口原始请求包和逐字段响应尚无独立证据。这里读取本地快照，不向配送平台实时查单。第 199 批加入下述归档。取消表单、取消、外部费用及原订单恢复保持未开放，[取消合同缺项](admin-city-delivery-cancellation-contract-review-20261001.md)仍需单独核实。

## 同城配送记录归档

第 199 批接入 `DELETE /adminapi/order/delivery_order/:id`。原路由第 1452 行指向 `StoreDeliveryOrder/delete`。按[取消与费用复核](admin-city-delivery-cancellation-contract-review-20261001.md)和[对账外键](../migrations/0124_city_delivery_callback_pipeline.sql)选择按记录内容摘要归档。旧 PHP 物理删除和响应包不作为新合同承诺。归档仅从新旧后台列表、计数和详情移出这次发单记录。原行变化时重新可见。商城订单、费用、客户绑定、回调及对账不变，不调用配送商。

平台管理员必须同时具备 `city_delivery_record.view`、`order.manage` 和独立的 `city_delivery_archive.manage`，平台超级管理员沿用既有权限。数字菜单不授予归档权。要求发单用户和原单归属一致、服务商单号唯一、有效门店或供应商、终态水位与已应用的达达或 UU 事件一致、关联投递已完成。拒绝历史状态 1、未决对账和活动或错配绑定。

[详情页操作](../../view/admin-ts/src/components/CityDeliveryRemoval.vue)先核对配送单号、费用和状态。两个阶段都用无查询串、无请求体的 DELETE，携带 `Idempotency-Key`（UUID v4）与 `X-Admin-Confirmed`（`city-record:<id>:preview:<key>`）。输入配送订单号后，使用双引号包裹的 `If-Match` 版本并用该版本替换确认串中的 preview。确认事务在配送、回调与原单锁下复核身份和版本，同事务写操作日志与唯一回执。若响应丢失，可用原键与原版本重试。版本或归属改变需重新核对。

[归档表](../src/migrations/adminCityDeliveryRemoval.ts)由独立所有者按需安装，未接入启动流程。读取角色仅需该模式 USAGE 和表 SELECT，归档角色还需 INSERT。禁止授予建表、改写和清空权限。未安装时原有读取可用，归档关闭。已安装但权限或表结构异常时拒绝操作。客户同城模块若存在，需能读取绑定，沿用发单与回调的配送表锁，不需要写入绑定。未安装该模块时不查询绑定表。

[隔离测试](../test/admin-city-delivery-removal-http.test.ts)运行合成数据库、受限角色、HTTP 和后台组件，覆盖重试、拒绝、事务回滚与费用留存。未在真实库安装，未取得原生 PG16 并发结果。

## 配送取消原因表单

第 206 批接入 `GET /adminapi/order/delivery_order/cancelForm/:id`。[已签入的路由和调用](../audit/express-author-source-binding-20261026.json)中 route/admin.php 第 1450 行和 setting.js 第 1115 行都按配送记录 ID 读取。[取消合同复核](admin-city-delivery-cancellation-contract-review-20261001.md)记录了达达选择原因、UU 填写文字原因的区别。旧表单渲染器的完整响应未取得，现有管理端使用以下字段。

- [HTTP 入口](../src/controllers/api/v1/AdminCityCancelFormController.ts)只接受规范的正 int32 ID、无查询参数和正文的交互式 GET。响应禁止缓存。普通平台管理员需要 `city_delivery_record.view`、`order.manage`、`city_delivery_cancel_form.view`。数字菜单、历史查看权或归档权不能代替新增授权。
- [读取服务](../src/services/admin/AdminCityCancelForm.ts)在可重复读的只读事务内核对原订单、支付父单、归属、配送尝试、有效绑定、已接单回执、渠道和配置版本。首个回调前还要核对订单配送号，已有有效回调后允许骑手信息更新该字段。只支持有对应发单凭据的未拆分发单，拒绝旧无绑定记录、同号冲突、归属变化、已退款、取货后状态、状态 1、未完成回调和待核对记录。发单状态 0 可无回调，状态 2 和 100 必须与已处理事件及最新水位一致。
- [达达原因目录](../src/services/delivery/DadaCancellationReasons.ts)按[开放平台订单取消原因](https://newopen.imdada.cn/forward/#/development/file/reasonList)的[公开文档模块](https://crms.imdada.cn/goose/7a03d9dd/scripts/app.js) CancelReasonListView 核对路径、空字符串 body、结果编号和理由。读取时的文档模块 SHA-256 为 `b017102f50e3bfea914bea8ddd9d79d62caa3cc518be9e27bf605aff477d00aa`。请求在事务外发出，禁止跟随重定向，最长 5 秒，响应最多 32 KiB。仅接受 1 至 100 个编号唯一的选项。上游返回后再次核实管理员、配送、回调和配置，任何不一致都不给出目录。UU 只需要文字，不调用外部服务。
- 响应包含记录 ID、配送编号、渠道、状态和 `fields`。达达提供 `cancel_reason_id` 选择框和 `cancel_reason` 补充说明，UU 提供必填的 `cancel_reason`。`deduct_fee` 为 null，`can_submit` 为 false。用户可以在[配送详情](../../view/admin-ts/src/pages/setting/CityDeliveryRecords.vue)中打开[原因表单](../../view/admin-ts/src/components/CityCancelForm.vue)并复制所选内容。[调用端](../../view/admin-ts/src/api/cityCancelForm.ts)核对会话、渠道、记录及字段。没有费用报价，不请求实际取消，不对原单、配送或资金做任何写入。`POST /adminapi/order/delivery_order/cancel/:id` 仍待核实锁价、超时恢复和费用回执。
- [合成 HTTP 和组件测试](../test/admin-city-cancel-form-http.test.ts)只使用隔离数据库及模拟渠道。未读取真实商户凭据或调用商户 API。

## 达达发单标识和取消结果

对照上文同一 SHA-256 的公开文档模块中 OrderStatusView 与 [FormalCancelOrderView](https://newopen.imdada.cn/forward/#/development/file/formalCancel)，[达达请求](../src/services/delivery/DadaCityDeliveryProvider.ts)使用第三方原始发单标识 `order_id`，不能用平台配送号 `delivery_no` 替代。订单详情必须回显请求标识。当前字段 `orderId`、`statusCode`、骑手信息和取货码与旧查询别名统一进入已有的事件处理链。缺少标识、不同标识或状态并存、重复键、无效金额、成功码或状态值发生数值舍入、已完成和已取消证据互相矛盾时拒绝该结果。状态 1 和 2 还须三个时间字段 `fetchTime`、`finishTime`、`cancelTime` 明确为空字符串才能通过渠道取消预检。

[响应读取](../src/services/delivery/DadaOrderResponse.ts)禁止重定向，限制 32 KiB、8 秒和严格 UTF-8。取消请求仅尝试一次，携带原因编号及文字，返回响应摘要和可为空的 `deduct_fee`。只有另行查单得到取消状态 5，才提取详情中的 `deductFee`。两处金额使用人民币元，保留原始十进制精度并拒绝分以下非零尾数，不将缺费视为免费。提交响应不能生成配送终态事件。本批未接入后台取消 POST，仍需持久化一次性意图、人工费用确认、重放与本地履约核对。UU 的外部取消合同未核实。

[渠道单测](../test/dada-order-cancellation.test.ts)及[合成库测试](../test/admin-city-cancel-form-http.test.ts)替换网络传输，未访问真实配送账户或执行外部取消。
