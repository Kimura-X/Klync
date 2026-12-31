<div align="center">

# Klync

**macOS 与 Windows 多市场 K 线工作台 · 市场总览 · AI 投研 · 行情浮窗**

**简体中文** · [English](README.en.md)

[![macOS](https://img.shields.io/badge/macOS-13%2B%20Apple%20Silicon-111827?logo=apple)](https://www.apple.com/macos/)
[![Mac 下载](https://img.shields.io/github/v/release/Kimura-X/Klync?filter=v*&label=Mac&color=10b981)](https://github.com/Kimura-X/Klync/releases/latest)
[![Windows 下载](https://img.shields.io/badge/Windows%2011%20x64-v1.2.1-0078d4)](https://github.com/Kimura-X/Klync/releases/tag/windows-v1.2.1)
[![许可](https://img.shields.io/badge/许可-非商用%20%C2%B7%20二开需署名-f59e0b)](#开源许可协议)

</div>

---

**Klync** 是一款本地优先的多市场行情与 AI 投研终端，支持加密货币、美股、沪深 A 股、港股、外汇、现货贵金属与加密总市值和市占率指数。Mac 使用 AppKit 和 WKWebView，Windows 使用 WPF 和 WebView2。两端共享图表与行情逻辑，可通过加密备份双向迁移数据，分别检查软件更新。交易功能仅供模拟练习。

<p align="center">
  <img src="docs/images/chart-main.png" alt="Klync 极简纯黑主题主图工作台" width="100%">
</p>

## 下载安装

按电脑系统选择安装包。两个平台独立更新，可通过[加密备份](#mac-与-windows-之间的备份与恢复)双向迁移数据，无需对齐版本号。

| 安装包 | 架构要求 | 下载地址 |
| --- | --- | --- |
| **DMG 磁盘镜像（推荐）** | macOS 13.0+ · Apple Silicon (`arm64`) | [Klync-macOS-arm64.dmg](https://github.com/Kimura-X/Klync/releases/latest/download/Klync-macOS-arm64.dmg) |
| **ZIP 压缩包** | macOS 13.0+ · Apple Silicon (`arm64`) | [Klync-macOS-arm64.zip](https://github.com/Kimura-X/Klync/releases/latest/download/Klync-macOS-arm64.zip) |
| **Windows MSI 安装包** | Windows 11 x64 · WebView2 | [Klync-Windows-x64.msi](https://github.com/Kimura-X/Klync/releases/download/windows-v1.2.1/Klync-Windows-x64.msi) |
| **全部历史版本** | — | [GitHub Releases](https://github.com/Kimura-X/Klync/releases) |

### Windows

**Windows 1.1.1 至 1.2.0 可直接在「工作台设置 → 软件更新」升级到 1.2.1。** 从 1.1.2 开始，自动检查发现新版时还会在右上角提供「立即更新」和「跳过此版本」。

> **⚠️ Windows 旧版用户请注意**
>
> Windows 1.0.0、1.0.1 和 1.1.0 的自动更新组件存在缺陷。请先保存工作区并完全退出 Klync，使用原 Windows 账户手动安装一次 [Klync-Windows-x64.msi](https://github.com/Kimura-X/Klync/releases/download/windows-v1.2.1/Klync-Windows-x64.msi)，无需卸载旧版本。打开后确认版本号为 1.2.1，之后可继续使用应用内更新。升级前可先导出加密备份。

[Windows 1.2.1 正式版](https://github.com/Kimura-X/Klync/releases/tag/windows-v1.2.1) 的中文安装向导支持创建桌面快捷方式，成功页默认勾选「立即启动 Klync」。安装包已包含 .NET 和 Python。如提示缺少 WebView2，请从 [Microsoft 官网](https://developer.microsoft.com/microsoft-edge/webview2/) 安装或修复 Evergreen 运行时。

MSI 未使用 Authenticode 代码签名，请核对发布页上的 SHA-256。可在「工作台设置 → 软件更新」或系统托盘检查新版。应用通过 [Windows 独立通道](docs/windows-updates.md)验证更新清单签名、安装包长度和 SHA-256。

右键系统托盘中的 Klync 图标，选择「显示悬浮球」。拖动悬浮球调整位置，单击展开或收起自选行情。

### macOS

**[Mac 1.5.2](https://github.com/Kimura-X/Klync/releases/tag/v1.5.2)**　打开 DMG，在「夜盘行情」窗口中把左侧的 Klync 拖入右侧的「应用程序」文件夹。首次启动会离线解压内置 Python，无需安装开发者工具。悬浮窗图表向前拖动时可加载更早的历史 K 线。

**从 v1.3.2 或更早版本升级**　请先按 `⌘Q` 退出旧版，手动下载并替换「应用程序」中的 Klync。v1.3.2 用户可先在「工作台设置 → 备份与恢复」导出加密备份。

**应用内更新**　从 v1.3.3 起，正式版默认每 12 小时检查一次更新，发现新版时显示红点。打开「工作台设置 → 软件更新」可查看说明、稍后提醒、跳过或确认安装。安装前会验证更新清单和 ZIP 的签名。[更新与构建说明](docs/app-updates.md)

> **首次打开提示**：由于目前为本地自签（ad-hoc）打包、未经过 Apple 付费开发者公证，拖入「应用程序」后若 macOS 提示“已损坏”或“无法验证开发者”，在终端执行一次以下命令即可正常打开：
> ```bash
> xattr -cr /Applications/Klync.app
> ```

---

## 核心特性

首次打开时可选择「开始引导」或跳过。升级后，右上角会显示一次更新公告。跨版本升级时，可滚动查看中间各版的变化。点问号可重看操作引导、更新公告和快捷键。点「回放」或底栏的「模拟交易 → 回放练习」后，按住左键拖动查看历史，双击主图上的 K 线选定起点。按 Esc 取消选点。

### 1. 全市场每秒实时行情、美股盘外标线 & 价格提醒虚线
- **图表周期** 在顶栏点 ▾，搜索 `8h` 或 `12M`，点 ★ 固定。指标跟随 K 线周期重算。年线按自然年划分，当年会持续更新。周期菜单随行情源和标的变化，旧标签不再支持的周期优先切回日线。
  - **8 小时** 币安和 Alpaca 直接取原生 K 线。OKX、Kraken、Coinbase、Yahoo 和经 Yahoo 取价的国际期货使用 4 小时或 1 小时数据合成。加密货币按 UTC 00:00、08:00、16:00 划分。
  - **12 个月** Alpaca 直接取年线。沪深自动模式优先东方财富年线，手动指定行情源时沿用该设置。其余已支持的行情源用月线或日线合成。Kraken、Yahoo 和依赖 CMC 的指数不提供年线，稳定币总市值 `STABLE.C` 用 DefiLlama 的独立历史数据。
- **全品种开箱即用**：
  - **加密货币**：币安 / OKX / Kraken / Coinbase 多币种合并 WebSocket 实时推送，搜索自动补全无斜杠交易对（`ETHBTC` → `ETH/BTC`、`BTCUSDT` → `BTC/USDT`）。
  - **美股盘前 / 盘后 / 夜盘**：自动识别并实时推送美股盘外成交价，并在 K 线主图上以独立彩色虚线标注，同时保持常规收盘 K 线真实不失真。
  - **沪深 A 股 & 港股**：支持 `⌘K` 直搜 A 股中文简称、拼音首字母与 6 位代码并自动补全中文公司名；原生支持上证综指（`SH000001`）、深证成指（`SZ399001`）及港股恒指（`HSI`）。
  - **外汇、贵金属与加密市占率指数**：内置 `USDCNY`、`JPYCNY`、`HKDCNY`、`EURUSD`、`GOLD`（伦敦金）、`XAGUSD`（伦敦银）、`CL`（原油）及 `BTC.D`、`ETH.D`、`TOTAL`、`TOTAL3`、`STABLE.C`、`STABLE.C.D`，自动适配 `T / B / %` 与小数值高精度显示。
- **价格提醒主图虚线**：按涨跌语义色在主图绘制 **`🔔 ↑ 上涨提醒`** / **`🔔 ↓ 下跌提醒`** 水平虚线（支持超屏边缘吸附、图表右键随时隐藏/显示、到价触发提示音与钉钉推送后自动删除）。
- **专业看盘工作台**：常驻 Python 守护进程 + LRU/SWR 缓存（已缓存标的 **< 15 ms 瞬开**）、多标签页 + **1 / 2 / 4 多图分屏监控**、16 种画线工具与磁吸/撤销重做、27 种内置技术指标、K 线回放、本地持仓成本线、右上角常驻齿轮设置 & 原生菜单栏 `Klync → 设置… (⌘,)`。
- **异动通知**　右键自选标的选「添加监控警报」，或点铃铛搜索代码、名称和拼音首字母。默认 5 分钟内涨跌达到 3% 就提醒，触发后从新价格重新计算。支持成交额的行情源可按放量倍数过滤，计算基准时跳过已提醒的异动时段。检测需要 Klync 保持运行并收到可用行情。
- **[主题工坊](docs/themes/README.md)**　从顶部主题菜单预览 12 套精选主题，整套应用或单独更换配色、界面风格。以五种风格为基础调整自选列表、浮窗和工具栏，在「我的主题」保存作品。支持本地导入导出，无需上传。编辑时可慢放、原速重播切换动效，对比个人和主题的 K 线涨跌色。
- **指标与主题**　点指标栏的双滑杆，逐行设置均线周期和颜色。点小眼睛可单独隐藏或恢复一条线，最后点「应用」保存。主题菜单按深浅分组，浅色默认冷钛白，深色默认极简纯黑。

---

### 复制单个标的行情

点击图表工具栏的复制图标，或在图表、分屏、自选行右键选择「复制此标的行情」。可以搜索其他标的，无需切换当前图表或加入自选。

选择周期和近 20、60、120、250 或 500 根 K 线。预览包含最新报价、数据源、时区、开高低收、成交量和指标数值。默认附 MA、MACD、RSI 和图表已显示的内置指标，沿用图表参数。也可仅附图表指标或不带指标。历史数据使用制表符分列，数据不足时以实际根数为准。单个标的复制不含其他自选、持仓或盈亏，无需配置 AI。

### 2. 自定义市场总览（`⌘0`）

- **添加或复制**　点右上角的铅笔，选择「添加卡片」。可按行情、个人、宏观筛选十种卡片，每种都能重复添加。点卡片顶栏的复制图标可以沿用这张卡的设置，之后分别修改。首排行情速览也能移动、复制和删除。
- **调整布局**　拖动顶栏排序。向左右拖动底部任一角，宽度会吸附到 1/3、1/2、2/3 或整行。也可以用顶栏的宽度菜单或选中右下角后按方向键。单独一张卡片会保留所选宽度。小窗口临时按半行或整行显示，放大后恢复。点「完成」保存到本机，点「取消」或按 Esc 放弃修改。
- **市场走势**　可并排添加多张，分别选择标的、最近 30、60 或 90 根日线，直接在卡片里切换面积图、折线图、K 线图。缺少有效的开高低收数据时，K 线视图会提示改用折线图。
- **行情速览**　支持数字行情、迷你走势和紧凑列表。默认跟随自选前六项。点卡片上的「编辑」可以单独选择或调整标的顺序，也可指定全球指数、外汇与商品或加密货币分类。修改卡片不改变自选列表。
- **市场涨跌幅榜**　支持沪深 A 股、美股和加密现货。股票优先使用新浪财经的涨跌幅排行，必要时切换到东方财富，再尝试自在量化（A 股）或 Nasdaq 股票筛选器（美股）。美股报价可能延迟，榜单按证券名称和常见代码后缀排除权证、认股权和组合单位。币安现货按有成交的 USDT 交易对统计滚动 24 小时涨跌幅。各榜单均无需密钥，图表沿用原行情设置。
- **榜单刷新**　相同市场的卡片共享请求，股票榜缓存 2 分钟，加密现货榜缓存 1 分钟。数据源限流后至少暂停该源 15 分钟，其他可用源照常更新。全部失败时标明上次成功获取的时间，股票榜最多保留 96 小时，加密现货榜最多保留 15 分钟。卡片标注实际数据源，仅从全量报价计算时显示样本数。
- **自选涨跌幅榜**　在「添加卡片 → 个人」中添加。可查看全部自选或按市场筛选，只统计自选中有涨跌幅的标的。两类卡片可分别设置市场、榜单方向和每榜条数（3、6 或 10）。市场源不可用时会提示原因或标明同市场的上次结果。
- **财经日历**　默认按北京时间从近到远展示美国劳工统计局（BLS）和经济分析局（BEA）的精选日程。点「历史数据」可查看已核实的发布值、统计期和官方来源。超过计划时间但缺少结果时会标记「结果待核实」。点「全部日程」按月浏览。每张卡可单独设置默认页面和条数（3、5 或 8）。离线日程标明快照日期。
- **官方参考数据**　可以分别设置美联储利率历史年数、美国国债收益率曲线和欧洲央行参考汇率货币对。各卡片独立刷新，离线快照标明日期。
- **我的自选与本地持仓**　这两张卡片按需添加。可设置自选分组、排序和行数，选择是否显示持仓明细与资产分布。每次进入总览默认隐藏金额。缺少报价或计价单位不明确的持仓不计入合计，缺少成本的持仓不计入浮动盈亏。移除卡片不会删除自选或持仓记录。模拟交易账本独立保存。

[默认总览](docs/images/market-hub.png) · [添加卡片](docs/images/market-hub-edit.png) · [多图布局](docs/images/market-hub-multi.png) · [自选与持仓](docs/images/watch-holdings.png) · 截图使用模拟报价和持仓。

---

### 3. 内置 AI Berkshire 投研 & 图表操控副驾驶 (`⌘J`)
<p align="center">
  <img src="docs/images/ai-berkshire.png" alt="Klync AI Berkshire 投研抽屉" width="100%">
</p>

- **未配 Key 保持纯粹极简**：未配置有效大模型 API Key 时，全站自动隐藏所有分散的 AI 按钮，仅保留右上角 `✦ AI 投研` 入口；在 **设置 → AI 配置** 填入任意大模型 Key 保存后即刻解锁全部 AI 能力。
- **一句话让 AI 直接帮你操作图表（支持一键撤销）**：
  - 设价格预警：「帮我给 ETH 设置一个 1500 的价格预警」
  - 自动精准画线：「给 ETH 本次下跌画一个斐波那契」「给 ETH 最近两个低点和两个高点画趋势线」（自动读取真实 K 线摆动高低点，绝不编造坐标）
  - 管自选 / 多屏 / 调指标：「把贵州茅台、NVDA、SOL 加到自选」「同时打开 ETH、BTC、SOL 的日线」「把 MA 参数改成 5, 20, 60」
- **插件化集成 [`xbtlin/ai-berkshire`](https://github.com/xbtlin/ai-berkshire)（MIT）**：随包内置全部 **23 套价值投资 Skill** 与 **14 个零依赖 Python 工具**（总计 < 650 KB），在 **设置 → AI 插件** 中支持**一键增量热更新与回滚**。
- **实时客观数据包 + 联网搜索 + F10 公告 + 可核验四大师原话库**：
  - 点击 `✦` 自动并发打包 **K 线技术面 + A 股/台股 5 年财报估值 + 东方财富 F10 主营产品构成/毛利率/董事会经营评述/交易所最新公告 + 加密市占率快照**。持仓默认不随问题发送，可按次选择当前持仓或全部持仓。隐私模式下关闭持仓发送。
  - 内置免 Key **`web_search`**（东方财富资讯 + Google News + Bing）、**`ashare_filings`** 与已核验公开出处的 **`master_quotes`**（巴菲特 / 芒格 / 段永平 / 李录原话库）。
- **全屏沉浸阅读 & 多协议 BYOK**：支持右侧抽屉 / 全屏顶层标签页无缝切换、多屏自动跟随、抽屉内嵌自选快切，支持 **DeepSeek / OpenAI / Anthropic Claude / Google Gemini / OpenRouter / 硅基流动 / 本地 Ollama / 任意 OpenAI 兼容接口**（一键拉取 `/models` 模型列表、四大师并行会诊、研报本地归档）。

---

### 4. 自定义策略与指标工作室（Pine v5 常用子集 + Python 双模式）
<p align="center">
  <img src="docs/images/strategy-studio.png" alt="Klync Pine 与 Python 双模式策略工作室" width="100%">
</p>

- **双模式本地引擎**：支持编写或粘贴 **Pine Script v5 常用子集**（`indicator`、`strategy`、`input.*`、`ta.sma/ema/rma/wma/rsi/macd/bb/atr/supertrend/crossover/crossunder`、`plot`、`hline`、`plotshape`、`strategy.entry/close`）以及 **本地 Python 3 策略**。
- **主图买卖信号 + 自动回测**：直接在 K 线蜡烛上绘制自定义指标曲线与 **`▲ 买` / `▼ 卖`** 信号，并输出总收益率、胜率、最大回撤、盈亏比与逐笔开平仓明细。
- **内置 5 套示例模板（仅供功能测试与语法演示，不构成投资建议）**：双均线金叉死叉（Pine）、SuperTrend 超级趋势（Pine）、RSI 超买超卖波段（Pine）、缠论示例（Python）、布林带突破（Python）。
- Pine 暂不支持条件块内赋值和做空。回测与自定义曲线显示运行时快照，行情变化后请重新运行。详见[修复和回归清单](docs/Klync-fixes.md)。

---

### 5. 原生 macOS 顶部菜单栏悬浮窗
<p align="center">
  <img src="docs/images/menubar-popover.png" alt="Klync 极简纯黑主题菜单栏悬浮窗" width="360">
</p>

- **顶栏 3 态切换**：支持「仅图标 / 固定现价 / 自动轮播自选」。
- **浮窗内看图和管理持仓**　点击标的展开迷你 K 线，点击「＋持」就地录入持仓。大图、工作台设置和 AI 投研会打开主窗口。
- **一键复制**　在列表点复制，获取全部自选和持仓快照，分组或搜索不改变范围。隐私模式下会隐藏数量、成本和盈亏。在详情页点同一个按钮，只复制当前标的的最新价、所选周期近 60 根 K 线和指标，沪深分时页使用日线。两种操作都留在浮窗内。
- **顺手微交互**　按分组汇总盈亏、左滑删除、拖拽排序与跨组归类、排序锁和隐私打码。

---

## 从源码编译运行

### 环境要求
- macOS 13.0+（Apple Silicon `arm64`）
- Xcode Command Line Tools（`xcode-select --install`）
- 构建机需要 Python 3.9 或更高版本，含标准库 `lzma` 模块。

从 1.5.2 起，Mac 应用只使用随包内置的 Python。应用会校验并复用自己的缓存，缺失或损坏时自动重新解压。上述工具仅用于从源码构建。

首次构建会下载并校验 Sparkle 和 [CPython 独立发行包](https://github.com/astral-sh/python-build-standalone/releases/tag/20260728)。离线构建前请保留 `work/client/module-cache/` 中的两个原始归档。文件名和 SHA-256 分别见 `mac_updates.py`、`mac_runtime.py`。内置运行时的许可随应用放在 `Contents/Resources/licenses/python/`。

### 一键编译打包并安装到 `/Applications`
```bash
git clone https://github.com/Kimura-X/Klync.git
cd Klync
./scripts/build-dmg.sh --install
```

脚本会编译原生 AppKit 宿主、组装 `Klync.app` 并进行本机签名，然后安装到 `/Applications/Klync.app` 并启动。使用 `--install` 时保留现有的 `dist/` 产物。

### 仅本地编译运行
```bash
python3 work/client/build.py
open work/client/staged/Klync.app
```

---

## 项目架构

```text
Klync/
├── work/
│   ├── client/
│   │   ├── Main.m                # 原生 macOS 窗口、系统菜单 (⌘,)、NSStatusItem、NSPopover 与守护进程 IPC
│   │   ├── build.py              # clang 与 swiftc 编译、严格 CSP 注入与 .app 打包脚本
│   │   ├── market_request.py     # 常驻多线程守护进程、LRU 缓存与全市场 1 秒批量快照
│   │   ├── market_overview.py    # 市场总览缓存与榜单权限
│   │   ├── market_macro.py       # 官方宏观数据与离线快照
│   │   ├── ai_research.py        # AI Berkshire 插件宿主、F10/联网搜索、四大师原话库与 Copilot 操控工具
│   │   ├── strategy_engine.py    # Pine v5 常用子集 & 本地 Python 双模式策略与回测引擎
│   │   ├── ai_berkshire/         # 精简随包内置的 xbtlin/ai-berkshire（23 Skills + 14 Tools）
│   │   └── ui/                   # 主图表、市场总览 (overview.js)、AI 抽屉 (ai-panel.js)
│   │                             # 与菜单栏浮窗 (menubar.html, menubar.js)
│   └── market/
│       ├── feeds.py              # HTTP/1.1 Keep-Alive + Gzip 连接池与全市场行情适配
│       └── vendor/               # KLineChart v10 图表库与 Apache-2.0 许可声明
├── scripts/
│   ├── build-dmg.sh              # 一键编译、签名、生成 DMG 安装包与安装脚本
│   └── sync-berkshire.py         # 增量同步上游 AI Berkshire skills & tools 脚本
└── docs/images/                  # 极简纯黑主题高清产品截图
```

---

## 常用快捷键

| 功能 | 快捷键 |
| --- | --- |
| 打开工作台设置 | `⌘,` |
| 打开 / 关闭市场总览（Market Hub） | `⌘0` |
| 打开 / 关闭 AI 投研抽屉 / 全屏 | `⌘J` |
| 搜索 / 切换标的（支持 A 股中文名与拼音首字母） | `⌘K` 或 `/` |
| 切换上一只 / 下一只自选标的 | `↑` / `↓` |
| 强制刷新当前 K 线 / 市场总览 | `⌘R` |
| 新建 / 关闭标签页 | `⌘T` / `⌘W` |
| 切换标签页 / 跳转第 1~9 个标签页 | `⌃Tab` · `⌘⇧[` / `⌘⇧]` · `⌘1`–`⌘9` |
| 显示 / 隐藏右侧自选栏 | `⌘B` |
| 重置视图 / 跳至指定日期 / 新建价格预警 | `⌥R` / `⌥G` / `⌥A` |
| 趋势线 / 水平线 / 垂直线 / 斐波那契 / 价格通道 | `⌥T` / `⌥H` / `⌥V` / `⌥F` / `⌥C` |
| 标尺测距 / 对数 / 百分比 / 倒置价格轴 | `Shift + 点击` · `⌥L` / `⌥P` / `⌥I` |
| 在策略工作室中立即运行脚本 | `⌘↵` |
| 查看完整快捷键列表 | `?` |

---

## 隐私与本地存储

Klync 坚持**纯本地运行**，无云端账号、无埋点上报：
- **模拟交易** 从底栏或图表右键菜单展开。点价格旁的菜单选择市价或限价，按数量、金额或比例下单，预览后再确认。成交后直接查看持仓，挂单在「当前委托」中撤销。点时钟图标查看历史委托和成交记录。
- **交易布局** 点布局按钮选择底部、左侧或右侧。左右停靠时向下滚动查看持仓和委托。点旁边的斜箭头可独立开窗，再点反向箭头回到原停靠位置。收起后再次打开会沿用上次布局。
  - **回放练习** 双击主图上的历史 K 线开始。从独立窗口进入时，主图会自动获得焦点，选好起点或取消后交易窗口会重新显示。每次练习使用独立的 100,000 虚拟资金。市价单按当前收盘价成交，未成交的限价单从下一根 K 线开始撮合。
  - **交易统计** 查看已实现盈亏、胜率、成交笔数和累计盈亏曲线。「回放记录」最多保留 20 条有成交的练习摘要。选择已结束的记录，点击垃圾桶并确认即可单独删除，不影响进行中的练习和日常模拟账户。
  - **杠杆与合约** 加密货币支持 2、3 倍杠杆和 1、2、3、5、10 倍线性合约。Alpaca 美股支持 1、2 倍杠杆。两种模式均可模拟做多和做空，按模式和币种独立记账。单向逐仓的权益不足名义价值的 0.5% 时模拟强平。合约以现货价为参考，模拟不计资金费、利息或可借券数量。A 股与港股仅支持普通买卖。
  - 选择标的时，沪深 A 股和港股分别按行情源总市值从高到低列出最多 10 只股票，同市值按代码排序。显示来源和本机获取时间，5 分钟内复用。刷新失败时标记缓存，超过 24 小时则只保留搜索。自选和持仓不影响排名。
  - 日常现货模拟账本位于 `~/Library/Application Support/KLineChart Local/Paper/ledger.sqlite3`。每个币种初始 100,000，可分别重置。单边模拟费率 0.1%。挂买单冻结限价金额和手续费，挂卖单冻结数量。撤单释放冻结资金或数量。
  - 市价按预览时的报价成交，报价接收超过 15 秒即失效。限价单在同一市场、同一标的的最新报价满足限价时按该报价整笔成交。收起面板后仍会检查挂单，退出、回放或无报价期间暂停，恢复后不补算。行情可能延迟。
  - CNY 支持沪深主板、创业板和科创板个股。上证指数等仅供看盘，可点「选择沪深 A 股」查找个股。买入按 100 股整手申报，科创板从 200 股起按 1 股递增。当日买入部分下一交易日可卖。限价按 0.01 元校验，行情有明确涨跌停价时校验上下限。
  - 北京时间 09:15–09:25 和 14:57–15:00 模拟集合竞价，只接收限价委托，09:20 起的开盘竞价和整个收盘竞价不允许撤单。参考价不触发成交。使用收到的当日开盘价、收盘价近似判断。09:30–11:30、13:00–14:57 模拟连续竞价。午休不接单、不撤单、不成交。收盘后最多等一分钟接收收盘结果，未成委托过期。未模拟盘后固定价格交易、动态价格笼子、停复牌细则或真实队列。
  - HKD 模拟港股早市和午市，USD 美股只模拟美东常规时段，支持半日市、提前收市和美股夏令时。均按整数股和当日有效练习，未模拟港股每手股数和竞价。Alpaca 历史行情缺少密钥时，点「配置 Alpaca 密钥」即可在本机保存并重载原图。自选快照与历史 K 线可能来自不同接口。
  - 股票报价还需有相应交易时段的源时间，超过 90 秒或缺失会暂停成交。内置[沪深 2026 年](https://www.sse.com.cn/disclosure/dealinstruc/closed/)、[港股](https://www.hkex.com.hk/Services/Trading-hours-and-Severe-Weather-Arrangements/Trading-Hours/Securities-Market)及[美股](https://www.nyse.com/trade/hours-calendars) 2026–2027 年的休市表。其他年份仅校验工作日和时段，并在面板提示。
  - 币安、OKX、Kraken 的 USD、USDT、USDC 现货沿用全天模拟，美元现货和美股共用 USD 余额。所有市场均为本机手动练习，不模拟盘口深度、实际税费或除权分红，与本地持仓、策略和 AI 隔离，不提交真实订单。
- **工作区、画线、自选、价格提醒与本地持仓**：`~/Library/Application Support/KLineChart Local/workspace.json`
- **本地归档的 AI 投研报告**：`~/Library/Application Support/KLineChart Local/ai-reports/`
- **API 密钥（Alpaca / 大模型）、自定义数据源、钉钉推送、策略脚本与 AI 插件热更新**：`~/.config/klinechart/`（`0600` 仅当前用户可读，所有网络与大模型请求均在 Python 后台发出，密钥不暴露给前端页面）。
- **严格 WebView CSP**：编译期强制注入 `default-src 'none'; script-src 'self' file:`。

---

## Mac 与 Windows 之间的备份与恢复

建议使用 Mac v1.3.4 或更高版本和 Windows v1.0.0 或更高版本。两端共用 `.klyncbackup` 文件格式，支持 Mac 与 Windows 双向迁移，也支持同平台换机。导出后旧电脑上的数据仍会保留。备份文件由你自己传输，应用不会在两台电脑之间自动同步。

1. 在旧电脑打开「工作台设置 → 备份与恢复」，点击「导出加密备份」，选择保存位置并设置至少 8 个字符的密码。密码遗失后无法找回。
2. 默认包含自选和分组、画线、指标、提醒、持仓、布局与常规设置、策略脚本、模拟交易账本和本机 AI 研报。要一并带走自定义行情源、Alpaca、AI 和钉钉配置及密钥，请在导出前打开「同时迁移连接配置和密钥」。关闭时会保留新机上的这些配置。
3. 把 `.klyncbackup` 文件复制到新电脑，在同一页面点击「选择备份文件」，输入密码并核对预览。只导入可信文件。点击「确认替换」会覆盖备份范围内的本机数据，备份中缺少的记录也将移除。恢复后需手动启用策略。

确认后，Klync 会先使用本次密码为目标电脑上的原数据创建加密备份。Mac 保存在 `~/Library/Application Support/KLineChart Local/Backups/`，Windows 保存在 `%LOCALAPPDATA%\Klync\Backups\`。要撤销导入，点击「查看自动备份」，再按上述步骤恢复对应文件。

单份备份上限为 128 MiB，配置和研报合计最多 10,000 个文件。缓存、外部密钥文件、环境变量、AI 插件热更新代码和既有备份不随包迁移。

---

## 自动化测试

```bash
# 后端数据源结构与历史边界检查
python3 -B work/check-fixtures.py

# 前端图表与工作台回归校验（需在 NODE_PATH 中安装 jsdom）
node work/check-ui.cjs
node work/client/check-features.cjs
```

---

## 免责声明

> **Klync 仅为本地看盘、图表绘制与信息整理工具，不接入实盘交易，不介入任何使用者的交易决策与盈亏。**
> - 本项目内置的所有策略模板、回测统计结果及 AI 投研输出，**均仅供功能测试、语法演示与学习参考，不构成任何形式的投资建议或收益承诺**。
> - 公开第三方免费行情数据可能存在延迟、缺失或误差，请以交易所及持牌机构官方数据为准。市场有风险，决策需谨慎，盈亏自负。

---

## 开源许可协议

本项目采用 **[Klync 非商业署名许可协议（Klync Non-Commercial Attribution License v1.0）](LICENSE)**（`Copyright © 2026 Kimura-X`）：

- **允许免费使用**：个人、学习、研究与非营利目的可免费下载、运行、修改及二次开发。
- **禁止商业用途**：未经原作者书面授权，禁止以任何形式用于商业出售、付费分发、收费 SaaS、商业产品捆绑或盈利性商业运营。
- **二次开发必须标注版权**：若基于本项目进行二次开发或再分发，**必须完整保留 [LICENSE](LICENSE) 文件，并在项目 README、软件「关于」页面或显著文档位置清晰标注原作者版权与出处**：
  > `Based on Klync by Kimura-X (https://github.com/Kimura-X/Klync)`

### 第三方开源致谢
仓库内包含的第三方开源组件各自保留其原始开源协议：
- 交互式金融图表引擎基于 [KLineChart](https://github.com/klinecharts/KLineChart)（Apache-2.0，`© lihu`），许可与声明文件保留于 `work/market/vendor/LICENSE` 与 `work/market/vendor/NOTICE`。
- 内置价值投研方法论与零依赖财务计算工具集来自 [xbtlin/ai-berkshire](https://github.com/xbtlin/ai-berkshire)（MIT 许可证），许可文件保留于 `work/client/ai_berkshire/LICENSE`。
