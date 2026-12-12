# 旧平台运费模板写入口

依据是冻结的 ShippingTemplates 保存、删除路由、已迁移的三项模板读取、Admin 编辑器、ShippingTemplateCreationController 和运费生命周期服务。保留现有编辑器的并发与重试协议。尚未验证旧 PHP 请求逐字段兼容。

* `POST /adminapi/setting/shipping_templates/save/:id` 使用路径编号。0 表示创建，必须携带 `X-Shipping-Creation-Scope`（v1、平台 0、所属方 0、当前管理员编号，以冒号连接）和 UUID `Idempotency-Key`。已有模板的 `expectedRevision` 取自旧详情响应的 `revision`。接受扁平区域或三组完整规则，拒绝重复字段、冒名所属方和路径冲突。创建返回同一份持久化回执与重放标志，更新返回 id。
* `DELETE /adminapi/setting/shipping_templates/del/:id` 只接收路径，返回 id。保护默认模板及所有商品和活动引用。重复删除不重记日志，保留区域历史，禁止由此入口修改供应商模板。
* 两项均只认 `shipping.manage`。旧数字菜单继续解释为普通配置能力。权限屏障、实时身份复查、所有权行锁、领域操作和审计共用事务。新建回执依赖既有 shipping_template_create_replay 迁移，不在 HTTP 请求内建表。
* `test/admin-legacy-shipping-http.test.ts` 用真实 JWT、角色及隔离 SQL 验证权限、无缓存、创建冲突、分组规则、陈旧版本、引用保护和审计失败回滚。原只读测试对新增动词改验查看者拒绝，其他错误动词和路径仍要求 501。
