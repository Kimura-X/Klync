'use strict';
const $ = id => document.getElementById(id);
const markets = {
  binance: {name:'币安现货', kind:'binance', tickers:['ETH/USDT','BTC/USDT','SOL/USDT'], zone:'UTC', periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M','3M','12M']},
  okx: {name:'OKX 现货', kind:'okx', tickers:['ETH/USDT','BTC/USDT','SOL/USDT'], zone:'UTC', periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M','3M','12M']},
  kraken: {name:'Kraken 现货', kind:'kraken', tickers:['ETH/USD','BTC/USD','SOL/USD'], zone:'UTC', periods:['1m','5m','15m','30m','1h','4h','8h','1d','1w']},
  alpaca: {name:'Alpaca · IEX', kind:'alpaca', tickers:['AAPL','NVDA','TSLA','SPY'], zone:'America/New_York', periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M','3M','12M']},
  ashare: {name:'沪深 A 股 · 不复权', kind:'ashare', tickers:['SH000001'], zone:'Asia/Shanghai', periods:['1m','5m','15m','30m','1h','2h','1d','1w','1M','3M','12M']}
};
const periods = {
  '1m':[1,'minute','1m'], '3m':[3,'minute','3m'], '5m':[5,'minute','5m'], '15m':[15,'minute','15m'], '30m':[30,'minute','30m'],
  '1h':[1,'hour','1h'], '2h':[2,'hour','2h'], '4h':[4,'hour','4h'], '6h':[6,'hour','6h'], '8h':[8,'hour','8h'], '12h':[12,'hour','12h'],
  '1d':[1,'day','1D'], '3d':[3,'day','3D'], '1w':[1,'week','1W'], '1M':[1,'month','1M'], '3M':[3,'month','3M'], '12M':[12,'month','12M']
};
const periodTitles = {
  '1m':'1 分钟','3m':'3 分钟','5m':'5 分钟','15m':'15 分钟','30m':'30 分钟',
  '1h':'1 小时','2h':'2 小时（半日）','4h':'4 小时','6h':'6 小时','8h':'8 小时','12h':'12 小时',
  '1d':'日线','3d':'3 日线','1w':'周线','1M':'月线','3M':'季线','12M':'12 个月（年线）'
};

let chart, view, period='1h', stop=()=>{};
const barCache=new Map();
const BAR_CACHE_MAX=64;
const barCacheKey=(source,symbol,per)=>source+':'+symbol+':'+per;
function cacheBars(source,symbol,per,data){
  if(!data||!Array.isArray(data.bars)||!data.bars.length)return;
  const k=barCacheKey(source,symbol,per);
  barCache.delete(k);
  barCache.set(k,{bars:data.bars.slice(),more:!!data.more,label:data.label||'',ts:Date.now()});
  while(barCache.size>BAR_CACHE_MAX)barCache.delete(barCache.keys().next().value);
}
function mergeBarCache(source,symbol,per,newBars){
  if(!Array.isArray(newBars)||!newBars.length)return;
  const k=barCacheKey(source,symbol,per), hit=barCache.get(k);
  if(!hit||!hit.bars.length)return;
  const latest=hit.bars.at(-1);
  if(newBars.length===1 && newBars[0].timestamp>=latest.timestamp){
    const bar=newBars[0];
    if(bar.timestamp===latest.timestamp)hit.bars[hit.bars.length-1]=bar;
    else{hit.bars.push(bar);if(hit.bars.length>600)hit.bars.shift();}
    hit.ts=Date.now();
    return;
  }
  const map=new Map(hit.bars.map(b=>[b.timestamp,b]));
  for(const b of newBars)map.set(b.timestamp,b);
  hit.bars=[...map.values()].sort((a,b)=>a.timestamp-b.timestamp).slice(-600);
  hit.ts=Date.now();
}
function getCachedBars(source,symbol,per){
  const k=barCacheKey(source,symbol,per), hit=barCache.get(k);
  if(!hit)return null;
  if(Date.now()-hit.ts>10*60*1000){barCache.delete(k);return null;}
  barCache.delete(k);barCache.set(k,hit);
  return hit;
}
window.barCache=barCache;
window.cacheBars=cacheBars;
window.getCachedBars=getCachedBars;
window.mergeBarCache=mergeBarCache;

const status=(message,state='idle',onRetry=null)=>{
  const isError=state===true||state==='error';
  const dotState=typeof state==='string'?state:(isError?'error':'ready');
  $('status').textContent=message;
  $('status').onclick=onRetry;
  $('status').onkeydown=onRetry?e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();onRetry();}
  }:null;
  $('status').setAttribute('role',onRetry?'button':'status');
  $('status').tabIndex=onRetry?0:-1;
  $('status').title=onRetry?message:'';
  $('status').dataset.error=String(isError);
  if($('status-dot'))$('status-dot').dataset.state=dotState;
};

function setChartState(state, message=''){
  const loading=$('chart-loading'), err=$('chart-error');
  // The controls live alongside the chart, so they remain operable while the plot is blocked.
  $('chart').inert=state!=='ready';
  if(loading)loading.hidden=state!=='loading';
  if(err){
    err.hidden=state!=='error';
    const configure=state==='error' && needsAlpacaKey(view?.source,message);
    $('chart-configure').hidden=!configure;
    $('chart-retry').classList.toggle('primary',!configure);
    if(state==='error' && $('chart-error-msg'))$('chart-error-msg').textContent=message||'行情加载失败，请检查网络或配置';
  }
}

const spotMetals=new Set(['GOLD','XAU','XAUUSD','XAU/USD','SILVER','XAG','XAGUSD','XAG/USD']);
function periodsForAsset(source,symbol){
  const allowed=markets[source]?.periods||['1d'];
  const kind=markets[source]?.kind||source;
  const code=String(symbol||'').trim().toUpperCase();
  const stable=['STABLE.C','STABLE.C.D','STABLE','STABLE.D'].includes(code);
  const dailyOnly=(kind==='metal'&&spotMetals.has(code))||(kind==='crypto_index'&&stable);
  const result=allowed.filter(p=>{
    if(dailyOnly&&!['1d','1w','1M','3M','12M'].includes(p))return false;
    if(p!=='8h'&&p!=='12M')return true;
    // Stored source settings can predate the current adapter capabilities.
    if(!sourceTemplates[kind]?.periods.includes(p))return false;
    if(kind==='metal'&&p==='8h')return ['GC','SI','CL','OIL','HG','NG'].includes(code);
    if(kind==='crypto_index')return ['STABLE.C','STABLE'].includes(code);
    return true;
  });
  return result.length?result:['1d'];
}
function periodAllowed(source,key,symbol=$('symbol')?.value){
  return periodsForAsset(source,symbol).includes(key);
}

function validPeriod(source,symbol,key){
  const allowed=periodsForAsset(source,symbol);
  return allowed.includes(key)?key:(allowed.includes('1d')?'1d':allowed[0]);
}

function drawNav(){
  const srcKey=$('source').value;
  if(!markets[srcKey]){$('periods').replaceChildren();return;}
  const market=markets[srcKey];
  $('periods').title=(market.kind||srcKey)==='metal'&&spotMetals.has($('symbol').value.toUpperCase())
    ?'现货金银支持日、周、月、季和年线。期货请单独选择 GC 或 SI。':'';
  period=validPeriod(srcKey,$('symbol').value,period);
  $('symbols').replaceChildren(...market.tickers.map(x=>Object.assign(document.createElement('option'),{value:x})));
  if(typeof window.renderPeriodBar==='function'){
    window.renderPeriodBar(srcKey);
    return;
  }
  $('periods').replaceChildren(...Object.entries(periods).filter(([key])=>periodAllowed(srcKey,key)).map(([key,p])=>{
    const button=Object.assign(document.createElement('button'),{type:'button',textContent:p[2],title:periodTitles[key]||p[2]});
    button.setAttribute('aria-pressed',String(key===period));
    button.onclick=()=>{period=key; drawNav(); show();};return button;
  }));
}

function quote(context,b,live=false,cached=false){
  if(!b || context!==view || b.timestamp<context.lastTime)return;
  const prevPrice=context.latest?.close;
  context.lastTime=b.timestamp;context.latest=b;
  $('price').textContent=formatPrice(b.close,context.source,context.symbol);
  $('stamp').textContent=new Intl.DateTimeFormat('zh-CN',{timeZone:context.zone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(b.timestamp);
  if(replayState?.active || (cached && quoteBook.get(assetKey(context))?.liveAt)){updatePriceChange();return;}
  activeQuote(context,b);
  // Only a live bar can trigger an alert. A cached close or a theme change cannot.
  if(live && !quoteBook.get(assetKey(context))?.session)checkPriceAlerts(context,b.close,prevPrice);
}

// v10 exposes the update callback through subscribeBar, not a chart.updateData method.
function pushChartBar(ctx,bar){
  if(!ctx.pushBar || ctx.abort.signal.aborted || !bar || bar.timestamp<ctx.lastTime)return false;
  ctx.pushBar(bar);
  mergeBarCache(ctx.source,ctx.symbol,ctx.period,[bar]);
  return true;
}

async function history(context, options={}){
  const params=new URLSearchParams({source:context.source,symbol:context.symbol,period:context.period,...options});
  const request=Object.fromEntries(params);
  const data=await (window.klyncDesktop
    ? window.klyncDesktop.send('marketBars',request)
    : window.webkit.messageHandlers.marketBars.postMessage(request));
  if(context.abort.signal.aborted)throw new DOMException('已切换行情','AbortError');
  if(data.error)throw new Error(data.error);
  return data;
}

// Switching loaders at the left edge can request the same page twice.
// Share the request, but let only the current loader deliver the result.
function earlierBars(c,timestamp){
  if(c.pendingHistory?.timestamp===timestamp)return c.pendingHistory.request;
  const request=history(c,{before:String(timestamp)}).then(data=>{
    const bars=data.bars.filter(bar=>bar.timestamp<timestamp);
    return {...data,bars,more:bars.length>0&&data.more};
  }).finally(()=>{
    if(c.pendingHistory?.request===request)c.pendingHistory=null;
  });
  c.pendingHistory={timestamp,request};
  return request;
}

function streamConfig(c){
  const symbol=c.symbol, exchange=markets[c.source]?.kind||c.source, p=c.period;
  // Locally aggregated candles refresh from complete source bars via REST.
  if(p==='12M'||(p==='8h'&&exchange!=='binance'))return null;
  if(exchange==='binance'){
    if(p==='3M')return null;
    return {
      url:'wss://data-stream.binance.vision/ws/'+symbol.replace('/','').toLowerCase()+'@kline_'+p,
      parse:d=>d.k&&[d.k.t,d.k.o,d.k.h,d.k.l,d.k.c,d.k.v,d.k.q]
    };
  }
  if(exchange==='okx')return {
    url:'wss://ws.okx.com:8443/ws/v5/business',
    sub:{op:'subscribe',args:[{channel:'candle'+({'1h':'1H','2h':'2H','4h':'4H','6h':'6Hutc','12h':'12Hutc','1d':'1Dutc','3d':'3Dutc','1w':'1Wutc','1M':'1Mutc','3M':'3Mutc'}[p]||p),instId:symbol.replace('/','-')}]},
    parse:d=>{const b=d.data?.[0];return b&&[...b.slice(0,6),b[7]];}
  };
  if(exchange==='kraken')return {
    url:'wss://ws.kraken.com/v2',
    sub:{method:'subscribe',params:{channel:'ohlc',symbol:[symbol],snapshot:false,
      interval:{'1m':1,'5m':5,'15m':15,'30m':30,'1h':60,'4h':240,'1d':1440,'1w':10080}[p]}},
    parse:d=>{const b=d.channel==='ohlc'&&d.data?.at(-1);return b&&[Date.parse(b.interval_begin),b.open,b.high,b.low,b.close,b.volume,b.vwap==null?undefined:b.volume*b.vwap];}
  };
}

// One subscription contract for the main chart and every grid cell. After a
// resume, callbacks from the previous socket must not update the active chart.
function candleStream(config,active,push,disconnected){
  let socket=null,retryTimer=null,retry=2000,stopped=false;
  function drop(){
    clearTimeout(retryTimer);
    const previous=socket;
    socket=null;
    if(previous){
      previous.onopen=previous.onmessage=previous.onclose=previous.onerror=null;
      try{previous.close();}catch{}
    }
  }
  function retryLater(){
    drop();
    if(stopped||!active())return;
    disconnected();
    retryTimer=setTimeout(connect,retry);
    retry=Math.min(retry*2,60000);
  }
  function connect(){
    if(!config||stopped||!active())return;
    let ws;
    try{ws=new WebSocket(config.url);}catch{retryLater();return;}
    socket=ws;
    const current=()=>ws===socket&&!stopped&&active();
    ws.onopen=()=>{
      if(!current()||!config.sub)return;
      try{ws.send(JSON.stringify(config.sub));}catch{retryLater();}
    };
    ws.onmessage=event=>{
      if(!current()||event.data==='pong')return;
      let values;
      try{
        const data=JSON.parse(event.data);
        if(!data||typeof data!=='object')return;
        if(data.event==='error'||data.success===false){retryLater();return;}
        values=config.parse(data);
        if(!Array.isArray(values)||values.length<6||values.slice(0,6).some(v=>
            !['number','string'].includes(typeof v)||v===''))return;
      }catch{return;}
      const [timestamp,open,high,low,close,volume]=values.slice(0,6).map(Number);
      if(![timestamp,open,high,low,close,volume].every(Number.isFinite)||timestamp<=0||low<=0||
          open<low||close<low||open>high||close>high||volume<0)return;
      const bar={timestamp,open,high,low,close,volume};
      const turnover=values[6];
      if((typeof turnover==='string'||typeof turnover==='number')&&turnover!==''&&Number.isFinite(Number(turnover)))
        bar.turnover=Number(turnover);
      retry=2000;
      push(bar);
    };
    ws.onerror=ws.onclose=()=>{if(current())retryLater();};
  }
  connect();
  return {
    resume(){drop();retry=2000;connect();},
    close(){stopped=true;drop();}
  };
}

function updates(c,callback){
  let closed=false, pollBusy=false, timer, wsSeen=0;
  const config=streamConfig(c), active=()=>!closed&&view===c;
  c.pushBar=callback;
  const apply=(b,live=true)=>{if(active() && pushChartBar(c,b))quote(c,b,live);};
  async function refresh(){
    if(!active()||pollBusy)return;
    pollBusy=true;
    const lastStreamUpdate=wsSeen, startedAt=Date.now();
    try{
      const newest=await history(c,{refresh:'1'}); if(!active()||wsSeen!==lastStreamUpdate)return;
      const latest=newest.bars.at(-1);
      let bars=newest.bars;
      if(latest && c.lastTime && newest.bars[0].timestamp>c.lastTime){
        const range=await history(c); if(!active()||wsSeen!==lastStreamUpdate)return;bars=range.bars;
      }
      for(const b of bars){
        if(b.timestamp===c.lastTime && c.lastTickAt>=startedAt)continue;
        apply(b,b===bars.at(-1));
      }
      if(!wsSeen||Date.now()-wsSeen>20000)status(config?'REST 定时刷新':'行情定时刷新 · '+(c.source==='ashare'?'30':'15')+' 秒','poll');
      if(c.needsKey){c.needsKey=false;window.paperDesk?.sync();}
    }catch(e){
      if(!active())return;
      if(needsAlpacaKey(c.source,e.message)){
        c.needsKey=true;window.paperDesk?.sync();
        status('刷新失败 · 点击配置 Alpaca 密钥','error',openAlpacaKey);
      }else status('刷新失败 · '+e.message,'error');
    }
    finally{pollBusy=false;}
  }
  const stream=candleStream(config,active,bar=>{
    wsSeen=Date.now();apply(bar);status('WebSocket 实时推送','live');
  },()=>{
    wsSeen=0;status('实时连接中断 · 切换 REST 并重连','warn');refresh();
  });
  c.resumeQuotes=()=>{if(active()){wsSeen=0;stream.resume();refresh();}};
  const tick=()=>{if(active()&&(!wsSeen||Date.now()-wsSeen>20000))refresh();};
  timer=setInterval(tick,c.source==='ashare'?30000:15000);
  if(!config)status('行情定时刷新 · '+(c.source==='ashare'?'30':'15')+' 秒','poll');
  return ()=>{closed=true;c.pushBar=null;c.resumeQuotes=null;clearInterval(timer);stream.close();};
}

// Yearly histories are short. Fit about 14 years on first load or reset,
// and leave manual zoom untouched during refresh and pagination.
function defaultBarSpace(key,el){
  if(key!=='12M')return 10;
  return Math.max(12,Math.min(48,Math.floor((el.clientWidth-120)/14)));
}

function show(){
  let source=$('source').value;
  if(!markets[source]){showUnavailableSource();return;}
  const rawSym=$('symbol').value.trim().toUpperCase();
  const symbol=typeof normalizeSymbolInput==='function'?normalizeSymbolInput(source,rawSym):rawSym;
  if(!symbol){openSymbolSearch();return;}
  period=validPeriod(source,symbol,period);
  if(typeof syncActiveTabPaneFromControls==='function' && syncActiveTabPaneFromControls(source,symbol,period)){
    return;
  }
  const market=markets[source]||{name:source,zone:'UTC',kind:source};
  if(view){leaveDrawing();view.abort.abort();}stop();stop=()=>{};
  if(chart)klinecharts.dispose($('chart'));
  const cachedInit=getCachedBars(source,symbol,period);
  const c=view={source,symbol,period,zone:market.zone,abort:new AbortController(),lastTime:0,refClose:null,restored:false};
  window.paperDesk?.sync();
  window.syncAIWithActiveAsset?.(source,symbol,typeof assetDisplayName==='function'?assetDisplayName({source,symbol}):'');
  $('symbol').value=symbol;
  const dispTitle=typeof formatAssetLabel==='function'?formatAssetLabel(source,symbol):symbol;
  $('title').textContent=dispTitle;
  if($('trigger-symbol'))$('trigger-symbol').textContent=dispTitle;
  if($('trigger-market'))$('trigger-market').textContent=venueShort[source]||market.name||source;
  $('price').textContent='—';$('stamp').textContent='';
  if($('price-change'))$('price-change').hidden=true;
  $('origin').textContent=cachedInit?.label||market.name;$('zone').textContent='时区 '+c.zone;
  if(!cachedInit){status('正在加载历史 K 线…','loading');setChartState('loading');}
  else{status('秒开缓存 · 正在同步最新…','ready');setChartState('ready');}
  chart=klinecharts.init($('chart'),{locale:'zh-CN',timezone:c.zone});
  resetTools();renderWatch();
  const initPrec=typeof resolvePricePrecision==='function'?resolvePricePrecision(source,cachedInit?.bars?.at(-1)?.close,symbol):2;
  chart.setSymbol({ticker:dispTitle,pricePrecision:initPrec,volumePrecision:2});
  chart.setPeriod({span:periods[period][0],type:periods[period][1]});
  applyAppearance();
  if(period==='12M')chart.setBarSpace(defaultBarSpace(period,$('chart')));
  chart.setDataLoader({
    async getBars({type,timestamp,callback}){
      if(type==='backward'){callback([],false);return;}
      const live=type!=='forward';
      if(live){
        const hit=getCachedBars(c.source,c.symbol,c.period);
        if(hit && hit.bars.length){
          if(hit.label)$('origin').textContent=hit.label;
          setChartState('ready');
          c.refClose=hit.bars.length>1?hit.bars.at(-2).close:hit.bars[0]?.open??null;
          quote(c,hit.bars.at(-1),false,true);
          c.hasEarlier=hit.more;
          callback(hit.bars.slice(),{forward:hit.more,backward:false});
          if(!c.restored && view===c){c.restored=true;restoreTools();}
          // 后台静默同步最新 1~3 根 K 线，零阻塞瞬开体验
          const cachedAt=hit.ts;
          const startedAt=Date.now();
          history(c,startedAt-cachedAt>30000?{}:{refresh:'1'}).then(fresh=>{
            if(view!==c||replayState?.active||!c.pushBar)return;
            if(!fresh?.bars?.length || fresh.bars.at(-1).timestamp<c.lastTime)throw new Error('无最新行情');
            if(fresh.label)$('origin').textContent=fresh.label;
            for(const b of fresh.bars){
              if(b.timestamp===c.lastTime && c.lastTickAt>=startedAt)continue;
              if(pushChartBar(c,b))quote(c,b,b===fresh.bars.at(-1));
            }
            status('历史行情已同步','ready');
          }).catch(e=>{
            if(view!==c||replayState?.active||c.abort.signal.aborted)return;
            if(needsAlpacaKey(c.source,e.message)){
              c.needsKey=true;window.paperDesk?.sync();
              status('仅显示缓存 · 点击配置 Alpaca 密钥','warn',openAlpacaKey);
              return;
            }
            const at=new Date(cachedAt).toLocaleTimeString('zh-CN',{hour12:false});
            status('缓存 '+at+' · 点击重试','warn',()=>{
              if(view===c && !replayState?.active)show();
            });
          });
          return;
        }
      }
      try{
        const data=await (live?history(c):earlierBars(c,timestamp));
        if(view!==c||replayState?.active)return;
        c.hasEarlier=data.more;
        $('origin').textContent=data.label;
        if(live){
          cacheBars(c.source,c.symbol,c.period,data);
          setChartState('ready');
          c.refClose=data.bars.length>1?data.bars.at(-2).close:data.bars[0]?.open??null;
          quote(c,data.bars.at(-1));
          status('历史行情已加载','ready');
          const realPrec=typeof resolvePricePrecision==='function'?resolvePricePrecision(c.source,data.bars.at(-1)?.close,c.symbol):initPrec;
          if(chart && realPrec!==chart.getSymbol?.()?.pricePrecision){
            callback(data.bars,{forward:data.more,backward:false});
            if(live&&data.bars.length&&!c.restored&&view===c){c.restored=true;restoreTools();}
            chart.setSymbol({ticker:typeof formatAssetLabel==='function'?formatAssetLabel(c.source,c.symbol):c.symbol,pricePrecision:realPrec,volumePrecision:2});
            return;
          }
        }
        callback(data.bars,{forward:data.more,backward:false});
        if(live&&data.bars.length&&!c.restored&&view===c){c.restored=true;restoreTools();}
      }catch(e){
        if(view===c&&!replayState?.active){
          callback([],false);
          if(type!=='forward')setChartState('error',e.message);
          if(needsAlpacaKey(c.source,e.message)){
            c.needsKey=true;window.paperDesk?.sync();
            status('美股 K 线未加载 · 点击配置 Alpaca 密钥','error',openAlpacaKey);
          }else status(e.message+' · 可点“重新加载”重试','error');
        }
      }
    },
    subscribeBar({callback}){if(view===c && c.lastTime){stop();stop=updates(c,callback);}},
    unsubscribeBar(){if(view===c){stop();stop=()=>{};}}
  });
  for(const name of Object.keys(workspace.indicators)){
    if(klinecharts.getSupportedIndicators().includes(name) && workspace.indicators[name]?.visible!==false)addIndicator(name);
  }
  chart.subscribeAction?.('onZoom',()=>renderAlertLines?.());
  chart.subscribeAction?.('onScroll',()=>renderAlertLines?.());
  renderIndicatorBar?.();
  renderTabBar?.();
  syncToolBadges();
}

$('controls').onsubmit=e=>{e.preventDefault();show();};
$('source').onchange=()=>{const source=$('source').value;$('symbol').value=markets[source].tickers[0];
  if(source==='ashare'||source==='alpaca'||!periodAllowed(source,period))period='1d';drawNav();show();};
new ResizeObserver(()=>{chart?.resize();resizeMultiGrid?.();renderAlertLines?.();}).observe($('chart'));
window.addEventListener('pagehide',()=>{view?.abort.abort();stop();disposeMultiGrid?.();});
startWorkspace();
