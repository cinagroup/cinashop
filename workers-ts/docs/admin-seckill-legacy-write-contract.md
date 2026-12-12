# Admin 秒杀时段和父活动旧写入路径

[旧路由清单](../audit/legacy-route-authority.json) 第 1030、1032、1034、1046、1048、1050 行源记录对应下列六个入口。路径相对 `/adminapi/marketing/seckill`。保留[读取合同](admin-seckill-legacy-read-contract.md)中的独立角色及数字菜单隔离。

| 业务 | 保存 | 启停 | 删除 | 权限 |
| --- | --- | --- | --- | --- |
| 每日时段 | `POST /time/:id` | `PUT /time/set_status/:id/:status` | `DELETE /time/:id` | `seckill_time.manage` |
| 父活动 | `POST /:id` | `PUT /set_status/:id/:status` | `DELETE /:id` | `seckill_activity.manage` |

## 调用与边界

- 两条保存路径仅在 ID 字面值为 `0` 时创建。更新、启停和删除只接收十进制正整数 ID，最大 2147483647。状态直接由路径 `0` 或 `1` 决定，正文不得重复指定。所有写入拒绝查询参数、路径编码别名和非 JSON 正文。使用 UTF-8 JSON 对象，嵌套键也不能重复。时段保存最多 8192 字节，父活动保存最多 768000 字节，启停和删除最多 1024 字节。
- 所有命令需要 UUID `request_id`。非创建操作另需当前 `revision`，从 `GET /time/create/:id` 或 `GET /:id` 的当前版本读取。启停和删除正文只包含这两项。成功返回业务码 200，`data` 为 `{id}`。参数无效、版本过期或请求标识冲突返回业务码 400，目标不存在返回 404。未登录、无权限和系统故障继续走统一异常处理，所有响应禁止共享缓存。
- 时段沿用 [seckillTime.ts](../../view/admin-ts/src/api/seckillTime.ts) 的 `title,start_time,end_time,pic,describe,status`。校验半开区间、包含隐藏项的重叠、启用上限及素材归属。删除前检查未结束父活动及子商品的占用。
- 父活动沿用 [seckillActivity.ts](../../view/admin-ts/src/api/seckillActivity.ts) 的 `name,start_day,end_day,time_ids,num,once_num,image,status,products` 和明确的子商品、基础商品、活动 SKU 与基础 SKU 身份。后端校验限购、上海日期、场次、库存和额度，原位编辑并保留已售身份。启停级联子商品，删除软删关联记录。通用 `activity.manage` 和统计角色不能执行这两个模块的写入。
- 旧路径与现代路径共用现有领域服务、读已提交事务、引用锁、管理员日志和重放记录。同操作者、操作、目标、版本和有效载荷的重试只返回原 ID。日志写入失败会回滚同一事务的业务变更，数据库序列可能保留间隙。

## 证据范围

[父活动调查](admin-seckill-parent-contract.md)记录了父表单使用 `POST /0`、正数编辑及旧 PHP 重复注册。按已提交路由清单的 `StoreActivitySeckill` 处理父活动写入。时段旧记录只有 `StoreSeckillTime/save` 一个动态保存入口，旧页面支持新增与编辑，当前 [时段客户端](../../view/admin-ts/src/api/seckillTime.ts) 以 ID 0 区分创建。这里采用相同约定。未取得旧时段动态表单的实际提交包，不能确认 PHP 各字段的编码细节。

本批兼容原路径与业务动作，保留当前的版本化写入合同。旧表单的 `section_data`、`seckill_ids[].attrValue` 缺少当前版本和稳定 SKU 身份，不能用来覆盖商品规格、成本或库存。不会根据旧商品 ID 猜测子商品或自动读取最新版本代替操作者确认。现有 Admin 客户端继续使用现代路径。

[合成 HTTP 测试](../test/admin-seckill-legacy-write-http.test.ts)覆盖授权、错误版本与重放、时段占用、启停、删除、字段覆盖和审计失败回滚。PGlite 中用相同的表锁语句代替受限固定函数，原生权限、跨连接竞争和托管执行仍需独立验证。托管读取用例同时验证无权限、缺少写入正文不能改变数据。
