# Klync 界面风格与配色

在「工作台设置 → 图表外观」分别选择配色和界面风格。切换浅色、深色或工具栏配色时，会沿用当前界面风格。「界面风格」下拉框列出经典、极简、专业终端、玻璃、卡片，以及「我的风格」分组中的已保存作品。

## 创建和试搭

1. 在图表外观中点「管理风格」，或从工具栏的「主题工坊」进入。内置、我的作品、主题工坊三个页面都有「配色」「界面风格」「组合与旧版」分类。
2. 选「界面风格 → 新建界面风格」，从当前外观开始。也可选一张卡片，点「复制并编辑」。内置作品只读。
3. 调整自选与浮窗、工具栏与按钮、面板与弹窗、字体与间距或切换动效。预览区可以「试搭配色」。若创建配色，可在预览区试搭不同界面风格。试搭只影响预览，保存和导出都只包含正在编辑的那一类设置。
4. 点保存，将作品加入「我的作品」。选择「应用到工作台」后才会更改当前外观。修改已应用的作品时，工作台继续保留修改前的外观，重新选择该作品即可应用新版。

可视化与 JSON 共用一份草稿，不能在编辑时切换文件类别。每项旁的还原按钮删除该项覆盖，全部还原会回到打开编辑器时的定义。展开组件分组可切换到相应的合成预览，窄窗口使用「查看预览」。

- **撤销外观** 可在设置或应用成功提示中使用。删除正在使用的独立风格会回到经典并保留配色。删除正在使用的独立配色会按深浅回到极简纯黑或冷钛白，并保留界面风格。「恢复默认」会重置两者。
- **K 线跟随主题** 由使用者单独开启。未提供的涨跌色沿用个人或市场配置。关闭后恢复原有颜色。主题只提供 MA 首条线的缺省颜色，手工设色和隐藏的指标线保持不变。预览中的演示开关独立于此选项。

## 导入、导出与分享

在「我的作品」选择作品，点「导出分享」。请核对作品名称是否适合公开。将导出的文件发给对方，对方在工坊任一分类选择「导入文件」，预览后保存到对应分类。风格和配色允许同名。同一分类重名时可另存副本，确认替换才会更新原条目。工坊使用随客户端提供的离线目录，不会自动上传、联网或登录账号。

| 类型与示例 | 后缀 | 文件内容 |
| --- | --- | --- |
| [轻阅卡片](Reading.klync-style.json) | `*.klync-style.json` | `schemaVersion: 1`、`kind: "style"`、`name`、`style`。可选 `appearance`、`components`、`animation`。禁止配色字段 |
| [雾松白](Mist.klync-palette.json) | `*.klync-palette.json` | `schemaVersion: 1`、`kind: "palette"`、`name`、`base`、`colors`。支持下表全部 12 个颜色键。禁止风格字段 |
| [冰川薄荷](Glacier.klync-theme.json)、[墨金终端](InkGold.klync-theme.json) | `*.klync-theme.json` | 保留原 v1 配色与 v2 完整主题，两者都不含 `kind` |

「组合与旧版」保留原文件。v1 可「提取配色」，也可在编辑器中加入风格并另存为 v2。v2 还可「提取风格」。提取后可单独命名、保存与导出。v2 默认仅应用配色，选择「应用完整外观」才会同时更换风格。离线目录会把兼容的旧作分别展示在对应分类中，安装单个部分只保存该部分。

## 文件约定

三种文件的内容须与后缀一致，均使用 UTF-8，包含空白在内最多 16 KiB。根为对象。拒绝未知字段、重复键、数组、非法类型、额外嵌套及越界值。字段名称和枚举大小写敏感。组件选择来自客户端内置样式，禁止脚本、自定义样式表、外部资源、网络地址、快捷键和交易操作。

下表列出原主题协议和独立作品复用的取值范围。独立作品的字段以各自的文件类型为准。

| 字段 | 含义 |
| --- | --- |
| schemaVersion | 必填，数字 1 或 2 |
| name | 必填，去首尾空白后 1–32 个 Unicode 码点。排除路径分隔符、文件名保留符号、控制字符和双向控制符 |
| base | 必填，light 冷钛白、black 极简纯黑、dark 暗蓝科技、nord 北欧深蓝 |
| colors | 必填对象。值均为 `#RRGGBB`，缺省项继承基础配色。v1 与 v2 支持 background、panel、text、muted、accent、grid、rise、fall。v2 另支持 axis、crosshair、crosshairLabel、ma |
| style | v2 必填，classic、minimal、terminal、glass、card |
| appearance、components、animation | 只在 v2 中允许，均为可选对象，省略字段继承相应风格的默认值 |

| 分组 | 字段与取值 |
| --- | --- |
| appearance | radius、dialogRadius 为 0–16 的整数。density、watchDensity、dialogSpacing 为 compact / regular / relaxed。shadow、dialogShadow 为 none / soft / raised。dialogBlur 为 none / soft / strong。numbers 为 tabular / monospace。textSize 为 small / regular / large。weight 为 regular / medium |
| components | watchlist 为 table / list / cards。popover 为 compact / standard / pro / cards。changeBadge 为 pill / plain / outline。panel 为 flat / card / translucent / glass。button 为 filled / outline / ghost。buttonShape 为 square / rounded / pill。toolbar 为 icons / labeled / compact。icons 为 outline / solid。priceLabel 为 solid / outline |
| animation | transition 为 none / fade / slide / zoom。speed 为 normal / fast |

解析顺序为基础色、作者颜色、风格预设、作者界面覆盖、用户偏好与辅助功能保护。低对比度触发警告或安全显示色，不改写作品文件。工具栏在空间有限时收起附加标签。模糊只用于局部表面，系统要求减少透明度或不支持模糊时使用实色。减少动态效果优先于作品设置。

## 存储与迁移

两个客户端共用 `work/client/ui/theme-engine.js`。主页面通过宿主文件选择器收发 UTF-8 文本。导出重新生成白名单字段，默认文件名由 `Klync` 加对应类型后缀组成。主题名不参与路径计算。预览只使用合成行情和空白模拟账户，不会保存交易。

工作区的 `appearance.theme` 始终仅保存四个基础标识之一。用户级 `appearance.followThemeCandles` 与文件分离。`themeWorkshop.items` 保存原主题与独立配色，`styleItems` 保存独立风格。`active` 与 `previous` 保存配色 `id`、风格 `styleId` 及完整外观快照 `look`。可选的 `bundleId` 标记完整主题提供的风格来源，选择独立风格或内置风格后解除关联。旧工作区沿用原有快照，无需重新安装作品。保存作品和应用作品分别提交，覆盖已安装作品也必须重新应用才会影响工作台。工作区写入成功后再更新界面。

普通和包含连接的加密备份都随工作区携带主题，不依赖原文件。旧工作区无工坊字段时沿用原配色与经典风格。启动和恢复时逐条验证，跳过坏条目。独立配色或风格引用失效时只恢复对应部分的默认值，不改变交易账本。旧客户端能识别基础配色，跨旧版本回写前建议保留原备份。应用版本和主题协议版本分别管理。

## 工坊目录

两端从应用的资源目录读取同一份 `theme-catalog.json`。宿主只接受无参数的 `theme_catalog` 请求，无法由主题指定目录、文件路径或网址。目录为 UTF-8 JSON 数组，每项是 `[作品编号, 主题文件原文字符串]`，限 64 项及 512 KiB。单件作品按 16 KiB 和相应类型白名单校验。重复编号、损坏定义和不支持的版本会阻止该批目录展示，本地库仍可独立使用。

目录生成器位于 `scripts/build-theme-catalog.cjs`。用受信任的 Klync 工具读取经过审核的纯数据目录，命令 `node scripts/build-theme-catalog.cjs docs/themes` 将规范化快照写到标准输出。只读取同层的 `*.klync-theme.json`、`*.klync-style.json` 与 `*.klync-palette.json` 常规文件。文件名去掉后缀、将驼峰转换为短横线后作为稳定编号，限 1–48 位小写字母、数字和短横线，首字符须是字母或数字。作品名可使用中文。不要执行投稿仓库提供的代码。

当前构建随附 `work/client/theme-catalog.json`，回归时对比样例生成结果。将来可以从审核过的主题仓库生成相同格式的目录。远端来源和投稿渠道需要在仓库启用时配置。旧版客户端会拒绝不认识的新字段。如需与旧版交换，请还原新增的覆盖项并使用原有枚举值。

## 离线核验

在仓库根目录配置 jsdom 与 .NET 后执行 `bash scripts/check-desktop.sh --no-restore`。真实 Chromium 的补充检查可在生成 Windows 测试资源后执行 `node tests/windows/theme-layout.cjs`，也集成在 Windows 检查的 `--browser` 选项中。用 `KLYNC_TEST_BROWSER` 指定浏览器，用 `KLYNC_TEST_SHOTS` 指向隔离的截图目录。Windows 11 上的系统文件选择器、WPF 窗口、WebView2、托盘及跨显示器 DPI 仍需真机检查。
