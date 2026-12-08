<div align="center">

# Klync

**Native macOS Multi-Market K-Line Terminal · Market Hub · AI Berkshire Copilot · Live Menu Bar Ticker**

[English](README.md) · [简体中文](README.zh-CN.md)

[![macOS](https://img.shields.io/badge/macOS-13%2B%20Apple%20Silicon-111827?logo=apple)](https://www.apple.com/macos/)
[![Runtime](https://img.shields.io/badge/Runtime-Native%20AppKit%20%2B%20WKWebView-0ea5e9)](#architecture)
[![Bundle](https://img.shields.io/badge/DMG-~4.0%20MB%20Zero%20Electron-10b981)](#quick-start)
[![License](https://img.shields.io/badge/License-Apache--2.0-6366f1)](#license--credits)

</div>

---

**Klync** is a fast, local-first macOS market terminal built natively with **Objective-C / AppKit + WKWebView** and a persistent multi-threaded **Python 3** data, strategy, and AI research daemon. Zero Electron overhead, **~4.0 MB** DMG, strict local privacy, and 1-second live sync across **Crypto, US Equities (with Pre-Market / After-Hours / Overnight), A-Shares, HK Stocks, Forex, Spot Metals, and Crypto Market Cap / Dominance Indices**.

<p align="center">
  <img src="docs/images/chart-main.png" alt="Klync Pure Black Main Chart Workbench" width="100%">
</p>

## Highlights

### 1. Real-Time Multi-Market Terminal & Extended-Hours Tracking
- **1-Second Live Sync Across All Markets**:
  - **Crypto**: Combined WebSocket streams (**Binance, OKX, Kraken, Coinbase**) with auto-split pair search (`ETHBTC` → `ETH/BTC`, `BTCUSDT` → `BTC/USDT`).
  - **US Equities**: Live **Pre-Market (`盘前`)**, **After-Hours (`盘后`)**, and **Overnight (`夜盘`)** prices plotted as distinct color-coded horizontal dashed lines directly on the K-line canvas while keeping regular close candles honest.
  - **A-Shares & HK Stocks**: Full Chinese name, pinyin initials, and 6-digit code live search (`⌘K`), automatic company-name backfill, and Shanghai/Shenzhen indices (`SH000001`, `SZ399001`).
  - **Forex, Spot Metals & Crypto Macro Indices**: Built-in live quotes & multi-timeframe charts for `USDCNY`, `JPYCNY`, `HKDCNY`, `EURUSD`, `GOLD` (`XAU`), `XAGUSD` (`XAG`), `CL`, `BTC.D`, `ETH.D`, `TOTAL`, `TOTAL2`, `TOTAL3`, `STABLE.C`, and `STABLE.C.D` with automatic `T / B / %` and small-decimal precision formatting.
- **Instant Chart Switching**: Persistent Python daemon + HTTP/1.1 Keep-Alive/Gzip connection pooling + backend TTL coalescing + frontend Stale-While-Revalidate cache (**< 15 ms** instant cached switches).
- **Professional Charting**: Multi-tab + **1 / 2 / 4 split-screen layouts**, 16 drawing tools with magnet snapping & undo/redo, 27 built-in technical indicators, Bar Replay, local position cost line (`#8B5CF6`), price alerts with optional DingTalk push, and 4 synced themes (*Titanium Light*, *Cyber Obsidian*, *Pure OLED Black*, *Nordic Frost*).

---

### 2. Built-in Market Hub (`市场总览`, `⌘0`)
<p align="center">
  <img src="docs/images/market-hub.png" alt="Klync Built-in Market Hub Overview" width="100%">
</p>

- **Global Summary & Interactive Hero Chart**: Switchable live area chart (`上证综指`, `S&P 500`, `Nasdaq 100`, `恒生指数`, `TOTAL`, `USDCNY`, `GOLD`) with hover crosshair tooltips.
- **2×2 Macro Bento Grid**: Global major indices, Crypto Market Cap & Dominance bar (`BTC.D` / `ETH.D` / `STABLE.C.D` / `TOTAL3`), Forex & Commodities (`USDCNY`, `GOLD`, `CL`, `NG`, `HG`), and the **Official US Treasury 1M–30Y Yield Curve** (`home.treasury.gov`) with `10Y-2Y` spread & inversion alerts.
- **Market Movers (A-Shares / Crypto / US)**: Top Active, Top Gainers, Top Losers, and Most Volatile — click any row to open its K-line chart in 15 ms, or click `☆` / `✦` to star or ask AI directly.
- **7×24 Flash News & Weekly Economic Calendar**: Real-time category-filtered financial headlines paired with localized upcoming macro events.

---

### 3. Built-in AI Berkshire Research Copilot & Zero-Token Toolbox (`⌘J`)
<p align="center">
  <img src="docs/images/ai-berkshire.png" alt="Klync AI Berkshire Research Copilot Drawer" width="100%">
</p>

- **Powered by [`xbtlin/ai-berkshire`](https://github.com/xbtlin/ai-berkshire) (MIT)**: Bundles all **23 value-investing Skills** (Buffett · Munger · Duan Yongping · Li Lu) and **14 stdlib Python tools** (< 650 KB) right inside the app — with **1-click incremental GitHub hot-updates** in *Settings → AI Plugins* (`🔄` downloads only changed `skills/` & `tools/` without touching app signatures).
- **1-Click Live Data Packer (Zero Manual Copy-Paste)**: Clicking `✦` on any chart, watchlist row, Market Hub mover, or Menu Bar detail automatically packs **live K-line technicals (MA / RSI / volume ratio) + 5-year financials & valuation (`ashare_data.py` / `twstock_data.py`) + local holdings + crypto dominance snapshot** into a verified objective facts packet ready for AI (or 1-click copy to any external LLM).
- **Multi-Grid Auto-Follow & Inline Watchlist Switcher**: Automatically follows whichever pane you click in 2/4-pane split mode, remembers per-symbol conversations in-session, and lets you switch symbols inside the drawer without closing it.
- **4-Master Parallel Team & Multi-Protocol BYOK**: Bring your own key for **OpenAI, DeepSeek, Anthropic Claude, Google Gemini, OpenRouter, SiliconFlow, Ollama, or any OpenAI-compatible proxy** — with automatic `/models` fetching, fast/deep dual-model tiers, SSE streaming, automatic Tool Calling (`financial_rigor`, `terminal_value`, `ashare_data`, `twstock_data`), 4-master concurrent research (`investment-team`), and local Markdown report archiving.
- **Zero-Token Interactive Toolbox**: Run **10-Year IRR & Gordon Terminal PE matrix** (`terminal_value.py`), **A-Share / TW-Stock 5-Year Financials**, **28-Digit Decimal Calculator** (`financial_rigor.py`), and **Momentum + 6-Dim Value Stock Screener** (`stock_screener.py`) directly — no API key required.

---

### 4. Dual-Mode Custom Strategy & Indicator Studio (Pine v5 + Python)
<p align="center">
  <img src="docs/images/strategy-studio.png" alt="Klync Pine v5 and Python Strategy Studio" width="100%">
</p>

- **Pine Script v5 Common Subset & Local Python 3**: Write custom indicators and strategies (`ta.sma/ema/rma/wma/rsi/macd/bb/atr/supertrend/crossover/crossunder`, `plot`, `hline`, `plotshape`, `strategy.entry/close`).
- **On-Chart Signals & Trade Ledger**: Plots custom overlays, horizontal levels, and `▲ Buy` / `▼ Sell` markers directly on candles alongside live backtest metrics (Total Return, Win Rate, Max Drawdown, Profit Factor, and trade-by-trade log).
- **4 Built-in Templates**: Dual-EMA Crossover (Pine), SuperTrend (Pine), RSI Swing (Pine), and Bollinger Breakout (Python).

---

### 5. Native macOS Menu Bar Popover (`NSStatusItem` + Frosted Glass)
<p align="center">
  <img src="docs/images/menubar-popover.png" alt="Klync Pure Black Menu Bar Popover" width="360">
</p>

- **3-State System Menu Bar**: `Icon` / `Pinned Price` / `Auto-Rotate` live ticker.
- **Inline Mini K-Line, Holdings & `✦ AI` Launch**: Click any row to inspect an interactive mini K-line, edit local holdings inline, or jump straight to AI analysis in the main window.
- **Tactile Controls**: Group-filtered Bento P&L cards, right-click swipe-to-delete, drag-and-drop sorting & cross-group assignment, sort lock (`🔓`/`🔒`), privacy blur mode, and 1-click AI Market Snapshot copy.

---

## Quick Start

### Requirements
- macOS 13.0+ (Apple Silicon `arm64`)
- Xcode Command Line Tools (`xcode-select --install`)
- System Python 3 (`/usr/bin/python3`, pure stdlib — zero `pip` dependencies)

### Build, Package & Install to `/Applications`
```bash
git clone https://github.com/Kimura-X/Klync.git
cd Klync
./scripts/build-dmg.sh --install
```

This compiles the native Objective-C host, bundles the web UI, Python daemon, and AI Berkshire plugin into `work/client/staged/Klync.app`, packages `dist/Klync-macOS-arm64.dmg` (~4.0 MB) & `.zip`, installs to `/Applications/Klync.app`, and launches it.

### Build Only
```bash
python3 work/client/build.py
open work/client/staged/Klync.app
```

---

## Architecture

```text
Klync/
├── work/
│   ├── client/
│   │   ├── Main.m                # Native macOS AppKit window, NSStatusItem, NSPopover & daemon IPC
│   │   ├── build.py              # Native clang compiler, strict CSP injector & .app assembler
│   │   ├── market_request.py     # Persistent multi-threaded daemon, LRU cache & 1s batch quotes
│   │   ├── market_overview.py    # Concurrent Market Hub aggregator (indices, yield curve, movers, news)
│   │   ├── ai_research.py        # AI Berkshire plugin host, live context packer, tools & multi-LLM SSE
│   │   ├── strategy_engine.py    # Dual-mode Pine v5 subset & local Python strategy/backtest engine
│   │   ├── ai_berkshire/         # Lean bundled baseline from xbtlin/ai-berkshire (23 skills, 14 tools)
│   │   └── ui/                   # Chart workbench, Market Hub (overview.js), AI Copilot (ai-panel.js)
│   │                             # & Menu Bar popover (menubar.html, menubar.js)
│   └── market/
│       ├── feeds.py              # HTTP/1.1 Keep-Alive + Gzip pool & multi-market adapters
│       └── vendor/               # KLineChart v10 bundle & Apache-2.0 license/notice
├── scripts/
│   ├── build-dmg.sh              # One-command build, ad-hoc sign, DMG packager & installer
│   └── sync-berkshire.py         # Lean incremental upstream sync for AI Berkshire skills & tools
└── docs/images/                  # Pure Black Retina product screenshots
```

---

## Keyboard Shortcuts

| Action | Shortcut |
| --- | --- |
| Toggle Market Hub (`市场总览`) | `⌘0` |
| Toggle AI Berkshire Research Drawer (`AI 投研`) | `⌘J` |
| Quick Search / Switch Symbol (supports A-share Chinese & Pinyin) | `⌘K` or `/` |
| Previous / Next Watchlist Symbol | `↑` / `↓` |
| Force Refresh Current Chart / Market Hub | `⌘R` |
| New / Close Tab | `⌘T` / `⌘W` |
| Cycle Tabs / Jump to Tab 1–9 | `⌃Tab` · `⌘⇧[` / `⌘⇧]` · `⌘1`–`⌘9` |
| Toggle Watchlist Sidebar | `⌘B` |
| Reset Chart View / Go to Date / Price Alert | `⌥R` / `⌥G` / `⌥A` |
| Trend / Horizontal / Vertical / Fib / Channel | `⌥T` / `⌥H` / `⌥V` / `⌥F` / `⌥C` |
| Measure Range / Log / % / Inverted Scale | `Shift + Click` · `⌥L` / `⌥P` / `⌥I` |
| Run Strategy in Script Studio | `⌘↵` |
| Show All Shortcuts | `?` |

---

## Privacy & Local Storage

Klync is strictly **local-first** with zero telemetry or cloud accounts:
- **Workspace, drawings, watchlist & local holdings**: `~/Library/Application Support/KLineChart Local/workspace.json`
- **Saved AI research reports**: `~/Library/Application Support/KLineChart Local/ai-reports/`
- **API keys (Alpaca / LLM), custom sources, DingTalk webhook, strategy scripts & AI plugin hot-updates**: `~/.config/klinechart/` (`0600` owner-only permissions; all API calls execute from the Python backend and never expose credentials to WebView).
- **Strict WebView CSP**: Enforced at build time (`default-src 'none'; script-src 'self' file:`).

---

## Verification Tests

```bash
# Backend feed schema & history boundary checks
python3 -B work/check-fixtures.py

# UI & features regression checks (requires jsdom in NODE_PATH)
node work/check-ui.cjs
node work/client/check-features.cjs
```

---

## License & Credits

- Klync source code is licensed under the **Apache-2.0 License**.
- Interactive financial charting powered by [KLineChart](https://github.com/klinecharts/KLineChart) (Apache-2.0, `© lihu`). See `work/market/vendor/LICENSE` and `work/market/vendor/NOTICE`.
- Bundled value-investing skills & zero-dependency financial toolkits powered by [xbtlin/ai-berkshire](https://github.com/xbtlin/ai-berkshire) (MIT License). See `work/client/ai_berkshire/LICENSE`.
