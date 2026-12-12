# 快递公司资源读取

[路由快照](../audit/legacy-route-authority.json)记录 admin.php 第 766 行的 Express 资源。[原页面核查](php-ts-express-author-20261026.md)确认名称、编码、排序、显示状态和六项有条件的敏感账号字段。旧页面的新增按钮未激活，现代管理端使用签名确认流程。这里没有修改该页面。独立新增表单与详情缺少原始响应样本，按已签入的列表、编辑表单和 [保存服务](../src/services/admin/AdminExpressService.ts) 确定可验证部分。

- GET `/adminapi/freight/express/:id` 要求 `express.view`，仅接受正整数 ID。返回与列表同形的一条公司资料，六项账号只有 required 和 configured 标志。保留隐藏项，状态由实际资料推导。不存在时返回业务错误，不回传原始账号、目录签章或整表。
- GET `/adminapi/freight/express/create` 要求 `express.manage`。按 [新建默认值](../../view/common/expressAuthor.ts) 生成 name、code、sort、is_show 四个字段，action 为 freight/express，method 为 POST。回执不可写或目录已达 5000 项时拒绝。保存仍由原服务验编码、唯一性、账号要求、管理员和目录版本，并写入不可变回执。
- 两项均不接受查询字段或请求正文。管理路由先设置私有、禁止缓存的响应头，适用于拒绝和成功响应。沿用原服务只读快照与身份复验，不联系物流服务。静态的同步路径在参数路径之前，仍要求管理权。数字菜单按起点的规则解析，不能用新增的 URL 自动授予权限。

[合成 HTTP 测试](../test/admin-legacy-express-http.test.ts)采用受限 PGlite 角色，覆盖错属管理员、无权菜单、无效路径和额外参数、隐藏项投影、创建前零写入、表单提交、回执和重复编码回滚。另有[原有业务回归](../test/admin-express-author.test.ts)。
