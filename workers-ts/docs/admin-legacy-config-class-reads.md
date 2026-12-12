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
