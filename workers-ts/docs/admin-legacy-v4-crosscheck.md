# 标准版 V4 与多店版管理端剩余接口对照

以 `751460f5` 的[续作清单](../audit/legacy-api-continuation-20261211.json)为界，管理端 58 项待补中，29 项与 [CRMEB 标准版 V4 后台手册](https://doc.crmeb.com/uploads/single/crmeb_v4/doc/houduan.html)同方法同路径，另 1 项等级任务列表在手册中写作 `task/:id`，路径参数注释明确为等级 ID。下表保留[多店版快照](../audit/legacy-route-authority.json)中的路径、行号和目标。其余 28 项没有按此规则匹配。手册中的 8 个废弃标记仅适用于该版，不变更多店版的统计或运行行为。

## 后续 SDK 核对

第 243 批依据[平台账号及面单开通状态](admin-pending-integration-evidence.md#一号通平台账号及面单开通状态)接入 1699 和 1719。第 244 批接入 1307 和 1713。第 245 批接入[套餐查询](admin-pending-integration-evidence.md#一号通服务套餐) 1701。第 246 批接入[服务开通](admin-pending-integration-evidence.md#一号通服务开通) 1707。下表保留原 30 项快照。

[标准版 v6 的 SmsTemplateApply/save](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/notification/sms/SmsTemplateApply.php#L81-L96)及 [Sms/apply](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Sms.php#L93-L105)均委托短信驱动。[一号通驱动](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/crmeb/services/sms/storage/Yihaotong.php#L170-L195)区分 `v2/sms_v2/apply` 提交与 `v2/sms_v2/applys` 查记录，前者传 title、content、type。两条提交入口需要共享同一账号的请求回执，鉴别重复提交和上游结果不明。只能把申请确认解释为收到请求，审核通过需另行查询。没有实际调用服务商。

## 业务核对

- 397 的图文发送要求表单中的图文编号和逗号拼接的会员编号。多店版目标为图文组控制器。V4 没有提供投递渠道、幂等标识或可追查的消息回执。不能由会员编号直接推断公众号身份。
- 1699 的平台账号包含 account、phone、consume，以及 sms、query、dump、copy 的 num、surp、open，短信另有 sign。1719 的响应是 `data.isOpen` 布尔值。需要能证明同一平台账号的远端状态，不能从打印机、本地开关、可用模板或短信余额推断。
- 1701 的 type 按 sms、expr_query、dump、copy 选套餐。1705 带 sign，1707 的 type 为 0 或 1，分别开通查询或复制。后两项虽然使用 GET，均会产生外部变更。1707 已按账号与服务状态核验，1705 按专用短信账号和签名核对。
- 1307 和 1713 的模板类型按 1、2、3 分别表示验证码、通知和推广。[一号通接口概况](https://api.crmeb.com/docs/快速入门/API概况.html)列出的 sms_v2/applys 用于申请记录查询。第 244 批采用上文 v6 驱动补充提交合同，[申请回执](admin-legacy-notification-catalog.md#提交短信模板申请)只确认服务受理。
- 726、728 的表单涉及收款账号和金额。手册没有解决[各渠道编辑授权与申请重放](admin-withdrawal-legacy-routes.md)问题。75、77、81 的授权结果同样需要外部凭据来源。
- 2142 的 type 包括 temp、recycle、store、category、order、kefu、wechat、attachment、article、system。第 265 批接入[自营商品回收站清理](admin-pending-integration-evidence.md#清空平台自营商品回收站)。其余分类尚缺关联范围、保留条件和失败恢复规则。
- 2240 至 2252 的七个动作都带 V4 废弃标记。第 261 批根据多店版资料接入[普通等级任务管理](admin-ordinary-level-task-evidence.md#普通等级任务管理)。任务管理不改变已有会员达成记录。

## 离线复核

在包含上述提交的 workers-ts 目录执行 `python3 scripts/legacy-admin-v4-crosscheck.py <本地手册HTML路径>`，输出应与下表一致。[脚本](../scripts/legacy-admin-v4-crosscheck.py)只读取指定 HTML 与固定 Git 快照，校验原始文件 SHA-256 为 `ded510687a19db8dc308c97881cddd129d56ddd67af28d3701e37b3c041e49b2`。字段列仅提取表单 text 字段，不列查询参数和路径参数。破折号表示未提取到对应字段或未见废弃标记。

| admin.php 行 | 方法和路径 | 快照目标 | V4 表单字段 | V4 标记废弃 |
| ---: | --- | --- | --- | --- |
| 75 | `GET /adminapi/check_auth` | `Common/check_auth` | — | — |
| 77 | `POST /adminapi/auth_apply` | `Common/auth_apply` | company_name, domain_name, order_id, label, captcha | — |
| 81 | `GET /adminapi/auth` | `Common/auth` | — | — |
| 397 | `POST /adminapi/app/wechat/push` | `v1.wechat.WechatNewsCategory/push` | id, user_ids | — |
| 726 | `GET /adminapi/finance/extract/:id/edit` | `v1.finance.UserExtract/edit` | — | — |
| 728 | `PUT /adminapi/finance/extract/:id` | `v1.finance.UserExtract/update` | real_name, mark, extract_price, alipay_code, wechat, bank_code, bank_address | — |
| 1307 | `POST /adminapi/notify/sms/temp` | `v1.notification.sms.SmsTemplateApply/save` | title, content, type | — |
| 1689 | `POST /adminapi/serve/login` | `v1.serve.Login/login` | account, password | — |
| 1691 | `POST /adminapi/serve/captcha` | `v1.serve.Login/captcha` | phone | — |
| 1693 | `POST /adminapi/serve/checkCode` | `v1.serve.Login/checkCode` | phone, verify_code | — |
| 1695 | `POST /adminapi/serve/register` | `v1.serve.Login/register` | phone, account, password, verify_code | — |
| 1697 | `POST /adminapi/serve/opn_express` | `v1.serve.Serve/openExpress` | com, temp_id, to_name, to_tel, siid, to_address | — |
| 1699 | `GET /adminapi/serve/info` | `v1.serve.Serve/getUserInfo` | — | — |
| 1701 | `GET /adminapi/serve/meal_list` | `v1.serve.Serve/mealList` | — | — |
| 1703 | `POST /adminapi/serve/pay_meal` | `v1.serve.Serve/payMeal` | meal_id, price, num, type, pay_type | — |
| 1705 | `GET /adminapi/serve/sms/open` | `v1.serve.Sms/openServe` | — | — |
| 1707 | `GET /adminapi/serve/open` | `v1.serve.Serve/openServe` | — | — |
| 1709 | `PUT /adminapi/serve/sms/sign` | `v1.serve.Sms/editSign` | sign, phone, code | — |
| 1713 | `POST /adminapi/serve/sms/apply` | `v1.serve.Sms/apply` | title, content, type | 是 |
| 1719 | `GET /adminapi/serve/dump_open` | `v1.serve.Export/dumpIsOpen` | — | — |
| 1725 | `POST /adminapi/serve/modify` | `v1.serve.Serve/modify` | account, password, phone, verify_code | — |
| 1727 | `POST /adminapi/serve/update_phone` | `v1.serve.Serve/updatePhone` | account, phone, verify_code, password | — |
| 2142 | `GET /adminapi/system/clear/:type` | `v1.system.SystemClearData/index` | — | — |
| 2240 | `GET /adminapi/user/user_level/task/:level_id` | `v1.user.UserLevel/get_task_list` | — | 是 |
| 2242 | `PUT /adminapi/user/user_level/set_task/:id` | `v1.user.UserLevel/set_task_value` | field, value | 是 |
| 2244 | `PUT /adminapi/user/user_level/set_task_show/:id/:is_show` | `v1.user.UserLevel/set_task_show` | — | 是 |
| 2246 | `PUT /adminapi/user/user_level/set_task_must/:id/:is_must` | `v1.user.UserLevel/set_task_must` | — | 是 |
| 2248 | `GET /adminapi/user/user_level/create_task` | `v1.user.UserLevel/create_task` | — | 是 |
| 2250 | `POST /adminapi/user/user_level/save_task` | `v1.user.UserLevel/save_task` | id, level_id, task_type, number, is_show, sort, is_must, illustrate | 是 |
| 2252 | `DELETE /adminapi/user/user_level/delete_task/:id` | `v1.user.UserLevel/delete_task` | — | 是 |

## 取码和授权状态的返回字段

第 1703 行的[一号通取码](admin-pending-integration-evidence.md#一号通套餐取码)已按五字段接入。手册明确列出微信和支付宝，原页面只展示微信。两种渠道共用套餐申请记录和重复检查。

第 75 行的 `check_auth` 在标准版文档中无输入，响应包含授权布尔值及可选的过期天数。尚无多店版的可信授权来源和失效规则，不能将当前管理员的登录状态或站点版权文案作为授权证明。

## 服务开通相邻操作的证据

第 247 批已单独接入 [1705 与 1709](admin-legacy-notification-catalog.md#开通短信服务和修改签名)。第 248 批已接入 [1697 的平台面单开通与配置](admin-pending-integration-evidence.md#电子面单开通及发件配置)。

- 1697 的 [openExpress](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L113-L130)先保存六项参数，再请求物流服务开通。[校验器](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/validate/serve/ExpressValidata.php#L26-L31)包含发件手机号和打印机号。多店版[配置服务](../audit/wechat-base-author-source-binding-20261027.json)第 1202 行起按 config_export_ 加提交键写入并清缓存。com 是公司编码，[现行面单任务](../src/services/waybill/OrderWaybillJobService.ts)还读取 config_export_id。必须校验编码与本地公司、模板和打印机的绑定，处理设置变更与远端结果不一致的情况。
- 1705 和 1709 的[后台操作](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Sms.php#L43-L71)分别传签名，以及签名、手机号和验证码。[短信驱动](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/crmeb/services/sms/storage/Yihaotong.php#L110-L136)分别使用 sms_v2/open 和 sms_v2/modify，后者把 code 传为 verify_code。[已签入的 ServeServices](../audit/express-author-source-binding-20261026.json)第 43–80 行区分平台账号与特定短信驱动配置。不得自动套用面单应用的凭据。
- [短信账号查询](https://api.crmeb.com/docs/短信服务/API/获取短信账号信息.html)以 account 查询，状态和签名审核结果是两个字段。第 247 批分别核验归属和服务状态，区分收到申请与审核通过。不得记录验证码或在失败时自动重发。

## 平台换绑的参数差异

上表保留标准版手册在 1727 行列出的 password。第 255 批进一步核对 [v4.6.0 的 updatePhone](https://github.com/crmeb/CRMEB/blob/v4.6.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L186-L198)和 [v6 的 updatePhone](https://github.com/crmeb/CRMEB/blob/v6.0.0/crmeb/app/adminapi/controller/v1/serve/Serve.php#L186-L199)，两者都只取账号、手机号与验证码。[换绑实现](admin-pending-integration-evidence.md#一号通平台密码修改和手机换绑)按控制器核对结果拒绝传入密码。
