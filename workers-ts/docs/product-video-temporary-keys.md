# 商品视频临时上传凭证

[旧源码快照](../audit/product-rule-author-source-binding-20261026.json)中的 route/admin.php 第 1567 行和 route/supplier.php 第 193 行都写明上传视频密钥。两端 product.js 的 productGetTempKeysApi 用 GET 传入查询参数。后台 StoreProduct 第 700–704 行委托 UploadService 取密钥。快照没有云厂商的返回结构、权限策略或凭证寿命。[原始调用证据测试](../test/admin-product-import-source.test.ts)分别核对这两条路由、包装函数、控制器和后台菜单 685。

两个旧入口接入当前 Worker 的私有分片上传。凭证只在当前登录会话中用于初始化一项商品视频上传，无法直接访问对象存储。两个 TS 客户端已适配这一响应。依赖旧厂商 SDK 的客户端仍需转换，不能据此宣称厂商字段逐项兼容。

| 路由 | 申请及初始化权限 | 初始化 |
| --- | --- | --- |
| GET /adminapi/product/product/get_temp_keys | 平台管理员，divisionId 为 0，attachment.manage | POST /adminapi/file/video_uploads/:uploadId |
| GET /supplierapi/product/product/get_temp_keys | 有效的本店账号，supplier.attachment.manage | PUT /supplierapi/file/video_uploads/:uploadId |

## 请求与响应

- 可省略查询参数。`upload_id` 为小写 UUID v4，缺省由服务生成。`manifest_sha256` 是把 `[filename,total_size,chunk_size,sha256,pid]` 按 JSON.stringify 序列化后，对 UTF-8 字节取 SHA-256 的 64 位小写十六进制串。sha256 是按顺序排列的分片摘要。拒绝未知参数、重复字段和覆盖身份的请求头。
- [签发服务](../src/services/product/ProductVideoUploadGrant.ts)在只读快照中复查权限，不建单、不写对象、不投递队列。菜单 685 或商品浏览权不能签发。响应禁止缓存，data 含 upload_id、actor_id、expires_at（秒）、upload_token、max_bytes（100 MiB）、max_chunk_bytes（5 MiB），供应商另含 supplier_id。没有应用密钥、存储路径或长期凭据。缺签名密钥、存储或清理队列时拒绝签发。
- 有效期至多 300 秒，且不超过当前登录到期时间。签名覆盖接口域、租户、账号、授权版本、会话、上传编号、清单摘要和期限。无摘要时由首次成功初始化固定清单。两端新上传均传摘要。
- 初始化携带原会话和 `{manifest, upload_token}`。凭证校验失败不会降级，权限和有效期还要在原上传事务内复查。相同清单可重放，换文件、换账号或租户、过期、撤权不能凭此建单。原生五字段清单协议继续受原有鉴权保护，现有任务续传时按数据库中已固定的清单核对。临时凭证不进入续传记录。
- [后台客户端](../../view/admin-ts/src/api/productVideoUpload.ts)和[供应商客户端](../../view/supplier-ts/src/api/productVideoUpload.ts)在申请后检查身份、上传编号和限制。分片、合并、预览、清理沿用已有上传服务。

[隔离 HTTP 测试](../test/product-video-temp-keys-http.test.ts)以合成身份、PGlite、内存对象存储和模拟队列验证两个真实客户端的请求、真实路由、撤权、过期、分片和幂等合并。测试禁用外部请求，不作为托管 PG16 或云厂商实测记录。
