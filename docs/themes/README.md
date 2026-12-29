# Klync 主题工坊

在「工作台设置 → 图表外观」点击「我的主题」管理本地主题。点击右侧的店铺图标，或在工具栏的主题菜单点击「主题工坊」，都能直接浏览「创意工坊」。进入后可在两个标签页之间切换。

| 页面 | 使用方式 |
| --- | --- |
| 我的主题 | 内置、本地创作、导入和从工坊添加的作品放在一起。卡片标明来源。点击「应用」直接使用，点击预览图看详情 |
| 创意工坊 | 点击「添加并应用」一次完成保存和切换。想先看看效果，可点预览图，再点「添加到我的主题」只保存。撤销外观会保留添加的作品 |

默认显示「整套主题」，颜色和界面风格一起换。只想小改时选「只换颜色」或「只换风格」。图表外观里的配色和界面风格仍然可以单独选择。快速切换深浅色会保留当前风格。

「我的主题」默认只保留冷钛白和极简纯黑，两套都不能删除。五种基础界面风格仍可单独选用。原有的[暗蓝终端](NightTerminal.klync-theme.json)、[北欧玻璃](NordGlass.klync-theme.json)、[白昼卡片](WhiteCards.klync-theme.json)可从创意工坊添加。[暗蓝科技](NightBlue.klync-palette.json)和[北欧深蓝](NordBlue.klync-palette.json)在「只换颜色」里。已有工作区继续使用原外观。

## 创建和试搭

1. 点右上角「创建」，从当前外观开始做整套主题、配色或界面风格。也可在作品详情中复制后编辑。内置作品只读。
2. 调整自选与浮窗、工具栏与按钮、面板与弹窗、字体与间距或切换动效。编辑单项时，预览区可试搭另一项。试搭只影响预览，保存和导出都只包含正在编辑的内容。
3. 点保存，将作品加入「我的主题」。选择「应用到工作台」后才会更改当前外观。修改已应用的作品时，工作台继续保留修改前的外观，重新选择该作品即可应用新版。

想借助 AI 时点「创建 → 用 AI 设计」。输入设计需求，点「复制给 AI」，将需求和格式说明一起粘贴到常用的 AI 工具，再导入生成的文件。Klync 不会主动调用模型或发送截图。

如果经常用同一个支持 Skill 的工具设计主题，展开「高级选项」后可点「复制 SKILL.md」，也可使用 [klync-theme-designer](klync-theme-designer/SKILL.md) 目录中的独立 Skill。安装后只需描述想法。需要核对规则时再展开「查看完整格式说明」。Skill 正文由主题引擎的 `designBrief()` 提供，回归会核对两份内容和示例文件。

可视化与 JSON 共用一份草稿，不能在编辑时切换文件类别。每项旁的还原按钮删除该项覆盖，全部还原会回到打开编辑器时的定义。展开组件分组可切换到相应的合成预览，窄窗口使用「查看预览」。

- **删除** 在「我的主题」卡片右下角。确认后只删除所选的本地作品，工坊原作和外部导入文件保留。正在使用的整套主题会按深浅切回极简纯黑或冷钛白。删除独立配色时保留当前风格，删除独立风格时恢复经典风格并保留配色。
- **撤销外观** 和 **恢复默认** 在「我的主题 → 整套主题」右上方。应用成功提示也能撤销切换。恢复默认会重置配色和风格，保留收藏的作品。撤销外观无法找回已删除的作品。
- **K 线跟随主题** 由使用者单独开启。未提供的涨跌色沿用个人或市场配置。关闭后恢复原有颜色。主题只提供 MA 首条线的缺省颜色，手工设色和隐藏的指标线保持不变。预览中的演示开关独立于此选项。

## 导入、导出与分享

在「我的主题」点作品预览图，选「导出分享」。对方可从工坊任一页面选择右上角「导入」，预览后添加到对应分类。风格和配色允许同名。同一分类重名时可另存副本，确认替换才会更新原条目。

| 类型与示例 | 后缀 | 文件内容 |
| --- | --- | --- |
| [轻阅卡片](Reading.klync-style.json) | `*.klync-style.json` | `schemaVersion: 1`、`kind: "style"`、`name`、`style`。可选 `appearance`、`components`、`animation`。禁止配色字段 |
| [雾松白](Mist.klync-palette.json) | `*.klync-palette.json` | `schemaVersion: 1`、`kind: "palette"`、`name`、`base`、`colors`。支持下表全部 12 个颜色键。禁止风格字段 |
| [冰川薄荷](Glacier.klync-theme.json)、[墨金终端](InkGold.klync-theme.json) | `*.klync-theme.json` | 保留原 v1 配色与 v2 完整主题，两者都不含 `kind` |

旧文件自动分类。v1 归入「只换颜色」，可提取独立配色或加入界面风格另存一套。v2 归入「整套主题」，可按需提取风格或配色。预览 v2 时默认整套应用，也能改为只换颜色。

## 自愿投稿

1. 在「我的主题」中打开本人创作或有权分享的本地导入作品，选「GitHub 投稿」。先核对名称和下方全部 JSON。主题文件不含工作区、本地路径、来源或投稿标记。
2. 点击「打开 GitHub 投稿草稿」后，系统浏览器会打开 [Klync 主仓库的 Issue 编辑页](https://github.com/Kimura-X/Klync/issues/new)。标题与作品数据包含在链接中，会发往 GitHub 并可能留在浏览历史里。登录后自行确认提交，Issue 内容和账号将公开。仅打开草稿不会发布。
3. 提交后可以点「我已在 GitHub 提交」做本地标记，之后可取消。编辑保存会清除标记。客户端不查询投稿记录或审核进度。

投稿与收录分开。维护者可检查作者是否有权分享、文件类型和版本是否合法，用可信的本地工具校验纯数据，再用合成行情检查可读性、布局和深浅色适配。不运行投稿中的代码。审核后由维护者手动将入选文件编入目录。创意工坊使用随应用打包的精选目录，添加作品会保留本地副本，暂不自动订阅更新。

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

### 边框与分隔线

编辑整套主题或界面风格时，展开「边框与分隔线」。面板边框控制图表与自选区的边界、卡片轮廓和浮窗概览框。列表分隔线控制标题、分组和列表行之间的横线。卡片布局使用卡片轮廓。两组都能选择无、淡、标准、加强或自定义，分别取色、输入色值或拖动不透明度滑块。点击颜色右侧的还原按钮可重新跟随配色。点击组名右侧的还原按钮可恢复该组默认值。

| components 字段 | 面板边框 | 列表分隔线 |
| --- | --- | --- |
| 预设 | `borders` 可选 auto / none / subtle / regular / strong | `dividers` 可选 none / subtle / regular / strong |
| 颜色 | `borderColor` 为 #RRGGBB | `dividerColor` 为 #RRGGBB |
| 不透明度 | `borderOpacity` 为 0–100 的整数 | `dividerOpacity` 为 0–100 的整数 |

不透明度为 0 时全透明，为 100 时完全不透明。指定百分比会覆盖预设强度，选 none 时隐藏该组线条。系统高对比度模式会优先保证可读性。手动设置的线色与不透明度保存在风格中，只换配色会保留它们。

极简和朱砂晨报默认使用淡线。旧作品仅填写 `dividers` 时继续同时控制两组。新作品如只调整分隔线，可写 `"borders": "auto"` 保留面板的风格默认值。例如，在 `components` 中设置蓝色边框和更淡的橙色分隔线。

```json
{
  "borders": "regular",
  "borderColor": "#2684FF",
  "borderOpacity": 60,
  "dividers": "subtle",
  "dividerColor": "#FF815C",
  "dividerOpacity": 20
}
```

编辑整套主题或配色时，保存按钮上方的「自动对比度保护」默认开启。画布和面板始终保留各自的底色。对比度不足时，开启保护会分别调整文字和标记的显示色，关闭后只列出对比度不足的字段，按原色显示。切换后预览立即更新，保存并应用后才改变工作台。

开关随每套配色在本地保存，单独换风格会沿用当前配色的选择。导出和分享只包含原始主题数据，导入时默认开启保护。K 线是否使用主题涨跌色仍由「K 线跟随主题」决定。

工具栏在空间有限时收起附加标签。模糊只用于局部表面，系统要求减少透明度或不支持模糊时使用实色。减少动态效果优先于作品设置。

## 存储与迁移

两个客户端共用 `work/client/ui/theme-engine.js`。主页面通过宿主文件选择器收发 UTF-8 文本。导出重新生成白名单字段，默认文件名由 `Klync` 加对应类型后缀组成。主题名不参与路径计算。预览只使用合成行情和空白模拟账户，不会保存交易。

工作区的 `appearance.theme` 始终仅保存四个基础标识之一。用户级 `appearance.followThemeCandles` 与文件分离。`themeWorkshop.items` 保存原主题与独立配色，`styleItems` 保存独立风格。`active` 与 `previous` 保存配色 `id`、风格 `styleId` 及完整外观快照 `look`。可选的 `bundleId` 标记完整主题提供的风格来源，选择独立风格或内置风格后解除关联。旧工作区沿用原有快照，无需重新安装作品。手动保存和应用相互独立。「添加并应用」在同一次工作区写入中完成两步。来源 `origin` 和用户标记 `submitted` 只保存在工作区，均不写入分享文件。工作区写入成功后再更新界面。

普通和包含连接的加密备份都随工作区携带主题，不依赖原文件。旧工作区无工坊字段时沿用原配色与经典风格。启动和恢复时逐条验证，跳过坏条目。独立配色或风格引用失效时只恢复对应部分的默认值，不改变交易账本。旧客户端能识别基础配色，跨旧版本回写前建议保留原备份。应用版本和主题协议版本分别管理。

## 工坊目录

两端从应用的资源目录读取同一份 `theme-catalog.json`。宿主只接受无参数的 `theme_catalog` 请求，无法由主题指定目录、文件路径或网址。目录为 UTF-8 JSON 数组，每项是 `[作品编号, 主题文件原文字符串]`，限 64 项及 512 KiB。单件作品按 16 KiB 和相应类型白名单校验。重复编号、损坏定义和不支持的版本会阻止该批目录展示，本地库仍可独立使用。

目录生成器位于 `scripts/build-theme-catalog.cjs`。用受信任的 Klync 工具读取经过审核的纯数据目录，命令 `node scripts/build-theme-catalog.cjs docs/themes` 将规范化快照写到标准输出。只读取同层的 `*.klync-theme.json`、`*.klync-style.json` 与 `*.klync-palette.json` 常规文件。文件名去掉后缀、将驼峰转换为短横线后作为稳定编号，限 1–48 位小写字母、数字和短横线，首字符须是字母或数字。作品名可使用中文。不要执行投稿仓库提供的代码。

当前构建随附 `work/client/theme-catalog.json`，回归时对比样例生成结果。创意工坊保留 [冰川薄荷](GlacierGlass.klync-theme.json)、[墨金终端](InkGold.klync-theme.json)、[雾松卡片](MistCards.klync-theme.json)，另有以下六套搭配。点卡片可以预览「自选与浮窗」「工具与弹窗」。想用同一配色比较布局，可以切到「只换风格」。

| 整套主题 | 自选 | 浮窗 | 工具栏 |
| --- | --- | --- | --- |
| [深海座舱](AeroDeck.klync-theme.json) | 深色玻璃列表，胶囊涨跌幅 | 双层行情卡片 | 图标和文字 |
| [杏桃手账](Apricot.klync-theme.json) | 浅色大字卡片，宽松行距 | 标准行情和走势图 | 纯图标 |
| [磷光雷达](CarbonSignal.klync-theme.json) | 深色紧凑表格，描边涨跌幅 | 专业行情，价格和涨跌幅并排 | 紧凑排列 |
| [朱砂晨报](DayPress.klync-theme.json) | 浅色大字列表，纯文字涨跌幅 | 迷你行情，隐藏走势图 | 纯图标 |
| [暮紫分格](DuskGrid.klync-theme.json) | 深色窄间距卡片，等宽字体 | 专业行情，价格和涨跌幅并排 | 紧凑排列 |
| [蓝晒图纸](FieldNotes.klync-theme.json) | 浅色宽行表格，等宽字体 | 标准行情和走势图 | 图标和文字 |

展示单项时优先使用独立文件，再补充整套主题中未重复的配色或风格。将来可以从审核过的主题仓库生成相同格式的目录。独立主题仓库启用后可迁移投稿地址。当前投稿始终指向主仓库，主题文件无法修改此地址。旧版客户端会拒绝不认识的新字段。如需与旧版交换，请还原新增的覆盖项并使用原有枚举值。

## 离线核验

在仓库根目录配置 jsdom 与 .NET 后执行 `bash scripts/check-desktop.sh --no-restore`。真实 Chromium 的补充检查可在生成 Windows 测试资源后执行 `node tests/windows/theme-layout.cjs`，也集成在 Windows 检查的 `--browser` 选项中。用 `KLYNC_TEST_BROWSER` 指定浏览器，用 `KLYNC_TEST_SHOTS` 指向隔离的截图目录。Windows 11 上的系统文件选择器、WPF 窗口、WebView2、托盘及跨显示器 DPI 仍需真机检查。
