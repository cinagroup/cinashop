# 旧优惠券接口与拼团导出

范围取自 `audit/legacy-route-authority.json` 中的 HTTP 方法、路径与目标。字段和事务分别沿用 [发行合同](admin-coupon-issue-contract.md)、[模板合同](admin-coupon-template-contract.md) 和 [拼团合同](admin-combination-contract.md)。当前 Admin 页面继续走原有现代路径。下表说明旧路径如何进入相同服务，不作为旧 PHP 每个表单字段的逐字兼容证明。

## 优惠券

下列路径相对于 `/adminapi/marketing/coupon/`。所有请求禁止缓存，读取不接受正文，命令不接受查询参数。只有独立的 HTTP 权限判定新增了这些路径，数字菜单不因此升级。

| HTTP | 路径 | 权限 | 行为 |
|---|---|---|---|
| GET | `grant` | `coupon.view` | 与 `released` 的旧目标相同，读取发行列表，不执行赠券 |
| GET | `copy/:id` | `coupon.view` | 单条发行的独立复制草稿，包含源版本 |
| GET | `released/issue_log/:id` | `coupon_record.view` | 普通券按领取日志，会员券按持券快照，保留重复和缺失用户 |
| GET | `user` | `coupon_record.view` | 全局持券历史，按 status、nickname、coupon_title 查找。只返回记录服务的展示字段 |
| POST | `save_coupon` | `coupon.manage` | 新建或按源版本复制，始终产生独立发行 |
| PUT | `released/status/:id` | `coupon.manage` | 按版本设置 0 或 1 |
| DELETE | `released/:id` | `coupon.manage` | 软删和停止领取，保留历史 |
| POST | `save` | `coupon_template.manage` | 创建模板 |
| PUT | `status/:id` | `coupon_template.manage` | 模板失效，仅停止有来源证明的关联发行 |
| DELETE | `del/:id` | `coupon_template.manage` | 按版本删除模板 |
| POST | `issue/:id` | `coupon_template_issue.manage` 及 `coupon_template.view` | 发布模板，路径为唯一模板身份，拒绝正文再次指定 template_id |

写入接受至多 16 KiB 的 UTF-8 JSON 对象，拒绝重名字段。命令保留原服务的请求 UUID、版本、行锁、结果复核及事务内日志。全局领取列表的总数和行使用同一只读快照。未知来源码（包括对象原型上的名字）统一映射为其他获取方式。旧的 GET 状态切换、生成动态表单和向指定用户赠券不在此批。

## 拼团导出

`GET /adminapi/export/storeCombination` 独立要求 `combination_export.view`。复用完整导出清单，原表字段来自当前基础商品、活动及团长和成员统计。响应包含列名、键、页、行、快照和总字节数。后续页必须保持快照，数据变化后从首页重取。只读事务、公式前缀处理、10 万行以及 16 MiB 总量限制与现有导出一致。

单机隔离测试见 `test/admin-legacy-coupon-http.test.ts` 和 `test/admin-combination-legacy-export-http.test.ts`。使用真实 JWT、合成角色、PGlite 和业务 SQL，未连接实际用户、支付渠道或远端数据库。
