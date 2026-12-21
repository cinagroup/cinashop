# 旧 API 迁移续作记录

工作树为 `codex/php-ts-migration-d336`，起点为 `ed9f12727f793abb7ced65de568c4eb1f739dde0`。本记录只覆盖代码、测试及本地核对。尚未完成全部旧接口。

## 计数办法

依据 [PHP 路由快照](../audit/legacy-route-authority.json)，以请求方法和路径为一条记录。路由报告以快照为输入，显式指定不存在的本地 PHP 根目录。本批基线与第 336 号记录的公开统计一致。已有六条拼团读取包含在起点内。新增项逐条关联实际处理函数，不能用原有 501、已退役动作、其他接口别名或前端调用次数抵数。

| 接口域 | 旧路由 | 原待补 | 本轮新增 | 现可执行 | 已注册但不可用 | 退役 | 现待补 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| api | 457 | 4 | 4 | 450 | 6 | 1 | 0 |
| admin | 1153 | 689 | 671 | 1120 | 15 | 0 | 18 |
| supplier | 182 | 31 | 27 | 166 | 0 | 12 | 4 |
| kefu | 63 | 0 | 0 | 60 | 0 | 3 | 0 |
| out | 41 | 0 | 0 | 41 | 0 | 0 | 0 |
| erp | 8 | 8 | 0 | 0 | 0 | 0 | 8 |
| 合计 | 1904 | 732 | 702 | 1837 | 21 | 16 | 30 |

[逐条清单](../audit/legacy-api-continuation-20261211.json)中的 addedExecutable 对应新增处理器，actionableRemaining 是全量剩余项。openContractSubsetByDocument 将每个剩余项指向一份主要的合同或证据文档，互斥且覆盖全部 30 项。文档可能讨论相邻操作或历史分母，不能重复加总。confirmedEmptyActions 和 erpRuntimeReview 分别标记七个已证实的空方法和八条 ERP 漏扫记录，都属于余项的子集。前十三个检查点累计补入 120、155、166、179、198、201、217、227、238、261、265、270、274 条，剩余 612、577、566、553、534、531、515、505、494、471、467、462、458 条。带 supplier 前缀的平台后台接口仍要求管理员身份。供应商独立接口域包括第六批三条、第三十四批和第四十七批各两条、第六十批一条、第七十一批三条、第九十二批和第九十五批各一条、第一百一十四批两条、第一百二十一批、第一百二十三批和第一百三十四批各一条、第一百四十二批和第一百四十三批各两条、第一百四十七批一条。后续各批相对上一个检查点的增量和剩余量列在下文。

## 供应商自用接口

[供应商发票与余项](supplier-api-remaining-evidence.md)列出已接入的十六条读取（含[本店商品足迹](supplier-api-remaining-evidence.md#本店付款顾客商品足迹)及[视频上传凭证](product-video-temporary-keys.md)）、四条提交、一条确认打印、一条[本店手动批量发货](supplier-api-remaining-evidence.md#本店手动批量快递发货)、两条[本店删除](supplier-api-remaining-evidence.md#本店取消订单删除)、两条[供应商登录滑块](supplier-api-remaining-evidence.md#供应商登录滑块)、一条[图片验证码](supplier-api-remaining-evidence.md#供应商登录图片验证码)以及其余 4 条的证据。列表、状态统计和按申请 ID 取订单使用 `supplier.order.view`，租户只取自已验证的供应商会话。先筛已付款的自有履约单和完整商品集，确认归属、发票唯一性和归档状态。付款主单、其他供应商子单、其他用户或模板 ID 不能代替指定申请。见[独立的合成租户测试](../test/supplier-invoice-legacy-http.test.ts)。

第三十四批的[面单发件设置及模板](supplier-api-remaining-evidence.md#供应商自用电子面单)另需供应商设置读取和面单管理权。配置只取会话所属供应商，不能回退到平台或同号门店。见[隔离测试](../test/supplier-waybill-legacy-http.test.ts)和[源码还原测试](../test/supplier-owned-metadata-route-predecessor.test.ts)。后者逐一还原版权展示、拒绝申请、面单和发票接入前的路由，最后恢复到自有元数据和原 Hono 入口。

第四十七批的[按订单拒绝售后](supplier-api-remaining-evidence.md#供应商按订单拒绝售后)要求供应商自身的订单和售后权限。按指定订单核验唯一待审申请和全部预占，拒绝、释放、历史、通知及幂等回执同时提交。见[跨租户和重放测试](../test/supplier-order-refusal-legacy-http.test.ts)。

第六十批的[版权展示](supplier-api-remaining-evidence.md#登录后的平台版权展示)只对已登录的供应商主子账号提供平台公开展示字段。见[与商城响应对照的合成测试](../test/supplier-legacy-copyright-http.test.ts)。

## 平台后台的 671 条入口

| Admin 路径首段 | 数量 | 业务边界和记录 |
| --- | ---: | --- |
| marketing | 80 | [积分记录和内部备注](admin-finance-and-point-form-evidence.md#积分记录和内部备注)、 [管理员回复和平台示例](admin-legacy-short-video.md#管理员回复和平台示例)、[短视频审核](admin-legacy-short-video.md#隐藏视频审核通过)、[积分抵扣设置](admin-finance-and-point-form-evidence.md#第四十九批的积分抵扣表单)、[指定名单赠券](admin-legacy-coupon-grant.md)、[积分分类、优惠券模板创建、发布及发行状态表单](admin-legacy-marketing-form-contract.md)、[秒杀读](admin-seckill-legacy-read-contract.md)和[写](admin-seckill-legacy-write-contract.md)、[拼团砍价](admin-combination-bargain-legacy-write-contract.md)、[积分](admin-integral-legacy-operations.md)、[优惠券](admin-legacy-coupon-export-20261211.md)、[分域促销及折扣保存](admin-promotions-legacy-contract.md)、[套餐](admin-discount-package-legacy-write-contract.md)、[边框背景](admin-decorative-legacy-write-contract.md)、[状态确认](admin-legacy-marketing-status-contract.md)和[发行券、分域促销启停](admin-legacy-offer-status-contract.md)、[积分商品写入](admin-legacy-integral-product.md)、[短视频编辑、展示、推荐、强制下架、软删除及评论管理](admin-legacy-short-video.md) |
| user | 53 | [普通等级任务](admin-ordinary-level-task-evidence.md#普通等级任务管理)、 [撤销未使用的平台用户档案](admin-pending-growth-evidence.md#撤销未使用的平台用户档案)、[公众号用户同步](admin-pending-growth-evidence.md#公众号用户同步)、[等级快速编辑](admin-ordinary-level-task-evidence.md#普通会员等级快速编辑)、[清除普通会员等级](admin-legacy-user-level-grant.md#清除普通会员等级)、[独立建档](admin-legacy-user-create.md#独立建档表单)、[普通等级详情](admin-ordinary-level-task-evidence.md)、[普通建档](admin-legacy-user-create.md)、[时长赠送](admin-legacy-membership-duration.md)、[用户目录及足迹](admin-user-legacy-reads.md)、[分组、标签及批量操作](admin-user-legacy-assignments.md)、[状态与账户](admin-user-legacy-account.md)、[付费会员](admin-legacy-membership-20261211.md)、[会员卡与套餐状态](admin-legacy-membership-status.md)、[权益](admin-membership-right-legacy-write-contract.md)、[协议](admin-legacy-membership-agreement.md)、[激活码](admin-legacy-membership-scan.md)、[标签分类详情](admin-legacy-directory-contract.md)、[来源统计](admin-legacy-user-source-header.md)、[昵称与自定义单选资料编辑](admin-legacy-user-profile.md)、[直属下级](admin-legacy-promoter-directory.md)、[普通会员等级赠送](admin-legacy-user-level-grant.md) |
| supplier | 60 | [平台收银核验与收银码](admin-pending-fulfillment-evidence.md#供应商统计页的平台收银)、[供应商主账号独立登录](admin-supplier-directory-application-agreement-contract.md#供应商主账号独立登录)、[代管线下收款](admin-pending-fulfillment-evidence.md#平台确认订单线下收款)、[代管补退抵扣积分](admin-pending-fulfillment-evidence.md#已退款订单补退抵扣积分)、[代管手动批量快递发货](admin-pending-fulfillment-evidence.md#手动批量快递发货)、[代管主动退款](admin-legacy-refund-form.md#确认剩余商品主动退款)、[代管同意退货](admin-pending-fulfillment-evidence.md#按售后单号同意退货)、[代管扫码核销](admin-pending-fulfillment-evidence.md#旧订单扫码整单核销)、[代管按单核销](admin-pending-fulfillment-evidence.md#按订单号核销)、[代管供应商整单和拆单发货](admin-pending-fulfillment-evidence.md#平台整单和拆单发货)、[平台提醒供应商发货](admin-pending-fulfillment-evidence.md#供应商发货提醒)、[平台代管售后审批](admin-pending-fulfillment-evidence.md#按售后申请提交审批)、[平台确认供应商快递收货](admin-legacy-order-receipt.md)、[平台删除已取消的供应商订单](admin-legacy-order-deletion.md)、[代管面单](admin-legacy-waybill-read.md#已签发电子面单)、[代管打印](admin-pending-fulfillment-evidence.md#平台代管供应商订单打印)、[代处理发票](admin-supplier-finance-legacy.md#平台代处理发票)、[代查配送员及售后申请表单](admin-pending-fulfillment-evidence.md)、[代查面单](admin-legacy-waybill-read.md#平台代查供应商面单)、[代管未付订单](admin-pending-fulfillment-evidence.md#第五十批补充平台修改供应商未付订单)、[代审订单售后拒绝](admin-legacy-order-refusal.md#平台拒绝供应商订单售后)、[手填运单修订](admin-legacy-order-tracking.md#平台修订供应商手填快递)、[订单及售后备注](admin-legacy-remarks.md)、[统计及资金流水](admin-supplier-reports-legacy.md)、[账单](admin-supplier-bills-legacy.md)、[凭证表单](admin-supplier-transfer-form.md)、[订单和拆单](admin-supplier-orders-legacy.md)、[供应商发票和售后](admin-supplier-finance-legacy.md)、[目录表单](admin-supplier-directory-legacy-forms.md)和[配货单预览](admin-supplier-picking-sheet.md)、[供应商包裹运单](admin-legacy-order-tracking.md#平台代查供应商包裹) |
| ajcaptcha、ajcheck、captcha_pro | 3 | [平台登录滑块](admin-pending-common-evidence.md#平台登录滑块)及[图片验证码](admin-pending-common-evidence.md#平台和供应商登录图片验证码) |
| app | 64 | [公众号会员卡保存](admin-wechat-content-legacy-contract.md#公众号会员卡保存)、[公众号图文推送](admin-wechat-content-legacy-contract.md#逐人推送首篇图文)、[指定客服独立登录](admin-wechat-kefu-legacy-evidence.md#指定客服独立登录)、[客服接待记录和对话审阅](admin-wechat-kefu-legacy-evidence.md#接待记录和对话审阅)、[两种渠道的微信模板同步](admin-legacy-wechat-template-writes.md#同步微信账号的模板编号)、[公众号回复码下载](admin-wechat-content-legacy-contract.md#回复二维码下载)、[小程序下载页和源码包](admin-pending-integration-evidence.md#小程序下载页和源码包)、[本地微信模板删除](admin-legacy-wechat-template-writes.md#删除本地停用模板)、[添加客服](admin-wechat-kefu-legacy-evidence.md#添加表单和账号创建)、[已停用客服软删除](admin-wechat-kefu-legacy-evidence.md#已停用账号软删除)、[会员卡配置](admin-wechat-content-legacy-contract.md#会员卡配置读取)、[消息模板目录和创建表单](admin-legacy-wechat-template-reads.md)、[新增与启停](admin-legacy-wechat-template-writes.md)、[编辑与版本保护](admin-legacy-wechat-template-edit.md)、[话术](admin-speechcraft-legacy-write-contract.md)、[渠道码报表、编辑信息、永久渠道文字保存、启停和软删除](admin-wechat-qrcode-legacy-contract.md)、[反馈](admin-feedback-legacy-contract.md)、[本地图文与关键词](admin-wechat-content-legacy-contract.md)、[微信客服人员管理和离线账号停用](admin-wechat-kefu-legacy-evidence.md) |
| finance | 19 | [申请人确认的收款资料更正](admin-finance-and-point-form-evidence.md#申请人确认的收款资料更正)、[经审批的未付充值单删除](admin-recharge-legacy-reads.md#经审批的未付充值单删除)、[充值退款表单与提交](admin-recharge-legacy-reads.md#充值退款表单与提交)、[充值](admin-recharge-legacy-reads.md)、[佣金及资金账本](admin-legacy-ledger-entry.md)、[提现](admin-withdrawal-legacy-routes.md) |
| cms | 15 | [栏目和内容](admin-cms-legacy-write-contract.md) |
| serve | 22 | [一号通套餐取码](admin-pending-integration-evidence.md#一号通套餐取码)、[平台短信提醒开关](admin-pending-integration-evidence.md#平台短信提醒开关)、 [密码修改和手机换绑](admin-pending-integration-evidence.md#一号通平台密码修改和手机换绑)、[平台注册](admin-pending-integration-evidence.md#旧一号通平台账号注册)、[平台账号登录](admin-pending-integration-evidence.md#旧一号通平台账号登录)、[平台验证码发送与校验](admin-pending-integration-evidence.md#一号通账号验证码)、[电子面单开通](admin-pending-integration-evidence.md#电子面单开通及发件配置)、[短信开通与改签](admin-legacy-notification-catalog.md#开通短信服务和修改签名)、[服务开通](admin-pending-integration-evidence.md#一号通服务开通)、[服务套餐](admin-pending-integration-evidence.md#一号通服务套餐)、[申请短信模板](admin-legacy-notification-catalog.md#提交短信模板申请)、[平台账号及面单开通状态](admin-pending-integration-evidence.md#一号通平台账号及面单开通状态)、[一号通物流消费记录](admin-pending-integration-evidence.md#一号通物流消费记录)、[短信模板和申请记录](admin-legacy-notification-catalog.md#一号通短信目录)、[一号通物流公司与模板目录](admin-pending-integration-evidence.md#一号通物流公司与模板目录) |
| notify | 14 | [旧短信套餐取码与通知](admin-legacy-notification-catalog.md#旧短信套餐取码与通知)、[短信账号注册](admin-legacy-notification-catalog.md#短信账号注册)、[短信账号连接与退出](admin-legacy-notification-catalog.md#短信账号连接与退出)、[短信公共模板与套餐报价](admin-legacy-notification-catalog.md#短信公共模板与套餐报价)、[短信账号验证码](admin-pending-integration-evidence.md#一号通账号验证码)、[申请短信模板](admin-legacy-notification-catalog.md#提交短信模板申请)、[短信登录状态](admin-legacy-notification-catalog.md#短信登录状态)、[通知短信模板](admin-legacy-notification-catalog.md#通知模块的短信模板列表)、[短信账号和余量](admin-legacy-notification-catalog.md#一号通短信目录)、[短信发送记录](admin-legacy-notification-catalog.md#短信发送记录)、[短信模板申请表](admin-legacy-notification-catalog.md#短信模板申请表) |
| order | 48 | [达达配送取消](admin-city-delivery-records-legacy-contract.md#达达配送取消)、[配送取消原因表单](admin-city-delivery-records-legacy-contract.md#配送取消原因表单)、[自营订单按件退款](admin-legacy-refund-form.md#自营订单按件退款)、[同城配送记录归档](admin-city-delivery-records-legacy-contract.md#同城配送记录归档)、[取消平台商家寄件](admin-legacy-merchant-shipment.md#取消平台商家寄件)、[自营线下收款](admin-pending-fulfillment-evidence.md#平台确认订单线下收款)、[补退抵扣积分](admin-pending-fulfillment-evidence.md#已退款订单补退抵扣积分)、[手动批量快递发货](admin-pending-fulfillment-evidence.md#手动批量快递发货)、[确认主动退款](admin-legacy-refund-form.md#确认剩余商品主动退款)、[平台扫码核销](admin-pending-fulfillment-evidence.md#旧订单扫码整单核销)、[平台按单核销](admin-pending-fulfillment-evidence.md#按订单号核销)、[门店卡项核销表单](admin-pending-fulfillment-evidence.md#门店卡项核销表单)、[自营自动批量发货](admin-pending-fulfillment-evidence.md#自营自动批量发货)、[自营整单和拆单发货](admin-pending-fulfillment-evidence.md#平台整单和拆单发货)、[供应商发货提醒别名](admin-pending-fulfillment-evidence.md#供应商发货提醒)、[商家寄件业务类型及询价](admin-legacy-merchant-shipment.md)、[自营快递确认收货](admin-legacy-order-receipt.md)、[删除已取消的自营订单](admin-legacy-order-deletion.md)、[自营面单](admin-legacy-waybill-read.md#已签发电子面单)、[确认打印自营订单](admin-pending-fulfillment-evidence.md#自营订单确认打印)、[自营订单售后拒绝](admin-legacy-order-refusal.md)、[自营配货单](admin-order-picking-sheet.md)、[订单详情、拆分和快递公司](admin-order-legacy-detail-reads.md)、[发票](admin-invoice-legacy-routes.md)、[同城配送记录](admin-city-delivery-records-legacy-contract.md)、[核销预览与历史](admin-order-writeoff-legacy-reads.md)、[自营包裹运单读取及修订](admin-legacy-order-tracking.md)、[平台发件设置和面单模板](admin-legacy-waybill-read.md) |
| diy | 22 | [可见装修页小程序预览码](admin-pending-growth-evidence.md#可见装修页小程序预览码)、[设置与还原默认组件](admin-legacy-diy-save.md#设置和还原默认组件)、[保存和修改页面](admin-legacy-diy-save.md)、[普通页面删除](admin-legacy-diy-rename.md#普通页面删除)、[切换首页](admin-legacy-diy-home.md)、[推荐选品](admin-legacy-diy-selectors.md#第八十批推荐商品选品)、[个人中心](admin-legacy-member-design-20261211.md)、[商品设计](admin-product-design-legacy-write-contract.md)、[主题和悬浮窗](admin-design-settings-legacy-contract.md)、[作者目录、普通草稿与访客预览](admin-legacy-diy-selectors.md)、[普通页面重命名](admin-legacy-diy-rename.md) |
| store | 10 | [门店主管理员登录](admin-pending-fulfillment-evidence.md#门店主管理员登录)、[门店管理员凭据](admin-pending-fulfillment-evidence.md#门店管理员凭据)、[ERP 门店查询](admin-pending-fulfillment-evidence.md#erp-门店目录)、[提货点、地图、营业及回收](admin-legacy-pickup-store-20261211.md) |
| setting | 102 | [同步云存储列表](admin-legacy-storage.md#同步云存储列表)、 [恢复平台直传](admin-legacy-storage.md#恢复平台直传)、[历史存储配置表单和保存](admin-legacy-storage.md#历史存储配置表单和保存)、[受控推送设置与令牌测试](admin-legacy-out-read.md#受控推送设置与令牌测试)、[历史空间登记](admin-legacy-storage.md#登记历史空间)、[历史空间启停](admin-legacy-storage.md#启停历史空间)、[商城地区缓存清理](admin-city-group-author-evidence.md#商城地区缓存清理)、[撤销新增运营图片组](admin-legacy-group-catalog.md#撤销本次创建的空组)、[撤销新增地区](admin-city-group-author-evidence.md#撤销新增地区)、[商城配置图片上传](admin-pending-integration-evidence.md#商城基础配置图片上传)、[停用的历史云存储记录维护](admin-legacy-storage.md#停用的历史云存储记录维护)、[地区维护](admin-city-group-author-evidence.md#地区新增编辑和保存)、[撤销补建备案号](admin-legacy-config-class-reads.md#撤销补建备案号)、[外部接口目录维护](admin-legacy-out-read.md#维护外部接口目录)、[外部接口改名](admin-legacy-out-read.md#修改外部接口显示名)、[数据组名称和简介编辑](admin-legacy-group-catalog.md#编辑数据组名称和简介)、[平台版权设置](admin-pending-integration-evidence.md)、[个人中心菜单维护](admin-group-history.md)、[数据组定义和运营图组创建](admin-legacy-group-catalog.md)、[签到天数组](admin-legacy-sign-day-contract.md)、[运费模板](admin-legacy-shipping-writes-20261211.md)、[外部接口目录及账号操作](admin-legacy-out-read.md)、[存储元数据](admin-legacy-storage.md)、[会员及平台通知目录与受限站内信配置](admin-legacy-notification-catalog.md)、[配置分类、导航、站点展示字段与同城配送表单](admin-legacy-config-class-reads.md)和[本人退出](admin-legacy-header.md)、[商城标志和缩略图配置](admin-legacy-presentation-settings.md)、[注册、等级激活与付费会员设置](admin-legacy-user-settings.md) |
| download | 1 | [下载平台素材原图](admin-pending-common-evidence.md#下载平台素材原图) |
| backup | 1 | [下载已批准的加密分卷](admin-database-catalog.md#下载已批准的加密分卷) |
| queue | 3 | [停止未签发的面单](admin-pending-integration-evidence.md#电子面单重试和停止)、[手动发货任务重试](admin-pending-integration-evidence.md#手动发货任务重试)、[清除旧异常任务队列](admin-pending-integration-evidence.md#清除旧异常任务队列) |
| system | 23 | [清空平台自营商品回收站](admin-pending-integration-evidence.md#清空平台自营商品回收站)、[新增和编辑商品上下架任务](admin-pending-integration-evidence.md#新增和编辑商品上下架任务)、[商品自动上下架开关](admin-pending-integration-evidence.md#商品自动上下架开关)、[营销商品库存预热](admin-pending-integration-evidence.md#营销商品库存预热)、[关闭的旧定时任务删除](admin-pending-integration-evidence.md#关闭的旧定时任务删除)、[替换平台旧上传资源域名](admin-pending-integration-evidence.md#替换平台旧上传资源域名)、[旧平台操作日志清理](admin-pending-integration-evidence.md#旧平台操作日志清理)、[单表备份与恢复](admin-database-catalog.md#单表备份与恢复)、[单表优化和索引修复](admin-database-catalog.md#单表优化和索引修复)、[擦除备份分卷](admin-database-catalog.md#擦除已批准的加密分卷)、[系统缓存清理](admin-pending-integration-evidence.md#系统缓存清理)、[备份文件目录](admin-database-catalog.md#备份文件目录)、[文件校验历史列表](admin-pending-integration-evidence.md#历史文件校验快照)、[商城数据表与字段](admin-database-catalog.md)、[系统表单、受限答卷和状态操作](admin-system-form-legacy-operations.md) |
| product | 18 | [ERP 普通商品导入](admin-pending-growth-evidence.md#从聚水潭导入平台商品)、[彻底删除回收站自营商品](admin-pending-growth-evidence.md#彻底删除回收站自营商品)、[采集预览与商品列表](admin-legacy-product-copy-config.md#采集预览与商品列表)、[采集商品保存](admin-legacy-product-copy-config.md#采集商品保存)、[一号通商品采集](admin-legacy-product-copy-config.md#一号通商品采集)、[视频上传凭证](product-video-temporary-keys.md)、[卡密文件读取](admin-pending-growth-evidence.md#商品卡密文件读取)、[商品采集接口选择](admin-legacy-product-copy-config.md)、[商品标签分组详情](admin-product-label-catalog-20261013.md#商品标签分组详情)、[单商品排序](admin-legacy-product-selection-20261211.md#商品快速编辑排序)、[平台分类快捷编辑](admin-product-category-catalog-20261013.md#platform-category-quick-edit)、[商品范围、上下架、配送和标签选择](admin-legacy-product-selection-20261211.md)、[商品活动关联检查](admin-legacy-product-activity-check.md)、[普通和活动商品规格](admin-legacy-product-attributes.md) |
| export | 22 | [新制会员卡密首次交付](admin-remaining-export-evidence.md#会员卡密首次交付)、[微信用户导出](admin-remaining-export-evidence.md#第七十九批微信用户导出)、[提货点导出](admin-remaining-export-evidence.md#第七十七批提货点导出)、[自营订单精确导出和批量快递历史](admin-remaining-export-evidence.md#自营普通订单精确导出)、[平台商品](admin-legacy-product-export-contract.md)、[事业部订单](admin-division-order-export.md)、[快递公司和脱敏答卷](admin-legacy-reference-export.md)、[秒杀、砍价和积分订单](admin-legacy-catalog-export.md)、[充值、佣金及发票](admin-finance-legacy-exports.md)、[资金和积分](admin-legacy-ledger-entry.md)、[拼团](admin-legacy-coupon-export-20261211.md)、[供应商流水](admin-supplier-reports-legacy.md)和[账单](admin-supplier-bills-legacy.md)、[推广员名册](admin-legacy-promoter-directory.md#推广员名册导出) |
| agent | 25 | [查看已发布的推广方式](admin-pending-growth-evidence.md#查看已发布的推广方式)、 [上级关系](admin-pending-growth-evidence.md#上级关系变更)、[取消指定推广资格](admin-pending-growth-evidence.md#取消指定推广资格)、[查看推广码](admin-pending-growth-evidence.md#推广员已发布的渠道推广码)、[赠送分销等级](admin-legacy-agent-level-gift.md)、[返佣比例](admin-legacy-brokerage-rates.md)、[等级和任务明细测试](../test/admin-legacy-distributor-detail-http.test.ts)、[推广员审核](admin-promoter-legacy-review-contract.md)、[事业部角色和申请审核表单](admin-legacy-division-role-forms.md)、[推广员名册、下级、付款订单和统计](admin-legacy-promoter-directory.md) |
| file | 9 | [网络图片导入](admin-legacy-scan-upload.md#网络图片导入)、[扫码上传图片](admin-legacy-scan-upload.md)、[图片移动表单](admin-legacy-directory-contract.md#移动图片分类表单)、[附件分类与本人上传方式读写](admin-legacy-directory-contract.md) |
| work | 31 | [创建客户群群发任务](admin-legacy-work-template-history.md#创建客户群群发任务)、[创建渠道码](admin-legacy-work-directory.md#创建渠道码)、[群发提醒](admin-legacy-work-template-history.md#提醒成员完成群发)、[未发送客户群模板删除](admin-legacy-work-template-history.md#删除未发送的客户群群发模板)、[渠道码名称和归档](admin-legacy-work-directory.md#渠道码名称和归档)、[渠道关联客户](admin-legacy-work-history.md#渠道关联客户)、[欢迎语详情](admin-legacy-work-history.md#欢迎语详情)、[员工任务和收件记录](admin-legacy-work-template-history.md#员工任务和收件记录)、[客户群每日快照](admin-legacy-work-history.md#每日统计快照)、[企业微信部门、群成员、渠道码和客户群群发](admin-legacy-work-directory.md)、[渠道分类](admin-legacy-work-channel-category.md)、[渠道码与自动拉群](admin-legacy-work-history.md)、[群发详情和群主选群](admin-legacy-work-template-history.md)、[朋友圈投递](admin-legacy-work-moment-results.md) |
| menus、menusList、jnotice、logo、erp、copyright、r | 7 | [后台路由地址](admin-pending-common-evidence.md#后台路由地址)、 [本人菜单、搜索、待办提醒、标识、ERP 开关与版权展示](admin-legacy-header.md) |
| freight | 2 | [快递公司详情和创建表单](admin-legacy-express-resource.md) |
| refund | 4 | [按售后单号同意退货](admin-pending-fulfillment-evidence.md#按售后单号同意退货)、[按申请提交审批](admin-pending-fulfillment-evidence.md#按售后申请提交审批)、[按售后申请核对审批表单](admin-pending-fulfillment-evidence.md#按售后申请核对审批表单)、[平台自营售后备注](admin-legacy-remarks.md) |
| login | 2 | [公开登录页展示](admin-pending-common-evidence.md#登录页展示)及[密码校验](admin-pending-common-evidence.md#后台密码和短信双重验证) |
| mobile_login、reset_pwd | 2 | [管理员短信登录与重置密码](admin-pending-common-evidence.md#管理员短信登录与重置密码) |
| verify | 1 | [向绑定的管理员手机发送登录验证码](admin-pending-common-evidence.md#后台密码和短信双重验证) |
| live | 7 | [创建微信直播间](admin-live-goods-review.md#创建微信直播间)、[保存微信直播商品](admin-live-goods-review.md#保存微信直播商品)、[生成直播商品](admin-live-goods-review.md#生成直播商品)、[重新提审与撤回](admin-live-goods-review.md)、[微信商品删除与直播间导入](admin-live-goods-review.md#删除和导入直播商品) |
| city | 1 | [地区子级选择](admin-legacy-directory-contract.md) |

本轮合计 397 条 GET、143 条 POST、105 条 PUT 和 57 条 DELETE。GET 包含明确确认后才会执行的旧状态操作。独立权限、数字菜单原有涵义、调用方法和作用域以各模块文档及 HTTP 测试为准。充值列表可筛未支付，汇总始终限已付。余额和积分调整共用同一幂等账本，GET 状态操作必须显式确认，部分表单和设计操作要求版本与操作编号。商品全部选择缺筛选范围时拒绝，避免误选。答卷默认隐藏自由文本及个人资料，微信人工提现在无法确认手工配置时拒绝。本轮未发起支付或供应商外部请求。旧页面未提供完整的请求或响应样本时，使用已提交的编辑器、解码器或同业务服务核对字段，未声称逐字段一致。商品导出按请求读取一致快照，旧客户端没有携带跨页标识，并发变更可能导致不同页数据变化。

## 第二百九十三批的实际变更

[ERP 回调复查](admin-pending-common-evidence.md#回调与外部记录核对)曾把存在其他页的订单或库存当作完整结果。合成数据复现 3 项失败，包括发货与库存错误返回 HTTP 200，以及退仓在订单页矛盾后仍查询仓单。修正后库存、发货、取消和退仓在处理前核对完整分页及响应中的应用标识，拒绝时不占用操作号。未更改原取消和退仓的资金处理范围。

[运行时回归](../test/legacy-erp-runtime-inventory.test.ts)、[来源还原](../test/app-legacy-operations-predecessors.test.ts)、授权、协议、输入、分派及账本共 7 个文件 462 项通过，4 个改动的 TypeScript 文件无诊断。使用合成上游和隔离内存数据库，未调用真实 ERP。旧路由数无增减，仍有 15 项缺业务依据。

## 第二百九十二批的实际变更

[六个服务商动作](admin-pending-common-evidence.md#商业授权的查询和申请)在 Common 与直接父类均无同名方法、trait 引入或 __call。下一层据[已提交的来源记录](../audit/rule-20261014/php-sources.json)为编码内容。未运行 PHP、解密或调用服务商。保留缺证据分类，未注册或退役这些接口。

[账本回归](../test/legacy-api-continuation-ledger.test.ts) 12 项通过，两批共 7 个改动的 TypeScript 文件无诊断。静态余项仍为 30 条，其中 15 条缺少业务合同。

## 第二百九十一批的实际变更

修复 [ERP 商品导入](admin-pending-growth-evidence.md#从聚水潭导入平台商品)的报价精度。曾复现上游发来 28.010000000000000001 时，预览将它按 28.01 接受。现对三种价格检查原始数字，拒绝不足一分的差异。其他查询和不相关字段沿用原策略。

[合成测试](../test/admin-erp-product-import-http.test.ts)通过 GET /erpapi/product/syncProduct 和 POST /adminapi/product/import_erp_product 验证预览、确认、拒绝后零写入和合法提交后的规格价格。含四项 ERP 回调、会员卡、商业申请、分派及[历史还原](../test/app-legacy-operations-predecessors.test.ts)在内，10 个文件 499 项通过。未调用真实上游。既有 ERP 路由没有重复记增。

## 第二百九十批的实际变更

对照[供应商线下收银](supplier-api-remaining-evidence.md#线下收银2-项未接入)的路由、安装菜单和两套订单模型，确认平台扫码流水与供应商履约单没有可据以授权的关联。合成数据复现过两项失败，导入的收银菜单会使供应商角色获得普通订单查看或管理权限。[角色解析](../src/services/supplier/SupplierPermissionService.ts)已在数字菜单换算前排除这两条路径。单独授予的普通订单权限保持有效。未接入或记增两条缺合同的 GET。

[隔离权限测试](../test/supplier-cashier-permission.test.ts)、[安装数据核对](../test/legacy-api-continuation-ledger.test.ts)及[历史还原](../test/app-legacy-operations-predecessors.test.ts)随相关回归共 10 个文件 291 项通过，5 个变更的 TypeScript 文件无诊断。待补仍为 30 条，含 8 条已运行的 ERP、7 条原空动作和 15 条缺合同的业务路由。

## 第二百八十九批的实际变更

[会员卡回执](admin-wechat-content-legacy-contract.md#公众号会员卡保存)及[商业授权申请](admin-pending-common-evidence.md#商业授权的查询和申请)复用上一批的数字校验。原先 3 项合成用例复现了错误确认、错误释放预占和错误接受版本标识。现保留未确认投递，拒绝非整数的产品标识和成功状态。其他后台表单保持原有解析方式。未向原 HTTP 授权地址发送任何数据。

两批串行回归共 10 个文件 493 项通过，包括 ERP 授权、商品导入、店铺、四个事件回调、会员卡实际调用端及历史还原。13 个变更的 Worker TypeScript 文件定向检查无诊断。无新路由挂载，未调整静态审计。

## 第二百八十八批的实际变更

修复 ERP 四个旧 POST 回调和上游查询中的[正文与数值校验](admin-pending-common-evidence.md#erp-回调和供应商响应的-json-边界)。先用合成数据复现 11 个失败用例，再核对错误请求不进入连接查询、回执表不变、正常订单和库存仍可执行。对两个变更文件从 `dcaeebc9` 开始逐层还原到原始 App 清单，保留各自的历史证明。ERP 仍按既有静态差异单列，未计作新增。

## 第二百八十七批的实际变更

[旧卡券投递](admin-wechat-content-legacy-contract.md#公众号会员卡保存)区分了明确的渠道拒绝与未确认的变更。拒绝回执只记录本地摘要，原请求号不能重发。成功建卡后即使激活阶段返回相同的拒绝码也必须拦住再次创建。[合成 HTTP 回归](../test/admin-wechat-card-save-http.test.ts)覆盖权限拒绝、重新确认、非成功 HTTP 状态、错误码与成功消息或卡号并存、激活阶段拒绝。与调用端、旧读取及授权申请一并串行复测，4 个文件 24 项通过。接口计数未变化。

## 第二百八十六批的实际变更

[商业授权申请](admin-pending-common-evidence.md#商业授权的查询和申请)已实现独立的[表单与回执解析](../src/services/admin/AdminCommercialApplication.ts)，保留多店版的必填顺序、旧域名处理和版本对应的产品标识。[三项合成测试](../test/admin-commercial-application.test.ts)通过。尚未核实身份请求头、站点版本及订单授权关系，未注册接口，静态余项仍为 30。

## 第二百八十五批的实际变更

[公众号会员卡保存](admin-wechat-content-legacy-contract.md#公众号会员卡保存)接入旧 POST /adminapi/app/wechat/card。[调用端](../../view/admin-ts/src/api/wechatMemberCardSave.ts)显式确认并沿用同一请求号。按已核对的多店版流程处理建卡、激活表单和更新。只有运营方已确认匹配未升级公众号渠道时才允许写入。未启用时继续返回 501，现代接口仍拒绝写入。仅用合成响应，未启用实际投递。

更新[来源还原](../test/legacy-browser-entry-admin-audit.test.ts)和[权限回归](../test/admin-legacy-live-handlers.test.ts)，完整核对 674 个后台增量注册（含 3 条配套接口）与原 D336。管理端 985 个调用点，1023 条路径变体全部匹配。静态报告累计补入 702 项，剩余 30 项。扣除运行时已覆盖的 8 条 ERP 后，7 条已确认无实际业务、4 条缺控制器文件、6 条缺 Common 的直接声明、5 条 Common 有声明但仍缺完整商业授权合同。未变更退役和已注册不可用清单。

串行验证中，初次回归发现旧权限测试仍要求 POST 无映射。现逐一校验管理权、查看权、数字菜单和未开通渠道，保留未开通时的 501。历史还原按当前文件和此前各版本分别核对。11 个文件 144 项通过，补充 GET 渠道标记后，读写两个文件的 15 项再次通过。测试全程拦截外部投递，未使用真实微信、支付或生产库。

## 第二百八十四批的实际变更

按授权只读核对前一批的 17 个目标。[增量账本](../audit/legacy-api-continuation-20261211.json) 的 controllerReview 记录从函数声明行到结束行（含换行）的 UTF-8 SHA-256，另列缺失文件和未直接声明的方法。未签入私有源码。

[后台测试页](admin-pending-common-evidence.md)仅有注释。加上 6 个组数据读取，共 7 项已确认无业务语句，[分派测试](../test/legacy-api-dispatch.test.ts)逐条检查保留 501。其余 16 项包括供应商缺文件的 4 项、Common 未直接声明的 6 项、已定位的 5 个 Common 方法及会员卡保存。[账本测试](../test/legacy-api-continuation-ledger.test.ts)按路由目标分别核对。未据此退役或新增处理器。静态剩余 31，其中 8 条 ERP 已由运行时覆盖。

## 第二百八十三批的实际变更

`c10c4cfc` 用[正式应用路由匹配器](../test/legacy-api-dispatch.test.ts)复查初始 732 个方法和路径。对已补 701 条和静态漏扫的 8 条 ERP 核对注册链顺序。动态参数使用样本值，DIY 保存同时验证带 ID 和省略 ID 的地址。供应商登录挑战的三个公开动作与其余动作分别核对，后者要求先登录再校验权限。反向检查已注册固定地址，未发现被新增参数路由拦截的情况。

其余 23 条均未匹配到业务处理器。对其中 6 个[旧空方法](admin-legacy-sign-day-contract.md)另发请求，后台返回体均为 `status: 501`，没有调用现代详情。另 17 条待确认依据如下，行号来自[旧路由快照](../audit/legacy-route-authority.json)。

| 来源 | 动作 | 尚缺依据 |
| --- | --- | --- |
| admin.php 75–95 | Common 的 11 个[商业授权、订单和版权动作](admin-pending-common-evidence.md#商业授权的查询和申请) | 站点及订单归属、凭据、返回结构、写入和支付确认范围 |
| admin.php 477 | [WechatCard/save](admin-wechat-content-legacy-contract.md#会员卡写入仍缺的依据) | 品牌与渠道身份、表单字段、远程建卡和更新条件 |
| supplier.php 388、390 | [OtherOrder/offline_scan、scan_list](supplier-api-remaining-evidence.md#线下收银2-项未接入) | 供应商与收款主体、流水和码的归属 |
| admin.php 51，supplier.php 27、28 | 管理端 Test/index，供应商 Test/code、Test/index | 原响应和副作用，特别是验证码的保存和使用 |

路由顺序、已接入管理端处理器、逐条清单和快照共 4 文件 19 项通过。新增 TypeScript 测试无诊断。匹配结果仅证明路由顺序，不作为业务成功凭据。统计仍为新增 701/732，全域可执行 1836 条，静态余项 31 条。

## 第二百八十二批的实际变更

`1e09035c` 修复[商城及管理端版权展示](admin-legacy-header.md#版权展示字段)。两个 GET 均复现过期缓存覆盖平台配置的问题。现在与供应商端和设置页共用展示过滤，保持原有三个字段和权限。核对[已签入的服务商调用](admin-pending-common-evidence.md#商业授权的查询和申请)，未把展示字段当成写入依据。

版权相关 3 文件 15 项通过。搜索历史校验发现第 280 批下单测试读取器的增量未还原。补上原始字节校验和该段逆向还原后，10 文件 360 项通过，App 历史块 2464 通过。3 个变更的 TypeScript 文件无诊断。未运行完整 App 门禁。

本批修复已有读取，累计新增 701/732，全域可执行 1836 条。31 条静态余项中，17 条缺合同，另有 6 条旧空方法、8 条 ERP 漏扫。

## 第二百八十一批的实际变更

`5b5213a6` 修复[库存回执重放](admin-pending-common-evidence.md#erp-库存回执的重复确认)。旧逻辑在库存流水数量发生变化后仍确认成功。新回执绑定原流水，保留旧回执计数核验和后来销售产生的库存变化。

`ef9058da` 修复[错误方法被确认成功](admin-pending-common-evidence.md#erp-请求方法和应用入口)。八条 ERP 路由按 PHP 快照逐条核对，授权、导入和回调均以正式应用入口发送合成请求。首次 8 文件 250 项通过。改用应用入口后重跑 3 文件 161 项通过，包含新增的错误方法和路径测试，两个数字有重叠。App 的 3008、3360 两个历史块通过，8 个变更的 TypeScript 文件无诊断。未运行完整 App 门禁。

本批修复既有路由，累计新增 701/732，全域可执行 1836 条。31 条静态余项仍为 8 条 ERP 漏扫、6 个已证实的空方法和 17 条缺合同依据的操作。

## 第二百八十批的实际变更

`a1123040` 和 `c887de9d` 修复 [ERP 整单商品与下单快照](admin-pending-common-evidence.md#erp-整单商品与下单快照)。旧购物车 ID 不一致时，发货和重放原会返回成功，取消仍写待核记录。现统一拒绝冲突。普通平台配送订单从库存扣减结果保存规格编码，ERP 核验购买和实物两份原始记录，延迟改写时回滚。未改变取消或退款的人工审核范围。

ERP 授权和回调 138 项通过。原生 PG16 下单测试因未配置隔离数据库跳过。下单、购买记录及历史来源 188 项通过，变更的 11 个 TypeScript 文件无诊断。App 历史块 3488 在 `RefundReadSnapshot.ts` 失败，该文件与 `ed9f1272` 相同。另用[下单文件独立测试](../test/erp-checkout-source-continuity.test.ts)核对既有两层历史摘要，保留原整块检查。

本批不新增静态路由。累计新增 701/732，全域可执行 1836 条。31 条余项仍分为 8 条 ERP 静态漏扫、6 个已证实的空方法及 17 条缺合同依据的操作。补记[商业授权流程](admin-pending-common-evidence.md#商业授权的查询和申请)和[供应商结算范围](supplier-api-remaining-evidence.md#线下收银2-项未接入)。

## 第二百七十九批的实际变更

`d02578a3` 接入 [POST /adminapi/notify/sms/pay_code](admin-legacy-notification-catalog.md#旧短信套餐取码与通知)。旧云信套餐、报价及回调与一号通取码分开。按同一管理员确认的套餐、页码、数量和价格复查后才提交，未知结果禁止重发。新增的 `POST /api/sms/pay/notify` 用于接收通知，不额外计入路由快照。后台由原申请人手动核对，通知不代表到账，不修改商城订单或余额。

复算历史报告时发现公共挂载和上批供应商统计页的原始输入未还原。现在逐字节核对两处增量后再校验既有摘要。后台 984 个调用点、1022 个路径变体全部匹配可执行处理器。短信与相关回归 12 文件 556 项通过，含 6 项短信取码 HTTP 测试。另复核拼团合成建库、充值和 ERP 运行时 5 文件 106 项，以及 App 来源 5 个指定分组，均通过。未连接真实服务商，未运行托管 PG16 或重跑全量 App 检查。

累计新增 701/732 条，全域可执行 1836 条。31 条静态余项中，17 条缺合同依据，分别为 11 条[商业授权和服务商交易](admin-pending-common-evidence.md#商业授权的查询和申请)、2 条[供应商自用收银](supplier-api-remaining-evidence.md#线下收银2-项未接入)、1 条[微信会员卡保存](admin-wechat-content-legacy-contract.md#会员卡写入仍缺的依据)和 3 条测试入口。另外 6 条为[已确认空方法](admin-pending-integration-evidence.md#六项原目标为空)，8 条为[ERP 静态漏扫](admin-pending-common-evidence.md#erp-的八条静态缺项)。已注册不可用 21 条，退役 16 条。

## 第二百七十八批的实际变更

`16bc8a34` 接入[供应商统计页的平台收银](admin-pending-fulfillment-evidence.md#供应商统计页的平台收银)。多店版原路由第 2534、2536 行与平台的收银码、列表定义相同，使用管理员认证。两条 GET 仅供具备专用权限的平台管理员明确选择平台范围，禁止指定供应商。未向供应商开放平台流水或收银码。合成余额收款凭据齐全时可显示到账，流水相差一分钱后即回到未核验。

10 个文件 569 项通过，含 5 项收银 HTTP、2 项调用端运行测试。App 来源第 3168 组初次核对发现两个在续作前已变更的相邻文件。按 `80bf7698` 和 `d715da71` 的对应原文校验逆向还原，32、512、2336、3168 四组均通过。15 个变更 Worker TypeScript 文件和供应商统计页 Vue 类型检查无诊断。管理端 983 个调用点、1021 个路径变体均可执行。本批只使用隔离合成数据，未联测真实支付或小程序服务。

累计新增 700/732 条，全域可执行 1835 条。32 条静态余项中，18 条仍缺合同证据，包括 11 条商业授权与服务商交易、2 条[供应商自用收银](supplier-api-remaining-evidence.md#线下收银2-项未接入)、1 条短信取码、1 条微信会员卡保存和 3 条测试入口。其余为 6 个已确认空方法和 8 条 ERP 静态漏扫。保留 21 条已注册不可用及 16 条退役。

## 第二百七十七批的实际变更

[一号通套餐取码](admin-pending-integration-evidence.md#一号通套餐取码)在 `093237e5` 增加旧表单输入与支付宝渠道。隔离测试在修复前复现合法表单返回 400，修复后 10 文件共 620 项通过，含 10 项取码 HTTP 测试。页面运行测试 9 项通过，6 个变更 Worker TypeScript 文件和页面类型检查无诊断。原审计输入和路由计数保持不变。未连接实际支付渠道。

### 第 277 批结束时的 34 条余项

- 20 条仍需合同证据。包括 11 条[商业授权、版权和服务商订单](admin-pending-common-evidence.md#商业授权的查询和申请)、4 条[供应商线下收银](supplier-api-remaining-evidence.md#线下收银2-项未接入)、1 条[短信取码](admin-pending-integration-evidence.md#短信和服务平台的迁移范围)、1 条[微信会员卡保存](admin-wechat-content-legacy-contract.md#会员卡写入仍缺的依据)和 3 条测试入口。签入的[多店版路由](../audit/product-rule-author-source-binding-20261026.json)能确认测试入口位于登录前，方法正文及输入输出未经核实。[清单测试](../test/legacy-api-continuation-ledger.test.ts)分开核验测试入口和真实登录验证码。
- 6 条是[已确认的空方法](admin-pending-integration-evidence.md#六项原目标为空)。8 条是[已挂载的 ERP 静态漏扫](admin-pending-common-evidence.md#erp-的八条静态缺项)。两组继续保留在原报告内。

## 第二百七十六批的实际变更

新增 [一号通套餐微信取码](admin-pending-integration-evidence.md#一号通套餐取码) `POST /adminapi/serve/pay_meal`。代码提交 `435e6f02`。仅明确选定、确认后才申请，平台服务开通状态、数量和报价均在申请时复核。结果未明保留申请，拒绝重复发送。页面隐藏过期图片，撤权时丢弃迟到响应。没有发起真实支付。另一个旧短信取码接口依赖未核实的通知回调，仍单列待补。

10 文件 615 项通过，另加 3 项日志失败和别名重复申请验证后，取码专项重跑 8 项通过。页面运行检查 8 项通过，12 个变更的 Worker TypeScript 文件和页面类型检查无诊断。管理端 981 个调用点、1019 个路径变体都可执行。按原路由扫描累计新增 698/732 条，全域 1833 条可执行。剩余 34 条含管理端 22 条、供应商 4 条、ERP 静态漏扫 8 条。保留 21 条不可用和 16 条退役。

## 第二百七十五批的实际变更

本地提交 `f0dc30bc` 修复[ERP 商品目录和历史回执的归属](admin-pending-growth-evidence.md#erp-商品目录和历史回执的归属)。拒绝商品目录页或任一规格的店铺、应用冲突及夹带凭据的商品字段。商品导入回执签名包含原店铺范围、凭据和已消费授权。仅轮换回调地址后仍可核对原结果。缺少原始证明的旧版本回执返回 409，不重复写入。

13 个新增用例修复前全部失败。隔离回归 10 文件 497 项通过，含 21 项导入 HTTP 及调用端测试。另有 App 来源第 3136 和 3360 组通过，3 个变更 TypeScript 文件无诊断。两条既有导入入口的修复不重复计数，全域静态差异仍为 35 条。

## 第二百七十四批的实际变更

本地提交 `1af10967` 补齐[ERP 编号延迟关联后的取消和退仓](admin-pending-common-evidence.md#erp-编号延迟关联后的取消和退仓)。相同确认事实到达本地关联之前和之后时，原待匹配记录不再错误阻止一次待核登记。取消仅记录未发货整单，退仓另核对原申请与预留。重复推送不重复登记。没有确认支付或退款成功。

5 文件 192 项通过，含 54 项关联业务 HTTP 测试。另有 App 来源第 3136 和 3360 组通过，4 个变更 TypeScript 文件无诊断。全域静态差异仍为 35 条。

## 第二百七十三批的实际变更

本地提交 `671fd062` 补齐[ERP 编号延迟关联后的整单发货](admin-pending-common-evidence.md#erp-编号延迟关联后的整单发货)。仅在首次推送已能核实唯一已付款自营订单并保存摘要的情况下，允许商家补齐两个 ERP 编号后重试。原观察与后续发货回执分开保存。缺少依据、原观察被修改或买家、金额、明细等不一致均拒绝发货。

授权及关联业务 HTTP 测试 50 项通过。另有运行时、协议、输入和清单检查 138 项及两组 App 来源检查通过，3 个变更 TypeScript 文件无诊断。未增加新入口，静态差异仍为 35 条。

## 第二百七十二批的实际变更

本地提交 `93070ac2` 修复[回调地址轮换和撤回](admin-pending-common-evidence.md#erp-回调地址轮换和撤回)。轮换后授权状态与列表一致，旧地址失效，新地址对已处理库存重放不重复记账。撤回和轮换均核实审计写入后的凭据和原授权。未完成授权或授权失效的连接仍能撤回。

隔离回归 10 文件 471 项通过，其中授权和关联业务 HTTP 用例 41 项。另有 App 来源第 3136、3360 组通过，3 个变更 TypeScript 文件无诊断。未新增路由。

### 第 272 批结束时的 35 条余项

| 分类 | 数量 | 当前核实结果 |
| --- | ---: | --- |
| 管理端设置 | 6 | [原资源方法为空](admin-pending-integration-evidence.md#六项原目标为空)，不能据此推定为读取表单 |
| 商业授权、版权和服务商订单 | 11 | [主体和产品标识](admin-pending-common-evidence.md#商业授权的查询和申请)、上游授权与回执仍需核实 |
| 服务和短信付款 | 2 | [付款操作](admin-pending-integration-evidence.md)缺渠道订单与核销凭据 |
| 微信会员卡保存 | 1 | [会员卡合同](admin-wechat-content-legacy-contract.md)缺目标商户和模板归属 |
| 供应商线下收银 | 4 | [管理端代管](admin-pending-fulfillment-evidence.md)及[供应商自用](supplier-api-remaining-evidence.md)各两条。门店和店员编号不能证明供应商收款归属 |
| 测试入口 | 3 | [管理端 index](admin-pending-common-evidence.md)和[供应商 index、code](supplier-api-remaining-evidence.md)缺有效业务合同 |
| ERP 静态漏扫 | 8 | [历史清单](admin-pending-common-evidence.md#erp-的八条静态缺项)保留原分组。已用合成数据验证授权、库存、整包发货、[商品导入](admin-pending-growth-evidence.md#从聚水潭导入平台商品)和待核流程，取消与退仓没有自动退款 |

21 条仍需确认合同或业务证据，另有 6 条旧空方法和 8 条 ERP 静态漏扫。已退役 16 条、已注册不可用 21 条另计。

## 第二百七十一批的实际变更

本地提交 `eb3af918` 补上[订单回调和库存回执的提交检查](admin-pending-common-evidence.md#erp-订单回调和库存回执的提交检查)。实际连接的三种订单回调经过签名、授权、店铺和订单核验。整单快递发货只写一次，取消和退仓维持待核状态。初次领取、释放和重领回执都在延迟约束执行后再确认，避免凭据版本漂移仍成功更新库存。

隔离回归 10 文件 466 项通过，另有 App 来源第 3136、3360 组通过，3 个变更 TypeScript 文件无诊断。仍保留 35 条静态差异，未把 HTTP 503 待核记录视为退款成功。

## 第二百七十批的实际变更

本地提交 `d962d15c` 修复[ERP 门店目录和绑定结果的一致性](admin-pending-fulfillment-evidence.md#erp-门店目录和绑定结果的一致性)。旧目录返回的 datas 也可用于绑定。拒绝双份数据、错误分页、重复、越界、空白和含凭据的门店名。目录读取期间原授权发生变化须重新查询。新增 12 项检查，修复前 8 项失败。

隔离回归 10 文件 459 项通过，App 来源第 3136、3360 组通过，6 个变更 TypeScript 文件无诊断。本批未增加路由，全域静态差异依然 35 条。

## 第二百六十九批的实际变更

本地提交 `68d55fcf` 修复[库存与商品导入的授权复核](admin-pending-common-evidence.md#erp-库存与商品导入的授权复核)。新增 5 个 HTTP 用例，修复前均错误地返回成功。用登记连接生成的回调地址完整验证授权、绑定、库存更新和重放。授权失效阻断查询，查询与提交之间的授权变更阻断写入，延迟约束引发的变更使库存和流水一起回滚。旧预览也无法跨授权导入。

隔离回归 10 文件 447 项通过，App 来源第 3136、3360 组通过，5 个变更 TypeScript 文件无诊断。保留全域 35 条静态差异。

## 第二百六十八批的实际变更

本地提交 `5aa4ed41` 修复[三条 ERP 授权路径](admin-pending-common-evidence.md#erp-授权链接和换取凭据)。合成回调复现链接重复使用同一连接版本、分区账号使用平台权限、换取凭据时原授权记录变化、凭据关联的授权失效后仍能读取令牌等问题。成功回调消费授权状态与连接版本，重新授权后须重新核对店铺。仅有管理权限不能读取令牌。失败回调不使用 HTTP 200 确认。

隔离回归 10 文件 442 项通过，包含 14 项授权 HTTP 用例。App 历史来源第 3136、3360 组通过，4 个变更 TypeScript 文件无诊断。仍按原脚本保留 ERP 8 条静态差异，全域 35 条。

## 第二百六十七批的实际变更

本地提交 `09268bfc` 修复 [ERP 库存提交前的延迟写入](admin-pending-common-evidence.md#erp-库存提交前的延迟写入)。修复前，延迟改写流水、改动 SKU 库存、删除操作回执三种合成请求都错误地返回 HTTP 200。现在完成回执后先执行延迟约束，再核对授权和整条回执，随后复查所有商品与 SKU、流水及观察时限。测试另覆盖领取次数变化。冲突时仅保留领取阶段的观察，租期结束后重试及重放只记一次库存流水。

5 文件 362 项及 App 来源第 3136 和 3360 组通过。明确合成用例的可选布尔参数类型后，ERP 运行时 78 项重跑通过，3 个变更 TypeScript 文件无诊断。另记录[微信会员卡写入的渠道判定缺项](admin-wechat-content-legacy-contract.md#会员卡写入仍缺的依据)。本批静态待补仍为 35 条。

## 第二百六十六批的实际变更

本地提交 `a549c7ca` 接入[聚水潭平台商品导入](admin-pending-growth-evidence.md#从聚水潭导入平台商品)。POST /adminapi/product/import_erp_product 从单列款式表读取 SPU。已挂载的 GET /erpapi/product/syncProduct 在指定款式时执行同一预览及确认合同，空请求保留 503。两个入口均不读服务器路径，不声称旧队列已接收。按平台管理员的实时权限及独占默认店铺连接查询，确认时重新获取资料，只写入零库存的下架自营商品。商品、SKU、审计、事件和 ERP 回执要么全部保存，要么整批回滚。

[隔离 HTTP 与 Vue 测试](../test/admin-erp-product-import-http.test.ts)覆盖两种规格、单列去重、重复编码、数字菜单、同源确认、跨入口版本复用、权限和绑定变化、回执触发器篡改及断线重试。网络全部使用合成响应。扩展检查 24 文件 977 项通过，另一个文件因测试变量重名未加载。修正后针对该文件及相关测试重跑 4 文件 280 项通过，数量有重叠。按 4b100edc 的原始字节补足商品输入的历史还原证明，12 组 App 历史来源复验通过。17 个变更 TypeScript 文件与管理端相关 Vue 类型检查通过。

按未改动的静态脚本新增 1 项管理端接口。累计新增 697 条，现可执行 1832 条，待补 35 条，包括平台后台 23 条、供应商 4 条及 ERP 8 条。ERP 原始运行时清单是历史记录，静态脚本未扫描该域，已执行的同步入口不重复计数。后台 980 个调用点展开为 1018 个路径变体，均命中可执行目标。

## 第二百六十五批的实际变更

本地提交 `85183733` 接入 [GET /adminapi/system/clear/recycle](admin-pending-integration-evidence.md#清空平台自营商品回收站)。动态路由按方法和模板计一条，仅支持明确确认的自营商品回收站，最多十件、整批回滚。未接入其他清理类型。单件和批量清理都增加旧分类、品牌和标签引用保护。需由所有者单独更新保护函数，本轮未安装到业务库。

累计新增 696 条，现可执行 1831 条，静态待补 36 条，含平台后台 24 条、供应商 4 条和 ERP 8 条。后台 979 个调用点、1017 个路径变体均有可执行目标。

联测中 19 份文件通过，匿名测试使用的数字分类和更新保护函数期间出现的清理 503 另行复核。独立核验受限 SQL 角色，修正匿名样例和验证顺序，完整加载后单件与批量、代理、处理器和清单 4 文件 234 项通过。另有 10 组 App 历史来源、13 个变更 TypeScript 文件和相关 Vue 页面检查通过。

## 第二百六十四批的实际变更

本地提交 `428a7c0c` 修复 [ERP 未匹配订单的回执重试](admin-pending-common-evidence.md#erp-未匹配订单的回执重试)。发货、取消、退仓三种回调均复现待匹配记录携带业务结果仍返回 503 的问题。现拒绝相互矛盾的状态，禁止重试带出该结果，并在释放前核对原领取记录。

隔离回归 7 文件 382 项通过。新增事务内两种变化的回滚测试后，整份 ERP 运行时测试 74 项通过。App 来源第 3360 组和 3 个变更 TypeScript 文件检查通过。同步纠正公众号和短信待补小计。仍有 37 条静态待补，未向真实 ERP 或支付平台发送请求。

## 第二百六十三批的实际变更

本地提交 `6cfb269b` 接入[平台短信提醒开关](admin-pending-integration-evidence.md#平台短信提醒开关)的表单和保存。九个旧字段中，支付、发货、改价三组对应当前四个通知事件，其他六个只维护已安装的旧开关。使用隔离合成订单验证快递发货消费者读取开关及生成短信投递记录，未调用外部短信平台。

累计新增 695 条，现可执行 1830 条，静态待补 37 条，含平台后台 25 条、供应商 4 条和 ERP 8 条。后台 978 个调用点、1016 个路径变体均有可执行目标。

联测 25 个文件 978 项通过，另一个文件因测试变量重名未加载。更名并补查含空格的无效模板后，处理器及短信 3 个文件共 10 项通过（含复跑）。App 签入来源另查 10 组通过。13 个变更 TypeScript 文件和相关 Vue 页面类型检查通过。

## 第二百六十二批的实际变更

本地提交 `25af64be` 修复 [ERP 库存回执的重复确认](admin-pending-common-evidence.md#erp-库存回执的重复确认)。11 种异常记录原来均误回 HTTP 200，现返回 409。加入把数量不符的待核对事件改标为成功的反例，原批重发仍保留后续销售结果。回执只保存变动行数，旧库存流水未关联事件主键，本次校验不能从流水反推每一笔历史变动。

隔离合成联测 7 文件 378 项通过，App 来源第 3360 组和 3 个变更 TypeScript 文件检查通过。新增销售后重试断言后，对相关 13 项再验证通过。源文件按原始摘要逐层回读。此项修复已挂载的 ERP 处理器，静态新增量为 0，待补仍为 39 条。

## 第二百六十一批的实际变更

本地提交 `19fab499` 接入[普通等级任务](admin-ordinary-level-task-evidence.md#普通等级任务管理)的列表、表单、保存、快速修改、显隐、达成开关和删除。任务类型、单位、阈值及历史完成记录语义参考公开标准版，保留多店版调用形状。独立授权与版本复核保护任务写入。已有完成记录时仅可改排序和说明。未导入生产数据，未改变会员升级与折扣逻辑。0211 仅在合成库执行，未安装时返回 503。

累计新增 693 条，现可执行 1828 条，静态待补 39 条。余项为平台后台 27 条、供应商 4 条、ERP 8 条。六条已证实空动作和 ERP 的静态漏扫仍单列。后台 976 个调用点展开 1014 种路径，全部命中可执行目标。历史摘要按完整文件及逐项调用逆向核对。

19 个文件 934 项通过，另有 10 组 App 签入来源检查和现行等级页面 37 项运行检查通过。14 个变更 TypeScript 文件及等级页面 Vue 类型检查通过。旧 `admin-level-definitions-frontend.test.ts` 的 17 项挂载均因缺少路由注入读取 `fullPath` 失败，用 `9cc77666` 原页面和原测试独立复现。保留旧测试和门禁。

## 第二百六十批的实际变更

本地提交 `205b9289` 修复 [ERP 已发货回调的重复确认](admin-pending-common-evidence.md#erp-已发货回调的重复确认)。首组 10 项矛盾证据在修复前均误得 HTTP 200。加上商品快照、委派和收件人等边界，15 项现在均拒绝且无副作用。正常收货、通知完成及后续售后仍可确认原回执。6 个文件 148 项检查和 2 个变更文件类型检查通过，使用隔离 PGlite 和模拟供应商。未变更旧路由清单，余 46 条。

## 第二百五十九批的实际变更

本地提交 `2639824e` 修复[收款资料更正后的审核](admin-withdrawal-legacy-routes.md#收款资料更正后的审核)。修复前，旧和现代接口都能从更正前打开的页面通过申请，合成测试均得到 200。现在审核页提交本人看到的版本，服务在锁内复核。资料或审核员不匹配时返回 409，刷新后才能确认。拒绝退回也核对版本。重放同一结果不重复出账或退佣。该批不新增路由，余 46 条。

提现业务及双端用例 49 项通过，另 3 项外部数据库用例未运行。已补入供应商登录权限测试、推广员列表和提现审核的历史还原，保留原摘要。会员合同、历史入口、路由及快递模块复测 256 项通过。11 个变更 TypeScript 文件及后台页面类型检查通过。另行运行的 `membership-rights-source-binding.test.ts` 在收集时仍报 `Membership card activation complete current rules differ`，客户端与服务端导航源和此套件的规则还原链自 `ed9f1272` 未变。未放宽门禁。

## 第二百五十八批的实际变更

本地提交 `e26f3045` 接入第 726、728 行 [GET /adminapi/finance/extract/:id/edit 和 PUT /adminapi/finance/extract/:id](admin-finance-and-point-form-evidence.md#申请人确认的收款资料更正)。会员从原申请回执确认本人收款资料，平台审核员以独立权限预览和提交。支持待审核银行卡、支付宝和手动微信，原申请回放不重复扣款。拒绝仅凭数字菜单授权、越权附件、失效版本及审核后的变更。合成事务覆盖审计失败回滚，不触发打款。修复旧浏览器入口对附件导入后读取器的还原，保留之前各层的摘要。

合计新增 686 条，现可执行 1821 条，余 46 条。后台客户端 969 个调用、1007 个路径变体全部可执行。20 个文件共 800 项通过（含修复审核页还原后重跑的 168 项），3 项需外部数据库的用例未运行。另有 App 来源抽查 10 项和 UniApp 提现运行时 87 项通过。Worker 变更范围和两端页面类型检查通过。

## 第二百五十七批的实际变更

本地提交 `b4cdc6bc` 修复 [POST /erpapi/stock/callback 的跨批次库存重复上报](admin-pending-common-evidence.md#erp-库存跨批次重复上报)。相同 SKU 和上游版本随其他商品重新组批时，写入前核对同一连接及店铺已提交的 SKU 回执、上游明细、授权范围、商品归属与锁定的本地库存。重复行须无需变更，防止回填已售库存。原实现对同版明细冲突返回 200，修复后整批返回 409，不写其他商品或流水。不同版本继续按当次核实的事实处理。

6 个文件 341 项检查及 App 来源第 3360 组通过。3 个变更 TypeScript 文件类型检查通过。使用隔离 PGlite 和模拟 ERP，未连接真实供应商。此项属于已有运行时处理器的修复，静态余数仍为 48。

## 第二百五十六批的实际变更

本地提交 `cb99d566` 将旧清单第 397 行 [POST /adminapi/app/wechat/push](admin-wechat-content-legacy-contract.md#逐人推送首篇图文) 接入后台图文页。复用启用图文组和已验证的公众号关注投影，逐人核对远端身份后只发首篇。预览确认与发送分步，计划绑定管理员、公众号配置、图文和名单。每步发送前登记唯一收件人及文章，用原请求号核对进度。拒绝部分权限、数字菜单、身份或内容变化。单人被拒收、结果不明或回执落库失败时停止。未改现代推送入口。

20 个文件的 763 项合成检查通过，另核对 9 组 App 历史来源。15 个变更 Worker TypeScript 文件及后台图文页 Vue 类型检查通过。未联系真实公众号，未做原生多连接并发验证。多店版原始回执未获证实，公开版依据及新增请求约定见上文合同。

后台 967 个调用点展开 1005 条路径变体，全数命中可执行处理器。累计新增 684 项，待补 48 项。相比第 255 批仅移除图文推送，管理端 36 项中微信还剩会员卡保存。供应商 4 项、ERP 静态未识别 8 项、原方法为空 6 项及退役和不可用范围均未变。

## 第二百五十五批的实际变更

本地提交 `538eab83` 接入[一号通平台密码修改和手机换绑](admin-pending-integration-evidence.md#一号通平台密码修改和手机换绑)。校验当前绑定、旧版平台登录、专用权限和发码来源，提交前消耗发码编号并使原平台登录失效。结果未确认时禁止重复变更。两种操作使用各自的服务商请求字段，未向真实账号发码或提交修改。

专项验证 3 文件 43 项通过，随后 26 文件联测 816 项通过，9 组 App 历史检查通过。14 个变更 Worker TypeScript 文件、物流管理及通知管理页面 Vue 类型检查通过。管理端 966 个调用点展开 1004 条可执行路径。累计接入 683 项，剩余管理端 37 项、供应商 4 项、ERP 8 项。

### 第 255 批结束时的 49 条余项

下表按归属和当前缺口分组，每条只计一次。原目标为空、缺少合同及静态未识别分别核对。历史表里的动作数以当时的提交为准。

| 接口域和业务 | 数量 | 继续实现前需要核实的事实 |
| --- | ---: | --- |
| 管理端设置组 | 6 | [六个资源裸读](admin-pending-integration-evidence.md#六项原目标为空)已确认旧方法为空，未按表单或占位成功计算 |
| 管理端会员 | 7 | [普通等级任务](admin-ordinary-level-task-evidence.md)缺多店版任务实体、完成记录及资格计算规则 |
| 管理端授权和版权 | 11 | [商业授权及服务商订单](admin-pending-common-evidence.md#商业授权的查询和申请)缺主体、产品标识、回执及授权密钥保管规则 |
| 管理端提现 | 2 | [收款资料编辑](admin-finance-and-point-form-evidence.md#提现申请的原始意图)缺收款人更正确认和原申请重放规则 |
| 管理端服务与短信 | 4 | [付款及短信配置](admin-pending-integration-evidence.md)各两项，缺支付订单核销和配置分类字段的对应关系 |
| 管理端微信 | 2 | [会员卡保存和图文推送](admin-wechat-content-legacy-contract.md)缺远端素材归属、发送授权和结果核对 |
| 管理端 ERP 导入及系统清理 | 2 | [SPU 上传](admin-pending-growth-evidence.md#商品导入与清理的证据边界)缺实际派发、覆盖与重试合同，[按类型清理](admin-legacy-v4-crosscheck.md#业务核对)缺保留和恢复范围 |
| 管理端代管和供应商自用收银 | 4 | [代管](admin-pending-fulfillment-evidence.md)及[自用](supplier-api-remaining-evidence.md#线下收银2-项未接入)各两项，缺收款主体与供应商的可靠映射 |
| 管理端和供应商测试入口 | 3 | [管理端 index](admin-pending-common-evidence.md#管理端通用组)及[供应商 index、code](supplier-api-remaining-evidence.md)缺多店版处理目标正文和调用证据 |
| ERP 运行时 | 8 | [静态漏扫](admin-pending-common-evidence.md#erp-的八条静态缺项)另列运行时验证。已有七条存在授权或回调处理，商品同步仍返回 503，不能将静态余数等同于未注册数量 |

## 第二百五十四批的实际变更

本地提交 `1cce2840` 接入[旧一号通平台账号注册](admin-pending-integration-evidence.md#旧一号通平台账号注册)。手机号和平台账号须一致，独立平台发码和短信注册不能互相代替。首轮 3 文件 26 项及随后 24 文件 799 项、9 组 App 历史检查通过。13 个变更 Worker TypeScript 文件及物流和通知两页 Vue 类型检查通过。未实际发码或注册。

管理端 964 个调用点展开 1002 条可执行路径。原待补中累计接入 681 项，剩余管理端 39 项、供应商 4 项、ERP 8 项。

## 第二百五十三批的实际变更

本地提交 `85d7a443` 接入[旧一号通平台账号登录](admin-pending-integration-evidence.md#旧一号通平台账号登录)。使用独立的旧平台凭据核实账号，绑定脱敏查询。核权、轮换失效、重新登录期间的在途请求及 v2 协议隔离均使用合成数据测试。

初测 30 项通过。19 文件联测 764 项通过，物流页的 App 历史来源记录未同步，另有第 416 组来源检查报同一问题。按原始快照重建第 431 项当前文件和逆向差异后，4 文件复测 419 项与 9 组 App 历史检查通过。15 个变更 Worker TypeScript 文件和物流页 Vue 类型检查通过。

管理端 963 个调用点展开 1001 条可执行路径，累计接入 680 项，剩余管理端 40 项、供应商 4 项、ERP 8 项。

## 第二百五十二批的实际变更

本地提交 `9882386c` 接入[短信账号注册](admin-legacy-notification-catalog.md#短信账号注册)。只向预配置的账号、手机号和域名开放，绑定最近五分钟内的短信发送回执。未决请求只可核对，不能自动重发。使用隔离夹具和模拟服务商，未实际发码或注册。

串行联测 26 文件 810 项、9 组 App 历史检查、15 个变更 Worker TypeScript 文件和通知页 Vue 类型检查均通过。管理端 962 个调用点展开的 1000 条路径均有处理器。累计接入 679 项，剩余管理端 41 项、供应商 4 项、ERP 8 项。

## 第二百五十一批的实际变更

本地提交 `da693733` 接入[短信账号连接与退出](admin-legacy-notification-catalog.md#短信账号连接与退出)。使用预配置的账号和密钥，逐项领取确认过的公共模板并回查。退出对所有管理员生效，连接版本变化后拒绝在途的旧结果。未登录真实账号。

24 文件 797 项和 9 组 App 历史检查通过。Worker 类型检查发现公共模板和报价联合类型中的模板编号可能为空，改用字符串判断，复测 19 项 HTTP 通过。20 个变更 Worker TypeScript 文件及通知页 Vue 类型检查通过。

管理端 961 个调用点展开的 999 条路径均匹配可执行处理器。累计接入 678 项，剩余管理端 42 项、供应商 4 项、ERP 8 项。

## 第二百五十批的实际变更

本地提交 `9b977346` 接入[短信公共模板和报价](admin-legacy-notification-catalog.md#短信公共模板与套餐报价)。按页查询公共模板的拥有状态和套餐数量、价格。单独配置旧短信目录账号与传输令牌，报价 GET 不向远端发送凭据。没有真实访问服务商或发起购买。

首轮 9 项 HTTP 测试通过。20 文件联测 772 项通过，1 项仍期望公共模板未登记权限。改为核对独立读取权限、拒绝 POST，并实际验证旧账号模板等四类授权均不能调用公共目录。复跑 5 文件 55 项通过。9 组 App 历史检查、14 个变更 Worker TypeScript 文件和通知页 Vue 类型检查通过。

管理端 959 个调用点、997 条路径变体全部匹配。原待补中累计接入 676 项，剩余管理端 44 项、供应商 4 项、ERP 8 项。另记录[公开版测试入口及版权设置](admin-pending-common-evidence.md)和多店版之间的证据差异，未变更已确认空动作范围。

## 第二百四十九批的实际变更

本地提交 `e9967f7b` 接入[一号通账号验证码](admin-pending-integration-evidence.md#一号通账号验证码)的三个 POST。平台与短信发送使用不同服务路径及独立权限，按手机号和管理员共同限流。校验绑定最近的有效平台发送记录，不保留验证码、不签发登录凭据。仅验证了合成提供方，旧服务在线可用性待核实。

串行核验 18 文件 761 项和 9 组 App 历史检查通过，13 个变更 Worker TypeScript 文件及通知页 Vue 类型检查通过。管理端 957 个调用点、995 条路径变体全部匹配。原待补中累计接入 674 项，剩余管理端 46 项、供应商 4 项、ERP 8 项。

## 第二百四十八批的实际变更

本地提交 `76efdca6` 接入 [POST /adminapi/serve/opn_express](admin-pending-integration-evidence.md#电子面单开通及发件配置)。验证平台权限、启用的公司和同账号云打印模板。先核实面单已开通，再事务更新发件配置，保留本地发货开关。两个物流入口共用开通服务，未决请求相互阻止重复发送。打印机编号仅核对格式。未实际开通或打印。

首轮 HTTP 用例中，物流查询已开通时只核对状态，不能用于验证二次开通被拦截。将合成账号设为两个服务均未开通并增加反向校验。面单表单改为展开时挂载，快递页与一号通运行测试 33 项通过。串行定向核验 17 个文件 739 项通过，另有 9 组 App 历史检查通过。补充发货读取和并发请求后复跑面单 HTTP 和组件共 17 项通过。15 个变更的 Worker TypeScript 文件与快递页 Vue 类型检查通过。

管理端 954 个调用点、992 条路径变体均命中可执行处理器。原待补中已接入 671 项，仍有管理端 49 项、供应商 4 项、ERP 8 项。另校正[提现与充值边界](admin-withdrawal-legacy-routes.md#提现资料与充值退款的处理边界)中的已接入状态，不重复计数。

## 第二百四十七批的实际变更

本地提交 `9d75684b` 接入[开通短信服务和修改签名](admin-legacy-notification-catalog.md#开通短信服务和修改签名)。两个操作分别授权，共同约束同一账号的未决操作。验证码只用于本次改签。申请后须回查同一签名，审核中和通过分别显示。合成账号测试未请求真实验证码或变更真实服务。

串行定向核验 16 文件 740 项和 9 组 App 历史检查通过。类型检查发现核对无原记录时使用的 HTTP 404 不在项目异常类允许范围，改为 HTTP 412 并复跑 18 项 HTTP 测试通过。13 个变更的 Worker TypeScript 文件与通知中心 Vue 类型检查通过。后台 953 个调用点，991 个路径变体均匹配可执行处理器。剩余 62 项。

## 第二百四十六批的实际变更

本地提交 `dd042ab0` 接入 [GET /adminapi/serve/open](admin-pending-integration-evidence.md#一号通服务开通)。带副作用的旧 GET 增加明确的目标确认和请求编号。外部写入前先提交操作意向，写入后必须回查同一账号对应的服务状态。仅使用合成账号和服务替身。

首轮开通 HTTP 测试 12 项通过，1 项发现 HEAD 在业务鉴权错误下仍为 HTTP 200。已在鉴权前拒绝 HEAD 并断言 405、Allow 和禁用缓存。新增并发重试场景后，13 个文件共 702 项通过，另有 8 组 App 历史检查和 33 项页面测试通过。补充旧物流驱动和两种旧调用的来源断言后，续作清单 5 项复跑通过。12 个变更的 Worker TypeScript 文件和快递页面 Vue 类型检查通过。

管理端 951 个调用点、989 个路径变体均匹配可执行处理器。清单仍有 64 项。其中管理端 52 项、供应商 4 项、ERP 8 项。另核对了[面单设置与短信签名](admin-legacy-v4-crosscheck.md#服务开通相邻操作的证据)的调用与字段，未将它们计作完成。

## 第二百四十五批的实际变更

本地提交 `1295279c` 接入 [GET /adminapi/serve/meal_list](admin-pending-integration-evidence.md#一号通服务套餐)。按服务类别读取同一账号的套餐，逐项验证类型、数量、十进制价格和账号边界。使用合成服务，未向服务商请求报价、付款或开通。

定向验证 12 文件 687 项、8 组 App 历史检查、31 项页面测试通过。13 个变更的 Worker TypeScript 文件以及快递页面 Vue 类型检查通过。管理端 950 个调用点、988 个路径变体全部匹配可执行处理器。逐条清单剩余 65 项。

## 第二百四十四批的实际变更

本地提交 `f1929dee` 接入[两个短信模板申请入口](admin-legacy-notification-catalog.md#提交短信模板申请)。通知和一号通的 POST 分别授权，复用专属短信账号、同一份申请意向和受理记录。申请结果不明时只允许人工核对。后台支持分页查询申请记录。使用合成服务，未向真实服务商提交申请。旧调用方须提供新增的请求编号。

串行定向核验通过 16 个文件 718 项及 9 组 App 历史检查。完善页面查询和并发用例后复跑 HTTP、页面和续作清单 3 个文件 18 项通过，包含模拟远端处理期间从另一入口同时申请，仅发生一次外部提交。两次测试范围重叠。15 个变更的 Worker TypeScript 文件无诊断，通知页面 Vue 类型检查通过。后台 949 个调用点、987 个路径变体均匹配可执行处理器。

清单剩余 66 条，其中管理端 54 条、供应商 4 条、ERP 8 条。仍保留空动作、ERP 静态漏扫、已注册不可用及既有退役项各自的分类。未执行完整发布校验。

## 第二百四十三批的实际变更

本地提交 `3718c64d` 接入[一号通平台账号及面单开通状态](admin-pending-integration-evidence.md#一号通平台账号及面单开通状态)。快递公司页按需请求 GET `/adminapi/serve/info` 和 `/adminapi/serve/dump_open`。平台应用额外核对预期账号，保留两种权限和各自的响应范围。使用合成数据和服务商替身。

前一提交 `cc5eb6ee` 在隔离目录复现快递历史核对 16 项失败。本批核验完整新文件后还原快递页面、页面测试夹具、面单任务三份历史来源。13 组缺少旧日志，已复用[原始日志身份核验](../test/helpers/adminStoreLocalFrozenEvidence.ts)。仅允许已签入的 150 条路径，缺失时仍须有本机原始文件并满足摘要与长度校验。无原始证据的环境仍会失败。首轮新增的调用断言中引号已按原始客户端更正。

回归 16 个文件 727 项通过。移除临时日志副本后复跑 12 个文件 674 项通过，包含原快递 150 项。两次结果有重合。管理端页面 31 项通过，App 历史来源定向 8 组通过。17 个变更的 Workers TS 文件及页面类型检查通过。后台 947 个调用点及 985 个路径变体匹配。累计新增 664/732，平台余 56，供应商余 4，ERP 余 8，共 68。

## 第二百四十二批的实际变更

本地提交 `450f7013` 对照[标准版 V4 后台手册](admin-legacy-v4-crosscheck.md)，匹配管理端剩余 58 项中的 30 项。离线复核表格一致，错误摘要被拒绝。手册标记废弃的 8 项仍按多店版待补处理。

本地提交 `a6eb6fd6` 完成[微信图文收件人预检](admin-wechat-content-legacy-contract.md#图文推送的本地收件人核对)。核对整组文章、会员、绑定、账号级关注事件与权限。微信回归 6 个文件 61 项通过，修正回调测试夹具类型后预检 23 项复跑通过，3 个变更的 TS 文件无诊断。未调用微信或增加投递入口，待补总数仍为 70。

## 第二百四十一批的实际变更

本地提交 `f365ece6` 接入 [GET /adminapi/agent/promoter/mode/:type](admin-pending-growth-evidence.md#查看已发布的推广方式)。按推广员和渠道核实已发布的商品链接、商品海报与分销码。公开功能说明支持三种用途，类型编号与返回字段是本次迁移约定。未改动分销资格、绑定关系和发码流程。

回归 14 文件 542 项及[页面](../test/admin-promotion-mode-frontend.test.ts)、推广员目录等 4 文件 28 项通过。App 历史来源定向 8 组通过，变更的 14 个 Workers TypeScript 文件与推广人列表页面类型检查通过。后台 945 个调用点和 983 个路径变体全部匹配。累计新增 662/732，平台余 58，供应商余 4，ERP 余 8，共 70。

## 第二百四十批的实际变更

本地提交 `03e1560d` 接入 [GET /adminapi/download](admin-pending-common-evidence.md#下载平台素材原图)。旧第 44 行确认文件下载用途，目前只支持平台素材中心可验证的原图。对象读取前后在独立只读快照内复核权限和归属，响应使用固定文件名。合成测试覆盖读取期间撤权、删除、文件损坏、类型不符、请求层会话变更和下载大小校验。

回归 13 个文件 550 项通过，App 历史来源定向 6 组通过。12 个变更的 Workers TypeScript 文件及素材页类型检查通过。后台 944 个调用点与 982 个路径变体全部匹配。累计新增 661/732，平台余 59，供应商余 4，ERP 余 8，共 71。六个已确认的空方法和八条 ERP 静态缺项仍包含在余项内。

## 第二百三十九批的实际变更

本地提交 `d0ebe9bc` 接入 [GET /adminapi/r](admin-pending-common-evidence.md#后台路由地址)。旧路由第 53 行明确用途。运行历史页按方法和地址查询本人的后台路由模板，限平台账号的独立授权，只显示通过基础权限判断的注册项。旧响应格式与访问范围未核实，保留测试地址为待补项。

回归 15 个文件 572 项通过，App 历史来源定向 5 组通过，11 个变更的 Workers TypeScript 文件与运行历史页类型检查通过。后台 943 个调用点和 981 个路径变体均匹配。累计新增 660/732，平台余 60，供应商余 4，ERP 余 8，共 72。既有不可用、退役和空方法分类未变。

## 第二百三十八批的实际变更

本地提交 `1381112c` 接入 `GET /adminapi/queue/stop/wrong_queue/:id`，并补全[电子面单重试](admin-pending-integration-evidence.md#电子面单重试和停止)。根据已签入的任务类型、订单服务、调用方法与当前发货账本，停止仅作用于已由本平台重试且未请求签发的第 8 类任务。按具体任务号、明细与订单核对，允许保留已成功项后停止其余未签发项。原始 PHP 停止方法内部合同不明。未恢复任意 PHP 作业，不把受理记为签发成功。

合成验证发现商品数量冲突进入临时重试分支、测试忽略登录令牌复用，已修正并按实际签发次数断言。另加人工关闭后禁止重新申请的用例。回归 17 文件 589 项、App 历史五个分组通过，18 个变动 TypeScript 文件无诊断，管理页 Vue 类型检查通过。最终另跑含人工关闭和三端面单的 4 文件 53 项通过。数据库函数、触发器仅在隔离合成库安装，承运商与消息队列为测试替身，未执行远端验证。

后台 942 个调用点、980 个路径变体均匹配。按方法和路径新增一条，累计补齐 659/732，管理端余 61，供应商余 4，ERP 余 8，共 73。六条原目标为空的 GET 仍列入余项。

## 第二百三十七批的实际变更

本地提交 `9c7a0c79` 修复[批处理历史与逐项结果](admin-pending-integration-evidence.md#平台批处理历史与逐项结果)。旧接口与管理端别名现在在同一只读快照内核验平台身份和明细归属，拒绝同号歧义与跨商户混单。列表与明细不再返回原始缓存键、自由文本及可能敏感的历史标题。修复管理页关闭、切换及登录变化后的迟到响应覆盖。

14 文件 539 项通过，供应商导出和历史原生 PostgreSQL 的 20 项因未启用独立测试数据库跳过。定向 App 三组、4 个变动 TypeScript 文件及管理页 Vue 类型检查通过。仅修复既有入口，未计新增，仍待补 74 条。

## 第二百三十六批的实际变更

本地提交 `2f4e1e81` 补入同一重试入口的[平台配送和虚拟发货](admin-pending-integration-evidence.md#配送和虚拟发货重试)。复用现有发货服务和隔离事务，逐单核对配送员或手工虚拟商品。确认资料漂移、明细错配、核销码或内容变化都拒绝使用原回执。更换操作者或重放不会重复发货。合成安装使用显式核对任务类型的 `finish_v2`，未安装到真实环境，未连接外部服务。

17 文件 551 项全过，包括三种类型的管理端表单丢失响应重放、数据库履约、代理、权限和打印回归。App 关联四组通过，变动 Workers 类型检查与管理页 Vue 类型检查通过。方法和路径未新增，累计 658/732，仍缺 74 条。旧执行器缓存任务、异步打印任务、中断运行中的任务仍保留待核。

## 第二百三十五批的实际变更

本地提交 `308369c8` 接入[手动发货任务重试](admin-pending-integration-evidence.md#手动发货任务重试)。`GET /adminapi/queue/again/do_queue/:id/:type` 本批仅支持平台类型 7。逐单复核未执行和失败项，限制独立授权、订单归属和运单唯一性，确认后在同一事务内核对履约、通知、队列进度和回执。桌面和移动端均可重新提交丢失的回执。合成数据库之外未安装函数，未调用外部服务。

首次验证暴露了合成角色缺少 `order_waybill_job` 权限和回执字段排序问题，已修正。随后 15 文件 530 项通过 529 项，全路由匿名访问发现缺确认头先返回参数错误。调整登录检查顺序并覆盖匿名与 HEAD 后，两个相关文件复跑 16 项全过。另查 App 历史源四组通过，变动 Workers 类型检查无诊断，管理页 Vue 类型检查通过。按方法和路径累计补入 658/732，管理端剩余 63 → 62，总计 75 → 74。其他任务类型及 `GET /adminapi/queue/stop/wrong_queue/:id` 仍需分别复核执行合同。

## 第二百三十四批的实际变更

本地提交 `b4aaeb62` 补齐[只读运行角色登记停用空间](admin-legacy-storage.md#只读运行角色登记停用空间)。缺少专用函数或权限检查失败时，默认角色不会请求云端。隔离数据库覆盖直接写入及危险字段拒绝、权限漂移、登记与审计回滚。9 个文件 86 项通过，4 个变更文件无类型诊断。未修改实际角色、未安装到真实数据库、未联调云端，待补仍为 75。

## 第二百三十三批的实际变更

本地提交 `08554f82` 修复[现代存储读取](admin-legacy-storage.md)误报绑定及读取密钥原文的问题，与旧入口共用只读快照。首次测试 263 项中有 1 项发现缺少禁止缓存头，已在认证前补齐。复扫路由并还原来源后 14 文件 509 项通过，App 第 32、512、2496、3552、3680 组通过，9 个变更文件无类型诊断，附件页 Vue 类型检查通过。未新增入口，总待补仍为 75。

## 第二百三十二批的实际变更

本地提交 `f0634e4d` 接入[同步云存储列表](admin-legacy-storage.md#同步云存储列表)。先核对、再确认，新增记录停用，保留当前 R2 绑定。旧客户端需适配确认头。清单、事务、页面请求与同一操作重放均用合成数据验证。平台待补 64 降至 63，总待补 76 降至 75，后台 939 个调用点、977 个路径变体全部匹配。

首轮 15 文件 526 项中 525 项通过，附件页来源测试仍按旧行号核对直传组件。补入新组件的精确还原与越权变更反例后，重跑两个来源文件和附件页共 285 项通过。App 第 32、512、3552 组通过，12 个 Workers 变更文件无类型诊断，附件页 Vue 类型检查通过。没有访问真实云账号。

## 第二百三十一批的实际变更

本地提交 `7f526b6f` 实现[三个云平台的空间清单](admin-legacy-storage.md#三个云平台的空间清单)，仅限独立账号签名和有界的名称、地域读取。三个文件 14 项合成测试通过，7 个变更文件的 TypeScript 类型检查通过。此批尚未挂载后台 PUT，待补 76 项。

## 第二百三十批的实际变更

本地提交 `baccdbb7` 加强[一号通账号回显核验](admin-legacy-notification-catalog.md#一号通账号回显核验)。申请列表中不同账号的回显会使整页失败，登录或查询的应用键不一致也拒绝。公开合同能确认申请记录查询，仍不足以确定模板提交和退出操作。合成短信和通知测试 2 个文件 38 项通过，两个变更 TS 文件无诊断。待补 76 项。

## 第二百二十九批的实际变更

本地提交 `d856c98f` 接入[达达配送取消](admin-city-delivery-records-legacy-contract.md#达达配送取消)。旧 POST 只允许具有原始发单证据的达达配送。原因预览、实际费用确认、一次性意图、渠道受理、独立查单和履约处理分开。旧零值不能代替实际扣费证据。UU 渠道取消和无绑定历史记录仍不支持。只使用合成数据，未部署可选 SQL，未做真实渠道或原生 PG16 并发测试。

首轮 14 文件 547 项通过。增加扣费核对后 15 文件 549 项通过，1 项仍要求未注册的旧响应。更新为只读角色必须拒绝且其他方法仍未开放，并新增锁函数授权与日志触发器反例。最终相关 5 文件 46 项复测通过，含真实页面挂载与权限边界。App 第 32、448、3104、3360、3552、5248 分块通过，19 个变更 TS 文件及配送页 Vue 类型检查通过。上述运行有重复测试。后台 938 个调用点和 976 个路径变体均有可执行处理器。原始 732 项已接入 656 项，余 76 项。

## 第二百二十八批的实际变更

本地提交 `c459f786` 修复[达达发单标识和取消结果](admin-city-delivery-records-legacy-contract.md#达达发单标识和取消结果)。当前查单字段与历史别名都须能确认原始发单标识。取消应答、终态查询、扣费证据分别处理。重复查单事件只入队一次，待处理期间拒绝再次打开取消表单。取消 POST 尚未注册，待补 77 项。

4 个业务文件 65 项通过，历史与清单 264 项、App 第 3360 分块、设置专项 3 项通过。5 个变更 TS 文件未发现类型诊断。首次联测的组件清理移除了查单模拟，合成查单尝试返回未验证错误，无法确认外部是否收到。已改为逐用例安装并核验模拟后复跑。未使用真实账户或提交真实取消。

## 第二百二十七批的实际变更

本地提交 `d8f349a1` 接入[新增和编辑商品上下架任务](admin-pending-integration-evidence.md#新增和编辑商品上下架任务)的两个 POST。仅接管 `auto_show` 的 1–59 分钟周期。分别核对新增和编辑授权，确认后在同一事务写入目录、绑定和日志。使用已有每分钟根消息的原始时间控制扫描与商品写入。保留原始调用、安装字段、旧路由缺席检查和完整源码还原证明。未在外部数据库安装专用函数。

11 个文件 487 项通过，包含管理员身份、实际表单、代理转发、页面调用、历史证明与清单对照。商品、队列与任务业务回归 4 个文件 31 项通过，两次运行含重复用例。App 第 32、448、3552、5248 分块均通过，最后复测历史还原 210 项通过。21 个变更 TypeScript 文件及管理端任务页面定向类型检查通过。后台 937 处调用覆盖 975 个可执行路径变体，待补从 79 项降到 77 项。

## 第二百二十六批的实际变更

本地提交 `c8495c2c` 修复[定时任务删除](admin-pending-integration-evidence.md#关闭的旧定时任务删除)与商品开关的联动。已绑定任务改名后仍按 ID 保护，旧任务删除后又绑定同标识的新任务，旧删除请求仍可按原回执重放。开关和删除的 12 项测试通过，两个变更文件类型检查通过。未增加路由，剩余 79 项。

## 第二百二十五批的实际变更

本地提交 `faad5d4d` 接入 [GET 商品自动上下架开关](admin-pending-integration-evidence.md#商品自动上下架开关)。仅支持唯一且每分钟执行的 `auto_show`，需要单独安装绑定表与专用函数。后台确认后影响根任务、分页扫描和实际商品写入。已停用的任务和重新开启前的旧消息都不能改变商品。其他任务类型、保存和修改未接入。没有执行外部安装。

[开关专项](../test/admin-shelf-timer-http.test.ts)最终 7 项通过，含实际页面重试、撤权、回滚和缺失前置条件。修正 Pages 代理后，代理、历史来源、权限及清单等 9 个文件 452 项通过，另有商品执行、队列清理、任务删除回归通过。对第 3552 分块中迁移前已改动的商品详情、评价媒体和规格编辑服务逐一核对原始提交，补齐逆向还原证明。App 第 32、448、3552 分块通过。18 个变更 TypeScript 文件及任务页面定向类型检查通过。后台 935 处调用对应 973 个可执行路径变体，待补从 80 降到 79 项。

## 第二百二十四批的实际变更

本地提交 `88d09c37` 修复[ERP 取消与发货冲突](admin-pending-common-evidence.md#取消与发货冲突)。确认取消待核后误发货、已发货后取消误记为未匹配，以及写入最终回执时触发器追加冲突历史三个场景。修复后均拒绝冲突操作，未映射的普通观察不会拦截发货。7 个文件 372 项、App 第 3360 分块与 4 个变更文件的类型检查通过。未增加静态路由，仍余 80 项。

## 第二百二十三批的实际变更

本地提交 `f8867da9` 为[ERP 外部取消回调](admin-pending-common-evidence.md#erp-取消记录与整单归属)补上默认店自营待发货整单的审核历史与操作回执。未执行本地取消、退款或回补库存。修复合并单误发货，发货、退仓和取消均拒绝冲突的原订单及页面标识。7 个文件 369 项、App 第 3360 分块和 7 个变更文件的类型检查通过。仍需核实单笔查询终态与资金回退合同。静态缺项仍为 80。

## 第二百二十二批的实际变更

本地提交 `0148b26e` 支持[同一退仓单从处理中变为实收](admin-pending-common-evidence.md#从处理中到实收的版本核对)。核实每份早期记录的请求、版本、身份和完整实物明细。仅新增一次待审核回执与收货历史，不更新早期记录。隔离的旧行为回归先复现第三版被拒，修复后要求旧版或不一致版本继续拒绝。7 个文件 365 项、App 第 3360 分块与 2 个变更文件的类型检查通过。

另复查 4 个文件 24 项充值及拼团回归，覆盖未付款筛选、已付款统计、数字菜单及建库 SQL。隔离合成库重放原建库清单，确认缺少 `p.nickname` 与 `o.refund_type`，当前清单包含 `0021`、`0030`。未运行托管 PG16 或发布任务。静态清单仍为累计新增 652 项、待补 80 项。

## 第二百二十一批的实际变更

本地提交 `4220d05a` 修复[第 101 次领取超出数据库约束](admin-pending-common-evidence.md#erp-回执重试上限)的问题。取消、发货、退仓和库存待核回执达到上限时仍核对身份、请求、事实和范围。相同待核请求不再改写回执，没有增加任何业务成功路径。7 个文件 364 项、App 第 3360 分块与 3 个变更文件的类型检查通过。静态待补仍为 80 项。

## 第二百二十批的实际变更

本地提交 `9de47d0f` 修复[最终回执触发器改写发货结果](admin-pending-common-evidence.md#erp-发货回执写入后的复核)仍返回 200 的问题。物流、商品行、发货历史、通知与回执必须在同一事务内通过最终复核。退仓也增加对快照内用户、供应商别名和配送员的检查。7 个文件 362 项、App 第 3360 分块与 3 个变更文件的类型检查通过。未新增静态路由，仍余 80 项。

## 第二百一十九批的实际变更

本地提交 `f7fc4201` 为[默认店自营快递退仓](admin-pending-common-evidence.md#erp-退仓确认与售后预占)补上售后单、原始商品行、已预占件数和实收仓单的核对。买二退一的已确认收货可以记录一次订单历史，重复回调复用回执，仍返回 503 等待退款审核。未放开退款、库存回补或预占释放。没有真实供应商或付款调用。

7 个文件 361 项、App 第 3360 分块与 5 个变更文件的类型检查通过。静态待补仍为 80 项，包含 ERP 的 8 项。

## 第二百一十八批的实际变更

本地提交 `c73345ed` 接入 [POST /adminapi/system/hot_product_stock](admin-pending-integration-evidence.md#营销商品库存预热)。后台迁移运行历史页可确认预读七类自营营销商品库存。按实际查询的行数和共享缓冲区访问计数出具回执，完成后重新核对权限和操作日志。预热针对当前 PostgreSQL 实例，不保证页面长期驻留。当前 934 个后台调用点、972 种路径，静态缺口从 81 项降至 80 项。

首轮来源检查发现 Pages 代理缺少当前版本的还原记录。已补齐字节还原并维持原始摘要。组件测试改用独立事件目标，避免依赖 Workers 类型中不存在的 window。最终回归通过 12 个文件 463 项及 App 历史分块 2 项，变动 Workers 文件和后台定向类型检查通过。未执行全量历史测试、真实多连接或托管 PG16 测试。

## 第二百一十七批的实际变更

本地提交 `014d1f09` 修复 [ERP 库存响应店铺归属](admin-pending-common-evidence.md#erp-库存响应店铺归属)。原先上游库存页中夹有另一店铺的商品时回调仍会返回 200。现在整批拒绝并核对商品、库存流水及回执均未变化。同一店铺的重复回调保持幂等。通过 7 个文件 357 项、App 历史第 3360 分块和 3 个变更文件的类型检查。该修复不新增旧路由，静态待补仍为 81 项。

## 第二百一十六批的实际变更

本地提交 `f5c5603d` 接入 [GET /adminapi/store/store/login/:id](admin-pending-fulfillment-evidence.md#门店主管理员登录)。平台管理员确认所选门店并申请一次性登录码，主管理员在商家端使用本人已绑定的商城账号及门店密码核验，成功后重载本店经营统计。旧调用方需适配，不签发旧收银台会话。POST /api/store/manager/order/login 为辅助请求，仅计入 TS 路由。当前后台 933 个调用点、971 种路径，旧接口静态缺口从 82 项降至 81 项。

首轮复核发现后台提货点页、测试辅助文件及 App 历史分块无法还原。本批保留历史摘要，补上各版本原文校验及篡改拒绝测试。合并回归通过 13 个文件 662 项、App 历史分块 3 项、商家端 44 项和后台 60 项。Workers 变更文件和两端定向类型检查通过，商家端按项目 Vue 3.4 核对。使用合成数据库与缓存替身，未运行全量 App 或托管 PG16。

## 第二百一十五批的实际变更

本地提交 `cc6ae307` 修复 [ERP 库存查询和流水一致性](admin-pending-common-evidence.md#erp-库存查询和流水一致性)。两例流水在商品写入期间发生变化却被确认成功，另一例含逗号的 SKU 进入上游查询。现在分别验证事务回滚和查询前拒绝。7 个文件 338 项及 App 历史分块 1 项通过。追加混合批次后重新运行 ERP 运行时文件，25 项通过。4 个变更的 TypeScript 文件无诊断。ERP 沿用原有运行时入口，静态待补总数仍为 82。

## 第二百一十四批的实际变更

本地提交 `5e21fa16` 接入 [GET /adminapi/serve/record](admin-pending-integration-evidence.md#一号通物流消费记录)。快递公司页按需查询电子面单打印记录和指定运单的物流查询记录。独立授权，三次复核平台身份与权限，输出仅含时间、公司编码、单号尾四位和受限状态。使用合成数据与服务商传输替身，未验证真实账号、旧 PHP 完整响应和在线服务。

首次联合回归中后台历史输入和 App 页面还原各失败一项，已补上快递公司页的独立版本校验。另为页面测试单独拦截消费记录 GET，补齐 Workers 解码器类型要求。复核通过 12 个文件 474 项、App 历史分块 2 项和页面挂载 29 项。14 个变更的 Workers TypeScript 文件无诊断，后台快递页 Vue 类型检查通过。后台 932 个调用点、970 个路径变体均可执行，全域静态待补 82 项。

## 第二百一十三批的实际变更

本地提交 `27d6c0c8` 修复 [ERP 库存回调时效](admin-pending-common-evidence.md#erp-库存回调时效)。三项合成用例在修复前均收到错误的成功响应，现已验证超时回滚及重新查询后的单次入账。定向回归 7 个文件共 334 项通过，App 第 3360 组和 4 个修改的 TypeScript 文件检查通过。未修改路由扫描范围，待补仍为 83 项，其中 ERP 8 项继续按运行时事实单列。

## 第二百一十二批的实际变更

本地提交 `72a57428` 接入 [GET 账号注销](account-cancellation-boundary.md)。仅限无余额、权益、业务关联和第三方身份的手机密码账号。辅助 POST 单独验证密码并返回当前协议，未记为新增旧接口。确认时复核会话和资料，在同一事务内停用、清理资料并记录回执。设置页要求本人阅读并确认，旧客户端直接 GET 无法提交。旧页面 FE-003B、其他账号、专用数据库权限安装和原生并发验收尚未完成。

用户端待补从 1 项降至 0 项，已登记不可用 6 项和退役 1 项仍单列。全域剩余 83 项。后台 931 个调用点和 969 个路径变体未变。修复了历史读取中对控制器、两份辅助文件和购物车合同的版本还原，保留原有快照校验。定向回归 19 个文件共 623 项通过。随后补入供应商登录文档还原，两组 App 历史测试重跑 230 项通过，App 第 1824 组及设置页 72 项通过。Vue 和 11 个 Workers TypeScript 文件定向检查通过。

## 第二百一十一批的实际变更

本地提交 `f7c22d4f` 接入 [GET 恢复平台直传](admin-legacy-storage.md#恢复平台直传)。旧配置只允许切回类型 1，要求无历史附件引用、无启用的历史空间。保留私有 R2 绑定，不启用外部云服务。同步合同仍缺。

平台待补从 72 项降至 71 项，总待补从 85 项降至 84 项。后台 931 个调用点、969 个路径变体均可执行。扩展回归含[页面与 HTTP 串联](../test/admin-direct-storage-http.test.ts)，首轮 493 项通过、1 项匿名错误优先级失败，修订后 5 个文件共 148 项通过，整理测试请求头类型后再次复跑 9 项通过。App 第 32、512 组通过。管理端 Vue 和 13 个 Workers TypeScript 文件定向检查通过。验证使用隔离数据库和合成存储绑定，未操作真实对象。

## 第二百一十批的实际变更

本地提交 `59c59531` 接入 [GET 供应商主账号独立登录](admin-supplier-directory-application-agreement-contract.md#供应商主账号独立登录)。平台选择主账号并记录审计，供应商独立窗口验证密码及已配置的验证码。旧免密方式未开放，部署配置和旧完整回执未核验。

平台待补从 73 项降至 72 项，总待补从 86 项降至 85 项。后台 930 个调用点、968 个路径变体均可执行。扩展回归含[两端串联测试](../test/admin-supplier-login-http.test.ts)，首轮 460 项通过、3 项跳过，旧权限断言修订后定向复跑 5 个文件共 266 项通过。App 第 32、512、960、992、1024、2496、3680 组通过，附[四个历史文件的来源核对](../test/fixtures/app-supplier-login-neighbors-20261220.json)。管理端、供应商端 Vue 和 16 个 Workers TypeScript 文件定向检查通过。数据库使用合成夹具，令牌存储使用替身。未访问真实业务库或外部服务。

## 第二百零九批的实际变更

本地提交 `867dd544` 接入 [GET 指定客服独立登录](admin-wechat-kefu-legacy-evidence.md#指定客服独立登录)。管理端生成限时目标，客服在独立窗口输入自己的账号和密码。登录限流、客服身份和令牌存储仍走原流程。没有引入免密代理。旧快捷登录完整响应合同仍缺证据。

平台待补从 74 项降至 73 项，总待补从 87 项降至 86 项。后台 929 个调用点、967 个路径变体均可执行。扩展回归 14 个文件共 440 项通过，含[两端串联测试](../test/admin-kefu-login-http.test.ts)。App 第 32、800、3360 组通过。第 800 组补充[两个 PC 依赖文件的历史版本核对](../test/fixtures/app-service-login-neighbors-20261220.json)，没有改动依赖。补充复核了客服鉴权和用户筛选测试的合并来源。管理端、客服端 Vue 和 16 个 Workers TypeScript 文件定向检查通过。仅在隔离环境验证，令牌存储与限流使用替身。

## 第二百零八批的实际变更

本地提交 `f60e7de8` 接入 [DELETE 撤销未使用的平台用户档案](admin-pending-growth-evidence.md#撤销未使用的平台用户档案)。仅处理原平台建档事务可核、未改动且无关联的普通用户，保留历史并撤销两条身份。修复手机号重新使用后原建档请求可能返回已删除 UID 的问题。旧控制器对已使用账号的完整行为仍待核。消费者注销另列。

平台待补从 75 项降至 74 项，总待补从 88 项降至 87 项。后台 928 个调用点和 966 个路径变体均可执行。修复用户筛选测试的订单客户端与历史输入还原，保留原始摘要及变异拒绝断言。扩展回归 14 个文件共 577 项通过，App 第 32、544 组通过。用户页 Vue 和 18 个 Workers TypeScript 文件定向检查通过。[接口、页面和回滚验证](../test/admin-user-removal-http.test.ts)使用合成数据，未安装真实库或验证原生并发。

## 第二百零七批的实际变更

本地提交 `46a603c0` 接入 [DELETE 彻底删除回收站自营商品](admin-pending-growth-evidence.md#彻底删除回收站自营商品)。仅处理无库存、无销量、无业务引用的已下架自营普通商品。先预览，核对商品并输入 ID 后才执行。删除七组商品数据并保留回执，重试不重复写入。旧清理服务的完整级联范围仍未核实。未在真实库安装或操作。

平台待补从 76 项降至 75 项，总待补从 89 项降至 88 项。后台 927 个调用点、965 个路径变体。扩展回归 14 个文件共 430 项通过，App 第 32、480 组通过。补充权限、晚到引用和数据库级联检查后，[删除专项](../test/admin-product-purge-http.test.ts)9 项通过。商品页 Vue 与 13 个 Workers TypeScript 文件定向检查通过。

## ERP 退仓核对补充

本地提交 `dd90e275` 修复[外部售后号和商品行归属冲突](admin-pending-common-evidence.md#erp-退仓和订单行身份)。三个新退仓用例由 503 改为 409，拒绝前后回执完全一致。有效回调补充相符的单号后重试仍只有一份回执。仍缺售后映射及退款准入，待补保持 89 项。

ERP 及来源回归 6 个文件共 306 项通过。App 第 3360 组单独通过，[新增还原记录](../test/fixtures/app-erp-receipt-predecessor-20261220.json)从 `341c84f6` 继续核对上一轮修复和原 App 清单。变动的 3 个 Workers TypeScript 文件定向检查通过。

## 第二百零六批的实际变更

本地提交 `9795c90b` 增加 [GET 配送取消原因表单](admin-city-delivery-records-legacy-contract.md#配送取消原因表单)，待补从 90 项降至 89 项。普通平台管理员需额外持有 `city_delivery_cancel_form.view`。达达目录查询前后各核验一次授权和发单凭据，UU 支持输入原因。页面可复制原因。未取得费用确认及超时后核对渠道终态的完整合同，POST 取消仍待补。测试没有向真实渠道发单或取消配送。

后台 926 个调用点、964 个路径变体。扩展回归 445 项通过，缺少原生测试库的 5 项跳过。管理端 Vue 和 16 个 Workers TypeScript 文件定向检查通过。App 第 480、3328 组单独通过。[同组九个旧文件](../test/fixtures/app-customer-work-neighbors-20261220.json)均在本轮起点已有差异。财务服务另按 `d715da71` 的检查点核对，保持原 App 清单摘要及对源文件替换的拒绝测试。

## ERP 回调重放补充

本地提交 `2719165c` 修复[同号分单取消和库存重复回调](admin-pending-common-evidence.md#erp-取消歧义与库存重放)。修改前，两个新增用例分别收到 503 和 200。修复后，无法区分分单或原始库存事实变化时均返回 409，回执及业务数据保持不变。授权变化的待核回执也不能继续领取。取消终态和回退授权仍待核，未计入新增路由。

ERP 和历史来源等 6 个文件共 293 项通过。App 第 3360 分组单独通过。[还原记录](../test/fixtures/app-erp-replay-predecessors-20261220.json)保留 `52d2414d` 和此前两层的完整内容校验。变动的 5 个 Workers TypeScript 文件定向检查无诊断。

## 第二百零五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 205 | `401cb6f7` | 1 | 90 | [商城账号切换](account-switch-legacy.md)支持独立登录的微信或小程序账号与 H5 账号双向切换。 |

新增 `POST /api/switch_h5` 和 UniApp 调用函数。旧调用仅传来源，现需持有两边的有效登录并明确确认。未增加登录页面。手机号唯一索引保持不变，拒绝配对不唯一、凭据失效和票据重放。事务失败时尝试撤销新令牌。商城余项为[账号注销](account-cancellation-boundary.md)。

13 个文件共 472 项回归通过。变动的 7 个 Workers TypeScript 文件及 UniApp 调用模块定向类型检查通过。后台 925 个调用点、963 个路径变体不变。[新增来源证明](../test/fixtures/consumer-account-switch-predecessor-20261220.json)将商城路由逐字节还原到 `f299c280`，再验证原有来源和历史报告。

## 第二百零四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 204 | `508ade8c` | 1 | 91 | [自营订单按件退款](admin-legacy-refund-form.md#自营订单按件退款)可按选中商品及数量报价，显式确认后按原操作号创建申请和执行退款。 |

[平台后台 POST](../src/controllers/api/v1/AdminLegacyRefundFormController.ts)与嵌入端已退役的 POST 分离，自营和供应商原有 PUT 继续只接收剩余全部商品。[合成联测](../test/admin-legacy-refund-form-http.test.ts)用管理端请求和回执解析器核对两件退一件，检查原始数量、余额、商品与 SKU 库存及两阶段回执。未执行实物分单，未接入真实支付。管理端现有页面继续用现代协议。

扩展回归首次运行 481 项通过，原生数据库并发 1 项跳过，退役文档的历史校验 1 项失败。保留退役文档原貌，将新说明写入按件退款合同。追加核对第 1824 分组时发现 `45d05c36` 在充值合同末尾增加的 208 字节尚无还原记录。[还原证明](../test/fixtures/app-legacy-operations-predecessors-20261211.json)限定原文、追加后全文和精确偏移。[历史测试](../test/app-legacy-operations-predecessors.test.ts)和 App 第 1824 分组复跑共 182 项通过。只复跑受影响的测试，两轮数量不能相加。变更的 11 个 Workers TypeScript 文件未发现类型诊断。后台 925 个调用点、963 个路径变体全部匹配可执行入口。

## 第二百零三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 203 | `5429e3e1` | 2 | 92 | [积分记录和内部备注](admin-finance-and-point-form-evidence.md#积分记录和内部备注)使用现行积分流水主键，后台备注加密保存在独立类型的审计记录中。 |

[积分日志页](../../view/admin-ts/src/pages/marketing/IntegralLog.vue)按选中行查询记录。授权独立于日志和导出。记录版本约束管理员会话、当前流水和最新备注，保留会员说明。旧 PHP 字段及历史 ID 映射未取证。后台 925 个调用点的 963 个路径变体全部匹配可执行入口。14 个文件 433 项通过。修正版本摘要的缓冲区类型后，单独复跑积分 HTTP 五项与 App 第 448 分组通过。变更的 14 个 Workers TS 文件以及积分日志页通过定向类型检查。

## 第二百零二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 202 | `f2f38a2b` | 2 | 94 | [微信客服接待记录和对话审阅](admin-wechat-kefu-legacy-evidence.md#接待记录和对话审阅)按当前接待关系授权，分开授予查看记录和审阅脱敏消息的权限。 |

[读取服务](../src/services/admin/AdminServiceConversation.ts)在只读快照中核对平台客服、顾客和会话归属。选择版本失效或发生转接时要求重新选择。[管理端](../../view/admin-ts/src/components/ServiceConversationReview.vue)不会更新未读状态，也不提供消息发送功能。未授予快捷登录或访客会话访问权。旧调用中的完整查询和响应未取证，具体 TS 字段及过滤范围见模块文档。

后台 923 个调用点、961 个路径变体均可执行。客服、权限、代理、页面、ERP 与历史来源等 16 个文件 421 项通过。App 第 416 分组单独通过。变更的 15 个 Workers TypeScript 文件没有类型诊断，管理端客服页 Vue 类型检查通过。测试使用合成数据和进程内页面环境，未连接真实用户会话。

## ERP 发货回调补充

本地代码 `e448e0ab` 接通[默认店自营整单发货](admin-pending-common-evidence.md#默认店自营整单发货)。签名、连接和外部事实通过后核对本地订单、商品与物流身份。发货、履历、通知和 ERP 回执同事务提交。重复事件不重复发货。校验冲突或数据库异常不再由通用 HTTP 200 错误响应误报成功。未映射、取消及退仓继续待核。该路由原已挂载，静态审计仍保留八条 ERP 路径，新增路由数没有变化。

[合成回调测试](../test/legacy-erp-runtime-inventory.test.ts)覆盖同编码多规格、部分数量、未登记的承运商、隐藏重复映射、跨店、事务中撤权、运单被改写及回执失败。ERP、后台履约、权限、清单和来源等九个文件共 297 项通过。补齐同一历史分组中六个文件的[逐字节还原](../test/fixtures/app-erp-neighbors-20261220.json)，另一次定向 App 校验 179 项通过，两组测试有重合。五个变更的 TS 文件无类型诊断。复扫后台 920 个调用点，958 个路径变体全部可执行。路由快照复扫仍待补 96 项，退役 16 项，已注册但不可用 21 项。未运行远端校验或执行真实履约。

## 第二百零一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 201 | `8f73cd81` | 1 | 96 | [清除旧异常任务队列](admin-pending-integration-evidence.md#清除旧异常任务队列)仅将已核对的后台失败任务从状态 3 改为状态 4，保留明细和进度。 |

第 1675 行的旧 GET 核对任务类型、主键冲突、明细和归属，要求单独授权、同源确认和版本。新旧列表仍能按状态查看已删除项。未触发任务或清理外部缓存。数据库专用函数仅在合成环境安装。重新执行和停止任务仍缺执行、重放及中断合同。

权限、异常队列、定时目录、导出与来源等 17 个文件 645 项通过，App 历史与页面定向检查 19 项通过。变更的 14 个 Workers TypeScript 文件无诊断，运行历史页 Vue 类型检查通过。 后台 920 个调用点、958 个路径变体全部匹配可执行处理器。剩余后台 82 项、供应商 4 项、商城 2 项及 ERP 8 项。未重跑完整历史门禁。

## 第二百批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 200 | `11efa471` | 1 | 97 | [关闭的旧定时任务删除](admin-pending-integration-evidence.md#关闭的旧定时任务删除)核对源端关闭状态，按记录 ID 和版本仅更新删除标记。 |

第 2157 行的旧 GET 要求显式同源确认。历史目录页输入任务标识后提交，同一事务保存操作回执，重复请求不重复写入。运行角色保留目录表只读权限，窄权限函数仅在隔离测试中安装。未改变 Worker 调度、队列、周期或开关。

权限、旧目录、来源和后台调用等 14 个文件 628 项通过。App 历史与删除面板等定向检查 17 项通过。变更的 14 个 Workers TypeScript 文件无诊断，运行历史页 Vue 类型检查通过。 后台 919 个调用点、957 个路径变体全部匹配可执行处理器。剩余后台 83 项、供应商 4 项、商城 2 项及 ERP 8 项。未重跑完整历史门禁。

## 第一百九十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 199 | `b89b49b4` | 1 | 98 | [同城配送记录归档](admin-city-delivery-records-legacy-contract.md#同城配送记录归档)在详情页核对配送单号和费用，确认后从新旧目录移出记录。 |

第 1452 行的删除操作按已核实的终态和原单归属执行。为保留回调和费用证据，使用独立归档表，原始发单记录继续保留。需要单独安装归档表及授权，本轮只在合成数据上验证。未调用服务商，取消表单和取消仍属待补。

同城配送、入口来源与处理器等 5 个文件 22 项通过，App 相关历史和组件定向检查 21 项通过。变更的 17 个 Workers TypeScript 文件无诊断，配送详情页 Vue 类型检查通过。 后台 918 个调用点、956 个路径变体全部匹配可执行处理器。剩余后台 84 项、供应商 4 项、商城 2 项及 ERP 8 项。未重跑完整历史门禁。

## 第一百九十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 198 | `00b3b93c` | 1 | 99 | [取消平台商家寄件](admin-legacy-merchant-shipment.md#取消平台商家寄件)在订单详情页核对金额、确认取消并查询结果。 |

按原路由第 1330 行、已签入的一号通 SDK 及公开寄件合同核对寄件任务、服务商订单和运单。仅处理符合条件的自营备货订单。派发前持久化凭据摘要。结果不明时只查原任务，不重复发送。备货状态由原回调更新，不更改商城订单付款或发起退款。未取得旧多店版控制器及响应样本，未连接真实服务商。

19 个文件的 851 项回归通过。补充选跑寄件与 App 第 416、480、512、3712 分组等 28 项通过。加入商品明细、委派及其他履约冲突核对后，寄件专项 13 项复测通过。修正 Worker 解码选项后，13 个变更的 TypeScript 文件及订单详情页 Vue 类型检查通过。 后台 917 个调用点、955 个路径变体全部匹配可执行处理器。剩余后台 85 项、供应商 4 项、商城 2 项及 ERP 8 项。未重跑完整历史门禁。

## 第一百九十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 197 | `822998a3` | 1 | 100 | [替换平台旧上传资源域名](admin-pending-integration-evidence.md#替换平台旧上传资源域名)在素材页预览并确认新旧域名和附件范围。 |

旧清单第 2148 行与旧维护页调查明确该动作针对上传资源。旧多店版方法及响应样本未取得。当前只更新平台后台本地附件的原图、视频和缩略图引用。限制为配置指定的两个域名，不探测外网、不移动文件、不改站点及支付设置。提交时锁表复核版本，更新与审计同事务，重复请求须核对原回执和结果。

21 个文件的 851 项专项回归通过。另选跑 18 项通过，包含 App 历史来源、附件页逆向还原、代理确认头、5000 条上限及异常回执。13 个变动的 Worker TypeScript 文件和素材页 Vue 类型检查通过。 后台 916 个调用点、954 个路径变体全部匹配可执行处理器。剩余后台 86 项、供应商 4 项、商城 2 项及 ERP 8 项。未重跑完整历史门禁。

## 第一百九十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 196 | `08ab333d` | 1 | 101 | [旧平台操作日志清理](admin-pending-integration-evidence.md#旧平台操作日志清理)每次明确确认后最多归档本级及下级 90 天前的 200 条平台旧日志。 |

旧清单第 2146 行和菜单 491 明确将清理日志与刷新缓存分开。旧手动清理方法与响应样本缺失。现行版本不删除 Worker 回执。归档、操作审计和核对在同一事务完成，原请求重放复核原行摘要及操作记录。未安装专用能力时拒绝，未清理真实日志。

专项及来源回归 806 项通过，另 4 项原生 PG16 读取合同按条件跳过。App 第 416、512、3712 分组及相邻来源专项共选跑 15 项通过。补充原行摘要核对后日志归档 HTTP 4 项复测通过。15 个变动的 TypeScript 文件及日志页 Vue 类型检查通过。 后台 915 个调用点、953 个路径变体全部匹配可执行处理器。剩余后台 87 项、供应商 4 项、商城 2 项及 ERP 8 项。未重跑完整历史门禁。

## 第一百九十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 195 | `45d05c36` | 1 | 102 | [经审批的未付充值单删除](admin-recharge-legacy-reads.md#经审批的未付充值单删除)保留原行及审计回执，阻止复用充值编号和订单号。 |

旧路由第 740 行和旧页面记录支持删除未付单。未取得旧响应样本。仅平台有权操作者凭独立财务审批执行。核对付款从未发起的证明、完整原行、行版本、13 张关联表和实时权限后才可提交。服务不签发审批，未安装独立留档设施时拒绝删除。仅做隔离合成验证，未接入真实渠道。

修复删除后刷新丢失回执、附件页历史还原和供应商历史校验错误提示。历史来源、权限与页面复测 7 个文件 209 项通过。补充佣金转余额后财务回归 10 个文件 127 项通过，另 4 项原生 PG16 测试未运行。两组有重叠。另一个提现通知套件因 PGlite 不满足 PG16 维护身份校验，初始化失败，27 项未执行。19 个变动的 TypeScript 文件和充值页 Vue 类型检查通过。 后台 914 个调用点、952 个路径变体全部匹配可执行处理器。剩余后台 88 项、供应商 4 项、商城 2 项及 ERP 8 项。未重跑完整历史门禁。

## 第一百九十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 194 | `8c21f39d` | 2 | 103 | [历史存储配置表单和保存](admin-legacy-storage.md#历史存储配置表单和保存)只允许从已登记的私有停用空间选择域名、空间名及地域。 |

旧 setting.js 第 1090 行和安装表第 8057–8097、8384–8387 行提供调用方式、类型与配置键证据，旧提交字段及响应样本缺失。固定的 POST config 由独立权限校验并在按类型登记空间的路由之前匹配。提交复核表单版本和附件引用，审计失败回滚，缓存失效失败允许核对原回执并重试。未读取密钥或切换当前上传绑定。云端同步与切换仍待补。

首次回归 20 个文件 679 项中 678 项通过，原有一项仍要求新开放的配置提交返回 501。保留未开放入口的 501 检查，配置保存改为核对四种越权身份的 400011、空数据和私有响应。存储五个文件 50 项复测通过，14 个变更文件 TypeScript 检查及素材中心 vue-tsc 通过。 后台 913 个调用点、951 个路径变体全部匹配可执行处理器。剩余后台 89 项、供应商 4 项、商城 2 项及 ERP 8 项。未重跑完整历史门禁。

## 第一百九十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 193 | `1f4fcc77` | 2 | 105 | [单表备份与恢复](admin-database-catalog.md#单表备份与恢复)按管理员、数据库及表身份审批，恢复须同时验证来源与回退副本。 |

旧 system.js 第 260 和 314 行确认方法和路径，缺原始参数和返回样本。当前只支持清单中的 PostgreSQL 内容和目录表。备份使用私有对象存储和专用加密密钥，恢复前要求当前数据逐行匹配回退副本。合成测试覆盖回执失败回滚、自增序列、密文及权限变化和管理端操作。未执行历史 SQL，未连接实际数据库或对象存储，未验证托管 PG16 并发行为。

首次回归 18 个文件 639 项通过，另一个历史断言文件因变量重名未加载。更正后该文件 3 项通过，合计 19 个文件 642 项。修复类型问题后再次通过单表归档 9 项、17 个变更文件的 TypeScript 检查和管理端组件 vue-tsc。 后台 911 个调用点、949 个路径变体全部匹配可执行处理器。剩余后台 91 项、供应商 4 项、商城 2 项及 ERP 8 项。保留 6 个已证实空方法、16 个退役项、21 个注册但不可用项的原有分类。未重跑完整历史门禁。

## 第一百九十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 192 | `43ac3d90` | 2 | 107 | [单表优化和索引修复](admin-database-catalog.md#单表优化和索引修复)按管理员、动作和表身份核验单次审批。 |

旧系统管理脚本第 271、282 行均为 PUT，未取得旧请求字段及返回样本。当前按 PostgreSQL 单表操作实现。优化表使用 CLUSTER 和 ANALYZE，索引修复使用 REINDEX TABLE。独立安装的数据库函数默认关闭。合成测试核对物理文件变化与同一事务中的失败回滚。未在实际数据库执行维护、安装函数或授予角色权限。备份创建和导入继续单列。

本批 18 个测试文件的 631 项测试通过，12 个变更的 Worker TypeScript 文件和管理端数据表组件类型检查通过。后台 909 个调用点、947 个路径变体全部匹配可执行处理器。剩余后台 93 项、供应商 4 项、商城 2 项及 ERP 8 项。`1b8ff25d` 对[ERP 外部记录](admin-pending-common-evidence.md#回调与外部记录核对)的复核修复另计，未新增 ERP 路由。未重跑完整历史门禁。

## 第一百九十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 191 | `222f9bdf` | 1 | 109 | [创建客户群群发任务](admin-legacy-work-template-history.md#创建客户群群发任务)支持当前企业目录中同一群主的指定群聊。 |

旧资源路由第 199 行对应 POST，未取得完整旧方法和回包。新协议默认关闭，核验当前企业、群主、群详情及单一待办后记录任务回执。仅支持即时文本任务，未接入定时和附件。没有写入推测的送达明细，未进行真实群发、授权或部署。

本批 20 个测试文件的 671 项测试通过，14 个变更的 Worker TypeScript 文件及后台企微页面类型检查通过。 后台 907 个调用点、945 个路径变体全部匹配可执行处理器。剩余后台 95 项、供应商 4 项、商城 2 项及 ERP 8 项。企微待补清单已清零，既有不可用处理器及退役项另计。未重跑完整历史门禁。

## 第一百九十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 190 | `e6e8757a` | 1 | 110 | [创建渠道码](admin-legacy-work-directory.md#创建渠道码)接入企业微信渠道目录，支持本地关闭与远端开启两种创建方式。 |

旧资源路由第 212 行对应 POST，未取得完整旧请求和回包样本。新协议使用签名选项、独立权限与不可变回执，默认关闭。创建时按上海时间、上限与备用配置选人，未接入后续定时切换或自定义欢迎语媒体附件。仅使用隔离合成库和模拟企微响应，未实际授权、部署或创建远端二维码。

本批 19 个测试文件的 656 项测试通过，14 个变更的 Worker TypeScript 文件及后台企微页面类型检查通过。 后台 905 个调用点、943 个路径变体全部匹配可执行处理器。剩余后台 96 项、供应商 4 项、商城 2 项及 ERP 8 项。退役及不可用项未变，未重跑完整历史门禁。

## 第一百八十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 189 | `c18ed208` | 1 | 111 | [提醒成员完成群发](admin-legacy-work-template-history.md#提醒成员完成群发)接入客户与客户群两种历史记录。 |

旧路由第 167 行有提醒语义，未取得完整旧方法及回包样本。新增明确确认协议，按本地编号和版本复核企业、员工、权限及远端任务。先记意图再提醒，未确认结果须人工核对。默认关闭，仅在隔离数据库及模拟传输下验证，未进行真实提醒、群发或数据库授权。

最终 9 个文件 152 项通过，含企微双目标提醒、管理端调用、代理、历史源码和路由账本。15 个变更的 Worker TypeScript 文件及后台企微页面类型检查通过。App 历史选测 10 项通过、486 项未选，第 3776 组在 `src/utils/cache.ts` 摘要不符。另有用户标签历史检查 172 项通过、16 项失败，涉及 13 项缺少历史日志、2 项环境类型来源及 1 项用户分群摘要。用独立临时索引检出 `3e898798` 复跑，逐项复现同样的失败。未修改历史期望。 后台 903 个调用点、941 个路径变体全部匹配可执行处理器。剩余后台 97 项、供应商 4 项、商城 2 项及 ERP 8 项。退役及不可用项未变，未重跑完整历史门禁。

## 第一百八十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 188 | `19bb2df7` | 1 | 112 | [删除未发送的客户群群发模板](admin-legacy-work-template-history.md#删除未发送的客户群群发模板)接入管理端群发历史。 |

第 199 行的 DELETE 只移除未发出、无投递关联且无失败信息的本地客户群模板。按完整行版本、专用权限、请求号及数据库引用约束执行。[权限审计](../src/migrations/adminWorkChatDelete.ts)须显式选择，未给默认角色增加删除权限。旧删除方法体和回包样本未取得，未处理远端撤回或群发，未接入真实数据库或企业微信。

企微 HTTP 与权限 26 项、管理端及来源回归 646 项、App 历史选测 10 项通过，487 项未选。18 个变更的 Worker TypeScript 文件与后台企微页面类型检查通过。购买标签审计现分别验证当前报告与还原后的 869 项历史路径。额外运行 [enterprise-wechat-migration](../test/enterprise-wechat-migration.test.ts#L159) 时 6 项通过、1 项失败，断言要求旧共享令牌读取 contact_action。起点 f6c965dc 的[同一客户端](../../view/admin-ts/src/api/enterpriseWechat.ts#L218)已拒绝该请求，本批未改动该文件和该测试。 后台 900 个调用点、938 个路径变体全部匹配可执行处理器。剩余后台 98 项、供应商 4 项、商城 2 项及 ERP 8 项。退役及不可用项未变，未重跑完整历史门禁。

## 第一百八十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 187 | `851be235` | 1 | 113 | [擦除已批准的加密分卷](admin-database-catalog.md#擦除已批准的加密分卷)支持按文件名确认、独立短期审批和条件覆盖。 |

第 2138 行的 DELETE 由[管理端](../../view/admin-ts/src/api/backupErase.ts)向同源路径提交所选单卷。[擦除服务](../src/services/admin/AdminBackupErase.ts)核对账号、会话、审批、版本与摘要，先提交意向回执，按 ETag 清空内容，确认后另记完成回执。目录隐藏有效空标记。旧方法体和请求样本未取得，当前实现保留对象键，启用须保证归档键不复用。未访问真实备份、未测试线上 R2 或原生 PG16。

备份及目录 27 项，旧处理器、页面、代理与账本 127 项，来源及历史回归 518 项均通过。App 历史选测 9 项通过，488 项未选。15 个变更的 Worker TypeScript 文件及后台目录组件类型检查通过。 后台 898 个调用点、936 个路径变体全部匹配可执行处理器。剩余后台 99 项、供应商 4 项、商城 2 项及 ERP 8 项。退役及不可用项未变，未重跑完整历史门禁。

## 第一百八十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 186 | `bc38217d`、`d8cf53fe` | 1 | 114 | [公众号用户同步](admin-pending-growth-evidence.md#公众号用户同步)从后台用户列表分批核对关注者，更新关注状态并为符合条件的历史关注者建档。 |

[目录与资料](../src/services/wechat/OfficialFollowerDirectory.ts)核对分页和批量资料的身份集合。[事务](../src/services/admin/AdminWechatFollowerSync.ts)隔离其他渠道、已停用账号、身份冲突及首次关注事件，已有注册赠礼阻止代建档。[回执](../src/services/admin/AdminFollowerSyncReceipt.ts)绑定操作者、会话、公众号版本及请求号，支持同一编号恢复和继续同步。旧 GET 无查询参数，新增确认头、每批上限 100 和新关注者一天保留期。未取得旧方法体与完整响应样本，未使用真实公众号或原生多会话数据库。

路由、代理、建档及目录 6 个文件 128 项通过。首次来源与权限联合检查中，会员历史报告未先还原用户列表，39 项失败。补齐用户列表至 `ed9f1272` 的精确还原后，14 个文件 548 项通过，App 定向 9 项通过。单独核对用户筛选历史页面时 2 项失败，给主分支历史读取器补入对应的页面还原后，定向 12 项通过。保留既有旧订单和完整历史输入清单的失败记录。最终同步专项 8 项通过，覆盖 102 人分批、回执调换、会话变化、丢失响应重试、回执写入时会员状态或绑定异常。19 个变更 TypeScript 文件和用户列表 Vue 页面定向类型检查通过。以上检查有交集。 后台静态扫描 897 个调用点、935 个路径变体全部匹配可执行处理器。管理端余 100 项，供应商 4 项、商城 2 项、ERP 8 项。退役及不可用清单未变，未重跑完整历史门禁。

## 第一百八十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 185 | `989cf52f` | 1 | 115 | [采集预览与商品列表](admin-legacy-product-copy-config.md#采集预览与商品列表)从后台商品列表按链接获取预览，按规格计算价格与库存，选择平台素材和分类后另行保存下架商品。 |

[采集 HTTP 测试](../test/admin-product-collection-http.test.ts)验证两个获取入口共用请求记录、配置和权限限制、重复字段拒绝以及库存未知与零值的区别。[保存测试](../test/admin-product-collection-save-http.test.ts)从 Vue、Axios 到隔离数据库验证丢失成功回执后重试，未重复扣额度或新建商品。旧菜单与路由能确认采集意图，但未取得独立 crawl 的 PHP 报文。本批使用一号通协议和合成上游，未接入 99Api、未使用真实采集额度或原生多连接数据库。[积分记录备注](admin-finance-and-point-form-evidence.md#积分流水的实际展示范围)仍缺目标归属，保留两项待补。

业务、商品列表、代理和台账 10 个文件 160 项通过。来源与权限联合回归 14 个文件 541 项通过，含重复执行的保存测试。App 定向复核 8 项通过。补核菜单与旧列表按钮后，配置专项 4 项通过。14 个变更的 TypeScript 文件及商品列表 Vue 页面通过定向类型检查。后台静态扫描 896 个调用点、934 个路径变体均匹配可执行处理器。未重跑完整历史门禁。平台后台余 101 项、供应商 4 项、商城 2 项、ERP 8 项，退役及不可用清单未变。

## 第一百八十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 184 | `c77d8700` | 2 | 116 | [受控推送设置与令牌测试](admin-legacy-out-read.md#受控推送设置与令牌测试)在对外账户页验证预设的客户令牌接口并保存五类回调选项，支持单独关闭开关。 |

[合成 HTTP 与页面测试](../test/admin-out-push-http.test.ts)核对旧调用、双重响应丢失、会话变化、凭据隔离、权限、错误响应、重定向及审计回滚。旧令牌请求协议未取得，本批采用服务端预设目标与 OAuth 2.0 客户端凭据协议。未配置客户凭据或访问真实目标。业务事件投递另属 OUT-005，未执行 PG16 多连接验证。

账号、代理及路由台账 9 个文件 160 项通过。补充组件和数据库干扰用例后，推送专项 16 项通过，随后含该专项的来源与权限联合回归 14 个文件 552 项通过。App 定向复核 8 项通过。15 个变更的 TypeScript 文件和对外账户页通过定向类型检查。后台静态扫描 895 个调用点、933 个路径变体均匹配可执行处理器。未重跑完整历史门禁。按原清单尚余平台后台 102、供应商 4、商城 2 和 ERP 8 项。退役及不可用清单未变。

## 第一百八十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 183 | `09e9d937` | 2 | 118 | [历史空间登记](admin-legacy-storage.md#登记历史空间)在素材中心获取指定类型的创建表单并保存一条停用的历史空间。 |

[合成测试](../test/admin-storage-creation-http.test.ts)从 Vue 组件和 Axios 到 HTTP 及事务，覆盖编码路径、显式授权、同名与跨类型域名冲突、清单满额、撤权、回执丢失后重放及审计失败回滚。原路由与调用方可以确认创建和保存动作，未取得旧控制器完整字段。按导入用途仅登记历史资料，不写云凭据、不建远程桶、不修改 R2 或运行角色。默认只读数据库角色不能提交，未验证 PG16 多连接争用。

业务与路由台账 8 个文件 154 项通过，来源及权限 13 个文件 536 项通过，App 定向复核 8 项通过。13 个变更的 TypeScript 文件和素材中心页面通过定向类型检查。未重跑完整历史门禁。后台静态扫描 892 个调用点、930 个路径变体均匹配可执行处理器。余项为平台后台 104、供应商 4、商城 2 和 ERP 8 项，不可用与退役清单不变。

## 第一百八十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 182 | `3243dc3b` | 2 | 120 | [平台确认订单线下收款](admin-pending-fulfillment-evidence.md#平台确认订单线下收款)从订单详情预览自营或整单归属同一供应商的原始线下订单，核对实收金额和授权后入账。 |

[HTTP 及隔离事务测试](../test/admin-legacy-offline-payment-http.test.ts)和[订单页组件测试](../test/admin-offline-collection-client.test.ts)覆盖零元确认、回调及外部支付排他、错属、授权变化、签名回执恢复、积分和发票核对、审计回滚与发送失败。签入路由可确认意图，旧控制器的完整报文未取得。仅恢复有明确归属的普通实物快递原单。PGlite 18 合成夹具显式处理五条重复的非空约束目录事实，保留未适配目录拒绝用例。未执行原生 PG16 多连接测试或实际收款。

20 个测试文件首轮 662 项通过、1 项失败。修复旧来源读取器的字节偏移后，该文件 30 项全部通过。App 定向复核 10 项、依赖来源 3 项通过，未重跑完整历史门禁。后台静态扫描 890 个调用点、928 个路径变体均匹配可执行处理器。按原清单余下平台后台 106、供应商 4、商城 2 和 ERP 8 项，不可用与退役项未改。

## 第一百八十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 181 | `61f2a5aa` | 2 | 122 | [管理员短信登录和密码重置](admin-pending-common-evidence.md#管理员短信登录与重置密码)核对已登记的绑定关系，分开验证码用途，重置后拒绝原令牌。 |

[登录联测](../test/admin-phone-access-http.test.ts)和[组件测试](../test/login-image-client.test.ts)覆盖图片验证、限流、并发消费、发送中换号、密码边界、旧会话失效与审计回滚。登录及设置专项 5 个文件通过 69 项。权限、后台路由、前端及历史还原 16 个文件通过 611 项，另选 7 项 App 来源检查通过。后台扫描 888 个调用点和 926 个请求变体均可执行。改动范围内 14 个 TypeScript 文件和登录页 Vue 类型检查通过。

有原路由和服务方法依据，未取得旧控制器的完整报文。默认关闭，显式授权指定管理员及用途。密码加短信策略启用时不开放这两条手机入口。使用合成数据和模拟短信服务、Redis、限流服务，未发送真实短信、配置真实账号或执行全库校验。

## 第一百八十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 180 | `4df7ae64` | 1 | 124 | [创建微信直播间](admin-live-goods-review.md#创建微信直播间)从主播列表发起，核对平台授权、排期、三张图片和微信主播角色，写入房间及回执。 |

[创建联测](../test/admin-live-room-create-http.test.ts)覆盖 Vue 确认、同源请求、权限、图片归属与裁剪、排期、角色变化、同步冲突、同号异电话、失败回滚和重复提交。本次直播专项 5 个文件通过 168 项，其中 36 项覆盖创建。权限、后台路由、前端及历史还原 16 个文件通过 609 项，另选 5 项 App 来源检查通过。后台扫描覆盖 886 个调用点、924 个请求变体，均匹配可执行处理器。改动范围内 17 个 TypeScript 文件和直播页 Vue 类型检查通过。

旧路由与菜单可查，原请求和响应未取得。迁移合同限定手机直播，商城默认展示，排期最多提前 180 天。微信、存储及图片处理均为模拟，数据库使用隔离合成数据。结果不明时保留操作记录，需人工核对。未做远端联测或全库校验。

## 第一百七十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 179 | `60ce4a87` | 1 | 125 | [微信直播商品添加提审与修改](admin-live-goods-review.md#保存微信直播商品)逐件核对草稿及现有商品，已过审商品只能改价格，保存结果不明时阻止自动重发。 |

[保存联测](../test/admin-live-goods-publish-http.test.ts)覆盖 Vue 确认、HTTP、三种报价、素材转换、权限变化、远端状态变化、重入、回执和回滚。直播专项 4 个文件通过 132 项。权限、后台路由、前端及历史还原 16 个文件通过 608 项，另选 5 项 App 来源检查均通过。后台扫描覆盖 885 个调用点和 923 个请求变体，均为可执行处理器。21 个改动范围内 TypeScript 文件和直播页 Vue 类型检查通过。

未取得旧请求与响应样本，采用生成草稿逐件确认的迁移合同。微信、对象存储与图片处理使用模拟服务，数据库使用隔离合成数据。[新增授权审计](../src/migrations/adminLiveGoodsInsert.ts)只核验显式启用的商品插入及序列使用增量，未向实际数据库授权。未做远端联测或全库校验。直播间创建仍单独待补。

## 第一百七十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 178 | `a275a94b` | 1 | 126 | [生成直播商品](admin-live-goods-review.md#生成直播商品)按平台商品编号生成最多 20 件草稿，按可售规格确定价格并预览平台封面。保存、微信提审和创建直播间未计入。 |

[合成 HTTP 和 Vue 联测](../test/admin-live-goods-draft-http.test.ts)通过 27 项。相关路由与历史审计 6 个文件通过 145 项，App 来源第 448、3744 组通过。后台扫描 884 个调用点、922 个请求变体均匹配可执行处理器。生成合同依据已签入的旧路由、菜单、商品表和商城规格读取规则，未取得原控制器的完整请求和响应，未请求微信。

扩展检查首次通过 483 项，1 项在读取提现控制器时失败。`6790e1ba` 增加提现通过和拒绝操作，原审核需要此前只读版本。[来源还原](../test/reviewed-route-tail-source-binding.test.ts)校验完整文件后撤销两段插入，保留原 1569 字节及原摘要断言。复测 7 个相关文件通过 106 项。原检查集复跑时，[消息中心](../test/message-center-source-binding.test.ts)还要求还原路由测试文件本身。核对两段变更后，还原至运费模板记录中的 39269 字节原文。最终复跑包含原检查集和来源连续性检查的 9 个文件，526 项全部通过。上述回归范围有重叠。改动范围内 14 个 TypeScript 文件和直播页 Vue 类型检查通过，未复跑全库门禁。

## 第一百七十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 177 | `267d59ac` | 2 | 127 | [直播商品删除与直播间导入](admin-live-goods-review.md#删除和导入直播商品)分别确认所有房间的删除影响、选定房间与最多 20 件已过审商品。发送、回执与审核共用操作记录，异常时阻止换号重发。 |

[合成联测](../test/admin-live-catalog-http.test.ts)覆盖 Vue、HTTP 请求、角色变更、上游返回异常、并发与本地回滚。[关联表权限检查](../test/admin-live-room-goods-privilege.test.ts)仅接受显式启用的 Admin 写入增量。未向实际数据库授权。旧请求体与回复未取得，使用迁移合同和模拟微信回复。未访问真实账号。

后台扫描 883 个调用点、921 个请求变体均匹配可执行处理器。相关回归 19 个文件通过 920 项，独立 PG16 连接锁测试因未提供连接而跳过。App 来源第 448、3744 组及另 3 项历史检查通过。共享确认逻辑复测 5 个文件 91 项，补强回执核对后直播专项复测 67 项均通过。上述检查存在重复用例。23 个改动范围内 TypeScript 文件及直播页 Vue 类型检查通过，未复跑全库门禁。

## 第一百七十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 176 | `a5e7de3e`、`5740b0fa` | 2 | 129 | [直播商品撤回与重新提审](admin-live-goods-review.md)以本地编号定位商品，复核微信账号、商品与审核单，发送前落库，结果不明时拦截重发。 |

后台调用审计覆盖 881 个调用点和 919 个请求变体，均有可执行处理器。14 个相关文件中 865 项通过，独立 PG16 连接锁测试因未提供测试库而跳过。[直播审核联测](../test/admin-live-goods-review-http.test.ts)以合成数据验证真实路由、Vue 确认、权限变化、请求重入、损坏回执和事务失败。改动范围内 18 个 TypeScript 文件与直播页 Vue 类型检查通过。没有访问真实微信账号。

[同步服务](../src/services/wechat/WechatLiveService.ts)改用每批最多 20 条的 POST 查询并校验行版本。历史还原保留合并双亲、D331 与 D313 的原始摘要。App 第 448 和 3744 组均通过，另有 178 项来源测试通过。索引 3758 和 3765 的前身以 `3bff515e` 和[微信基础审计](../audit/wechat-base-author-source-binding-20261027.json)两份完整变更原文核对。以上仅为本批相关检查，不代表全库门禁已通过。

## 第一百七十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 175 | `019281c0` | 1 | 131 | [历史云存储空间启停](admin-legacy-storage.md#启停历史空间)按空间确认、复核附件引用与域名冲突，启用后锁定域名编辑及删除。 |

后台调用审计覆盖 879 个调用点、917 个请求变体。十四个相关文件共 392 项通过，含[隔离角色与组件联测](../test/admin-storage-status-http.test.ts)。另有 App 第 512 段来源还原检查通过，其余 496 项未选跑。13 个变更文件和后台素材中心的定向类型检查通过。旧调用须补版本和确认头。当前 R2 绑定和默认角色权限未改，历史表无状态列写权时返回 503，未运行托管 PG16。

## 第一百七十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 174 | `bcee0e07` | 1 | 132 | [备份下载](admin-database-catalog.md#下载已批准的加密分卷)按接收管理员、加密分卷、摘要和时限逐件审批，写入回执后发放一次。 |

后台调用审计覆盖 877 个调用点、915 个请求变体。两轮联测分别通过 113 和 271 项，扣除重复运行的 9 项[下载测试](../test/admin-backup-download-http.test.ts)后共 375 项。12 个变更文件和后台目录组件的定向类型检查通过。旧调用只证明 GET 和查询参数，当前字段和独立的限时审批需调用方及归档方适配。未连接真实备份存储，未验收线上权限、解密和恢复。

## 第一百七十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 173 | `725afbb5` | 2 | 133 | [微信模板同步](admin-legacy-wechat-template-writes.md#同步微信账号的模板编号)按已添加的渠道模板核对标题和字段，整批更新缺失或失效的 ID。 |

后台调用审计覆盖 876 个调用点、914 个请求变体。八个相关测试文件的 112 项检查通过，含[同步测试](../test/admin-wechat-template-sync-http.test.ts)对两种渠道、撤权、编号冲突与审计异常回滚的验证。改动涉及的 15 个 TypeScript 文件和后台组件定向类型检查通过。使用隔离的合成数据和模拟的微信响应，没有访问真实账号或运行托管 PG16。

## 第一百七十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 172 | `6f7fd468` | 1 | 135 | [商城地区缓存清理](admin-city-group-author-evidence.md#商城地区缓存清理)仅对带标签的商城地区选择器共享缓存发出清理请求，独立授权并记录受理结果。 |

旧调用为无参数 GET。迁移端增加明确确认及防重请求头，接入后台调用模块。未取得旧缓存键和全部响应样本。无专用绑定时拒绝清理，不触碰浏览器、系统 KV 和运费目录。后台 874 处调用和 912 个路径变体全部可执行。

15 个测试文件 390 项通过，App 原始清单 544、2304、2464、3584、3712 五个分块通过。[相邻历史来源](../test/fixtures/app-inventory-neighbors-20261219.json)补入核销及对外接口控制器，按原清单摘要验证。16 个变更 TS 文件及后台调用模块类型检查通过。更新了[地区托管夹具](../hosted-test/admin-geographic-definition-compatibility-pg16.spec.ts)对管理权不足和缺少确认的拒绝断言，保留未实现方法的 501。没有访问线上缓存、运行托管 PG16 或重跑全部历史门禁。

## 第一百七十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 171 | `48825c3c` | 1 | 136 | [新制会员卡密首次交付](admin-remaining-export-evidence.md#会员卡密首次交付)在制卡时选择 CSV，由原后台会话限时领取一次。 |

旧路由和用途有据，未取得原版完整报文。迁移端只允许显式选择导出的新批次，历史批次不回显。权限撤销、卡或批次变化及签收记录写入失败均拒绝交付。下载响应丢失也不能重领。后台 873 处调用和 911 个路径变体全部可执行。

19 个文件 410 项通过，补充独立导出权限断言后单跑交付文件 7 项通过。App 历史清单 544、2304、3584、3712 四个分块通过，含[财务和用户分群文件的还原证明](../test/fixtures/app-inventory-neighbors-20261219.json)。14 个变更 TS 文件及后台会员页类型检查通过。限本地合成数据和选定检查，未重跑全部历史检查或托管 PG16。

## 第一百七十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 170 | `41edc8f3` | 2 | 137 | [后台双重验证](admin-pending-common-evidence.md#后台密码和短信双重验证)校验密码后向绑定手机发码，两个登录入口共同验证一次性凭据。 |

原安装 SQL 和管理员服务确认了双重验证的用途。迁移端按 `ADMIN_LOGIN_SMS=required` 开启，未自动迁移旧配置或验证原控制器的完整报文。未启用免密登录和密码重置。登录短信与个人资料短信共用额度，验证凭据隔离。后台 871 处调用和 909 个路径变体全部可执行。

[登录相关历史文件](../test/fixtures/app-login-neighbors-20261219.json)由 `507783a4` 补全九份还原证明，环境类型先还原到 `d715da71` 再去除五处后加的收银、财务和直播调度声明，结果按原 App 清单摘要验证。[供应商分块](../test/helpers/appObservedUnchangedPredecessor.ts)由 `672f82d7` 补全评价迁移前的还原证明。两项不增加路由数。16 个测试文件 403 项通过，另跑 App 原始清单的 384、544、992、2304、2528、3008、3072、3232 八个分块均通过。18 个变更 TS 文件和后台登录页类型检查通过。未重跑全部历史检查或托管 PG16。

## 第一百六十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 169 | `c55a8827` | 2 | 139 | [后台和供应商登录图片验证码](admin-pending-common-evidence.md#平台和供应商登录图片验证码)签发六位数字 PNG，在独立的应用和策略下验证，密码登录消费一次性凭据。 |

旧路由的 Login/captcha 与滑块挑战分开。旧插件报文未确认，当前两端登录页支持显式启用的 imageCode 模式，原有默认和滑块策略不变。使用合成账号、密码服务与缓存替身，未操作真实账号。13 个文件 329 项测试通过，17 个变更 TS 文件和两个登录页的 Vue 类型检查通过。后台 868 处调用、906 个路径变体全部可执行。供应商保留上一批滑块的完整历史证明，新增路由单独逆向校验。

## 第一百六十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 168 | `72a6e688` | 2 | 141 | [充值退款表单与提交](admin-recharge-legacy-reads.md#充值退款表单与提交)在只读表单之外单独报价，显式确认赠额处理并按原键提交。回执失联时重开先查原申请。 |

未取得原 PHP 表单样本，采用现行版本协议和原路全额退款规则。平台归属、查看和退款权限在实际准入事务中再次核对。管理端使用专用 fetch 客户端，通用请求审计仍为 867 处调用、905 个路径变体全部可执行。15 个文件的 400 项联合测试和 24 项客户端运行时测试通过，17 个变更 TS 文件及充值页 Vue 类型检查通过。合成库使用真实权限和准入拒绝，成功转发使用替身。补入原生 PG 合成回执重放和只读表单测试，未在本机运行，未访问真实支付方。同步核对 App 历史分块中的微信回复页面及充值页面原始摘要。

## 第一百六十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 167 | `3cae0420` | 1 | 143 | [公众号回复码下载](admin-wechat-content-legacy-contract.md#回复二维码下载)只返回已核对当前公众号、启用回复、唯一票据、签发记录的官方图片地址。后台查看不再自动提交生成。 |

旧客户端确认下载意图，未取得原始响应样本。新签发留存归属凭据，未核实的历史码拒绝显示。页面、Pages 代理、内容权限、生成与回执失败、同编号渠道隔离和历史来源等 17 个文件 370 项通过，18 个变更 TS 文件及微信内容页 Vue 类型检查通过。后台 867 处调用、905 个路径变体全部可执行。合成库按 0072 建立唯一索引，使用合成 KV 和提供方替身。托管 PG16 测试同步更新，未在本机伪造托管身份或触发远端测试。

## 第一百六十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 166 | `73ee77f3` | 1 | 144 | [短信登录状态](admin-legacy-notification-catalog.md#短信登录状态)核对独立凭据和账户归属。后台通知页按需查询，登录与可发送、剩余额度分开。 |

HTTP 和代理 69 项通过，组件测试通过。变更文件 TypeScript 检查和通知页 Vue 类型检查通过。后台 866 处调用、904 个路径变体全部可执行。扩大回归时通过 734 项，设置审计的 3 项失败也在本批前的 `4d05152f` 上隔离复现。外部服务以合成响应验证，未用真实凭据。旧插件原始响应形状仍缺直接证据，当前接口仅投影 `is_login`。

后续修复了设置审计的三项既有失败。主题反向测试以四角样式为输入，仍要求断开渐变后审计失败。同城配送核对平台列表的只读范围和六个排除条件，新增提前返回、去除过滤和逻辑或旁路的拒绝用例。原始报告未变，设置审计 29 项、含该文件的联合回归 17 个文件 740 项均通过。15 个变更 TS 文件及通知页类型检查通过。

## 第一百六十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 165 | `2e82f0b8` | 2 | 145 | [供应商登录滑块](supplier-api-remaining-evidence.md#供应商登录滑块)接入挑战、校验及供应商登录消费。配置和凭据与平台后台隔离。 |

供应商策略独立且默认关闭，旧报文需适配。测试使用合成账号和模拟缓存。覆盖相同来源、账号及密钥下的跨端互拒、并发消费和真实前端调用模块。复核供应商路由与控制器、双方登录页和会话模块的历史版本后，11 个文件 270 项通过，11 个变更 Worker TS 文件和供应商登录页类型检查通过，供应商前端入口 85 项通过。未重跑供应商标签全量来源检查。此前 `9bafc1a8` 修复平台 Pages 转发，不改变路由计数。

## 管理端 Pages 请求转发复核

[转发器](../../view/admin-ts/functions/adminapi/[[path]].ts)保留 33 个方法和路径组合的 `/adminapi` 前缀，覆盖本轮调用端新增的滑块、采集、下载、缓存、地区、配置、文件等操作。登录、通知连接等仍用既有别名。转发前检查浏览器来源，仅对已核验同源的请求转换来源头，保留确认、幂等和登录凭据。此项修复未增加旧路由数。[转发测试](../test/admin-legacy-pages-proxy.test.ts)与登录、运费模板、小程序下载、缓存测试共 5 个文件 83 项通过，新增测试类型检查通过。仅使用模拟上游，未触发远端请求。

## 第一百六十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 164 | `71438081` | 2 | 147 | [平台登录滑块](admin-pending-common-evidence.md#平台登录滑块)接入公开挑战和验证，修复策略固定关闭，两条登录入口在启用时都消费一次性凭据。 |

[登录页](../../view/admin-ts/src/pages/Login.vue)先检查策略，启用时先校验拼图，密码只送登录入口。配置默认关闭。旧报文未完整取证，旧调用端需适配。隔离合成测试覆盖 Pages、Worker、原子消费和限流。补齐登录状态模块的历史来源还原后，14 个文件 636 项通过，12 个变更 Worker TS 文件和登录页类型检查通过。严格扫描 865 处调用、903 个路径变体均可执行。未重跑供应商标签全量来源检查。

## 第一百六十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 163 | `c682beff` | 2 | 149 | [小程序下载页和源码包](admin-pending-integration-evidence.md#小程序下载页和源码包)按当前 AppID、可信清单和独立授权提供普通版或直播版 ZIP。 |

[管理端调用](../../view/admin-ts/src/api/routinePackage.ts)传回签名版本和直播选项，校验附件长度和 SHA-256。旧端未取得完整下载请求及响应样本，需适配。服务在交付前重新核验权限、配置与审计。使用合成 ZIP、模拟私有存储与隔离数据库，未配置或下载实际源码包，未构建或发布。原模板角色访问两条静态路径时须明确拒绝。14 个文件 670 项通过，补入流超时取消后单独复跑下载及相邻权限、模板回归 3 个文件 50 项通过。11 个变更 Worker TS 文件、管理端调用与共用校验类型检查通过。严格扫描 861 处调用、899 个路径变体均可执行。未重跑此前失败的供应商标签全量来源检查。

## 第一百六十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 162 | `32584f43` | 1 | 151 | [系统缓存清理](admin-pending-integration-evidence.md#系统缓存清理)通过同源确认、独立授权和操作记录，分组清理平台配置和等级缓存。 |

[管理端调用](../../view/admin-ts/src/api/systemCache.ts)传入请求号和明确确认。旧端需适配确认头和回执。单次最多处理 768 项，剩余项须再次确认。清理不读取缓存值，不涉及订单、支付、会话、外部凭据或日志。KV 删除与审计不能原子提交，部分失败或中断需核对记录。隔离合成库和内存 KV 覆盖 SQL 回填、越权、失败和重放，未触及真实 KV。13 个业务及历史回归文件 638 项通过。10 个变更 Worker TS 文件和管理端调用类型检查通过。严格扫描 859 处调用、897 个路径变体均可执行。未重跑此前失败的供应商标签全量来源检查。

## 第一百六十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 161 | `e5b7fba6` | 1 | 152 | [采集商品保存](admin-legacy-product-copy-config.md#采集商品保存)校验一号通预览、平台分类和素材，原子新建下架实物商品。 |

[管理端调用](../../view/admin-ts/src/api/productCollectionSave.ts)提交预览及本地选择。保存需要独立权限，验签后写入商品、规格、库存、审计、回执和事件。相同请求重试返回原编号，其他请求不能覆盖同链接已有商品。旧端缺完整请求和响应样本，原无签名预览不能用于保存。未下载外部图片，未接入 99Api 或独立的 crawl 动作。隔离合成测试 4 个业务文件 35 项、11 个路由及历史回归文件 621 项通过。10 个变更 Worker TS 文件、管理端调用与共用校验类型检查通过。严格扫描 858 处调用、896 个路径变体均可执行。未重跑此前失败的供应商标签全量来源检查。

## 第一百六十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 160 | `f5d69b17` | 1 | 153 | [一号通商品采集](admin-legacy-product-copy-config.md#一号通商品采集)按平台配置、专用权限和确认请求读取外部商品资料与规格。 |

[管理端调用](../../view/admin-ts/src/api/productCollection.ts)需要提供请求号和确认文本。采集前先提交请求记录，异常结果不能用同一请求号重复派发。服务端不下载外部媒体、不执行入库。旧端缺完整请求和响应样本，99Api 暂不支持，crawl 及 crawl/save 保持待补。只使用模拟上游和隔离合成库。3 个业务文件 34 项、11 个路由及历史回归文件 621 项通过。11 个变更 Worker TS 文件、管理端调用与共用校验类型检查通过。严格扫描 857 处调用、895 个路径变体均可执行。未重跑此前失败的供应商标签全量来源检查。

## 第一百五十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 159 | `f75c8712` | 1 | 154 | [备份文件目录](admin-database-catalog.md#备份文件目录)按独立权限列出归档文件名、大小和上传时间。 |

[管理端](../../view/admin-ts/src/components/DatabaseCatalog.vue)从数据表结构页按需读取。旧调用未传参数。归档绑定、命名规则和响应字段采用本次合同，未接入生产存储，缺少绑定时返回 503。未读取或下载备份内容。目录和系统管理 2 个文件 33 项、路由和历史回归 11 个文件 621 项通过。10 个变更 Worker TS 文件和管理端目录组件、调用模块类型检查通过。严格扫描 856 处调用、894 个路径变体均可执行。未重跑此前未通过的供应商标签全量来源检查。

## 第一百五十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 158 | `147c2a41` | 1 | 155 | [通知模块的短信模板列表](admin-legacy-notification-catalog.md#通知模块的短信模板列表)按账号模板目录查询，单独授权，保留审核中的模板。 |

[原文核对](../test/legacy-api-continuation-ledger.test.ts)分别验证账号模板、公共模板、服务平台模板和申请记录的路由标签。旧 index 无完整响应样本，按旧服务投影模板号和类型文案，不回传通道和申请关联。未联调真实服务。3 个业务文件 43 项和 11 个路由与历史回归文件 621 项通过。10 个变更 Worker TS 文件和后台客户端类型检查通过。后台严格扫描 855 处调用、893 个路径变体均可执行。最终复跑业务与清单共 46 项，另复跑拼团建库和充值 13 项，均通过。重叠测试不累加。未执行远端托管 PG16。

## 第一百五十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 157 | `23d4921d` | 4 | 156 | [一号通短信目录](admin-legacy-notification-catalog.md#一号通短信目录)分别读取脱敏账号、短信余量、可用模板和申请记录。 |

[管理端调用](../../view/admin-ts/src/api/onePassSms.ts)与服务端分别校验分页、模板类型和申请关联。普通管理员须有独立权限和通知查看权，在服务调用前后各核验一次。缺旧控制器的完整响应，采用已签入的调用、服务映射和一号通文档规定的字段。未用真实账号或连接服务商。3 个业务测试文件 39 项、11 个路由及历史回归文件 621 项通过。10 个变更 Worker TS 文件和后台客户端类型检查通过。后台严格扫描 854 处调用、892 个路径变体均可执行。第 155 批的供应商标签全量来源检查仍有两项未解决。

## 第一百五十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 156 | `1fb52769` | 2 | 160 | [一号通物流公司与模板目录](admin-pending-integration-evidence.md#一号通物流公司与模板目录)通过平台账号查询，单独核验目录权限和打印机设置。 |

[调用模块](../../view/admin-ts/src/api/serveExpress.ts)校验公司编号、模板编号、预览地址和会话。旧调用及 SDK 能确认查询方法和参数，成功信封按现有一号通目录投影，未取得完整旧响应样本。未接入远端开通操作或把本地开关当成 `dump_open`。使用合成令牌、隔离数据库和替身服务，未连接实际一号通。6 个业务测试文件 85 项、11 个路由及历史回归文件 621 项通过，11 个变更 Worker TS 文件与后台客户端类型检查通过。后台严格扫描 850 处调用、888 个路径变体均可执行。未重跑第 155 批仍有失败的供应商标签全量来源检查。

## 第一百五十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 155 | `4179bb35` | 1 | 162 | [供应商顾客商品足迹](supplier-api-remaining-evidence.md#本店付款顾客商品足迹)按付款凭据、访问时归属和当前归属交叉核验，按商品汇总本店访问次数和最近时间。 |

普通商品和新人活动详情都记录实际商品编号。未补写历史归属。新增供应商调用模块，未增加页面，未安装维护表或变更数据库权限。合成回归 15 个文件 469 项通过，12 个变更 TS 文件和供应商客户端类型检查通过。另与 `d99fee4a` 比对四个历史测试文件，277 项的状态和失败首行一致，其中搜索来源还原 1 项、供应商标签来源绑定 16 项原已失败。

后续修复了[历史读取器的逆向还原](../test/helpers/legacyBrowserEntryHistoricalInput.cjs)，校验现行文件后还原到原 D331 字节，再执行既有 D313 核验。新增六处变更片段、旧文件重放及畸形输入的拒绝测试。相关 7 个文件 257 项通过，复测上述 277 项仅搜索来源还原由失败转为通过。供应商标签仍有 16 项失败，包括历史日志缺失、文件字节及清单不符，未补造原始证明。

### 第 155 批的历史检查复核

- `2ddd6b25` 从 `d715da71` 还原供应商标签在财务权限变更前的定价检查文件，只在历史读取器中处理。`15cce40d` 复用 App 已记录的两处门店变更，修复独立门店检查的两项失败。两处都校验当前和还原后的完整文件，不改变运行时权限。
- `f367a250` 采用[门店已有的冻结清单](../test/helpers/adminStoreLocalFrozenEvidence.ts)核对 150 份同路径同哈希的日志。只有工作树中缺文件时才读取已指定的本机原件。文件存在但被修改、链接替代、原件缺失或哈希不符都报错。没有复制日志，在没有这些原件的环境中仍无法验证。保留 App 旧测试文件的[字节还原校验](../test/supplier-label-frozen-evidence.test.ts)。
- 四个历史文件 277 项中 275 项通过。对照 `d99fee4a`，15 项从失败变为通过，没有新失败。剩下两项是[供应商标签历史检查](../test/supplier-product-label-runtime-source-binding.test.ts)的全量源文件清单和未变更文件集合。前者在 `.gitattributes` 首次遇到字节数差异，后者在 `view/admin-ts/src/api/enterpriseWechat.ts` 首次遇到摘要差异。后续条目不能据此判定通过。另选 9 个文件的 543 项回归通过，20 个变更 TS 文件类型检查通过。不同轮次有重叠，不加总。

## 第一百五十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 154 | `fdd9c80e` | 1 | 163 | [撤销新增运营图片组](admin-legacy-group-catalog.md#撤销本次创建的空组)只允许原会话撤销新建且没有条目及运营写入历史的空组。 |

新客户端接入创建表单、提交和撤销。原有创建回执不授予撤销能力，删除不触碰同名重建的新组。未开放历史组删除，未变更数据库角色。后台严格扫描 848 处调用、886 个路径变体均有实现。本批 16 个测试文件共 529 项通过，11 个变更 Worker TS 文件及后台客户端类型检查通过。托管数据库权限和真实锁竞争未验证。

## 第一百五十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 153 | `bc9dd5ef` | 1 | 164 | [撤销新增地区](admin-city-group-author-evidence.md#撤销新增地区)核对签名创建回执、父链、地址与运费引用，事务删除并调整父级子节点数。 |

仅限同一会话创建且未变更、未使用的非根叶节点。历史地区和运费目录不开放删除。没有扩大默认数据库权限。后台严格扫描 845 处调用、883 个路径变体均有实现。本批 14 个测试文件共 511 项通过，11 个变更 Worker TS 文件及地区客户端类型检查通过。真实多连接锁竞争和托管身份未验证。

## 第一百五十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 152 | `debb6313` | 1 | 165 | [商城配置图片上传](admin-pending-integration-evidence.md#商城基础配置图片上传)接通图片选择、存储和操作日志。 |

只支持设置页的四类图片。页面使用签名预览，保存时使用稳定引用。上传不改配置。原方法体未收录，其他文件和旧回执仍缺证据。后台严格扫描 844 处调用、882 个路径变体均有实现。本批 16 个测试文件共 504 项通过，13 个变更 Worker TS 文件及后台设置页和客户端类型检查通过。图片服务与对象存储使用合成替身。

## 第一百五十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 151 | `f860110e` | 1 | 166 | [文件校验历史列表](admin-pending-integration-evidence.md#历史文件校验快照)提供只读快照和后台页签，隐藏敏感路径。 |

旧 GET 无查询参数。保留已导入文件的校验码和原时间信息，未扫描当前环境。原响应逐字段兼容性仍缺证据。默认数据库身份没有新增读取权限。后台严格扫描 843 处调用、881 个路径变体均有实现。本批 18 个测试文件共 556 项通过，10 个变更 Worker TS 文件和后台相关 Vue 文件类型检查通过。

## 第一百五十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 150 | `42547f03` | 3 | 167 | [历史云存储](admin-legacy-storage.md#停用的历史云存储记录维护)提供域名表单、保存和软删除。 |

仅限停用、无同类型附件的历史云空间。真实存储仍由私有 R2 绑定管理，本批未接入旧供应商远端操作，未更改运行角色授权。旧表单字段和响应没有完整样本。后台严格扫描覆盖 842 处调用、880 个路径变体。18 个测试文件共 567 项通过，补充审计旧值还原后存储专项 3 个文件 31 项通过，变更范围内 9 个 Worker TS 文件与管理端客户端类型检查通过。数据库验证使用隔离 PGlite。

## 第一百四十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 149 | `e2033a08` | 3 | 170 | [地区新增、编辑和保存](admin-city-group-author-evidence.md#地区新增编辑和保存)接入四层地区表单和事务保存，联调管理员 API 客户端。 |

旧请求和安装快照支持路径及数据结构，原 PHP 保存字段、表单响应仍缺逐字段证据。删除与清缓存继续保留。默认数据库角色未获写权限。后台严格扫描覆盖 839 处调用及 877 个路径变体。16 个测试文件共 542 项，首轮客户端引入测试替身时失败一项，修复后地区两文件 22 项复测通过。变更范围内的 10 个 Worker TS 文件和管理端客户端类型检查通过。数据库验证使用隔离 PGlite。

## 第一百四十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 148 | `e629da46` | 2 | 173 | [数据库列表和表结构](admin-database-catalog.md)按当前 PostgreSQL 目录和商城模型限定范围，后台管理员与角色页按专用授权提供查询。 |

旧调用证实列表无参、详情带查询参数。当前详情以 table 传表名，旧响应的逐字段对应仍未验证。未计入备份、优化、修复或导入。后台严格扫描 836 处调用和 874 个路径变体全部有实现。本批 14 个测试文件的 520 项检查通过，10 个变更 TS 文件零诊断，管理端目录及页面 Vue 类型检查通过。数据库验证使用隔离 PGlite。

## 第一百四十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 147 | `862925ca` | 2 | 175 | [平台和供应商商品视频上传凭证](product-video-temporary-keys.md)绑定当前登录、账号、租户和上传编号。两端新上传均绑定文件清单，续传核对已保存的清单。 |

[合成 HTTP 测试](../test/product-video-temp-keys-http.test.ts)覆盖实际客户端请求、签发、撤权、分片合并与重复提交。保留旧路由和请求方式，返回当前分片服务凭证，旧云厂商字段未证实。后台严格扫描共 834 处调用、872 个路径变体，均有可执行处理器。旧版上传组件和两端历史报告按本批确切改动还原后再做原始摘要核对。

本批上传、客户端、权限和来源回归 15 个文件共 519 项通过。另有拼团与充值 2 个文件共 13 项通过。`a13d21f9` 在[拼团建库测试](../test/admin-combination-hosted-migrations.test.ts)中按原工作流建隔离库，复现全局统计可用、团长列表缺 p.nickname、订单列表缺 o.refund_type 的两个 42703 错误。当前建库清单已含 0030 和 0021，六项空数据读取及含虚拟、退款和跨活动记录的团长与成员查询均通过。结果来自本地 PGlite，未执行托管 PG16。

## 第一百四十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 146 | `8a9c8195` | 1 | 177 | [商品卡密文件读取](admin-pending-growth-evidence.md#商品卡密文件读取)按会话读取加密暂存的两列文本，在确认行数和 SKU 后交给现有库存导入。 |

[后台页面](../../view/admin-ts/src/pages/product/VirtualInventory.vue)和[请求模块](../../view/admin-ts/src/api/virtualCardFile.ts)新增上传及读表调用。严格前端报告覆盖 833 处调用、871 种路径，全数注册且可执行。TS 上传辅助入口单记在 adminSupportingUploads。旧 API 新增只计算 GET。历史还原核对两条调用、源码和其余调用的完整摘要。文件格式限模板 XML 和 TSV。隔离测试从 Vue 页面经实际请求模块写入合成库存，验证短 SKU 匹配、重复导入和事务回滚。Redis 和令牌桶使用替身。App 历史分组 480、2304、3584 已逐文件复核，原始清单与摘要保持不变。

## 第一百四十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 145 | `8ac431ab` | 2 | 178 | [门店管理员表单与重置](admin-pending-fulfillment-evidence.md#门店管理员凭据)要求专用权限和当前管理员密码，限定同店唯一主管理员，创建时不绑定顾客。 |

[受限角色测试](../test/admin-store-administrator-http.test.ts)覆盖跨店、会话变化、并列身份、重复提交和事务回滚。普通店员编辑禁止转移或启用主管理员身份。历史核对分别验证本版店员服务和原始完整文件。门店代登录仍待补。

## 第一百四十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 144 | `54484661` | 1 | 180 | [ERP 门店列表](admin-pending-fulfillment-evidence.md#erp-门店目录)只允许已授权的平台管理员按页读取当前连接的门店编号和名称。 |

[合成测试](../test/admin-legacy-erp-shops-http.test.ts)覆盖 ERP 关闭、分页、禁用及过期凭据、异常响应和请求期间撤权。查询前后独立校验权限和连接版本，远端调用期间不持有数据库事务。

## 第一百四十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 143 | `a91775c8` | 2 | 181 | [本店取消订单删除](supplier-api-remaining-evidence.md#本店取消订单删除)支持单条和批量确认，平台、顾客及财务履约记录保持原状。 |

[合成回归](../test/supplier-order-archive-http.test.ts)覆盖列表计数、详情和备注、跨店混批、专用权限、重放和整笔回滚。供应商路由、控制器和隔离读账号的夹具分别核对当前源码和历史输入。

## 第一百四十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 142 | `eabf7b5a` | 2 | 183 | [本店补退订单抵扣积分](supplier-api-remaining-evidence.md#本店补退订单抵扣积分)按供应商会话取得表单和提交差额，绑定店铺与操作账号。 |

[合成回归](../test/supplier-order-integral-refund-http.test.ts)覆盖本店范围、重复提交、改量、旧菜单、身份撤销和整笔回滚。原始供应商路由与各历史阶段由[还原测试](../test/supplier-owned-metadata-route-predecessor.test.ts)逐层核对。

## 第一百四十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 141 | `80e77bdd` | 4 | 185 | [已退款订单补退抵扣积分](admin-pending-fulfillment-evidence.md#已退款订单补退抵扣积分)分别接入平台自营和代管供应商的核对表单与确认。 |

[合成测试](../test/admin-legacy-order-integral-refund-http.test.ts)覆盖余额和渠道退款凭据、原始抵扣、已有退分、重复提交和回滚。未调用真实支付服务。

## 第一百四十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 140 | `638091b9` | 2 | 189 | [企微渠道码名称和归档](admin-legacy-work-directory.md#渠道码名称和归档)仅修改本地名称，归档要求渠道无远端配置和客户关联。 |

[合成测试](../test/admin-legacy-work-channel-write-http.test.ts)验证详情签名、两项独立授权、历史和当前客户关联以及审计回滚。没有请求企业微信或改动远端码。

## 第一百三十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 139 | `38d1ee67` | 1 | 191 | [撤销补建备案号](admin-legacy-config-class-reads.md#撤销补建备案号)验证本人建档回执和停用状态，抹除原业务键与内容，保留空行标记。 |

[合成请求](../test/admin-legacy-config-creation-http.test.ts)覆盖商城读取、重建、缓存重试及审计失败回滚。沿用管理员 UPDATE 权限，未开放任意配置删除。

## 第一百三十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 138 | `8fb39e4a` | 1 | 192 | [网络图片导入](admin-legacy-scan-upload.md#网络图片导入)只从明确配置的 HTTPS 媒体站点取图，复用扫码上传的图片校验和附件登记。 |

[合成请求](../test/admin-online-image-http.test.ts)覆盖来源隔离、重定向、格式校验、撤权、审计和对象清理。未使用真实外部图片、凭据或存储。

## 第一百三十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 137 | `6567baae` | 4 | 193 | [扫码上传图片](admin-legacy-scan-upload.md)覆盖后台签发、查图、撤销和手机限时上传。 |

[HTTP 测试](../test/admin-scan-upload-http.test.ts)覆盖权限、跨批次、撤权、异常回滚和过期。[手机页面与转发测试](../test/admin-scan-upload-client.test.ts)核对凭证处理和请求落点。未部署或调用远端存储。

## 第一百三十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 136 | `dbc04b45` | 1 | 197 | [短信发送记录](admin-legacy-notification-catalog.md#短信发送记录)分页查询平台本地发送结果，按时间和状态筛选。 |

[合成测试](../test/admin-legacy-notification-http.test.ts)核对安装表的六种状态、未知值、敏感列隔离、时间边界和撤权。未查询服务商账单。

## 第一百三十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 135 | `dcf4fba9` | 1 | 198 | [可见装修页小程序预览码](admin-pending-growth-evidence.md#可见装修页小程序预览码)限定平台权限、当前小程序和可展示的普通页面。 |

[合成测试](../test/admin-legacy-diy-code-http.test.ts)核对详情页参数、响应、撤权、页面下架与凭据轮换。未接入真实渠道，缺少旧版响应样本。

## 第一百三十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 134 | `8c9f5dfd` | 1 | 199 | [本店手动批量快递发货](supplier-api-remaining-evidence.md#本店手动批量快递发货)从供应商会话取得商家，逐单核对并绑定操作人和本店回执。 |

[供应商 HTTP 回归](../test/supplier-manual-dispatch-http.test.ts)验证权限、跨店拒绝、凭据隔离、重放和回执写后撤权回滚。

## 第一百三十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 133 | `16716245` | 2 | 200 | [手动批量快递发货](admin-pending-fulfillment-evidence.md#手动批量快递发货)按平台自营或同一供应商确认运单清单，整批写入发货记录与通知。 |

[整批测试](../test/admin-legacy-dispatch-http.test.ts)覆盖权限、商家隔离、预览、变更冲突、重放和审计后回滚。旧页面需要适配请求头。

## 第一百三十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 132 | `0f4f2f54` | 1 | 202 | [等级快速编辑](admin-ordinary-level-task-evidence.md#普通会员等级快速编辑)将明确选中的单个字段合入当前等级，保留完整目录编辑的校验、版本和回执。 |

[受限权限回归](../test/admin-level-author.test.ts)逐一编辑九个原表单字段，验证历史收费列不变、越权拒绝、重放与冲突。任务实体及完成记录的七项读写仍待核实。

## 第一百三十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 131 | `ce65a808` | 2 | 203 | [确认剩余商品主动退款](admin-legacy-refund-form.md#确认剩余商品主动退款)覆盖平台自营和代管供应商，按原报价创建申请并在单独阶段执行。 |

[合成 HTTP 测试](../test/admin-legacy-refund-form-http.test.ts)覆盖部分金额、全部剩余件数、供应商结算账本、两阶段恢复及放弃操作。保留原创建表单默认动作。拆单退款另列，未连接真实支付渠道。

## 第一百三十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 130 | `b052d245` | 2 | 205 | [按售后单号同意退货](admin-pending-fulfillment-evidence.md#按售后单号同意退货)覆盖平台自营和代管供应商。审批后等待买家寄回，不启动资金退款。 |

[合成 HTTP 测试](../test/admin-legacy-refund-decision-http.test.ts)验证显式确认、独立权限、现代回执恢复、回滚和买家提交物流。使用公开售后单号，拒绝多义记录。旧 GET 单独调用只能预览。

## 第一百二十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 129 | `13461ac5` | 1 | 207 | [清除普通会员等级](admin-legacy-user-level-grant.md#清除普通会员等级)按 UID 同步有效等级、经验及其账单，保留激活标志和原始奖励记录。 |

[合成 HTTP 测试](../test/admin-legacy-user-level-removal-http.test.ts)以订单奖励建立多个有效等级，检验确认、撤销、重试和异常回滚。需要调用方先预览，再带版本和幂等键提交。独立下单计价测试在 PGlite 缺少原生计价锁能力，16 项失败、3 项跳过。没有修改该测试或放宽计价校验。

## 第一百二十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 128 | `ccc86630` | 2 | 208 | [旧订单扫码整单核销](admin-pending-fulfillment-evidence.md#旧订单扫码整单核销)核验唯一有效订单码，整单扣次、结算并保留可复核回执。 |

[合成 HTTP 测试](../test/admin-legacy-order-verification-http.test.ts)验证扫码与按单核销有独立权限、回执及通知行为。订单码清空后同会话可重放原请求。未将会员条码或支付码当作核销凭据。

## 第一百二十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 127 | `bded9ad6` | 2 | 210 | [平台和代管供应商按订单号核销](admin-pending-fulfillment-evidence.md#按订单号核销)按公开单号和顾客核销码执行指定行或整单剩余次数。 |

[合成 HTTP 测试](../test/admin-legacy-order-verification-http.test.ts)验证权限、跨商户拒绝、重复请求、分批通知、最终结算和回滚。旧无正文请求需补操作键和核销码请求头。卡项表单也支持现行结账商品快照。

## 第一百二十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 126 | `9fd675d8` | 2 | 212 | [门店卡项核销表单](admin-pending-fulfillment-evidence.md#门店卡项核销表单)按内部订单主键取得当前可核销项，结合版本、实际核销码和独立请求键提交指定次数。 |

[合成 HTTP 测试](../test/admin-legacy-card-writeoff-http.test.ts)验证门店和明细归属、部分扣次与更换核销码、最终结算、防重及事务回滚。模拟 PG16 通知启用探针，未验证原生数据库环境。旧扫码核销仍单列。

## 第一百二十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 125 | `b814c2b9` | 1 | 214 | [自营自动批量发货](admin-pending-fulfillment-evidence.md#自营自动批量发货)在同一事务内受理至多十笔电子面单任务，分批次和单笔核对回执。 |

[接口测试](../test/admin-legacy-dispatch-http.test.ts)验证混入异域、批内重复、权限缺失、回执冲突和整批回滚。只覆盖本地受理及重试，未签发真实运单。手动批量发货 GET 仍待补。

## 第一百二十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 124 | `f01182b8` | 4 | 215 | [平台整单和拆单发货](admin-pending-fulfillment-evidence.md#平台整单和拆单发货)按实际包裹核对自营或代管供应商身份，接入手工快递、平台配送员、整单手工虚拟交付及电子面单任务。 |

[合成 HTTP 测试](../test/admin-legacy-dispatch-http.test.ts)核对专用权限、父子订单和商户权益、通知、重试、异常回滚与发件配置隔离。须带幂等键。代管配送员无对应核销主体，暂不受理。电子面单仅验证本地任务受理，没有外部签发。

## 第一百二十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 123 | `7bd69188` | 1 | 219 | [本店直属推广顾客](supplier-api-remaining-evidence.md#本店直属推广顾客)按当前关系、下单快照和本店实付记录筛选，付款根单去重后分页。 |

[供应商合成请求](../test/supplier-customer-legacy-http.test.ts)验证独立授权、关系转移、拆单、跨店隔离和只读事务。访问历史缺少当时的供应商归属，继续保留待补。

## 第一百二十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 122 | `76572acf` | 2 | 220 | [平台提醒供应商发货](admin-pending-fulfillment-evidence.md#供应商发货提醒)核对本店待发包裹，两条 PUT 共用同一条站内提醒，支持供应商列表优先展示。 |

[接口测试](../test/admin-supplier-delivery-reminder-http.test.ts)验证权限、拆单、重复提醒和写后复核。[供应商页面](../test/supplier-order-filters-frontend.test.ts)验证提醒标记和筛选。通知计数排除已发货单，不发送外部消息。

## 第一百二十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 121 | `c5d09dd1` | 1 | 222 | [供应商自用发票处理](supplier-api-remaining-evidence.md#本店发票处理)按申请 ID 核验本店商品和净额，记录开票状态、票号、备注及操作回执。 |

[合成请求](../test/supplier-invoice-process-http.test.ts)验证授权、拆单归属、历史保护和重放。原 ID 单独提交仍关闭。未连接外部税务服务。

## 第一百二十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 120 | `34a6d206` | 2 | 223 | [平台自营与代管供应商售后审批](admin-pending-fulfillment-evidence.md#按售后申请提交审批)按申请主键接入两条 PUT，核对表单版本、验收与操作回执。 |

[合成订单测试](../test/admin-legacy-refund-decision-http.test.ts)覆盖退货审批、余额结算、回执失败回滚和模拟支付失联。重复提交只恢复原回执。旧 POST 仍为 410，无操作号的旧表单不能直接提交。未连接真实支付服务。

## 第一百一十九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 119 | `3731fc3b` | 1 | 225 | [商品采集接口配置](admin-legacy-product-copy-config.md)读取平台接口选择，99Api 密钥只返回是否已填。 |

[合成请求](../test/admin-legacy-product-copy-config-http.test.ts)对照旧调用和安装元数据验证配置分支、平台范围和授权。没有发起商品采集、验证密钥或导入数据，对应三项 POST 保留待补。

## 第一百一十八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 118 | `cd794077` | 1 | 226 | [企微渠道关联客户](admin-legacy-work-history.md#渠道关联客户)核对导入企业、接待成员及逐条跟进关系后按客户去重。 |

[合成请求](../test/admin-legacy-work-channel-clients-http.test.ts)从渠道目录获取编号，覆盖重复跟进、跨企业拒绝、撤权和来源切换。这里读取导入历史，无法以此证明当前渠道生效或授权发送。缺旧完整响应样本，字段与分页按历史目录约定。

## 第一百一十七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 117 | `f6593b47` | 1 | 227 | [短信模板申请表](admin-legacy-notification-catalog.md#短信模板申请表)还原名称、正文提示和三类单选项。 |

[合成请求](../test/admin-legacy-notification-http.test.ts)依据旧 `tempCreateApi()` 和 `ServeServices` 核对无参读取、独立授权及撤权。表单中的提交地址不代表已接入服务商申请，`POST /adminapi/notify/sms/temp` 仍待补。

## 第一百一十六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 116 | `947c39f9` | 2 | 228 | [商家寄件业务类型与询价](admin-legacy-merchant-shipment.md)按独立权限读取一号通目录和运费预估。 |

桌面端 `orderBusinessApi` 和 `orderPriceApi` 分别使用专用目录和五字段询价。预估不修改订单金额，不创建寄件或打印任务。签入的 SDK、旧请求与[模拟响应测试](../test/admin-legacy-merchant-shipment-http.test.ts)可复核。未取得真实上游成功回包样本。

## 第一百一十五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 115 | `ee15dbc6` | 2 | 230 | [平台确认收货](admin-legacy-order-receipt.md)含自营和代管供应商快递，按各自权限核验付款与履约。 |

使用订单详情的只读确认版本。结算和审计在同一事务完成，按请求号核对原结果。混合付款只确认选中的履约子单。保留未结清支付事件、退款和委派冲突的拒绝边界。见[合成 HTTP 测试](../test/admin-legacy-order-receipt-http.test.ts)。

## 第一百一十四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 114 | `23799f76` | 2 | 232 | [本店付款顾客](supplier-api-remaining-evidence.md#本店付款顾客)资料及摘要，按本店履约单核对付款流水和交易。 |

供应商子账号同时需要顾客、订单和财务读取权限。摘要按付款主单去重，详情金额只累计本店原始实付。跨店拆单、凭据失配、失效账号和旧数字菜单见[合成测试](../test/supplier-customer-legacy-http.test.ts)。访问和推广关系仍缺本店归属证明。

## 第一百一十三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 113 | `b269bf30` | 5 | 234 | [平台删除已取消订单](admin-legacy-order-deletion.md)含自营单条和两条批量入口、平台代管供应商单条和批量入口。 |

只修改已取消、未支付、未拆分、凭据完整的独立订单的平台删除标志。自营与代管分权，按原版本整批提交。保留原单、明细和取消历史，不重复执行买家取消。供应商自用的两个删除动作仍单列待核对。

## 第一百一十二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 112 | `a369f0f5` | 2 | 239 | [设置与还原默认组件](admin-legacy-diy-save.md#设置和还原默认组件)只在同一普通页面内复制组件字节。默认布局引用的微页也受删除保护。 |

两项 GET 都是写操作。须确认具体动作和页面、提交原版本和请求键，并具备相应的独立权限。只接受现行组件数组，保留其他页面字段和专用模板限制。

## 第一百一十一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 111 | `e890e7a8` | 1 | 241 | [保存和修改普通装修页](admin-legacy-diy-save.md)支持无 ID 新建、指定 ID 修改、版本冲突及同键重试。 |

`POST /adminapi/diy/save/[:id]` 的两种请求共用一个旧入口，均核对平台身份和独立权限。采用现行编辑器的字段校验，增加请求键和修改版本要求。未开放首页启用、专用模板或删除标记写入。

## 第一百一十批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 110 | `0d5338e3` | 1 | 242 | [普通装修页删除](admin-legacy-diy-rename.md#普通页面删除)核对平台权限、目录版本和微页引用，软删后不再按 ID 返回已删页面或版本。 |

删除需独立权限和版本确认。站内组件与页面链接检查不覆盖站外书签和已经缓存的页面。保留真实缺失编号的默认页回退及未删除的停用页读取。

## 第一百零九批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 109 | `623671b8` | 1 | 243 | [欢迎语详情](admin-legacy-work-history.md#欢迎语详情)核验当前企业配置、平台权限、所有权回执与版本，保留 HOLD。 |

`adminSupportingReads` 中的上下文和本人操作预留查询只服务于 TS 编辑器，不计入旧路由新增。已用隔离 SQL 替身验证读端协议，未验证托管 PG16 身份和所有权函数，未开放外部写入。

## 第一百零八批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 108 | `61b53550` | 1 | 244 | [商品标签分组详情](admin-product-label-catalog-20261013.md#商品标签分组详情)按平台分组编号读取带标签和预览的完整目录行。 |

旧路由明确标注详情，未确认加密基类的原响应。独立详情权限不从数字菜单推导。已核对原建组、编辑、删除和读取权限，保留用户标签权限单独访问时的拒绝行为。

## 第一百零七批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 107 | `62ac259b` | 1 | 245 | [商品快速编辑排序](admin-legacy-product-selection-20261211.md#商品快速编辑排序)核对自营商品当前排序和创建时间，只更新排序并保留可校验的操作记录。 |

旧动作的完整字段范围未确认，仅支持目录中可核对的排序。其他商品字段不开放。首次提交比较当前值，重发另校验写后行版本。隔离库验证读取顺序、并发、撤权、重发和回滚。

## 第一百零六批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 106 | `7228d988` | 1 | 246 | [平台商品分类快捷编辑](admin-product-category-catalog-20261013.md#platform-category-quick-edit)按全目录版本修改名称或排序，保持层级和显隐不变。 |

未取得继承方法的原始正文。参考供应商同名动作和平台分类编辑器，限制字段、权限及目标范围，保留旧菜单 175 的拒绝规则。

## 第一百零五批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 105 | `20c00e65` | 1 | 247 | [使用 DIY 模板](admin-legacy-diy-home.md)核对当前首页和目标的版本并在一个事务内切换，拒绝多首页冲突。 |

原文标注使用模板，兼容入口要求显式启用和独立授权。隔离库覆盖首页、V2 与导航读取，以及旧请求重发、切回、权限变更和触发器回滚。未改变其他编辑入口的启停规则。

## 第一百零四批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 104 | `be1cc8f7` | 2 | 248 | [小程序和公众号模板删除](admin-legacy-wechat-template-writes.md#删除本地停用模板)复核停用状态、版本、通知引用和渠道权限。 |

旧路由声明删除，未取得原始请求样本。调用者需回传 If-Match 和 Idempotency-Key。可选数据库权限另审，不修改默认授权。未调用微信或变更历史投递。12 个文件 139 项通过。补充隔离角色授权和历史分组还原后，来源与删除 86 项、App 定向 5 项、路由原文及授权 3 项通过。90 个变更文件类型检查无诊断。

## 第一百零三批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 103 | `2f023348` | 1 | 250 | [添加用户](admin-legacy-user-create.md#独立建档表单)按 save_info 单独签发表单与回执，共用手机号建档事务。 |

旧路由第 2197 行确认添加用户用途。target=save_info 是兼容调用约定，未取得旧提交样本。建档、附件、外部目录及来源联合回归 7 个文件、121 项通过，82 个变更文件类型检查无诊断。

## 第一百零二批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 102 | `04ad4e91` | 1 | 251 | [图片分类移动表单](admin-legacy-directory-contract.md#移动图片分类表单)按选中图片和平台目录构建，使用已有 PUT 提交。 |

路由原文第 664 行明确为表单。兼容查询采用现有提交字段，旧表单完整样本未取得。8 个文件、141 项通过，路由原文与清单 2 项复跑通过，79 个变更文件类型检查无诊断。

## 第一百零一批的实际变更

| 批次 | 本地代码提交 | 新增 | 剩余 | 实际变更 |
| --- | --- | ---: | ---: | --- |
| 101 | `894f6fb7` | 2 | 252 | [外部接口目录](admin-legacy-out-read.md#维护外部接口目录)新增、编辑、软删除，现代账号在写入事务内复核授权编号。 |

目录、权限、账号和来源回归 15 个文件、203 项通过，随后补齐同一历史分组中商品和微信付款身份的旧版本校验，来源专测 70 项及 App 定向检查 4 项通过，76 个变更文件类型检查无诊断。新增约定路径编号 0，编辑和删除要求强版本。尚缺旧表单完整请求及原生 PG16 并发验收。

## 第九十一至一百批的实际变更

| 批次 | 本地提交 | 新增 | 余项 | 范围与验证 |
| --- | --- | ---: | ---: | --- |
| 91 | `12000059` | 1 | 268 | [自营订单打印](admin-pending-fulfillment-evidence.md#自营订单确认打印)需要明确选择设备并确认请求。[专项测试](../test/admin-legacy-order-print-http.test.ts)核对幂等、授权、回滚及队列消费。 |
| 92 | `3ddb33ae` | 1 | 267 | [供应商确认打印](supplier-api-remaining-evidence.md#供应商确认打印)只允许本人所属供应商的设备和履约单。[专项测试](../test/supplier-receipt-legacy-http.test.ts)核验子单商品、任务归属与重复消费。 |
| 93 | `b401aa7d` | 1 | 266 | [代管打印](admin-pending-fulfillment-evidence.md#平台代管供应商订单打印)确认订单所属供应商并使用平台打印机。[专项测试](../test/admin-supplier-order-print-http.test.ts)覆盖独立权限、设备隔离、归属变化及撤权。 |
| 94 | `d32e57f9` | 2 | 264 | [自营与代管面单](admin-legacy-waybill-read.md#已签发电子面单)校验发货单、商品和签发记录。[后台测试](../test/admin-issued-waybill-http.test.ts)覆盖订单号冲突、包裹归属和不安全链接。 |
| 95 | `22bb62f4` | 1 | 263 | [供应商自用面单](supplier-api-remaining-evidence.md#本店已签发面单)限当前登录供应商。[供应商测试](../test/supplier-issued-waybill-http.test.ts)覆盖撤权、跨店隔离和只读快照。 |
| 96 | `15adb508` | 1 | 262 | [登录页展示](admin-pending-common-evidence.md#登录页展示)允许匿名读取五项品牌字段。无登录动作。[回归](../test/admin-login-branding-http.test.ts)覆盖门店隔离、素材签名及参数拒绝。 |
| 97 | `7dc31bd1` | 1 | 261 | [客户群每日统计](admin-legacy-work-history.md#每日统计快照)按历史快照分页，独立审计可选读取权限。 |
| 98 | `4fdb18d0` | 4 | 257 | [客户群发与客户群群发明细](admin-legacy-work-template-history.md#员工任务和收件记录)区分发送任务和投递结果，重复关系不放大计数。 |
| 99 | `cacc684d` | 2 | 255 | [数据组编辑](admin-legacy-group-catalog.md#编辑数据组名称和简介)使用带版本的表单和事务保存名称与简介，保留原始字段结构及存量值。 |
| 100 | `bb7da48c` | 1 | 254 | [外部接口显示名](admin-legacy-out-read.md#修改外部接口显示名)按授权与目录版本更新，保留原有账号规则及接口路径。 |

接口改名、原有外部账号和目录、数据组、权限及来源回归 16 个文件、190 项通过，另有 App 来源定向测试 3 项通过，72 个变更文件类型检查无诊断。未取得旧编辑请求完整样本，未对目标 PG16 改权或进行正式验收。

数据组、权限和来源联合回归 13 个文件、167 项通过，另有 App 来源定向测试 3 项通过，68 个变更文件类型检查无诊断。限制列授权已用合成库验证，未取得完整旧编辑页响应，也未在目标 PG16 授权或验收。

群发明细、权限与来源联合回归 15 个文件、168 项通过，另有 App 历史来源定向测试 3 项通过，61 个变更文件类型检查无诊断。已验证跨企业拒绝、受限角色读权限的授予和撤回。逐字段旧响应及目标 PG16 授权验收尚缺。

每日统计、权限、历史来源和后台路由联合回归 12 个文件、153 项通过。隔离合成库已检查授权前后和撤权行为。未取得逐字段旧响应，实际启用还需单独授权及目标 PG16 验收。

登录展示、来源和原有后台鉴权联合回归 7 个文件、95 项通过。首次测试误把未注册的写方法当成 HTTP 404，按既有后台兜底修正为 HTTP 200 和业务状态 501，并逐项核对空数据及消息。未修改兜底处理。

后台面单及来源校验 6 个文件、91 项通过。加入供应商后联合回归 10 个文件、113 项通过。三条读取只返回核验过的现有面单链接和任务、发货单标识，未取得旧 PHP 响应样本，未请求外部服务或发起打印。后续增加发货事务回执及拆分明细校验，修复错单回执和空拆单明细仍返回成功的问题。相同范围复测 116 项通过，余项计数不变。

供应商自用、平台代管及自营打印与配货、权限、来源还原联合回归 11 个文件、120 项通过。第八十六至九十三批变更涉及的 38 个 TypeScript 文件未发现类型诊断。队列与设备外发均使用合成夹具，未触发实际打印。

打印及来源校验 6 个文件、92 项通过。首轮未登录请求在检查登录前返回参数错误，已修正顺序。合成设备补上必需的打印联数。队列按普通运行角色使用只读快照，模拟服务验证重复消费只出单一次，现代 POST 事件键和操作权限保持原状。

## 第八十一至九十批的实际变更

| 批次 | 本地提交 | 新增 | 余项 | 范围与验证 |
| --- | --- | ---: | ---: | --- |
| 81 | `cbbdf839` | 1 | 287 | [平台代处理供应商发票](admin-supplier-finance-legacy.md#平台代处理发票)按申请、履约单、主单、供应商和商品绑定版本。[专项测试](../test/admin-supplier-invoice-process-http.test.ts)发现主单变更后旧版本未失效，明确相关子查询的外层父单列后复验通过。 |
| 82 | `e50791bb` | 1 | 286 | [平台客服软删除](admin-wechat-kefu-legacy-evidence.md#已停用账号软删除)仅限已停用、离线且无接待等关联的记录。[专项测试](../test/admin-legacy-service-delete-http.test.ts)覆盖关联漂移、撤权和回滚。 |
| 83 | `7d3d3328` | 2 | 284 | [分销返佣设置](admin-legacy-brokerage-rates.md)只开放总平台返佣子页的两个基础百分比。[专项测试](../test/admin-legacy-brokerage-rates-http.test.ts)核验等级上浮、缓存清理重试、混用新旧值的上限和审计回滚。 |
| 84 | `50563aae` | 1 | 283 | [短视频审核通过](admin-legacy-short-video.md#隐藏视频审核通过)要求专用预览和显式确认。[专项测试](../test/admin-legacy-video-review-http.test.ts)核验素材替换、权限撤销、审核后保持隐藏和回滚。 |
| 85 | `374e72ab` | 2 | 281 | [赠送分销等级](admin-legacy-agent-level-gift.md)只允许单个推广员升至更高等级。[专项测试](../test/admin-legacy-agent-level-gift-http.test.ts)覆盖任务保留、升级算法、同版本竞争和审计回滚。 |
| 86 | `161a5cf0` | 2 | 279 | [添加平台客服](admin-wechat-kefu-legacy-evidence.md#添加表单和账号创建)核验用户、登录账号和接待历史。[专项测试](../test/admin-legacy-service-create-http.test.ts)覆盖账号唯一性、凭据、授权及回滚。 |
| 87 | `caa7a975` | 3 | 276 | [推广码](admin-pending-growth-evidence.md#推广员已发布的渠道推广码)只查本人已发布的公众号、小程序及 H5 图片。[专项测试](../test/admin-legacy-promoter-code-http.test.ts)核验实际签名图片与落地场景。 |
| 88 | `436047a3` | 1 | 275 | [取消指定推广资格](admin-pending-growth-evidence.md#取消指定推广资格)限未开展推广的独立账号。[专项测试](../test/admin-legacy-promoter-revoke-http.test.ts)覆盖资格、历史和审计。 |
| 89 | `00dc3ad7` | 2 | 273 | [推广员上级关系](admin-pending-growth-evidence.md#上级关系变更)在锁内核验祖先链、更新人数并保留历史。[专项测试](../test/admin-legacy-promoter-relation-http.test.ts)覆盖换绑和解除。 |
| 90 | `e5b91aec` | 4 | 269 | [管理员回复和平台示例](admin-legacy-short-video.md#管理员回复和平台示例)在公开评论中保留平台身份。[专项测试](../test/admin-legacy-video-comment-http.test.ts)覆盖商城展示、审计来源、编辑计数和回滚。 |

第八十九批专项和来源校验 103 项通过，第九十批 114 项通过。收紧异常状态码后两批联合回归 15 个文件、166 项通过。

客服及来源验证 94 项通过，补充访客编号保护后客服专项 18 项通过。推广码与来源验证 131 项通过，含个人小程序码的 SQL 账号切换和旧缓存隔离。原测试只替换已停用的缓存项，在第八十六批提交单独复现了预期 400 实际 200。第八十七批改用 SQL 账号切换验证原有的 400、无外发和无发布断言。第八十八批的推广员及来源验证 125 项通过。至第八十七批，续作改动的 529 个 TypeScript 文件没有诊断。第八十八批完成后复核三批合计 16 个变更文件，没有诊断。

第八十五批首轮 140 项通过。补上与自动升级共用的用户锁和同版本竞争测试后，赠送与自动升级 25 项通过。从续作起点起的 525 个 TypeScript 文件未报告诊断，新增竞争用例后再查第八十一批以来的 24 个变更文件仍为零。合并五批专项、充值查询、拼团建库及路由来源核验共 11 个文件，151 项通过。未连接原生或托管数据库。

发票相关 100 项、客服相关 90 项通过。返佣及积分设置等回归 112 项通过，依赖原生 PostgreSQL 的 10 项跳过。补测两个缓存键交替更新后返佣专项 14 项通过。短视频及相关回归 134 项通过。按仓库 TypeScript 选项检查本轮以来变动的 522 个源文件和测试文件，诊断为零。 各批包含相同的路由、来源和台账测试，统计不累加。只使用本地合成资料，无远端 CI、支付、推送或部署。

## 第七十三至八十批的实际变更

| 批次 | 本地提交 | 新增 | 余项 | 范围与验证 |
| --- | --- | ---: | ---: | --- |
| 73 | `7e9b86e7` | 6 | 296 | [个人中心菜单](admin-group-history.md)的创建和编辑表单、新增、修改、显隐与删除。同步核对菜单组和个人中心模板，保护商家入口。[合成写入测试](../test/admin-user-menu-group-http.test.ts)覆盖版本、重放、撤权和事务回滚。 |
| 74 | `39abe47a` | 1 | 295 | [平台代查配送员](admin-pending-fulfillment-evidence.md)只允许选一个供应商，按归属和人员状态过滤，复用供应商端的字段和分页。[合成测试](../test/admin-supplier-delivery-list-http.test.ts)核对联系人隔离、权限与空目录。 |
| 75 | `dec981d9` | 2 | 293 | [自营与供应商售后审批表单](admin-pending-fulfillment-evidence.md#按售后申请核对审批表单)只读。按申请主键校验订单、商品预占、金额、阶段和归属。[合成测试](../test/admin-legacy-refund-review-http.test.ts)检查验收未勾选、原 POST 停用和无业务写入。 |
| 76 | `81de68dd` | 1 | 292 | [平台版权展示](admin-pending-integration-evidence.md)仅投影四个可展示的配置值。[合成测试](../test/admin-copyright-settings-http.test.ts)核验原路由用途、平台配置优先级与危险值过滤。 |
| 77 | `1640ac66` | 1 | 291 | [提货点导出](admin-remaining-export-evidence.md#第七十七批提货点导出)按状态和关键字查询。[合成测试](../test/admin-pickup-store-export-http.test.ts)验证公式转义、独立授权和完整结果上限。 |
| 78 | `7260828e` | 1 | 290 | [普通会员等级详情](admin-ordinary-level-task-evidence.md)按定义主键读取。[合成测试](../test/admin-legacy-level-detail-http.test.ts)核验隐藏、删除、跨商户、图片预览和权限。 |
| 79 | `f7594340` | 1 | 289 | [微信用户导出](admin-remaining-export-evidence.md#第七十九批微信用户导出)限定已关联的公众号记录。[合成测试](../test/admin-wechat-user-export-http.test.ts)覆盖数据最小化、同 UID 多行与完整结果上限。 |
| 80 | `7c685cfb` | 1 | 288 | [装修推荐选品](admin-legacy-diy-selectors.md#第八十批推荐商品选品)按五类标志过滤平台商品，返回目录价。[合成测试](../test/admin-legacy-diy-selector-http.test.ts)核对分类、计数、搜索、权限与素材。 |

第七十三批菜单与来源回归 39 个文件、869 项通过。第七十四批配送员与面单 98 项、第七十五批售后 201 项、第七十六批版权与相邻权限 160 项、第七十七批提货点导出 119 项、第七十八批普通等级与相关回归 219 项均通过。第七十九批首轮把导出前的零时间短横线当成清单值，修正新增测试以同时断言原始值及表格防护后的值，专项复测 23 项通过。第八十批合并定向回归 19 个文件、209 项通过，含微信用户导出、拼团建库前置检查及 ERP 路由清点。相对续作起点检查 513 个变更 TypeScript 文件，诊断为零。各批存在重叠，未相加。未运行托管 PG16 或完整 App 历史套件。

配送员查询要求显式指定供应商，售后申请表单需要绑定管理员身份的请求头与现行决策协议。两项均缺旧页面完整响应，旧调用方可能需要适配。第七十三批没有将已知空动作 `GET /adminapi/setting/usermenu_data/:id` 计入新增。第七十五批保留旧退款 PUT 缺项，不依据只读表单认定原操作已经执行。

[签入后台路由正文](../audit/bargain-records-source-binding-20261027.json#L5)还补充了以下待补项的用途。此次仅更新证据，不计为可执行。

| 原始行 | 已确认的用途 | 仍需核对 |
| --- | --- | --- |
| 1174 | `video/comment/get_reply/:id` 查看管理员的回复 | 第九十批按平台标识及创建审计核实管理员回复。仍拒绝无法确认来源的历史回复。 |
| 1334、2483 和 1434、2513 | `order/print/:id` 打印订单，`order/order_dump/:order_id` 打印电子面单，两组分别涵盖自营和平台代管供应商 | 第九十一批接入自营普通订单的确认打印。第九十三批补平台代管供应商订单的小票打印。第九十四批接入按实际发货单读取已签发面单。 |
| 2356、2558 | `refund/agree/:order_id` 同意申请进入等待退货阶段 | 尚未证实参数为商品单号或售后单号，缺少原操作确认和恢复证据。第七十五批的只读表单没有使该 GET 成为可执行审批。 |

## 第六十五至七十二批的实际变更

本段从迁移分支 `c3f25191` 的 340 条待补开始统计。新增平台后台 33 条、供应商 3 条、商城 2 条。部分实现来自本地另一工作树的 `4e599caa`，分销海报参考该工作树未提交的 TS 改动。计数仅相对本迁移分支，未合并、修改或发布主分支。保留原扫描规则和退役、不可用分类。

| 批次 | 本地提交 | 新增 | 待补 | 实现与约束 |
| --- | --- | ---: | ---: | --- |
| 65 | `7e157c40` | 1 | 339 | [商品卡密空模板](admin-remaining-export-evidence.md)，提供规定的两列及文件名，不导出现有卡密。 |
| 66 | `5a2bc2a4` | 15 | 324 | [四组目录、表头及订单图片维护](admin-group-history.md)，另有[客户群统计](admin-legacy-work-history.md)，按加入时间归组。 |
| 67 | `b0166fd0` | 6 | 318 | [分销海报](admin-group-history.md)，验证商城覆盖设置、备用图片及事务末尾素材归属，修复移入测试的多余括号。 |
| 68 | `292e80f5` | 3 | 315 | [自营和供应商退款报价](admin-legacy-refund-form.md)只核算未退金额，不发起支付。[企微客户数](admin-legacy-work-client-count.md)按当前企业与员工范围去重。原表单和 POST 完整格式仍缺证据。 |
| 69 | `3977f84e` | 2 | 313 | [平台两种订单的面单模板](admin-legacy-waybill-read.md)，分别验证 expr、express 两种响应层级。 |
| 70 | `0bcd5bdd`、`54e8fd8b` | 6 | 307 | [旧秒杀组](admin-group-history.md)，限制重叠与跨日，保留现行活动排期。补充表单请求号类型及重放检查。 |
| 71 | `e1cd4f9b` | 3 | 304 | [供应商配送员、面单目录、分类快捷编辑](supplier-api-remaining-evidence.md)，数字菜单不派生管理权，分类事务复核整棵树。 |
| 72 | `74ba613c` | 2 | 302 | [商城图片转换与批量领券](cart-computation-contract-20261013.md#consumer-routes-added-in-batch-72)，只读已授权资源，按用户在一个事务内领取普通券。 |

截至第七十二批，剩余商城两项涉及账号来源切换、注销及资产清理。分类快捷编辑、供应商 expr 模板和商城批量领券采用文档所列替代合同，缺少旧调用端完整载荷。对原合同一致性的判断与处理器可执行数分开记录。第 68 批的原生 PostgreSQL 报价用例因未指定独立测试库而跳过。局部回归不替代全仓或托管 PG16 验证。


## 第六十二至六十四批的实际变更

从 `36040b82` 的 344 条继续。三批新增平台后台 3 条 GET 和 1 条 PUT，逐条以操作及完整路径计数。

| 批次 | 本地提交 | 新增 | 待补 | 范围 |
| --- | --- | ---: | ---: | --- |
| 62 | `7fc30ee2` | 1 | 343 | [微信会员卡配置](admin-wechat-content-legacy-contract.md#会员卡配置读取)。未删除卡配置按添加时间倒序，隐藏远端标识，只有单项时提供详情。 |
| 63 | `f09c0c38` | 2 | 341 | [菜单搜索和待办提醒](admin-legacy-header.md#本人菜单搜索与待办提醒)。按本人实际可见树提供扁平搜索项，四类提醒逐项核权并指向当前页面。 |
| 64 | `c440491d` | 1 | 340 | [平台客服账号停用](admin-wechat-kefu-legacy-evidence.md#离线客服账号停用)。限没有会话记录和有效访客的离线人员，按专用版本停用，保留其它账号状态。 |

截至第六十四批，按第九批的分组，平台后台剩余 305 条，系统及外部服务 139、用户和营销 49、履约 60、公共组 33、其他 24。另有商城 4、供应商 23 和 ERP 8 条。第 47 至 64 批相对 `b8eb3ff3` 合计新增 27 条，平台后台 24、供应商 3，按方法为 16 条 GET、7 条 POST、3 条 PUT 和 1 条 DELETE。微信会员卡保存、客服重新启用和登录前展示仍有独立证据要求。

## 第五十八至六十一批的实际变更

从 `47f9ded8` 的 348 条继续。四批新增 3 条 GET 和 1 条 POST，均有合成 HTTP 和授权检查。

| 批次 | 本地提交 | 新增 | 待补 | 范围 |
| --- | --- | ---: | ---: | --- |
| 58 | `89ff5dc1` | 1 | 347 | [普通订单导出](admin-remaining-export-evidence.md#自营普通订单精确导出)。按明确名单核对自营归属和商品明细，整批通过才返回。 |
| 59 | `c2eceed5` | 1 | 346 | [快递发货历史](admin-remaining-export-evidence.md#平台批量快递发货历史)。只接受平台终态任务 7/3、8/4，拒绝同号碰撞和委派订单。 |
| 60 | `b99c6c89` | 1 | 345 | [供应商版权展示](supplier-api-remaining-evidence.md#登录后的平台版权展示)。保持登录校验，仅读取平台三项配置。 |
| 61 | `d452da3d` | 1 | 344 | [永久渠道码文字](admin-wechat-qrcode-legacy-contract.md#保存永久渠道码的文字)。按编辑详情返回的本人版本保存名称和纯文字，保留渠道归属、时效和统计。 |

按第九批的分组，平台后台剩余 309 条，系统及外部服务 141、用户和营销 49、履约 60、公共组 35、其他 24。另有商城 4、供应商 23 和 ERP 8 条。两种导出都不授权跨主体读取或虚拟发货内容。渠道码创建、缺图生成及消息素材更换仍不在本次保存范围内。

## 第四十七至五十七批的实际变更

从 `b8eb3ff3` 的 367 条继续。十一批新增 17 条平台后台和 2 条供应商自用接口。按方法为 10 条 GET、6 条 POST、2 条 PUT 和 1 条 DELETE。

| 批次 | 本地提交 | 新增 | 待补 | 范围 |
| --- | --- | ---: | ---: | --- |
| 47 | `adae12ac` | 2 | 365 | [供应商拒绝订单售后](supplier-api-remaining-evidence.md#供应商按订单拒绝售后)。按订单归属核对预占和回执。 |
| 48 | `cbf26b88` | 2 | 363 | [平台代查供应商面单](admin-legacy-waybill-read.md#平台代查供应商面单)。单一主体，调用前后复核身份和授权。 |
| 49 | `4d477739` | 2 | 361 | [积分抵扣设置](admin-finance-and-point-form-evidence.md#第四十九批的积分抵扣表单)。限定分类 11 和结算使用的五个键。 |
| 50 | `a6e22cb1` | 2 | 359 | [平台编辑供应商未付订单](admin-pending-fulfillment-evidence.md#第五十批补充平台修改供应商未付订单)。六个字段，独立权限、包裹归属及版本。 |
| 51 | `0e06e39c` | 2 | 357 | [运营图组创建](admin-legacy-group-catalog.md#创建运营图片组定义)。只补缺失组，拒绝接管孤立记录。 |
| 52 | `c8c219fc` | 2 | 355 | [短视频强制下架与软删除](admin-legacy-short-video.md#强制下架与软删除)。独立确认，保留历史和附件。 |
| 53 | `962b24aa` | 1 | 354 | [视频描述与排序](admin-legacy-short-video.md#保存已有视频的描述与排序)。限已审核、展示中且无跨主体关联的视频。 |
| 54 | `79442e45` | 2 | 352 | [站点文字建档](admin-legacy-config-class-reads.md#补建站点名称与备案号)。站点名称、备案号仅缺失时创建。 |
| 55 | `3c61f849` | 1 | 351 | [站点基本表单](admin-legacy-config-class-reads.md#站点基本设置表单)。已有共享 POST 隔离六类请求，只计新增的 GET。 |
| 56 | `87c439ba` | 1 | 350 | [同城配送表单](admin-legacy-config-class-reads.md#同城配送动态表单)。保留五个静态类型，动态分支按 city_deliver 读取，凭据不回显。 |
| 57 | `d9783e8c` | 2 | 348 | [单根折扣与满减满折](admin-promotions-legacy-contract.md#保存单根折扣与满减满折)。限定类型 1、2 和 3，验证新旧编辑器回执与下单报价。 |

按第九批的分组，平台后台剩余 312 条，系统及外部服务 142、用户和营销 49、履约 60、公共组 35、其他 26。另有商城 4、供应商 24 和 ERP 8 条。计数按入口，限定字段或类型的接口仍需调用方遵循各自的版本、授权和请求约定。

## 第四十三至四十六批的实际变更

| 批次 | 路由提交 | 新增 | 待补 | 范围 |
| --- | --- | ---: | ---: | --- |
| 43 | `b36448c6` | 4 | 373 | [站点展示字段](admin-legacy-config-class-reads.md#站点展示字段目录及排序)。限制在平台系统分类 26 的八个字段，列表、编辑表单、排序及显隐不返回配置值。 |
| 44 | `f7d8e781` | 2 | 371 | [自营手填运单](admin-legacy-order-tracking.md#自营手填快递修订)。按已发货独立实物订单修订快递公司和单号，排除受管任务及已有发货通知。 |
| 45 | `4e58a866` | 2 | 369 | [供应商手填运单](admin-legacy-order-tracking.md#平台修订供应商手填快递)。平台独立授权，逐行核对供应商归属并绑定供应商版本。 |
| 46 | `d58b108c` | 2 | 367 | [平台代审供应商订单](admin-legacy-order-refusal.md#平台拒绝供应商订单售后)。只允许拒绝唯一且已预占的待审申请，核验释放、通知任务与回执。 |

按第九批分组，平台后台剩余 329 条，系统及外部服务 148、用户和营销 56、履约 64、公共组 35、其他 26。另有商城 4、供应商 26 和 ERP 8 条。第四十五、四十六批的供应商路径属于平台后台，不能用来抵扣供应商自己的待补接口。

## 第三十七至四十二批的实际变更

| 批次 | 路由提交 | 新增 | 待补 | 范围 |
| --- | --- | ---: | ---: | --- |
| 37 | `b13d9911` | 4 | 385 | [外部接口账号](admin-legacy-out-read.md)。新增、编辑、启停和删除，限制一次性签发及凭据轮换。 |
| 38 | `0b58513e` | 2 | 383 | [拒绝自营订单售后](admin-legacy-order-refusal.md)。按订单主键定位唯一可处理申请，释放预占，保存通知任务及回执。 |
| 39 | `bc8717f3` | 2 | 381 | [会员时长赠送](admin-legacy-membership-duration.md)。正数天数，须确认计入免费会员领取。 |
| 40 | `b8cc9637` | 1 | 380 | [指定名单赠券](admin-legacy-coupon-grant.md)。核对发行版本、库存、已领记录和每笔用户券。 |
| 41 | `11da6611` | 2 | 378 | [平台普通建档](admin-legacy-user-create.md)。防止占用已有手机号，启用注册赠礼时拒绝代建。 |
| 42 | `9d4e9243` | 1 | 377 | [用户批量操作](admin-user-legacy-assignments.md#按明确名单批量操作)。等级和时长限单人，赠券使用指定名单，分组与平台标签先预览再替换。 |

按第九批分组，平台后台剩余 339 条，系统及外部服务 152、用户和营销 56、履约 70、公共组 35、其他 26。另有商城 4、供应商 26 和 ERP 8 条。上述接口依据旧调用和现有业务服务限定输入。账号编辑、拒绝售后、赠送权益、建档和批量替换均需要客户端提交版本或确认信息。

## 第三十二至三十六批的实际变更

从 `3fa4b963` 的 397 条余项继续，新增 6 个 GET、1 个 POST 和 1 个 DELETE。第三十五批的三类设置共享同一对入口，按方法只计两条。

| 批次 | 提交 | 新增 | 剩余 | 受理范围 |
| --- | --- | ---: | ---: | --- |
| 32 | `c5a30558` | 1 | 396 | [平台短视频评论删除](admin-legacy-short-video.md)。只允许删除已核实归属、没有子回复的评论，软删除和计数同事务提交。 |
| 33 | `b9fd7ba9` | 2 | 394 | [平台面单](admin-legacy-waybill-read.md)。发件默认资料和按快递公司查询模板，读取前后复核授权与配置。 |
| 34 | `7e1261f6` | 2 | 392 | [供应商面单](supplier-api-remaining-evidence.md#供应商自用电子面单)。调用方必须具备登录租户的三项权限，未开放平台代查。 |
| 35 | `fd426f25` | 2 | 390 | [用户设置](admin-legacy-user-settings.md)。注册奖励及协议、显式版本匹配的新人商品替换、普通等级激活、付费会员开关。 |
| 36 | `1239dcf3` | 1 | 389 | [普通装修草稿详情](admin-legacy-diy-selectors.md#普通草稿详情)。只读隐藏且停用的普通页面，完整校验标题、辅助空白和辅助线，拒绝私有素材及未知组件。 |

按第九批分组，平台后台剩余 351 条，系统及外部服务 156、用户和营销 62、履约 72、公共组 35、其他 26。另有商城 4、供应商 26 和 ERP 8 条。专项复核见[地区与数据组定义](admin-city-group-author-evidence.md)、[财务表单和积分](admin-finance-and-point-form-evidence.md)及[普通等级任务](admin-ordinary-level-task-evidence.md)。前端有调用但缺提交语义、权限或数据来源的动作仍在待补集合中。

## 第二十五至三十一批的实际变更

从 `096e2bac` 的 411 条余项继续，新增 12 个 GET、1 个 PUT 和 1 个 POST。下表的提交对应每次接线路由和复核证据的检查点，上一提交含该模块的业务实现与测试。

| 批次 | 提交 | 新增 | 剩余 | 受理范围 |
| --- | --- | ---: | ---: | --- |
| 25 | `44d5ebb8` | 2 | 409 | [短视频推荐和展示](admin-legacy-short-video.md#推荐和展示)。两个 GET 均需明确确认及版本。恢复展示限同一管理员持有的隐藏回执。 |
| 26 | `daa6550d` | 4 | 405 | [微信客服人员管理](admin-wechat-kefu-legacy-evidence.md#平台人员管理)。目录、候选、编辑和改名，不授予客服身份。 |
| 27 | `ec8c5f09` | 2 | 403 | [推广员下级订单和统计](admin-legacy-promoter-directory.md#下级付款订单)。当前关系与付款归属必须匹配，普通平台订单和完整拆单按付款主单计一次，不推算佣金。 |
| 28 | `01498c7f` | 2 | 401 | [扩展资料读写](admin-legacy-user-profile.md#自定义单选资料)。仅用户可见、可选且未绑定业务的单选项，保留其余资料及数值精度。 |
| 29 | `d6469fa4` | 1 | 400 | [按群主选群](admin-legacy-work-template-history.md#按群主选择客户群)。要求企业归属唯一，静态选择器优先于模板编号。不调用发送接口。 |
| 30 | `b79a16c7` | 1 | 399 | [申请审核表单](admin-legacy-division-role-forms.md#代理商申请审核表单)。按事业部和待审状态返回表单。通过和拒绝均用既有 POST 落库。 |
| 31 | `9e983112` | 2 | 397 | [平台图片配置](admin-legacy-presentation-settings.md)。按名查询只允许 pc_logo，缩略图只投影指定尺寸和商城实际使用的中图配置。 |

## 第十七至二十四批的实际变更

从 `95225482` 的 437 条余项继续，新增 21 个 GET、2 个 POST、3 个 PUT。下表的提交是每批接入实际路由、授权和来源证明的检查点。处理器和专项回归按模块单独提交。

| 批次 | 新增 | 余项 | 检查点 | 业务范围 |
| --- | ---: | ---: | --- | --- |
| 十七 | 7 | 430 | `388d63a5` | 商品多类型规格 1、装修选择器和预览 5、自营运单 1。 |
| 十八 | 5 | 425 | `0d101a1d` | 装修页改名 1、普通用户昵称表单与更新 2、会员站内信配置与启停 2。 |
| 十九 | 5 | 420 | `93b6b470` | 推广员名册、下级、两组人数统计和用户当前直属下级。 |
| 二十 | 1 | 419 | `c179e622` | 平台推广员名册导出。 |
| 二十一 | 1 | 418 | `58124acc` | 平台代查供应商单个快递包裹。 |
| 二十二 | 1 | 417 | `62ff2abb` | 优惠券模板新增表单，通用、品类和商品共用一条类型路由。 |
| 二十三 | 2 | 415 | `e93b8bcc` | 普通会员等级赠送表单和事务提交。 |
| 二十四 | 4 | 411 | `adf88edc` | 已公开短视频列表、指定视频详情、一级评论和回复列表。 |

- 商品规格区分普通、秒杀、砍价、拼团和积分。装修选品授权与普通目录查看分离。改名限停用的普通非默认页面，保留原组件内容和外部引用。昵称更新只接受该字段、版本及可选的同一 UID。站内信仅处理八种有实际消费方的会员事件，必须匹配会话版本，不改站外渠道。
- 推广员资格按审核结果，推广关系按当前上级计算。名册与下级的日期锚点分别为注册、建立关系时间。额外授权的五列导出不含佣金或下级身份，超过 1000 条拒绝。第二十七批补充了下级订单和实付统计。
- 自营和供应商包裹使用不同授权，均只读现有运单。核对分配、委派和完整商品集合。无承运商轨迹时明确标识商家运单来源。配置为需外发查询的渠道时返回 503。
- [管理端旧 JS](../audit/bargain-records-source-binding-20261027.json#L20)确认模板类型为 0、1、2。[普通会员赠送](admin-legacy-user-level-grant.md)只允许已激活的普通账号升级至免费永久等级，防止顺带激活、重复取得、降级或影响付费权益。
- 当时的视频读取仅处理无关联主体、已审核、已展示的内容。评论单独授权，校验根评论和所属视频，隐藏用户身份列，正文按规则过滤常见联系方式。封面与 MP4 必须为归属正确的本地附件。没有开放审核、发布及代用户发言。

## 第十四至十六批的实际变更

本次从 `28c2aa27` 继续，按原清单减少 21 条。每项均以真实路由、数据库操作和业务测试核对。缺少旧 PHP 返回样本的地方按签入的调用端和 TS 服务确定兼容范围，分项记录差异。

| 批次 | 新增 | 余项 | 本地核对范围 |
| --- | ---: | ---: | --- |
| 十四 | 14 | 444 | 提现内部备注 2、事业部角色表单 3、积分商品保存与显隐及软删除 3、企微渠道分类与批量归类 6。 |
| 十五 | 5 | 439 | 企微渠道码及自动拉群 2、客户和客户群群发 2、朋友圈投递结果 1，均为导入历史查询。 |
| 十六 | 2 | 437 | 用户来源统计、平台商品活动关联检查。 |

- 提现备注使用管理会话及记录版本签名。来源不明的旧备注拒绝覆盖，不改提现状态、收款资料或钱包。事业部表单和保存端都检查原归属和目标上级，详情不再暴露管理员账号及其他无关字段。
- 积分商品创建复用已验证的单品克隆和请求回执。初始限额为 0，当前兑换端暂不可兑。存量编辑、显隐和删除须回传详情的版本头，未开放价格、库存或 SKU 改写。
- 本地渠道分类维护和历史查看分别有独立授权，均限平台范围。客户及员工的投递归属需要完整可验证，目录已切换、同名多条或不完整时不从旧档案推断。未开启企微远端写入或消息投递。
- 来源表头共用目录过滤条件，逐来源核对计数。商品检测分别返回六类直接关联和同货号 SKU 关联，包含停用记录，不作商品可编辑结论。

按第九批的分组，平台后台剩余 397 条，系统及外部服务 166、用户和营销 92、履约 76、公共组 35、其他 28。仍有商城 4、供应商 28 和 ERP 8 条，已注册但不可用和退役项保持独立。

## 第十至十三批的实际变更

| 批次 | 新增 | 余项 | 本地核对范围 |
| --- | ---: | ---: | --- |
| 十 | 23 | 471 | CMS 5、话术 3、账户调整表单 1、消息模板读取 4、营销表单 3、系统数据组定义读取 3、自营配货 1、订单和售后备注 3。 |
| 十一 | 4 | 467 | 用户分组和标签各 1 个 POST 选择表单，两个消息渠道各 1 个 GET 创建表单。 |
| 十二 | 5 | 462 | 两个渠道各 1 个 POST 新增、1 个 PUT 启停，另有渠道码编辑信息读取 1 项。 |
| 十三 | 4 | 458 | 两个渠道各 1 个 GET 编辑表单和 1 个带版本的 PUT 更新。 |

这四批从 `1997d2cf` 续作，原有 494 条分成 36 条已补和 458 条余项。按第九批表格的相同分组，系统及外部服务组从 187 降到 166，用户和营销组从 106 降到 100，履约组从 80 降到 76，公共组仍有 40 条，其他组从 41 降到 36。平台后台合计 418 条。其余接口域共 40 条，另列于顶部总表。

- 备注仅接受对应主体的内部主键。修改已有备注要核对原值。同值不再写入。自营配货预览排除门店、代管、拆分和已分配主体。实际调用与旧桌面请求缺样的范围见[备注合同](admin-legacy-remarks.md)和[自营配货单](admin-order-picking-sheet.md)。
- 用户标签只展示可用的平台标签，表单和提交分别核验选中用户。账户调整表单不返回当前余额。系统数据组详情不读配置值。CMS、话术、营销和用户表单均用返回规则构造实际提交测试。
- 两个渠道按导入的数值类型识别。启用前检查当前使用者实际读取的数字和语义标识，现代通知保存也参加同一互斥检查。仅保存本地模板，不同步外部系统，不产生投递。后续事件选择可能随本地启停改变。删除、外部同步、下载以及会话票据仍缺业务依据。
- 截至第十三批，代理商和员工表单仍需核实既有角色、目标上级和跨事业部调整范围。第十四批已完成这项复核并接入表单。当时普通等级的旧 read 和 task、商品标签分组详情、推广列表统计均待核。第十九批已按当前关系实现推广员人数统计。

## 未决范围

第九批对第八批末的 465 条平台后台待补记录按业务范围复核。新增只统计有实际处理器和回归的 11 条。下表按首段分组，和机器清单逐条关联的文档存在交叉，数字以路由为准。

| 复核组 | 第八批末 | 新增 | 余项 |
| --- | ---: | ---: | ---: |
| [系统、设置、文件及外部服务](admin-pending-integration-evidence.md) | 191 | 4 | 187 |
| [用户、推广、营销、商品和装修](admin-pending-growth-evidence.md) | 108 | 2 | 106 |
| [履约、供应商、退款、门店和物流](admin-pending-fulfillment-evidence.md) | 83 | 3 | 80 |
| [公共入口、登录、商业授权、直播及部分企微](admin-pending-common-evidence.md) | 42 | 2 | 40 |
| 其他企微 19、导出 7、财务 7、内容 5、队列 3 | 41 | 0 | 41 |

- [签到及配置证据](admin-legacy-sign-day-contract.md)单列六条旧空方法和未确认配置名的别名。第四十九批已接入分类 11 下的五项积分抵扣设置。现行签到奖励不会被天数组的编辑覆盖。
- [导出证据](admin-remaining-export-evidence.md)记录既有导出支持、数据范围和卡密限制。独立导出权无法通过新增路径或数字菜单获取，参见[权限回归](../test/admin-legacy-export-permissions.test.ts)。
- [商城四条路径](cart-computation-contract-20261013.md)分别涉及公开媒体来源、H5 账户切换、注销的完整事务、缺少批量领券目标。没有开放任意地址代理或通过 GET 清空账户。
- [微信客服原有 11 项](admin-wechat-kefu-legacy-evidence.md)，第二十六批接入人员目录、候选、编辑表单及改名，第六十四批接入离线账号停用，第八十二批支持未接待客户的已停用账号软删除，仍余 5 项，含私聊及代登录。现有管理员身份不能代替客服。二维码的原始回复内容与生成、凭据签发、任意地址推送仍需各自授权合同。
- point_record 及备注未证明等价于已有积分日志。促销按单根折扣和满减满折分别保存，满送的旧保存入口仍缺调用证据。用户推广列表不能凭单一 spread_uid 推断关系历史或层级。
- 平台代查和供应商自用的发票读取都已接入。第八十一批支持平台记录供应商订单的发票处理结果，供应商自用写入仍缺签发权限及防重合同。后台筛选条件不能替代供应商的租户身份。
- [短视频管理与分销报表](admin-video-agent-legacy-evidence.md)原有 21 项。第十九和二十四批各接入 4 项，第二十五和二十七批各接入 2 项。第三十二批接入删除无子回复的评论。第五十二和第五十三批已接入下架、软删除及描述排序编辑。第八十四批支持隐藏、无关联的平台短视频审核通过。第九十批对余下 4 条评论操作引入平台标识及创建审计。提现收款资料编辑、未核实的通知和存储配置写入、商品标签分类详情仍需相应的状态和权限证据。
- PHP 的定时和队列执行器在现行系统中没有相同执行语义。已接入[商品自动上下架开关](admin-pending-integration-evidence.md#商品自动上下架开关)、[商品任务保存与修改](admin-pending-integration-evidence.md#新增和编辑商品上下架任务)、关闭任务删除和异常队列清理。[手动发货任务重试](admin-pending-integration-evidence.md#手动发货任务重试)已按第 7、9、10 类接入。第 8 类支持[电子面单重试和签发前停止](admin-pending-integration-evidence.md#电子面单重试和停止)。第 1 至 6 类的缓存任务未恢复执行，停止也不作用于没有本地关联的历史任务。[ERP 八项](admin-pending-common-evidence.md)在静态脚本中没有配置 TS 文件，实际应用已挂载。三项授权与一项库存处理已有服务，三项订单或售后回调尚待业务映射，商品导入返回 503。[库存事务](../src/services/erp/ErpStockService.ts)已修复 SQL 结果附加属性导致的最终复核失败，[运行时测试](../test/legacy-erp-runtime-inventory.test.ts)覆盖库存提交、冲突、重放与三类待核回执。表中按原静态口径保留全部八条，不计为本轮新增。
- 待补记录也可能有部分现代实现。仍需逐个确认旧调用协议与授权或补齐事务效果，未以证据不足作为退役理由。

## 验证范围

核对第 336 号公开报告后，原待补集合减去新增集合与当前余项逐条相等。未补项的方法、路径、目标和原始来源不变。严格前端扫描为 `scripts/admin-frontend-api-audit.ts --strict`，静态扫描为 `scripts/route-parity-audit.ts`，两者均在没有旧 PHP 根目录的条件下执行。

第十至十三批只在已有实际入口处替换原先的缺席断言。CMS、话术和营销的托管用例改验静态表单优先、授权与无写入。已落地的优惠券启停用例改验带凭证但未确认返回 400、空数据和禁止缓存。渠道信息和消息模板用例另验跨域与越权拒绝。其余未接入操作保留原检查。托管身份限制没有变化，本地没有运行托管 PG16。

通知管理服务在起点和 App 历史清单之间已有差异。按 Git 字节逐一比对，索引 3458 的原摘要对应 `0cae32bd`。来源测试先还原 `ed9f1272`，再按该文件、索引及提交还原历史原文并复核签入清单，拒绝改写或跨块使用。

第九批的[确认式启停](admin-legacy-offer-status-contract.md)把原先两份相邻测试中的三处未注册或无授权断言改为精确管理权、缺失凭证、未经确认的拒绝和无写入断言。其他未开放动作的断言、旧摘要、静态扫描口径和托管身份约束保留。配置导航先于动态菜单匹配。供应商配货单同时要求专用读权和订单查看权，姓名、电话及备注不随预览返回。

[清单测试](../test/legacy-api-continuation-ledger.test.ts)核对总量、方法、路径、互斥分类和旧清单摘要。[路由运行测试](../test/admin-legacy-live-handlers.test.ts)逐条检查受保护处理器的鉴权中间件和无凭证拒绝结果，另为唯一新增的公开登录展示检查路径、方法和处理器。[Admin 源码还原](../test/legacy-browser-entry-admin-audit.test.ts)保留原有路由及顺序，核对每条新增的处理器、鉴权和来源。[App 字节还原](../test/app-legacy-operations-predecessors.test.ts)按文件复核已签入的原始清单，拒绝截断、替换和跨块输入。Admin 前端严格检查仍有 831 处调用、869 个路径变体，均指向可执行接口。

[合成建库测试](../test/admin-combination-hosted-migrations.test.ts)在隔离库核查建库顺序。原先的错误依次为缺少 p.nickname 和 o.refund_type，建库步骤已补入 [0021 和 0030](../../.github/workflows/worker-seckill-qr-delivery-pg16.yml#L69)。按同一测试建库清单至 0032 的六组新旧读取逐项比对。托管任务身份和 PG16 见证仍保留，未在本机模拟托管身份。

使用共享串行脚本和 Vitest 单 worker。局部测试结果不能替代全仓门禁。此前历史 App 完整运行通过 1340 项，失败 130 项，本轮抽查的 15 个块中有 9 项摘要差异，首个失败文件分别与起点相同。分类 categoryScopes 的页面检查依赖旧 categoryQuery，起点页面已改用 ordinaryCatalogue。额外的供应商商品标签历史校验有 16 项失败，其中 13 项所需日志未签入起点，另三项分别涉及 checkoutPricingLock、.gitattributes 和企业微信前端摘要或字节数，这三个文件均与起点相同。没有修改这些检查的预期。整仓类型检查因内存压力中止，另对变更文件做针对性诊断。

第六批合并复核覆盖 29 个文件、559 项测试，全部通过。对起点以来变更的 215 个 TypeScript 文件按项目配置单独诊断，未发现类型错误。

第七批的源码、路由和清单复核覆盖 29 个文件，561 项通过。快递回归 115 项、导出权限回归 34 项、签到回归 34 项、活动导出回归 40 项和财务导出专项 8 项分别通过。

第八批的来源与路由复核 29 个文件、561 项通过。企业微信及导出权限 87 项、管理导航和权限 44 项、商品导出及目录 54 项、物流公司和答卷相关 35 项、事业部与财务导出 14 项分别通过。各项含交叉回归，不能简单相加。

第九批的来源还原、清单、实际路由、ERP 和拼团夹具复核覆盖 30 个文件，568 项通过。按项目 TypeScript 配置检查本轮变更的 262 个源码、测试及托管测试文件，未发现诊断。隔离库存回调在修复前返回 400，修复后提交一次，重复推送未增加库存流水。

第九批最终业务联测覆盖 16 个文件，156 项通过。范围包括充值、供应商表单与配货单、促销和发券、上传与配置、导航与退出、导出权限以及 ERP。两组统计都包含 ERP 运行时测试，不能直接相加。68 份变更文档中的 616 个本地链接均已核对文件存在。

第十和第十一批各有 30 个来源及路由相关文件，分别通过 570 项。第十二和第十三批加入通知管理服务的原文还原，各通过 571 项。对照第 336 号公开报告，剩余动作的方法、路径、目标和来源均能回到原条目。各检查点保留已经计入的处理器，清单没有重复抵扣。

第十至十三批的业务联测在隔离环境运行 24 个文件，220 项通过，范围包括配货、备注、营销、账户和分组、系统数据组、CMS、话术、渠道码及通知模板。备注的 6 文件回归通过 82 项。渠道码与相邻内容管理的 7 文件回归通过 59 项。营销表单与邻近接口通过 47 项，另有 14 项按独立 PostgreSQL 环境条件跳过。两个渠道的模板读写和提现通知回归通过 30 项，另有 1 项原生 PG16 并发审批跳过。各组存在重叠。备注的并发请求和锁冲突使用合成数据、单连接 PGlite 和数据库错误分支，仍缺原生多连接持锁见证。

最终模板读写及编辑联测 3 个文件、27 项通过，含旧版本冲突、隐藏列变化、跨渠道和两次授权核验。分组标签与系统数据组联测 2 个文件、13 项通过。按项目配置对 `ed9f1272` 以来变更的 295 个 TypeScript 文件单独检查，诊断为零。逐项检查 75 份变更文档中的 774 个本地链接，目标文件均存在。

### 第十四至十六批的复核

对照公开报告和三个本地检查点，新增 13 条 GET、3 条 POST、3 条 PUT、2 条 DELETE。剩余集合按原始方法、路径、目标和来源逐项一致，六条已确认的空方法没有被计入新增。严格前端扫描覆盖 831 个调用位置的 869 种路径，均已注册并能执行。前端扫描只覆盖当前可见的调用点，全部旧路由的余项仍按顶部表格统计。

最终联测的 16 个业务文件通过 167 项。原生 PostgreSQL 并发提交下的目录快照用例按条件跳过，未提供外部数据库地址。另有 30 个来源、路由、台账、ERP 和拼团夹具相关文件，574 项通过。对照起点以来变更的 83 份文档，904 个本地链接的目标文件均存在。

- 第十四批把原先未接入的分类写入和积分商品写入断言改为检查精确路由、现有读取权限和无权拒绝。保留其他未开放路径的业务 501。事业部与审批联合测试 78 项通过，原生环境用例 5 项条件跳过。积分商品及邻接用例 45 项通过，3 项条件跳过。提现备注及关联用例 24 项通过。
- 第十五批的 30 个来源及路由相关文件共 573 项通过。渠道和群发详情沿用已有的不可用远端写入响应。朋友圈的错误方法仍进入 Admin 统一兜底，HTTP 200、业务 501、空数据。移动端未挂载路径返回 HTTP 404。朋友圈的 9 项合成回归通过。
- 第十六批把用户来源表头与实际桌面筛选器、来源标签和目录 count 逐组核对。商品活动依赖的 9 项专测包含旧请求包装、仅有读取权的合成角色和缺表读取授权时的失败。商品原读写 HTTP 测试 10 项通过。不同组有交叉，不能合计为独立测试数。
- 使用本地 Git 内容分别复原两份用户目录服务。Admin 筛选历史对应 `ed9f1272` 的 13174 字节，App 索引 3286 对应 `0cae32bd` 的旧版本。只有指定文件及历史读取端使用相应逆向变更。现有测试继续核对完整 SHA-256、Git blob、索引和篡改拒绝。用户统计、历史及台账复测 5 文件 104 项通过，旧筛选器的目录来源独立断言复测通过。按项目 TypeScript 配置检查本次续作以来变更的 328 个文件，未发现诊断。

### 第十七至二十四批的复核

- 以第 336 号报告的完整路径集为基线。正式接线后按每批重新生成并验证 Admin 路由前驱和全量差集。现有前端 831 个位置的 869 种路径严格检查通过。对照 `0d101a1d` 的视频和推广报表 21 项，精确扣除四条人数及目录查询、四条视频和评论查询。其余 13 项逐条保留。
- 本次最终业务联测 21 个文件中 20 个通过，共 259 项通过。优惠券模板原生 PG16 权限组的 8 项需独立数据库连接，未提供连接，条件跳过。另有 30 个路由、来源、台账、ERP 和拼团建库文件，574 项通过。按项目配置对 `ed9f1272` 以来变更的 357 个 TypeScript 文件逐项诊断为零。全仓历史阻塞另列。
- 原站内信相邻用例在已实现的两个路径上检查无正文和未知渠道的拒绝，未开放操作仍检查原响应。无令牌测试对站内信路径使用已支持的 is_system 渠道。合成测试覆盖昵称与等级延迟触发器篡改回滚、同版本并发冲突、模板读写重放、授权撤回和错误主体拒绝。PGlite 单连接无法证实原生跨会话锁时序。
- 营销 JS 按 SHA-256 复核旧创建请求和三种标签，再用实际表单提交，核对候选失效、持久化和无发行副作用。运单测试用现有供应商解码器和平台详情检查同一包裹。短视频首次测试发现通用图片策略会保留 HTTPS，已增加原始本地附件验证，并回归外链、签名复制、跨主体、同视频根评论和无播放量写入。

### 第二十五至三十一批的复核

- 每次接线后重新生成路由和前端报告，复核历史输入还原及精确增量。每次 30 个文件共 574 项通过。最终对 `ed9f1272` 以来 371 个变更的 TypeScript 文件按项目配置检查，诊断为零。原 21 条不可用、16 条退役和待补中的六个已知空方法保持原分类。
- 七批联测 16 个文件共 160 项通过。包含视频隐藏和恢复、客服人员修改与越权拒绝、单选资料过期版本拒绝、拆单去重、群主归属、审批实际提交和图片在商城的读取。超长配置用 2731 个汉字构造 8193 字节，越过应用长度上限同时满足数据库列长。
- 使用隔离的合成数据。未触发远端 CI 或托管 PG16，未据此重判此前 App 历史检查的 1340 项通过和 130 项失败。没有修改身份限制和原有门禁。

### 第三十二至三十五批的复核

- 分批重建两份路由报告和历史输入。30 个文件分别通过 574、574、576、579 项。供应商授权服务在 App 原清单索引 3656 的来源对应 `3bff515e`，先恢复到迁移起点，再逐字节恢复到该版本。既有发票、元数据和 Hono 历史证据继续参与测试。
- 第二十五至三十五批合并运行 28 个文件共 279 项通过。除前七批，还覆盖评论与计数回滚、两类面单调用、管理员和供应商隔离、用户设置的三种分支、触发器撤权、回执重试、商城奖励回读和新人商品的版本冲突。模板服务使用合成应答。未发货、签发面单或操作实际支付。
- `ed9f1272` 以来变更的 389 个 TypeScript 文件按项目配置单独诊断为零。合并回归与下方单独列出的历史失败分开统计。没有运行托管 PG16，也没有重判此前全量 App 历史检查。

### 第三十六批的复核

- 装修作者三个文件共 20 项通过。用现有组件创建函数和页面设置代码校验旧读取、现代编辑及改名回读。对旧数字菜单、撤权、额外字段和重复时间标识分别验证拒绝。新入口没有接管发布、删除或整页保存。
- 相对 `096e2bac`，第二十五至三十六批接入 20 条管理端和 2 条供应商接口，按方法计 18 条 GET、2 条 POST、1 条 PUT、1 条 DELETE。合并运行 31 个文件，299 项通过。下方的移动履约旧源码失败单列。
- 重新运行路由及历史来源检查，30 个文件的 579 项通过。严格前端报告覆盖 831 个调用点、869 个路径变体。相对迁移起点的 391 个 TypeScript 文件按项目配置检查，未产生诊断。

### 第三十七至四十二批的复核

- 相对 `e9e5e3f0`，接入 12 条平台后台操作，按方法计 3 条 GET、5 条 POST、3 条 PUT 和 1 条 DELETE。账号、订单、会员、券、用户与相邻服务合并运行 20 个文件，238 项通过。拒绝售后检查通知任务入库，未发送通知或操作支付。账号测试使用合成凭据。
- 旧用户入口与批量入口共享时长和券的操作回执。分别以两种方向跨入口重试，核对只有一份业务记录和审计。分组和标签验证预览后变动、操作中撤权与回读不符时的整批拒绝。
- 重新生成严格管理端调用报告及各域路由报告。来源、历史及路由检查共 30 个文件，580 项通过。外部用户服务提取手机号锁与唯一冲突识别，新增对应历史还原校验。保留原新人礼服务和首单来源证明，按八种开关组合核对建档限制。相对迁移起点的 411 个 TypeScript 文件按项目配置检查，无诊断。
- 本次没有运行远端托管测试或重跑完整 App 历史套件。下列既有失败仍独立记录。

### 第四十三至四十六批的复核

- 第四十三批第一轮专项中，新权限匹配误拦了基础设置导航。改为仅识别具体编辑表单和写操作，保留原有按名读取及导航权限。七个文件的 127 项复测通过。配置测试按表单生成 PUT，检查同键排序歧义、站点与门店隔离、旧值保护、撤权及回滚。
- 第四十四批的运单及相邻检查 79 项通过，第四十五批扩展至 91 项通过。第四十六批的订单拒绝专项 39 项通过。供应商的运单和拒绝复用独立订单及商品归属检查，拒绝时另查唯一申请及数量预占。
- 相对 `e9e5e3f0`，第三十七至四十六批合计接入 22 条平台后台操作，按方法计 8 条 GET、5 条 POST、8 条 PUT 和 1 条 DELETE。合并运行 29 个业务文件，425 项通过。按项目配置对迁移起点以来改过的 417 个 TypeScript 文件进行诊断，结果为零。
- 每批重新生成旧路由和管理端调用报告，历史、来源、路由及台账各项共 30 个文件、580 项通过。核对本地提交、路径、实际处理器、前驱快照和分组，退役、不可用与六个确认空方法的分类未变。测试采用隔离内存数据库和合成请求，未核验托管 PG16 的运行角色与锁权限，也未重跑完整 App 历史检查。

### 第四十七至五十七批的复核

- 每批以签入的旧路由快照重新生成清单，复核方法、实体、来源和实际挂载。最近一次来源、路由、ERP 及拼团建库检查共 30 个文件、580 项通过。供应商拒绝操作的新前驱绑定 `b8eb3ff3`，站点和配送的权限与共享保存入口纳入完整文件还原。第 56、57 批给无令牌检查指定真实类型，保留拒绝以及不打开业务会话的预期。
- 合并运行 52 个业务文件，773 项通过。23 项需要隔离原生 PG16 的用例跳过，含结算确认和促销的多会话、交易账本检查。按项目配置对 `ed9f1272` 以来变更的 442 个 TypeScript 文件执行诊断，未发现错误。本次没有重跑完整 App 历史或托管任务。
- 供应商拒绝申请验证了隔离、释放、重放与回滚。代查面单用合成响应。平台代编辑供应商未付订单验证了资格、原值、归属变化与无回执表时的拒绝。[原生成功改价测试](../test/admin-order-edit-native.test.ts#L159)已补，未连接原生 PG16 运行。
- 积分和促销直接用商城报价复核，短视频用前台列表复核。站点文字通过缓存读回，另测失效失败后的回执重试。配送仅用合成密钥走准备、自主配送确认和重放。无真实支付、外部发货或凭据轮换。

### 第五十八至六十一批的复核

- 逐批从签入的路由快照重新生成清单，管理端 831 个调用点对应的 869 个路径变体仍全部可执行。第 59 批匿名测试先因默认类型 1/1 无效被路径校验拒绝，改以真实 7/3 请求，保留统一登录错误检查。第 60 批加入供应商路由到 `c2eceed5` 的逆向校验，旧来源、字节和角色映射分别核对。
- 第 61 批末，历史来源、路由、拼团建库及 ERP 库存等 30 个文件的 580 项检查通过。第 47 至 61 批去重后合并业务回归 71 个文件，913 项通过，23 项需要原生 PG16 的用例跳过。自 `ed9f1272` 以来 452 个变更 TypeScript 文件诊断为零。未运行托管任务或重跑完整 App 历史套件。
- 新增导出以真实 SQL 验证错属拒绝、快照、表格公式防护和 CSV 字节数。版权展示比对商城响应。渠道码在写入后注入日志、标签、渠道及管理员权限变化并核对回滚。全部使用合成数据，未查询真实队列、运单或微信服务。

### 第六十二至六十四批的复核

- 第 62 批末，会员卡等 6 个文件的 61 项专项检查通过。第 47 至 62 批合并后 76 个文件，947 项通过、23 项跳过。历史来源及路由等 580 项通过，变更的 454 个 TypeScript 文件诊断为零。
- 第 63 批的菜单、登录权限、待办及供应商等 10 个文件中 73 项通过、3 项跳过。验证同路径多项权限、分销子项、角色撤销、各项非零提醒、空集和计数来源缺失。历史检查 581 项通过。
- 第 64 批的客服专项 6 个文件共 35 项通过。合成访问令牌在停用后通过 HTTP 和实时会话分别复核，两者都拒绝继续访问。首次来源核对发现实时服务还经过较早的消息中心合并。已按完整字节还原到 `ed9f1272`，再核对 `0cae32bd` 与原 App 清单第 3392 项，保留合并父版本和完整性断言，添加错误版本替换拒绝测试。
- 第 64 批末从已签入的路由快照重新核对。管理端 831 处调用的 869 个路径变体全部可执行。历史来源、路由、拼团建库和 ERP 库存等 30 个文件的 582 项通过。自 `ed9f1272` 以来 458 个变更 TypeScript 文件诊断为零。第 47 至 64 批去重合并回归 91 个文件，1,050 项通过、26 项需要原生 PostgreSQL 的用例跳过。各批及合并回归有交集，不相加。
- 以上核对没有连接私有数据库。平台代改未付订单成功写入的原生 PG16 专项仍未运行，未启动托管任务，未重跑完整 App 历史套件。原有失败与本次定向通过分别记账。

### 旧断言复核

以下是早期检查点的失败记录。保留当时的测试结果，后续验证见下文。

- [移动履约源码检查](../test/admin-mobile-fulfillment-migration.test.ts#L248)单文件 7 项通过、1 项失败，连同其他四个相关文件共 32 项通过、1 项失败。断言查找固定的 `SET LOCAL lock_timeout = '2s'`，下一行还检查固定的 10 秒语句超时。[实际实现](../src/services/supplier/SupplierFulfillmentService.ts#L817)在两个写事务中使用 pg_catalog.set_config，把非零现有限制与 2000、10000 毫秒分别取较小值，保留更短的限制。测试和实现的 Git 对象分别为 `8c43ecaf`、`656f16a4`，三个检查点相同。保留原断言和超时保护。
- [企微页面旧断言](../test/enterprise-wechat-migration.test.ts#L159)检查前端是否请求 contact_action。[实际客户端](../../view/admin-ts/src/api/enterpriseWechat.ts#L214)因企业范围和会话绑定不足关闭了列表和处置调用。没有重新启用这组功能。
- [规格退役测试](../test/product-sku-retirement.test.ts#L170)要求供应商编辑器使用 this.container.db，[当前代码](../src/services/supplier/SupplierProductManagementService.ts#L881)传入事务连接 tx。这组 10 项通过、1 项失败。
- [等级](../test/admin-level-definition-source-binding.test.ts)和[用户筛选](../test/admin-user-filter-source-binding.test.ts)的旧报告输入清单各有 11 和 9 项失败。固定清单包含 329 个输入，现有完整目录和路由文件共 344 个，多 15 个，缺 0 个。筛选测试另有 3 项旧订单 API 源码检查，签入的 [order.ts](../../view/admin-ts/src/api/order.ts) 为 7383 字节，历史要求 6017 字节。未截短文件或排除额外输入。

#### 第一百八十五批后的复测

- [移动履约](../test/admin-mobile-fulfillment-migration.test.ts#L230)已在 `f01182b8` 调整为分别检查整单、拆单在首次锁定前设置超时上限，并保留更短的原有限制。本次复测通过。
- `86804f9d` 复测[规格退役](../test/product-sku-retirement.test.ts#L176)、[规格编辑](../test/product-sku-editor-migration.test.ts)及移动履约共 26 项通过、1 项失败。失败项要求从事务外读取规格，与[详情服务](../src/services/supplier/SupplierProductManagementService.ts#L850)的同一快照读取冲突。现要求传入详情事务，禁止在该方法内另取基础连接。[新增 PGlite 测试](../test/product-sku-retirement.test.ts#L188)通过真实详情服务校验单次可重复读、只读属性，在售与退役行的编号、库存、销量及维度，以及跨供应商、删除和活动规格隔离。保留原有禁止删后重建规格的断言。
- 三个文件复测共 28 项通过，变更测试文件定向类型诊断为零。此次未改变运行时权限和业务代码，待补仍为 115 条。未复测本节企微及历史输入清单。
