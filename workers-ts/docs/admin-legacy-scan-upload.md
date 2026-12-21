# 后台扫码上传图片

[签入的路由和安装表](../audit/bargain-records-source-binding-20261027.json)给出四个动作。route/admin.php 第 679 行签发上传页链接和参数，第 681 行移除二维码，第 683 行按 scan_token 查图，第 56 行把手机上传指向 PublicController/scanUpload。crmeb.sql 第 3911 行为附件保存 32 位扫码标识。未取得旧请求正文或完整响应样本。以下是本次实现的调用约定，桌面调用方需要适配。

## 电脑端

使用后台原始 `/adminapi` 入口、管理员 Bearer 令牌和同源请求。仅允许平台管理员。普通管理员需要直接授予 attachment_scan.manage 并具备 attachment.manage。旧数字菜单、素材管理和上传偏好均不会单独授予签发权。三条读取路径禁用缓存。

| 请求 | 输入 | 成功时的 data |
| --- | --- | --- |
| GET `/adminapi/file/scan/qrcode` | 可选 pid，省略或 0 表示根目录。请求头 X-Admin-Confirmed 为 `scan-upload:<pid>`。 | scan_token、pid、expires_at、limit、手机链接 url 和本地生成的 SVG 图片 qrcode。 |
| GET `/adminapi/file/scan/image/list/:scan_token` | 使用原管理员登录会话和 32 位小写十六进制标识。 | list、count、remaining。每张图返回 att_id、type、size、url 和临时签名 src。 |
| GET `/adminapi/file/remove/qrcode` | X-Scan-Token 为 scan_token，X-Admin-Confirmed 为 `scan-revoke:<scan_token>`。 | revoked 为 true。 |

[签发和回收](../src/services/admin/AdminScanUpload.ts)在管理员权限写屏障下执行。每名管理员同时有一个有效批次，重新签发会替换旧凭证。有效期五分钟且不超过签发人原登录过期时间。每批最多成功上传九张图片、最多尝试十五次、同一时刻只处理一张。丢失处理进程时可重新签发。撤销不删除已登记图片，也不修改既有素材下载签名的到期时间。

## 手机端

上传页由 [Admin 静态页面](../../view/admin-ts/public/scan-upload.html) 和 [本地脚本](../../view/admin-ts/public/scan-upload.js)提供。Worker 的 ADMIN_SCAN_ORIGIN 必须配置为精确、不带尾斜线的后台 HTTPS 站点。未配置时拒绝签发。二维码携带短期凭证，切勿公开展示。手机脚本读取 URL 片段后清除历史地址，不写入本地存储。选择图片并确认后经[同源转发](../../view/admin-ts/functions/adminapi/file/scan/upload.ts)请求旧路径，保留 /adminapi 前缀。转发仅传入来源、内容类型、站点关系和扫码票据，不携带管理员令牌或 Cookie。

POST `/adminapi/file/scan/upload` 用 X-Scan-Ticket 传递仅限上传的签名票据，正文是单张 JPEG、PNG 或 WebP 图片原始字节。禁止用 scan_token 代替上传票据。手机侧仅获 uploaded 布尔值，不能通过此入口读取素材。来源检查是附加限制。服务端先验签及检查期限，在应用连接上锁定批次，按签发人的身份、口令版本、会话、权限、分类和剩余配额进行授权。扫码标识和上传授权分开，日志不记录手机链接或授权票据。缓存行只保存带签名的进度和关联数据，缺失、篡改、到期均拒绝。

[图片处理](../src/controllers/api/v1/AdminScanUploadController.ts)限制实际流和声明大小为 10 MiB，单边至多 8192 像素，总像素不超过 1600 万。通过 Images 解码并重新编码为 PNG 或 JPEG，使用生成的文件名。[素材服务](../src/services/system/AttachmentService.ts)沿用私有 R2 写入和失败清理流程。上传、解码及对象写入期间不持有数据库事务。重新核权后，同一事务内登记附件、规范路径、操作审计与批次进度。明确失败时清理对象，提交结果不明时保留可能被引用的对象，先从电脑端核对。只按签名进度中保存的编号列出同批次、平台素材域的图片。

[HTTP 测试](../test/admin-scan-upload-http.test.ts)使用合成管理员、内存数据库和替代的 Images、R2 绑定。[手机端测试](../test/admin-scan-upload-client.test.ts)执行页面脚本和转发函数。未部署或验证实际设备、远端对象存储、生产角色授权与多连接并发。

## 网络图片导入

旧 route/admin.php 第 685 行指定 POST `/adminapi/file/online/upload` 为网络图片上传。未取得原始请求样本。[当前实现](../src/controllers/api/v1/AdminOnlineImageController.ts)接收 UTF-8 JSON，url 为完整 HTTPS 图片地址，pid 为可选的数字图片分类编号，0 或省略代表根目录。拒绝额外字段、重复键、租户指定与方法覆盖。普通平台管理员需直接获得 attachment_remote.manage，且有 attachment.manage。扫码权限、上传偏好和数字菜单均不能代授。返回素材库的 att_id、name、size、type、url、src。

- ADMIN_IMAGE_IMPORT_ORIGINS 为逗号分隔的独立媒体源列表，最多 20 项。部署时只应指定由平台管理的公开静态图片站。未配置不外联。复用[已有限制](../src/services/wechat/WechatFollowPosterService.ts)检查地址，不继承公众号或 H5 域名。限小写 jpg、jpeg、png、webp 扩展名的直达图片，禁用任意查询、片段、账号、非标准端口、编码路径和跳转。仅发送图片类型及无压缩请求，不转发登录凭证。
- 总取图和图片处理时限 15 秒。要求 200、媒体类型匹配扩展名、字节特征一致，按[与手机上传相同的约束](../src/services/admin/AdminImageImport.ts)限制大小、像素、解码与重新编码。文件名由后台生成，不保存远程地址。
- 网络访问前后分别核对权限和分类，R2 写入后重查令牌，事务内重新核权、登记素材与审计，复查最终元数据。没有扫码会话或票据。无可靠结果时请先核对素材库，调用不具备跨请求自动去重语义。
- [合成 HTTP 测试](../test/admin-online-image-http.test.ts)拦截外部请求并检查请求头、来源、跳转、文件类型、分类、撤权、回滚和清理。未实际配置媒体源或发出网络请求。
