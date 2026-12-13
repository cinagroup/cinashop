# 平台电子面单发件设置和模板查询

[旧源行 1370 和 1400](../audit/legacy-route-authority.json#L9529)区分 express_temp 与 getDeliveryInfo。[已签入的 order.js](../audit/delivery-author-source-binding-20261026.json)第 284 行将快递公司编号传给电子面单模板查询，第 366 行的 orderSheetInfo 不传参数。已核对 JS 字节的 SHA-256 为 `840da69ab157925b165b2f184eee632bf5376a254c3e0745ba538121037b38b3`。按[现行移动后台](../src/services/admin/AdminMobileOrderReadService.ts#L139)、[模板投影](../src/services/admin/AdminMobileFulfillmentService.ts#L56)、[同类查询](../src/services/kefu/KefuFulfillmentService.ts#L312)及[面单任务的配置消费](../src/services/waybill/OrderWaybillJobService.ts#L627)确定字段。旧 JS 透传查询对象，未取得整页调用及逐列响应样例。

- GET `/adminapi/order/sheet_info` 返回平台默认模板 express_temp_id、发件人 to_name、快递公司主键 id、电话 to_tel 和地址 to_add。均为字符串，未配置的值为空。必须另外持有 waybill_sender.view，不能通过查模板取得发件资料。HEAD 同样鉴权。拒绝附加参数，指定公司必须启用且展示。
- GET `/adminapi/order/express/temp?com=SF` 只接受单一公司编码 com，要求 waybill_templates.view。静态路由优先于运单编号，未传公司编码仍返回 400。拒绝预取、导航和跨站标记，HEAD 返回 405。先核对编码唯一且公司可见，读取云打印机是否已配置。经[已有服务商适配器](../src/services/waybill/CrmebOnePassWaybillProvider.ts#L260)查目录，结果为 data 中的 data 数组，每项只有 title、temp_id 和 pic。拒绝重复编号及带凭据、查询或片段的预览地址。不会通过模板接口访问预览图。
- 两条路径均要求平台管理员另有 order.manage 和 waybill.manage。独立授权不绑定旧数字菜单，事业部、供应商或门店身份均不可代用。拒绝请求正文及主体覆盖，响应禁止缓存。要求平台电子面单开关启用。只读 is_store=0 的指定字段，重复配置、非法值或缺少服务配置时失败。不会下发打印机编号、公司密钥、服务商凭据或订单数据。
- [查询实现](../src/services/admin/AdminLegacyWaybillRead.ts)在只读快照内复核身份、权限与到期时间。模板请求在数据库事务结束后发起，只查询固定的模板目录，按已有合同进行服务商认证，不创建发货或签发任务。返回结果前重新打开只读快照核对授权、公司及配置版本，发生变化时不返回旧结果。服务商异常按业务码 502 返回统一消息。
- [合成 HTTP 回归](../test/admin-legacy-waybill-http.test.ts)使用合成凭据和内存响应，核对实际请求地址、方法、版本、字段、禁用公司、外部响应异常和查询期间授权撤销。使用现行移动后台读取同一配置做比对。未访问真实服务商。

第 1432 和 2546 行的 expr_temp 与 express_temp 对应不同动作。商家寄件业务类型、已签发内容和文件下载另需证据。[供应商自用查询](supplier-api-remaining-evidence.md#供应商自用电子面单)按登录租户取值。平台代供应商查询时用哪一方的默认发件资料尚未证实。
