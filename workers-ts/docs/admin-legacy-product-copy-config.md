# 商品采集接口选择

[旧路由第 1543 行](../audit/legacy-route-authority.json#L10285)指向 `CopyTaobao/getConfig`。[桌面端 product.js 第 237 至 242 行](../audit/product-ensure-author-source-binding-20261026.json#L19)的 `copyConfigApi()` 无参调用 `GET /adminapi/product/copy_config`。商品地址获取与采集入库由[其他操作](../test/fixtures/php-admin-source/src/api/product.js#L244)负责，仍待补。

[安装元数据](../audit/product-ensure-author-source-binding-20261026.json#L85)第 8098、8117、8388 行将平台分类 41 标为 `copy_product`，`system_product_copy_type` 的 1 表示一号通，2 表示 99Api。[SystemConfigServices.php 第 151 至 156、1849 至 1852 行](../audit/wechat-base-author-source-binding-20261027.json#L83)只在选项 2 展开 `copy_product_apikey`。

## 返回值

[控制器](../src/controllers/api/v1/AdminLegacyProductCopyConfigController.ts)读取唯一启用的平台分类及选择项。未取得旧控制器的完整成功响应。这里沿用原配置键并补充展示名称及密钥配置状态，字段约定如下。

| system_product_copy_type | provider | api_key_configured |
| ---: | --- | --- |
| 1 | 一号通 | null，第三方密钥不适用 |
| 2 | 99Api | 布尔值，表示平台历史密钥字段是否已填，缺项时为 false |

配置项的显示状态不用于选择服务商。只有平台定义生效，门店同名字段不参与。平台定义重复、分类错误、选择项缺失或不识别返回业务码 503。数据库只向 Worker 返回密钥是否已填，不传递原值。不会读取服务商账号、尝试认证、查询额度、发起商品采集或写入商品。返回值不证明服务已开通或凭据有效。

## 权限与验证

普通平台管理员需独立 `product_copy_config.view`、`product.manage` 和 `config.view`。数字菜单不代授独立权限，拒绝事业部和门店身份。使用已认证的后台会话，在可重复读的只读事务内复核权限和时限。拒绝查询参数、正文、租户或方法覆盖。禁止缓存，HEAD 无正文。

[合成 HTTP 测试](../test/admin-legacy-product-copy-config-http.test.ts)校验签入的桌面调用、配置元数据和服务源码摘要，覆盖两种服务商、空值、错误配置、权限撤销、敏感字段隔离、无外联与配置不变。
