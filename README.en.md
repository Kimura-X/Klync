<div align="center">

# Klync

**Native macOS Multi-Market K-Line Terminal · Market Hub · AI Research & Chart Copilot · Live Menu Bar Ticker**

[简体中文](README.md) · **English**

[![macOS](https://img.shields.io/badge/macOS-13%2B%20Apple%20Silicon-111827?logo=apple)](https://www.apple.com/macos/)
[![Release](https://img.shields.io/github/v/release/Kimura-X/Klync?label=Download&color=10b981)](https://github.com/Kimura-X/Klync/releases/latest)
[![Runtime](https://img.shields.io/badge/Runtime-Native%20AppKit%20%2B%20WKWebView-0ea5e9)](#architecture)
[![License](https://img.shields.io/badge/License-Non--Commercial%20Attribution-f59e0b)](#license--credits)

</div>

---

**Klync** is a fast, local-first macOS market terminal built natively with **Objective-C / AppKit + WKWebView** and a persistent multi-threaded **Python 3** data, strategy, and AI research daemon. Zero Electron overhead, **~4.0 MB** DMG, strict local privacy, and 1-second live sync across **Crypto, US Equities (with Pre-Market / After-Hours / Overnight), A-Shares, HK Stocks, Forex, Spot Metals, and Crypto Market Cap / Dominance Indices**.

<p align="center">
  <img src="docs/images/chart-main.png" alt="Klync Pure Black Main Chart Workbench" width="100%">
</p>

## Download (macOS Apple Silicon)

Download the latest native package directly from GitHub Releases (~4.0 MB, no Node / Electron / pip setup required):

| Package | Requirement | Direct Download |
| --- | --- | --- |
| **DMG Installer (Recommended)** | macOS 13.0+ · Apple Silicon (`arm64`) | [Klync-macOS-arm64.dmg](https://github.com/Kimura-X/Klync/releases/latest/download/Klync-macOS-arm64.dmg) |
| **ZIP Archive** | macOS 13.0+ · Apple Silicon (`arm64`) | [Klync-macOS-arm64.zip](https://github.com/Kimura-X/Klync/releases/latest/download/Klync-macOS-arm64.zip) |
| **All Releases** | — | [GitHub Releases](https://github.com/Kimura-X/Klync/releases) |

> **First Launch Note**: Because the app is ad-hoc signed without paid Apple notarization, if macOS warns that the app is damaged or from an unidentified developer after dragging it to `/Applications`, run once in Terminal:
> ```bash
> xattr -cr /Applications/Klync.app
> ```

---

## Highlights

### 1. Real-Time Multi-Market Terminal, Extended-Hours & Price Alert Lines
- **1-Second Live Sync Across All Markets**:
  - **Crypto**: Combined WebSocket streams (**Binance, OKX, Kraken, Coinbase**) with auto-split pair search (`ETHBTC` → `ETH/BTC`, `BTCUSDT` → `BTC/USDT`).
  - **US Equities**: Live **Pre-Market**, **After-Hours**, and **Overnight** prices plotted as distinct color-coded horizontal dashed lines on the K-line canvas while keeping regular candles accurate.
  - **A-Shares & HK Stocks**: Full Chinese name, pinyin initials, and 6-digit code search (`⌘K`), automatic company-name backfill, and Shanghai/Shenzhen indices (`SH000001`, `SZ399001`).
  - **Forex, Spot Metals & Crypto Macro Indices**: Built-in live quotes & charts for `USDCNY`, `JPYCNY`, `HKDCNY`, `EURUSD`, `GOLD`, `XAGUSD`, `CL`, `BTC.D`, `ETH.D`, `TOTAL`, `TOTAL2`, `TOTAL3`, `STABLE.C`, and `STABLE.C.D` with automatic `T / B / %` and small-decimal precision formatting.
- **On-Chart Price Alert Lines**: Color-coded dashed lines distinguishing **Upward Alert (`上涨提醒`)** vs **Downward Alert (`下跌提醒`)**, offscreen edge pinning, chart context-menu hide/show toggle, optional DingTalk webhook push, and automatic removal once triggered.
- **Professional Workbench**: Persistent Python daemon + LRU/SWR caching (**< 15 ms** cached switches), multi-tab + **1 / 2 / 4 split-screen layouts**, 16 drawing tools with undo/redo, 27 built-in technical indicators, Bar Replay, local position cost line, top-right gear Settings & native macOS `Klync → Settings… (⌘,)`, and 4 synced themes.

---

### 2. Built-in Market Hub (`⌘0`)
<p align="center">
  <img src="docs/images/market-hub.png" alt="Klync Built-in Market Hub Overview" width="100%">
</p>

- **Interactive Hero Chart**: Switchable live area chart (`SH000001`, `S&P 500`, `Nasdaq 100`, `HSI`, `TOTAL`, `USDCNY`, `GOLD`) with hover crosshair tooltips.
- **2×2 Macro Bento Grid**: Global indices, Crypto Market Cap & Dominance bar (`BTC.D` / `ETH.D` / `STABLE.C.D` / `TOTAL3`), Forex & Commodities, and the **Official US Treasury 1M–30Y Yield Curve** (`home.treasury.gov`) with `10Y-2Y` inversion warnings.
- **Market Movers (A-Shares / Crypto / US)**, **7×24 Flash News**, and **Weekly Economic Calendar**.

---

### 3. Built-in AI Berkshire Research & Chart Copilot (`⌘J`)
<p align="center">
  <img src="docs/images/ai-berkshire.png" alt="Klync AI Berkshire Research Copilot Drawer" width="100%">
</p>

- **Clean by Default**: All scattered AI shortcuts remain hidden until you configure a valid LLM API key in *Settings → AI Config*, keeping the chart workspace distraction-free.
- **Natural-Language Chart Copilot (with 1-Click Undo)**: Ask AI directly to set price alerts, draw Fibonacci retracements on the latest swing wave, plot pivot high/low trendlines or horizontal levels, add/remove watchlist tickers, open multi-chart daily grids, or adjust indicator parameters.
- **Powered by [`xbtlin/ai-berkshire`](https://github.com/xbtlin/ai-berkshire) (MIT)**: Bundles all **23 value-investing Skills** and **14 stdlib Python tools** (< 650 KB) with **1-click incremental GitHub hot-updates** in *Settings → AI Plugins*.
- **1-Click Live Data Packer + Key-Free Research Tools**: Packs K-line technicals, 5-year financials, **EastMoney F10 business segments / board review / official exchange filings**, and crypto dominance — plus key-free `web_search`, `ashare_filings`, and a curated verifiable 4-master quotes library (`master_quotes`). Sharing holdings requires a per-message selection and is disabled in privacy mode.
- **Fullscreen Reading Mode & Multi-Protocol BYOK**: Supports **OpenAI, DeepSeek, Anthropic Claude, Google Gemini, OpenRouter, SiliconFlow, Ollama, and custom OpenAI-compatible endpoints** with live `/models` discovery, 4-master parallel team analysis, and local Markdown archiving.

---

### 4. Dual-Mode Strategy & Indicator Studio (Pine v5 + Python)
<p align="center">
  <img src="docs/images/strategy-studio.png" alt="Klync Pine v5 and Python Strategy Studio" width="100%">
</p>

- Supports **Pine Script v5 common subset** and **local Python 3 strategies**, plotting curves, `▲ Buy` / `▼ Sell` markers, and timestamped backtest snapshots, with 5 built-in sample templates (**for feature testing and demo purposes only — not financial advice**). Run again after market updates. Pine rejects assignments in conditional blocks and short orders.

---

### 5. Native macOS Menu Bar Popover
<p align="center">
  <img src="docs/images/menubar-popover.png" alt="Klync Pure Black Menu Bar Popover" width="360">
</p>

- 3-state menu bar (`Icon` / `Pinned Price` / `Auto-Rotate`), inline mini K-line expansion, inline holdings editor, drag-and-drop sorting, sort lock, privacy blur mode, and direct jump to main chart or AI analysis.

---

## Build from Source

```bash
git clone https://github.com/Kimura-X/Klync.git
cd Klync
./scripts/build-dmg.sh --install
```

Requirements: macOS 13.0+ (Apple Silicon `arm64`), Xcode Command Line Tools (`xcode-select --install`), and system Python 3 (stdlib only).

---

## Architecture

```text
Klync/
├── work/
│   ├── client/
│   │   ├── Main.m                # Native AppKit window, Settings menu (⌘,), NSStatusItem & daemon IPC
│   │   ├── build.py              # clang compiler, strict CSP injector & .app assembler
│   │   ├── market_request.py     # Persistent multi-threaded daemon, LRU cache & 1s batch quotes
│   │   ├── market_overview.py    # Concurrent Market Hub aggregator
│   │   ├── ai_research.py        # AI Berkshire host, web_search, F10 filings, quotes & Copilot actions
│   │   ├── strategy_engine.py    # Pine v5 subset & Python strategy/backtest engine
│   │   ├── ai_berkshire/         # Bundled baseline from xbtlin/ai-berkshire (23 skills, 14 tools)
│   │   └── ui/                   # Chart workbench, Market Hub, AI Copilot & Menu Bar popover
│   └── market/
│       ├── feeds.py              # HTTP/1.1 Keep-Alive + Gzip pool & multi-market adapters
│       └── vendor/               # KLineChart v10 bundle & Apache-2.0 license/notice
├── scripts/
│   ├── build-dmg.sh              # Build, ad-hoc sign, DMG packager & installer
│   └── sync-berkshire.py         # Incremental upstream sync for AI Berkshire skills & tools
└── docs/images/                  # Pure Black Retina product screenshots
```

---

## Privacy & Local Storage

Strictly **local-first** with zero telemetry or cloud accounts:
- Workspace, drawings, watchlist, alerts & holdings: `~/Library/Application Support/KLineChart Local/workspace.json`
- Archived AI reports: `~/Library/Application Support/KLineChart Local/ai-reports/`
- API keys, custom feeds, DingTalk webhook, strategy scripts & AI plugin overrides: `~/.config/klinechart/` (`0600` owner-only permissions)

---

## Disclaimer

> **Klync is strictly a local market charting and viewing tool. It does not execute trades and bears no responsibility for any user's trading decisions or profits/losses.**
> - All built-in strategy templates, backtest metrics, and AI research outputs are **for feature testing, syntax demonstration, and educational purposes only**, and do **not** constitute investment or financial advice.
> - Public free market feeds may experience delays or inaccuracies. Trade at your own risk.

---

## License & Credits

Klync is licensed under the **[Klync Non-Commercial Attribution License (v1.0)](LICENSE)** (`Copyright © 2026 Kimura-X`):

- **Free for Non-Commercial Use**: Free to download, run, study, modify, and build derivative works for personal, educational, or non-commercial purposes.
- **No Commercial Use**: Commercial use, paid distribution, bundling into commercial products, or commercial SaaS operation is prohibited without prior written authorization from the author.
- **Attribution Required**: Any derivative work or redistribution MUST preserve the [LICENSE](LICENSE) file and prominently credit the original author and repository:
  > `Based on Klync by Kimura-X (https://github.com/Kimura-X/Klync)`

### Third-Party Open-Source Credits
- Interactive financial charting powered by [KLineChart](https://github.com/klinecharts/KLineChart) (Apache-2.0, `© lihu`). See `work/market/vendor/LICENSE` and `work/market/vendor/NOTICE`.
- Bundled value-investing skills & zero-dependency financial toolkits powered by [xbtlin/ai-berkshire](https://github.com/xbtlin/ai-berkshire) (MIT License). See `work/client/ai_berkshire/LICENSE`.
