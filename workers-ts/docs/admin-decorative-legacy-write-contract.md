# 活动边框与背景的旧写入路径

路由依据为 `audit/legacy-route-authority.json` 所载旧 Admin 路由第 1187、1191、1198、1202 行。字段、权限与事务沿用 [活动边框](admin-activity-frame-route-contract.md) 和 [活动背景](admin-activity-background-route-contract.md) 的 TS 合同，以及现有编辑器提交的版本化请求。旧调用方需要传入下述请求标识与版本，没有无版本覆盖入口。

| /adminapi/marketing 下的路径 | 权限 | 对象 |
| --- | --- | --- |
| POST `activity_frame/save/:id` 和 DELETE `activity_frame/del/:id` | `activity_frame.manage` | 边框，类型 5 |
| POST `activity_background/save/:id` 和 DELETE `activity_background/del/:id` | `activity_background.manage` | 背景，类型 6 |

只接受没有查询参数的规范路径和至多 768000 字节的 UTF-8 JSON 对象。拒绝重复字段。仅 POST 的字面量 `0` 新建，其他 ID 必须是正 int32。数字菜单 1541、1542 保留只读权限，1543、1546 仍需与创建页路径及权限名准确配对。普通活动和另一类型的管理权限不能写入。

保存提交 `name`、`image`、上海时间起止数组 `section_time` 和商品范围 `product_partake_type`，可附 `sort`、`status`、`product_id`、`brand_id`、`store_label_id`。所有操作要求 UUID `request_id`。修改和删除另需从旧 `info/:id` 或列表取得的 `revision`。删除仅接受这两个字段。成功响应的 `data` 为 `{ id }`。无权、格式错误或找不到平台根记录分别返回业务码 400011、400、404。陈旧版本或冲突的请求标识返回 HTTP 409。

根记录、商品范围和操作日志同事务写入。同一管理员、类型、操作、目标及相同规范化载荷的重试复用结果。删除只软删根记录和同类型子记录。[旧 GET 启停](admin-legacy-marketing-status-contract.md) 另要求同源显式确认、操作标识及版本。未增加 `/api/admin` 下的下划线路径。

`test/admin-decorative-legacy-write-http.test.ts` 用合成 JWT、角色、菜单和 PGlite 验证以上行为，含日志写入异常时回滚并可重试。原读取测试继续检查只读角色、异常请求和未确认的状态变更均不写库。托管 PG16 仍须独立运行。
