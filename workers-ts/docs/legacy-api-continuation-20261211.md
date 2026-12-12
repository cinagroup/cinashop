# 旧 API 迁移续作记录

工作树为 `codex/php-ts-migration-d336`，起点为 `ed9f12727f793abb7ced65de568c4eb1f739dde0`。本记录只覆盖代码、测试及本地核对。尚未完成全部旧接口。

## 计数办法

依据 [PHP 路由快照](../audit/legacy-route-authority.json)，以请求方法和路径为一条记录。路由报告以快照为输入，显式指定不存在的本地 PHP 根目录。本批基线与第 336 号记录的公开统计一致。已有六条拼团读取包含在起点内。新增项逐条关联实际处理函数，不能用原有 501、已退役动作、其他接口别名或前端调用次数抵数。

| 接口域 | 旧路由 | 原待补 | 本轮新增 | 现可执行 | 已注册但不可用 | 退役 | 现待补 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| api | 457 | 4 | 0 | 446 | 6 | 1 | 4 |
| admin | 1153 | 689 | 224 | 673 | 15 | 0 | 465 |
| supplier | 182 | 31 | 3 | 142 | 0 | 12 | 28 |
| kefu | 63 | 0 | 0 | 60 | 0 | 3 | 0 |
| out | 41 | 0 | 0 | 41 | 0 | 0 | 0 |
| erp | 8 | 8 | 0 | 0 | 0 | 0 | 8 |
| 合计 | 1904 | 732 | 227 | 1362 | 21 | 16 | 505 |

[逐条清单](../audit/legacy-api-continuation-20261211.json)中的 addedExecutable 对应新增处理器，actionableRemaining 是全量剩余项。openContractSubsetByDocument 只列其中已核实的部分合同缺口，不能再加一次。按八个检查点，累计补入 120、155、166、179、198、201、217、227 条，剩余 612、577、566、553、534、531、515、505 条。带 supplier 前缀的平台后台接口仍要求管理员身份。第六批的三条位于供应商独立接口域。

## 供应商自用接口

[供应商发票与余项](supplier-api-remaining-evidence.md)列出三条已补读取和其余 28 条的证据。列表、状态统计和按申请 ID 取订单使用 `supplier.order.view`，租户只取自已验证的供应商会话。先筛已付款的自有履约单和完整商品集，确认归属、发票唯一性和归档状态。付款主单、其他供应商子单、其他用户或模板 ID 不能代替指定申请。见[独立的合成租户测试](../test/supplier-invoice-legacy-http.test.ts)和[双层源码还原](../test/supplier-owned-metadata-route-predecessor.test.ts)。

## 平台后台的 224 条入口

| Admin 路径首段 | 数量 | 业务边界和记录 |
| --- | ---: | --- |
| marketing | 49 | [秒杀读](admin-seckill-legacy-read-contract.md)和[写](admin-seckill-legacy-write-contract.md)、[拼团砍价](admin-combination-bargain-legacy-write-contract.md)、[积分](admin-integral-legacy-operations.md)、[优惠券](admin-legacy-coupon-export-20261211.md)、[分域促销](admin-promotions-legacy-contract.md)、[套餐](admin-discount-package-legacy-write-contract.md)、[边框背景](admin-decorative-legacy-write-contract.md)及[状态确认](admin-legacy-marketing-status-contract.md) |
| user | 24 | [用户目录及足迹](admin-user-legacy-reads.md)、[分组及标签](admin-user-legacy-assignments.md)、[状态与账户](admin-user-legacy-account.md)、[付费会员](admin-legacy-membership-20261211.md)、[会员卡与套餐状态](admin-legacy-membership-status.md)、[权益](admin-membership-right-legacy-write-contract.md)、[协议](admin-legacy-membership-agreement.md)、[激活码](admin-legacy-membership-scan.md)、[标签分类详情](admin-legacy-directory-contract.md) |
| supplier | 21 | [统计及资金流水](admin-supplier-reports-legacy.md)、[账单](admin-supplier-bills-legacy.md)、[凭证表单](admin-supplier-transfer-form.md)、[订单和拆单](admin-supplier-orders-legacy.md)、[供应商发票和售后](admin-supplier-finance-legacy.md) |
| app | 24 | [话术](admin-speechcraft-legacy-write-contract.md)、[渠道码报表、启停和软删除](admin-wechat-qrcode-legacy-contract.md)、[反馈](admin-feedback-legacy-contract.md)、[本地图文与关键词](admin-wechat-content-legacy-contract.md) |
| finance | 12 | [充值](admin-recharge-legacy-reads.md)、[佣金及资金账本](admin-legacy-ledger-entry.md)、[提现](admin-withdrawal-legacy-routes.md) |
| cms | 10 | [栏目和内容](admin-cms-legacy-write-contract.md) |
| order | 12 | [订单详情、拆分和快递公司](admin-order-legacy-detail-reads.md)、[发票](admin-invoice-legacy-routes.md)、[同城配送记录](admin-city-delivery-records-legacy-contract.md)、[核销预览与历史](admin-order-writeoff-legacy-reads.md) |
| diy | 8 | [个人中心](admin-legacy-member-design-20261211.md)、[商品设计](admin-product-design-legacy-write-contract.md)、[主题和悬浮窗](admin-design-settings-legacy-contract.md) |
| store | 6 | [提货点、地图、营业及回收](admin-legacy-pickup-store-20261211.md) |
| setting | 18 | [签到天数组](admin-legacy-sign-day-contract.md)、 [运费模板](admin-legacy-shipping-writes-20261211.md)、[外部接口目录](admin-legacy-out-read.md)、[存储元数据](admin-legacy-storage.md)、[会员及平台通知目录](admin-legacy-notification-catalog.md) |
| system | 5 | [系统表单、受限答卷和状态操作](admin-system-form-legacy-operations.md) |
| product | 5 | [商品范围、上下架、配送和标签选择](admin-legacy-product-selection-20261211.md) |
| export | 15 | [平台商品](admin-legacy-product-export-contract.md)、[事业部订单](admin-division-order-export.md)、[快递公司和脱敏答卷](admin-legacy-reference-export.md)、 [秒杀、砍价和积分订单](admin-legacy-catalog-export.md)、[充值、佣金及发票](admin-finance-legacy-exports.md)、 [资金和积分](admin-legacy-ledger-entry.md)、[拼团](admin-legacy-coupon-export-20261211.md)、[供应商流水](admin-supplier-reports-legacy.md)和[账单](admin-supplier-bills-legacy.md) |
| agent | 4 | [等级和任务明细测试](../test/admin-legacy-distributor-detail-http.test.ts)、[推广员审核](admin-promoter-legacy-review-contract.md) |
| file | 2 | [附件分类与当前上传方式](admin-legacy-directory-contract.md) |
| work | 4 | [企业微信部门、群成员、渠道码和客户群群发](admin-legacy-work-directory.md) |
| menus、logo | 2 | [当前账号菜单和平台标识](admin-legacy-header.md) |
| freight | 2 | [快递公司详情和创建表单](admin-legacy-express-resource.md) |
| city | 1 | [地区子级选择](admin-legacy-directory-contract.md) |

独立权限、数字菜单原有涵义、调用方法和作用域以各模块文档及 HTTP 测试为准。充值列表可筛未支付，汇总始终限已付。余额和积分调整共用同一幂等账本，GET 状态操作必须显式确认，部分表单和设计操作要求版本与操作编号。商品全部选择缺筛选范围时拒绝，避免误选。答卷默认隐藏自由文本及个人资料，微信人工提现在无法确认手工配置时拒绝。本轮未发起支付或供应商外部请求。

## 未决范围

- [签到及配置证据](admin-legacy-sign-day-contract.md)单列六条旧空方法、未确认配置名的别名和积分基本设置。现行签到奖励不会被天数组的编辑覆盖。
- [导出证据](admin-remaining-export-evidence.md)记录既有导出支持、数据范围和卡密限制。独立导出权无法通过新增路径或数字菜单获取，参见[权限回归](../test/admin-legacy-export-permissions.test.ts)。

- [商城四条路径](cart-computation-contract-20261013.md)分别涉及公开媒体来源、H5 账户切换、注销的完整事务、缺少批量领券目标。没有开放任意地址代理或通过 GET 清空账户。
- [微信客服 11 项](admin-wechat-kefu-legacy-evidence.md)含人员管理、私聊及代登录。现有管理员身份不能代替客服。二维码的原始回复内容与生成、凭据签发、任意地址推送仍需各自授权合同。
- point_record 及备注未证明等价于已有积分日志。促销的 save 与 save_discount 尚无可区分的完整旧入参。用户推广列表不能凭单一 spread_uid 推断关系历史或层级。
- 平台代查和供应商自用的发票读取都已接入，写入仍缺签发权限及防重合同。后台筛选条件不能替代供应商的租户身份。
- [短视频管理与分销报表](admin-video-agent-legacy-evidence.md)共 21 项缺发布主体、审核边界、下级归属或订单统计口径。提现编辑和备注、旧通知和存储配置写入、商品标签分类详情仍需相应的状态和权限证据。
- PHP 的定时和队列执行器在现行系统中没有相同执行语义，保留既有只读检查。ERP 八项涉及授权、商品同步和库存、发货、取消、退款回调，需要来源、签名、租户和重放约束。
- 其余待补项保持原状。不能由缺少本轮实现推断应退役，也不能从新接口已注册推断旧 PHP 的所有行为完全相同。

## 验证范围

[清单测试](../test/legacy-api-continuation-ledger.test.ts)核对总量、方法、路径、互斥分类和旧清单摘要。[路由运行测试](../test/admin-legacy-live-handlers.test.ts)逐条加载后台实际处理函数、对照鉴权中间件并发起无凭证的拒绝测试。[Admin 源码还原](../test/legacy-browser-entry-admin-audit.test.ts)保留原有路由及顺序，核对每条新增的处理器、鉴权和来源。[App 字节还原](../test/app-legacy-operations-predecessors.test.ts)按文件复核已签入的原始清单，拒绝截断、替换和跨块输入。Admin 前端严格检查仍有 831 处调用、869 个路径变体，均指向可执行接口。

[合成建库测试](../test/admin-combination-hosted-migrations.test.ts)复现缺少团长资料列及订单退款字段的两个失败，建库顺序加入 0021 和 0030。托管任务身份和 PG16 见证仍保留，未在本机模拟托管身份。

使用共享串行脚本和 Vitest 单 worker。局部测试结果不能替代全仓门禁。历史 App 完整运行原有 130 项失败，本轮抽查的 15 个块中有 9 项摘要差异，首个失败文件分别与起点相同。分类 categoryScopes 的页面检查依赖旧 categoryQuery，起点页面已改用 ordinaryCatalogue。额外的供应商商品标签历史校验有 16 项失败，其中 13 项所需日志未签入起点，另三项分别涉及 checkoutPricingLock、.gitattributes 和企业微信前端摘要或字节数，这三个文件均与起点相同。没有修改这些检查的预期。整仓类型检查因内存压力中止，另对变更文件做针对性诊断。

第六批合并复核覆盖 29 个文件、559 项测试，全部通过。对起点以来变更的 215 个 TypeScript 文件按项目配置单独诊断，未发现类型错误。

第七批的源码、路由和清单复核覆盖 29 个文件，561 项通过。快递回归 115 项、导出权限回归 34 项、签到回归 34 项、活动导出回归 40 项和财务导出专项 8 项分别通过。

第八批的来源与路由复核 29 个文件、561 项通过。企业微信及导出权限 87 项、管理导航和权限 44 项、商品导出及目录 54 项、物流公司和答卷相关 35 项、事业部与财务导出 14 项分别通过。各项含交叉回归，不能简单相加。
