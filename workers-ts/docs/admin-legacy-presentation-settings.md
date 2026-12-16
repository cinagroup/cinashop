# 平台图片展示配置

[旧清单第 1776、1784 行](../audit/legacy-route-authority.json#L11285)记录了缩略图和按名称查询系统值。已签入的 [setting.js 第 1004 行](../audit/express-author-source-binding-20261026.json)调用 getConfigImageApi，无参数 GET。[system.js 第 586 行](../audit/config-class-author-source-binding-20261025.json)调用 pcLogoApi，从路径传入名称。现有 [PC 商城配置](php-ts-admin-pc-base-author-20261028.md)确定了 pc_logo 的字段语义。

- GET `/adminapi/setting/config/get_system/pc_logo` 仅支持这个公开展示键。要求 pc_base.view 或既有管理继承。响应为单字段 pc_logo。按 PC 商城的 JSON 格式解析，并用[平台图片校验](../src/services/pc/PcBaseAssetPolicy.ts)核对本地归属和素材类型，事务结束后按已验证的引用签名。不存在、无效、非平台、附带查询或片段的旧引用返回空串。未回退到旧版本。名称从不拼接到数据库查询，其他系统键不开放。
- GET `/adminapi/setting/config/image` 优先于旧动态配置读取。要求 config.view 及 attachment.view。返回 image_thumb_status 和 [旧组件配置清单](../test/diy-home-widgets-compatibility-scenario.test.ts#L52)中大、中、小三组宽高。尺寸仅投影正 int32，其他值为 null。effective_mid 直接复用[装修首页](../src/services/content/DiyHomeCompatibilityService.ts#L70)的中图变体判定，关闭或超出实际处理上限时为 null。不返回水印文案、访问凭据或配置行。
- 仅限平台管理员，两项均拒绝查询和正文。GET 和 HEAD 禁止缓存，在同一只读快照中复查授权、平台归属及会话期限。只取 is_store 为 0 的固定键，按 sort、id 降序选首行。超过 128 条候选或胜出值超过 8192 字节时拒绝部分读取。
- [隔离 HTTP 验证](../test/admin-legacy-presentation-settings-http.test.ts)对照实际商城标志和装修配置，核对门店覆盖、重复值、动态路径冲突、不可读素材、缺表、撤权与无外联。这里不提供任意键读取、缩略图生成或图片配置写入。原页面完整响应格式尚无逐字段样本。
