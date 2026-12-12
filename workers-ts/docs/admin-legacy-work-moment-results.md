# 企微朋友圈员工发表与送达明细

## 证据与兼容范围

- `audit/legacy-route-authority.json` 的管理员显式路由第 125 行把 `GET /adminapi/work/moment_list` 指向 `Moment/sendResultList`。`scripts/admin-work-frontend-parity-audit.ts` 中的旧详情页记录了先查任务、再凭外部任务号查看员工发表和送达列表的流程。
- `src/models/schema/work.ts` 的 `work_moment` 和 `work_moment_send_result` 通过 `moment_id` 关联。两表均缺少企业字段，且任务号只有普通索引。`EnterpriseWechatCatalogService.momentDetail` 和 `test/enterprise-wechat-history-catalog.test.ts` 约定只有状态 1 计入已发表与送达人数。任务目录把非零状态粗计为已发送，明细沿用详情口径。
- `view/admin-ts/src/api/enterpriseWechat.ts` 及现有任务详情仅暴露本地任务 ID。新入口兼容已有外部任务号的调用，也允许直接使用本地任务 ID。优先使用本地 ID，避免在请求 URL 内携带外部标识。保留现有详情的脱敏边界，不为取得旧任务号而扩大出参。
- 以上证据能确认查询目标与关联方式，未能确认旧客户端的全部筛选、员工展示列、字段拼写或排序。下列请求和响应是当前支持的受限合同，不主张原页面可以原样替换。没有新建、投递、刷新、提醒或删除行为。

## 读取合同

管理员鉴权和精确私有读中间件之后，`readWorkHistory` 在 PostgreSQL 可重复读的只读事务中复核平台身份、会话、独立的 `work_history.view` 和已有的 `enterprise_wechat.view`。保留已有上级权限继承及超级管理员规则。仅目录或仅历史权限、门店关联、分区管理员均不可读取。事务结束前复核会话期限。成功及拒绝响应均禁止缓存，HEAD 走相同校验。

| 参数 | 限制 |
| --- | --- |
| `id` | 本地正整数任务 ID，最大 2147483647 |
| `moment_id` | 与 `id` 二选一，原样精确匹配 1 至 64 个 ASCII 字母、数字、下划线或短横线，拒绝单个 0 |
| `page`、`limit` | 默认 1、20，各自上限 1000、100，须为无前导零的正整数 |

拒绝重复参数、百分号编码、空参数、任意租户号、未知筛选或带正文的读取。参数无效返回业务码 400。无法找到或无法证明归属时统一返回业务码 404、空数据及同一消息，避免披露哪个任务、成员、客户或配置造成拒绝。

成功数据含 `count`、`page`、`limit`、`list` 和目录来源、脱敏、远端写权限元数据。按 `create_time DESC, id DESC` 稳定分页，每行只含本地结果 `id`、本地员工 `member_id`、`create_time`、原始数字 `status` 与 `external_user_count`。0 表示未发表，1 表示已发表，其他值保留且不计送达。已确认归属的任务无发送结果时返回空页。不会将分配名单当作发送记录。无姓名、联系方式、任务文案、媒体、原始失败说明、企业标识或外部任务、员工、客户标识。

## 归属与失败边界

1. 仅读取平台 `is_store=0` 的单一 `wechat_work_corpid` 标量配置。参考 `WelcomeRecoveryScope` 的企业号格式和 `EnterpriseWechatCatalogService` 的当前目录切换限制。任一员工或客户目录已启用 verified、出现当前员工、员工身份别名、当前客户或投影栅栏记录，均停止旧表回退。当前目录下的历史归属迁移另待核实。
2. 无论使用哪个入口，均要求任务号非空、有效且反查唯一。完整的 `user_ids` 必须是可辨识的员工外部 ID 字符串数组或逗号分隔串，原值上限 70000 字节，1 至 1000 个不同员工。数字字符串可能表示本地行号，不推测其含义。每项须唯一匹配同企业的 `work_member.userid`。没有名单、重复、缺失或跨企业均拒绝。
3. 每位发表员工必须在该任务的分配名单中且只有一条发送结果。至多取名单人数加一条，超额即拒绝，不按页裁剪验证范围。每条 `external_userid` 原值上限 65536 字节，NULL、空串和单个 0 视为空数组。其他值须是有效 JSON 字符串数组。每个数组元素须唯一匹配同企业未删除的 `work_client`，多份客户档案、跨企业重名、已删除、未匹配或坏数据均拒绝。与现有详情一致，只对状态 1 统计数组长度，同一客户重复出现按次数计数。客户原值只在 SQL 内校验。
4. 全部校验完成后才分页。供核对的本地导入记录保持只读，不调用外部服务，不把未确证来源算作空数据。

`test/admin-legacy-work-moment-results-http.test.ts` 使用合成内存 PostgreSQL 夹具、真实管理员 JWT 和路由，覆盖权限复核、外部与本地选择器、稳定分页、跨页异常、重复与跨企业归属、当前目录切换、脱敏、无网络和读取前后表内容一致性。
