# 后台系统数据组定义读取

[旧路由清单](../audit/legacy-route-authority.json) 把 `setting/group_all` 指向 `SystemGroup/getGroup`，把 `setting/group` 资源指向 `v1.system.config.SystemGroup`。这里读取组定义。单条组数据属于另一个控制器 `SystemGroupData`，已确认的空动作仍单列。

[迁移清单](../scripts/data-migration/manifest.ts) 保存 [system_group](../src/models/schema/catalog_templates.ts) 的 fields 文本，实际值在 system_group_data。搜索范围依据[后台系统页核对](../scripts/admin-system-frontend-parity-audit.ts)。字段投影采用[签到配置](../src/services/admin/AdminSignDayConfigService.ts)和[运营组输入](../src/services/admin/AdminOperationalGroupDataInput.ts)已识别的名称、键和类型。以下给出 TS 调用合同，未取得原页面的完整响应样本。

| GET 或 HEAD，前缀 /adminapi/setting | 输入与返回 |
| --- | --- |
| `group` | page 默认 1，limit 默认 20、上限 100，偏移最多 10000。cate_id 支持 0 和正整数。keyword 去除首尾空白后最多 100 个码点，在名称、简介和配置键上忽略大小写、按字面量包含匹配。按正 ID 倒序返回 list、count、page、limit。 |
| `group_all` | 无参数。按正 ID 升序提供 id、cate_id、name、config_name 及 value、label 选项。超过 5000 条返回 503，避免返回不完整的选项。 |
| `group/:id` | 正整数 ID，无查询参数。返回组元数据、简介及 fields 数组。空定义为 []，缺失返回 404。字段文本上限 64 KiB，最多 128 项，重复 JSON 键、重复字段键或异常结构返回 409。仅返回 name、title、type，省略选项、默认值和底层 JSON。 |

三个入口都要求独立的 `group_definition.view`，配置、运营图和数字菜单无隐式授权。使用私有禁缓存响应和只读快照，校验实时权限和会话期限。拒绝未知或重复输入。列表和选项不解码字段，所有入口均不读取任何组值。名称和简介编辑另需独立权限。动态结构变更及删除仍缺既有值和引用的保护合同。

[HTTP 回归](../test/admin-legacy-group-catalog-http.test.ts) 使用合成 PostgreSQL 表验证搜索、分页、选项、异常定义、敏感字段隔离和授权边界。

## 创建运营图片组定义

[原第 1934 行的资源](../audit/legacy-route-authority.json#L12066)、[已签入的添加请求](admin-city-group-author-evidence.md#系统数据组定义)和[六个运营组的字段与消费者](admin-operational-group-data-20261013.md#原合同与第一方消费者)共同限定本批范围。旧添加请求把方法、地址和数据交给调用端，未取得完整旧表单。这里按已证实的六组创建，其他名称和自定义控件不开放。

* GET 或 HEAD `/adminapi/setting/group/create` 可用单一 config_name 预选。限未建立的六组，返回可选项、固定结构和 POST 表单。已存在、同名重复或没有缺失组时返回冲突。不修改已有组，包括含有损坏定义的组。
* POST `/adminapi/setting/group` 只接收 4096 字节内的 UTF-8 JSON。按 rules 提交 config_name、name、info、cate_id、revision 和 request_id。名称非空，最多 50 个码点，简介最多 256 个码点。新组按表默认使用未分类的 0，结构固定为图片上传、说明与链接输入。以数据库分配的 ID 返回 id、config_name、request_id、replayed。没有创建图片、菜单或组内记录。
* 两项需要平台管理员的 group_creation.manage、group_definition.view、operational_group.manage 和 config.manage。数字菜单不继承创建权限。[创建服务](../src/services/admin/AdminLegacyGroupCreation.ts)在权限屏障和创建锁内复核可用组和版本。写入时锁定组内记录表，新分配的 ID 若对应任何历史孤立值，整笔回滚。重放只接受同一账号和同一载荷，复核定义和权限，不删除或覆盖后续添加的内容。
* [合成 HTTP 联测](../test/admin-legacy-group-creation-http.test.ts)逐个创建六组并调用实际组详情、表头和录入表单。覆盖历史孤立行、过期表单、数字菜单、越域字段、审计异常和写后撤权。普通目录回归继续拒绝只读者提交新建。

## 编辑数据组名称和简介

[旧资源路由](../audit/legacy-route-authority.json#L12103)和[调用证据](admin-city-group-author-evidence.md#系统数据组定义)确认表单和 PUT 目标。已有目录和图片组创建服务使用 name、info 两项展示字段。没有旧编辑页逐字段样本，下面是给请求端的受限合同。尚未证明迁移已有值和业务引用的规则，编辑器不可重命名配置键、移动分类、添加控件或变更动态结构。

- GET 或 HEAD `/adminapi/setting/group/:id/edit` 要求正整数编号，无查询参数。需要平台管理员的 group_metadata.manage、group_definition.view、config.manage。数字菜单、组创建与条目录入均不继承编辑权。禁止缓存。只读快照内核实权限、期限、字段定义有效性和长度，缺记录返回 404，损坏定义返回 409。返回 action、method、rules 及只读的 id、config_name、cate_id，不返回控件参数、默认值或组内数据。
- 按 rules 取 name、info、revision 和 request_id，使用 UTF-8 JSON 原样提交 PUT `/adminapi/setting/group/:id`，上限 4096 字节。名称非空，至多 50 个码点。简介可空，至多 256 个码点。拒绝额外字段、重复键、租户头和控制字符。[处理器](../src/controllers/api/v1/AdminLegacyGroupCatalogController.ts)不接受创建和删除语义。
- [服务](../src/services/admin/AdminLegacyGroupMetadata.ts)对完整存储行、行版本和会话签名。管理员权限锁、请求号锁及行锁下更新两列，原始 JSON 字节、选项和配置标识均保留。写入审计后复查行、权限和期限。返回 id、request_id、replayed。仅同一会话相同请求且最终版本未变可重放，其他版本冲突返回 409。无需也没有对条目表的写入。
- 默认角色仅有锁行所需的 UPDATE(id)。目标连接还需单独授予名称与简介的列权限，并选择 ADMIN_GROUP_METADATA_WRITER 做[独立权限检查](../src/migrations/adminCatalogWriters.ts)。无数据库写权限时返回 503。此选项不会授权，也不会改变历史或普通审计。未实施真实授权，未在目标 PG16 验收。
- [HTTP 联测](../test/admin-legacy-group-metadata-http.test.ts)覆盖权限、只读预填、回读、重放、隐藏字段漂移、越域提交和审计异常回滚。[隔离权限测试](../test/admin-group-metadata-writer.test.ts)检查缺列授权、额外授权、结构变化和默认角色。单连接测试不能证明多会话并发顺序。

## 撤销本次创建的空组

[旧路由](../audit/legacy-route-authority.json)第 1934 行展开的 `DELETE /adminapi/setting/group/:id` 指向数据组定义。缺少旧方法删除历史数据和业务引用的规则，因此限定为撤销上面的六种运营图片组创建。`id` 取创建回执的定义主键。组内条目、用户分组、其他固定组与旧目录没有删除入口。

- [后台客户端](../../view/admin-ts/src/api/groupDefinition.ts)读取创建表单、提交并核对回执。操作员按配置名确认撤销后，原 `request_id` 放入 `Idempotency-Key`，带双引号的 `undo` 放入 `If-Match`。拒绝正文、查询串、主体和方法覆盖。客户端已联测，未恢复旧管理页面。
- [创建和撤销服务](../src/services/admin/AdminLegacyGroupCreation.ts)要求平台根管理员，或同时持有 `group_removal.manage`、`group_creation.manage`、`group_definition.view`、`operational_group.manage`、`config.manage`。数字菜单与元数据编辑权限不推导撤销权。只有创建时已具备权限才会生成 v2 回执。v1 创建日志仍可核验原提交，重试不补发撤销凭据。
- 校验原会话、管理员、请求、完整定义和行版本。使用与创建相同的事务锁，锁定组行和组内数据表。存在任意状态条目或该配置名有 `operational_group_data` 操作历史时拒绝。定义或日志变化、撤权及异常全部回滚。保留历史日志。删除回执绑定原主键，重复请求不会碰到同名新组。
- [合成 HTTP 测试](../test/admin-legacy-group-creation-http.test.ts)覆盖旧权限、回执重放、同值重建、隐藏条目、历史写入、审计失败和客户端调用。没有变更默认数据库权限或向元数据编辑身份授予删除权。缺少数据库权限时返回 503。未验证托管身份和真实并发。
