# 旧用户设置的读取与保存

## 来由和调用方式

[路由快照](../audit/legacy-route-authority.json#L11293)给出 `GET` 和 `POST /adminapi/setting/config/user/:type`，指向 getUserConfig 和 saveUserConfig。[旧管理端调用记录](../audit/admin-profile-source-binding-20261025.json#L21)中 user.js 的 settingUser 和 setUser 拼入 type，读取无查询参数，保存提交 data。[配置调查](admin-marketing-config-legacy-source-20260930.md#L124)列出 register、level 和 svip 三个分支及注册赠券、商品和说明的副作用。没有把动态名称解释成任意配置键。

[旧入口](../src/controllers/api/v1/AdminLegacyUserSettingsController.ts)与[授权](../src/services/admin/AdminLegacyUserConfigAuthority.ts)只处理平台管理员。普通角色读需 `config.view` 和 `user_settings.view`，写需两项对应的 manage。管理权沿用原有读继承。事业部、客户、单项授权和仅复制 API 的数字菜单均不能访问。禁止覆盖商家身份、查询参数和别名路径。返回 private, no-store。

读取取得 data.settings、missing_keys 和 revision。保存将该分支的可编辑字段放在 JSON 顶层，带上读取所得 revision 和本次操作的 UUID request_id。拒绝重名字段、跨分支字段及压缩正文。注册正文上限 512 KiB，另两类为 64 KiB。旧调用必须适配这些字段和版本校验，不能直接回传整个详情。没有把未经验证的旧页面标为端到端通过。

## 三种业务

- [注册设置](../src/services/admin/AdminLegacyRegistrationSettings.ts)沿用[新人礼编辑器](../src/services/activity/AdminNewcomerService.ts)的 16 个键，另存纯文本 newcomer_agreement。返回注册赠券 ID、selected_coupons、商品与目录版本。设置缺项显示默认值并列出键名，重复平台行、损坏值和异常协议拒绝读取。商品及协议以外的配置保持原状。排除仅限付费会员的券，启用赠券必须选择发行。保存锁定可用发行，按[实际注册逻辑](../src/services/activity/StoreNewcomerService.ts)检查状态、库存和期限。此处不向客户发券、加钱或加分。
- [新人商品](../src/services/admin/AdminLegacyRegistrationCatalog.ts)允许省略 product 和 catalog_revision 一对字段，此时不替换目录。显式替换须同时提交读到的目录版本与完整的 product 数组，每项只含 product_id 与 attr，每个规格只含基础 unique 和价格字符串 price。空数组加正确的目录版本表示下架全部新人活动。限平台自营普通商品，拒绝混合归属、重复或已归档的活动规格。复用现有商品校验和事务内替换逻辑，保留同规格的活动标识与累计销量，基础库存不变。提交后重新读取目录再编辑。
- [普通等级激活](admin-level-activation-contract.md)沿用九个键、可选资料定义和 coupon_revisions。资料来源及券版本参加保存校验。激活时赠送的发行与注册赠券分别处理。[付费会员](admin-paid-membership-config-contract.md)只接受 member_card_status 和 svip_price_status。两类共用各自原编辑器的业务服务、操作编号和回执，旧响应不包含 raw_values。不会直接激活会员或生成付款记录。

## 保存结果与失败边界

写事务先锁管理员和角色，重新取身份、权限与有效期限。配置、协议和显式商品替换在同一事务内完成。提交前强制检查约束、核对日志摘要、回读版本及再次检查授权。失败时回滚，不请求 KV。成功回执含 committed、revision、request_id 和 cache_status。缓存删除有失败时返回 pending，同一管理员用同一请求重试可重新清理，不能重复保存或以旧版本覆盖新内容。

[合成 HTTP 联测](../test/admin-legacy-user-settings-http.test.ts)使用真实路由、JWT、权限和隔离的 PostgreSQL 内存实例，覆盖两套入口同人重试、他人拿旧版本重试、商品回读与撤下、商城注册奖励回读、失效发行、伪造字段、数字菜单、回执丢失、触发器篡改、临提交撤权和缓存重试。未连接外部服务或托管数据库。
