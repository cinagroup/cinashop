# 旧组合数据列表和表头

四个入口都在 `/adminapi/setting/` 下，GET 基础路径返回列表，GET `/header` 返回字段展示定义。二者均要求平台管理员身份；非超级管理员须同时有 `group_definition.view` 和下列查看权，事业部账号不可访问。

| 路径 | 固定 config_name | 另需权限 | 允许的业务字段 |
| --- | --- | --- | --- |
| order_data | order_details_images | order.view | order_status、pic |
| poster_data | routine_spread_banner | distribution.view | pic |
| seckill_data | routine_seckill_time | seckill_time.view | time、continued |
| usermenu_data | routine_my_menus | user_center_design.view | name、pic、url、可选 type |

旧 `SystemGroupData.php` 按 gid 或 config_name 选组，旧管理页 `system/group/list.vue` 使用 gid。当前至少提供其中之一，若两者同时指定，名称和编号必须与路径的唯一规范组匹配。不得通过其他组编号读取数据。不存在的组不自动创建。字段定义不兼容、重复键、异常媒体或不可验证的条目不返回部分结果。只读事务内核对权限，输出不含原始 JSON、控件参数和未知字段。

列表按 PHP `SystemGroupDataDao::getGroupDataList` 的 sort、id 倒序排列。page 默认 1，limit 默认 20、最多 100，偏移最多 5000；status 空为全部，支持 0 和 1。返回 `list,count,gid,type,source`，`source` 明示 `system_group_data`。订单状态按 `SystemGroupDataServices.php:108-135` 展示为标签/编号。图片返回单元素数组，先核验平台素材归属。个人中心沿用历史菜单类型推断，地址校验保留客服入口 `/kefu/mobile_list`。

这是受限的历史读取，不表示配置已在消费端生效。个人中心整体保存可能覆盖菜单，分销海报可能优先使用 `spread_banner`，旧秒杀组不替代当前 `store_seckill_time`。分销海报和旧秒杀组的受控维护见下文。个人中心组仍仅允许读取，所有 PHP 空 `read` 动作仍待决。见[读取测试](../test/admin-group-history-http.test.ts)。

## 订单图片受控维护

`/adminapi/setting/order_data` 的 `GET /create?gid=…` 和 `GET /:id/edit?gid=…` 要求实际组 ID。仅支持唯一的 `order_details_images`、有明确选项的 select/radio 订单状态和单张 upload 图片。限 100 条，包括隐藏记录。非超级管理员除读取所需的两项授权外，还须具备 `config.manage` 和单独的 `order_images.manage`；拒绝事业部身份。

POST 基础路径和 PUT `/:id` 只接受表单的 `gid,request_id,revision,order_status,pic,sort,status`。PUT `/set_status/:id/:status` 和 DELETE `/:id` 使用编辑表单的前三个字段。请求为无查询参数的 UTF-8 JSON，最多 4096 字节。旧页面直接发出的无版本写请求需适配。图片为稳定地址，平台附件复核所有权；不接收临时签名。隐藏记录仍占用订单状态。只对组合数据写入，不改变订单状态，未验证新商城订单页面消费此配置。

签名版本绑定账号、会话、目标、组定义及全部条目。保存时复核权限、锁定定义行与数据表、校验版本和同组唯一性，在同一事务写审计并回读。相同账号和请求号的相同指令可重放原回执，不会再次写入；不同载荷冲突。见[HTTP 测试](../test/admin-order-images-http.test.ts)。

## 维护时复核

第六十六批按本地提交 `4e599caa` 的固定组资料和订单状态配置接入。显式提交空 config_name 即使 gid 正确也拒绝。原状态不再可选时拒绝签发编辑表单。事务回读校验创建时间，提交展示前再次核实图片。测试在审计触发器内更改创建时间并确认配置和回执一同回滚。

## 分销海报维护

第六十七批接入 `/adminapi/setting/poster_data` 的创建、编辑表单与新增、修改、显隐、删除。表单和前三个并发控制字段与订单图片一致，完整写入只另收 pic、sort 和 status。平台需同时有 group_definition.view、distribution.view、config.manage 和独立的 poster_images.manage，沿用超级管理员规则。历史列表仍可查看，系统配置 spread_banner 接管展示时拒绝操作备用组。只使用唯一的 routine_spread_banner，含隐藏最多 100 条，展示最多 30 条。

[海报维护](../src/services/admin/AdminPosterImages.ts)在同一事务锁定配置和组数据，检查组版本、请求号及平台素材归属，写后重新检查权限、配置、条目与附件。拒绝签名地址和跨主体素材。回执仅保留编号和摘要。[合成回归](../test/admin-poster-images-http.test.ts)通过[商城海报读取](../src/services/user/UserSpreadPosterDataService.ts)复核优先级、排序和签名，也覆盖审计期间附件归属变化。

## 旧秒杀组维护

第七十批接入 `/adminapi/setting/seckill_data` 的两张表单、创建、修改、显隐和删除。依据[路由快照](../audit/legacy-route-authority.json)、[固定组读取](../src/services/admin/AdminGroupHistory.ts)、[旧时段消费记录](admin-seckill-parent-contract.md#L117)和[组合数据编辑器](admin-operational-group-data-20261013.md)维护 `routine_seckill_time` 的 time 与 continued。该配置只影响旧组。当前商城活动时段仍由[现代时段管理](../src/services/admin/AdminSeckillTimeService.ts)负责，两个编号空间独立。

- 仅平台管理员，非超级管理员需 group_definition.view、config.manage、seckill_time.manage 和独立的 seckill_group.manage。数字菜单不能授予独立权限。
- GET create 和 GET :id/edit 按 gid 取表单，返回实际提交地址和方法、来源、会话绑定的全组版本、请求号。POST 根路径与 PUT :id 只收 gid、revision、request_id、time、continued、sort、status。PUT set_status/:id/:status 与 DELETE :id 只收前三项。无查询，UTF-8 JSON 不超过 4096 字节。单条空 read 继续保留。
- 开始小时 0 到 23，持续 1 到 24 小时，最多至当日 24 点。允许首尾相接。新建默认隐藏，显示时禁止时段重叠，含隐藏最多 100 项。上述容量、冲突和版本是迁移端增加的约束。现有扩展属性、排序和创建时间按操作保留。
- [写事务](../src/services/admin/AdminSeckillGroup.ts)锁组和数据表，检查版本，写审计并回读目标及同组其他行，撤权或回读异常一起回滚。相同管理员、请求号和内容可重放原回执。详见[合成测试](../test/admin-seckill-group-http.test.ts)。

## 个人中心菜单维护

第七十三批在 `/adminapi/setting/usermenu_data` 下增加 GET `/create`、GET `/:id/edit`、POST 根路径、PUT `/:id`、PUT `/set_status/:id/:status` 和 DELETE `/:id`。依据为[固定组列表](../src/services/admin/AdminGroupHistory.ts)、[个人中心表单与保存](admin-legacy-member-design-20261211.md)及[消费者读取规则](../src/services/content/UserCenterDesignReadService.ts)。动态表单的完整旧载荷仍无快照。原资源的裸 GET `/:id` 为空方法，单独保留。

- 非超级管理员必须同时有 `user_menu_group.manage`、`group_definition.view`、`config.manage` 和 `user_center_design.manage`。限制平台范围，旧数字菜单不获得新增授权。表单要求唯一 gid，按当前会话、整个个人中心模板和两组完整记录签发版本。请求禁止缓存。
- 写入为最多 4096 字节的 JSON，提交 gid、revision、request_id。创建和编辑另传 name、pic、url、type、sort、status。图片必须为平台可用的稳定引用。新建只允许普通菜单，不能跨类型改动。沿用商家入口保护规则，允许修改已有商家入口的名称、图标和顺序，不能改变目标、增删或显隐。
- [写服务](../src/services/admin/AdminUserMenuGroup.ts)按个人中心编辑器的锁顺序执行。已保存的菜单列表须与组合数据逐项一致，只改目标菜单模块，保留其他模块、原项目扩展和组包装信息。移除将丢失装修私有扩展的条目时拒绝写入。列表缺失时沿用按组读取的逻辑，不创建模板。提交前复核写入内容、素材、其他行和权限。重复请求返回原回执，版本、归属或审计冲突回滚。
- [合成 HTTP 回归](../test/admin-user-menu-group-http.test.ts)覆盖编辑器显式列表和仅有数据组的来源、角色撤销、跨组访问、商家入口、页面与素材边界、重放以及触发器导致的事务冲突。
