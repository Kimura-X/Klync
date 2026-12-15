'use strict';

/* ============ Klync 市场总览（Market Hub） ============ */
let hubOpen=false, hubData={}, hubBusy=false;
let hubTimer=0;
const hubPending=new Set(), hubFailed=new Set(), hubBoards=new Map();
const hubSources=['fed','yieldCurve','fx','calendar'];
const hubGroups={watch:'我的自选',cn:'沪深 A 股',us:'美股',crypto:'加密现货'};
const hubEl=(cls,text)=>element('div',text,cls);
const hubBtn=(text,fn,cls='hub-btn')=>button(text,fn,cls);
function hubChip(label,selected,fn){
  const b=hubBtn(label,fn,'hub-pill');
  b.setAttribute('aria-pressed',String(selected));
  return b;
}
function hubCard(title,action){
  const card=element('section',undefined,'hub-card'),head=hubEl('hub-card-head');
  head.append(element('h2',title,'hub-card-title'));
  if(action)head.append(action);
  card.append(head);return card;
}
function hubMeta(key,src){
  const obj=hubData[key];
  const mark=hubFailed.has(key)?(obj?' · 更新失败，保留历史':' · 更新失败'):hubPending.has(key)?' · 更新中':obj&&!obj.checkedAt?' · 随附快照':'';
  return element('span',src+' · '+(obj?.date||'待更新')+mark,'hub-row-sub');
}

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

function hubOpenChart(source, symbol, name) {
  if (!symbol) return;
  if (!markets[source]) {
    const label = source === 'yahoo' ? 'Yahoo Finance' : (venueNames[source] || source);
    notify('请在设置的「数据源配置」中启用 ' + label + '，再查看 ' + symbol);
    return;
  }
  if (name && !searchAliases[symbol]) searchAliases[symbol] = name;
  closeMarketHub(false);
  switchTo({ source, symbol });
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

let hubGradient=0;
const hubPlotObserver=new ResizeObserver(entries=>{
  for(const {target,contentRect} of entries){
    if(target.isConnected&&contentRect.width>0&&target.hubWidth!==Math.round(contentRect.width)){
      target.hubWidth=Math.round(contentRect.width);
      mountHeroChart(target,target.hubData);
    }
  }
});
function observeHubPlot(plot){
  plot.hubWidth=plot.clientWidth;
  mountHeroChart(plot,plot.hubData);
  hubPlotObserver.observe(plot);
}
function mountHeroChart(container, hero) {
  container.replaceChildren();
  const series = Array.isArray(hero?.series) ? hero.series : [];
  if (series.length < 2) {
    container.append(element('div', hubBusy ? '正在加载走势数据…' : '暂无走势数据，请刷新重试', 'hub-empty'));
    return;
  }
  const candle=hero.style==='candle';
  if(candle&&!hero.bars.every(b=>[b.open,b.high,b.low,b.close].every(Number.isFinite)&&
      b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close))){
    container.append(hubEl('mh-placeholder mh-note','当前日线缺少有效的开高低收数据，请切换为折线图'));
    return;
  }
  const vals = series.map(p => p[1]);
  const low = candle?Math.min(...hero.bars.map(b=>b.low)):Math.min(...vals);
  const high = candle?Math.max(...hero.bars.map(b=>b.high)):Math.max(...vals);
  const pad=low===high?Math.max(Math.abs(low)*.001,.0001):0;
  const min=low-pad,max=high+pad,span=max-min;
  const w = Math.max(225,container.hubWidth||500), h = 158, pl = 9, pr = 69, pt = 11, pb = 22;
  const iw = w - pl - pr, ih = h - pt - pb;
  const coords = series.map((p, i) => ({
    ts: p[0], val: p[1],
    x: pl + (i / (series.length - 1)) * iw,
    y: pt + (1 - (p[1] - min) / span) * ih,
  }));
  const isUp = (hero.pct ?? (vals.at(-1) - vals[0])) >= 0;
  const color = isUp !== isRedUp(hero.source) ? 'var(--up)' : 'var(--down)';
  const dLine = 'M' + coords.map(c => c.x.toFixed(1) + ' ' + c.y.toFixed(1)).join(' L');
  const dArea = dLine + ` L${coords.at(-1).x.toFixed(1)} ${pt + ih} L${coords[0].x.toFixed(1)} ${pt + ih} Z`;
  const gid = 'hero_grad_' + (++hubGradient);
  const y=v=>pt+(max-v)*ih/span;
  const bodyWidth=Math.min(14,Math.max(1,iw/coords.length*.67));
  const candles=candle?hero.bars.map((b,i)=>{
    const x=coords[i].x;
    const c=(b.close>=b.open)!==isRedUp(hero.source)?'var(--up)':'var(--down)';
    return '<path d="M'+x+' '+y(b.high)+'V'+y(b.low)+'" stroke="'+c+'"/>'+
      '<rect x="'+(x-bodyWidth/2)+'" y="'+y(Math.max(b.open,b.close))+'" width="'+bodyWidth+'" height="'+Math.max(1,Math.abs(y(b.open)-y(b.close)))+'" fill="'+c+'"/>';
  }).join(''):'';

  const yTicks = [max, min + span * 0.5, min];
  const gridHtml = yTicks.map((v, idx) => {
    const y = pt + (idx / 2) * ih;
    return `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${w - pr}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>
      <text x="${w - pr + 6}" y="${(y + 3.5).toFixed(1)}" fill="var(--muted)" font-size="10.5" font-family="ui-monospace,SFMono-Regular,Menlo,monospace">${hubFmtNum(v, hero.unit, hero.source === 'forex')}</text>`;
  }).join('');

  const xIdxs = [...new Set([0,...(iw>250?[Math.floor(coords.length*.33),Math.floor(coords.length*.66)]:[Math.floor(coords.length*.5)]),coords.length-1])];
  const fmtDate = ts => {
    if(typeof ts === "string")return ts.slice(5).replace("-","/");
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
    ${hero.style==='area'?'<path d="'+dArea+'" fill="url(#'+gid+')"/>':''}
    ${candle?candles:'<path d="'+dLine+'" fill="none" stroke="'+color+'" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>'}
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
    tip.textContent = `${typeof ptItem.ts==="string"?ptItem.ts:dStr} · ${hubFmtNum(ptItem.val, hero.unit, hero.source === 'forex')}`;
    if(candle){
      const b=hero.bars[idx],f=v=>hubFmtNum(v,hero.unit,hero.source==='forex');
      tip.textContent=dStr+'　开 '+f(b.open)+'　高 '+f(b.high)+'　低 '+f(b.low)+'　收 '+f(b.close);
    }
    tip.hidden = false;
    const leftPct = Math.max(8, Math.min(82, ((ptItem.x / w) * 100)));
    const half=Math.min(tip.offsetWidth/2,rect.width/2);
    tip.style.left=Math.min(rect.width-half,Math.max(half,leftPct*rect.width/100))+'px';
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

function isMarketHubOpen(){return hubOpen;}
window.isMarketHubOpen=isMarketHubOpen;
function openMarketHub(force=false){
  if(typeof isAIFullscreen==='function'&&isAIFullscreen())closeAIDrawer();
  if(!hubOpen){
    $('market-hub').scrollTop=0;
    hubOpen=true;
    resetHubView();
  }
  document.querySelector('.shell').classList.add('is-hub');
  $('market-hub').hidden=false;
  renderTabBar();
  renderMarketHub();
  loadMarketHub(force);
}
window.openMarketHub=openMarketHub;
function closeMarketHub(rerenderTabs=true){
  if(!hubOpen)return;
  hubOpen=false;hubUnmasked.clear();hubDraft=null;hubPlotObserver.disconnect();
  document.querySelector('.shell').classList.remove('is-hub');
  $('market-hub').hidden=true;
  $('market-hub').replaceChildren();
  if(rerenderTabs)renderTabBar();
  requestAnimationFrame(()=>{chart?.resize?.();resizeMultiGrid?.();});
}
window.closeMarketHub=closeMarketHub;

function hubInteracting(){
  return $('market-hub').querySelector('.hub-chart-tip:not([hidden]),button:active,select:focus');
}
function scheduleHubUpdate(){
  if(!hubOpen||hubDraft||hubTimer)return;
  hubTimer=setTimeout(()=>{
    hubTimer=0;
    if(!hubOpen)return;
    if(hubDraft||$('panel').open)return;
    if(hubInteracting()){scheduleHubUpdate();return;}
    renderMarketHub();
  },1200);
}
window.scheduleHubUpdate=scheduleHubUpdate;
// Each visible reference card is refreshed independently. A slow response from a
// removed card must never restore that card or replace a layout being edited.
let hubSeed=null;
async function loadMarketHub(force=false){
  if(!hubOpen||hubDraft)return;
  const show=id=>hubVisible(id);
  if(['quotes','watch','positions','ranks','chart'].some(show))refreshWatchQuotes(force);
  if(show('chart')||show('quotes'))refreshHubSeries(force);
  const update=()=>{
    hubBusy=hubSources.some(k=>show(k)&&hubPending.has(k));
    if(!hubOpen||hubDraft)return;
    if(hubInteracting())scheduleHubUpdate();else renderMarketHub();
  };
  if(!hubSources.some(show)&&!show('ranks')){update();return;}
  if(!hubSeed)hubSeed=backendCall({op:'market_overview',only:'snapshot'})
    .then(seed=>{hubData={...seed,...hubData};})
    .catch(()=>{hubSeed=null;});
  await hubSeed;
  if(!hubOpen||hubDraft)return;
  const keys=hubSources.filter(k=>show(k)&&!hubPending.has(k)&&
    (force||hubFailed.has(k)||Date.now()-(hubData[k]?.checkedAt||0)>600000));
  for(const key of keys){hubPending.add(key);hubFailed.delete(key);}
  update();
  for(const id of hubIds('ranks')){const scope=hubConfig(id).scope;if(hubData.boards?.[scope])fetchBoard(scope,force);}
  await Promise.all(keys.map(async key=>{
    try{
      const data=(await backendCall({op:'market_overview',only:key,force}))?.[key];
      if(!data?.date||data.date<(hubData[key]?.date||''))throw new Error();
      hubData[key]=data;
    }catch{hubFailed.add(key);}
    finally{hubPending.delete(key);update();}
  }));
}
async function fetchBoard(scope,force=false){
  if(hubPending.has(scope)||!hubData.boards?.[scope])return;
  hubPending.add(scope);hubFailed.delete(scope);
  try{
    const result=await backendCall({op:'market_overview',only:'movers',moverMarket:scope,force});
    if(result?.movers?.market!==scope)throw new Error();
    hubBoards.set(scope,result.movers);
  }catch{hubFailed.add(scope);}
  finally{hubPending.delete(scope);if(hubOpen&&!hubDraft&&hubIds('ranks').some(id=>hubConfig(id).scope===scope))renderMarketHub();}
}

function hubName(a){
  return nameFirstMarket(a.source)?assetDisplayName(a)||a.symbol:a.symbol;
}
function hubProvider(a){return venueNames[a.source]||venueShort[a.source]||a.source;}
function hubQuote(a){
  const q=quoteBook.get(assetKey(a));
  if(!markets[a.source]||!q||!Number.isFinite(q.price)||q.price<=0||q.error)return null;
  return q;
}
function hubQuoteTime(a){
  const q=hubQuote(a);
  if(!markets[a.source])return '源未启用';
  if(!q)return quoteBook.get(assetKey(a))?.error?'更新失败':'等待报价';
  if(q.liveAt)return '接收 '+new Date(q.liveAt).toLocaleTimeString('zh-CN',{hour12:false});
  return q.sparkKind==='ts'?'分时快照':q.ts?'日线 '+new Date(q.ts).toLocaleDateString('zh-CN'):'行情快照';
}
function hubPercent(a){
  const v=hubQuote(a)?.change;
  return element('span',hubFmtPct(v),'hub-pct-sm '+hubPctClass(v,isRedUp(a.source)));
}
function hubGo(a){
  if(!markets[a.source]){settingsPanel('sources');return;}
  hubOpenChart(a.source,a.symbol,assetDisplayName(a));
}
function hubRow(a,extra){
  const el=hubEl('mh-row'),q=hubQuote(a);
  const b=hubBtn('',()=>hubGo(a),'mh-name');
  b.title=hubName(a)+' · '+hubProvider(a)+' · '+hubQuoteTime(a);
  b.append(element('b',hubName(a)),element('small',(hubName(a)!==a.symbol?a.symbol+' · ':'')+(venueShort[a.source]||a.source)));
  el.append(b,element('span',q?formatPrice(q.price,a.source,a.symbol):'—','hub-row-price'),hubPercent(a));
  if(extra)el.append(extra);
  return el;
}

function policyRange(pair){return pair.map(v=>(v/100).toFixed(2)+'%').join(' – ');}
function policyChange(n){return (n>0?'加息 ':'降息 ')+Math.abs(n)+' bp';}
function policyChart(events,start){
  const end=Date.parse(hubData.fed.date),t0=Date.parse(start+'-01-01');
  const visible=events.filter(x=>Date.parse(x.date)>=t0);
  if(!visible.length)return hubEl('hub-updated','该时段无调整记录');
  const x=d=>6+354*(Date.parse(d)-t0)/Math.max(1,end-t0);
  const ceiling=Math.max(600,...events.map(e=>e.high));
  const y=n=>75-68*n/ceiling;
  let path='M6 '+y(visible[0].previous[1]);
  for(const p of visible)path+='H'+x(p.date)+'V'+y(p.high);
  path+='H360';
  const wrap=hubEl('mh-rateplot');
  const lastYear=new Date(end).getUTCFullYear();
  const years=Array.from({length:lastYear-start+1},(_,i)=>start+i).filter(d=>d===start||d===lastYear||((d-start)%Math.ceil((lastYear-start+1)/5)===0&&lastYear-d>=1));
  wrap.innerHTML='<svg role="img" aria-label="目标区间上限，按生效日" viewBox="0 0 397 99">'+
    [0,ceiling/2,ceiling].map(v=>'<path stroke="var(--border)" stroke-dasharray="3 4" d="M6 '+y(v)+'H360"/><text x="395" y="'+(y(v)+4)+'" text-anchor="end">'+v/100+'%</text>').join('')+
    '<path d="'+path+'V75H6Z" fill="var(--tint)"/><path d="'+path+'" fill="none" stroke="var(--accent)" stroke-width="2"/>'+
    years.map(t=>'<text x="'+x(t+'-01-01')+'" y="95">'+t+'</text>').join('')+
    visible.map(e=>'<circle cx="'+x(e.date)+'" cy="'+y(e.high)+'" r="2.5" fill="var(--panel)" stroke="var(--accent)" stroke-width="1.5"><title>'+e.date+' · '+policyRange([e.low,e.high])+'</title></circle>').join('')+'</svg>';
  return wrap;
}
function openRateHistory(){
  const data=hubData.fed,events=data.history,last=events.at(-1);
  const body=openPanel('美联储利率调整历史');
  body.append(hubMeta('fed','美联储 · 联邦基金目标区间'),hubEl('mh-measure',policyRange([last.low,last.high])),
    hubEl('hint','调整前 '+policyRange(last.previous)+'　'+policyChange(last.bp)+'　美东 '+last.date+' 生效'));
  if(last.announced)body.append(hubEl('hint','最近一次公告（北京时间） '+new Date(last.announced).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})));
  body.append(policyChart(events,2015),hubEl('hint','目标区间上限 · 仅列已生效的调整，100 bp = 1 个百分点。'));
  const filters=hubEl('hub-pill-group'),list=hubEl('mh-history');
  function fill(mode){
    filters.replaceChildren();
    for(const [m,t] of [['all','全部'],['up','加息'],['down','降息']])filters.append(hubChip(t,m===mode,()=>fill(m)));
    list.replaceChildren();
    const line=(a,b,c)=>{
      const r=hubEl('mh-history-row');
      r.append(element('span',a),element('span',b),element('span',c));list.append(r);
    };
    line('生效日（美东）','调整幅度','调整后区间');
    for(const e of [...events].reverse()){
      if(mode==='up'&&e.bp<0||mode==='down'&&e.bp>0)continue;
      line(e.date,policyChange(e.bp),policyRange([e.low,e.high]));
    }
  }
  fill('all');body.append(filters,list,hubEl('hint','资料来源　美国联邦储备委员会 · Open Market Operations'));
}
function rateCard(config){
  const data=hubData.fed,events=data?.history,last=events?.at(-1);
  const card=hubCard('美联储政策利率',last?hubBtn('调整历史 ›',openRateHistory,'hub-link-btn'):null);
  if(!last){card.append(hubMeta('fed','美联储'));return card;}
  const measure=hubEl('mh-inline');
  measure.append(element('b',policyRange([last.low,last.high]),'mh-measure'),element('span',policyChange(last.bp),'hub-ticker-chip'));
  card.append(hubEl('hub-updated','联邦基金利率目标区间'),measure,
    hubEl('mh-note','前值 '+policyRange(last.previous)+'　'+last.date+' 生效'),
    policyChart(events,Math.max(2015,Number(data.date.slice(0,4))-config.years+1)),hubMeta('fed','美联储 · 目标上限'));
  return card;
}
function bondCard(config){
  const yc=hubData.yieldCurve,card=hubCard('美国国债收益率',hubMeta('yieldCurve','美国财政部'));
  if(!yc?.points?.length)return card;
  const spread=Math.round(yc.spread10_2*100);
  card.append(hubEl('mh-note','10 年 '+yc.y10.toFixed(2)+'%　10 年 − 2 年 '+(spread>0?'+':'')+spread+' bp'));
  if(config.curve){
    const plot=hubEl('hub-yc-chart-box');mountYieldCurveChart(plot,yc);card.append(plot);
  }
  const grid=hubEl('hub-yc-grid');
  for(const p of yc.points.filter(x=>['3M','2Y','5Y','10Y','30Y'].includes(x.tenor))){
    const cell=hubEl('hub-yc-cell');
    cell.append(element('span',p.tenor,'yc-t'),element('b',p.yield.toFixed(2)+'%','yc-v'),
      element('span',p.diffBp==null?'—':(p.diffBp>0?'+':'')+p.diffBp+' bp','yc-b'));
    grid.append(cell);
  }
  card.append(grid);return card;
}
function forexCard(config){
  const card=hubCard('参考汇率',hubMeta('fx','欧洲央行'));
  for(const row of hubData.fx?.items||[]){
    if(!config.pairs.includes(row.symbol))continue;
    const r=hubEl('mh-pair');
    r.append(element('span',row.symbol.slice(0,3)+' / '+row.symbol.slice(3)),element('b',row.price.toFixed(4)));
    if(Number.isFinite(row.pct))r.append(element('span',hubFmtPct(row.pct),'hub-pct-sm '+hubPctClass(row.pct)));
    card.append(r);
  }
  card.append(hubEl('mh-note','按欧洲央行每日欧元参考价换算 · 非实时报价'));
  return card;
}
function calendarCard(config){
  const card=hubCard('财经日历 · 近期发布',hubMeta('calendar','美国劳工统计局'));
  const list=hubEl('mh-calendar');
  for(const e of (hubData.calendar?.items||[]).slice(0,config.limit)){
    const line=hubEl('mh-pair');
    line.append(element('time',e.time.slice(5)),element('span',e.title));list.append(line);
  }
  card.append(list,hubEl('mh-note','北京时间 · 已到计划发布时间'));
  return card;
}

// Existing chart sources are used on explicit selection. Opening the hub does
// not scan an exchange or subscribe to a separate market-wide quote service.
const hubCollections={watch:'我的行情',indices:'全球指数',macro:'外汇与商品',crypto:'加密概览'};
const hubPresets=[
  ['ashare','SH000001','上证指数'],['ashare','SZ399001','深证成指'],['hkstock','HSI','恒生指数'],
  ['yahoo','^GSPC','标普 500'],['yahoo','^NDX','纳指 100'],['yahoo','^IXIC','纳斯达克综合'],
  ['forex','USDCNY','美元/人民币'],['forex','EURUSD','欧元/美元'],['forex','USDJPY','美元/日元'],
  ['metal','GOLD','现货黄金'],['metal','XAGUSD','现货白银'],['metal','CL','原油'],
  ['crypto_index','TOTAL','加密总市值'],['crypto_index','BTC.D','BTC 占比'],['crypto_index','ETH.D','ETH 占比'],
  ['crypto_index','STABLE.C.D','稳定币占比'],['crypto_index','TOTAL3','剔除 BTC / ETH'],['crypto_index','STABLE.C','稳定币市值']
].map(([source,symbol,name])=>({source,symbol,name,category:source==='crypto_index'?'crypto':['forex','metal'].includes(source)?'macro':'indices'}));
const hubCollection=k=>hubPresets.filter(a=>a.category===k&&markets[a.source]&&markets[a.source].periods?.includes('1d')!==false);
function quoteCategory(id){
  const category=hubConfig(id).category;
  return hubCollection(category).length?category:'watch';
}
function groupTabs(id){
  const el=hubEl('hub-pill-group');
  for(const [k,label] of Object.entries(hubCollections)){
    if(k!=='watch'&&!hubCollection(k).length)continue;
    el.append(hubChip(label,quoteCategory(id)===k,()=>{
      if(quoteCategory(id)===k)return;
      setHubChoice(id,{category:k});
      refreshHubSeries();
    }));
  }
  return el;
}
// A single queue serves all cards. Identical daily series share both the
// in-flight request and the cache, never the selection or visual settings.
const hubSeries=new Map(),hubSeriesTasks=new Map(),hubErrors=new Map();
let hubSeriesWorkers=0;
const hubQueue=[];
function chartOptions(){
  const list=new Map();
  const assets=[...hubPresets,...workspace.watch,...hubIds('quotes').flatMap(id=>hubAssets(id))];
  for(const id of hubIds('chart')){
    const key=hubConfig(id).symbol,i=key.indexOf(':');
    if(i>0&&key.length>i+1)assets.push({source:key.slice(0,i),symbol:key.slice(i+1)});
  }
  for(const a of assets){
    const key=assetKey(a);
    if(markets[a.source]&&markets[a.source].periods?.includes('1d')!==false&&!list.has(key))list.set(key,a);
  }
  return [...list.values()];
}
let hubSeriesLimit=32;
function cacheHubDaily(key,bars,ts){
  hubSeries.delete(key);
  hubSeries.set(key,{bars:bars.slice(-90),ts});
  if(hubSeries.size>hubSeriesLimit)hubSeries.delete(hubSeries.keys().next().value);
}
function hubDaily(a,freshOnly=false){
  if(!markets[a.source])return [];
  const key=assetKey(a),cached=hubSeries.get(key);
  const hit=window.getCachedBars?.(a.source,a.symbol,'1d');
  // Keep the last dated series when the chart workbench evicts its copy.
  // A stale copy may be displayed, but must never prevent a new request.
  if(hit?.bars.length>1&&(!cached||hit.ts>cached.ts))cacheHubDaily(key,hit.bars,hit.ts);
  const entry=hubSeries.get(key);
  if(!entry||(freshOnly&&Date.now()-entry.ts>=600000))return [];
  return entry.bars;
}
let hubAutoKey='';
function defaultChartSymbol(){
  // Loading another card must not change the auto-selected chart mid-session.
  const options=chartOptions();
  if(hubAutoKey&&options.some(a=>assetKey(a)===hubAutoKey))return hubAutoKey;
  const a=options.find(a=>hubDaily(a).length>1)||options.find(isFavorite);
  hubAutoKey=a?assetKey(a):'';
  return hubAutoKey;
}
async function readHubDaily(a,force){
  const result=await quoteDailyHistory(a,force&&hubDaily(a).length>1);
  if(!markets[a.source])return;
  let bars=result.bars?.filter(b=>Number.isFinite(b.close)&&Number.isFinite(b.timestamp))||[];
  if(force&&bars.length){
    const byTime=new Map([...hubDaily(a),...bars].map(b=>[b.timestamp,b]));
    bars=[...byTime.values()].sort((x,y)=>x.timestamp-y.timestamp);
  }
  if(bars.length<2)throw new Error('暂时没有可用日线');
  cacheHubDaily(assetKey(a),bars,Date.now());
}
function runHubQueue(){
  while(hubSeriesWorkers<3&&hubQueue.length){
    const {a,force}=hubQueue.shift(),key=assetKey(a);
    if(!hubOpen||hubDraft||!markets[a.source]||!hubSeriesTasks.has(key)){
      hubSeriesTasks.delete(key);continue;
    }
    hubSeriesWorkers++;
    readHubDaily(a,force).catch(err=>{
      hubErrors.set(key,err?.message||'暂时无法获取日线');
    }).finally(()=>{
      hubSeriesTasks.delete(key);hubSeriesWorkers--;
      runHubQueue();
      if(hubOpen&&!hubDraft&&!hubInteracting()&&!hubSeriesTasks.size)renderMarketHub();
      else scheduleHubUpdate();
    });
  }
}
function refreshHubSeries(force=false){
  if(!hubOpen||hubDraft)return;
  const requested=new Map();
  const add=a=>{if(a&&markets[a.source]&&markets[a.source].periods?.includes('1d')!==false)requested.set(assetKey(a),a);};
  const options=chartOptions();
  for(const id of hubIds('chart')){
    const key=hubConfig(id).symbol||defaultChartSymbol();
    if(key)add(options.find(a=>assetKey(a)===key));
  }
  for(const id of hubIds('quotes'))hubCollection(quoteCategory(id)).forEach(add);
  window.hubExtraAssets().forEach(add);
  hubSeriesLimit=Math.max(32,requested.size+8);
  for(const key of hubErrors.keys())if(!requested.has(key))hubErrors.delete(key);
  for(let i=hubQueue.length-1;i>=0;i--){
    const key=assetKey(hubQueue[i].a);
    if(!requested.has(key)){hubQueue.splice(i,1);hubSeriesTasks.delete(key);}
  }
  for(const [key,a] of requested){
    if(hubSeriesTasks.has(key)||(!force&&hubDaily(a,true).length>1&&!hubErrors.has(key)))continue;
    hubErrors.delete(key);
    hubSeriesTasks.set(key,a);
    hubQueue.push({a,force});
  }
  runHubQueue();renderMarketHub();
}
function selectHero(id,key){
  if(key==='search'){
    openSymbolSearch(null,null,a=>{
      if(markets[a.source]?.periods?.includes('1d')===false){notify('该数据源未提供日线');return;}
      closePanel();selectHero(id,assetKey(a));
    });
    return;
  }
  setHubChoice(id,{symbol:key});refreshHubSeries();
}
function chartStyleBar(id,config){
  const controls=hubEl('hc-modes');
  const paths={area:'<path d="M2 13L7 8l4 2 7-7v14H2Z" fill="currentColor" fill-opacity=".16"/><path d="M2 13L7 8l4 2 7-7"/>',
    line:'<path d="M2 15l4-7 5 5 7-10"/>',
    candle:'<path d="M6 3v3m0 7v4m8-15v2m0 7v4"/><rect x="4" y="6" width="4" height="7" rx=".5"/><rect x="12" y="4" width="4" height="7" rx=".5" fill="currentColor"/>'};
  for(const [mode,label] of Object.entries(hubStyles)){
    const b=hubBtn('',()=>setHubChoice(id,{style:mode}),'hc-mode');
    b.title=label;b.setAttribute('aria-label',label);b.dataset.mode=mode;
    b.setAttribute('aria-pressed',String(config.style===mode));
    b.innerHTML='<svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[mode]+'</svg>';
    controls.append(b);
  }
  return controls;
}
function heroCard(config,id){
  const options=chartOptions(),selected=config.symbol||defaultChartSymbol();
  const asset=options.find(a=>assetKey(a)===selected);
  const chooser=element('select',undefined,'mh-select');
  chooser.setAttribute('aria-label','切换走势标的');
  const option=(key,text)=>{const o=element('option',text);o.value=key;chooser.append(o);};
  if(!asset)option('',selected?'数据源未启用':'选择标的');
  for(const a of options)option(assetKey(a),(hubPresets.includes(a)?a.name:hubName(a))+' · '+(venueShort[a.source]||a.source));
  option('search','搜索其他标的…');
  chooser.value=asset?selected:'';
  chooser.onchange=()=>{const key=chooser.value;chooser.value=asset?selected:'';chooser.blur();selectHero(id,key);};
  const card=hubCard('市场走势',chooser);
  if(!asset){
    const prompt=hubEl('mh-placeholder'),choices=hubEl('mh-inline');
    prompt.append(hubEl('mh-note',selected?'该标的行情源未启用，选择其他标的或配置数据源':'暂未收到日线，可切换标的'));
    for(const a of hubCollection('indices').slice(0,3))choices.append(hubBtn(a.name,()=>selectHero(id,assetKey(a)),'hub-pill'));
    if(selected||!options.length)choices.append(hubBtn('配置数据源',()=>settingsPanel('sources'),'hub-link-btn'));
    prompt.append(choices);card.append(prompt);return card;
  }
  const bars=hubDaily(asset).slice(-config.days),last=bars.at(-1),prev=bars.at(-2);
  const error=hubErrors.get(selected),pending=hubSeriesTasks.has(selected);
  const top=hubEl('mh-inline hc-chart-top');
  if(bars.length>=2){
    const price=last.close,pct=prev.close>0?(price/prev.close-1)*100:null;
    top.append(element('b',formatPrice(price,asset.source,asset.symbol),'mh-measure'),
      element('span',hubFmtPct(pct),'hub-pct '+hubPctClass(pct,isRedUp(asset.source))));
    const plot=hubEl('mh-plot');
    plot.hubData={source:asset.source,unit:asset.source==='crypto_index'?(asset.symbol.endsWith('.D')?'%':'B'):'',pct,bars,
      style:config.style,series:bars.map(b=>[b.timestamp,b.close])};
    top.append(chartStyleBar(id,config));card.append(top,plot);
  }else if(!error)card.append(hubEl('mh-placeholder mh-note',hubDraft?'完成后加载日线':pending?'正在加载日线…':'等待日线'));
  if(error)card.append(hubEl('mh-note',error));
  const footer=hubEl('hub-card-head');
  const period=dropdown({30:'30 日',60:'60 日',90:'90 日'},String(config.days),v=>{
    period.blur();setHubChoice(id,{days:Number(v)});
  });
  period.className='hc-period';period.setAttribute('aria-label','走势范围');
  const dated=last&&(error||!hubDaily(asset,true).length?'缓存 · ':'日线 · ')+new Date(last.timestamp).toLocaleDateString('zh-CN');
  footer.append(period,hubEl('mh-note',dated||hubProvider(asset)));
  if(error){
    const requiresKey=needsAlpacaKey(asset.source,error);
    footer.append(hubBtn(requiresKey?'配置密钥':'重试',requiresKey?openAlpacaKey:()=>refreshHubSeries(true),'hub-link-btn'));
  }
  footer.append(hubBtn('打开大图 ↗',()=>hubGo(asset),'hub-link-btn'));
  card.append(footer);return card;
}
function rankSection(config,id){
  const scope=config.scope;
  const tabs=hubEl('hub-pill-group');
  const pool=workspace.watch.filter(a=>scope==='watch'||(markets[a.source]?.group||marketGroups[a.source])===scope);
  const quotes=pool.filter(a=>Number.isFinite(hubQuote(a)?.change));
  for(const [k,title] of Object.entries(hubGroups)){
    tabs.append(hubChip(title,scope===k,()=>{
      setHubChoice(id,{scope:k});
      if(hubData.boards?.[k])fetchBoard(k);
    }));
  }
  const board=hubData.boards?.[scope]&&hubBoards.get(scope);
  const card=hubCard(config.side==='up'?'涨幅榜':config.side==='down'?'跌幅榜':'涨跌幅榜',tabs);
  card.classList.add('mh-ranks');
  const grid=hubEl('mh-rank-grid');
  const getRows=sign=>quotes.filter(a=>sign*hubQuote(a).change>0)
    .sort((a,b)=>sign*(hubQuote(b).change-hubQuote(a).change)||assetKey(a).localeCompare(assetKey(b))).slice(0,config.limit);
  const cols=board?[['涨幅榜',board.gainers],['跌幅榜',board.losers],[scope==='us'?'样本估算成交额榜':'成交额榜',board.active],['样本振幅榜',board.volatile]]:
    [['涨幅榜',getRows(1)],['跌幅榜',getRows(-1)]];
  if(board&&config.side==='both')grid.classList.add('mh-four');
  if(config.side!=='both')grid.classList.add('hc-single');
  for(const [label,rows] of cols){
    if(config.side==='up'&&label!=='涨幅榜'||config.side==='down'&&label!=='跌幅榜')continue;
    const col=hubEl('mh-rank-col');
    if(config.side==='both')col.append(hubEl('mh-note hc-rank-label',label));
    for(const a of rows.slice(0,config.limit)){
      if(!board){col.append(hubRow(a));continue;}
      const row=hubEl('mh-row');
      const price=label.includes('成交额')?hubFmtAmt(a.amount,scope):label.includes('振幅')?hubFmtPct(a.amp):hubFmtNum(a.price);
      row.append(hubBtn(hubName(a),()=>hubGo(a),'mh-name'),element('b',price),
        element('span',hubFmtPct(a.pct),'hub-pct-sm '+hubPctClass(a.pct,isRedUp(a.source))),makeStarBtn(a.source,a.symbol,a.name));
      col.append(row);
    }
    if(!rows.length)col.append(hubEl('mh-note hc-no-ranks',!board&&!pool.length?'暂无该范围的自选标的':!board&&!quotes.length?'暂无可用的涨跌幅数据':label==='涨幅榜'?'暂无上涨标的':label==='跌幅榜'?'暂无下跌标的':'暂无数据'));
    grid.append(col);
  }
  card.append(grid);
  const foot=hubEl('hub-card-head');
  const sourceNote=board?board.provider+' · '+(board.sampleSize?board.sampleSize+' 只样本 · ':'')+new Date(board.ts).toLocaleTimeString():
    (hubPending.has(scope)?'市场排行加载中 · ':hubFailed.has(scope)?'市场排行不可用 · ':'')+
    '仅统计自选 · '+quotes.length+'/'+pool.length+' 个有涨跌幅';
  foot.append(hubEl('mh-note',sourceNote),hubBtn('管理自选 ›',manageWatch,'hub-link-btn'));
  card.append(foot);return card;
}
function marketQuotes(id){
  const hubCategory=quoteCategory(id),view=hubConfig(id).view;
  const grouped=hubEl('mh-quick hc-quotes-'+view);
  function appendTile(b,a,pct,history){
    if(view==='spark'){
      const spark=hubEl('hc-tiny-plot');
      const prices=history?.length>1?history:hubDaily(a).slice(-30).map(p=>p.close);
      if(prices.length>1)spark.innerHTML=buildMiniSparkSvg(prices,(pct>=0)!==isRedUp(a.source));
      else spark.textContent='暂无走势';
      b.append(spark);
    }
    grouped.append(b);
  }
  if(hubCategory!=='watch'){
    for(const a of hubCollection(hubCategory)){
      const key=assetKey(a),bars=hubDaily(a),last=bars.at(-1),prev=bars.at(-2);
      const pending=hubSeriesTasks.has(key),failed=hubErrors.has(key);
      const pct=prev?.close>0?(last.close/prev.close-1)*100:null;
      const b=hubBtn('',()=>{
        if(failed)refreshHubSeries(true);else hubGo(a);
      },'mh-tile');
      const head=hubEl('hub-card-head');
      head.append(element('b',a.name),element('span',hubFmtPct(pct),'hub-pct-sm '+hubPctClass(pct,isRedUp(a.source))));
      b.append(head,element('b',last?formatPrice(last.close,a.source,a.symbol):pending?'加载中…':'重试','mh-tile-price'),
        element('small',(venueShort[a.source]||a.source)+' · '+(last?(failed||!hubDaily(a,true).length?'缓存 ':'日线 ')+new Date(last.timestamp).toLocaleDateString('zh-CN'):failed?'暂不可用':'等待日线')));
      b.title=hubProvider(a)+' · '+a.symbol+' · 查看走势';
      b.disabled=pending&&!last;
      appendTile(b,a,pct);
    }
    return grouped;
  }
  for(const a of hubAssets(id)){
    const q=hubQuote(a),k=assetKey(a),bars=hubDaily(a),last=bars.at(-1),prev=bars.at(-2);
    const pct=q?.change??(!q&&prev?.close>0?(last.close/prev.close-1)*100:null);
    const price=q?.price??last?.close;
    const needsKey=!price&&quoteBook.get(k)?.needsKey;
    const b=hubBtn('',needsKey?openAlpacaKey:()=>hubGo(a),'mh-tile');
    const first=hubEl('hub-card-head');
    first.append(element('b',hubName(a)),element('span',hubFmtPct(pct),'hub-pct-sm '+hubPctClass(pct,isRedUp(a.source))));
    const status=!q&&last?'日线 '+new Date(last.timestamp).toLocaleDateString('zh-CN'):
      hubErrors.has(k)&&!q?'暂不可用':hubQuoteTime(a);
    b.append(first,element('b',price?formatPrice(price,a.source,a.symbol):'—','mh-tile-price'),
      element('small',needsKey?'配置 Alpaca 密钥':(venueShort[a.source]||a.source)+' · '+status));
    b.title=hubProvider(a)+' · '+a.symbol;
    appendTile(b,a,pct,q?.spark);
  }
  return grouped;
}
function quotesCard(config,id){
  const card=hubCard('行情速览',groupTabs(id)),tiles=marketQuotes(id);
  if(tiles.childElementCount)card.append(tiles);
  else card.append(hubEl('mh-note','暂无标的。点击右上角的铅笔，再点这张卡的「编辑」添加标的。'));
  return card;
}

function watchCard(config,instance){
  const hubSort=config.sort,hubWatchGroup=config.group;
  const controls=hubEl('mh-inline');
  controls.append(hubBtn('分组',()=>groupEditor(),'hub-link-btn'),hubBtn('管理自选',manageWatch,'hub-link-btn'));
  const card=hubCard('我的自选',controls),groups=hubEl('hub-pill-group');
  const options=[['all','全部'],...workspace.watchGroups.map(g=>[g.id,g.name]),['loose','未分组']];
  const selected=options.some(([id])=>id===hubWatchGroup)?hubWatchGroup:'all';
  for(const [id,label] of options){
    if(id==='loose'&&!groupMemberCount(id)&&id!==selected)continue;
    groups.append(hubChip(label+' '+groupMemberCount(id),selected===id,()=>{
      setHubChoice(instance,{group:id});
    }));
  }
  card.append(groups);
  const rows=visibleAssets(selected).slice();
  if(!rows.length){
    card.append(hubEl('mh-note','该分组还没有标的。'));
    return card;
  }
  const pct=a=>hubQuote(a)?.change;
  if(hubSort)rows.sort((a,b)=>Number.isFinite(pct(a))===Number.isFinite(pct(b))?
    (Number.isFinite(pct(a))?hubSort*(pct(b)-pct(a)):0):Number.isFinite(pct(a))?-1:1);
  const labels=hubEl('mh-watch-row mh-note');
  labels.append(element('span','名称 / 代码'),element('span','最新价'),hubBtn('涨跌幅 '+(hubSort>0?'↓':hubSort<0?'↑':'↕'),()=>{
    setHubChoice(instance,{sort:hubSort===0?1:hubSort===1?-1:0});
  },'hub-link-btn'),element('span','走势','mh-history-mini'),element('span','来源 / 状态','mh-source-col'));
  card.append(labels);
  for(const a of rows.slice(0,config.limit)){
    const k=assetKey(a),q=hubQuote(a),r=hubRow(a);
    r.className='mh-watch-row';
    const mini=hubEl('mh-history-mini');
    if(q?.spark?.length>1)mini.innerHTML=buildMiniSparkSvg(q.spark,(q.change>=0)!==isRedUp(a.source));
    const needsKey=markets[a.source]&&quoteBook.get(k)?.needsKey;
    const src=hubBtn('',needsKey?openAlpacaKey:()=>settingsPanel('sources'),'mh-name mh-provider');
    src.append(element('span',needsKey?'配置 Alpaca 密钥':venueShort[a.source]||a.source),element('small',needsKey&&!q?'日线未配置':hubQuoteTime(a)));
    src.title=hubProvider(a)+(needsKey?' · 配置美股日线密钥':' · 打开数据源设置');
    r.append(mini,src);card.append(r);
  }
  if(rows.length>config.limit)card.append(hubEl('mh-note','显示 '+config.limit+' / '+rows.length+' 个标的'));
  return card;
}
function portfolioCard(config,id){
  const privateMode=!!workspace.appearance.privacyMode,hide=privateMode||!hubUnmasked.has(id);
  const controls=hubEl('mh-inline');
  controls.append(hubBtn(privateMode?'隐私模式':hide?'显示金额':'隐藏金额',()=>{
    if(privateMode){notify('已开启全局隐私模式，请在管理持仓中修改');return;}
    if(hide)hubUnmasked.add(id);else hubUnmasked.delete(id);renderMarketHub();
  },'hub-link-btn'),hubBtn('管理持仓 ›',()=>openPortfolioPanel(),'hub-link-btn'));
  const card=hubCard('本地持仓',controls);
  const held=watchAndPositionAssets().map(a=>({a,m:calcPositionMetrics(a)})).filter(x=>x.m);
  if(!held.length){
    card.append(hubEl('mh-note','录入数量和成本后，可在这里查看持仓市值、浮动盈亏和资产分布。模拟交易使用独立账本。'),
      hubBtn(workspace.watch.length?'录入持仓':'管理自选',workspace.watch.length?()=>openPortfolioPanel():manageWatch));
    return card;
  }
  const mask=text=>hide?'••••••':text;
  // Cross-crypto, currency pairs and derivatives require dedicated quantity
  // and contract units. Do not turn their raw price into a dollar valuation.
  for(const row of held){
    const {a}=row,kind=markets[a.source]?.kind||a.source;
    row.valued=['ashare','hkstock','alpaca'].includes(kind)||
      (['binance','kraken','okx','coinbase'].includes(kind)&&/\/(USD|USDT|USDC|CNY|HKD)$/.test(a.symbol))||
      (kind==='yahoo'&&/^[A-Z0-9-]+(?:\.(?:HK|SS|SZ))?$/.test(a.symbol));
  }
  const pref=getPnlCurrency(),ccys=new Set(held.filter(x=>x.valued).map(x=>x.m.currency));
  const ccy=pref==='native'?(ccys.size===1?[...ccys][0]:'CNY'):pref;
  const totals=new Map();
  let count=0,pnlCount=0,sum=0,pnl=0;
  for(const row of held){
    const {a,m}=row;
    if(!hubQuote(a)||!Number.isFinite(m.value)||!row.valued)continue;
    const value=convertMoney(m.value,m.currency,ccy);
    if(!Number.isFinite(value)||value<=0)continue;
    row.value=value;count++;sum+=value;
    const type=groupTitles[markets[a.source]?.group||marketGroups[a.source]]||venueShort[a.source]||a.source;
    totals.set(type,(totals.get(type)||0)+value);
    if(Number.isFinite(m.totalPnl)){pnl+=convertMoney(m.totalPnl,m.currency,ccy);pnlCount++;}
  }
  card.append(hubEl('mh-note','已报价市值 · '+ccy+' · '+count+'/'+held.length+' 笔'),
    hubEl('mh-measure',mask(count?fmtMoneyWithCcy(sum,ccy,false):'—')),
    hubEl('mh-note','浮动盈亏　'+mask(pnlCount?fmtMoneyWithCcy(pnl,ccy):'—')+' · '+pnlCount+' 笔'));
  if(count&&!hide&&config.allocation){
    const parts=Array.from(totals).sort((a,b)=>b[1]-a[1]),palette=['var(--accent)','#18a899','#e2a03a','#9463d9','#e76478','#4592ae','#8796b0'];
    const area=hubEl('mh-hold'),ring=hubEl('mh-ring'),legend=hubEl('mh-legend');
    let start=0;
    const arcs=parts.map(([label,value],i)=>{
      const pct=value/sum*100,color=palette[i%palette.length],prev=start;
      start+=pct;
      const line=hubEl('mh-inline'),dot=element('i');
      dot.style.background=color;
      line.append(dot,element('span',label),element('b',pct.toFixed(1)+'%'));legend.append(line);
      return color+' '+prev+'% '+start+'%';
    });
    ring.style.background='conic-gradient('+arcs.join(',')+')';
    ring.append(element('span',count+' 笔'));area.append(ring,legend);card.append(area);
  }
  if(count!==held.length||pnlCount!==count)card.append(hubEl('mh-note','缺少报价或无法确认计价单位的持仓不计入合计。缺少成本的持仓不计入盈亏。'));
  if(held.some(x=>x.value&&/\/USD[TC]$/.test(x.a.symbol)))card.append(hubEl('mh-note','USDT、USDC 按 1 美元估算。'));
  if([...ccys].some(c=>c!==ccy))card.append(hubEl('mh-note','按工作台参考汇率估算，行情不可用时沿用默认汇率。'));
  if(config.details)for(const {a,valued,value} of held){
    const b=hubBtn('',()=>openPositionEditor(a),'mh-pair mh-edit');
    b.append(element('b',hubName(a)),element('span',!valued?'单独查看':value==null?'暂无报价':mask(fmtMoneyWithCcy(value,ccy,false))),element('span','›'));
    b.title='管理 '+a.symbol+' 的本地持仓';card.append(b);
  }
  card.append(hubEl('mh-note','仅统计本地录入的持仓 · 不含模拟账户和现金'));
  return card;
}
