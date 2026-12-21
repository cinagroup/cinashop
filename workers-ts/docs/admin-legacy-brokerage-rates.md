# 分销设置中的一二级返佣比例

[路由清单](../audit/legacy-route-authority.json#L5182)第 269、271 行对应 `SystemConfig/edit_basics` 和 `save_basics`。[已提交的安装数据快照](../audit/wechat-menu-author-source-binding-20261027.json)有以下直接证据。

- 菜单 28 的路径是 `/admin/setting/system_config_retail/2/9`，835 和 836 分别为分销设置表单 GET 与提交 POST。
- 总平台 9 为 `fenxiao`，其下 76 是分销模式，77 是 `brokerage_set` 返佣设置，78 是提现设置。
- 77 下字段 49、87 分别是 `store_brokerage_ratio`、`store_brokerage_two`，均为 text/input，范围为 0 到 100。这里按平台键和所属分类定位，不要求导入后字段主键不变。

[后台服务](../src/services/admin/AdminLegacyBrokerageRates.ts)只开放这两个比例。未确认旧页的完整序列化字段和冲突处理协议。下述版本校验、专用授权及请求标识是 TS 兼容约定。未接入自购、分销模式、提现、海报、重置绑定或任何订单支付。既有订单和已入账佣金保持原值。

## 调用和响应

- 平台管理员同时需要 `brokerage_rates.manage`、`distribution.manage` 和 `config.manage`，或具备平台超级管理员身份。排除事业部和主体覆盖请求。数字菜单、等级管理和其他配置操作不能替代专用授权。响应禁止缓存。
- `GET /adminapi/agent/config/edit_basics?tab_id=77` 在可重复读的只读事务中获取表单。返回标题、相对路径 `agent/config/save_basics`、POST 方法和 `rules`。隐藏字段为数字 `tab_id`、`revision` 和 `request_id`，两项百分比为两位小数字符串。隐藏、重复、缺失、跨分类或损坏的配置不提供表单。门店同名记录不参与。
- `POST /adminapi/agent/config/save_basics` 只接收上述五个字段。正文为最多 2048 字节的 UTF-8 JSON 对象，不接受查询、重复字段或额外配置。比例为十进制字符串，最多两位小数。使用[订单计算](../src/services/order/OrderBrokerageService.ts)的基点和上浮函数，分别取启用且未删除等级的一、二级最高上浮。基本比例及上浮后的两级合计均不得超过 100%。缓存按键删除，如果新旧两项混用会扩大超限风险，需先下调，确认生效后再上调。
- 版本绑定操作者、会话、父子分类、配置行和当前上浮上限。复用[等级目录](../src/services/admin/AdminDistributorLevelService.ts)的写锁，与[积分抵扣设置](../src/services/admin/AdminLegacyIntegralSettings.ts)共用[配置提交和回执](../src/services/admin/AdminLegacySettingsWrite.ts)。只更新有变化的值，在同一事务复核配置、审计和权限。冲突返回 409。提交成功返回 `committed,revision,request_id,replayed,cache_status`。缓存清理失败为 `pending`，原请求重试复用已提交回执并重新清理两个键，不重复写入。并发读取和 KV 传播仍可能出现短时旧值。
- [合成 HTTP 测试](../test/admin-legacy-brokerage-rates-http.test.ts)覆盖数字权限、等级叠加、归属、字段、重放、缓存故障、回滚，以及从实际配置 DAO 读回后用订单计价函数复算。未连接外部 KV 或处理真实交易。
