# 旧 Admin 用户资料与关联读取

`audit/legacy-route-authority.json` 的 `v1.user.user` 资源、`oneUserInfo`、`visitList` 以及 `v1.user.UserLabel/getUserLabel` 确认下列 GET。响应采用已提交的 TS 页面和服务合同，未读取旧站数据库，也未假设存在可直接回传的完整用户行。

| /adminapi/user 下的路径 | 已有依据与返回值 |
| --- | --- |
| `/user` | 与 `/adminapi/user/list` 使用同一 `AdminCrud.adminUserList` 和 `AdminUserListService`。按平台目录的白名单筛选，返回 `list/count/page/limit` 和固定 12 列及 4 个过渡别名。拒绝未知字段、重复键、标签别名冲突、非法枚举和不完整的时间组合。 |
| `/user/:id` | `view/admin-ts/src/pages/user/UserList.vue` 中的用户详情。按内部 UID 查昵称、头像、状态、等级、分组、上级、推广计数、注册时间、联系账号、手机号、余额、积分、佣金及平台可见的 `label_id`。重复关系按 `UserSegmentationService.userLabels` 保留首次出现位置和最后的关系 ID。 |
| `/one_info/:id` | 单人摘要含基本身份、等级分组、推广计数、支付次数、推广和付费会员标志。无账号、手机号、金额、积分和标签。 |
| `/label/:uid` | 与 `AdminMobileUserService.labels` 一致的分类目录。仅平台可见分类下启用的标签，按分类及标签各自的 sort 降序与 ID 升序排列。仅该用户的平台关系决定 `disabled`。UID 0 返回全未选目录，不读取 0 的关系。 |
| `/visit_list/:id` | 对齐同动作 `/api/user/visit_list`、`ProductExperienceService.userVisitList` 和 `view/uniapp-ts/src/api/visitHistory.ts`。仅该用户未删除的 visit 商品日志，按商品去重，最新访问时间和商品 ID 倒序，保留下架标志。计数与列表使用同一未删除商品关联，排除孤儿日志。返回 `list/count/time/page/limit`，默认 1/20，最大 10000/100。无页面访问 IP、URL、来源、成本或支付字段。 |

所有路径使用 `privateExactAdminRead`、平台管理员 JWT 和 `user.view`，保留 `user.manage` 及既有用户菜单继承。标签、分销或订单权限单独持有均无权读取。无缓存，拒绝非标准整数、读取正文及无效查询。列表复用现有只读快照。单人接口在只读可重复读事务内复核权限和会话，排除 `is_del` 或 `delete_time` 已删除的用户，允许查看现存禁用用户，不返回证件、真实姓名、密码、备注、登录地址或任意扩展 JSON。标签目录超过 5000 项或详情超过 1000 种标签时报错，不截断冒充完整结果。

`test/admin-legacy-user-read-http.test.ts` 使用合成 JWT、真实 Hono 路由、角色和内存 PostgreSQL，核对菜单、错误边界、目录和移动端标签一致性、软删除、跨域数据、重复关系、足迹分页、响应列及会话释放。

## 后续补充

`/user/spread_list/:id` 的目标为 `spreadList`。现有 Admin 详情只显示上级 UID 和推广人数。会员自助页的 `InviteDashboardReadService` 使用当前一级关系，`user_spread` 另存历史关系，分销管理还有独立授权。第十九批已按[当前直属下级合同](admin-legacy-promoter-directory.md)接入，要求额外的平台推广员名册权限并按建立关系的时间筛选。未将这些桌面路由镜像到供应商端，也未更改现代页面访问地址。
