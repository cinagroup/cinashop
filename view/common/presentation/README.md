# CinaShop 界面语言和外观

PC 商城、管理后台、供应商中心、客服工作台和 uni-app 共用这套偏好设置。PC 的海内目录可以直接从文件打开，也能独立切换。CinaSeek 登录配对页保留自己的语言和外观参数。

默认显示简体中文，外观跟随系统。浏览器将选择保存在同源的 localStorage 中，同源标签页通过 storage 事件同步。小程序和 App 使用 uni 的本地存储。存储不可用时仍可在当前页面切换。没有跨设备账号同步。

| 入口 | 切换位置 |
| --- | --- |
| PC 商城及海内目录 | 页面顶部的语言和外观选择器 |
| 管理后台、供应商中心 | 登录页及登录后顶栏的地球和外观图标 |
| 客服 | 两个登录页、会话列表和工作台 |
| H5、微信小程序及 App | 首页、个人中心、登录、注册、找回密码和扫码登录页 |

| 键 | 可用值 |
| --- | --- |
| `cinashop.language` | `zh-CN`、`zh-TW`、`en` |
| `cinashop.appearance` | `system`、`light`、`dark` |

## 新增界面文案

1. 使用简中原文作为键。在 `messages/<应用>.json` 中添加英文和繁中，跨应用复用的键放在 `messages/common.json`。繁中和原文相同可省略第二项。找不到译文时原样显示。海内目录另有可离线加载的 `pc-ts/public/hainei/translations.js`。
2. `plugin.mjs` 在 Vue 编译前处理静态文字、常见展示属性、提示框及部分状态标签。脚本中的动态按钮、图表、标题等应在计算属性或渲染时显式调用 `translate`。为插值保留编号，允许译文调整顺序。

   ```json
   {
     "共 {0} 项": ["Total: {0}", "共 {0} 項"]
   }
   ```

   ```ts
   import { computed } from 'vue'
   import { translate } from '@/presentation'

   const summary = computed(() => translate('共 {0} 项', rows.value.length))
   ```

3. 保持接口字段、提交值、筛选条件、货币和业务判断不变。将显示标签和实际选项值分开。不要翻译顾客输入、商品数据、聊天正文、富文本或动态店名。接口自定义文案需要由数据提供方提供多语言版本。
4. 新样式优先使用带浅色回退的变量，如 `color: var(--shop-ink, #333)`。底色用 `--shop-soft`、`--shop-surface` 和 `--shop-tint`，次要文字用 `--shop-muted`，边框用 `--shop-line`。PostCSS 会为既有中性色提供回退。图表、自定义渐变和图片需要单独检查明暗对比度。

## 验证

在仓库根目录使用 Node 24，先安装五个前端各自的依赖，再执行以下检查。

```sh
bash /home/cina/cinagroup/tools/validate-serial.sh node --test --test-concurrency=1 view/common/presentation/presentation.test.mjs
```

检查覆盖偏好读取、系统主题变化、跨标签同步、编译器输出的静态键、移动端导航标题、插值、原值保护和颜色回退。新增页面时另需核对动态文案和窄屏排版。预览时切换三种语言与三种外观，验证已填字段、活动筛选项和刷新后的偏好。小程序和 App 请在目标平台核对系统主题回调、导航和原生选择器。

移动端在应用启动时向 `startPreferences` 传入页面配置和词典。单独挂载页面的测试默认显示简中。需要验证原生导航和系统主题切换时，可在仓库根目录运行接口模拟测试。

```sh
bash /home/cina/cinagroup/tools/validate-serial.sh node --test --test-concurrency=1 view/uniapp-ts/scripts/presentation-runtime.test.cjs
```

## 译文来源

繁中初稿使用 OpenCC 的 s2twp 配置转换。英文初稿使用 Argos Translate 的离线中文到英文模型 `translate-zh_en-1_9` 生成，随后对导航、常用操作和业务术语作了修订。低频文案仍需按业务语境复核。运行时从本地词典取值，无需在线翻译服务。

英文模型基于 OPUS-MT，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名。Jörg Tiedemann and Santhosh Thottingal, *OPUS-MT — Building open translation services for the World*, EAMT 2020, Lisbon. Argos Translate 使用 OpenNMT 转换模型。
