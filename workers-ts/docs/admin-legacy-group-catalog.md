# 后台系统数据组定义读取

[旧路由清单](../audit/legacy-route-authority.json) 把 `setting/group_all` 指向 `SystemGroup/getGroup`，把 `setting/group` 资源指向 `v1.system.config.SystemGroup`。这里读取组定义。单条组数据属于另一个控制器 `SystemGroupData`，已确认的空动作仍单列。

[迁移清单](../scripts/data-migration/manifest.ts) 保存 [system_group](../src/models/schema/catalog_templates.ts) 的 fields 文本，实际值在 system_group_data。搜索范围依据[后台系统页核对](../scripts/admin-system-frontend-parity-audit.ts)。字段投影采用[签到配置](../src/services/admin/AdminSignDayConfigService.ts)和[运营组输入](../src/services/admin/AdminOperationalGroupDataInput.ts)已识别的名称、键和类型。以下给出 TS 调用合同，未取得原页面的完整响应样本。

| GET 或 HEAD，前缀 /adminapi/setting | 输入与返回 |
| --- | --- |
| `group` | page 默认 1，limit 默认 20、上限 100，偏移最多 10000。cate_id 支持 0 和正整数。keyword 去除首尾空白后最多 100 个码点，在名称、简介和配置键上忽略大小写、按字面量包含匹配。按正 ID 倒序返回 list、count、page、limit。 |
| `group_all` | 无参数。按正 ID 升序提供 id、cate_id、name、config_name 及 value、label 选项。超过 5000 条返回 503，避免返回不完整的选项。 |
| `group/:id` | 正整数 ID，无查询参数。返回组元数据、简介及 fields 数组。空定义为 []，缺失返回 404。字段文本上限 64 KiB，最多 128 项，重复 JSON 键、重复字段键或异常结构返回 409。仅返回 name、title、type，省略选项、默认值和底层 JSON。 |

三个入口都要求独立的 `group_definition.view`，配置、运营图和数字菜单无隐式授权。使用私有禁缓存响应和只读快照，校验实时权限和会话期限。拒绝未知或重复输入。列表和选项不解码字段，所有入口均不读取任何组值。通用编辑和删除仍缺字段变更对既有值及引用的保护合同。

[HTTP 回归](../test/admin-legacy-group-catalog-http.test.ts) 使用合成 PostgreSQL 表验证搜索、分页、选项、异常定义、敏感字段隔离和授权边界。

## 创建运营图片组定义

[原第 1934 行的资源](../audit/legacy-route-authority.json#L12066)、[已签入的添加请求](admin-city-group-author-evidence.md#系统数据组定义)和[六个运营组的字段与消费者](admin-operational-group-data-20261013.md#原合同与第一方消费者)共同限定本批范围。旧添加请求把方法、地址和数据交给调用端，未取得完整旧表单。这里按已证实的六组创建，其他名称和自定义控件不开放。

* GET 或 HEAD `/adminapi/setting/group/create` 可用单一 config_name 预选。限未建立的六组，返回可选项、固定结构和 POST 表单。已存在、同名重复或没有缺失组时返回冲突。不修改已有组，包括含有损坏定义的组。
* POST `/adminapi/setting/group` 只接收 4096 字节内的 UTF-8 JSON。按 rules 提交 config_name、name、info、cate_id、revision 和 request_id。名称非空，最多 50 个码点，简介最多 256 个码点。新组按表默认使用未分类的 0，结构固定为图片上传、说明与链接输入。以数据库分配的 ID 返回 id、config_name、request_id、replayed。没有创建图片、菜单或组内记录。
* 两项需要平台管理员的 group_creation.manage、group_definition.view、operational_group.manage 和 config.manage。数字菜单不继承创建权限。[创建服务](../src/services/admin/AdminLegacyGroupCreation.ts)在权限屏障和创建锁内复核可用组和版本。写入时锁定组内记录表，新分配的 ID 若对应任何历史孤立值，整笔回滚。重放只接受同一账号和同一载荷，复核定义和权限，不删除或覆盖后续添加的内容。
* [合成 HTTP 联测](../test/admin-legacy-group-creation-http.test.ts)逐个创建六组并调用实际组详情、表头和录入表单。覆盖历史孤立行、过期表单、数字菜单、越域字段、审计异常和写后撤权。普通目录回归继续拒绝只读者提交新建。
