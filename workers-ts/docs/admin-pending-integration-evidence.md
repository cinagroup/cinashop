# 第八批后管理端设置、系统及外部服务证据

第 139 批接入[撤销补建备案号](admin-legacy-config-class-reads.md#撤销补建备案号)。[签入的 SystemConfig.php](../audit/wechat-base-author-source-binding-20261027.json#L76)第 186 至 193 行按 ID 删除并发出 `config.delete` 事件。[管理端运行权限](../src/migrations/runtimeBusinessPrivilegePlan.ts#L148)未授予 `system_config` 的 DELETE。现行版本擦除业务键、值与表单元数据，保留空行标记和审计，提交后清理指定缓存。未还原其他事件监听器，未开放任意键删除。第 1786 行配置上传指向 file_upload，但同一控制器快照没有此方法，服务生成的文件控件使用 file/upload/1，暂保留待补。

第七十六批接入 GET `/adminapi/setting/get_version`。原表保留第八批的历史数字。已提交的[旧路由正文](../audit/bargain-records-source-binding-20261027.json#L5)第 1788 行将 `SystemConfig/getVersion` 标为“获取版权信息”。[配置元数据](../src/services/admin/AdminPcBaseMetadata.ts#L97)将平台第 74 页签的 `copyright` 同样标为“版权信息”，[PC 页脚](../src/services/pc/PcCompatibilityService.ts#L218)会读取该值。

[设置读取](../src/controllers/api/v1/AdminCopyrightSettingsController.ts)在平台管理员只读快照内核对独立 `copyright_settings.view` 及配置、PC 基础配置读取权限。禁止事业部、数字菜单代授、查询、正文及租户选择。返回平台页脚 `copyright` 与[公开版权展示](../src/services/system/CopyrightDisplay.ts)的 `copyright_context,copyright_image,image_site_url`，与供应商端共享后三项的展示过滤。先按排序及 ID 选中有效优先级最高的平台页脚记录，再检查页签、状态、类型和文本。异常时不回退历史值。无外部请求、授权变更或缓存回填。缺少旧页面完整响应样本，未假定包含安装版本、许可密钥或外部授权结论。[合成回归](../test/admin-copyright-settings-http.test.ts)同时核对旧来源摘要、记录冲突、危险内容、身份隔离与撤权。

第六十二和六十四批分别增加[会员卡配置读取](admin-wechat-content-legacy-contract.md#会员卡配置读取)和[未接待客户的离线账号停用](admin-wechat-kefu-legacy-evidence.md#离线客服账号停用)。[微信回复码下载](admin-wechat-content-legacy-contract.md#保留缺项和验证)另有票据归属限制，保留旧入口的拒绝断言。

第五十六批依据旧页面的 city_deliver 类型接入[同城配送动态表单](admin-legacy-config-class-reads.md#同城配送动态表单)。五个现有固定类型保持原授权，其他未知类型仍拒绝。

第五十四和第五十五批接入[站点名称和备案号建档](admin-legacy-config-class-reads.md#补建站点名称与备案号)和[站点基本设置表单](admin-legacy-config-class-reads.md#站点基本设置表单)。两项文本使用不同的创建、编辑授权，既有共享 POST 按完整表单判别权限域。

第四十三批接入[站点展示字段的列表、排序表单、排序更新及显示状态](admin-legacy-config-class-reads.md#站点展示字段目录及排序)。限定平台分类 26 的八种展示字段，不提供通用键值编辑。下方保留初次核对时的数量。

第三十七批接入[平台对外账号管理](admin-legacy-out-read.md#账号管理)，对应第 2015、2017、2019、2021 行。该组原有 9 个待补动作，剩下推送配置、测试外部地址以及 3 个接口目录写动作。现有账号授权不代表可以修改接口定义。

第二十六和三十一批接入了 6 项，见[客服人员管理](admin-wechat-kefu-legacy-evidence.md)和[平台图片展示配置](admin-legacy-presentation-settings.md)。下表保留初次分组时的分母。

第三十五批按[专用用户设置合同](admin-legacy-user-settings.md)接入第 1778 和 1780 行的两个方法，注册、普通等级激活与付费会员使用各自的字段。该入口不承接任意设置名称、上传或通用表单。

本页保留当时的数字与证据。已接入的后续动作见[第十至十三批记录](legacy-api-continuation-20261211.md#第十至十三批的实际变更)，当前待补项以[逐条清单](../audit/legacy-api-continuation-20261211.json)为准。

本页固定在 `cbbd8b55` 的[第八批余额](../audit/legacy-api-continuation-20261211.json)与[旧路由清单](../audit/legacy-route-authority.json)。将 `surfaces.admin.actionableRemaining` 按方法和完整路径逐项匹配，得到下表。文中省略 `/adminapi/` 前缀，数字引用清单条目的 `line`，资源展开以清单中的方法为准。这里只记录该批次的业务证据。新接入数量由后续实际测试和总账确定。

| 前缀 | 基线 | 有具体实现依据 | 已证实空方法 | 合同或运行能力有缺口 |
| --- | ---: | ---: | ---: | ---: |
| setting | 90 | 3 | 6 | 81 |
| system | 18 | 0 | 0 | 18 |
| app | 40 | 0 | 0 | 40 |
| file | 7 | 1 | 0 | 6 |
| notify | 14 | 0 | 0 | 14 |
| serve | 22 | 0 | 0 | 22 |
| 合计 | 191 | 4 | 6 | 181 |

## 可用本地合同处理的 4 项

- **当前会话退出**。1744 的 `GET setting/admin/logout` 由会话模块单独处理。只撤销已认证管理员的当前令牌，依赖可验证的令牌状态存储。与外部短信账号注销分开。参见[令牌存储](../src/utils/cache.ts)。
- **上传偏好**。690 的 `GET file/set/way_data/:is_way` 对应 `SystemAttachment/setAdminsData`。[管理员表](../src/models/schema/admin.ts)明确 0 本地、1 网络、2 扫码。[原读取](admin-legacy-directory-contract.md)只展示登录管理员本人的值。写入需 `attachment.manage`、按目标显式确认的同源 Bearer 请求、事务内核权及回读。此偏好不会开通外部导入或扫码。
- **配置分类详情**。1954 的 `GET setting/config_class/:id` 是 `SystemConfigTab` 资源声明。[配置分类合同](php-ts-config-class-author-20261025.md#读取与图结构)及[现有详情](../src/services/admin/AdminConfigClassService.ts)提供十字段分类元数据、全目录版本、只读授权和 5000 条上限。可以复用 `config.view` 与同实体的 `{info,revision}`。没有原响应快照，也未见该资源单项读取为空的证据。
- **配置导航**。1770 的 `GET setting/config/header_basics` 有[页面调用和导航调查](admin-marketing-config-legacy-source-20260930.md#路由真实默认分类与表单-api)。默认 `type=0,pid=0`。type 3 返回空导航，其他类型在 pid 为 0 时取所有 type 0 分类组树，正 pid 取直接下级，按 sort 降序、id 升序。可只读授权后使用[完整分类目录](../src/services/admin/AdminConfigClassService.ts)，校验父链并拒绝循环和过深目录。需优先于 [`setting/config/:menuName`](../src/routes/adminapi.ts) 注册，避免把动作名当配置键。此处无权生成动态值表单。

## 六项原目标为空

[运营组合数据](admin-operational-group-data-20261013.md#L32)及[签到合同](admin-legacy-sign-day-contract.md#保留项目)记载 `SystemGroupData.read($id)` 是空方法。1884、1894、1904、1914、1924、1944 对应的六个裸 GET 为 `setting/{order,sign,usermenu,poster,seckill,group}_data/:id`。带 `/edit` 的表单是不同动作。不能由资源自动展开推断原有业务，也不返回空成功占位。未据此调整退役清单。

## 设置最初待复核的 81 项

| 入口和数量 | 可核实边界 |
| --- | --- |
| `setting/{order,usermenu,poster,seckill}_data`，32 | 1843–1857 和相应资源扣除四个空读取后，每组剩 header、set_status、列表、创建表单、新增、编辑表单、修改、删除。缺固定组名、字段及权限。[已核别名](admin-legacy-sign-day-contract.md#保留项目)涉及多个个人中心组、海报回退和独立秒杀时段表，不能共用一个写入口。 |
| `setting/group_all` 和 `setting/group`，8 | 1790、1934 的组目录和七项资源处理组定义。[旧系统页面调查](../scripts/admin-system-frontend-parity-audit.ts#L154)涉及字段类型和动态表头。现有运营图片仅覆盖固定组，缺通用定义校验、引用变更和历史条目兼容规则。 |
| `setting/config` 及 `setting/get_version`，15 | 1768、1772–1780、1784–1788、1964。包括开关、动态表单、image、user 读写、按名读取、上传、版本和资源六项。现有 pc、routine、app、wxopen、wechat 五个固定表单有各自权限，不能证明任意 type。[通用配置边界](admin-config-batch-authority.md)与[旧基本设置](admin-marketing-config-legacy-source-20260930.md)显示名称、tab、密钥和缓存副作用有不同规则。现行版本号不能证明旧版本来源或授权信息。既有按名读取不能据以认定旧资源数字 ID 等价。 |
| `setting/city`，5 | 1798–1806 的 add、edit、save、del、clean_cache。[城市读取](admin-legacy-directory-contract.md)只证实层级和子项。[旧设置调查](../scripts/admin-setting-frontend-parity-audit.ts#L1474)没有编辑表单字段、编码唯一性、删除引用保护及缓存刷新范围的完整依据。 |
| `setting/config/storage`，10 | 1860–1882 的 save_type、create、form、保存 config、synch、domain 读写、按 type 保存、删除及 status。第 150 批补域名维护和删除，第 175 批补[历史空间状态](admin-legacy-storage.md#启停历史空间)。第 183 批补[历史空间登记](admin-legacy-storage.md#登记历史空间)，第 194 批补[历史存储配置](admin-legacy-storage.md#历史存储配置表单和保存)的表单及保存。第 211 批接入[恢复平台直传](admin-legacy-storage.md#恢复平台直传)。第 232 批接入[同步云存储列表](admin-legacy-storage.md#同步云存储列表)。只登记停用空间，不启用旧云存储商。 |
| `setting/notification`，2 | 2001、2003 的 save 和 set_status。[通知目录](admin-legacy-notification-catalog.md)区分会员、平台及重复 mark。还需渠道编号、允许字段、外部模板和企业微信编辑合同。 |
| `setting/system_out`，9 | 2015–2036 的账号增改、启停、删除、推送配置、URL 测试、接口保存、重命名及删除。[现有目录](admin-legacy-out-read.md)只投影安全字段。缺账号凭据签发和撤销、并发控制、外呼限制和接口写授权。 |

## 系统运行及附件原有 24 项，均有接入范围

- **服务器与数据库原有 9 项，现已接入**。第 148 批已接入[数据表目录和表结构](admin-database-catalog.md)两项，第 151 批接入 2118 的[文件校验历史列表](#历史文件校验快照)。第 159 批接入 2136 的[备份文件目录](admin-database-catalog.md#备份文件目录)，第 187 批接入第 2138 行的[单卷擦除](admin-database-catalog.md#擦除已批准的加密分卷)。第 192 批接入[单表优化和索引修复](admin-database-catalog.md#单表优化和索引修复)，独立审批，仅支持受限 PostgreSQL 表。第 193 批接入 2134、2140 的[单表备份与恢复](admin-database-catalog.md#单表备份与恢复)。限批准的 PostgreSQL 内容及目录表，无法导入历史 SQL 或多卷文件，仍需适配[旧维护页](../scripts/admin-system-frontend-parity-audit.ts#L137)。
- **维护及库存原有 5 项，分类清理仅支持自营商品回收站**。第 162 批接入[系统缓存清理](#系统缓存清理)，第 196 批接入[旧平台操作日志清理](#旧平台操作日志清理)，第 197 批接入[替换平台旧上传资源域名](#替换平台旧上传资源域名)。第 218 批接入[营销商品库存预热](#营销商品库存预热)。第 265 批接入 2142 的 `system/clear/:type`，仅支持 [recycle](#清空平台自营商品回收站)。[系统调查](../scripts/admin-system-frontend-parity-audit.ts#L112)未给出当前数据范围、缓存命名空间、并发或恢复流程。不能直接清理新日志或重写库存。第 211 批又核对了[库存预热调用与实际缓存用途](#库存预热与定时任务调用复核)。
- **定时任务原有 4 项，均已接入，限已验证的执行范围**。第 200 批已接入[关闭的旧定时任务删除](#关闭的旧定时任务删除)。第 225 批接入[商品自动上下架开关](#商品自动上下架开关)。第 227 批结合[旧调用](#库存预热与定时任务调用复核)、建表字段与现行执行器，接入[新增和编辑商品上下架任务](#新增和编辑商品上下架任务)。其他任务仍遵循[历史查看合同](../scripts/admin-system-frontend-parity-audit.ts#L167)。
- **扫码和外部上传原有 5 项，现已接入**。第 137 批接入[后台扫码上传图片](admin-legacy-scan-upload.md)，包括第 56、679、681 和 683 行的手机上传、签发、撤销与按批次列图。第 138 批接入第 685 行[网络图片导入](admin-legacy-scan-upload.md#网络图片导入)，仅允许独立配置的公开图片站点。
- **附件移动 1 项，已接入**。664 的 `GET file/file/move` 目标为 move。已注册的 `PUT file/file/do_move` 使用 images 或 ids 和 pid 执行变更。初查缺 GET 的目标及入参。第一百零二批核对已签入路由原文，确认是[图片移动表单](admin-legacy-directory-contract.md#移动图片分类表单)，按现有移动提交字段接入。[附件控制器](../src/controllers/system/AttachmentController.ts#L186)不能证明 GET 可以写入。

## 小程序和公众号原有 40 项，剩余 1 项

以下保留第八批的调查范围。第 167 批补入[有签发依据的回复码下载](admin-wechat-content-legacy-contract.md#回复二维码下载)。第 173 批补入[小程序和公众号模板同步](admin-legacy-wechat-template-writes.md#同步微信账号的模板编号)。第 256 批接入[逐人推送首篇图文](admin-wechat-content-legacy-contract.md#逐人推送首篇图文)。仍缺 POST `/adminapi/app/wechat/card` 的远程制卡授权和结果核对。

| 入口和数量 | 业务约束 |
| --- | --- |
| `app/routine` 与 `app/wechat/template`，18 | 348–358、425、435。两组七项资源、两个状态及 `app/{routine,wechat}/syncSubscribe`。[旧模板页面](../scripts/admin-app-frontend-parity-audit.ts#L116)及[订阅模板页面](../scripts/admin-app-frontend-parity-audit.ts#L153)区分两端。缺原模板实体、提供方编号、同步范围、去重和冲突处理。通知开关不能作为两套模板目录。 |
| `app/routine/info` 和 `download`，2 | 421、423 指向 getDownloadInfo、downloadTemp。[旧 app.js](../audit/wechat-menu-author-source-binding-20261027.json)第 156–175 行区分 routineInfo 无参 GET 取下载页数据与 routineDownload 携带 data 的 POST。[小程序配置](php-ts-wechat-routine-20261029.md)只拥有五项字段。第 163 批接入[小程序下载页和源码包](#小程序下载页和源码包)，不在请求中构建或发布小程序。 |
| `app/wechat_qrcode`，2 | 365、366 的 save 和 info 涉及回复正文、素材授权及申请永久码。[渠道合同](admin-wechat-qrcode-legacy-contract.md)的目录只投影票据存在性。 |
| `app/wechat/code_reply/:id`、`push` 和 `card`，4 | 377、397、475、477。[内容合同](admin-wechat-content-legacy-contract.md#保留缺项和验证)区分二维码状态及生成，卡片单项配置与历史分页也不同。缺票据展示、远程制卡及发送授权，不能把队列调用当成读取。 |
| `app/wechat/kefu`，11 | 399–419。[客服身份边界](admin-wechat-kefu-legacy-evidence.md)区分账号目录、表单、增改删及启停、代登录和私聊。第 209 批接入[指定客服独立登录](admin-wechat-kefu-legacy-evidence.md#指定客服独立登录)。管理员令牌不能替代客服身份。当前 app 组仍缺公众号 card 和 push 两个 POST。 |
| `app/wechat/{speechcraft,speechcraftcate}`，3 | 445、455 的两项 create 和分类 edit。[话术合同](admin-speechcraft-legacy-write-contract.md)记录当前浏览器初始化表单。缺服务端表单字段、规则和提交动作。 |

## 短信和服务平台的迁移范围

- **notify/sms 原有 14 项，剩余 0 项**。第 117 批依据服务源码和旧调用补入[申请表单读取](admin-legacy-notification-catalog.md#短信模板申请表)。第 136 批依据路由、旧调用、安装表注释及当前写入端补入[短信发送记录](admin-legacy-notification-catalog.md#短信发送记录)。第 157 批补入[一号通账号和余量](admin-legacy-notification-catalog.md#一号通短信目录)。第 166 批补入[短信登录状态](admin-legacy-notification-catalog.md#短信登录状态)。第 249 批补入[短信账号验证码](#一号通账号验证码)。第 251 批接入 1289、1297 的[短信账号连接与退出](admin-legacy-notification-catalog.md#短信账号连接与退出)。第 252 批接入 1301 的[短信账号注册](admin-legacy-notification-catalog.md#短信账号注册)。[当前短信配置](../src/controllers/api/v1/AdminNotificationController.ts#L149)仅展示就绪度，禁止后台写入或回显凭据。发送记录只读本地审计状态。旧版完整响应和远端账单范围仍未证实。第 158 批补入第 1303 行[通知模块的短信模板列表](admin-legacy-notification-catalog.md#通知模块的短信模板列表)。第 244 批补入第 1307 行[模板申请](admin-legacy-notification-catalog.md#提交短信模板申请)。第 250 批按旧短信协议补入 1309 和 1313 的[公共模板及套餐报价](admin-legacy-notification-catalog.md#短信公共模板与套餐报价)。第 279 批补入 1315 的[旧短信套餐取码与通知](admin-legacy-notification-catalog.md#旧短信套餐取码与通知)。
- **serve 原有 22 项，剩余 0 项**。第 214 批接入[一号通物流消费记录](#一号通物流消费记录)。第 156 批接入[一号通物流公司与模板目录](#一号通物流公司与模板目录)。第 157 批补入[短信模板和申请记录](admin-legacy-notification-catalog.md#一号通短信目录)。第 243 批补入[账号和面单开通状态](#一号通平台账号及面单开通状态)。第 244 批补入[模板申请](admin-legacy-notification-catalog.md#提交短信模板申请)。第 245 批补入[套餐报价](#一号通服务套餐)。第 246 批补入[物流查询与商品复制服务开通](#一号通服务开通)。第 247 批补入[短信开通与改签](admin-legacy-notification-catalog.md#开通短信服务和修改签名)。第 248 批补入[电子面单开通及发件配置](#电子面单开通及发件配置)。第 249 批接入[平台验证码发送与校验](#一号通账号验证码)。第 253 批接入 1689 的[旧一号通平台账号登录](#旧一号通平台账号登录)。第 254 批接入 1695 的[旧一号通平台账号注册](#旧一号通平台账号注册)。第 255 批接入 1725、1727 的[修改和换绑](#一号通平台密码修改和手机换绑)。1703 的 `POST /adminapi/serve/pay_meal` 已按[一号通套餐取码](#一号通套餐取码)接入。[1729、1731](../audit/legacy-route-authority.json#L11122) 指向 `SystemConfig`。旧[控制器](../audit/wechat-base-author-source-binding-20261027.json#L76)第 215 至 223 行的 GET 按 `tab_id` 取表单，缺参默认 1。[配置服务](../audit/wechat-base-author-source-binding-20261027.json#L83)第 63 至 66、902 至 904、913 至 933 行将 `serve` 提交地址映射至 `/serve/sms_config/save_basics`，`checkParam` 按分类英文名 `short_letter_switch` 检查字段。仓库内的安装元数据只确认分类 18 的 `system_sms` 属账号与密钥。公开旧版安装表单独列出 `short_letter_switch`。尚未证明旧保存入口实际调用此检查。第 263 批依据独立的短信提醒分类和现有通知消费者接入[平台短信提醒开关](#平台短信提醒开关)，遵守[现有凭据限制](../src/controllers/api/v1/AdminNotificationController.ts#L159)。

[旧版云信驱动](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/crmeb/services/sms/storage/Yunxin.php#L200-L211)的短信取码另需通知地址和附加信息。[公开版回调](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/app/api/controller/PublicController.php#L201-L219)只向申请管理员发送价格和条数。已按此边界接入独立通知，未对接商城支付或授信。

## 一号通套餐取码

[路由快照](../audit/legacy-route-authority.json#L11005)和[签入的旧管理端调用](../audit/express-author-source-binding-20261026.json)确认 `Serve/payMeal` 及 `payCodeApi`。[公开版控制器](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L68-L99)检查服务状态，[驱动](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/crmeb/services/serve/storage/Crmeb.php#L131-L144)调用套餐目录与取码服务。[页面](https://github.com/crmeb/CRMEB/blob/v4.6.0/template/admin/src/pages/notify/smsPay/index.vue#L188-L205)用所选套餐的 `meal_id, num, price, type` 和 `pay_type=weixin` 申请图片，展示 `code_url` 和可选的 `invalid`。本地不建支付订单，不更新余额或断言付款成功。

[标准版 V4 手册](https://doc.crmeb.com/uploads/single/crmeb_v4/doc/houduan.html)在 `/adminapi/serve/pay_meal` 下列出表单编码、微信与支付宝两种渠道，以及可选字段 `qr_code`、`code_url`、`invalid`。[旧校验器](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/validate/serve/MealValidata.php#L23-L28)没有替代调用端校验渠道。仅转出页面使用的图片与时间，不返回未验证的 `qr_code`。两种支付方式都须有可验证的 `code_url`，未接入跳转支付或纯文本码。

[管理端](../../view/admin-ts/src/components/OnePassAccount.vue)由用户选中套餐并明确确认微信或支付宝。[控制器](../src/controllers/api/v1/AdminOnePassMealCodeController.ts)要求同源确认和 UUID，确认值绑定支付渠道。正文支持精确 JSON 或 UTF-8 表单。表单的编号、数量须为无前导零的安全正整数，价格保留原文。重复、未知字段、错码和压缩请求均拒绝。平台普通管理员须有 `serve_meal_code.manage`、`serve_meals.view`、`serve_account.view`、`express.manage` 和 `waybill.manage`，短信另需 `notification.manage` 及 `sms_account.view`，商品复制另需 `product.manage` 与 `product_collect.manage`。拒绝事业部和普通管理员的旧数字规则。每次申请在同一个已核对账号的 HTTPS 会话内检查服务开通情况并重查报价，价格按字符串精确匹配。

本地审计先提交申请，再发送一次取码请求。回包验证与权限复核通过才记录已发码。请求编号不可重用，同账号、服务、套餐的未决申请需人工核实，切换渠道也不能重发，已发码在展示期限内拒绝重复。日志只含请求编号、操作者、目标摘要和状态，不含图片或密钥。没有真实渠道样本，当前接受限定大小的方形 PNG 数据或一号通固定 HTTPS 域名的图片地址。过期时间接受秒时间戳或北京时间日期，未提供时本地只展示 120 秒。其他格式拒绝。详见[隔离 HTTP 测试](../test/admin-onepass-meal-code-http.test.ts)。

[短信服务的获取模板接口](https://api.crmeb.com/docs/短信服务/API/获取短信模板.html)没有给出可据以区分公共模板和账号模板的标记。第 250 批另从旧短信驱动和对应的模板与套餐页面核对了公共目录和分页报价的专用协议。两项均不复用一号通应用密钥或服务套餐接口。

## 历史文件校验快照

[GET /adminapi/system/file](../audit/legacy-route-authority.json)对应原路由第 2118 行 SystemFile/index。[已签入的 system.js](../audit/config-class-author-source-binding-20261025.json)第 227–231 行的 fileListApi 只发无参 GET。[安装快照](../audit/pc-base-author-source-binding-20261028.json)中的 `public/install/crmeb.sql` 第 8427–8435 行定义文件对比表，第 9026 行是旧校验列表菜单 494。[迁移清单](../scripts/data-migration/manifest.ts#L190)将其作为历史快照保留。旧页面调查中的素材中心、打开文件、保存文件与刷新校验属于不同动作。

[处理器](../src/controllers/api/v1/AdminFileSnapshotController.ts)使用只读可重复读事务，要求平台总管理员或同时具有 `system.view` 与 `file_history.view` 的平台管理员。旧菜单、素材权限和数据库目录权限均不授予文件快照权限。拒绝正文、查询和主体覆盖。GET 与 HEAD 同权并禁止缓存。仅从 `system_file` 读取已导入记录，不读磁盘、R2、源码正文或生产配置。

- 响应中的 `source=php_snapshot` 和 `live_scan=false` 标明数据来源。list 按 id 升序，count 包括隐藏项，hidden 为隐藏项数量。返回项目相对路径 filename、原校验码 cthash 及 atime、mtime、ctime 字符串，缺值为 null。未取得原 PHP 响应的逐字段证据。
- 仅展示可辨认的项目源码路径，去掉服务器前缀。无法安全识别的路径、隐藏文件、配置及上传目录等只留编号和 redacted 标志，其余字段设为 null。旧校验码仅用于核对存档，不作当前文件状态判断。可见行字段异常或快照超过两万项时整批拒绝，避免截断。
- [系统管理员页](../../view/admin-ts/src/pages/system/SystemList.vue)在当前会话有权限时提供[历史文件校验](../../view/admin-ts/src/components/FileSnapshot.vue)页签。打开时才发请求，可按路径或校验码筛选，本地分页。会话变化退出页签并丢弃过期响应。[HTTP 与前端联调](../test/admin-file-snapshot-http.test.ts)使用隔离数据库的只读角色、真实路由和 Axios 请求，覆盖权限、隐藏、错误处理、空快照和延迟响应。
- 当前默认数据库权限计划未包含 `system_file` 读取，启用前仍需核验独立管理员读取权限。未调整运行角色，也未改变旧页面完整性扫描功能的历史审计状态。

## 商城基础配置图片上传

[基本配置来源快照](../audit/pc-base-author-source-binding-20261028.json)中 `route/admin.php` 第 1786 行将 `POST /adminapi/setting/config/upload` 指向 `SystemConfig/file_upload`。[微信基础配置快照](../audit/wechat-base-author-source-binding-20261027.json)的 `SystemConfig.php` 有 `save_basics` 对上传值的处理，缺少 `file_upload` 方法体。这里按[商城设置页](../../view/admin-ts/src/pages/config/CommerceSettings.vue)实际消费的站点标志、登录图、图标、微信分享图和后台登录轮播图限定合同。旧方法对其他文件、字段和回执的处理仍未证实。不能借此上传证书或更改配置键。

- 平台根管理员可操作。其他平台管理员需同时拥有 `config_image_upload.manage`、`config.manage` 和 `attachment.manage`。专用权限不从旧菜单编号推导。拒绝租户、跨域归属参数和方法覆盖。只接收一个 `file` 或 `filename`，可附字面量 `pid=0`。表单长度须与声明相符。
- [图片处理](../src/services/admin/AdminImageImport.ts)核对 JPEG、PNG、GIF、WebP 的媒体类型及文件头，限制为 10 MiB、每边 8192 像素、总计 1600 万像素。Images 解码并重新编码，复核输出后才可写入 R2。没有存储、图像服务或签名配置时返回 503。
- [共享授权流程](../src/services/admin/AdminAuthorizedImage.ts)在处理前后重新确认权限。在锁内复核管理员和会话，附件记录与操作日志同事务提交，确认回滚时清理本次写入的对象。网络图片保留独立授权及来源检查。
- [调用端](../../view/admin-ts/src/api/configImage.ts)只接受同一附件的 `att_id`、`url`、`canonical_url` 与签名预览 `src`。预览仅用于展示，表单保留 `/api/assets/<id>`，仍需点击保存才写设置。切换账号、目标或关闭选择框会丢弃过期回执。无专用权限的账号沿用素材库手动选图流程，直接上传失败不会自动改用其他接口。
- [合成测试](../test/admin-config-image-http.test.ts)覆盖 HTTP、授权变更、事务失败、对象清理和设置页联调。使用模拟存储与图片服务，不证明线上绑定或真实编解码器可用。

## 一号通物流公司与模板目录

[路由清单](../audit/legacy-route-authority.json)中的 1721 和 1723 行分别指向 `v1.serve.Export/getExportAll` 和 `getExportTemp`。[已提交的 setting.js 及快递 SDK](../audit/express-author-source-binding-20261026.json)中 `exportAllApi()` 无参数，`exportTempApi(params)` 转发查询，SDK 的 `express()` 默认不筛选类型，`temp(string $com)` 按快递公司编码查模板。见[固定来源核对](../test/legacy-api-continuation-ledger.test.ts)。没有取得旧控制器完整响应样本，当前[后台请求模块](../../view/admin-ts/src/api/serveExpress.ts)采用一号通目录的嵌套数组结构，未新增管理页面。

| 路径 | 独立授权 | 输入与成功信封中的 data |
| --- | --- | --- |
| GET `/adminapi/serve/export_all` | `serve_carriers.view` | 无查询参数。`{data:[{code,name}]}`，沿用一号通完整目录校验，最多 5000 家。仅返回编号和名称，剔除账号要求标志及服务商附加字段。 |
| GET `/adminapi/serve/export_temp` | `serve_templates.view` | 唯一参数 `com` 是 1 至 50 位字母、数字、下划线或短横线。`{data:[{temp_id,title,pic}]}`，最多 100 个模板。预览可为空或无凭据、查询和片段的 HTTPS 地址，不代为抓取。 |

[平台目录](../src/services/admin/AdminLegacyWaybillRead.ts)在外部请求前后分别用只读快照检查当前会话、有效权限和平台范围。普通管理员还需 `express.manage` 和 `waybill.manage`，数字菜单不授予目录专权。仅允许交互式 GET，禁止缓存、预取、跨主体和请求正文。凭据只经 Worker 绑定提供，配置缺失返回 503，服务商错误、重复编号或异常内容返回 502，不转发错误原文。

[快递服务](../src/services/waybill/CrmebOnePassWaybillProvider.ts)只访问固定的认证与目录接口。选择模板时可在同步快递公司、开启本地订单打印前查询，先核对平台 `config_export_siid`，为空则按 SDK 传 `version: v1.1`，不发送打印机编号。返回前比对设置版本，变动返回 409。订单发货和供应商模板入口仍要求各自的面单开关及有效承运人。没有同步、支付、开通、取号和写库。[隔离测试](../test/admin-serve-express-http.test.ts)使用合成 JWT、内存数据库和替身网络，未连接真实一号通。

第 1719 行 `dumpIsOpen` 对应旧 `serveDumpOpen()`，语义为查询电子面单是否开通。SDK 第 181 至 184 行的 `open()` 会请求开通物流服务。本地打印开关、目录查询成功都无法证明远端开通状态。未取得独立状态接口和返回值合同，该项仍待补。

## 系统缓存清理

[旧路由正文](../audit/bargain-records-source-binding-20261027.json)第 2144 行定义 GET `/adminapi/system/refresh_cache/cache`，目标为 Clear/refresh_cache。[安装数据](../audit/product-unit-author-source-binding-20261026.json)第 8703、9022、9023 行和[页面调查](../scripts/admin-system-frontend-parity-audit.ts#L112)将菜单 57 下的刷新缓存和删除日志明确分开。未取得原方法体及响应样例，以下范围由当前 Worker 的读写端确定。该批没有改动旧页面完成度或开放日志删除。

- [控制器](../src/controllers/api/v1/AdminSystemCacheController.ts)只接受同源、无参数、无正文的 GET。平台普通管理员需要直接持有 system_cache.manage、system.manage、config.manage。数字菜单 57、490 不代授，事业部及关联账号不能使用。拒绝 HEAD、预取、导航、跨站、身份和方法覆盖。
- [管理端调用](../../view/admin-ts/src/api/systemCache.ts)要求操作人确认“确认清除平台系统缓存”。请求头 Idempotency-Key 为小写 UUIDv4，X-Admin-Confirmed 为 `clear-system-cache:` 拼接该编号。旧端裸 GET 需适配。返回 data.request_id、cleared、more。客户端检查编号、数量和当前登录状态，不自动重试。
- [清理服务](../src/services/admin/AdminSystemCache.ts)只在 CONFIG_KV 分前缀列出 [SystemConfigService](../src/services/system/SystemConfigService.ts) 回填的 `cfg_` 配置项及 [UserLevelService](../src/services/user/UserLevelService.ts#L296) 失效的 `level_正整数` 等级缓存。包括已从 SQL 移除的旧配置键。全程不取键值，不列举根命名空间，保留结算、支付、凭据、外部物流、会话及其他数据。单页 256，每个前缀最多 16 页。缺少绑定、非法键、跨前缀结果、重复键或游标异常时在删除前中止。
- 每次最多清理 768 项，超出时 more 为 true，需要重新确认并用新请求号继续。请求有 20 秒的 KV 操作期限，且不能超过会话有效期。每组最多同时发出 16 个删除，开始下一组前重查授权和操作记录。cleared 只统计存储服务确认的删除次数。枚举期间的并发写入、延迟回填及 KV 传播可能使其他位置仍读到旧值，响应不保证全局瞬时清空。
- 开始删除前先提交 planned 记录。写入前后在独立事务中核权，外部操作不占用数据库事务。日志只记操作编号、状态、数量和键列表摘要。完成记 completed 或 more。删除失败或超时停止派发，能写回时记 interrupted 并报错。失去授权、进程中断或回执写入失败时可能只留下 planned。已发出的删除无法回滚，同一管理员和请求号在日志保留期间不能重放。核对记录后可重新确认清理剩余缓存。
- [合成 HTTP 测试](../test/admin-system-cache-http.test.ts)使用隔离数据库和内存 KV，覆盖配置重新回填、确认与权限、跨前缀保护、异常分页、超过容量、撤权、审计失败、部分删除和客户端会话切换。未操作真实 KV，未验证多节点传播。

## 小程序下载页和源码包

[旧后台路由第 421、423 行](../audit/bargain-records-source-binding-20261027.json)将下载页和模板下载与订阅模板资源分开。[已签入的 app.js](../audit/wechat-menu-author-source-binding-20261027.json)第 156–175 行证明 routineInfo 无参，routineDownload 提交 data。[页面调查](../scripts/admin-app-frontend-parity-audit.ts#L156)确认按直播开关选择源码包。[安装元数据](../audit/product-unit-author-source-binding-20261026.json)第 9446–9449 行区分页面和两个操作。旧调用缺少下载字段及返回样本。以下为 TS 约定，旧端需适配。小程序码生成、页面重建、源码打包及发布不属于这两项接口的实现。

- [控制器](../src/controllers/api/v1/AdminRoutinePackageController.ts)要求平台管理员，拒绝附加参数、身份和方法覆盖、预取、跨站及分段请求。非超管需要原小程序查看权（[精确菜单 1346](../src/services/admin/AdminWechatRoutinePermissionBinding.ts)）与独立的 `routine_package.view`。下载另需 `routine_package_download.manage`。1347、1348 数字菜单、普通模板管理和配置保存权限不能替代专用授权。
- GET `/adminapi/app/routine/info` 只读取平台 AppID、名称、客服类型、头像策略和登录方式，按配置排序及行号降序取值。不读取密钥。返回 app_id、routine_name、routine_contact_type、store_user_avatar、routine_auth_type、version、packages 和 revision。服务确认已登记的文件存在且大小相符，重新核对权限及配置后才返回。版本签名覆盖管理员、认证版本、过期时间、配置行及包清单。
- POST `/adminapi/app/routine/download` 接受至多 512 字节的 UTF-8 JSON，只含页面返回的 revision 和数字 live（0 为普通版，1 为直播版）。[服务](../src/services/admin/AdminRoutinePackage.ts)核验版本后只读取所选包。按实际流长度、ZIP 文件头和目录结束记录、清单中的 SHA-256 校验。文件读取在 SQL 事务外，15 秒超时后取消读取中的对象流。发送前在权限与配置锁内重查并记录审核通过的包版本、选项、大小和摘要。记录只证明批准交付。返回禁止缓存的 ZIP 附件。配置变更返回 409，缺包、包不符和存储异常返回 503。撤权或审计失败不返回文件。
- 私有存储绑定 `ROUTINE_SOURCE_PACKAGES` 仅用于已审核、可分发且无密钥的源码包，不能复用素材或备份存储。可信环境配置 `ROUTINE_SOURCE_MANIFEST` 为不超过 2048 字符的 JSON 字符串，字段为 app_id、version（三段数字版本）和 packages（一个或两个不同版本选项）。每项包含 live、bytes 和 sha256，文件上限 24 MiB，使用无注释的普通 ZIP。对象键约定为 `routine-source/<app_id>/<standard 或 live>/<sha256>.zip`。接口不接受客户端路径、网址、账号或上传的包，不解包或执行文件。摘要核验依赖独立审核的清单，不能代替内容审核。
- [后台调用](../../view/admin-ts/src/api/routinePackage.ts)复核文件长度和摘要、丢弃会话变化后的响应，返回文件名和 Blob。[合成 HTTP 测试](../test/admin-routine-package-http.test.ts)覆盖两种包、跨账号、菜单边界、身份切换、同值配置重写、错包、截断、超时取消、撤权及审计失败。使用内存对象存储与隔离数据库，未绑定真实包或访问第三方。未验证真实存储或下载页面。

## 旧平台操作日志清理

旧清单第 2146 行的 `GET /adminapi/system/refresh_cache/log` 指向 Clear/delete_log。安装表第 8602–8618 行是管理员操作日志，第 9022、9023 行把清缓存和清日志分别列为 490、491 两个菜单。旧清理屏的[调查记录](../scripts/admin-system-frontend-parity-audit.ts#L113)证实清理动作。[旧日志读取合同](admin-legacy-system-log-20261013.md)记载了超过 90 天的清理条件。尚未取得 Clear/delete_log 原方法体和响应样本。90 天、每次 200 条和保留原文是迁移端的范围，不能据此推定旧手动清理方法采用相同批量或回包。

- [操作日志页](../../view/admin-ts/src/pages/system/LogList.vue)说明归档不受当前筛选限制。输入确认文字后，[客户端](../../view/admin-ts/src/api/systemLogArchive.ts)使用新的小写 UUID v4 请求编号，失败后保留原编号供重试。一次成功只处理一批，后续批次须重新确认。身份切换或页面卸载会中止请求并清除提示。
- [控制器](../src/controllers/api/v1/AdminSystemLogArchiveController.ts)仅接受同源明确确认的无参数 GET，要求管理员 Bearer、`Idempotency-Key` 和 `X-Admin-Confirmed` 值 `archive-platform-logs:90:200:<请求编号>`。拒绝预取、导航、HEAD、跨站、租户和身份覆盖。禁止缓存。列表和管理员目录读取不清理数据。
- [服务](../src/services/admin/AdminSystemLogArchive.ts)锁内复核平台身份、会话版本、有效期和权限。普通管理员需要 `system_log_archive.manage`、`system.manage` 和 `log.view`，旧数字菜单和清缓存权限不能赋予专属操作权。仅处理同级或下级的旧平台管理记录，限定 `type=admin`、`action` 为空、创建时间为正且严格早于数据库时间减 90 天。跳过归属不明、事业部、门店、商户、现行操作回执及其他日志类型。
- [独立维护 SQL](../src/migrations/adminSystemLogArchive.ts)需以受控 NOLOGIN、非超级、无 BYPASSRLS 的独立所有者在一个事务安装。所有者须能读取平台管理员、锁定并读写操作日志和使用其序列。仅向管理运行身份授予归档模式 USAGE 和 `clear_v1(uuid,integer,integer)` EXECUTE，不授予模式创建权、所有者成员权、档案读写或日志 UPDATE、DELETE、TRUNCATE、TRIGGER 权。HTTP 不执行 DDL。未安装或权限不符时拒绝。
- 归档事务按操作时间、ID 升序转移原行，记录归档批次和操作日志。私有档案保留原文及敏感字段，不能当作个人信息擦除。回执 `{request_id,cleared,more,replayed}` 不包含日志正文。原键重放核对操作人、级别、原批次、归档数量、原行摘要与日志，不能接着删除下一批。锁冲突、约束异常或回执不一致均失败。`more` 表示该次操作时仍有符合条件的记录。
- [隔离 HTTP 测试](../test/admin-log-archive-http.test.ts)覆盖合成角色、权限撤销、重放、上限、原文留档、越权和回滚。[页面测试](../test/admin-system-log-frontend.test.ts)覆盖确认、错配回执、原键重试和身份切换。未访问真实数据库或清理实际日志。

## 替换平台旧上传资源域名

第 197 批接入 `POST /adminapi/system/replace_site_url`。旧 route/admin.php 第 2148 行指向 SystemClearData/replaceSiteUrl。[旧维护页调查](../scripts/admin-system-frontend-parity-audit.ts#L141)明确作用于上传资源。[CRMEB 标准版后台文档](https://doc.crmeb.com/uploads/single/crmeb_v4/doc/houduan.html)仅佐证同路径表单中的 url 字段。未取得多店版方法体及历史响应样本。下述范围、权限、确认步骤及回执均为迁移端约定，旧页面不能直接提交。

- [附件表快照](../audit/product-unit-author-source-binding-20261026.json)中安装 SQL 第 3896–3913 行区分本地和云端、平台和门店、用户与后台上传。[维护服务](../src/services/admin/AdminUploadOrigin.ts)只更换平台本地后台图片和视频的 att_dir、satt_dir。限定 type、module_type、image_type 均为 1，relation_id 为 0，file_type 为 1 或 2，scan_token 为空。跳过扫码、R2、云存储及其他主体记录。限定旧域名下 uploads 和 public/uploads 目录的明确扩展名。遇签名查询、转义或新地址超过 200 字符则整批拒绝。
- 维护配置须同时指定 ADMIN_UPLOAD_ORIGIN_FROM 和 ADMIN_UPLOAD_ORIGIN_TO。前者可使用旧 HTTP 域名，后者必须为已承载相同资源的 HTTPS 域名。只接受规范源地址，不包含端口、尾斜杠或路径。未配置时拒绝。服务不探测外网、不搬移文件、不改 site_url、回调、富文本及其他表内已复制的地址。
- 平台超管或同时具有 upload_origin.manage、attachment.manage 和 system.manage 的平台管理员可以提交。数字菜单不代授。素材页还需 attachment.view。请求只收 url。预览带 UUIDv4 的 Idempotency-Key 和 X-Admin-Confirmed 值 `upload-origin:preview:<id>`。只读快照合计核对新旧域名至多 5000 条，返回两个域名、受影响记录数和绑定会话、请求号、版本及元数据的摘要。新旧地址同属一条记录只计一次。
- [素材页组件](../../view/admin-ts/src/components/UploadOrigin.vue)要求再次输入新域名。提交沿用请求号，附带加引号的 If-Match 摘要和 `upload-origin:<revision>:<id>` 确认值。事务内立即尝试锁表、核权、重读并比对，批量更新和审计共同提交。结果不明时允许原请求重试，复核已写状态和唯一回执。成功后重载列表。[合成测试](../test/admin-upload-origin-http.test.ts)覆盖表单和 JSON、越权、记录还原后版本变化、提交回滚、回执异常及会话切换。

## 关闭的旧定时任务删除

签入的路由原文第 2157 行将 `GET /adminapi/system/timer/del/:id` 指向 `SystemTimer/delete`。[原目录表](../src/models/schema/legacy_runtime.ts)保留 `is_del`，现有[列表与详情](../src/services/system/LegacyRuntimeCatalogService.ts)只读取未删除项。按 ID 对源端已关闭的目录项做软删除。相同名称或标识的其他记录保持不变。未核实旧控制器逐字段响应。当前实现不设置周期、调度 Worker 或执行旧 PHP 任务。

[后台历史页](../../view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue)和[确认窗口](../../view/admin-ts/src/components/LegacyTimerDeletion.vue)在核对任务名称、标识和记录 ID 后要求输入原任务标识。平台管理员除超级管理员外须同时拥有 `legacy_runtime.view`、`system.manage`、`timer_delete.manage`。数字菜单不授予新权限。只接受同源显式 GET 与管理员令牌，不接收导航、预取、HEAD、查询串或请求体。两个阶段都携带 UUID v4 请求编号 `Idempotency-Key` 和 `X-Admin-Confirmed`，初次为 `timer-delete:<id>:preview:<key>`。提交时将 preview 换成版本，同时用 `If-Match` 提交双引号包裹的版本。

[服务](../src/services/admin/AdminLegacyTimerDeletion.ts)将会话、主键、请求号、行版本和原始记录绑定到确认版本。在同一事务内核对授权、数据库函数及权限，按版本锁定记录，写入删除标记与操作日志，再复核结果。日志中的签名支持同会话原键重试。回执缺失时不推断成功。

[可选安装 SQL](../src/migrations/adminLegacyTimerDeletion.ts)须由专用非登录所有者在单一事务安装，所有者读取源表且只能更新 `is_del`。管理员运行角色保留目录表只读权限，另需 `cinashop_timer` 模式 USAGE 和 `remove_closed_v1(integer,text,jsonb)` 的 EXECUTE。如已安装[商品自动上下架开关](#商品自动上下架开关)，还需使用其模式并读取绑定表。按绑定的任务 ID 保护当前记录，标识改名后仍拒绝删除，同标识的其他历史 ID 可重放原删除回执。未安装或核验失败时拒绝删除。此批只在[隔离合成测试](../test/admin-legacy-timer-deletion-http.test.ts)中安装，未改启动迁移或真实角色。

## 清除旧异常任务队列

[旧路由](../audit/express-author-source-binding-20261026.json)第 1675 行为 `GET /adminapi/queue/del/wrong_queue/:id/:type`。[订单客户端](../audit/delivery-author-source-binding-20261026.json)第 502 至 507 行用任务编号和类型发起一次 GET。[建表文件](../audit/product-unit-author-source-binding-20261026.json)第 522 至 538 行区分失败状态 3 与已删除的异常记录 4，原主键含 id、type 和 status。沿用该状态变更，不修改 is_del、任务参数、进度、订单和逐项结果。未取得旧控制器的逐字段回包或外部缓存清理依据。旧 PHP 任务执行器和实际 Worker 队列不在此操作范围。

[清除处理器](../src/controllers/api/v1/AdminLegacyQueueClearController.ts)要求同源、显式管理员令牌、空查询串和无正文，拒绝 HEAD、导航、预取、租户覆盖与路径别名。普通平台管理员须同时具有 `legacy_runtime.view`、`system.manage`、`queue_clear.manage`，任务类型 7 至 10 还需要 `order.manage`。数字菜单 899 不授予新权限。

- [服务](../src/services/admin/AdminLegacyQueueClear.ts)按 ID 检查所有来源、类型和状态，拒绝同号碰撞。仅允许 admin 来源、is_del 为 0、状态 3 的任务。历史失败项可无完成时间。类型 1 至 6 不接收意外的配送明细。类型 7 至 10 按类型 3 至 6 核对明细，最多 1000 行，要求数量、失败数、时间及订单归属明确。供应商、门店、已委派及错配订单均拒绝。
- [历史页](../../view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue)以复合主键渲染记录。管理员核对任务号、任务类型和数量后输入任务号确认。预览与提交都带 `Idempotency-Key`（UUID v4），预览使用 `X-Admin-Confirmed` 值 `queue-clear:<id>:<type>:preview:<key>`。提交时以版本替换 preview，并以双引号包裹版本传入 `If-Match`。响应丢失可用原请求重试，已删除筛选可查看原任务。
- [专用数据库函数](../src/migrations/adminLegacyQueueClear.ts)由独立非登录角色在单一事务内按需安装，所有者只需读取任务表与更新 status。管理端保留任务表只读权限，另需模式 USAGE 与指定函数 EXECUTE。提交时核实函数原文和权限，按版本锁定原行，只变更 status，写同事务审计并复核。安装不全、版本过期或审计失败均不提交。
- [隔离测试](../test/admin-legacy-queue-clear-http.test.ts)使用合成角色、订单和任务。没有在真实库安装函数或发送任务。第 235 批按订单服务补入[手动发货任务重试](#手动发货任务重试)。第 238 批补入[电子面单重试和停止](#电子面单重试和停止)。未关联本地执行器的任务仍缺中断语义。

## 一号通配置与商城身份切换的复核

- [旧配置服务](../audit/wechat-open-author-source-binding-20261027.json)的 SystemConfigServices 第 63 至 65 行为 `serve/sms_config/save_basics` 指定 `short_letter_switch`，第 919 行起按配置分类的 eng_title 检查允许字段。[安装表](../audit/product-unit-author-source-binding-20261026.json)第 8375 行却将第 18 组命名为 `system_sms`。第 8069、8070、8321 行的账号、密钥和类型属于第 18 组。公开旧版安装表分别列出两个分类。第 1729、1731 行的编辑范围明确排除第 18 组，不涉及在线凭据保管或变更。
- [商城旧登录服务与调用](../audit/wechat-app-author-source-binding-20261028.json)中 `LoginServices::switchAccount` 第 281 行起按当前手机号寻找另一用户。旧 UniApp 的 api.js 第 224、235 行仅传 routine 或 wechat。[当前用户表](../src/models/schema/user.ts)的 `user_active_phone_uq` 禁止两个未删除账号使用相同的非空手机号。[登录服务](../src/services/user/LoginService.ts)也拒绝重复匹配。第 205 批接入[双会话确认的账号切换](account-switch-legacy.md)。要求目标账号独立登录，不能凭 from 或账号文本与手机号相等向另一 UID 签发令牌。

## 库存预热与定时任务调用复核

[已签入的 system.js](../audit/config-class-author-source-binding-20261025.json)第 608 行确认 `hotProductStock()` 无参数 POST，注释指定预热营销商品库存。[当前库存变动处理](../src/services/product/ProductStockEffects.ts#L27)列出普通商品详情和 SKU 的旧键，只在变动后清除。这里没有可核对的营销库存缓存读取者、活动与规格的键格式、过期或版本规则。写入这些旧键有覆盖现值的风险。第 218 批按当前库存读取端的存储方式接入预热。

同一份旧调用第 632 行将 `is_open` 传给开关路径的 `:is_show`，第 654、668 行对保存和更新透传 POST data，未列出可写字段及周期约束。[当前目录](../src/services/system/LegacyRuntimeCatalogService.ts#L292)明确区分历史状态和独立运行的 Worker，多个旧标识没有对应执行器。尚缺调度的生效、停用、已入队任务的处理及重启去重合同。当时三个路径都保留待补。第 225 批为商品自动上下架补入独立的绑定和队列处理规则。

## 一号通物流消费记录

[签入的路由](../audit/legacy-route-authority.json#L11068)第 1717 行将 GET `/adminapi/serve/record` 指向 `Serve/getRecord`。[旧请求模块](../audit/express-author-source-binding-20261026.json)中 setting.js 第 149 至 155 行的 serveRecordListApi 区分电子面单和物流查询。这里展示服务使用记录，未提供费用、扣款或余额。原 PHP 成功信封和所有旧筛选字段尚未取得。

- [后台快递公司页面](../../view/admin-ts/src/pages/express/ExpressList.vue)提供[手动查询](../../view/admin-ts/src/components/OnePassUsage.vue)和分页。平台管理员需 `serve_records.view`、`express.manage`、`waybill.manage`，沿用既有超级管理员规则。数字菜单及目录授权不能替代。禁止事业部、门店、供应商、身份覆盖、预取、HEAD 和请求正文。更改筛选、关闭查询或切换会话会清除结果并取消在途请求。
- [查询合同](../src/services/waybill/OnePassUsage.ts)以 type 2 对应[电子面单打印记录](https://api.crmeb.com/docs/面单打印/API/电子面单打印记录.html)，只调 `expr_dump/record`。type 3 对应[物流查询记录](https://api.crmeb.com/docs/物流查询/API/查询记录.html)，按 num 精确查询 `expr/record`，逐行核对返回单号。两者均可提交 created_at 时间范围及 page、limit，默认 1、20，单页至多 100 条，最大偏移 10000。时间格式为 `YYYY-MM-DD HH:mm:ss|YYYY-MM-DD HH:mm:ss`。物流查询的完整单号会进入查询串，日志和跟踪系统应屏蔽该参数。
- 沿用[平台面单服务](../src/services/waybill/CrmebOnePassWaybillProvider.ts)的固定 HTTPS 域名及应用凭据。令牌仅在本次调用使用。拒绝跳转、调用端指定应用和未经校验的上游响应。凭据缺失返回 503，服务错误或记录不匹配返回 502。查询前、登录后和结果返回前分别[复核实时权限](../src/services/admin/AdminLegacyWaybillRead.ts)，数据库事务不跨网络。
- [返回内容](../../view/admin-ts/src/api/onePassUsage.ts)为 type、page、limit、count 和 list。行仅含公司编码、单号尾四位、记录时间和受限结果，未识别的状态显示“其他”。不输出寄收件人、打印机、订单、详细轨迹或上游报错。[测试](../test/admin-onepass-usage-http.test.ts)使用合成应用、隔离 SQL 和模拟传输。未连接真实服务，线上域名、响应字段格式和账号隔离仍需在提供方测试环境复核。

## 营销商品库存预热

旧路由第 2150 行、[历史调用](#库存预热与定时任务调用复核)及[来源检查](../test/legacy-api-continuation-ledger.test.ts)确认 POST `/adminapi/system/hot_product_stock`。未取得旧 PHP 方法、返回样本或专用缓存协议。当前[秒杀](../src/services/activity/SeckillSkuCatalogService.ts)、[砍价](../src/services/activity/BargainSkuCatalogService.ts)、[拼团](../src/services/activity/CombinationSkuCatalogService.ts)、[积分商品](../src/services/activity/IntegralProductReadService.ts)、[优惠套餐](../src/services/activity/StoreDiscountService.ts)、[新人专享](../src/services/activity/StoreNewcomerService.ts)及[预售](../src/services/activity/PresaleSkuCatalogService.ts)从 PostgreSQL 读取活动或基础规格。本入口预读对应数据库实例中的库存页，不会重写可售量、限购、预约、支付或 Redis 计数器。

* [后台迁移运行历史](../../view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue)提供[二次确认](../../view/admin-ts/src/components/MarketingStockWarm.vue)。[请求](../../view/admin-ts/src/api/marketingStockWarm.ts)使用同源平台管理员令牌，要求 X-Admin-Confirmed 为 `warm-marketing-stock`。允许无正文或空 JSON 对象。拒绝查询参数、主体覆盖、预取和跨站请求。[入口](../src/controllers/api/v1/AdminMarketingStockController.ts)禁用缓存。非超级管理员须同时具备 system.manage、product.manage 和独立的 marketing_stock_warm.manage，禁止事业部和数字菜单代授。
* [预热服务](../src/services/admin/AdminMarketingStockWarm.ts)在只读快照中复核平台权限，以事务级咨询锁互斥执行固定 SELECT。数据库实际执行查询并统计共享缓冲区访问。覆盖七类营销商品。按非删除与可用的启用标记筛选平台活动，并要求基础商品为可见、已审核且未删除的平台自营商品。含有展示开关的活动还要求开启展示。按目录状态覆盖未来活动和零库存项，不判断购买资格。按类型和活动标识读取活动规格，优惠套餐按套餐明细编号关联 type=5，新人专享按活动编号关联 type=7。预售只预读基础商品及 type=0 规格。同一基础商品和规格只计一次，排除已退役规格。
* 返回 rows 为活动关联记录、去重基础商品和有效规格记录总数。shared_hits 与 shared_reads 是执行期间共享缓冲区的命中和读入块计数，可能包含索引及重复访问。零记录如实返回。上限 50,000 条，额外读取一条检测溢出。互斥冲突、超限、缺表、超时或计数无效均不确认成功。结束时在独立短事务内复核授权，写入并核对汇总审计。权限变化或审计失败不返回成功。预读过的数据库页可能仍在内存中，无法回滚或保证驻留，也不覆盖其他副本。
* [合成 HTTP 回归](../test/admin-marketing-stock-warm-http.test.ts)使用 PGlite 运行实际查询，另测上限和无效计数。[组件测试](../test/admin-marketing-stock-warm-frontend.test.ts)通过 Axios 替身验证请求和会话切换。未测原生多连接竞争和生产性能。

## 商品自动上下架开关

[路由原文](../audit/bargain-records-source-binding-20261027.json)第 2159 行及 [system.js](../audit/config-class-author-source-binding-20261025.json)第 630–634 行确认 GET `/adminapi/system/timer/set_show/:id/:is_show`，末段传 `is_open`。[安装快照](../audit/product-unit-author-source-binding-20261026.json)的 `public/install/crmeb.sql` 第 9966–9979、10000 行记录了任务目录和每分钟执行的 `auto_show`。当前[执行器](../src/services/product/ProductAutoShelfService.ts)对平台、门店与供应商商品生效。旧记录首次通过此开关接管时，只接受未删除、唯一、类型 1 且周期字符串为 1 的任务。已通过新建或编辑功能绑定的任务保留其分钟间隔。其他标识、同名或标识冲突、配置漂移均拒绝。旧 PHP 方法体、旧返回样本和通用任务调度合同仍缺失。

[管理员开关](../src/services/admin/AdminShelfTimer.ts)要求平台身份。非超级管理员同时持有 `legacy_runtime.view`、`system.manage`、`product.manage` 与独立的 `shelf_timer.manage`。数字菜单不能代授。桌面和移动端从[任务目录](../../view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue)打开[确认框](../../view/admin-ts/src/components/ShelfTimerSwitch.vue)，两次同源 GET 均携带请求标识和明确确认头，禁用缓存。首次只预览，返回名称、目录原值、绑定状态、目标与签名版本。输入任务标识后才按原请求标识和 If-Match 提交。版本绑定操作者、认证版本、会话到期时间、目标、原行及绑定记录。写事务复核授权、版本和结果，审计与开关一起回滚。响应包含状态、切换时间和重放标识。相同请求仅在签名回执和当前状态一致时可重放。

[可选建库脚本](../src/migrations/adminShelfTimer.ts)未在外部数据库执行。专用不可登录、非超级用户持有独立 schema、函数和绑定表，对任务表仅授 SELECT 和 UPDATE(is_open)。管理员运行角色在已有身份和日志权限之外需读取任务表、绑定表，使用 schema 和执行专用函数。商品任务角色需使用 schema 并读取这两张表。不得向运行角色授予两张表的直接写权。没有专用 schema 时开关不可用，原有商品任务继续独立运行。安装后初始记录未绑定，首次确认才接管，允许首次采用目录现值。

[任务检查](../src/services/product/ProductShelfTimer.ts)在根消息、分页扫描与逐商品事务中执行。开关与商品写入分别持有同一事务级独占锁和共享锁。已绑定时每次比对完整目录行，停用时跳过，重启只处理调度时间晚于切换时间的消息。不能通过旧删除接口移除已绑定任务。故障或绑定漂移阻止执行，需要先核对配置。此操作不改变 Cloudflare 定时规则，不清空队列，也不改动其他任务。见[隔离数据库、HTTP 和页面测试](../test/admin-shelf-timer-http.test.ts)与[代理测试](../test/admin-legacy-pages-proxy.test.ts)。

## 新增和编辑商品上下架任务

[签入的路由](../audit/bargain-records-source-binding-20261027.json)第 2163、2165 行与 [system.js](../audit/config-class-author-source-binding-20261025.json)第 652–672 行确认 POST `/adminapi/system/timer/save` 与 `/adminapi/system/timer/update/:id`。[安装 SQL](../audit/product-unit-author-source-binding-20261026.json)中 `public/install/crmeb.sql` 第 9966–10000 行给出字段、长度、周期类型和原始任务。第 9970 行将类型 1 定义为每 N 分钟执行。旧调用透传对象，未取得完整 PHP 写入方法或成功响应样本。以下为基于当前执行器的明确约定，未声称兼容其他周期或标识。

- [管理端表单](../../view/admin-ts/src/components/ShelfSchedule.vue)及[请求](../../view/admin-ts/src/api/shelfSchedule.ts)要求平台身份、目录查看、系统管理、商品管理和商品上下架开关权限。普通管理员新增另需 `shelf_schedule.create`，编辑另需 `shelf_schedule.update`。两项分别授权，数字菜单不可代授。页面核对原配置、操作后状态和执行范围，输入 `auto_show` 后方可确认。新增默认暂停，不会自动覆盖已有任务。
- [HTTP 入口](../src/controllers/api/v1/AdminShelfScheduleController.ts)仅接受同源 JSON，参数包括 `name`、`title`、`mark`、`type`、`is_open`、`cycle`。名称 1–50 字符，说明最多 255 字符，标识固定为 `auto_show`，类型为整数 1，状态为整数 0 或 1。当前分钟周期限字符串 1–59。时间、ID、删除标志都由服务端管理。无查询串，不接受重复字段、跨租户目标、其他任务或自定义执行代码。
- [事务](../src/services/admin/AdminShelfSchedule.ts)首次 POST 只读核对，原任务、目标和绑定信息随签名版本返回。第二次携带相同的请求号、会话、配置、确认头和带引号的 If-Match。新增只在未绑定且没有同标识、同名有效任务时执行。编辑按唯一活动 ID 更新，保留创建与上次执行时间。任务、绑定和管理员日志在同一事务中核对和提交。回执含实际 ID、配置、切换时间与重放标志，旧版本、同键改参或配置漂移拒绝重放。
- [专用建库脚本](../src/migrations/adminShelfSchedule.ts)依赖本版本[开关脚本](../src/migrations/adminShelfTimer.ts)。未对外安装。单独的不可登录所有者使用开关模式，读取绑定和目录，只能修改绑定中的 timer、changed_ms，读取任务序列的下一个值，在目录插入 name、mark、type、title、is_open、cycle、add_time、update_execution_time，更新 name、title、is_open、cycle、update_execution_time。管理员运行角色需额外授予配置模式的 USAGE 及 define_v1 的 EXECUTE，禁止直接写表。开关角色仍只有 is_open 的更新权。
- [每分钟根任务](../src/index.ts#L927)保持不变。[执行检查](../src/services/product/ProductShelfTimer.ts)以最近确认所在分钟为起点，原始调度分钟距起点为周期的正整数倍时才处理。每分钟模式保留切换后新消息的原有行为。暂停、编辑或重新开启都会截断之前入队的工作。根任务、分页与单商品执行使用相同调度时间。见[数据库、真实表单与队列测试](../test/admin-shelf-timer-http.test.ts)，不调用外部服务。

## 手动发货任务重试

[路由与订单服务](../audit/bargain-records-source-binding-20261027.json)的 route/admin.php 第 1673 行和 StoreOrderServices.php 第 2291–2315 行表明，重新执行从任务和明细取得订单 ID，只处理未执行和失败的订单。旧[调用端](../audit/delivery-author-source-binding-20261026.json)的 order.js 第 491–495 行以任务号和类型发 GET。安装 SQL 第 522–538、632–645 行和[历史目录](../src/services/system/LegacyRuntimeCatalogService.ts)明确类型 7 为手动发货，对应明细类型 3。没有完整的 PHP 任务参数序列化和响应证据。

第 235 批接入 `GET /adminapi/queue/again/do_queue/:id/:type` 的类型 7，第 236 批接入类型 9、10。第 238 批接入异步的[类型 8](#电子面单重试和停止)。第 1–6 类缺原缓存参数和重放依据。不同类型的重试按路由只计一个入口。以下手动交付采用管理员逐单核实交付信息、同一事务同步完成的方式，无需投递旧 PHP 作业，不读出旧任务参数或明细自由文本。

1. [历史任务页](../../view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue)在桌面和手机端打开[发货核对框](../../view/admin-ts/src/components/ManualQueueRetry.vue)。仅允许无事业部的管理员。非超级管理员同时需要 `legacy_runtime.view`、`system.manage`、`order.manage`、`order_dispatch.manage`、`manual_dispatch.manage` 和独立的 `queue_retry.manage`。数字菜单不增加权限。
2. [同源请求](../../view/admin-ts/src/api/manualQueueRetry.ts)复用 UUID v4 的 Idempotency-Key。X-Admin-Confirmed 为 `queue-retry:<id>:7:<阶段>:<操作号>`，阶段依次为 pending、review、返回的 revision。第一次取得订单 ID 和订单号，第二次起用 X-Dispatch-Manifest 按 ID 绑定快递编码及运单号。第三次还需双引号围住的 If-Match。裸 GET 需适配，不接受查询、正文、跨站、预取、覆盖身份或方法。丢失结果保留原确认重试。
3. [重试服务](../src/services/admin/AdminManualQueueRetry.ts)要求 admin 来源、同号唯一、未删除、失败状态且剩余数准确。总计最多 1000 项，需重试 1 至 10 项。明细状态 0 和 2 全部重试，1 必须已有对应类型的履约且保留原记录。限定平台自营整单，检查门店、供应商、委派、商品归属、支付和退款状态。拒绝重复、遗漏、追加订单及其他订单已经使用的运单号。
4. [手动发货](../src/services/admin/AdminManualBatchDispatch.ts)使用独立的重试回执，核对商品、快递、发货记录和通知。专用[数据库函数](../src/migrations/adminManualQueueRetry.ts)仅在完整发货后按版本把待处理明细改为成功，更新头部进度、再次执行和完成时间。独立 NOLOGIN 所有者需要订单读取及两张队列表 SELECT、UPDATE 以取得表锁。运行角色仍只读队列表，需模式 USAGE 与指定函数 EXECUTE。函数未配置或授权不符时返回 503。发货、通知、明细、进度和审计任何一处失败都回滚。
5. [合成 HTTP 测试](../test/admin-manual-queue-retry-http.test.ts)使用隔离数据库、受限角色和模拟管理员，未发起真实发货或对外通知。未在真实数据库安装函数。

### 配送和虚拟发货重试

按上述安装 SQL 和目录，任务 9 关联类型 5 的明细，任务 10 关联类型 6。沿用三阶段核对流程和同一组独立权限。确认头将 7 换成实际任务类型。前端、权限匹配、控制器、订单校验和数据库函数均限制为 7、9、10。专用函数 `finish_v2(integer,integer,text,text,integer[],integer)` 显式绑定任务类型，校验每笔实际履约后才修改队列。原函数不能替代该版本。仅使用合成安装。

- 配送清单逐行使用 `订单ID:配送员UID`，允许同一人配送多单。只处理配送方式 1 或 3 的实物整单。按[平台配送规则](../src/services/admin/AdminLegacyDispatchScope.ts)核对配送员和用户，确认时重新锁定，电话变化使旧确认失效。预览提供姓名及 UID，手机号和生成的核销码不进入响应及管理日志。原操作重放校验已保存的配送记录，无须配送员仍可接单。
- 虚拟发货逐行使用 `订单ID:无填充的Base64URL编码内容`，多行以逗号分隔。按 UTF-8 往返校验，整批请求头最多 4096 个字符，每单按[发货输入](../src/services/admin/AdminLegacyDispatchInput.ts)限制 500 字符。只允许[手工虚拟类型 2 和 3](../src/services/order/ManualVirtualDeliveryPolicy.ts)，商品和快照也须一致。确认界面展示当前输入，服务端不回显内容，不在网址和管理日志中记录。

## 平台批处理历史与逐项结果

沿用 `GET /adminapi/queue/index`、`GET /adminapi/queue/delivery/log/:id/:type` 及两个 `/api/admin` 入口，保持 `legacy_runtime.view` 只读权限。第 237 批补充[读事务鉴权](../src/controllers/api/v1/AdminLegacyRuntimeController.ts)，仅允许无事业部的有效平台管理员。核对请求与会话身份，拒绝主体覆盖、正文、重复参数及非规范数字。返回私有且不可缓存的分页结果。

- [目录](../src/services/system/LegacyRuntimeCatalogService.ts)只选展示列，任务参数仅在数据库内检查是否非空。标题使用固定类型名称，执行键和自由文本明细保留空字符串字段，避免旧调用端收到未审查的参数、手机号、错误原文或虚拟交付内容。不改动导入的任务和明细。
- 任务类型 7 至 10 对应明细类型 3 至 6。明细按任务号检查所有来源与状态，要求唯一、未标删除、来源 admin。先核对全量 1–1000 行明细、总数、类型、订单唯一性与自营归属，再按状态和页码查询。分店、供应商、事业部或有过门店委派的订单均不展示关联 ID。第 4 状态的历史异常队列仍可查目录。
- [管理页](../../view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue)仅显示明细编号、关联 ID、处理状态和时间，标明窗口最多显示最近 100 条。重选任务、关闭抽屉和变更登录会话时，先前的请求不能覆盖当前结果。见[隔离数据库与组件用例](../test/admin-queue-history-http.test.ts)。

## 电子面单重试和停止

[路由和订单服务](../audit/bargain-records-source-binding-20261027.json)第 1673、1677 行与 `adminQueueOrderDo` 第 2291–2315 行、[order.js](../audit/delivery-author-source-binding-20261026.json)第 546–550 行分别确认重试按订单入队，停止仅传任务号。类型 8 为批量电子面单，明细类型 4。旧停止方法的内部状态和响应没有完整证据，采用下述本地任务合同。没有中断 PHP 进程、撤单或使已签发面单作废的能力。

- [控制器](../src/controllers/api/v1/AdminManualQueueRetryController.ts)保留 GET。重试 `/adminapi/queue/again/do_queue/:id/8` 需要 `queue_retry.manage`，停止 `/adminapi/queue/stop/wrong_queue/:id` 需要独立的 `queue_stop.manage`。普通平台管理员还须同时持有 `legacy_runtime.view`、`system.manage`、`order.manage`、`order_dispatch.manage`、`order_batch_dispatch.manage` 和 `waybill.manage`。拒绝事业部、预取、跨站、覆盖主体、正文、运单清单及查询参数。数字菜单不增加权限。
- [页面](../../view/admin-ts/src/components/QueueWaybill.vue)和[请求](../../view/admin-ts/src/api/queueWaybill.ts)使用同一 UUID v4 的 Idempotency-Key，核对时带 `X-Admin-Confirmed`，值为 `queue-retry:<id>:8:pending:<key>` 或 `queue-stop:<id>:8:pending:<key>`。确认时以服务端返回的 revision 替换 pending，If-Match 使用加双引号的 revision。丢失结果可用同一操作、会话及版本重放。
- [受理事务](../src/services/admin/AdminQueueWaybill.ts)锁定自营整单，核对全部任务与明细，按当前平台默认配置为 1–10 个未执行或失败项各建一个 PENDING 任务。返回 queued 和逐单任务号，队列仅改为执行中。审核版本绑定任务、订单、商品、承运商及发件配置。不执行旧序列化载荷。签发前停止且未经供应商调用的任务可重新核对发起。人工明确关闭且不再重试的任务、已有其他面单任务的订单不再申请。
- [已有消费者](../src/services/waybill/OrderWaybillJobService.ts)区分普通消息和 `order.waybill:queue8:` 消息。[签发前复核](../src/services/waybill/QueueWaybillBinding.ts)绑定受理的面单身份、订单、商品、收件资料和签发配置，核验队列归属。只有 SENT 及对应自营订单的发货事实匹配，才记本行成功并减少剩余数。UNKNOWN 和 DEAD 保留待核。CLOSED 记本行失败。最后一行结束时才写整批成功或失败及完成时间。
- 停止仅处理已建立本地关联、尚无签发尝试的 PENDING、ENQUEUED 或 RETRYABLE 任务。逐一锁定与消费者相同的任务行，任何在途、已尝试或结果不明的活动项都会阻止整批停止。已完成项保留。关闭后迟到消息看到 CLOSED，不向承运商请求签发。每行记录关闭决策，批次记录签名审计，任一写入失败均回滚。
- [可选 SQL](../src/migrations/adminQueueWaybill.ts)使用手动重试的专用所有者。它另需读取面单任务表。由该所有者建关联表和函数，表管理员在同一安装事务挂载结算触发器。管理端仅需额外的关联表读取、link_v1 执行，以及现有面单操作权限。消费者需关联模式 USAGE、关联与旧队列表只读。运行角色不得直接写旧队列表和关联表。缺函数或触发器不符拒绝受理。仅在[合成数据库](../test/admin-manual-queue-retry-http.test.ts)安装，签发与投递使用进程内替身，未向真实服务商发请求。

## 一号通平台账号及面单开通状态

第 243 批接入两项查询。上方 17 项为第 214 批的历史余数，本批后 serve 余 15 项。旧 [admin.php 快照](../audit/legacy-route-authority.json#L10987)第 1699、1719 行和[已签入的 setting.js](../audit/express-author-source-binding-20261026.json)第 75 至 79、831 至 835 行均为无参 GET。同一快照中 ServeServices.php 的 getConfig、express、user 证明平台服务与面单共用应用授权。AccessTokenServeService.php 提供 access_key、secret_key 和 Bearer- 请求方式。

- [上游标准版 v6 平台控制器](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L138-L141)和[账号驱动](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/crmeb/services/serve/storage/Crmeb.php#L50-L53)给出 getUser 到 v2/user/info 的调用。[请求实现](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/crmeb/services/HttpService.php#L82-L95)与[授权调用](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/crmeb/services/AccessTokenServeService.php#L114-L162)支持表单 POST。结合 [V4 字段对照](admin-legacy-v4-crosscheck.md)，`GET /adminapi/serve/info` 返回脱敏 account、phone、消费字符串 consume 和四类服务 sms、query、dump、copy 的 num、surp、open，短信含 sign。丢弃其他字段。须有 serve_account.view、express.manage、waybill.manage、sms_account.view 和 notification.view。
- [上游标准版 v6 面单判定](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Export.php#L66-L82)将远端 dump.open 与本地平台发件设置合并。`GET /adminapi/serve/dump_open` 仅返回布尔 isOpen。要求远端 1 且 config_export_ 下 siid、com、to_name、to_tel、to_address 至少一项已填写。拒绝重复或超长设置，忽略门店和供应商。该结果不能证明面单可实际打印。须有 serve_dump.view、express.manage 和 waybill.manage。
- [平台查询](../src/services/admin/AdminLegacyWaybillRead.ts)沿用超级管理员约定，要求无事业部、直接授权、交互式请求。拒绝主体覆盖、正文和查询参数。只读事务在申请令牌前、查询前、交付结果前分别复核身份与权限，面单查询同时复核发件设置版本。事务外的[账号请求](../src/services/waybill/OnePassAccount.ts)仅使用平台 CRMEB_ONEPASS_ACCESS_KEY、CRMEB_ONEPASS_SECRET_KEY，额外要求注入预期账号 CRMEB_ONEPASS_ACCOUNT 以核对归属。无短信应用回退，不跟随重定向、不重试。未配置返回 503，远端失败或身份冲突返回 502，设置变化返回 409。
- [快递公司页](../../view/admin-ts/src/pages/express/ExpressList.vue)按权限分开查询。[客户端](../../view/admin-ts/src/api/onePassAccount.ts)拒绝未脱敏资料和异常类型。[页面回归](../../view/admin-ts/scripts/onepass-account-runtime.test.cjs)覆盖失效会话和撤权，[HTTP 测试](../test/admin-onepass-account-http.test.ts)运行隔离数据库与服务商替身。未调用真实平台。未取得多店版方法体或真实响应样本，字段格式、脱敏、额外账号绑定、授权及并发拒绝为迁移约定。

## 一号通服务套餐

[路由第 1701 行](../audit/legacy-route-authority.json#L10996)将 GET `/adminapi/serve/meal_list` 交给 Serve/mealList。[旧调用 setting.js](../audit/express-author-source-binding-20261026.json)第 228 至 233 行的 smsPriceApi 虽以短信命名，实际向此路径传 params。[V4 手册](admin-legacy-v4-crosscheck.md)记录四类套餐及 data、count、id、title、price、num、type。[公开驱动](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/crmeb/services/serve/storage/Crmeb.php#L128-L144)用 meal/list 查价，meal/code 生成付款码。[公开控制器](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L56-L68)直接返回查询结果。

- 普通平台管理员须具备独立 `serve_meals.view` 和 express.manage、waybill.manage。数字菜单、账号查看和开通权限不可代替。只收一个 type，取 sms、expr_query、dump 或 copy，兼容上述驱动标明的 query。按原值转交并逐项核对，不合并不同类型。
- [账号服务](../src/services/waybill/OnePassAccount.ts)以平台专用凭据登录，先核对预期账号，再按旧驱动向 HTTPS `/api/meal/list` 发出只带 type 的表单。采用当前平台 v2 登录和账号校验，沿用旧目录路径。此组合未做真实提供方联测。每次请求前后复核身份和权限，远端调用不占用数据库事务。拒绝跳转、账号不一致、重复键、超限和错误响应。
- 返回完整列表及数量，最多 500 项。只能返回正整数编号和数量、名称、十进制价格字符串及类型。保留价格末尾的零，不以浮点数重算。拒绝重复编号、缺行和混合类型。界面按需查询，未创建支付、修改配置或开通任何服务。
- [HTTP 测试](../test/admin-onepass-account-http.test.ts)使用隔离数据库和合成第三方服务。[页面联测](../../view/admin-ts/scripts/onepass-account-runtime.test.cjs)区分面单套餐查询和面单开通状态，覆盖权限撤销和迟到响应。

## 一号通服务开通

[路由第 1707 行](../audit/legacy-route-authority.json#L11023)的 GET `/adminapi/serve/open` 是有外部副作用的旧操作。[签入的 setting.js 和 Express.php](../audit/express-author-source-binding-20261026.json)分别保留了带参和省略参数的请求及 `v2/expr/open` 空表单。[公开控制器](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L163-L172)按 type 选择服务，[商品复制驱动](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/crmeb/services/copyproduct/storage/Copy.php#L26-L47)补足 `v2/copy/open` 目标。不购买套餐，不调用短信发送或面单下单。未与实际提供方联测。

- [旧路由处理器](../src/controllers/api/v1/AdminOnePassActivationController.ts)保留缺省或 type=0 选择物流查询、type=1 选择商品复制。只接受这三种查询格式。HEAD 明确返回 405。拒绝预取、跨站、身份覆盖和条件请求。普通平台管理员需直接持有 serve_open.manage、express.manage 和 waybill.manage，商品复制另需 product.manage 和 product_collect.manage。
- 新增确认约定。`X-Admin-Confirmed` 按目标分别为 `onepass-open-query` 和 `onepass-open-copy`，`Idempotency-Key` 为小写 UUID v4。[快递公司页组件](../../view/admin-ts/src/components/OnePassActivation.vue)要求二次确认，重试复用当前请求编号。离开页面或换账号会清除本地状态，无法靠重新载入绕过服务端意向。
- [平台服务](../src/services/waybill/OnePassAccount.ts)先登录并核实配置账号和目标状态。服务已开通时仅确认状态。需要开通时，先在受权限写屏障保护的事务内记录意向，再向固定 HTTPS 目标发空表单。只有回查同一账号的目标服务确已开通，才记录已核实并返回 `data.request_id`、数字 type、`isOpen=true`。该响应仅证明服务当前已开通。
- 意向和核实记录使用请求编号、账号和服务的带密钥摘要。服务端拒绝换人、换号和换目标重放。结果未明时，相同请求只能回查，未确认开通则拒绝再次发送。需要人工核验已拒绝、长期未决或重新关闭的服务，轮换 APP_KEY 前须核对未决意向。
- [隔离 HTTP 测试](../test/admin-onepass-activation-http.test.ts)覆盖对照账号、默认分支、并发、受理后未开通、外部响应异常、两次写入回滚和撤权。[页面测试](../../view/admin-ts/scripts/onepass-account-runtime.test.cjs)覆盖确认、原号重试、商品权限及会话更替。

## 电子面单开通及发件配置

[路由快照](../audit/legacy-route-authority.json)第 1697 行和[后台 setting.js](../audit/express-author-source-binding-20261026.json)第 96–100 行对应 POST `/adminapi/serve/opn_express`。公开版 [openExpress](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L113-L130) 和[校验器](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/validate/serve/ExpressValidata.php#L26-L31)仅作字段和动作旁证。[签入的配置服务](../audit/wechat-base-author-source-binding-20261027.json)第 1202–1217 行逐项更新配置并清缓存。[安装定义](../audit/product-unit-author-source-binding-20261026.json)第 8118–8123、8131 行在分类 66 提供公司 ID 等字段，没有定义公司编码项。

- [表单](../../view/admin-ts/src/components/OnePassExpressSetup.vue)按需展开，二次确认后提交。平台普通管理员须同时具备 serve_express_open.manage、serve_open.manage、serve_dump.view、serve_templates.view、express.manage、waybill.manage 和 config.manage。独立写权限不能由数字菜单推导。客户端增加 Idempotency-Key（UUID v4）和 X-Admin-Confirmed（onepass-open-express）。
- [处理器](../src/controllers/api/v1/AdminExpressSetupController.ts)只接收 com、temp_id、siid、to_name、to_tel、to_address 六个字符串。平台公司须按编码唯一且可用。手机号为 11 位，云打印机编号限 10–50 位字母数字。用绑定账号同一会话请求云打印模板目录，要求模板唯一匹配。未验证打印机实体归属或在线状态，未购买、发单或打印。
- 公开版先保存资料。这里为避免失败时覆盖现有配置，先登记请求摘要，再调用物流开通并核实同账号 dump.open。query.open 不能证明面单已开通。服务原已开通时跳过开通请求。两个物流入口在 system_log 锁内互查未决记录，远端请求期间不持有数据库锁。结果不明或本地事务失败时，用原人、原资料和原编号再次核对，未证实开通不重复发送。公司或设置版本发生变化时拒绝覆盖，须人工核查未决记录。
- 本地事务只改平台 config_export_ 配置。将公司主键写入 id，只有已有 com 定义时才同步编码。保留 open、门店值和其他分类。提交后清理对应 cfg_ 缓存。回执包含 request_id、committed 和 cache_status。pending 仅表示缓存待刷新。当前最后一笔已提交且版本仍相符时，原请求可单独重试缓存失效。请求编号可手填恢复，发件资料不会存入浏览器持久存储。
- [HTTP 合成回归](../test/admin-express-setup-http.test.ts)与[组件及请求层测试](../test/admin-express-setup-frontend.test.ts)覆盖读回、跨入口争用、权限变化、事务回滚、回执核对和退出清理。旧调用方和服务商的完整响应样本仍未取得。

## 一号通账号验证码

[路由清单](../audit/legacy-route-authority.json)第 1299、1691、1693 行分别是短信账号发送、平台发送和平台校验。[签入的 setting.js](../audit/express-author-source-binding-20261026.json)第 119–123 和 195–199 行确认两个平台操作均以 POST 提交。[公开版控制器](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/serve/Login.php#L39-L58)和[用户驱动](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/crmeb/services/serve/storage/Crmeb.php#L111-L124)作为平台协议旁证。v6 同名驱动已缺这两个方法。短信渠道另见 [SmsAdmin](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/notification/sms/SmsAdmin.php#L37-L46)、[一号通短信驱动](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/crmeb/services/sms/storage/Yihaotong.php#L97-L103)和[旧地址生成方法](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/crmeb/services/sms/storage/Yunxin.php#L75-L78)。

| 平台管理 POST | 独立权限 | X-Admin-Confirmed | 远端协议 |
| --- | --- | --- | --- |
| /adminapi/serve/captcha | serve_captcha.manage | onepass-code-serve | POST user/code，phone 和 types=0 |
| /adminapi/serve/checkCode | serve_code_check.manage 和 serve_captcha.manage | onepass-code-check | POST user/code/verify，phone 和 verify_code |
| /adminapi/notify/sms/captcha | sms_captcha.manage | onepass-code-sms | GET sms/captcha，仅 phone |

- [服务](../src/services/notification/OnePassVerification.ts)只访问固定 HTTPS 地址，禁止重定向，不发送后台令牌或应用密钥。两类发送分别只认 CRMEB_ONEPASS_ACCOUNT 或 CRMEB_ONEPASS_SMS_ACCOUNT 中的手机号。注册、换绑前可通过服务端 CRMEB_ONEPASS_VERIFICATION_PHONES 指定额外接收号码，最多十个，以半角逗号分隔。未实际发送，无法证明提供方现网保留上述旧接口。
- [后台处理器](../src/controllers/api/v1/AdminOnePassCodeController.ts)限定平台管理员，普通管理员还须有 notification.manage 和 sms_account.view。迁移增加确认头和 Idempotency-Key（每次独立的小写 UUID v4），校验还须在 X-Admin-Challenge 中带回同一管理员最近一次成功的平台发送编号。正文限 1024 字节的 JSON 或表单，手机号必须是 11 位字符串。验证码为 4–8 位数字字符串，保留前导零。
- 发送前在短事务中记录意向并统一限流，每个号码间隔 60 秒且滚动 24 小时最多五次，每位管理员同期最多十次。校验在发送后五分钟内最多三次，间隔十秒，成功一次后即失效。重复编号、并发冲突、超时、撤权或审计写入失败不能产生成功回执。按号码计算带密钥摘要，验证码不落库，也不进入摘要。
- [通知中心](../../view/admin-ts/src/components/OnePassVerification.vue)只在主动操作后发送。收到 request_id 及 sent 或 verified 为真才提示成功，校验结果不授予登录态或其他业务权限。发送成功只表示提供方接受请求。取消、过期、失败均不自动重发。回归见[合成 HTTP](../test/admin-onepass-code-http.test.ts)及[页面和请求层](../test/admin-onepass-code-frontend.test.ts)。

## 旧一号通平台账号登录

[签入的多店路由](../audit/legacy-route-authority.json#L10942)第 1689 行对应 POST `/adminapi/serve/login`。公开版[控制器](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/serve/Login.php#L89-L106)由账号、密码生成登录参数并保存配置。[平台驱动](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/crmeb/services/serve/storage/Crmeb.php#L49-L63)明确 user/login 和 user/info，[客户端](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/crmeb/services/AccessTokenServeService.php#L105-L149)以 access_token 进行后续查询。多店版同版本的登录响应仍无完整样本。以下是第 253 批采用的兼容方式。

- [登录控制器](../src/controllers/api/v1/AdminPlatformLoginController.ts)仅允许平台管理员。普通管理员须有 serve_login.manage、serve_account.view、sms_account.view、notification.manage、express.manage、waybill.manage。数字菜单不可替代。要求同源、JSON 仅含 account、小写 UUID v4 格式的 Idempotency-Key 以及值为 serve-login 的 X-Admin-Confirmed。拒绝后台提交密码或指定服务端点。
- [旧平台服务](../src/services/waybill/LegacyPlatformAccount.ts)要求 CRMEB_ONEPASS_ACCOUNT 及专用 Worker Secret CRMEB_ONEPASS_LEGACY_LOGIN_SECRET。后者为旧版派生好的 secret 传输值。仅当两个 v2 应用凭据绑定均不存在时启用。固定 HTTPS 登录后，重新核权，再用返回的令牌核对账号归属及服务余量。禁止跳转。登录不返回令牌，不写短信、物流或财务配置。
- 登录成功前，事务内检查实时权限和连接版本，在 system_log 写入账号绑定摘要。返回 request_id 和 is_login。[平台账号查询](../src/services/admin/AdminLegacyWaybillRead.ts)在旧协议下要求此记录匹配当前账号及密钥，按次向提供方重新认证并返回已有的脱敏投影。新登录会使在途查询失效，配置轮换后须重新登录。v2 保留原有账号读取和服务开通流程。
- [物流管理页](../../view/admin-ts/src/components/LegacyPlatformLogin.vue)手工输入账号并勾选确认。失败、切换身份或离开页面不保留确认。[HTTP 测试](../test/admin-platform-login-http.test.ts)和[前端测试](../test/admin-platform-login-frontend.test.ts)均使用合成数据，未在真实服务商验证。

## 旧一号通平台账号注册

[多店版路由](../audit/legacy-route-authority.json#L10969)第 1695 行对应 POST `/adminapi/serve/register`。[公开版注册控制器](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/serve/Login.php#L65-L82)取手机号作为账号，向[平台驱动](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/crmeb/services/serve/storage/Crmeb.php#L65-L73)提交账号、手机号、密码摘要及验证码。旧控制器根据提供方 data 判断结果。缺少多店版完整回执，因此第 254 批只确认明确的成功值或包含成功标识、匹配账号的对象，空结果和矛盾字段均保留待核实。

- [平台入口](../src/controllers/api/v1/AdminSmsRegistrationController.ts)与[旧短信注册](admin-legacy-notification-catalog.md#短信账号注册)共用提交和回执检查逻辑，分别使用独立的权限、发送场景、请求路径及日志类型。仅限平台管理员，普通管理员需要 serve_register.manage、serve_captcha.manage、serve_account.view、sms_account.view、notification.manage、express.manage 和 waybill.manage。
- [物流页](../../view/admin-ts/src/components/SmsRegistrationPanel.vue)使用平台验证码，提交 account、phone、verify_code，前两项都须等于预置的 CRMEB_ONEPASS_ACCOUNT 手机号。传入 Idempotency-Key、X-Admin-Confirmed 的 serve-register 和 X-Admin-Challenge 的验证码发送请求编号。发送记录须属于本管理员、五分钟内且为该手机号最近的一次成功平台发码。独立校验已使用的发送编号不得再次使用。核对使用原注册编号、serve-register-check 和空 JSON 对象。
- [注册服务](../src/services/waybill/LegacyPlatformRegistration.ts)使用独立 Worker Secret CRMEB_ONEPASS_REGISTRATION_PASSWORD_DIGEST，内容为旧协议要求的密码 MD5 小写十六进制。验证码只传给 HTTPS user/register，不保存密码、验证码或服务商返回内容。先持久化意向，远端确认后重新核权并记回执。未决状态禁止重复注册，需另行核对，轮换 APP_KEY 前须核实注册记录。注册成功后单独登录，不覆盖已有短信或面单配置。
- [平台 HTTP](../test/admin-platform-registration-http.test.ts)、[短信 HTTP](../test/admin-sms-registration-http.test.ts)及[两种页面模式](../test/admin-sms-registration-frontend.test.ts)使用隔离数据，未申请真实账号或发送验证码。

## 一号通平台密码修改和手机换绑

[签入的路由](../audit/legacy-route-authority.json#L11104)第 1725、1727 行分别指向 Serve/modify 和 Serve/updatePhone。公开 [v4.6.0 控制器](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L162-L198)和 [v6 控制器](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L162-L199)均只在改密时提交密码摘要。旧手册把 password 也列在换绑参数中，本批使用两个控制器一致的字段。[改密驱动](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/crmeb/services/serve/storage/Crmeb.php#L96-L104)与[换绑驱动](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/crmeb/services/serve/storage/Crmeb.php#L165-L174)的访问令牌要求不同。多店版的完整成功和失败响应仍未取得。

- [操作控制器](../src/controllers/api/v1/AdminPlatformChangeController.ts)限平台管理员，普通管理员需具备旧平台登录所需全部权限及 serve_captcha.manage。POST `/adminapi/serve/modify` 另需 serve_password.manage，确认头 X-Admin-Confirmed 为 serve-password。POST `/adminapi/serve/update_phone` 另需 serve_phone.manage，确认为 serve-phone。两个入口均要求明确同源操作、小写 UUID v4 的 Idempotency-Key、发码编号 X-Admin-Challenge。只收 account、phone、verify_code。拒绝密码及凭据覆盖。
- [远端变更](../src/services/waybill/LegacyPlatformChange.ts)要求有效的旧平台登录记录，重新认证并核对 user/info 的当前账号及 CRMEB_ONEPASS_BOUND_PHONE。改密验证码使用原绑定手机，向 user/modify 提交 Worker Secret CRMEB_ONEPASS_NEXT_PASSWORD_DIGEST 中的预置密码摘要，格式为旧协议使用的 MD5 小写十六进制，不发送登录令牌。换绑使用预置且不同于原号码的 CRMEB_ONEPASS_NEXT_PHONE，向 user/modify/phone 提交目标手机号和验证码并带平台登录令牌。目标号码须在平台验证码可发送范围内。验证码用途选择为迁移约定，未作服务商实测。
- 发码须是五分钟内本管理员的最新平台发送，未被校验、注册或任一变更使用。外部提交前事务内复查登录版本、授权及验证码记录，消耗该发送编号并写入 pending，使旧平台账号查询失效。操作不修改本地短信目录、应用凭据、面单或后台 JWT。提供方返回无矛盾的成功回执并且重新核权后才记录 accepted，返回 request_id、operation 和 accepted。此时须核实服务配置和登录密钥并重新登录。
- [物流管理页](../../view/admin-ts/src/components/LegacyPlatformChange.vue)将两个操作分开确认。结果不明时仅可追加 -check 确认头后缀、使用原请求编号和空 JSON 对象查询同一管理员同一操作的本地受理记录。未解决的 pending 会阻止再次登录和外部提交，需另行核实和处理。核对回执没有外部副作用。切换身份或页面清除验证码。账号变更和注册未向真实服务商提交，[HTTP 回归](../test/admin-platform-change-http.test.ts)和[页面回归](../test/admin-platform-change-frontend.test.ts)仅使用合成数据。

## 平台短信提醒开关

第 263 批接入 GET `/adminapi/serve/sms_config/edit_basics` 和 POST `/adminapi/serve/sms_config/save_basics`。原路由、表单与分类检查见上文。公开 CRMEB [v3.2.8 安装表第 6597 至 6598 行](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/public/install/crmeb.sql#L6597-L6598)将账号配置 `system_sms` 和提醒分类 `short_letter_switch` 分开。[同版字段及控件](https://github.com/crmeb/CRMEB/blob/v3.2.8/crmeb/public/install/crmeb.sql#L6547-L6560)给出九个提醒开关。公开版的分类 20 只作历史参考，平台按英文名核对真实分类，不预置数据。无参读取不采用旧默认分类 1，也不读分类 18。

[签入的多店版安装表](../audit/product-unit-author-source-binding-20261026.json)第 10910 行的 `is_sms` 定义为 0 不存在、1 开启、2 关闭。第 10936、10938、10953、10954 行和实际消费代码用于确定以下 TS 映射。旧字段与现行事件的对应是这次迁移的决定，未找到多店版原始映射表。

| 旧开关 | 当前可用来源 | 影响 |
|---|---|---|
| `lower_order_switch` | `order_pay_success` | [订单付款](../src/services/order/OrderPaidNoticeService.ts)与[付费会员付款](../src/services/order/MembershipPaidNoticeService.ts)共用此标记。充值另有事件。 |
| `deliver_goods_switch` | `order_postage_success`、`order_deliver_success` | [快递、平台及同城配送](../src/services/order/OrderNotificationOutboxService.ts)。不含虚拟交付或卡密。 |
| `price_revision_switch` | `price_revision` | [供应商订单改价](../src/services/supplier/SupplierUnpaidOrderEditEffects.ts)。 |
| `confirm_take_over_switch`、`unpid_order_switch`、`admin_lower_order_switch`、`admin_pay_success_switch`、`admin_refund_switch`、`admin_confirm_take_over_switch` | 仅已导入的同名历史开关 | 保留旧配置读写，不声称 Worker 已实现相应的短信发送。客服接收人与管理员不能互换。 |

- [控制器](../src/controllers/api/v1/AdminSmsReminderController.ts)和[服务](../src/services/admin/AdminSmsReminderService.ts)要求平台账号，非超级管理员须直接拥有 `sms_reminders.manage` 和 `notification.manage`。仅数字菜单及混合数字规则不能授权。拒绝事业部、关联主体、覆盖头、跨站提交和额外查询。禁止缓存，HEAD 与 GET 同权。
- GET 可带唯一 `tab_id`，须匹配已启用的平台提醒分类。旧设置只接受该分类的可见、唯一 radio 开关。无旧分类时可直接维护已存在的现行事件。状态 0 不用作启用入口。返回 `title/action/method/rules/revision`、实际分类编号或 null、带双引号的版本标签。一个字段对应的开关不一致时值为 null，要求明确选择。没有可用开关则拒绝。版本覆盖会话、分类、相关配置及通知行和行版本。
- POST 仅接受实际提供且改变的开关键值，0 或 1 可用数字或字符串。缺模板不能开启。要求 `If-Match`、UUID v4 `Idempotency-Key` 和 `X-Admin-Confirmed: sms-reminders-save`。按现代通知维护的事件锁顺序加锁，事务内重查授权，保留旧值编码，只改对应 value 和 is_sms，审计前后完整核对相关行。提交后按键失效缓存。丢失响应或清理缓存失败可凭同一会话、原版本、原编号和原内容重试。
- [业务通知中心](../../view/admin-ts/src/pages/setting/NotificationList.vue)使用[独立编辑区](../../view/admin-ts/src/components/SmsReminders.vue)与[客户端](../../view/admin-ts/src/api/smsReminders.ts)。不会显示模板内容、手机号或账号密钥。保存本身不发送短信，后续通知处理可能产生费用，已生成投递保留原内容。[隔离 HTTP 和消费者测试](../test/admin-sms-reminders-http.test.ts)及[前端测试](../test/admin-sms-reminders-frontend.test.ts)覆盖权限、重复请求、回滚、缓存失败、混合状态、模板缺失和切换账号。

## 清空平台自营商品回收站

[多店版路由](../audit/legacy-route-authority.json#L12895)第 2142 行将 `GET /adminapi/system/clear/:type` 指向 SystemClearData/index。路由备注只有“清除用户数据”。[多店版单件删除](../test/admin-product-import-source.test.ts)核验已回收状态后把商品 ID 传给同一控制器的 recycleProduct。公开标准版 [v4.6.0](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/system/SystemClearData.php#L52-L152) 与 [v6.0.0](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/system/SystemClearData.php#L52-L157) 将 recycle 分派到清理已删除商品的操作。未取得多店版批量级联正文。这里沿用[单件商品清理的安装和业务限制](admin-pending-growth-evidence.md#彻底删除回收站自营商品)，保留历史评论、交易、库存流水、共享素材及同号活动记录。

- [入口](../src/controllers/api/v1/AdminRecycleClearController.ts)只接受字面量 `/system/clear/recycle`。其他分类仍为 501。禁止 HEAD、预取、跨源、查询、正文、租户及方法覆盖。平台超级管理员或直接拥有 `product.view`、`product.manage`、`product_purge.manage` 和 `product_recycle_clear.manage` 的平台管理员可用。拒绝事业部和非超级管理员的混合数字菜单授权。
- [商品列表](../../view/admin-ts/src/pages/product/ProductList.vue)在 ERP 明确关闭的回收站页展示[清理入口](../../view/admin-ts/src/components/ProductRecycleClear.vue)。[调用端](../../view/admin-ts/src/api/productRecycleClear.ts)在预览与确认中使用同一 UUID v4 请求号，分别以 `clear-recycle:preview:<key>` 和 `clear-recycle:<revision>:<key>` 绑定确认头。提交还须携带双引号包围的 If-Match 版本，并在页面输入全部商品 ID。登录或页面变化撤销预览，未确认时可重试原请求。
- [服务](../src/services/admin/AdminProductPurge.ts)按 ID 升序取平台自营回收站全集，不受当前列表筛选和分页影响。空集不签发提交版本。一次最多 10 件，超限或任一件不满足单件清理条件即整批拒绝。预览绑定账号、会话、角色、请求号、全集和七组数据的摘要及行版本。提交在同一写事务内重新取锁、核验、按组删除、核对行数及内容摘要，最后复查权限、引用及清理结果。
- 单件和批量提交均拒绝仍在 `store_product_cate`、`store_product_category_brand` 或 `store_product_label_auxiliary` 留有引用的商品。后者通过固定检查函数核对，未向运行角色开放辅助表的商品 ID。需要更新[独立安装脚本](../src/migrations/adminProductPurge.ts)中的保护函数，旧版安装不能继续清理。
- 沿用专用模式的只追加回执。首件使用外部请求号，其余使用派生的内部 UUID。每件回执的签名绑定整批 ID、版本和该件的删除计数。重试仅核验已有回执，不清理后来移入的商品。安装条件不满足则拒绝。没有在业务数据库安装或执行清理。
- [隔离合成测试](../test/admin-product-purge-http.test.ts)覆盖受限数据库角色、二次确认、跨主体保护、版本变化、迟到引用、清理回滚和丢失响应。未验证原生 PG16 多连接争用。

### 未接入的清理类型

[标准版 temp](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/system/SystemClearData.php#L86-L97) 使用附件的 `module_type=2` 并清除 qrcode。在多店版，这个值用于[按客服隔离的上传](../src/services/system/AttachmentService.ts#L103)，qrcode 还在支持[事业部邀请](../src/services/division/DivisionStaffInviteService.ts)和[公众号二维码](../src/services/wechat/OfficialAccountQrcodeService.ts)。按标准版直接清理会涉及在用数据。temp 仍缺可核对的临时标识及过期规则。store、category、order、kefu、wechat、attachment、article、system 和 user 也未取得多店版允许清理的范围、保留规则和恢复流程。
