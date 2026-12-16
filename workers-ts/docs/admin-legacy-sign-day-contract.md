# 旧签到天数组的受限读写与相邻设置缺项

## 证据与范围

`audit/legacy-route-authority.json` 的 Admin 1826、1828、1894 行把 `/adminapi/setting/sign_data` 指向 `SystemGroupData`。已提交的[旧页面调查](admin-marketing-config-legacy-source-20260930.md)第 183 行确认调用方使用 `setting/sign_data`，管理的是 `system_group.config_name=sign_day_num`。安装时的 55 仅为示例。沿用[签到天数组](admin-sign-day-config.md)的固定字段、历史 JSON 兼容和版本规则，表格与动态表单参照[组合数据编辑器](admin-operational-group-data-20261013.md)。`view/admin-ts/src/api/signDayConfig.ts` 继续使用现代接口。

只管理签到展示文案和展示积分。真实发放仍受原签到算法、开关和奖励表控制。这里不改签到行为、用户积分、主题或其他配置。所有响应禁止缓存。

## 实际入口

下列后缀均相对于 `/adminapi/setting/sign_data`。GET 和 HEAD 需要 `sign_day_config.view`，写入需要 `sign_day_config.manage`。保留管理继承查看和原 154 菜单的精确授权。普通系统配置、组合数据、优惠券及复制的旧接口菜单均不新增签到权限。

| 方法与后缀 | 输入和结果 |
| --- | --- |
| GET 根路径 | 可选 `page`、`limit`、`status`。按排序值和 ID 降序，先筛选再分页。返回 `gid,config_name,list,count,page,limit,revision`。版本覆盖全组。 |
| GET `/header` | 返回 `{header}`。业务列按数据库字段顺序和标题生成，仅允许 `day` 和 `sign_num` 两项输入。 |
| GET `/create` | 返回添加表单、当前组版本和请求号。含隐藏条目已满七项时拒绝。 |
| GET `/:id/edit` | 只返回本组条目的编辑表单、行版本和请求号。拒绝其他组的 ID。 |
| POST 根路径 | 全组版本及完整的 `day,sign_num,sort,status`，新增一项。 |
| PUT `/:id` | 行版本及上述四项，编辑并保留原组、创建时间和可解析的历史扩展字段。 |
| PUT `/set_status/:id/:status` | 行版本和路径状态 0 或 1。若正文提供状态则必须一致，异常历史条目修复前不能显示。 |
| DELETE `/:id` | 行版本，仅删除当前组内的目标条目。 |

读接口可附带 `gid` 和 `config_name`，必须与当前唯一签到组一致。分页默认第 1 页 20 项，最多 100 项及偏移 5000。最多读取 100 条历史项。行投影为 `id,gid,day,sign_num,sort,status,add_time,revision,issues`。不返回旧 `pp/ll`、图片、字段扩展、分组说明或原始 JSON。损坏值按现行规则给出空值及诊断。

写入仅接受无查询参数、最多 4096 字节的 UTF-8 JSON 对象，拒绝未知和重复键。要求实际 `gid`、`request_id` UUID 及 `revision`。可选 `config_name` 只能为固定名称。动态表单将这三项必需信息作为隐藏字段返回。旧版数字字符串可按规范十进制写入，`sign_num` 必须为正整数，`sort` 非负，`status` 为 0 或 1。原样保留 1 至 64 个字符的非空文案。

## 事务与失败

- 管理员权限在限时、只读、可重复读事务内复查。旧入口不创建缺失分组，不重建字段。重复定义、不兼容字段、错组或不存在的行均拒绝。
- 写入沿用管理员权限屏障、原签到事务锁、组行共享锁及组数据表锁。锁后复核当前组与字段，连回执重放也校验组身份。新增和编辑分别核对全组或行版本。写后复查数据、日志和权限，审计失败或晚期撤权会一起回滚。
- 现代和旧入口共用请求号、规范载荷摘要与 `{operation,id,request_id,payload_hash}` 回执。同一管理员相同操作可跨入口重放，不同管理员、内容或操作不能复用请求号。状态操作的审计方法按首次实际提交记录为 PUT 或 PATCH。无权返回业务状态 400011，输入、版本或重放冲突为 400，缺失或错组为 404，字段定义损坏为 503。
- `test/admin-legacy-sign-day-http.test.ts` 使用合成 JWT 与隔离 PGlite，覆盖八个入口、鉴权、错组、旧菜单、表单、排序、七项限制、异常定义、跨入口重放、审计失败与撤权回滚。现代签到及运营图片用例独立复核。

## 保留项目

后续更新：第 2 项四组已按[固定组历史读取合同](admin-group-history.md)接入列表和表头，以下历史说明保留，未据此开放写操作。

1. **明确空方法**。组合数据合同第 32 行记录 `SystemGroupData.read($id)` 原为空方法。六个同目标的裸 GET `/setting/{group,sign,seckill,order,usermenu,poster}_data/:id` 不接成现代详情。带 `/edit` 的表单另有独立依据。
2. **缺少固定组与授权证据**。`audit/admin-frontend-inventory-current.json` 记录订单详情动态图、个人中心菜单和分销海报页面，但标题不能确定对应写入组及字段。现有个人中心整体保存同时覆盖 `member`、`routine_my_menus` 和 `routine_my_banner`。海报读取还区分 `spread_banner` 与 `routine_spread_banner` 回退。秒杀时段现行存于 `store_seckill_time`。尚不能据此把四个通用别名指向这些表或开放整组编辑。`/setting/group_all` 的通用组目录也不能缩成六组运营图片后宣称完整。
3. **旧普通等级目标缺失**。[普通会员等级合同](php-ts-level-author-20261026.md)第 11 行说明旧任务入口已注释，`UserLevel/task` 和 `read` 原目标缺失，任意字段 `set_value` 不恢复。分销等级任务的权限、表和业务均独立。
4. **积分基础设置的历史缺口**。Admin 1095、1097 行是 `GET /marketing/integral_config/edit_basics` 和 `POST /marketing/integral_config/save_basics`。旧页面调查第 26 至 34、63 至 67、137 至 153 行确认菜单 79 对应 type 3、tab 11，动作菜单为 837、838。同一读取地址也曾由无入口的优惠券别名请求站点 tab 26。旧保存收集全部 POST 键，未限定 tab，未调用 `checkParam`。跨域行为涉及配置缓存、库存重算、分销绑定和上传设置。`CheckoutPricingSources` 中的抵扣键仅证明消费，积分分类、批量商品、日志、统计、签到等权限均不等于积分设置管理。尚缺 tab 11 的完整有效字段、字段校验和副作用清单、精确权限及受限保存协议。第四十九批已限定为[五个抵扣字段](admin-finance-and-point-form-evidence.md#第四十九批的积分抵扣表单)并单独授权，不委托通用配置或微信基础设置。
