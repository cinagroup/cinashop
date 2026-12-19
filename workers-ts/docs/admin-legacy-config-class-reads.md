# 旧管理端配置分类读取

## 单项元数据

[旧路由清单](../audit/legacy-route-authority.json)第 1954 行在 `SystemConfigTab` 资源下展开 `GET /adminapi/setting/config_class/:id`。现有[配置分类作者合同](php-ts-config-class-author-20261025.md#读取与图结构)和[管理端测试](../test/config-class-author-catalog.test.ts#L117)已覆盖同一实体的现代详情。未取得旧资源单项响应快照，未发现该动作原为空方法的记载。本入口复用[现有详情](../src/services/admin/AdminConfigClassService.ts#L69)及其 `{info,revision}` 响应。不会将分类 ID 当成配置键。

- 限平台后台 `config.view`，沿用 `config.manage` 继承和原数字菜单推断。GET 和 HEAD 均要求规范正 int32 ID，拒绝查询参数、正文、编码路径别名和重复字段，成功与错误均禁止缓存。未扩展 `/api/admin`。已有静态 `/create`、`/:id/edit` 表单和写入语义保持不变。
- [事务](../src/services/admin/AdminConfigClassService.ts#L40)使用可重复读只读快照，复核管理员身份域、角色、密码版本和过期时间。查询完整目录最多 5000 项，超限整体失败。平台与门店两个分类范围的元数据均可读取。单条投影限 `id,is_store,pid,title,eng_title,status,info,icon,type,sort`，保留历史值。版本覆盖整个目录和行版本。不存在返回业务状态 404。不会读取配置值或请求外部服务。
- [合成 HTTP 测试](../test/admin-legacy-config-class-detail-http.test.ts)在没有 `system_config` 值表的隔离数据库中核对两类元数据、新旧版本一致、数字菜单、邻近表单、无写入、撤权和查询失败。

## 基础设置导航

[旧页面与后端行为调查](admin-marketing-config-legacy-source-20260930.md#路由真实默认分类与表单-api)记录第 1770 行 `GET /adminapi/setting/config/header_basics` 的参数、首项选择和排序。[专用处理器](../src/controllers/api/v1/AdminLegacyConfigNavigationController.ts)优先于通用 `setting/config/:menuName`。原页面的 `type=0&pid=0` 可直接调用，缺省值均为 0。只接受两个非负 int32 查询参数，不接受重复键、额外参数或正文。

| 条件 | 返回 `data` |
| --- | --- |
| `type=3` | 经相同只读授权后返回空数组，原页面按 tab_id 直达表单。 |
| 其他 type，`pid=0` | 取全部 type 0 节点组树。先按 sort 降序、id 升序排序，各层保持此顺序。 |
| 其他 type，`pid>0` | 同一排序下只选该父分类的直接子项，不按节点 type 筛选。各项保留原 pid 和空 children，父项及孙级不在结果内。无下级时返回空数组。 |

复用上述 `config.view`、完整元数据和只读快照。旧调查未给出逐字段响应，现采用分类十字段加 `children`，不返回凭据、配置值或动态表单。组树前检查选中项及父链，拒绝缺失、跨范围、循环或超过 128 层的祖先链。正 pid 在完整目录上校验，零 pid 在 type 0 目录上校验，防止过滤后缺失的父节点导致错误提升。异常目录返回 HTTP 和业务状态 503，不以部分结果代替。此入口不会开放 `edit_basics` 或配置保存。

[导航回归](../test/admin-legacy-config-navigation-http.test.ts)用无配置值表的隔离数据库验证同名路由优先级、默认首项、排序、正 pid、历史节点、无导航分支、异常父链和事务内撤权。

## 站点展示字段目录及排序

[签入的管理端 system.js](../audit/config-class-author-source-binding-20261025.json) 第 63、87、98 行分别按列表、编辑及显示状态调用。[旧路由清单](../audit/legacy-route-authority.json)第 1964 行的资源更新是 PUT，第 1768 行另有独立状态动作。依据[站点配置种子及表单](admin-marketing-config-legacy-source-20260930.md#tab26-的29条种子与28个启用字段)，只接入平台系统分类 26 中的 site_name、site_logo、seo_title、site_logo_square、login_logo、wap_login_logo、record_No、ico_path。分类须启用且 type 为 0。字段可隐藏，隐藏不等于清空值或停用业务功能。

| 入口 | 请求和结果 |
| --- | --- |
| GET `/adminapi/setting/config` | 可选 page、limit、config_tab_id=26、status=0 或 1、menu_name 精确选择。默认每页 20，最多 100。按 sort 和 id 倒序，返回 count、list。仅投影 id、menu_name、config_tab_id、sort、status、固定标题 info 及本次会话的 revision。 |
| GET `/adminapi/setting/config/:id/edit` | 返回配置字段排序表单，给出相对 action、PUT、隐藏 revision 和 sort 输入框。 |
| PUT `/adminapi/setting/config/:id` | 提交 revision 与非负 int32 的 sort，禁止更改键、值、分类和显示状态。 |
| PUT `/adminapi/setting/config/set_status/:id/:status` | 仅 0 或 1，空正文，If-Match 带双引号包围的 revision。两种写操作都返回最新单项及 changed。 |

列表需要显式的 config_definition.view 和 config.view。编辑及变更需要 config_definition.manage 和 config.manage。沿用管理权限蕴含查看的规则，拒绝事业部和单凭旧数字菜单授权。读取采用只读一致快照。不返回保存值、旧模板、规则或数据库自由文本。旧管理端要传版本和受限字段。保留原先按 menuName 读取的 GET 与各专用配置操作，[通用键值编辑器](../../view/admin-ts/src/api/config.ts)维持关闭。

[写事务](../src/services/admin/AdminLegacyConfigDefinition.ts)重新核权，锁配置表及分类，版本签名覆盖会话、目标和分类行版本。排序决定同键运行时取值的优先级，故任一允许键在平台存在重复记录时拒绝整组操作，也检查跨分类重复。仅改目标单列，无变化时不写日志。写后校验审计、原行其余列的数据库摘要、同组其他行和权限。未更改值或清理缓存，未接入新增和删除。

[合成 HTTP 回归](../test/admin-legacy-config-definition-http.test.ts)从列表与表单取得版本，验证按名和导航权限、隐藏字段、私密值不回显、平台与门店重名、跨分类重复、请求重放以及触发器篡改后的回滚。

## 补建站点名称与备案号

[旧 system.js](../audit/config-class-author-source-binding-20261025.json)第 74 至 80 行 configTabAddApi(data) 发送 GET setting/config/create。旧资源路由以 POST setting/config 创建。[分类 26 的旧种子](admin-marketing-config-legacy-source-20260930.md#tab26-的29条种子与28个启用字段)和[商城设置](../src/services/system/AdminCommerceSettingsService.ts)都使用 site_name 和 record_No。只为这两项提供缺失建档，不填充品牌默认值。图片、PC 搜索标题及其他业务配置仍由专用入口负责。

- GET 或 HEAD `/adminapi/setting/config/create` 可用 menu_name 预选。要求处于启用状态的平台系统分类 26，已有的同名平台键无论分类、状态都不提供建档，门店同名行独立。操作员同时需要 config_creation.manage、config_definition.manage 和 config.manage。目录读取、数字菜单及事业部均不授权。
- POST `/adminapi/setting/config` 仅接受表单返回的 config_tab_id、menu_name、value、sort、revision、request_id，JSON 最多 2048 字节。初始值采用商城的明文存储和 100 字符限制，须非空且无首尾空白，拒绝标量二次解码、尖括号和控制字符。排序为非负 int32，状态固定显示。调用方不能提交模板或校验脚本。
- [事务内](../src/services/admin/AdminLegacyConfigDefinition.ts)与商城共用写锁，锁定配置表、复核分类和全体展示字段版本，校验写后元数据、原行、权限和审计。记录请求摘要，不保存表单明文到日志。返回 id、menu_name、request_id、committed、replayed、cache_status。提交后仅清理目标 cfg_ 键。若返回 pending，同一管理员可原样重放以重试失效，返回先前回执并保留之后的编辑。
- [合成 HTTP 回归](../test/admin-legacy-config-creation-http.test.ts)从建档表单走到目录、编辑表单以及[带缓存的商城读取](../src/services/system/SystemConfigService.ts)。覆盖跨分类重复、并发版本漂移、请求重放、撤权、日志及配置篡改回滚。未取得旧动态表单完整正文，不开放通用配置创建和删除。

## 站点基本设置表单

[旧页面调查](admin-marketing-config-legacy-source-20260930.md#路由真实默认分类与表单-api)确认 setting_setSystem 分支使用 GET `/adminapi/setting/config/edit_basics?tab_id=26`，页面读取 rules 后提交动态 action 和 method。这里只展示站点名称和备案号。两项都须在启用的平台系统分类 26 且可见，全平台各自唯一。只接受精确的 tab_id 查询，缺行或异常定义返回冲突，缺失项可通过上面的独立建档处理。

- 要求平台的 site_text.manage 和 config.manage。表单同时带 request_id、revision。仅从数据库的一致只读快照提取两项文本，按排序和编号倒序，采用固定标题及控件，不解释旧元数据。
- 沿用 POST `/adminapi/setting/config/save_basics`。[共享分发器](../src/controllers/api/v1/AdminWechatBasicsController.ts)对六种完整正文逐一解析，只有唯一匹配者可交给对应服务。站点表单只接受原管理路径和最多 2048 字节的 JSON，必须精确提交 tab_id=26、request_id、revision、site_name 和 record_No。备案号可清空，站点名称不可清空。其他五项仍沿用原专用服务的鉴权与正文限制。
- [站点写事务](../src/services/admin/AdminLegacySiteSettings.ts)在与商城相同的锁下复核权限、分类、版本和元数据。只更新不同值，保留无变化的历史 JSON 编码字节。回读两项和审计，失败回滚。历史请求仅返回原回执，重试两项缓存失效。操作回执与建档隔离。
- [HTTP 测试](../test/admin-legacy-site-settings-http.test.ts)覆盖原页面表单、签名版本、商城回读、重放、撤权和审计回滚。其他五种配置权限均不能写这两个字段，站点权限也不能提交完整的开放平台配置。此批只新增 GET，既有 POST 不重复计数。

## 同城配送动态表单

[旧页面核对](admin-city-delivery-settings-contract-review-20261001.md#旧页面菜单和接口)给出 GET `/adminapi/setting/config/edit_new_build/city_deliver` 及十个字段。路由快照以 `:type` 计数。原有 pc、routine、app、wxopen、wechat 五个静态处理器优先，当前动态分支仅接受 city_deliver。拒绝附加查询、请求正文、路径编码别名和租户覆盖。

- 要求平台的 city_delivery_settings.view，管理权限包含查看。保留[既有旧菜单](../src/services/admin/AdminPermissionService.ts) 1490、授权标识和页面路径完全匹配时的只读授权。普通配置权与同城配送记录权都不够。
- [表单](../src/controllers/api/v1/AdminLegacyCityDeliveryFormController.ts)在一致的只读事务中复核实时授权，从[配送解析器](../src/services/delivery/CityDeliverySettingsResolver.ts)获取版本、四个开关、六项凭据状态、就绪条件和异常。保留 dada_app_sercret 旧拼法。未识别的开关为 null。既不返回历史明文、已解析值或密文，也不调用服务商。没有管理权、专用加密未就绪或配置存在别名冲突时不可编辑。
- 返回 rules、validate、url 和 method。取各条规则的 field 与 value 构造请求。凭据默认 keep，replace 要另传 value，clear 须显式指定。旧客户端需要适配[现有两步提交流程](admin-city-delivery-settings.md)。管理员先向 config/city-delivery/intent 提交完整表单，再以 request_id、client_nonce、payload_hash 显式确认至 confirm_url。保留原有角色、过期、版本和在途业务保护，未恢复通用地址直接提交十项明文的旧行为。
- [本地合成测试](../test/admin-legacy-city-delivery-form-http.test.ts)仅使用内存数据库和临时随机密钥，核对旧菜单和五项静态路由、密文与明文隔离、读取无写入、异常历史值和配置漂移。用表单真实准备自主配送，再确认、重放和回读。未轮换供应商凭据。

## 撤销补建备案号

[资源第 1964 行](../audit/legacy-route-authority.json#L12309)和[旧控制器](../audit/wechat-base-author-source-binding-20261027.json#L76)第 186 至 193 行证明按 ID 删除并发送 config.delete。第 139 批只支持 DELETE /adminapi/setting/config/:id 撤销本人经上述建档操作创建的 record_No。旧页面需要保存建档参数并适配以下请求。站点名称可能是营业必填项，原有字段、图片及其他配置均不支持删除。

1. 平台管理员需要显式 config_removal.manage 及全部建档权限。先按已有状态接口停用目标并取得新版本，使用 If-Match 传带双引号的版本。X-Config-Creation-Id 和 X-Config-Creation-Revision 分别传原建档 request_id 和 revision。无查询、正文和租户覆盖。
2. [写事务](../src/services/admin/AdminLegacyConfigDefinition.ts)复核当前权限、分类、目标行、重复键和签名。对比创建时的摘要，验证除状态以外的值、排序和元数据一致。仅有状态隐藏仍会被商城读取。[管理角色](../src/migrations/runtimeBusinessPrivilegePlan.ts#L148)无物理删除权，故清除原业务键、值和元数据，行号仅保留 ~removed~ 加 ID 的空标记，移出原分类。未新增数据库授权。
3. 回读标记、同组行、两份回执和权限，异常整笔回滚。返回 id、menu_name、committed、replayed、cache_status。提交后只失效 cfg_record_No。pending 时原样重试只清缓存，保留后续补建的记录。无旧事件监听器全集或删除响应样本，未模拟其他外部通知。
4. [合成回归](../test/admin-legacy-config-creation-http.test.ts)验证商城缓存读取、重复建档、身份隔离、错误版本、状态、审计和撤权回滚。
