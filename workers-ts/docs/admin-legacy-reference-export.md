# 物流公司对照表与系统表单答卷导出

对应[旧路由清单](../audit/legacy-route-authority.json) Admin 来源行 633 的 `ExportExcel/expressList` 和 645 的 `ExportExcel/systemFormDataExport`。两个 GET 只在 `/adminapi` 提供，支持无响应体 HEAD。每条在请求鉴权后进入独立的只读、可重复读事务，读取前后均复核平台管理员、会话和两项所需权限。旧数字菜单不自动获得导出权。

| GET 路径 | 所需权限 | 范围 |
| --- | --- | --- |
| `/export/expressList` | `express.export` 和 `express.view` | 不接受查询参数。启用且展示的物流公司，最多 1000 条。 |
| `/export/systemFormDataExport/:id` | `system_form.export` 和 `config.manage` | 指定未删除模板下的合规提交，最多 5000 条。允许停用模板的历史记录。 |

两者都一次性返回完整 `{header,filekey,filename,export,bounded:true}` 清单。无数据时保留表头和空行数组。拒绝调用方指定 `page`、`limit` 或选取部分文件。所有单元格均为字符串，对公式前缀、开头制表符或换行符加单引号保护，单元格最多 16000 个 UTF-16 代码单元。清单 JSON 在 4 MiB 内预留 1024 字节供响应包装使用。重复、未知或编码错误的参数、请求体、超限结果返回业务状态 400，未找到模板返回 404，未处理的 SQL 异常返回通用 500。拒绝和成功均禁止缓存。没有上传、发货、日志写入或外部调用。

## 物流公司

沿用[供应商同名导出](../src/services/supplier/SupplierExportService.ts#L410)的两列与上限，以及[平台承运商选择器](../src/services/admin/AdminLegacyOrderReadSupport.ts)相同的全局目录。`express_company` 按 `is_show=1,status=1` 筛选，`sort DESC,id ASC` 排序，数据库只取 `name,code`。文件名为“物流公司对照表_”加上海日期时间。合作方账号、密钥、网点与面单配置均不参与查询。

## 系统表单

以[现行页面导出动作](../../view/admin-ts/src/pages/config/SystemForms.vue#L607)的筛选、每批 100 条、最多 5000 条和九列为依据。旧入口与[答卷读取](admin-system-form-legacy-operations.md#提交数据)共用[过滤、校验和脱敏逻辑](../src/services/admin/AdminLegacySystemFormData.ts)。仅收 `uid,type,relation_id,start_time,end_time`，时间范围为闭区间秒值。模板 ID 按规范正整数的十进制文本精确匹配，限未删提交与来源 1、2，按记录 ID 倒序。每批原始值和投影结果各限 2 MiB，原始值累计最多 16 MiB。任何批次失败都不返回部分文件。

记录 ID、模板、用户、UID、手机号、来源类型、关联 ID、表单内容和提交时间依次对应 `id,system_form_name,nickname,uid,phone,type,relation_id,value,add_time`。用户昵称及手机号固定留空，不查用户表。模板唯一匹配且通过校验的枚举、日期时间、短正数按“标题：值”显示。自由文本、上传内容、未知字段及异常回答以“已隐藏”标识。时间固定为上海时区，文件名使用内部模板 ID，避免把可编辑模板名当作下载路径。

本次只接入旧 API。现代页面原有的本地 CSV 操作、供应商访问权限和各自接口保持不变。当前没有旧页面下载的逐字节样本。覆盖真实路由、合成 JWT、内存 PostgreSQL、权限撤销、敏感信息隔离、边界和错误响应的测试见[专项 HTTP 回归](../test/admin-legacy-reference-export-http.test.ts)。
