'use strict';

/* ============ Klync 市场总览（Market Hub） ============ */
let hubOpen = false;
let hubData = null;
let hubLoading = false;
let hubHeroKey = 'sh000001';
let hubMoverMarket = 'cn';
let hubNewsCat = 'all';
let hubCalHighOnly = true;
const hubMoverCache = new Map();
const hubHeroCache = new Map();
const hubPendingHeroes = new Set();
const hubPendingMovers = new Set();

const HUB_HERO_TABS = [
  ['sh000001', '上证综指'],
  ['sp500', '标普 500'],
  ['ndx', '纳指 100'],
  ['hsi', '恒生指数'],
  ['total', '加密市值'],
  ['usdcny', '美元/人民币'],
  ['gold', '现货黄金'],
];

function hubFmtNum(v, unit = '', isFx = false) {
  if (v == null || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  if (unit === 'B') {
    if (Math.abs(n) >= 1000) return (n / 1000).toFixed(2) + 'T';
    return n.toFixed(2) + 'B';
  }
  if (unit === '%') return n.toFixed(2) + '%';
  const a = Math.abs(n);
  const d = isFx ? (a < 0.1 ? 5 : 4) : (a >= 100 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 5 : 6);
  return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function hubFmtAmt(v, market) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (market === 'cn') {
    if (n >= 1e8) return (n / 1e8).toFixed(1) + '亿';
    if (n >= 1e4) return (n / 1e4).toFixed(0) + '万';
    return n.toFixed(0);
  }
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  return '$' + n.toFixed(0);
}

function hubFmtPct(v) {
  if (v == null || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
}

function hubPctClass(v, isCN = false) {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return 'flat';
  const up = n > 0;
  if (isCN) return up ? 'cn-up' : 'cn-down';
  return up ? 'up' : 'down';
}

function hubIsCNSource(src) {
  return src === 'ashare' || src === 'hkstock' || src === 'tencent';
}

function hubOpenChart(source, symbol, name) {
  if (!symbol) return;
  if (!markets[source] || (markets[source].kind && markets[source].kind !== source)) {
    const label = source === 'yahoo' ? 'Yahoo Finance' : (venueNames[source] || source);
    notify('请在设置的「数据源配置」中启用 ' + label + '，再查看 ' + symbol);
    return;
  }
  if (name && !searchAliases[symbol]) searchAliases[symbol] = name;
  closeMarketHub(false);
  switchTo({ source, symbol });
}

function isMarketHubOpen() { return hubOpen; }
window.isMarketHubOpen = isMarketHubOpen;

function openMarketHub(force = false) {
  if (typeof isAIFullscreen === 'function' && isAIFullscreen()) closeAIDrawer();
  hubOpen = true;
  const shell = document.querySelector('.shell');
  const hub = $('market-hub');
  if (shell) shell.classList.add('is-hub');
  if (hub) hub.hidden = false;
  if (typeof renderTabBar === 'function') renderTabBar();
  if (!hubData || force) {
    loadMarketHub(force);
  } else {
    renderMarketHub();
  }
}
window.openMarketHub = openMarketHub;

function closeMarketHub(rerenderTabs = true) {
  if (!hubOpen) return;
  hubOpen = false;
  const shell = document.querySelector('.shell');
  const hub = $('market-hub');
  if (shell) shell.classList.remove('is-hub');
  if (hub) hub.hidden = true;
  if (rerenderTabs && typeof renderTabBar === 'function') renderTabBar();
  requestAnimationFrame(() => { chart?.resize?.(); resizeMultiGrid?.(); });
}
window.closeMarketHub = closeMarketHub;

async function loadMarketHub(force = false) {
  if (hubLoading) return;
  hubLoading = true;
  renderMarketHub();
  const heroKey = hubHeroKey, moverMarket = hubMoverMarket;
  try {
    const res = await backendCall({
      op: 'market_overview',
      moverMarket,
      heroKey,
      force,
    });
    hubData = res;
    if (res?.hero?.key === heroKey) hubHeroCache.set(heroKey, res.hero);
    else hubHeroCache.delete(heroKey);
    if (res?.movers?.market === moverMarket) hubMoverCache.set(moverMarket, res.movers);
    else hubMoverCache.delete(moverMarket);
  } catch (e) {
    notify('市场总览加载失败：' + e.message);
  } finally {
    hubLoading = false;
    if (hubOpen) renderMarketHub();
  }
}

async function switchHubHero(key) {
  hubHeroKey = key;
  if (hubHeroCache.has(key) || hubPendingHeroes.has(key)) {
    renderMarketHub();
    return;
  }
  hubPendingHeroes.add(key);
  renderMarketHub();
  try {
    const res = await backendCall({ op: 'market_overview', only: 'hero', heroKey: key });
    if (res?.hero?.key === key) hubHeroCache.set(key, res.hero);
  } catch (e) {
    if (hubOpen && hubHeroKey === key) notify('走势加载失败：' + e.message);
  } finally {
    hubPendingHeroes.delete(key);
    if (hubOpen && hubHeroKey === key) renderMarketHub();
  }
}

async function switchHubMovers(market) {
  hubMoverMarket = market;
  if (hubMoverCache.has(market) || hubPendingMovers.has(market)) {
    renderMarketHub();
    return;
  }
  hubPendingMovers.add(market);
  renderMarketHub();
  try {
    const res = await backendCall({ op: 'market_overview', only: 'movers', moverMarket: market });
    if (res?.movers?.market === market) hubMoverCache.set(market, res.movers);
  } catch (e) {
    if (hubOpen && hubMoverMarket === market) notify('榜单加载失败：' + e.message);
  } finally {
    hubPendingMovers.delete(market);
    if (hubOpen && hubMoverMarket === market) renderMarketHub();
  }
}

function buildMiniSparkSvg(values, up) {
  const nums = (values || []).filter(Number.isFinite);
  if (nums.length < 2) return '';
  const min = Math.min(...nums), max = Math.max(...nums), span = max - min || 1;
  const w = 320, h = 64, pad = 4;
  const pts = nums.map((v, i) => [
    Number((pad + (i / (nums.length - 1)) * (w - pad * 2)).toFixed(1)),
    Number((pad + (1 - (v - min) / span) * (h - pad * 2)).toFixed(1)),
  ]);
  const line = 'M' + pts.map(p => p[0] + ' ' + p[1]).join(' L');
  const area = line + ` L${pts[pts.length - 1][0]} ${h} L${pts[0][0]} ${h} Z`;
  const color = up ? 'var(--up)' : 'var(--down)';
  const gid = 'hsp_' + Math.random().toString(36).slice(2, 8);
  return `<svg class="hub-spark-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${color}" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="${color}" stop-opacity="0.01"/>
    </linearGradient></defs>
    <path d="${area}" fill="url(#${gid})"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

function mountHeroChart(container, hero) {
  container.replaceChildren();
  const series = Array.isArray(hero?.series) ? hero.series : [];
  if (series.length < 2) {
    container.append(element('div', hubLoading || hubPendingHeroes.has(hubHeroKey) ? '正在加载走势数据…' : '暂无走势数据，请刷新重试', 'hub-empty'));
    return;
  }
  const vals = series.map(p => p[1]);
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const w = 880, h = 196, pl = 10, pr = 64, pt = 14, pb = 22;
  const iw = w - pl - pr, ih = h - pt - pb;
  const coords = series.map((p, i) => ({
    ts: p[0], val: p[1],
    x: pl + (i / (series.length - 1)) * iw,
    y: pt + (1 - (p[1] - min) / span) * ih,
  }));
  const isUp = (hero.pct ?? (vals.at(-1) - vals[0])) >= 0;
  const color = isUp ? 'var(--up)' : 'var(--down)';
  const dLine = 'M' + coords.map(c => c.x.toFixed(1) + ' ' + c.y.toFixed(1)).join(' L');
  const dArea = dLine + ` L${coords.at(-1).x.toFixed(1)} ${pt + ih} L${coords[0].x.toFixed(1)} ${pt + ih} Z`;
  const gid = 'hero_grad_' + Date.now();

  const yTicks = [max, min + span * 0.5, min];
  const gridHtml = yTicks.map((v, idx) => {
    const y = pt + (idx / 2) * ih;
    return `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${w - pr}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>
      <text x="${w - pr + 6}" y="${(y + 3.5).toFixed(1)}" fill="var(--muted)" font-size="10.5" font-family="ui-monospace,SFMono-Regular,Menlo,monospace">${hubFmtNum(v, hero.unit, hero.source === 'forex')}</text>`;
  }).join('');

  const xIdxs = [0, Math.floor(coords.length * 0.33), Math.floor(coords.length * 0.66), coords.length - 1];
  const fmtDate = ts => {
    const dt = new Date(ts);
    return `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getDate()).padStart(2, '0')}`;
  };
  const xTicksHtml = xIdxs.map(idx => {
    const c = coords[idx];
    return `<text x="${c.x.toFixed(1)}" y="${h - 4}" text-anchor="${idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}" fill="var(--muted)" font-size="10">${fmtDate(c.ts)}</text>`;
  }).join('');

  const wrap = element('div', undefined, 'hub-hero-svg-wrap');
  wrap.innerHTML = `<svg class="hub-hero-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${color}" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="${color}" stop-opacity="0.01"/>
    </linearGradient></defs>
    ${gridHtml}
    <path d="${dArea}" fill="url(#${gid})"/>
    <path d="${dLine}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <line class="hero-cross-x" x1="0" y1="${pt}" x2="0" y2="${pt + ih}" stroke="var(--accent)" stroke-dasharray="3 3" stroke-width="1" opacity="0"/>
    <circle class="hero-dot" cx="0" cy="0" r="4" fill="${color}" stroke="var(--bg)" stroke-width="2" opacity="0"/>
    ${xTicksHtml}
  </svg><div class="hub-chart-tip" hidden></div>`;

  const svg = wrap.querySelector('svg');
  const crossX = wrap.querySelector('.hero-cross-x');
  const dot = wrap.querySelector('.hero-dot');
  const tip = wrap.querySelector('.hub-chart-tip');

  svg.onmousemove = e => {
    const rect = svg.getBoundingClientRect();
    const rx = ((e.clientX - rect.left) / rect.width) * w;
    const ratio = Math.max(0, Math.min(1, (rx - pl) / iw));
    const idx = Math.round(ratio * (coords.length - 1));
    const ptItem = coords[idx];
    if (!ptItem) return;
    crossX.setAttribute('x1', ptItem.x.toFixed(1));
    crossX.setAttribute('x2', ptItem.x.toFixed(1));
    crossX.setAttribute('opacity', '0.75');
    dot.setAttribute('cx', ptItem.x.toFixed(1));
    dot.setAttribute('cy', ptItem.y.toFixed(1));
    dot.setAttribute('opacity', '1');
    const dt = new Date(ptItem.ts);
    const dStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    tip.textContent = `${dStr} · ${hubFmtNum(ptItem.val, hero.unit, hero.source === 'forex')}`;
    tip.hidden = false;
    const leftPct = Math.max(8, Math.min(82, ((ptItem.x / w) * 100)));
    tip.style.left = leftPct + '%';
  };
  svg.onmouseleave = () => {
    crossX.setAttribute('opacity', '0');
    dot.setAttribute('opacity', '0');
    tip.hidden = true;
  };
  container.append(wrap);
}

function mountYieldCurveChart(container, yc) {
  container.replaceChildren();
  const pts = Array.isArray(yc?.points) ? yc.points : [];
  if (pts.length < 2) {
    container.append(element('div', '国债收益率曲线加载中…', 'hub-empty'));
    return;
  }
  const allVals = pts.flatMap(p => [p.yield, p.prev].filter(Number.isFinite));
  const min = Math.floor((Math.min(...allVals) - 0.15) * 10) / 10;
  const max = Math.ceil((Math.max(...allVals) + 0.15) * 10) / 10;
  const span = max - min || 1;
  const w = 440, h = 158, pl = 38, pr = 16, pt = 14, pb = 26;
  const iw = w - pl - pr, ih = h - pt - pb;

  const coords = pts.map((p, i) => ({
    ...p,
    x: pl + (i / (pts.length - 1)) * iw,
    y: pt + (1 - (p.yield - min) / span) * ih,
    py: Number.isFinite(p.prev) ? pt + (1 - (p.prev - min) / span) * ih : null,
  }));
  const curLine = 'M' + coords.map(c => `${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' L');
  const prevCoords = coords.filter(c => c.py !== null);
  const prevLine = prevCoords.length > 1 ? 'M' + prevCoords.map(c => `${c.x.toFixed(1)} ${c.py.toFixed(1)}`).join(' L') : '';

  const yLevels = [max, (max + min) / 2, min];
  const grid = yLevels.map((v, i) => {
    const y = pt + (i / 2) * ih;
    return `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${w - pr}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>
      <text x="${pl - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--muted)" font-size="10">${v.toFixed(1)}%</text>`;
  }).join('');

  const xLabels = coords.map((c, i) => {
    if (i % 2 === 1 && i !== coords.length - 1 && c.tenor !== '2Y' && c.tenor !== '10Y') return '';
    return `<text x="${c.x.toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="var(--muted)" font-size="10">${c.tenor}</text>`;
  }).join('');

  const dots = coords.map((c, i) =>
    `<circle class="yc-dot" data-idx="${i}" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.6" fill="var(--accent)" stroke="var(--bg)" stroke-width="1.6"/>`
  ).join('');

  const wrap = element('div', undefined, 'hub-yc-wrap');
  wrap.innerHTML = `<svg class="hub-yc-svg" viewBox="0 0 ${w} ${h}">
    ${grid}
    ${prevLine ? `<path d="${prevLine}" fill="none" stroke="var(--muted)" stroke-opacity="0.45" stroke-dasharray="4 3" stroke-width="1.4"/>` : ''}
    <path d="${curLine}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
    ${xLabels}
  </svg><div class="hub-chart-tip" hidden></div>`;

  const svg = wrap.querySelector('svg');
  const tip = wrap.querySelector('.hub-chart-tip');
  svg.onmousemove = e => {
    const rect = svg.getBoundingClientRect();
    const rx = ((e.clientX - rect.left) / rect.width) * w;
    let best = coords[0], bestD = Infinity;
    for (const c of coords) {
      const d = Math.abs(c.x - rx);
      if (d < bestD) { bestD = d; best = c; }
    }
    const bp = Number.isFinite(best.diffBp) ? ` (${best.diffBp >= 0 ? '+' : ''}${best.diffBp}bp)` : '';
    tip.textContent = `美债 ${best.tenor}: ${best.yield.toFixed(2)}%${bp}`;
    tip.hidden = false;
    tip.style.left = Math.max(10, Math.min(72, (best.x / w) * 100)) + '%';
  };
  svg.onmouseleave = () => { tip.hidden = true; };
  container.append(wrap);
}

function makeStarBtn(source, symbol, name) {
  const asset = { source, symbol, ...(name ? { name } : {}) };
  const starred = typeof isFavorite === 'function' && isFavorite(asset);
  const btn = button(starred ? '★' : '☆', e => {
    e.stopPropagation();
    if (name && !searchAliases[symbol]) searchAliases[symbol] = name;
    changeFavorite(asset, 'all');
    const nowStar = isFavorite(asset);
    btn.textContent = nowStar ? '★' : '☆';
    btn.classList.toggle('is-starred', nowStar);
    notify(nowStar ? `已将 ${name || symbol} 加入自选` : `已从自选移出 ${name || symbol}`);
  }, 'hub-star' + (starred ? ' is-starred' : ''));
  btn.title = starred ? '从自选移出' : '加入自选列表';
  return btn;
}

function renderMarketHub() {
  const root = $('market-hub');
  if (!root) return;
  root.replaceChildren();

  const inner = element('div', undefined, 'hub-inner');

  /* ===== 顶栏 ===== */
  const head = element('div', undefined, 'hub-header');
  const headLeft = element('div', undefined, 'hub-head-left');
  headLeft.append(element('h1', '市场总览', 'hub-title'));
  const tsTxt = hubData?.ts
    ? ('更新于 ' + new Date(hubData.ts).toLocaleTimeString('zh-CN', { hour12: false }))
    : (hubLoading ? '正在同步全市场实时数据…' : '准备就绪');
  headLeft.append(element('span', tsTxt, 'hub-updated'));

  const headRight = element('div', undefined, 'hub-head-actions');
  const searchBtn = button('搜索标的 ⌘K', () => openSymbolSearch(), 'hub-btn');
  const refreshBtn = button(hubLoading ? '刷新中…' : '刷新数据', () => loadMarketHub(true), 'hub-btn');
  refreshBtn.disabled = hubLoading;
  const backBtn = button('返回 K 线 ↗', () => closeMarketHub(true), 'hub-btn primary');
  headRight.append(searchBtn, refreshBtn, backBtn);
  head.append(headLeft, headRight);
  inner.append(head);

  if (!hubData) {
    const skel = element('div', undefined, 'hub-loading-box');
    skel.innerHTML = '<span class="spinner"></span><span>正在聚合全球指数、加密市占率、美债曲线、异动榜单与 7×24 快讯…</span>';
    inner.append(skel);
    root.append(inner);
    return;
  }

  /* ===== 1. 顶部市场摘要 Hero 主卡 ===== */
  // Never let a late result for a different tab drive chart or AI actions.
  const hero = hubHeroCache.get(hubHeroKey) || (hubData.hero?.key === hubHeroKey ? hubData.hero : {});
  const heroCard = element('section', undefined, 'hub-card hub-hero-card');
  const heroTop = element('div', undefined, 'hub-hero-top');

  const heroInfo = element('div', undefined, 'hub-hero-info');
  const heroTitleRow = element('div', undefined, 'hub-hero-title-row');
  heroTitleRow.append(
    element('span', hero.title || '市场走势', 'hub-hero-name'),
    element('span', hero.ticker || '', 'hub-ticker-chip'),
  );
  const heroPriceRow = element('div', undefined, 'hub-hero-price-row');
  heroPriceRow.append(
    element('span', hubFmtNum(hero.price, hero.unit, hero.source === 'forex'), 'hub-hero-price'),
    element('span', hubFmtPct(hero.pct), 'hub-pct ' + hubPctClass(hero.pct, hubIsCNSource(hero.source))),
  );
  heroInfo.append(heroTitleRow, heroPriceRow);

  const heroRight = element('div', undefined, 'hub-hero-controls');
  const heroTabs = element('div', undefined, 'hub-pill-group');
  for (const [k, label] of HUB_HERO_TABS) {
    const b = button(label, () => switchHubHero(k), 'hub-pill');
    b.setAttribute('aria-pressed', String(hubHeroKey === k));
    heroTabs.append(b);
  }
  const openHeroBtn = button('打开大图 ↗', () => hubOpenChart(hero.source, hero.symbol, hero.title), 'hub-link-btn');
  const askHeroBtn = button('✦ 问 AI', () => openAIDrawer?.({ source: hero.source, symbol: hero.symbol, name: hero.title }, { autoRun: true }), 'hub-link-btn hub-ai-hero-btn');
  askHeroBtn.disabled = openHeroBtn.disabled = !hero.source || !hero.symbol;
  heroRight.append(heroTabs, askHeroBtn, openHeroBtn);
  heroTop.append(heroInfo, heroRight);

  const heroChartBox = element('div', undefined, 'hub-hero-chart');
  mountHeroChart(heroChartBox, hero);
  heroCard.append(heroTop, heroChartBox);
  inner.append(heroCard);

  /* ===== 2. 2×2 核心市场 Bento 摘要网格 ===== */
  const bento = element('div', undefined, 'hub-bento-grid');

  // 2A. 全球主要指数
  const idxCard = element('section', undefined, 'hub-card');
  idxCard.append(element('div', '全球主要指数', 'hub-card-title'));
  const idxList = element('div', undefined, 'hub-kv-list');
  for (const it of (hubData.indices || [])) {
    const r = element('div', undefined, 'hub-row');
    r.title = '点击预览走势，双击打开 K 线';
    r.onclick = () => {
      if (['sh000001', 'sz399001', 'hsi', 'sp500', 'ndx'].includes(it.key)) switchHubHero(it.key);
      else hubOpenChart(it.source, it.symbol, it.name);
    };
    r.ondblclick = () => hubOpenChart(it.source, it.symbol, it.name);
    const l = element('div', undefined, 'hub-row-l');
    l.append(element('span', it.name, 'hub-row-name'), element('span', it.ticker, 'hub-row-sub'));
    const rt = element('div', undefined, 'hub-row-r');
    rt.append(
      element('span', hubFmtNum(it.price), 'hub-row-price'),
      element('span', hubFmtPct(it.pct), 'hub-pct-sm ' + hubPctClass(it.pct, it.region === 'cn' || it.region === 'hk')),
    );
    r.append(l, rt);
    idxList.append(r);
  }
  idxCard.append(idxList);

  // 2B. 加密货币总市值与市占率
  const cry = hubData.crypto || {};
  const cryCard = element('section', undefined, 'hub-card');
  const cryHead = element('div', undefined, 'hub-card-head');
  cryHead.append(
    element('span', '加密总市值 · TOTAL', 'hub-card-title'),
    button('查看 TOTAL ↗', () => hubOpenChart('crypto_index', 'TOTAL', '加密总市值'), 'hub-link-btn'),
  );
  cryCard.append(cryHead);
  const cryBig = element('div', undefined, 'hub-big-metric');
  cryBig.append(
    element('span', hubFmtNum(cry.total?.price, 'B'), 'hub-big-val'),
    element('span', hubFmtPct(cry.total?.pct), 'hub-pct ' + hubPctClass(cry.total?.pct, false)),
  );
  cryCard.append(cryBig);
  if (cry.totalSpark?.length > 1) {
    const sp = element('div', undefined, 'hub-spark-box');
    sp.innerHTML = buildMiniSparkSvg(cry.totalSpark, (cry.total?.pct ?? 0) >= 0);
    cryCard.append(sp);
  }
  // 市占率分布条
  const btcD = Number(cry.btcD?.price) || 0;
  const ethD = Number(cry.ethD?.price) || 0;
  const stD = Number(cry.stableCD?.price) || 0;
  const otherD = Math.max(0, 100 - btcD - ethD - stD);
  const domBox = element('div', undefined, 'hub-dom-box');
  domBox.innerHTML = `<div class="hub-dom-bar">
    <span style="width:${btcD.toFixed(1)}%;background:#f59e0b" title="BTC.D ${btcD.toFixed(2)}%"></span>
    <span style="width:${ethD.toFixed(1)}%;background:#6366f1" title="ETH.D ${ethD.toFixed(2)}%"></span>
    <span style="width:${stD.toFixed(1)}%;background:#10b981" title="STABLE.C.D ${stD.toFixed(2)}%"></span>
    <span style="width:${otherD.toFixed(1)}%;background:var(--border)"></span>
  </div>`;
  const domLegend = element('div', undefined, 'hub-dom-legend');
  for (const [sym, label, val, col] of [
    ['BTC.D', 'BTC.D', btcD ? btcD.toFixed(2) + '%' : '—', '#f59e0b'],
    ['ETH.D', 'ETH.D', ethD ? ethD.toFixed(2) + '%' : '—', '#6366f1'],
    ['STABLE.C.D', '稳定币占比', stD ? stD.toFixed(2) + '%' : '—', '#10b981'],
    ['TOTAL3', 'TOTAL3', hubFmtNum(cry.total3?.price, 'B'), '#38bdf8'],
  ]) {
    const chip = button('', () => hubOpenChart('crypto_index', sym, label), 'hub-dom-chip');
    chip.innerHTML = `<i style="background:${col}"></i><span>${label}</span><b>${val}</b>`;
    domLegend.append(chip);
  }
  domBox.append(domLegend);
  cryCard.append(domBox);
  const spotList = element('div', undefined, 'hub-kv-list hub-compact');
  for (const s of (cry.spot || [])) {
    const r = element('div', undefined, 'hub-row');
    r.onclick = () => hubOpenChart(s.source, s.symbol, s.name);
    const l = element('div', undefined, 'hub-row-l');
    l.append(element('span', s.symbol, 'hub-row-name'), element('span', s.name, 'hub-row-sub'));
    const rt = element('div', undefined, 'hub-row-r');
    rt.append(element('span', hubFmtNum(s.price), 'hub-row-price'), element('span', hubFmtPct(s.pct), 'hub-pct-sm ' + hubPctClass(s.pct, false)));
    r.append(l, rt);
    spotList.append(r);
  }
  cryCard.append(spotList);

  // 2C. 外汇与大宗商品
  const fm = hubData.fxMetals || {};
  const fmCard = element('section', undefined, 'hub-card');
  const usdcny = (fm.fx || []).find(it => it.symbol === 'USDCNY');
  const fmHead = element('div', undefined, 'hub-card-head');
  fmHead.append(
    element('span', '外汇与大宗商品', 'hub-card-title'),
    button('查看 USDCNY ↗', () => hubOpenChart('forex', 'USDCNY', '美元/人民币'), 'hub-link-btn'),
  );
  fmCard.append(fmHead);
  if (usdcny) {
    const big = element('div', undefined, 'hub-big-metric');
    big.append(
      element('span', 'USDCNY', 'hub-ticker-chip'),
      element('span', hubFmtNum(usdcny.price, '', true), 'hub-big-val'),
      element('span', hubFmtPct(usdcny.pct), 'hub-pct ' + hubPctClass(usdcny.pct, false)),
    );
    fmCard.append(big);
  }
  if (fm.usdcnySpark?.length > 1) {
    const sp = element('div', undefined, 'hub-spark-box');
    sp.innerHTML = buildMiniSparkSvg(fm.usdcnySpark, (usdcny?.pct ?? 0) >= 0);
    fmCard.append(sp);
  }
  const fmList = element('div', undefined, 'hub-kv-list hub-compact');
  for (const it of [...(fm.fx || []).filter(x => x.symbol !== 'USDCNY').slice(0, 2), ...(fm.commodities || [])]) {
    const r = element('div', undefined, 'hub-row');
    r.onclick = () => hubOpenChart(it.source, it.symbol, it.name);
    const l = element('div', undefined, 'hub-row-l');
    l.append(element('span', it.name, 'hub-row-name'), element('span', it.symbol + (it.unit ? ' · ' + it.unit : ''), 'hub-row-sub'));
    const rt = element('div', undefined, 'hub-row-r');
    rt.append(
      element('span', hubFmtNum(it.price, '', it.source === 'forex'), 'hub-row-price'),
      element('span', hubFmtPct(it.pct), 'hub-pct-sm ' + hubPctClass(it.pct, false)),
    );
    r.append(l, rt);
    fmList.append(r);
  }
  fmCard.append(fmList);

  // 2D. 美国国债收益率曲线
  const yc = hubData.yieldCurve || {};
  const ycCard = element('section', undefined, 'hub-card');
  const ycHead = element('div', undefined, 'hub-card-head');
  ycHead.append(
    element('span', '美国国债收益率曲线', 'hub-card-title'),
    element('span', yc.date ? ('财政部 · ' + yc.date) : 'US Treasury', 'hub-row-sub'),
  );
  ycCard.append(ycHead);
  const ycStats = element('div', undefined, 'hub-yc-stats');
  if (Number.isFinite(yc.y10)) {
    ycStats.append(element('span', `10Y 美债 ${yc.y10.toFixed(2)}%`, 'hub-yc-pill'));
  }
  if (Number.isFinite(yc.spread10_2)) {
    const inv = yc.spread10_2 < 0;
    const spPill = element('span', `10Y-2Y 利差 ${yc.spread10_2 >= 0 ? '+' : ''}${yc.spread10_2.toFixed(2)}%${inv ? ' · 倒挂' : ''}`, 'hub-yc-pill' + (inv ? ' is-warn' : ''));
    ycStats.append(spPill);
  }
  ycCard.append(ycStats);
  const ycChartBox = element('div', undefined, 'hub-yc-chart-box');
  mountYieldCurveChart(ycChartBox, yc);
  ycCard.append(ycChartBox);
  if (yc.points?.length) {
    const ycTable = element('div', undefined, 'hub-yc-grid');
    for (const p of yc.points.filter(x => ['3M', '2Y', '5Y', '10Y', '30Y'].includes(x.tenor))) {
      const cell = element('div', undefined, 'hub-yc-cell');
      const bp = Number.isFinite(p.diffBp) ? `${p.diffBp >= 0 ? '+' : ''}${p.diffBp}bp` : '—';
      cell.innerHTML = `<span class="yc-t">${p.tenor}</span><b class="yc-v">${p.yield.toFixed(2)}%</b><span class="yc-b ${p.diffBp > 0 ? 'up' : p.diffBp < 0 ? 'down' : ''}">${bp}</span>`;
      ycTable.append(cell);
    }
    ycCard.append(ycTable);
  }

  bento.append(idxCard, cryCard, fmCard, ycCard);
  inner.append(bento);

  /* ===== 3. 市场异动榜单（A 股 / 加密货币 / 美股） ===== */
  const mvWrap = element('section', undefined, 'hub-section');
  const mvBar = element('div', undefined, 'hub-sec-head');
  mvBar.append(element('h2', '市场异动榜单', 'hub-sec-title'));
  const mvTabs = element('div', undefined, 'hub-pill-group');
  for (const [mk, label] of [['cn', '中国 A 股'], ['crypto', '加密货币'], ['us', '美股']]) {
    const b = button(label, () => switchHubMovers(mk), 'hub-pill');
    b.setAttribute('aria-pressed', String(hubMoverMarket === mk));
    mvTabs.append(b);
  }
  mvBar.append(mvTabs);
  mvWrap.append(mvBar);

  const mvData = hubMoverCache.get(hubMoverMarket) || (hubData.movers?.market === hubMoverMarket ? hubData.movers : null);
  if (mvData?.sampleSize) {
    const sample = hubMoverMarket === 'us'
      ? '按成交量、涨幅、跌幅各取前 80 名，筛选去重后共 ' + mvData.sampleSize + ' 只。成交额按最新价 × 成交量估算。'
      : '按成交额、涨幅、跌幅各取前 12 名，筛选去重后共 ' + mvData.sampleSize + ' 只。振幅按此样本排序。';
    mvWrap.append(element('div', sample, 'hub-updated'));
  }
  const mvGrid = element('div', undefined, 'hub-movers-grid');
  const mvCols = [
    ['active', hubMoverMarket === 'us' ? '样本估算成交额榜' : '最高成交额'],
    ['gainers', '涨幅榜 · 赢家'],
    ['losers', '跌幅榜 · 输家'],
    ['volatile', hubMoverMarket === 'crypto' ? '波动最大' : '样本振幅榜'],
  ];
  for (const [colKey, colTitle] of mvCols) {
    const c = element('div', undefined, 'hub-card');
    c.append(element('div', colTitle, 'hub-card-title'));
    const rows = mvData?.[colKey] || [];
    if (!rows.length) {
      const pending = hubLoading || hubPendingMovers.has(hubMoverMarket);
      c.append(element('div', pending ? '加载榜单中…' : '暂无榜单数据，请刷新重试', 'hub-empty'));
    } else {
      const list = element('div', undefined, 'hub-kv-list');
      for (const item of rows) {
        const isCN = item.source === 'ashare';
        const r = element('div', undefined, 'hub-row');
        r.onclick = () => hubOpenChart(item.source, item.symbol, item.name);
        const l = element('div', undefined, 'hub-row-l');
        const primary = isCN ? (item.name || item.symbol) : item.symbol;
        const sub = isCN
          ? (item.symbol + (colKey === 'active' ? ' · ' + hubFmtAmt(item.amount, 'cn') : colKey === 'volatile' && item.amp ? ' · 振幅 ' + item.amp.toFixed(1) + '%' : ''))
          : ((item.name && item.name !== item.symbol ? item.name : '') + (colKey === 'active' ? ' · ' + hubFmtAmt(item.amount, hubMoverMarket) : colKey === 'volatile' && item.amp ? ' · 振幅 ' + item.amp.toFixed(1) + '%' : '')).replace(/^ · /, '');
        l.append(element('span', primary, 'hub-row-name'), element('span', sub, 'hub-row-sub'));
        const rt = element('div', undefined, 'hub-row-r');
        const aiBtn = button('✦', e => {
          e.stopPropagation();
          openAIDrawer?.({ source: item.source, symbol: item.symbol, name: item.name }, { autoRun: true });
        }, 'hub-ai-btn');
        aiBtn.title = '一键 AI 投研分析 ' + (item.name || item.symbol);
        rt.append(
          element('span', hubFmtNum(item.price), 'hub-row-price'),
          element('span', hubFmtPct(item.pct), 'hub-pct-sm ' + hubPctClass(item.pct, isCN)),
          aiBtn,
          makeStarBtn(item.source, item.symbol, item.name),
        );
        r.append(l, rt);
        list.append(r);
      }
      c.append(list);
    }
    mvGrid.append(c);
  }
  mvWrap.append(mvGrid);
  inner.append(mvWrap);

  /* ===== 4. 7×24 实时快讯 & 本周财经日历 ===== */
  const bottomGrid = element('div', undefined, 'hub-bottom-grid');

  // 4A. 7×24 实时快讯
  const newsCard = element('section', undefined, 'hub-card');
  const newsHead = element('div', undefined, 'hub-card-head');
  newsHead.append(element('span', '7×24 实时快讯', 'hub-card-title'));
  const newsTabs = element('div', undefined, 'hub-pill-group');
  for (const [cat, label] of [['all', '全部'], ['cn', 'A 股'], ['us', '美股'], ['crypto', '加密'], ['macro', '宏观']]) {
    const b = button(label, () => { hubNewsCat = cat; renderMarketHub(); }, 'hub-pill');
    b.setAttribute('aria-pressed', String(hubNewsCat === cat));
    newsTabs.append(b);
  }
  newsHead.append(newsTabs);
  newsCard.append(newsHead);

  const newsList = element('div', undefined, 'hub-news-list');
  const filteredNews = (hubData.news || []).filter(n => hubNewsCat === 'all' || n.cat === hubNewsCat);
  if (!filteredNews.length) {
    newsList.append(element('div', '当前分类暂无快讯', 'hub-empty'));
  } else {
    for (const n of filteredNews.slice(0, 18)) {
      const item = element('div', undefined, 'hub-news-item' + (n.important ? ' is-hot' : ''));
      const meta = element('div', undefined, 'hub-news-meta');
      meta.append(element('span', n.time || '', 'hub-news-time'));
      if (n.important) meta.append(element('span', '⚡ 焦点', 'hub-news-hot'));
      item.append(meta, element('div', n.text, 'hub-news-text'));
      newsList.append(item);
    }
  }
  newsCard.append(newsList);

  // 4B. 本周财经日历
  const calCard = element('section', undefined, 'hub-card');
  const calHead = element('div', undefined, 'hub-card-head');
  calHead.append(element('span', '本周财经日历', 'hub-card-title'));
  const calToggle = button(hubCalHighOnly ? '仅高/中重要度' : '显示全部', () => {
    hubCalHighOnly = !hubCalHighOnly;
    renderMarketHub();
  }, 'hub-pill');
  calToggle.setAttribute('aria-pressed', String(hubCalHighOnly));
  calHead.append(calToggle);
  calCard.append(calHead);

  const calList = element('div', undefined, 'hub-cal-list');
  const rawCal = (hubData.calendar || []).filter(ev => !hubCalHighOnly || ev.impact === 'High' || ev.impact === 'Medium');
  const nowMs = Date.now() - 12 * 3600 * 1000;
  const calSorted = rawCal.filter(ev => {
    const t = Date.parse(ev.date);
    return !Number.isFinite(t) || t >= nowMs;
  }).slice(0, 16);
  const finalCal = calSorted.length ? calSorted : rawCal.slice(-16);
  if (!finalCal.length) {
    calList.append(element('div', '本周暂无匹配的宏观事件', 'hub-empty'));
  } else {
    for (const ev of finalCal) {
      const r = element('div', undefined, 'hub-cal-item');
      const dt = new Date(ev.date);
      const tStr = Number.isFinite(dt.getTime())
        ? `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
        : '';
      const impCls = ev.impact === 'High' ? 'imp-high' : ev.impact === 'Medium' ? 'imp-med' : 'imp-low';
      const top = element('div', undefined, 'hub-cal-top');
      top.innerHTML = `<span class="hub-cal-dot ${impCls}"></span><span class="hub-cal-ccy">${ev.country}</span><span class="hub-cal-time">${tStr}</span>`;
      const title = element('div', ev.title, 'hub-cal-title');
      const foot = element('div', undefined, 'hub-cal-foot');
      foot.textContent = (ev.forecast ? '预期 ' + ev.forecast : '') + (ev.forecast && ev.previous ? ' · ' : '') + (ev.previous ? '前值 ' + ev.previous : '');
      r.append(top, title);
      if (foot.textContent) r.append(foot);
      calList.append(r);
    }
  }
  calCard.append(calList);

  bottomGrid.append(newsCard, calCard);
  inner.append(bottomGrid);

  root.append(inner);
}
window.renderMarketHub = renderMarketHub;
