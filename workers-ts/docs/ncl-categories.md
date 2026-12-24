# 平台商品和服务分类

平台分类来自 `view/common/ncl.json`。01–34 为商品，35–45 为服务。中文名称是导航简称。分类号和六位参考基本号都保留前导零，多个条目可以共用同一个基本号。未确认对应条目的项目只标类别。基本号不能代替商品 ID、SKU、商标注册号或数据库分类主键。

使用 [WIPO Nice Classification 主文件](https://www.wipo.int/classifications/nice/en/ITsupport/) 的 13-2027 预发布版（2027-01-01 生效）。此次采用的基本号也存在于 13-2026 主文件。更新时重新核对英文条目含义，同时更新独立目录 entries.js、catalog.json 及共用清单。前端测试会核对三者的一致性。

从 WIPO 的 MasterFiles 目录下载两个版本的 classification_top_structure 压缩包，在仓库根目录执行以下检查。脚本核对基本号是否存在及其所属类别，语义需另行审核。

```sh
python3 view/pc-ts/test/check-ncl.py /path/to/ncl-20260101-classification_top_structure-*.zip /path/to/ncl-20270101-classification_top_structure-*.zip
```

## 已有数据库

使用具备维护权限的 PostgreSQL 连接，将连接串通过环境变量 NCL_DATABASE_URL 提供给脚本。在 workers-ts 目录执行，使用 Node.js 24。

```sh
node scripts/ncl-categories.mjs --check
node scripts/ncl-categories.mjs --apply
node scripts/ncl-categories.mjs --check
```

检查与应用均会短暂锁定分类、商品、关联和优惠券表。检查只核对旧数据。应用在同一事务内重查、分配新 ID、核对新 ID 的历史引用、替换旧平台分类并验证 45 个根节点。回滚可能留下序列空号。供应商和门店分类保留。只允许空树或已知示例分类。遇到自定义分类、商品或优惠券等引用时停止，先核实业务归属，逐条迁移引用后再重试。已成功应用时重复执行不会重建。

发布后核对 GET /api/category 的 45 个根节点和显示顺序。商品筛选用接口返回的 id。旧版数据库未迁移时，商城提供 NCL 目录链接，避免把旧主键当成类号发给商品接口。前端发布和开发环境的初始化路由都不会替换已有数据库分类。
