'use strict';
const $ = id => document.getElementById(id);
const markets = {
  binance: {name:'币安现货', kind:'binance', tickers:['ETH/USDT','BTC/USDT','SOL/USDT'], zone:'UTC', periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','12h','1d','3d','1w','1M','3M']},
  okx: {name:'OKX 现货', kind:'okx', tickers:['ETH/USDT','BTC/USDT','SOL/USDT'], zone:'UTC', periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','12h','1d','3d','1w','1M','3M']},
  kraken: {name:'Kraken 现货', kind:'kraken', tickers:['ETH/USD','BTC/USD','SOL/USD'], zone:'UTC', periods:['1m','5m','15m','30m','1h','4h','1d','1w']},
  alpaca: {name:'Alpaca · IEX', kind:'alpaca', tickers:['AAPL','NVDA','TSLA','SPY'], zone:'America/New_York', periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','12h','1d','3d','1w','1M','3M']},
  ashare: {name:'沪深 A 股 · 不复权', kind:'ashare', tickers:['002475','600519','000001','300750'], zone:'Asia/Shanghai', periods:['1m','5m','15m','30m','1h','2h','1d','1w','1M','3M']}
};
const periods = {
  '1m':[1,'minute','1m'], '3m':[3,'minute','3m'], '5m':[5,'minute','5m'], '15m':[15,'minute','15m'], '30m':[30,'minute','30m'],
  '1h':[1,'hour','1h'], '2h':[2,'hour','2h'], '4h':[4,'hour','4h'], '6h':[6,'hour','6h'], '12h':[12,'hour','12h'],
  '1d':[1,'day','1D'], '3d':[3,'day','3D'], '1w':[1,'week','1W'], '1M':[1,'month','1M'], '3M':[3,'month','3M']
};
const periodTitles = {
  '1m':'1 分钟','3m':'3 分钟','5m':'5 分钟','15m':'15 分钟','30m':'30 分钟',
  '1h':'1 小时','2h':'2 小时（半日）','4h':'4 小时','6h':'6 小时','12h':'12 小时',
  '1d':'日线','3d':'3 日线','1w':'周线','1M':'月线','3M':'季线'
};

let chart, view, period='1h', stop=()=>{};
const barCache=new Map();
const BAR_CACHE_MAX=64;
const barCacheKey=(source,symbol,per)=>source+':'+symbol+':'+per;
function cacheBars(source,symbol,per,data){
  if(!data||!Array.isArray(data.bars)||!data.bars.length)return;
  const k=barCacheKey(source,symbol,per);
  barCache.delete(k);
  barCache.set(k,{bars:data.bars,more:!!data.more,label:data.label||'',ts:Date.now()});
  while(barCache.size>BAR_CACHE_MAX)barCache.delete(barCache.keys().next().value);
}
function mergeBarCache(source,symbol,per,newBars){
  if(!Array.isArray(newBars)||!newBars.length)return;
  const k=barCacheKey(source,symbol,per), hit=barCache.get(k);
  if(!hit||!hit.bars.length)return;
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

const status=(message,state='idle')=>{
  const isError=state===true||state==='error';
  const dotState=typeof state==='string'?state:(isError?'error':'ready');
  $('status').textContent=message;
  $('status').dataset.error=String(isError);
  if($('status-dot'))$('status-dot').dataset.state=dotState;
};

function setChartState(state, message=''){
  const loading=$('chart-loading'), err=$('chart-error');
  if(loading)loading.hidden=state!=='loading';
  if(err){
    err.hidden=state!=='error';
    if(state==='error' && $('chart-error-msg'))$('chart-error-msg').textContent=message||'行情加载失败，请检查网络或配置';
  }
}

function periodAllowed(source,key){
  const m=markets[source];
  if(m && Array.isArray(m.periods) && m.periods.length)return m.periods.includes(key);
  if(source==='ashare')return ['1m','5m','15m','30m','1h','2h','1d','1w','1M','3M'].includes(key);
  return !(source==='kraken' && ['3m','2h','6h','12h','3d','1M','3M'].includes(key));
}

function drawNav(){
  const srcKey=markets[$('source').value]?$('source').value:Object.keys(markets)[0];
  if(srcKey && $('source').value!==srcKey)$('source').value=srcKey;
  const market=markets[srcKey]||{tickers:['ETH/USDT'],periods:Object.keys(periods)};
  if(!periodAllowed(srcKey,period))period=(market.periods&&market.periods.includes('1d')?'1d':(market.periods&&market.periods[0]))||'1d';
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

function quote(context,b){
  if(!b || context!==view || b.timestamp<context.lastTime)return;
  const prevPrice=context.latest?.close;
  context.lastTime=b.timestamp;context.latest=b;activeQuote(context,b);
  $('price').textContent=formatPrice(b.close,context.source,context.symbol);
  $('stamp').textContent=new Intl.DateTimeFormat('zh-CN',{timeZone:context.zone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(b.timestamp);
  if(typeof checkPriceAlerts==='function' && !replayState?.active)checkPriceAlerts(context,b.close,prevPrice);
}

async function history(context, options={}){
  const params=new URLSearchParams({source:context.source,symbol:context.symbol,period:context.period,...options});
  const data=await window.webkit.messageHandlers.marketBars.postMessage(Object.fromEntries(params));
  if(context.abort.signal.aborted)throw new DOMException('已切换行情','AbortError');
  if(data.error)throw new Error(data.error);
  return data;
}

function streamConfig(c){
  const symbol=c.symbol, exchange=markets[c.source]?.kind||c.source, p=c.period;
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

function updates(c,callback){
  let closed=false, pollBusy=false, socket, timer, retryTimer, wsSeen=0, retry=2000;
  const config=streamConfig(c), active=()=>!closed&&view===c;
  const apply=b=>{if(active() && b.timestamp>=c.lastTime){callback(b);quote(c,b);}};
  async function refresh(){
    if(!active()||pollBusy)return;
    pollBusy=true;
    const lastStreamUpdate=wsSeen;
    try{
      const newest=await history(c,{refresh:'1'}); if(!active()||wsSeen!==lastStreamUpdate)return;
      const latest=newest.bars.at(-1);
      if(latest && c.lastTime && newest.bars[0].timestamp>c.lastTime){
        const range=await history(c); if(!active()||wsSeen!==lastStreamUpdate)return;range.bars.forEach(apply);
      }else newest.bars.forEach(apply);
      if(!wsSeen||Date.now()-wsSeen>20000)status(config?'REST 定时刷新':'行情定时刷新 · '+(c.source==='ashare'?'30':'15')+' 秒','poll');
    }catch(e){if(active())status('刷新失败 · '+e.message,'error');}
    finally{pollBusy=false;}
  }
  function connect(){
    if(!active()||!config)return;
    socket=new WebSocket(config.url);
    socket.onopen=()=>{if(active()&&config.sub)socket.send(JSON.stringify(config.sub));};
    socket.onmessage=event=>{
      if(!active()||event.data==='pong')return;
      let d;try{d=JSON.parse(event.data);}catch{return;}
      if(d.event==='error'||d.success===false){socket.close();return;}
      const values=config.parse(d);if(!values)return;
      const [timestamp,open,high,low,close,volume]=values.map(Number);
      if(![timestamp,open,high,low,close,volume].every(Number.isFinite)||low<=0||high<low)return;
      const bar={timestamp,open,high,low,close,volume};
      const turnover=values[6];
      if(turnover!=null && turnover!=='' && Number.isFinite(Number(turnover)))bar.turnover=Number(turnover);
      wsSeen=Date.now();retry=2000;apply(bar);status('WebSocket 实时推送','live');
    };
    socket.onerror=()=>socket.close();
    socket.onclose=()=>{if(!active())return;wsSeen=0;status('实时连接中断 · 切换 REST 并重连','warn');refresh();retryTimer=setTimeout(connect,retry);retry=Math.min(retry*2,60000);};
  }
  if(config)connect();
  const tick=()=>{if(active()&&(!wsSeen||Date.now()-wsSeen>20000))refresh();};
  timer=setInterval(tick,c.source==='ashare'?30000:15000);
  if(!config)status('行情定时刷新 · '+(c.source==='ashare'?'30':'15')+' 秒','poll');
  return ()=>{closed=true;clearInterval(timer);clearTimeout(retryTimer);if(socket){socket.onclose=null;socket.close();}};
}

function show(){
  let source=$('source').value;
  if(!markets[source]){source=Object.keys(markets)[0]||'binance';$('source').value=source;}
  const rawSym=$('symbol').value.trim().toUpperCase();
  const symbol=typeof normalizeSymbolInput==='function'?normalizeSymbolInput(source,rawSym):rawSym;
  if(!symbol){openSymbolSearch();return;}
  if(!periodAllowed(source,period))period=(markets[source]?.periods?.includes('1d')?'1d':markets[source]?.periods?.[0])||'1d';
  if(typeof syncActiveTabPaneFromControls==='function' && syncActiveTabPaneFromControls(source,symbol,period)){
    return;
  }
  const market=markets[source]||{name:source,zone:'UTC',kind:source};
  if(view){leaveDrawing();view.abort.abort();}stop();stop=()=>{};
  if(chart)klinecharts.dispose($('chart'));
  const cachedInit=getCachedBars(source,symbol,period);
  const c=view={source,symbol,period,zone:market.zone,abort:new AbortController(),lastTime:0,refClose:null,restored:false};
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
          quote(c,hit.bars.at(-1));
          callback(hit.bars,{forward:hit.more,backward:false});
          if(!c.restored && view===c){c.restored=true;restoreTools();}
          // 后台静默同步最新 1~3 根 K 线，零阻塞瞬开体验
          const stale=Date.now()-hit.ts>30000;
          history(c,stale?{}:{refresh:'1'}).then(fresh=>{
            if(view!==c||!fresh?.bars?.length)return;
            if(fresh.label)$('origin').textContent=fresh.label;
            if(stale){cacheBars(c.source,c.symbol,c.period,fresh);}
            else{mergeBarCache(c.source,c.symbol,c.period,fresh.bars);}
            for(const b of fresh.bars){
              if(b.timestamp>=c.lastTime){chart?.updateData?.(b);quote(c,b);}
            }
            status('历史行情已同步','ready');
          }).catch(()=>{if(view===c)status('已展示缓存 · 点击可刷新','ready');});
          return;
        }
      }
      try{
        const data=await history(c,type==='forward'?{before:String(timestamp)}:{});
        if(view!==c)return;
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
        if(view===c){
          callback([],false);
          if(type!=='forward')setChartState('error',e.message);
          status(e.message+' · 可点“重新加载”重试','error');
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
