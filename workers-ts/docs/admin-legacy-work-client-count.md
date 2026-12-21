# 企业微信历史客户去重计数

[旧路由快照](../audit/legacy-route-authority.json#L4642)确认 `POST /adminapi/work/client/count` 指向 `Client/count`。[旧客户页与群发页调查](../scripts/admin-work-frontend-parity-audit.ts#L114)确认成员选择及客户筛选。[可见客户核对 SQL](../test/integration/EnterpriseWechatContextAuditWorker.ts#L163)按有效成员关系统计不同客户。旧 POST 的具体键名和返回样本尚未核实。本批按现有[成员目录](../src/services/work/EnterpriseWechatCatalogService.ts#L612)返回的本地 id 提供所选成员的客户人数预览。未接入标签、时间或群发提交，传入其他筛选会报错。

* 沿用平台 `work_history.view` 和 `enterprise_wechat.view`，目录管理可继承目录查看。事务内复核两项权限、会话和期限。拒绝事业部、关联主体、数字菜单扩大授权和租户请求头。POST 仅用于传递选择列表，响应禁止缓存。
* [控制器](../src/controllers/api/v1/AdminLegacyWorkClientCountController.ts)只接受无查询参数的 UTF-8 JSON 对象，最多 4096 字节。例如 `{"member_ids":[11,12]}`。编号须为正 int32 或无前导零的对应十进制字符串，限 1 至 100 个。未知字段、重复键及规范化后重复的编号均返回业务状态 400。
* [统计服务](../src/services/admin/AdminLegacyWorkClientCount.ts)在只读可重复读快照中核实唯一的平台企业配置。成员须全部属于本企业，启用且在职，企微员工标识唯一。新成员或客户来源已启用、存在新投影或对应记录、配置或任一成员不可确认时整次返回 404。不会回退到另一份目录。
* 仅统计同企业的未删除客户及有效跟进关系。按 `work_client.id` 去重，同一客户被两名所选员工跟进只算一次。绑定同一商城 UID 的不同客户分别计数。没有客户的有效选择返回 0。成功数据只含 `count`、`member_count` 和 `catalog_authority=postgresql_imported_history`。不读取客户资料字段，不调用远端或写入队列。
* [合成测试](../test/admin-legacy-work-client-count-http.test.ts)从成员目录选择员工，核对客户归属、双重删除条件、越权、撤权、来源切换与只读边界。原同步和批量标签动作保持 501。
