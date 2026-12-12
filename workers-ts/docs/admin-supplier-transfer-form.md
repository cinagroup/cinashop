# 平台供应商提现登记表单

`audit/legacy-route-authority.json` 将 GET `/adminapi/supplier/extract/transfer/:id` 和 POST `/adminapi/supplier/extract/save_transfer/:id` 分开列出。提交的 JS 调用端夹具 `test/fixtures/php-admin-source/src/api/supplier.js` 中 `supplierpaying` 明确将 GET 标为“转账表单”。字段依据[供应商提现合同](admin-supplier-extract-contract.md)、`view/admin-ts/src/pages/finance/SupplierExtractList.vue`、`view/admin-ts/src/api/finance.ts`。

只有具备 `supplier_extract.manage` 的管理员能取表单。既有现金申请菜单 1578 与只读权限不能获此管理权。GET 和 HEAD 使用规范正整数 ID，不接受查询参数或正文，私有响应禁止缓存。在可重复读只读事务内仅查询审核与登记状态。缺失、未通过、已登记均拒绝。返回与本仓供应商申请表单一致的 `title,method,action,rules`，不附带收款账户、原凭证、备注等记录内容。没有原 PHP 表单渲染器的完整响应快照。

表单提交到已有登记接口，必填 `voucher_title` 最多 30 字，可选 `voucher_image` 最多 256 字，与现有页面一致。登记接口同步限制长度，拒绝控制字符和额外字段。条件更新仍只命中已通过且未登记的记录，过期表单无法重复登记，不处理金额、余额或外部支付。现代页面继续用本地弹窗。

`test/admin-supplier-transfer-form-http.test.ts` 通过合成凭证与内存 PostgreSQL 覆盖权限、获取表单前后数据一致、状态边界、输入错误、表单提交与过期重放。测试禁止外部请求。
