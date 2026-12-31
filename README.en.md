<div align="center">

# Klync

**Market charts for macOS and Windows · Market Hub · AI Research · Live Ticker**

[简体中文](README.md) · **English**

[![macOS](https://img.shields.io/badge/macOS-13%2B%20Apple%20Silicon-111827?logo=apple)](https://www.apple.com/macos/)
[![Mac download](https://img.shields.io/github/v/release/Kimura-X/Klync?filter=v*&label=Mac&color=10b981)](https://github.com/Kimura-X/Klync/releases/latest)
[![Windows download](https://img.shields.io/badge/Windows%2011%20x64-v1.2.1-0078d4)](https://github.com/Kimura-X/Klync/releases/tag/windows-v1.2.1)
[![License](https://img.shields.io/badge/License-Non--Commercial%20Attribution-f59e0b)](#license--credits)

</div>

---

**Klync** is a local-first market terminal for crypto, US, mainland China and Hong Kong stocks, forex, spot metals, and crypto market cap and dominance indices. The Mac client uses AppKit and WKWebView. The Windows client uses WPF and WebView2. Both share chart and market logic, support encrypted backup transfers, and check separate update feeds. Trading is simulated only.

<p align="center">
  <img src="docs/images/chart-main.png" alt="Klync Pure Black Main Chart Workbench" width="100%">
</p>

## Download

Choose the package for your computer. Each platform has its own update channel. You can [transfer encrypted backups](#transfer-encrypted-backups-between-mac-and-windows) in either direction without matching version numbers.

| Package | Requirement | Direct Download |
| --- | --- | --- |
| **DMG Installer (Recommended)** | macOS 13.0+ · Apple Silicon (`arm64`) | [Klync-macOS-arm64.dmg](https://github.com/Kimura-X/Klync/releases/latest/download/Klync-macOS-arm64.dmg) |
| **ZIP Archive** | macOS 13.0+ · Apple Silicon (`arm64`) | [Klync-macOS-arm64.zip](https://github.com/Kimura-X/Klync/releases/latest/download/Klync-macOS-arm64.zip) |
| **Windows MSI Installer** | Windows 11 x64 · WebView2 | [Klync-Windows-x64.msi](https://github.com/Kimura-X/Klync/releases/download/windows-v1.2.1/Klync-Windows-x64.msi) |
| **All Releases** | — | [GitHub Releases](https://github.com/Kimura-X/Klync/releases) |

### Windows

**Windows users on 1.1.1 through 1.2.0 can update to 1.2.1 in Settings → Software Update.** Starting with 1.1.2, a notification in the top right lets you update now or skip the version.

> **⚠️ One manual upgrade for Windows 1.0.0, 1.0.1 and 1.1.0**
>
> These versions have a faulty updater. You can export an encrypted backup before upgrading. Save your workspace, fully quit Klync and run [Klync-Windows-x64.msi](https://github.com/Kimura-X/Klync/releases/download/windows-v1.2.1/Klync-Windows-x64.msi) under the same Windows account. Keep the old installation in place. Open Klync and confirm version 1.2.1. In-app updates are available again for future releases.

The [Windows 1.2.1 installer](https://github.com/Kimura-X/Klync/releases/tag/windows-v1.2.1) has a Chinese setup wizard with an optional desktop shortcut. The final page has “Launch Klync now” selected by default. The installer includes .NET and Python. If WebView2 is missing, install or repair the Evergreen runtime from [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/).

The MSI has no Authenticode signature. Check its SHA-256 against the release notes before installing. Check for updates in Workbench Settings → Software Update or from the system tray. The [Windows update channel](docs/windows-updates.md) verifies the signed manifest, file size and SHA-256.

Right-click the Klync tray icon and choose **显示悬浮球** to show a floating button. Drag it to move it, then click it to open or close the watchlist.

### macOS

**[Mac 1.5.2](https://github.com/Kimura-X/Klync/releases/tag/v1.5.2)** — Open the DMG and drag Klync on the left into Applications on the right. The app extracts its bundled Python runtime offline on first launch. Users do not need developer tools. The menu bar chart now loads earlier candles as you pan back.

**Upgrading from v1.3.2 or earlier** — Quit Klync with `⌘Q`, then download and replace it in Applications once. On v1.3.2 you can export an encrypted backup in Workbench Settings → Backup & Restore before upgrading.

**In-app updates** — Starting with v1.3.3, official builds check for updates every 12 hours by default. A red dot signals a new version. Open Workbench Settings → Software Update to read the release notes, ask for a reminder, skip the version or confirm installation. Klync verifies the signed feed and ZIP before installation.

> **First Launch Note**: Because the app is ad-hoc signed without paid Apple notarization, if macOS warns that the app is damaged or from an unidentified developer after dragging it to `/Applications`, run once in Terminal:
> ```bash
> xattr -cr /Applications/Klync.app
> ```

---

## Highlights

Start the optional tour on first launch, or use the question mark at the top right to revisit the guide, release notes and keyboard shortcuts. After an upgrade, scroll through the announcement to see the changes in each skipped version. Click **回放** or open **模拟交易 → 回放练习** in the footer. Drag with the left mouse button to browse history, then double-click a candle on the main chart to set the starting point. Press Esc to cancel selection.

### 1. Real-Time Multi-Market Terminal, Extended-Hours & Price Alert Lines
- **Chart intervals** Open ▾ in the toolbar and search for `8h` or `12M`. Select ★ to pin an interval. Indicators recalculate when the interval changes. Annual bars follow calendar years and the current year stays open. The menu reflects the feed and symbol. Saved tabs fall back to daily bars when available.
  - **8 hours** Binance and Alpaca use native bars. OKX, Kraken, Coinbase, Yahoo and international futures quoted by Yahoo combine 4-hour or hourly bars. Crypto intervals start at 00:00, 08:00 and 16:00 UTC.
  - **12 months** Alpaca uses native annual bars. Mainland stocks in automatic mode prefer Eastmoney annual bars. Manual provider selections are respected. Other supported feeds combine monthly or daily bars. Annual bars are unavailable for Kraken, Yahoo and CMC-based indices. Stablecoin supply `STABLE.C` uses independent DefiLlama history.
- **1-Second Live Sync Across All Markets**:
  - **Crypto**: Combined WebSocket streams (**Binance, OKX, Kraken, Coinbase**) with auto-split pair search (`ETHBTC` → `ETH/BTC`, `BTCUSDT` → `BTC/USDT`).
  - **US Equities**: Live **Pre-Market**, **After-Hours**, and **Overnight** prices plotted as distinct color-coded horizontal dashed lines on the K-line canvas while keeping regular candles accurate.
  - **A-Shares & HK Stocks**: Full Chinese name, pinyin initials, and 6-digit code search (`⌘K`), automatic company-name backfill, and Shanghai/Shenzhen indices (`SH000001`, `SZ399001`).
  - **Forex, Spot Metals & Crypto Macro Indices**: Built-in live quotes & charts for `USDCNY`, `JPYCNY`, `HKDCNY`, `EURUSD`, `GOLD`, `XAGUSD`, `CL`, `BTC.D`, `ETH.D`, `TOTAL`, `TOTAL2`, `TOTAL3`, `STABLE.C`, and `STABLE.C.D` with automatic `T / B / %` and small-decimal precision formatting.
- **On-Chart Price Alert Lines**: Color-coded dashed lines distinguishing **Upward Alert (`上涨提醒`)** vs **Downward Alert (`下跌提醒`)**, offscreen edge pinning, chart context-menu hide/show toggle, optional DingTalk webhook push, and automatic removal once triggered.
- **Professional Workbench**: Persistent Python daemon + LRU/SWR caching (**< 15 ms** cached switches), multi-tab + **1 / 2 / 4 split-screen layouts**, 16 drawing tools with undo/redo, 27 built-in technical indicators, Bar Replay, local position cost line, top-right gear Settings & native macOS `Klync → Settings… (⌘,)`.
- **Sudden price moves** Right-click a watchlist symbol or use the bell to search by symbol, name or pinyin initials. The default rule alerts you to a 3% rise or fall within five minutes. Each new move starts from the last trigger price. Where turnover data is available, an optional filter compares turnover per second with a baseline that excludes earlier alerts. Klync must be running and receiving quotes.
- **[Theme Workshop](docs/themes/README.md)** Preview 12 bundled themes from the theme menu. Apply a complete theme or change just the palette or layout. Start with one of five styles, adjust the watchlist, floating window and toolbar, and save your design in My Themes. Import and export files locally. Replay transitions in slow motion or at normal speed and compare the theme’s candle colors with your own.
- **Indicators and themes** Use the sliders in the indicator bar to edit the period and color of each moving average. Toggle the eye to hide or restore a line, then click Apply. The theme picker groups presets by light and dark mode.

---

### Copy one symbol

Use the copy icon in the chart toolbar or right-click a chart, split pane or watchlist row. Choose a symbol, timeframe and up to 20, 60, 120, 250 or 500 candles. Preview the latest quote and tab-separated OHLCV history with indicator values. The default includes MA, MACD, RSI and visible built-in indicators with their chart settings. You can also select chart indicators alone or exclude indicators. The snapshot omits positions and other symbols and requires no AI key.

### 2. Customizable Market Hub (`⌘0`)

- **Add or copy cards.** Click the pencil in the upper right, then Add Card. Browse the ten previews by category. Add any type more than once or use the copy icon to duplicate its settings. The quote summary is a regular card you can also move or remove.
- **Arrange the layout.** Drag the header to reorder. Drag either bottom corner to snap to one third, half, two thirds or full width. You can also use the width menu or focus the lower right handle and press the arrow keys. Even a lone card keeps its width. Narrow windows temporarily adapt to one or two columns. Choose Done to save locally, or Cancel or Esc to discard edits.
- **Market charts** support independent instruments, the last 30, 60 or 90 daily bars and inline area, line or candlestick controls. When daily bars lack valid OHLC values the card suggests switching to a line chart.
- **Quote summaries** offer price tiles, sparklines and compact lists. Each can follow the first six watchlist items, display a custom selection or show a category. Editing a summary leaves the watchlist unchanged.
- **Market movers** cover Shanghai and Shenzhen A shares, US stocks and Binance USDT spot pairs. Stock rankings try Sina Finance and Eastmoney, then Zizizaizai for A shares or Nasdaq for US stocks. US quotes may be delayed. The board filters warrants, rights and units using names and common symbol suffixes. Binance uses rolling 24-hour changes for pairs with trades. Rankings need no keys. Charts keep their existing feed settings.
- **Refresh and cache** Cards for the same market share requests. Stock results are cached for two minutes and crypto for one minute. A rate-limited provider pauses for at least 15 minutes while alternatives remain available. If all sources fail, the last successful result and its original time are shown for up to 96 hours for stocks or 15 minutes for crypto. Sample counts appear only for rankings calculated from full snapshots.
- **Watchlist movers** are available under Add Card → Personal. Rank all watched symbols with a percentage change or filter by market. Each board has its own market, direction and row limit (3, 6 or 10 per side). When a market feed fails, the card displays an error or labels the last successful result for that market.
- **Economic calendar** opens with upcoming releases from the US Bureau of Labor Statistics and Bureau of Economic Analysis, nearest first in Beijing time. Open the history tab for verified figures, reporting periods and official sources. A past scheduled time alone leaves results marked as unverified. Browse all releases by month or set each card’s initial tab and row count (3, 5 or 8). Offline schedules show their snapshot date.
- **Reference data** includes the Federal Reserve target range, Treasury yields and cross rates calculated from ECB reference rates. Choose the rate history range, toggle the yield chart and select currency pairs. Offline snapshots are dated.
- **Watchlist and local holdings** are optional cards with group, sorting, allocation and detail settings. Amounts start hidden on each visit. Totals require a quote and a known unit. Unrealized P&L also requires cost data. Removing a card preserves its underlying records. Simulator balances remain separate.

[Default layout](docs/images/market-hub.png) · [Card gallery](docs/images/market-hub-edit.png) · [Multiple charts](docs/images/market-hub-multi.png) · [Watchlist and holdings](docs/images/watch-holdings.png) · Screenshots use simulated quotes and holdings.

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
- In the list, click the copy icon once for the full watchlist and positions, regardless of the active filter. Privacy mode hides quantities, costs and profit or loss. In symbol details, the same button copies only that symbol’s latest quote, indicators and up to 60 candles for the selected timeframe. The mainland intraday view uses daily candles. Both actions stay in the popover. Buttons marked ↗ open the main window.

---

## Build from Source

```bash
git clone https://github.com/Kimura-X/Klync.git
cd Klync
./scripts/build-dmg.sh --install
```

Building requires macOS 13.0+ (Apple Silicon `arm64`), Xcode Command Line Tools (`xcode-select --install`), and Python 3.9+ with the standard `lzma` module.

Starting with 1.5.2, the Mac app uses only the bundled Python runtime. Klync verifies the cached runtime before reuse and restores it if missing or damaged. The tools above are only needed to build from source.

The first build downloads and verifies Sparkle and [standalone CPython](https://github.com/astral-sh/python-build-standalone/releases/tag/20260728). For offline builds, keep both original archives in `work/client/module-cache/`. See `mac_updates.py` and `mac_runtime.py` for the pinned filenames and SHA-256 values. Runtime licenses ship in `Contents/Resources/licenses/python/`.

---

## Architecture

```text
Klync/
├── work/
│   ├── client/
│   │   ├── Main.m                # Native AppKit window, Settings menu (⌘,), NSStatusItem & daemon IPC
│   │   ├── build.py              # clang and swiftc build, strict CSP injection and .app assembly
│   │   ├── market_request.py     # Persistent multi-threaded daemon, LRU cache & 1s batch quotes
│   │   ├── market_overview.py    # Market Hub cache and board access
│   │   ├── market_macro.py       # Official macro data and offline snapshots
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
- **Paper trading** opens below the chart from the footer or the chart context menu. Select market or limit next to the price, enter a quantity, amount or percentage, then preview and confirm. Fills open the positions view. Cancel pending orders under open orders and use the clock icon for past orders and fills.
  - **Layout** lets you dock the desk at the bottom, left or right. Use the diagonal arrow to open a separate trading window while the chart stays in the main window. Reopening restores your layout. In a side panel or the separate window, scroll to positions and orders.
  - **Replay practice** starts on a historical candle with 100,000 virtual units in a fresh account. Market orders fill at the displayed close. Resting limits start matching on the next bar. Starting from the separate window brings the main chart into focus. Double-click a candle or press Esc to return.
  - **Trading statistics** show realized profit and loss, win rate, fill count and the cumulative profit curve. Replay history holds up to 20 summaries. Delete a finished record individually without affecting the current session or the regular simulation account.
  - **Margin and contracts** support simulated longs and shorts. Crypto offers 2× and 3× margin and 1×, 2×, 3×, 5× and 10× linear contracts. US stocks via Alpaca offer 1× and 2× margin. Balances are separate by mode and currency. Positions are one-way with isolated margin. The simulator liquidates a position when its equity falls below 0.5% of the notional value. Contracts use spot prices. Funding, borrowing costs and share availability are omitted. Mainland and Hong Kong stocks retain cash trading only.
  - The mainland and Hong Kong stock pickers each show up to ten stocks by descending total market cap, with ties broken by code. They show the provider and local fetch time. Results are reused for five minutes. If refresh fails, a labeled cache is available for up to 24 hours, then only search remains. Watchlists and positions do not affect rank.
  - The regular spot ledger lives at `~/Library/Application Support/KLineChart Local/Paper/ledger.sqlite3`. Each currency starts with 100,000 units and resets independently. Simulated fees are 0.1% per side. Open buys reserve the limit value plus fees. Open sells reserve units. Cancellation releases the reservation.
  - Market orders use the preview quote, which expires 15 seconds after receipt. Limit orders fill in full at a qualifying quote from the same venue and symbol, even with the panel collapsed. Quotes can be delayed. No matching during replay, offline or after exit. Missed ticks are never reconstructed.
  - CNY covers ordinary Shanghai and Shenzhen shares, ChiNext and STAR. Indices are view-only and link to a stock picker. Buy in lots of 100, or at least 200 shares with one-share increments for STAR. Same-day purchases are locked until the next trading day. Limits use CNY 0.01 ticks and check daily price bands when provided by the feed.
  - Shanghai time 09:15–09:25 and 14:57–15:00 are simulated call auctions. Limit orders only. Cancellation is disabled from 09:20 until the opening call ends and throughout the closing call. Only observed opening or closing results can trigger simulated auction fills. Continuous sessions run 09:30–11:30 and 13:00–14:57. Lunch blocks submissions, cancellations and fills. At the close, the simulator waits up to one minute for the closing print and expires remaining orders. After-hours fixed-price orders, dynamic price collars, halt rules and queue priority are omitted.
  - HKD covers Hong Kong morning and afternoon trading. USD covers US regular hours with daylight saving time. Both allow whole shares and day orders, with early closes. Hong Kong board lots and auctions are not modeled. Missing Alpaca credentials can be saved locally from the chart error and the original chart reloads. Quote snapshots and historical charts can use different feeds.
  - Stock fills require a source timestamp within the correct session and at most 90 seconds old. Holiday coverage includes [mainland China](https://www.sse.com.cn/disclosure/dealinstruc/closed/) in 2026 and [Hong Kong](https://www.hkex.com.hk/Services/Trading-hours-and-Severe-Weather-Arrangements/Trading-Hours/Securities-Market) and [US equities](https://www.nyse.com/trade/hours-calendars) in 2026–2027. Other years display a warning and use weekday sessions only.
  - USD, USDT and USDC spot pairs on Binance, OKX and Kraken remain available around the clock. USD spot and US stocks share a virtual USD balance. The simulator omits market depth, actual fees, taxes and corporate actions. It never submits real orders or shares the ledger with holdings, AI or strategies.
- Workspace, drawings, watchlist, alerts & holdings: `~/Library/Application Support/KLineChart Local/workspace.json`
- Archived AI reports: `~/Library/Application Support/KLineChart Local/ai-reports/`
- API keys, custom feeds, DingTalk webhook, strategy scripts & AI plugin overrides: `~/.config/klinechart/` (`0600` owner-only permissions)

---

## Transfer encrypted backups between Mac and Windows

We recommend Mac v1.3.4 or later and Windows v1.0.0 or later. Both clients read and write the same `.klyncbackup` format. You can move between platforms in either direction or transfer to another computer on the same platform. Exporting leaves the original data in place. You transfer the file yourself. Klync does not sync computers automatically.

1. On the source computer, open **工作台设置 → 备份与恢复**, click **导出加密备份**, choose a destination and set a password of at least eight characters. Lost passwords cannot be recovered.
2. The backup includes watchlists and groups, drawings, indicators, alerts, holdings, layouts, preferences, strategy scripts, the paper trading ledger and local AI reports. Enable **同时迁移连接配置和密钥** before exporting to include custom feeds and connection settings and keys for Alpaca, AI and DingTalk. When disabled, those settings on the destination stay intact.
3. Copy the `.klyncbackup` file to the new computer. Click **选择备份文件** on the same screen, enter the password and review the summary. Only import trusted files. **确认替换** replaces the data within the backup's scope, removing local records absent from the backup. Review and re-enable restored strategies manually.

Before making changes, Klync saves a recovery copy with the same password in `~/Library/Application Support/KLineChart Local/Backups/` on Mac or `%LOCALAPPDATA%\Klync\Backups\` on Windows. To undo an import, click **查看自动备份** and restore the corresponding file.

Each backup is limited to 128 MiB and 10,000 configuration and report files combined. Caches, external key files, environment variables, AI plugin overrides and previous backups are excluded.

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
