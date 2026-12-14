# 旧后台存储配置读取

`GET /adminapi/setting/config/storage` 与子路径 `/config` 只允许平台后台 `attachment.view`，不从通用配置权限推导。依据为旧路由清单、`AttachmentController.adminStorage`、`AttachmentService.legacyStorageList` 和 `view/admin-ts/src/api/attachment.ts` 的 `apiAttachmentStorage`。现行页面继续使用 `/config/storage`。旧管理入口同样以 `active` 指示当前运行时绑定。

列表在同一个可重复读只读事务内对未删除历史行计数并按 ID 降序分页，page 从 1 开始，limit 默认 20、最多 100，偏移最多 10000。数据库只计算历史密钥是否存在，不取密钥原文。所有旧配置均为 `runtime_authority=false`。配置子路径没有查询参数，仅返回 R2 类型、名称、绑定名、是否配置与私有标记。configured 表示绑定存在并提供读写方法，没有对桶做网络探测，不能据此确认云端健康或授权。绑定缺失时返回 false，历史记录无法接管运行时。

合成测试见 `test/admin-legacy-storage-http.test.ts`，包括数字菜单、错误路径、分页、敏感字段、绑定缺失、SQL 失败和禁止外联。旧域名、同步、删除和切换后端等操作没有从现行私有对象存储推导出写合同，继续保留为待补。

## 云存储表单与历史域名

[已签入的 setting.js](../audit/pc-base-author-source-binding-20261028.json)第 1042、1054、1066、1078、1090 行分别对应按类型同步、创建表单、按记录切换状态、编辑域名表单和类型配置表单。第 1176 行的 saveType 以 GET 切换存储。旧域名 GET 要返回能提交修改的表单。历史列表的只读域名与当前私有 R2 绑定不能证明修改域名后如何处理存量对象、私有链接、绑定和回滚。[权限计划](../src/migrations/runtimeBusinessPrivilegePlan.ts#L94)允许读取 system_storage，没有配置写权限。继续保留相关 GET 和写入，未生成指向不可用提交端的表单。
