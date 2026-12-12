# 企微渠道码本地分类

[旧路由记录](../audit/legacy-route-authority.json)第 222 行声明 ChannelCate 资源，第 210 行将带原拼写的批量分类更新交给 ChannelCode/bactchMoveCate。[原管理页调查](../scripts/admin-work-frontend-parity-audit.ts#L101)明确批量设置分类。[现行调用端](../../view/admin-ts/src/api/enterpriseWechat.ts#L175)和[目录服务](../src/services/work/EnterpriseWechatCatalogService.ts#L1111)确定平台分类范围、名称、排序和渠道的 cate_id 筛选规则。渠道配置与外部二维码是[导入快照](../scripts/data-migration/manifest.ts#L511)。本批修改本地分类关系，不操作企微的联系方式、轮值、限额、欢迎语、二维码或成员。

## 输入与版本

旧版写入及表单请求包不完整。以下是依据表结构、列表和批量分类用途给出的 TS 兼容合同。请求省略前缀 `/adminapi/work/channel/`，拒绝查询参数。写入仅收不超过 8 KiB 的 UTF-8 JSON 对象，拒绝重复键和多余字段。

| 请求 | 行为 |
| --- | --- |
| GET `cate/create` | 返回 title、method、action、rules，其中 name 为空、sort 默认 0。 |
| GET `cate/:id/edit` | 回填本地根分类名称和排序，另含整行内容版本 version。 |
| POST `cate` | name 去前后空白，非空且最多 255 个码点。sort 为非负 int32。由服务固定平台主体、类别与创建时间。 |
| PUT `cate/:id` | 要求 name、sort 和 version。只改名称及排序，保留原有可见性和扩展字段。 |
| DELETE `cate/:id` | 要求 version。仍有子级、现役或归档渠道引用时返回 409。 |
| POST `code/bactch/cate` | 明确提交 ids 正整数数组或逗号串，原始项最多 100 个，去重、排序。目标 cate_id 必填，明确给 0 移至未分类。逐条核实未删除渠道和原分类、目标分类的范围。只更新 cate_id。 |

原 GET `cate` 仍需 enterprise_wechat.view。新增六条仅限 division_id 为 0 的平台管理员，非超级管理员必须同时持有 enterprise_wechat.manage 和独立的 work_channel_category.manage。数字菜单不会新增专属授权。GET 与 HEAD 在只读快照内验证权限，所有结果均禁止缓存。分类归属沿用 category 的 group=4、type=0、owner_id=0、relation_id=0。仅编辑 pid=0 的根项。无权、缺失或不在分类范围的目标均不返回原值。其他组同名不会造成冲突。平台同类同名按数据库小写与去空格后比较，拒绝新增或改成重复名。

写事务取得管理员权限屏障和分类表写锁。新增和删除时还锁住渠道表核对悬空引用。批移时按主键加行锁，遇到任一不可用记录整批失败。返回 `{id,changed}`，id 是分类 ID，changed 是实际变更行数。同值更新或重放相同移动不产生额外审计。PUT 和 DELETE 版本冲突返回 409，过期后须重读。缺失或不可用返回 404。批移按锁定时的当前分类执行，不提供跨中间修改的请求回执。变更后立即检查延迟约束，回读业务行、审计和当前权限，失败回滚。

[HTTP 回归](../test/admin-legacy-work-category-http.test.ts)实际提交表单，检查分类及筛选回读，校验主体、重名、归档、撤权、审计被吞、延迟篡改和错别名。原 `/work/channel_code` 远端管理动作仍由原 501 守卫拒绝。
