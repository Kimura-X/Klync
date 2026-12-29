# Klync 本地主题

点击工具栏主题菜单底部的「主题工坊」可直接浏览作品，也可以从「工作台设置 → 图表外观 → 主题工坊」进入。主题库分为「内置」「我的主题」「主题工坊」三个标签页。新建或复制后可以编辑主题名称、基础配色和界面风格。可视化面板与 JSON 使用同一份草稿。每个颜色、排版、组件及动效选项旁的还原按钮会删除该项覆盖。全部还原会回到打开编辑器时的定义。

导入 [冰川薄荷](Glacier.klync-theme.json) 可体验旧配色文件。导入 [墨金终端](InkGold.klync-theme.json) 可比较应用范围。导入后先预览并保存到「我的主题」。同名文件建议另存副本，确认替换才会更新原条目。内置主题只读。

- **仅应用配色** 为默认选项。换用作品的基础色和颜色覆盖，保留工作台当前的风格、组件、排版和动效。工具栏快速切换也采用这个规则。
- **应用完整外观** 同时采用作品的风格和覆盖项。v1 文件只提供配色。可以在编辑器中添加界面风格并另存为 v2，原 v1 条目可继续导出。
- **撤销外观** 在图表外观设置或应用后的提示中可用。删除正在使用的条目要确认，浅色回到经典冷钛白，深色回到经典极简纯黑。也可以在设置中直接恢复默认。
- **K 线跟随主题** 由使用者单独开启。未提供的涨跌色沿用个人或市场配置。关闭后恢复原有颜色。主题只提供 MA 首条线的缺省颜色，手工设色和隐藏的指标线保持不变。预览中的演示开关独立于此选项。

## 浏览作品与准备投稿

「主题工坊」现有冰川薄荷和墨金终端两套作品。选择卡片后可以预览、复制编辑、导出或者安装。相同定义已安装时，可以直接打开对应的本地条目。删除本地条目不会移除工坊原作。

在「我的主题」选择作品并使用「导出投稿文件」。导出的文件只包含经过校验的主题定义。请自行核对作品名称是否适合公开。此版本使用随客户端提供的离线目录，不会自动上传、联网或登录账号。

编辑 v2 时，展开「自选与浮窗」「工具栏与按钮」「面板与弹窗」可以切换到对应的合成预览，窄窗口使用「查看预览」。组件选择来自客户端内置样式。交易操作、快捷键、网络地址、脚本、自定义样式表和外部资源均不属于主题协议。

## 文件约定

扩展名为 `*.klync-theme.json`，UTF-8，包含空白在内最多 16 KiB。根为对象。没有自定义资源、脚本或网址。拒绝未知字段、重复键、数组、非法类型、嵌套对象以外的扩展结构及越界值。字段名称和枚举大小写敏感。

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

两个客户端共用 `work/client/ui/theme-engine.js`。主页面通过宿主文件选择器收发 UTF-8 文本。导出重新生成白名单字段，默认文件名为 `Klync.klync-theme.json`。主题名不参与路径计算。预览只使用合成行情和空白模拟账户，不会保存交易。

工作区的 `appearance.theme` 始终仅保存四个基础标识之一。用户级 `appearance.followThemeCandles` 与文件分离。`themeWorkshop.items` 保存带本地 ID 的主题定义，`active` 与 `previous` 保存 ID 及实际使用的完整外观快照。保存作品和应用作品分别提交，覆盖已安装作品也必须重新应用才会影响工作台。工作区写入成功后再更新界面。

普通和包含连接的加密备份都随工作区携带主题，不依赖原文件。旧工作区无工坊字段时沿用原配色与经典风格。启动和恢复时逐条验证，跳过坏条目。当前引用失效则使用同组默认，不改变交易账本。旧客户端能识别基础配色，跨旧版本回写前建议保留原备份。应用版本和主题协议版本分别管理。

## 工坊目录

两端从应用的资源目录读取同一份 `theme-catalog.json`。宿主只接受无参数的 `theme_catalog` 请求，无法由主题指定目录、文件路径或网址。目录为 UTF-8 JSON 数组，每项是 `[作品编号, 主题文件原文字符串]`，限 64 项及 512 KiB。单件作品仍按 16 KiB 和 v1、v2 白名单校验。重复编号、损坏定义和不支持的版本会阻止该批目录展示，本地库仍可独立使用。

目录生成器位于 `scripts/build-theme-catalog.cjs`。用受信任的 Klync 工具读取经过审核的纯数据目录，命令 `node scripts/build-theme-catalog.cjs docs/themes` 将规范化快照写到标准输出。只读取同层的 `*.klync-theme.json` 常规文件。文件名去掉后缀、将驼峰转换为短横线后作为稳定编号，限 1–48 位小写字母、数字和短横线，首字符须是字母或数字。作品名可使用中文。不要执行投稿仓库提供的代码。

当前构建随附 `work/client/theme-catalog.json`，回归时对比样例生成结果。将来可以从审核过的主题仓库生成相同格式的目录。远端来源和投稿渠道需要在仓库启用时配置。旧版客户端会拒绝不认识的新字段。如需与旧版交换，请还原新增的覆盖项并使用原有枚举值。

## 离线核验

在仓库根目录配置 jsdom 与 .NET 后执行 `bash scripts/check-desktop.sh --no-restore`。真实 Chromium 的补充检查可在生成 Windows 测试资源后执行 `node tests/windows/theme-layout.cjs`，也集成在 Windows 检查的 `--browser` 选项中。用 `KLYNC_TEST_BROWSER` 指定浏览器，用 `KLYNC_TEST_SHOTS` 指向隔离的截图目录。Windows 11 上的系统文件选择器、WPF 窗口、WebView2、托盘及跨显示器 DPI 仍需真机检查。
