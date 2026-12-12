# 个人中心旧接口

依据为旧路由清单、[个人中心六模块合同](user-center-design-contract-review-20261003.md)、已有个人中心读写服务，以及 2026-12-11 第 323 号只读核对记录中 get_member 的五个返回字段。没有读取其他旧 PHP 实现。

## GET /adminapi/diy/get_member

只接受无参数请求。在只读、可重复读事务里复核 `user_center_design.view`。编辑器和两组数据可能不一致，不能从一种来源凭空生成另一种。响应的五个字段按下表取值。

| 字段 | 来源及异常处理 |
| --- | --- |
| member | 已有六模块编辑模型和已验证的项目 sourceId。缺行采用既有默认模型，重复或损坏拒绝。保留编辑器对缺失列表的分组回填。 |
| routine_my_banner | 启用的同名组，按 sort 降序和 id 升序读取，不返回包装元数据。 |
| routine_my_menus | 独立读取有序组，保留两种菜单的原混排顺序。沿用 PHP 空值和旧目标的菜单类型推导，包括字符串 0。 |
| color_change | 现有主题单例 1 至 6。缺少记录返回 null，重复或非法值拒绝。 |
| h5_avatar | 只读平台同名配置，缺少返回空字符串。 |

菜单和广告均按编辑模型限制数量与内容。图片必须属于平台或为已准许的稳定静态引用，拒绝冒用供应商资源和临时签名。旧商家客服地址仅可按既有来源保留。没有给旧编辑器返回隐藏的 avatar_url、is_default、模板扩展或任意原始数组。这里沿用 TS 的稳定图片引用和来源标识，尚未证明旧版文件 URL 逐字相同。

## POST /adminapi/diy/member_save

只接受 JSON 对象 `member`、`routine_my_banner` 和 `routine_my_menus` 三项。客户端须从当前草稿重新生成两份列表，依次为 poster.list 和 menu.list 后接 merMenu.list。保留项目的 sourceId，新项目使用 null。镜像可省略 sourceId，提供时必须一致。历史分组有差异时，未被本次完整保存选中的启用行会按原领域规则停用。不会物理删除这些行。

保存时传回 GET 的 `X-Admin-Revision` 和客户端小写 UUIDv4 `X-Admin-Operation-Id`。使用 `user_center_design.manage`，旧通用装修、设置和接口数字菜单不能获得该权限。锁内复查管理员会话和角色，串行化原操作回执，再检查完整版本、素材、链接和商家入口身份。同一事务更新模板、两个分组及日志。失败证明和同一管理员的重放沿用现有设计服务。颜色和头像均不是可写入字段。

`test/admin-legacy-member-design-http.test.ts` 使用隔离 SQL、真实授权和请求入口，覆盖独立排序、来源和媒体、旧菜单、权限变化、陈旧版本、重放、未知字段和回滚。
