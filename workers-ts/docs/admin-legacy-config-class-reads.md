# 旧管理端配置分类读取

## 单项元数据

[旧路由清单](../audit/legacy-route-authority.json)第 1954 行在 `SystemConfigTab` 资源下展开 `GET /adminapi/setting/config_class/:id`。现有[配置分类作者合同](php-ts-config-class-author-20261025.md#读取与图结构)和[管理端测试](../test/config-class-author-catalog.test.ts#L117)已覆盖同一实体的现代详情。未取得旧资源单项响应快照，未发现该动作原为空方法的记载。本入口复用[现有详情](../src/services/admin/AdminConfigClassService.ts#L69)及其 `{info,revision}` 响应。不会将分类 ID 当成配置键。

- 限平台后台 `config.view`，沿用 `config.manage` 继承和原数字菜单推断。GET 和 HEAD 均要求规范正 int32 ID，拒绝查询参数、正文、编码路径别名和重复字段，成功与错误均禁止缓存。未扩展 `/api/admin`。已有静态 `/create`、`/:id/edit` 表单和写入语义保持不变。
- [事务](../src/services/admin/AdminConfigClassService.ts#L40)使用可重复读只读快照，复核管理员身份域、角色、密码版本和过期时间。查询完整目录最多 5000 项，超限整体失败。平台与门店两个分类范围的元数据均可读取。单条投影限 `id,is_store,pid,title,eng_title,status,info,icon,type,sort`，保留历史值。版本覆盖整个目录和行版本。不存在返回业务状态 404。不会读取配置值或请求外部服务。
- [合成 HTTP 测试](../test/admin-legacy-config-class-detail-http.test.ts)在没有 `system_config` 值表的隔离数据库中核对两类元数据、新旧版本一致、数字菜单、邻近表单、无写入、撤权和查询失败。
