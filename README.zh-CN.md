<div align="center">

# Klync

**原生 macOS 多市场 K 线工作台 · 市场总览 · AI Berkshire 投研助手 · 菜单栏实时浮窗**

[English](README.md) · [简体中文](README.zh-CN.md)

[![macOS](https://img.shields.io/badge/macOS-13%2B%20Apple%20Silicon-111827?logo=apple)](https://www.apple.com/macos/)
[![架构](https://img.shields.io/badge/架构-原生%20AppKit%20%2B%20WKWebView-0ea5e9)](#项目架构)
[![体积](https://img.shields.io/badge/安装包-~4.0%20MB%20无%20Electron-10b981)](#快速开始)
[![许可证](https://img.shields.io/badge/许可证-Apache--2.0-6366f1)](#许可证与致谢)

</div>

---

**Klync** 是一款专为 macOS 打造的轻量化、本地优先多市场行情与投研终端，采用 **Objective-C / AppKit + WKWebView** 原生宿主与常驻多线程 **Python 3** 行情/策略/AI 后台构建。无 Electron 内存开销，DMG 安装包仅 **~4.0 MB**，支持 **加密货币、美股（含盘前/盘后/夜盘标线）、沪深 A 股、港股、外汇、现货贵金属与加密总市值/市占率指数** 的每秒实时同步看盘。

<p align="center">
  <img src="docs/images/chart-main.png" alt="Klync 极简纯黑主题主图工作台" width="100%">
</p>

## 核心特性

### 1. 全市场每秒实时行情 & 美股盘外标线
- **全品种开箱即用**：
  - **加密货币**：币安 / OKX / Kraken / Coinbase 多币种合并 WebSocket 实时推送，搜索自动补全无斜杠交易对（`ETHBTC` → `ETH/BTC`、`BTCUSDT` → `BTC/USDT`）。
  - **美股盘前 / 盘后 / 夜盘**：自动识别并实时推送美股盘外成交价，并在 K 线主图上以独立彩色虚线标注，同时保持常规收盘 K 线真实不失真。
  - **沪深 A 股 & 港股**：支持 `⌘K` 直搜 A 股中文简称、拼音首字母与 6 位代码并自动补全中文公司名；原生支持上证综指（`SH000001`）、深证成指（`SZ399001`）及港股恒指（`HSI`）。
  - **外汇、贵金属与加密市占率指数**：内置 `USDCNY`、`JPYCNY`、`HKDCNY`、`EURUSD`、`GOLD`（伦敦金）、`XAGUSD`（伦敦银）、`CL`（原油）及 `BTC.D`、`ETH.D`、`TOTAL`、`TOTAL3`、`STABLE.C`、`STABLE.C.D`，自动适配 `T / B / %` 与小数值高精度显示。
- **极速秒开**：常驻多线程 Python 守护进程 + HTTP/1.1 Keep-Alive/Gzip 长连接池 + 后台 LRU 去重缓存 + 前端 SWR 缓存，已缓存标的 **< 15 ms 瞬开**。
- **专业看盘工作台**：多标签页 + **1 / 2 / 4 多图分屏监控**、16 种画线工具与磁吸/撤销重做、27 种内置技术指标、K 线回放、本地持仓成本线、价格预警与可选钉钉机器人推送，以及 **4 套全端同步主题**（冷钛白 / 暗蓝科技 / 极简纯黑 / 北欧深蓝）。

---

### 2. 内置「市场总览（Market Hub）」(`⌘0`)
<p align="center">
  <img src="docs/images/market-hub.png" alt="Klync 内置市场总览" width="100%">
</p>

- **大盘走势主卡**：一键切换 `上证综指 / 标普 500 / 纳指 100 / 恒生指数 / 加密市值 TOTAL / 美元兑人民币 / 现货黄金`，带悬停十字线浮窗与「打开大图 ↗」。
- **2×2 宏观摘要 Bento 网格**：全球主要指数、加密总市值与 `BTC.D / ETH.D / STABLE.C.D / TOTAL3` 市占率分布条、外汇与大宗商品（黄金/白银/原油/天然气/铜），以及 **美国财政部官方 1M–30Y 国债收益率曲线**（含前日对比与 `10Y-2Y` 倒挂提醒）。
- **三市场异动榜单（A 股 / 加密货币 / 美股）**：最高成交额、涨幅榜、跌幅榜、波动最大 4 栏，点击任意标的 **15 ms 直达 K 线图**，行尾可一键 `☆` 加自选或 `✦` 发起 AI 分析。
- **7×24 实时快讯 & 本周财经日历**：支持按全部 / A 股 / 美股 / 加密 / 宏观筛选实时快讯，并同步展示北京时间本周重要宏观事件。

---

### 3. 内置 AI Berkshire 投研副驾驶 & 免 Key 工具箱 (`⌘J`)
<p align="center">
  <img src="docs/images/ai-berkshire.png" alt="Klync AI Berkshire 投研抽屉" width="100%">
</p>

- **基于 [`xbtlin/ai-berkshire`](https://github.com/xbtlin/ai-berkshire)（MIT）插件化集成**：随包精简内置全部 **23 套价值投资 Skill**（巴菲特 · 芒格 · 段永平 · 李录四大师方法论）与 **14 个零依赖 Python 工具**（总计 < 650 KB），并可在 **设置 → AI 插件** 中**一键增量热更新 GitHub 最新 `skills/` 与 `tools/`**（不破坏应用签名，支持随时回滚内置版）。
- **一键自动打包实时数据（告别手动整理喂 AI）**：在主图、自选行、市场总览榜单或菜单栏浮窗点击 **`✦`**，后台自动并发打包 **K 线技术面（均线/RSI/阶段涨跌/量比）+ A 股/台股 5 年财报与估值（`ashare_data.py` / `twstock_data.py`）+ 本机持仓成本盈亏 + 加密市占率快照**，直接喂给大模型（也可一键「复制数据包」粘贴给任意外部 AI）。
- **多屏自动跟随 & 抽屉内嵌自选快切**：开启多图分屏时，鼠标点选任意分屏窗口抽屉自动切换标的并恢复会话缓存；点击抽屉顶部标的名称即可在抽屉内直接搜索切换全部自选。
- **多协议自配 Key + 自动拉取模型列表**：在 **设置 → AI 配置** 中支持 **DeepSeek / OpenAI / Anthropic Claude / Google Gemini / OpenRouter / 硅基流动 / 本地 Ollama / 任意 OpenAI 兼容代理**，支持一键拉取 `/models` 下拉选模型、快/慢双模型分层、流式输出、自动 Tool Calling、四大师并行会诊（`investment-team`）与历史研报本地归档。
- **免 Key 可视化工具箱**：无需配置任何 API Key，可直接使用 **10 年 IRR 与终值 PE 推演矩阵（`terminal_value.py`）**、**A 股/台股一手财报估值直查**、**28 位高精度 Decimal 算式验算（`financial_rigor.py`）** 与 **60 日动量+6 维价值选股筛（`stock_screener.py`）**。

---

### 4. 自定义策略与指标工作室（Pine v5 常用子集 + Python 双模式）
<p align="center">
  <img src="docs/images/strategy-studio.png" alt="Klync Pine 与 Python 双模式策略工作室" width="100%">
</p>

- **双模式本地引擎**：支持编写或粘贴 **Pine Script v5 常用子集**（`indicator`、`strategy`、`input.*`、`ta.sma/ema/rma/wma/rsi/macd/bb/atr/supertrend/crossover/crossunder`、`plot`、`hline`、`plotshape`、`strategy.entry/close`）以及 **本地 Python 3 策略**。
- **主图买卖信号 + 自动回测**：直接在 K 线蜡烛上绘制自定义指标曲线与 **`▲ 买` / `▼ 卖`** 信号，并输出总收益率、胜率、最大回撤、盈亏比与逐笔开平仓明细。
- **内置 4 套开箱即用模板**：双均线金叉死叉（Pine）、SuperTrend 超级趋势（Pine）、RSI 超买超卖波段（Pine）、布林带突破策略（Python）。

---

### 5. 原生 macOS 顶部菜单栏悬浮窗
<p align="center">
  <img src="docs/images/menubar-popover.png" alt="Klync 极简纯黑主题菜单栏悬浮窗" width="360">
</p>

- **顶栏 3 态切换**：支持「仅图标 / 固定现价 / 自动轮播自选」。
- **浮窗内看图、录持仓 & 直达 AI**：点击任意行展开交互式迷你 K 线，点击 `＋持` 就地录入/管理持仓，点击 **`✦ AI`** 直接唤起主窗口发起 AI 分析。
- **顺手微交互**：按分组汇总盈亏的 Bento 卡片、右键左滑删除、拖拽排序与跨组归类、防误触排序锁（`🔓`/`🔒`）、隐私打码与一键复制 AI 行情快照。

---

## 快速开始

### 环境要求
- macOS 13.0+（Apple Silicon `arm64`）
- Xcode Command Line Tools（`xcode-select --install`）
- 系统自带 Python 3（`/usr/bin/python3`，纯标准库零第三方依赖）

### 一键编译打包并安装到 `/Applications`
```bash
git clone https://github.com/Kimura-X/Klync.git
cd Klync
./scripts/build-dmg.sh --install
```

脚本会自动编译原生 AppKit 宿主、组装 `Klync.app` 与 AI Berkshire 内置插件、进行本机签名、生成 `dist/Klync-macOS-arm64.dmg`（约 4.0 MB）与 `.zip` 安装包，并安装到 `/Applications/Klync.app` 后启动。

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
│   │   ├── Main.m                # 原生 macOS 窗口、NSStatusItem、NSPopover 与守护进程通信
│   │   ├── build.py              # clang 编译、严格 CSP 注入与 .app 打包脚本
│   │   ├── market_request.py     # 常驻多线程守护进程、LRU 缓存与全市场 1 秒批量快照
│   │   ├── market_overview.py    # 市场总览并发聚合（全球指数、美债曲线、榜单、快讯、日历）
│   │   ├── ai_research.py        # AI Berkshire 插件宿主、实时数据打包、工具沙箱与多协议流式引擎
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
| 打开 / 关闭市场总览（Market Hub） | `⌘0` |
| 打开 / 关闭 AI Berkshire 投研抽屉 | `⌘J` |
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
- **工作区、画线、自选与本地持仓**：`~/Library/Application Support/KLineChart Local/workspace.json`
- **本地归档的 AI 投研报告**：`~/Library/Application Support/KLineChart Local/ai-reports/`
- **API 密钥（Alpaca / 大模型）、自定义数据源、钉钉推送、策略脚本与 AI 插件热更新**：`~/.config/klinechart/`（`0600` 仅当前用户可读，所有网络与大模型请求均在 Python 后台发出，密钥不暴露给前端页面）。
- **严格 WebView CSP**：编译期强制注入 `default-src 'none'; script-src 'self' file:`。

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

## 许可证与致谢

- 本项目源代码采用 **Apache-2.0 许可证**。
- 交互式金融图表引擎基于 [KLineChart](https://github.com/klinecharts/KLineChart)（Apache-2.0，`© lihu`），许可与声明文件保留于 `work/market/vendor/LICENSE` 与 `work/market/vendor/NOTICE`。
- 内置价值投研方法论与零依赖财务计算工具集来自 [xbtlin/ai-berkshire](https://github.com/xbtlin/ai-berkshire)（MIT 许可证），许可文件保留于 `work/client/ai_berkshire/LICENSE`。
