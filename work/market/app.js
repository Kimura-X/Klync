'use strict';
const $ = id => document.getElementById(id);
const markets = {
  binance: {name:'币安现货', tickers:['ETH/USDT','BTC/USDT','SOL/USDT'], zone:'UTC'},
  okx: {name:'OKX 现货', tickers:['ETH/USDT','BTC/USDT','SOL/USDT'], zone:'UTC'},
  kraken: {name:'Kraken 现货', tickers:['ETH/USD','BTC/USD','SOL/USD'], zone:'UTC'},
  alpaca: {name:'Alpaca · IEX', tickers:['AAPL','NVDA','TSLA','SPY'], zone:'America/New_York'},
  ashare: {name:'沪深 A 股 · 不复权', tickers:['SH000001'], zone:'Asia/Shanghai'}
};
const periods = {'1m':[1,'minute','1 分'],'5m':[5,'minute','5 分'],'15m':[15,'minute','15 分'],
                 '1h':[1,'hour','1 小时'],'8h':[8,'hour','8 小时'],'1d':[1,'day','日线'],'12M':[12,'month','12 个月']};
let chart, view, period='1h', stop=()=>{};
const status=(message,error=false)=>{ $('status').textContent=message; $('status').dataset.error=String(error); };
function drawNav(){
  const market=markets[$('source').value];
  $('symbols').replaceChildren(...market.tickers.map(x=>Object.assign(document.createElement('option'),{value:x})));
  const source=$('source').value;
  const allowed=key=>!(source==='ashare'&&['1m','8h'].includes(key))&&!(source==='kraken'&&key==='12M');
  if(!allowed(period))period='1d';
  $('periods').replaceChildren(...Object.entries(periods).filter(([key])=>allowed(key)).map(([key,p])=>{
    const button=Object.assign(document.createElement('button'),{type:'button',textContent:p[2]});
    button.setAttribute('aria-pressed',String(key===period));
    button.onclick=()=>{period=key; drawNav(); show();};return button;
  }));
}
function quote(context,b){
  if(!b || context!==view || b.timestamp<context.lastTime)return;
  context.lastTime=b.timestamp;
  $('price').textContent=b.close.toLocaleString('zh-CN',{maximumFractionDigits:8});
  $('stamp').textContent='K 线时间 '+new Intl.DateTimeFormat('zh-CN',{timeZone:context.zone,dateStyle:'short',timeStyle:'short',hour12:false}).format(b.timestamp);
}
async function history(context, options={}){
  const params=new URLSearchParams({source:context.source,symbol:context.symbol,period:context.period,...options});
  const response=await fetch('/api/bars?'+params,{signal:context.abort.signal});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'行情请求失败');
  return data;
}
function streamConfig(c){
  const symbol=c.symbol, exchange=c.source, p=c.period;
  if(p==='12M'||(p==='8h'&&exchange!=='binance'))return null;
  if(exchange==='binance')return {
    url:'wss://data-stream.binance.vision/ws/'+symbol.replace('/','').toLowerCase()+'@kline_'+p,
    parse:d=>d.k&&[d.k.t,d.k.o,d.k.h,d.k.l,d.k.c,d.k.v]
  };
  if(exchange==='okx')return {
    url:'wss://ws.okx.com:8443/ws/v5/business',
    sub:{op:'subscribe',args:[{channel:'candle'+({'1h':'1H','1d':'1Dutc'}[p]||p),instId:symbol.replace('/','-')}]},
    parse:d=>d.data?.[0]?.slice(0,6)
  };
  if(exchange==='kraken')return {
    url:'wss://ws.kraken.com/v2',
    sub:{method:'subscribe',params:{channel:'ohlc',symbol:[symbol],snapshot:false,
      interval:{'1m':1,'5m':5,'15m':15,'1h':60,'1d':1440}[p]}},
    parse:d=>{const b=d.channel==='ohlc'&&d.data?.at(-1);return b&&[Date.parse(b.interval_begin),b.open,b.high,b.low,b.close,b.volume];}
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
      // After suspension, recover all missing bars within the initial history window.
      if(latest && c.lastTime && newest.bars[0].timestamp>c.lastTime){
        const range=await history(c); if(!active()||wsSeen!==lastStreamUpdate)return;range.bars.forEach(apply);
      }else newest.bars.forEach(apply);
      if(!wsSeen||Date.now()-wsSeen>20000)status(config?'使用 REST 定时刷新':'行情定时刷新 · '+(c.source==='ashare'?'30':'15')+' 秒');
    }catch(e){if(active())status('刷新失败 · '+e.message,true);}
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
      wsSeen=Date.now();retry=2000;apply({timestamp,open,high,low,close,volume});status('WebSocket 实时更新');
    };
    socket.onerror=()=>socket.close();
    socket.onclose=()=>{if(!active())return;wsSeen=0;status('实时连接中断 · 切换 REST 并重连');refresh();retryTimer=setTimeout(connect,retry);retry=Math.min(retry*2,60000);};
  }
  if(config)connect();
  const tick=()=>{if(active()&&(!wsSeen||Date.now()-wsSeen>20000))refresh();};
  timer=setInterval(tick,c.source==='ashare'?30000:15000);
  if(!config)status('行情定时刷新 · '+(c.source==='ashare'?'30':'15')+' 秒');
  return ()=>{closed=true;clearInterval(timer);clearTimeout(retryTimer);if(socket){socket.onclose=null;socket.close();}};
}
function show(){
  const source=$('source').value, symbol=$('symbol').value.trim().toUpperCase();
  if(!symbol){$('symbol').focus();return;}
  const market=markets[source];
  if(view)view.abort.abort();stop();stop=()=>{};
  // Dispose before rendering another feed, so an old callback cannot mix symbols.
  if(chart)klinecharts.dispose($('chart'));
  const c=view={source,symbol,period,zone:market.zone,abort:new AbortController(),lastTime:0};
  $('symbol').value=symbol;$('title').textContent=symbol;$('price').textContent='—';$('stamp').textContent='';
  $('origin').textContent=market.name;$('zone').textContent='图表时区 · '+c.zone;status('正在加载历史 K 线…');
  chart=klinecharts.init($('chart'),{locale:'zh-CN',timezone:c.zone});
  chart.setTimezone(c.zone);
  chart.setSymbol({ticker:symbol,pricePrecision:source==='ashare'||source==='alpaca'?2:4,volumePrecision:2});
  chart.setPeriod({span:periods[period][0],type:periods[period][1]});
  if(period==='12M')chart.setBarSpace(40);
  chart.setDataLoader({
    async getBars({type,timestamp,callback}){
      if(type==='backward'){callback([],false);return;}
      try{
        const data=await history(c,type==='forward'?{before:String(timestamp)}:{});
        if(view!==c)return;
        $('origin').textContent=data.label;
        const live=type!=='forward';if(live){quote(c,data.bars.at(-1));status('历史行情已加载');}
        callback(data.bars,{forward:data.more,backward:false});
      }catch(e){if(view===c){callback([],false);status(e.message+' · 可点“查看行情”重试',true);}}
    },
    subscribeBar({callback}){if(view===c && c.lastTime){stop();stop=updates(c,callback);}},
    unsubscribeBar(){if(view===c){stop();stop=()=>{};}}
  });
  chart.createIndicator('VOL');
}
$('controls').onsubmit=e=>{e.preventDefault();show();};
$('source').onchange=()=>{const source=$('source').value;$('symbol').value=markets[source].tickers[0];
  if(source==='ashare'||source==='alpaca')period='1d';drawNav();show();};
new ResizeObserver(()=>chart?.resize()).observe($('chart'));
window.addEventListener('pagehide',()=>{view?.abort.abort();stop();});
drawNav();show();
