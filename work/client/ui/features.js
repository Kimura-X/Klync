'use strict';
let imeComposing = false, imeEndedAt = -Infinity;
document.addEventListener('compositionstart', () => { imeComposing = true; }, true);
document.addEventListener('compositionend', () => { imeComposing = false; imeEndedAt = performance.now(); }, true);
// macOS WKWebView 在拼音回车上屏时常先触发 compositionend 再触发 Enter keydown，用 80ms 窗口防误发
function isIMEEvent(e) {
  return Boolean(e.isComposing || e.keyCode === 229 || imeComposing || (performance.now() - imeEndedAt) < 80);
}
window.isIMEEvent = isIMEEvent;

const drawNames = {
  segment:'趋势线段', rayLine:'射线', straightLine:'延长直线', horizontalStraightLine:'水平线', horizontalRayLine:'水平射线',
  horizontalSegment:'水平线段', verticalStraightLine:'垂直线', verticalRayLine:'垂直射线', verticalSegment:'垂直线段',
  priceLine:'价格线', parallelStraightLine:'平行线', priceChannelLine:'价格通道', fibonacciLine:'斐波那契回撤',
  brush:'画笔', simpleAnnotation:'文字标注', simpleTag:'价格标签'
};
const drawHelp = {
  segment:'依次点击起点与终点', rayLine:'点击起点与延伸方向', straightLine:'点击两点绘无限直线',
  horizontalStraightLine:'点击图表放置水平线', horizontalRayLine:'点击起点向右延伸', horizontalSegment:'点击起点与终点',
  verticalStraightLine:'点击图表放置垂直线', verticalRayLine:'点击起点向下延伸', verticalSegment:'点击起点与终点',
  priceLine:'点击图表标注价格线', parallelStraightLine:'依次点击三个锚点', priceChannelLine:'依次点击三个锚点',
  fibonacciLine:'点击波段起点与终点', brush:'按住拖动自由绘制', simpleAnnotation:'点击图表放置标注', simpleTag:'点击图表放置标签'
};
const drawPointsHint = {
  segment:'2 点', rayLine:'2 点', straightLine:'2 点', priceLine:'1 点',
  horizontalStraightLine:'1 点', horizontalRayLine:'1 点', horizontalSegment:'2 点',
  verticalStraightLine:'1 点', verticalRayLine:'1 点', verticalSegment:'2 点',
  fibonacciLine:'2 点', priceChannelLine:'3 点', parallelStraightLine:'3 点',
  brush:'手绘', simpleAnnotation:'文字', simpleTag:'标签'
};
// TradingView 风格左侧 4 大画线工具组
const drawGroups = {
  trend:{title:'趋势与射线',btn:'trend',items:['segment','rayLine','straightLine','priceLine']},
  levels:{title:'水平与垂直',btn:'horizontal',items:['horizontalStraightLine','horizontalRayLine','horizontalSegment','verticalStraightLine','verticalRayLine','verticalSegment']},
  fib:{title:'测算与通道',btn:'rail-fib',items:['fibonacciLine','priceChannelLine','parallelStraightLine']},
  annotate:{title:'画笔与标注',btn:'rail-annotate',items:['brush','simpleAnnotation','simpleTag']}
};
const railMemory = {trend:'segment',levels:'horizontalStraightLine',fib:'fibonacciLine',annotate:'brush'};

// 16 种画线的静态矢量路径（viewBox 0 0 20 20，纯几何无外部依赖）
const drawIconPaths = {
  segment:'<path d="M4 15L16 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="4.5" cy="14.6" r="1.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/><circle cx="15.5" cy="5.4" r="1.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/>',
  rayLine:'<path d="M4 15L17 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="4.5" cy="14.6" r="1.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/><circle cx="11.5" cy="8.9" r="1.5" fill="currentColor"/>',
  straightLine:'<path d="M2.5 16L17.5 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="7" cy="12.4" r="1.5" fill="var(--bg)" stroke="currentColor" stroke-width="1.3"/><circle cx="13" cy="7.6" r="1.5" fill="var(--bg)" stroke="currentColor" stroke-width="1.3"/>',
  priceLine:'<path d="M3 10h10.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><rect x="13" y="7.4" width="4.5" height="5.2" rx="1" fill="currentColor"/>',
  horizontalStraightLine:'<path d="M2.5 10h15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="10" r="1.7" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/>',
  horizontalRayLine:'<path d="M5 10h12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="5" cy="10" r="1.7" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/>',
  horizontalSegment:'<path d="M4.5 10h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="4.5" cy="10" r="1.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/><circle cx="15.5" cy="10" r="1.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/>',
  verticalStraightLine:'<path d="M10 2.5v15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="10" r="1.7" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/>',
  verticalRayLine:'<path d="M10 5v12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="5" r="1.7" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/>',
  verticalSegment:'<path d="M10 4.5v11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="4.5" r="1.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="15.5" r="1.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.4"/>',
  fibonacciLine:'<path d="M3 4.5h14M3 8.5h14M3 12.5h14M3 16h14" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/><circle cx="5.5" cy="4.5" r="1.4" fill="currentColor"/><circle cx="14.5" cy="16" r="1.4" fill="currentColor"/>',
  priceChannelLine:'<path d="M3.5 12.5L15 5M5 15.5L16.5 8" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/><path d="M4.2 14l11.5-7.5" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2 2" opacity=".6"/>',
  parallelStraightLine:'<path d="M3.5 11.5L15.5 4.5M4.5 15.5L16.5 8.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  brush:'<path d="M13.8 3.6l2.6 2.6-8.6 8.6-3.4.9.9-3.4 8.5-8.7Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  simpleAnnotation:'<path d="M4.5 5h11M10 5v10.5M7.5 15.5h5" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/>',
  simpleTag:'<path d="M4 6.5h8.2L16.5 10l-4.3 3.5H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="6.6" cy="10" r="1.1" fill="currentColor"/>'
};

const penPresets = ['#38bdf8','#10d98e','#ff4d6a','#f59e0b','#a855f7','#94a3b8'];
const priceIndicators = new Set(['MA','EMA','SMA','BOLL','BBI','SAR','AVP']);
const candleTypes = {candle_solid:'实心蜡烛', candle_stroke:'空心蜡烛',candle_up_stroke:'上涨空心',candle_down_stroke:'下跌空心',ohlc:'OHLC 美国线',area:'面积图'};
const candleShort = {candle_solid:'蜡烛', candle_stroke:'空心',candle_up_stroke:'涨空',candle_down_stroke:'跌空',ohlc:'OHLC',area:'面积'};
const defaultThemeOptions = {light:'冷钛白', black:'极简纯黑'};
// All four bases are still valid for imported files and older workspaces.
const themeOptions = {...defaultThemeOptions, dark:'暗蓝科技', nord:'北欧深蓝'};
const themeMeta = {
  light: { isDark:false, swBg:'#f8fafd', swAc:'#2563eb', exportBg:'#ffffff', green:'#059669', red:'#e11d48', grid:'#eef2f7', axis:'#dde5ef', text:'#64748b', cross:'rgba(37,99,235,0.40)', crossBg:'#0f172a', area:'#2563eb', areaTop:'rgba(37,99,235,0.18)', areaBot:'rgba(37,99,235,0.02)' },
  dark:  { isDark:true,  swBg:'#0e131e', swAc:'#38bdf8', exportBg:'#0b0f17', green:'#10d98e', red:'#ff4d6a', grid:'#182030', axis:'#1e293b', text:'#7c8aa5', cross:'rgba(56,189,248,0.45)', crossBg:'#1a2334', area:'#38bdf8', areaTop:'rgba(56,189,248,0.22)', areaBot:'rgba(56,189,248,0.02)' },
  black: { isDark:true,  swBg:'#000000', swAc:'#e2e8f0', exportBg:'#0d1016', green:'#089981', red:'#f23645', grid:'#181c26', axis:'#1e222c', text:'#787b86', cross:'rgba(209,212,220,0.34)', crossBg:'#262a34', area:'#e2e8f0', areaTop:'rgba(226,232,240,0.18)', areaBot:'rgba(226,232,240,0.01)' },
  nord:  { isDark:true,  swBg:'#1b2230', swAc:'#7dd3fc', exportBg:'#1b2230', green:'#34d399', red:'#fb7185', grid:'#242e40', axis:'#2d394f', text:'#8899b4', cross:'rgba(125,211,252,0.45)', crossBg:'#253145', area:'#7dd3fc', areaTop:'rgba(125,211,252,0.20)', areaBot:'rgba(125,211,252,0.02)' }
};
const precisionOptions = {'0':'0 位整数','1':'1 位小数','2':'2 位小数（默认）','3':'3 位小数','4':'4 位小数','5':'5 位小数','6':'6 位小数','auto':'自动适配'};
function getThemeMeta(theme){ return themeMeta[theme] || themeMeta.light; }
function resolvePricePrecision(source, samplePrice, symbol){
  const pref = String(workspace?.appearance?.pricePrecision ?? '2');
  const kind = markets[source]?.kind || source;
  if(kind === 'crypto_index')return 2;
  const abs = Number.isFinite(samplePrice) ? Math.abs(samplePrice) : NaN;
  if(pref === '2' || pref === 'auto'){
    if(kind === 'forex'){
      if(Number.isFinite(abs) && abs > 0)return abs < 0.1 ? 5 : 4;
      return String(symbol||'').toUpperCase().startsWith('JPY') ? 5 : 4;
    }
    if(Number.isFinite(abs) && abs > 0 && abs < 1)return abs < 0.1 ? 5 : 4;
    if(!Number.isFinite(abs) && /\/(BTC|ETH|BNB)$/.test(String(symbol||'').toUpperCase()))return 5;
  }
  if(/^[0-6]$/.test(pref))return Number(pref);
  if(['ashare','alpaca','tencent','sina'].includes(kind))return 2;
  if(Number.isFinite(abs) && abs > 0){
    if(abs >= 100)return 2;
    if(abs >= 1)return 4;
    if(abs >= 0.01)return 5;
    return 6;
  }
  return 2;
}
window.resolvePricePrecision = resolvePricePrecision;
const _CRYPTO_QUOTES=['USDT','USDC','FDUSD','BUSD','TUSD','USD','BTC','ETH','BNB','EUR','GBP','JPY','TRY','SOL'];
const _CI_ALIAS_MAP={'BTCD':'BTC.D','ETHD':'ETH.D','STABLE':'STABLE.C','STABLE.D':'STABLE.C.D'};
function normalizeSymbolInput(source, raw){
  const s=String(raw||'').trim().toUpperCase();
  if(!s)return '';
  const kind=markets[source]?.kind||source;
  if(['binance','okx','kraken','coinbase'].includes(kind)){
    const norm=s.replace(/[-_]/g,'/');
    if(norm.includes('/'))return norm;
    for(const q of _CRYPTO_QUOTES){
      if(norm.length>q.length+1 && norm.endsWith(q))return norm.slice(0,-q.length)+'/'+q;
    }
    if(/^[A-Z0-9]{2,10}$/.test(norm))return norm+(kind==='kraken'||kind==='coinbase'?'/USD':'/USDT');
    return norm;
  }
  if(kind==='ashare' && /^(SH(?:60[0135]|688)|SZ(?:00[0-3]|30[01]))\d{3}$/.test(s))return s.slice(2);
  if(kind==='hkstock' && /^\d{1,5}(?:\.HK)?$/.test(s))return s.split('.')[0].padStart(5,'0');
  if(kind==='forex')return s.replace(/[\/\-]/g,'').replace(/=X$/,'').replace(/^FX_S/,'');
  if(kind==='crypto_index')return _CI_ALIAS_MAP[s]||s;
  return s;
}
window.normalizeSymbolInput = normalizeSymbolInput;
const venueNames = {binance:'币安',okx:'OKX',kraken:'Kraken',alpaca:'美股 · IEX',ashare:'沪深 A 股',hkstock:'港股 · 腾讯行情',forex:'外汇 · 实时汇率',metal:'贵金属 / 期货',crypto_index:'加密市占率 / 指数'};
const venueShort = {binance:'币安',okx:'OKX',kraken:'Kraken',alpaca:'美股',ashare:'A 股',hkstock:'港股',forex:'外汇',metal:'贵金属',crypto_index:'市占率'};
// Lookup metadata for explicit searches and existing charts only. Never seed a ranking with aliases.
const stockNames = {
  ashare:{'000001':'平安银行','000858':'五粮液','002475':'立讯精密','002734':'利民股份',
    '300750':'宁德时代','600519':'贵州茅台','600593':'大连圣亚','603099':'长白山'},
  hkstock:{'00700':'腾讯控股','01810':'小米集团','03690':'美团','09988':'阿里巴巴'}
};
const searchAliases = {
  'ETH/USDT':'以太坊 Ethereum','BTC/USDT':'比特币 Bitcoin','ETH/BTC':'以太坊/比特币 ETHBTC','SOL/USDT':'Solana SOL','ZEC/USDT':'大零币 Zcash ZEC',
  'ETH/USD':'以太坊 Ethereum','BTC/USD':'比特币 Bitcoin','SOL/USD':'Solana',
  'AAPL':'苹果 Apple','NVDA':'英伟达 Nvidia','TSLA':'特斯拉 Tesla','SPY':'标普 500 ETF',
  'ANT':'ANT Anthropic','SNDK':'闪迪 SanDisk','MU':'美光 Micron','AMD':'AMD 超威半导体',
  'SPCX':'SPCX SpaceX','GOOGL':'谷歌 Google Alphabet','INTC':'英特尔 Intel','MSTR':'微策略 MicroStrategy',
  'SH000001':'上证指数 上证综指 SSEC','HSI':'恒生指数',...stockNames.ashare,...stockNames.hkstock,
  'USDCNY':'美元兑人民币 汇率 USD/CNY','USDCNH':'离岸人民币 汇率 USD/CNH','JPYCNY':'日元兑人民币 汇率 JPY/CNY','HKDCNY':'港元兑人民币 汇率 HKD/CNY','EURCNY':'欧元兑人民币 EUR/CNY','GBPCNY':'英镑兑人民币 GBP/CNY','AUDCNY':'澳元兑人民币 AUD/CNY','EURUSD':'欧元兑美元 EUR/USD','USDJPY':'美元兑日元 USD/JPY',
  'GOLD':'现货黄金 伦敦金 XAUUSD','XAGUSD':'现货白银 伦敦银 XAG','XAU':'现货黄金 GOLD','XAG':'现货白银 XAGUSD',
  'AU0':'沪金主连 黄金','AG0':'沪银主连 白银','GC':'纽约黄金 COMEX','SI':'纽约白银','CL':'WTI 原油','OIL':'布伦特原油 Brent','SC0':'上海原油期货','HG':'COMEX 铜','CU0':'沪铜主连','NG':'天然气',
  'BTC.D':'比特币市占率 BTCD','ETH.D':'以太坊市占率 ETHD','TOTAL':'加密货币总市值','TOTAL2':'加密总市值(除BTC)','TOTAL3':'山寨币总市值(除BTC/ETH)','STABLE.C':'稳定币总市值 STABLE','STABLE.C.D':'稳定币市占率 STABLED',
  '005930':'三星电子 Samsung','000660':'SK海力士'
};
const defaults = {
  watch:[{source:'binance',symbol:'BTC/USDT'},{source:'binance',symbol:'ETH/USDT'},{source:'alpaca',symbol:'AAPL'},{source:'ashare',symbol:'SH000001',name:'上证指数'},{source:'metal',symbol:'GOLD',name:'现货黄金'},{source:'forex',symbol:'USDCNY',name:'美元兑人民币'}],
  drawings:{}, indicators:{VOL:{placement:'sub',params:null}},
  appearance:{theme:'light',iconTheme:'dark',menuBar:true,menuBarPrice:false,menuBarTicker:'off',menuBarLocked:false,privacyMode:false,pricePrecision:'2',candle:'candle_solid',axis:'normal',zone:'market',grid:true,cross:true,tooltip:'always',last:true,reverse:false,position:'right',colors:'default',cryptoChangeMode:'utc0',syncGridZoom:true},
  pen:{color:'#38bdf8',size:2,mode:'normal',style:'solid',stayInDrawing:false},
  alerts:[], indicatorTemplates:[], indicatorPrefs:{}, favoritePeriods:['5m','15m','1h','4h','1d','1w'], collapsedGroups:{}, positions:{}, activeScripts:[],
  sidebar:true
};

let workspace, saveBlocked=false, drawing=null, selected=null, replaying=false, toolsReady=false, noticeTimer, flyoutKey=null;
let measureMode=false, measureState=null, watchSort={by:'default',dir:'desc'}, watchFilterQuery='', replayState=null;
let multiGridInstances=[], syncingGridZoom=false, watchDrag=null;
const adapterLabels={binance:'币安现货',okx:'OKX 现货',kraken:'Kraken 现货',coinbase:'Coinbase 现货',alpaca:'Alpaca 美股',ashare:'东方财富 / 沪深 A 股',hkstock:'港股 · 腾讯行情',forex:'外汇 · 实时汇率',metal:'贵金属 / 期货',crypto_index:'加密市占率 / 指数',yahoo:'Yahoo Finance 全球',naver:'韩国股市 · Naver',tencent:'腾讯财经',sina:'新浪财经',custom_json:'自定义接口'};
const sourceTemplates={
  binance:{name:'币安现货',shortName:'币安',kind:'binance',group:'crypto',zone:'UTC',tickers:['ETH/USDT','BTC/USDT','ETH/BTC','SOL/USDT'],periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M','3M','12M'],config:{},publicFree:true,desc:'免费公开渠道，无需填写地址或 API Key，支持主流加密货币交易对（含 ETH/BTC）。'},
  okx:{name:'OKX 现货',shortName:'OKX',kind:'okx',group:'crypto',zone:'UTC',tickers:['ETH/USDT','BTC/USDT','ETH/BTC','SOL/USDT'],periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M','3M','12M'],config:{},publicFree:true,desc:'免费公开渠道，无需填写地址或 API Key，支持主流加密货币交易对（含 ETH/BTC）。'},
  kraken:{name:'Kraken 现货',shortName:'Kraken',kind:'kraken',group:'crypto',zone:'UTC',tickers:['ETH/USD','BTC/USD','SOL/USD'],periods:['1m','5m','15m','30m','1h','4h','8h','1d','1w'],config:{},publicFree:true,desc:'免费公开渠道，无需填写地址或 API Key，支持美元计价主流加密资产。'},
  coinbase:{name:'Coinbase 现货',shortName:'Coinbase',kind:'coinbase',group:'crypto',zone:'UTC',tickers:['BTC/USD','ETH/USD','SOL/USD','DOGE/USD'],periods:['1m','5m','15m','1h','8h','1d','12M'],config:{},publicFree:true,desc:'免费公开美区加密货币交易所行情，支持 1m~1d K 线。'},
  hkstock:{name:'港股 · 腾讯行情',shortName:'港股',kind:'hkstock',group:'hk',zone:'Asia/Hong_Kong',tickers:['HSI'],periods:['1d','1w','1M','3M','12M'],config:{fqt:'qfq'},publicFree:true,desc:'免费公开港股专线，支持 5 位港股代码与恒生指数（HSI），支持前/后/不复权。'},
  forex:{name:'外汇 · 实时汇率',shortName:'外汇',kind:'forex',group:'forex',zone:'Asia/Shanghai',tickers:['USDCNY','JPYCNY','HKDCNY','EURUSD','USDJPY'],periods:['5m','15m','30m','1h','2h','4h','6h','12h','1d','3d','1w','1M','3M','12M'],config:{},publicFree:true,desc:'免费公开外汇行情（新浪外汇 + Yahoo 备用），支持 USDCNY、JPYCNY、HKDCNY 等主流汇率 1 秒实时报价与多周期 K 线。'},
  metal:{name:'贵金属 / 期货',shortName:'贵金属',kind:'metal',group:'metal',zone:'Asia/Shanghai',tickers:['GOLD','XAGUSD','AU0','AG0','GC','SI','CL'],periods:['5m','15m','30m','1h','2h','4h','8h','1d','1w','1M','3M','12M'],config:{},publicFree:true,desc:'免费公开贵金属与商品期货：现货黄金 GOLD / 现货白银 XAGUSD、沪金 AU0 / 沪银 AG0、COMEX 黄金 GC / 白银 SI / 原油 CL。'},
  crypto_index:{name:'加密市占率 / 指数',shortName:'市占率',kind:'crypto_index',group:'index',zone:'UTC',tickers:['BTC.D','ETH.D','TOTAL','TOTAL3','STABLE.C','STABLE.C.D'],periods:['1h','4h','1d','1w','1M','12M'],config:{},publicFree:true,desc:'免费公开加密宏观指数（CoinMarketCap + DefiLlama）：支持 BTC.D、ETH.D、TOTAL、TOTAL3、STABLE.C、STABLE.C.D。'},
  yahoo:{name:'Yahoo Finance 全球',shortName:'Yahoo',kind:'yahoo',group:'us',zone:'America/New_York',tickers:['AAPL','NVDA','0700.HK','GC=F','^IXIC','2330.TW'],periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M','3M'],config:{},publicFree:true,desc:'覆盖免 Key 美股、港股、台股、全球指数与黄金期货；遇限流时美/港股日线自动故障转移至腾讯源。'},
  naver:{name:'韩国股市 · Naver',shortName:'韩股',kind:'naver',group:'custom',zone:'Asia/Shanghai',tickers:['005930','000660','035420'],periods:['1d','1w','1M','12M'],config:{},publicFree:true,desc:'免费公开韩国证券交易所（KRX）行情，输入 6 位代码如 005930（三星电子）。'},
  tencent:{name:'腾讯财经',shortName:'腾讯',kind:'tencent',group:'cn',zone:'Asia/Shanghai',tickers:['SH000001','HSI'],periods:['1d','1w','1M','3M','12M'],config:{fqt:'qfq'},publicFree:true,desc:'免费公开渠道，无需 Key，支持 A 股、港股及美股日/周/月/季/年线。'},
  sina:{name:'新浪财经',shortName:'新浪',kind:'sina',group:'cn',zone:'Asia/Shanghai',tickers:[],periods:['1m','5m','15m','30m','1h','2h','1d','1w','1M','3M','12M'],config:{},publicFree:true,desc:'免费公开渠道，无需 Key，支持沪深 6 位 A 股 1 分至年线行情。'},
  ashare:{name:'沪深 A 股',shortName:'A 股',kind:'ashare',group:'cn',zone:'Asia/Shanghai',tickers:['SH000001'],periods:['1m','5m','15m','30m','1h','2h','1d','1w','1M','3M','12M'],config:{ashare_provider:'auto',ashare_fqt:0},publicFree:true,desc:'免费公开渠道，无需 Key，默认腾讯/新浪优先，按实时延迟与故障熔断自动切换，支持 1 分至年线。'},
  alpaca:{name:'美股 · Alpaca',shortName:'美股',kind:'alpaca',group:'us',zone:'America/New_York',tickers:['AAPL','NVDA','TSLA','SPY'],periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M','3M','12M'],config:{alpaca_feed:'iex',alpaca_adjustment:'raw'},publicFree:false},
  custom_json:{name:'自定义行情源',shortName:'自定义',kind:'custom_json',group:'custom',zone:'UTC',tickers:['BTCUSDT'],periods:['1m','3m','5m','15m','30m','1h','2h','4h','6h','12h','1d','3d','1w','1M','3M'],config:{url:'',apiKeyMode:'header_bearer',dataPath:'',tsUnit:'auto',fields:{ts:'0',o:'1',h:'2',l:'3',c:'4',v:'5'}},publicFree:false}
};
const quoteBook = new Map(), undoStacks = new Map();
const assetKey = entry=>entry.source+':'+entry.symbol;
const currentKey = ()=>assetKey(view);
const desktopSupports = feature=>!window.klyncDesktop || window.klyncDesktop.features.includes(feature);
const nativeWorkspace = request=>window.klyncDesktop
  ? window.klyncDesktop.send('workspace',request)
  : window.webkit.messageHandlers.workspace.postMessage(request);
const backendCall = async payload => {
  const res = await nativeWorkspace({action:'backend', payload});
  if(res && res.error)throw new Error(res.error);
  return res || {};
};
const indicatorParamCache = new Map();
const defaultIndicatorParams = {
  MA:[5,10,30,60], EMA:[6,12,20], SMA:[12,2], BOLL:[20,2], BBI:[3,6,12,24], SAR:[2,2,20],
  VOL:[5,10,20], MACD:[12,26,9], KDJ:[9,3,3], RSI:[6,12,24], BIAS:[6,12,24], BRAR:[26],
  CCI:[20], DMI:[14,6], CR:[26,10,20,40,60], DMA:[10,50,10], EMV:[14,9], MTM:[12,6],
  OBV:[30], PSY:[12,6], ROC:[12,6], TRIX:[12,9], VR:[26,6], WR:[6,10,14], AO:[5,34]
};
function eyeIconSvg(visible){
  const wrap=document.createElement('span');
  wrap.innerHTML=visible
    ? '<svg class="ic" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M1.6 8s2.3-4.2 6.4-4.2S14.4 8 14.4 8s-2.3 4.2-6.4 4.2S1.6 8 1.6 8Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.35"/></svg>'
    : '<svg class="ic" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2.2 2.2l11.6 11.6M6.5 4.1A6.5 6.5 0 0 1 8 3.8c4.1 0 6.4 4.2 6.4 4.2a11.3 11.3 0 0 1-2.1 2.6M4.2 5.3A11.4 11.4 0 0 0 1.6 8s2.3 4.2 6.4 4.2c1 0 1.9-.2 2.7-.6" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return wrap.firstChild;
}

const element = (tag,text,cls) => {
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(cls)node.className=cls;
  return node;
};
function button(title,action,cls){
  const node=element('button',title,cls);
  node.type='button'; node.onclick=action;
  return node;
}
function drawIconSvg(name, size=18){
  const wrap=document.createElement('span');
  wrap.innerHTML='<svg class="ic" viewBox="0 0 20 20" width="'+size+'" height="'+size+'" aria-hidden="true">'+(drawIconPaths[name]||drawIconPaths.segment)+'</svg>';
  return wrap.firstChild;
}
function sectionTitle(parent,title,meta){
  const heading=element('div',undefined,'group');
  heading.append(element('span',title));
  if(meta!==undefined)heading.append(element('span',meta));
  parent.append(heading);
  return heading;
}
function notify(text,undoAction,undoLabel='撤销'){
  const box=$('notice');
  box.replaceChildren(element('span',text));
  if(typeof undoAction==='function'){
    box.append(button(undoLabel,e=>{
      if(box.hidden||!e.currentTarget.isConnected)return;
      clearTimeout(noticeTimer);box.hidden=true;
      undoAction();
    }));
  }
  box.hidden=false;
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>{box.hidden=true;},undoAction?6000:3600);
}
function saveWorkspace(){
  if(window.KlyncWorkshop?.pending)return window.KlyncWorkshop.pending.then(saveWorkspace);
  window.scheduleHubUpdate?.();
  if(saveBlocked)return Promise.resolve(false);
  return nativeWorkspace({action:'save',value:JSON.parse(JSON.stringify(workspace))}).catch(error=>{
    const reason=String(error?.message||error);
    notify((window.klyncDesktop&&error?.message)||reason.startsWith('工作区文件')?reason:'本地保存失败，请检查文件权限和磁盘空间');
    return false;
  });
}
function openPanel(title, wide=false, dismiss=closePanel){
  closeFlyout();closeContextMenu();
  const panel=$('panel'), body=$('panel-body');
  // User dismissal can return to the previous screen. Completed actions still call closePanel().
  $('close-panel').onclick=dismiss;
  panel.oncancel=dismiss===closePanel?null:e=>{e.preventDefault();dismiss();};
  panel.classList.toggle('panel-wide',!!wide);
  // WebKit can retain the previous :has() layout when an open dialog swaps pages.
  body.classList.remove('split-body');
  $('panel-title').textContent=title;
  body.replaceChildren();
  body.scrollTop=0;
  if(!panel.open)panel.showModal();
  queueMicrotask(()=>{
    if(!body.isConnected || !panel.open || $('panel-title').textContent!==title)return;
    const focusable=body.querySelector('[data-initial-focus]')||
      body.querySelector('input:not([disabled]):not([type=checkbox]):not([type=color])')||body.querySelector('select:not([disabled])');
    (focusable||panel).focus?.({preventScroll:true});
  });
  return body;
}
function closePanel(){
  if($('panel').open){closeContextMenu();$('panel').close();}
}
function row(parent,title,control){
  const line=element('label',undefined,'row');
  line.append(element('span',title),control);
  parent.append(line);
  return line;
}
function dropdown(options, value, update){
  const node=element('select');
  for(const [key,text] of Object.entries(options)){const option=element('option',text);option.value=key;node.append(option);}
  node.value=value; node.onchange=()=>update(node.value);return node;
}
function checkbox(checked,update){const node=element('input');node.type='checkbox';node.checked=checked;node.onchange=()=>update(node.checked);return node;}
function actions(parent,...children){const line=element('div',undefined,'actions');line.append(...children);parent.append(line);}

function panelIcon(name){
  const paths={
    folder:'M2 15V5q0-1 1-1h5l2 2h7q1 0 1 1v8q0 1-1 1H3q-1 0-1-1Z',
    help:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM7.6 7.5a2.4 2.4 0 1 1 3.9 1.9Q10 10.4 10 11.5M10 14v.1',
    check:'M3.5 10.5 8 15 16.5 5.5',close:'M5 5l10 10M15 5 5 15',
    add:'M10 3v14M3 10h14',search:'M14 8.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0Zm-1.5 4L17 17',
    all:'M3 3h5v5H3zM12 3h5v5h-5zM3 12h5v5H3zM12 12h5v5h-5z',
    enabled:'M17.5 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM6.5 10l2.5 2.5 4.5-5',
    main:'M2 16V3m0 13h16M5 12l4-5 3 3 5-6',sub:'M3 16h14M5 13V9m5 4V4m5 9V7',
    chart:'M2 3h16v11H2zM6 17h8M10 14v3M5 10l3-3 3 2 4-4',
    sources:'M3 5a7 2.5 0 1 0 14 0a7 2.5 0 1 0-14 0M3 5v10a7 2.5 0 1 0 14 0V5M3 10a7 2.5 0 1 0 14 0',
    dingtalk:'M3 14l2-3V8a5 5 0 0 1 10 0v3l2 3H3Zm5 2a2.3 2.3 0 0 0 4 0',
    ai_config:'M9 2l2 6 6 2-6 2-2 6-2-6-5-2 5-2zM16 2v4m-2-2h4',
    ai_plugins:'M6 2v5m8-5v5M4 7h12v2a6 6 0 0 1-12 0ZM10 15v3',
    alerts:'M4 14h12l-1.5-3V8a4.5 4.5 0 1 0-9 0v3L4 14ZM8 16a2.2 2.2 0 0 0 4 0M10 2v1',
    move:'M1 10h4l3-7 4 14 3-7h4',
    target:'M10 3a7 7 0 1 1 0 14 7 7 0 1 1 0-14ZM10 1v5m0 8v5M1 10h5m8 0h5',
    history:'M3 9a7 7 0 1 1 1 6M3 4v5h5m2-3v5l3 1.5',
    back:'M16.5 10h-13M10 3.5 3.5 10l6.5 6.5',
    practice:'M3 8a7.25 7.25 0 1 1 .5 5M3 3.5V8h4.5M8.6 6.9l4.8 3.1-4.8 3.1Z',
    statistics:'M2.5 3v14H18M6.5 13V9m4 4V4.5m4 8.5V7',
    eye:'M1.5 10Q10-2 18.5 10Q10 22 1.5 10ZM13 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    eyeOff:'M3 3l14 14M7 4.8Q13 2.5 18.5 10l-2 2.5M13 15.2Q7 17.5 1.5 10l2.6-3.2M8 8a3 3 0 0 0 4 4',
    locked:'M4 9h12v8H4ZM6.5 9V6a3.5 3.5 0 0 1 7 0v3M10 12v2',
    unlocked:'M4 9h12v8H4ZM6.5 9V6a3.5 3.5 0 0 1 7 0M10 12v2',
    adjust:'M3 6h3m4 0h7M3 14h7m4 0h3M10 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M14 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    palette:'M9.8 2a8 8 0 1 0 0 16c2 0 2.6-1.6 1.5-3.1-1-1.5.2-3 1.9-3H15c4.5 0 4.4-9.9-5.2-9.9ZM6 8h.6M9 5.7h.6M13 6.6h.6M5.9 12h.6',
    store:'M1.9 7.3 4 2.8h12l2.1 4.5a2.7 2.7 0 0 1-5.4 0 2.7 2.7 0 0 1-5.4 0 2.7 2.7 0 0 1-5.4 0ZM7.3 7.3 8 2.8m4 0 .7 4.5M3.5 9.8v6.4q0 1 1 1h11q1 0 1-1V9.8M8 17.2v-4.6h4v4.6',
    sun:'M14 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6 16 16M4 16l1.4-1.4M14.6 5.4 16 4',
    moon:'M17.8 11.6A8 8 0 1 1 8.4 2.2a7.6 7.6 0 0 0 9.4 9.4Z',
    updates:'M10 2v10m-4-4 4 4 4-4M3 12v4h14v-4',
    backup:'M3 9a7 7 0 1 1 1 6M3 4v5h5m2-3v5l3 1.5',
    edit:'M3 17l1-4L14 3l3 3L7 16ZM12 5l3 3',trash:'M3 5h14M7 5V3h6v2M5 5l1 12h8l1-12M9 8v6m2-6v6'
  };
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',paths[name]);svg.append(path);
  svg.setAttribute('viewBox','0 0 20 20');svg.setAttribute('aria-hidden','true');
  svg.classList.add('panel-icon');return svg;
}
function panelBrowser(title,kind){
  const root=openPanel(title);
  root.classList.add('split-body');
  const shell=element('div',undefined,'panel-split '+kind);
  const nav=element('nav',undefined,'panel-nav');
  nav.setAttribute('aria-label',title);
  const items=element('div',undefined,'panel-links'), page=element('section',undefined,'panel-page');
  nav.append(items);shell.append(nav,page);root.append(shell);
  function link(id,label,icon,selected,onPick,count){
    const btn=button('',onPick,'panel-link'+(kind==='settings-browser'?' search-tab':''));
    btn.dataset.id=id;btn.title=label;btn.setAttribute('aria-pressed',String(selected));
    btn.append(panelIcon(icon),element('span',label));
    if(count!==undefined)btn.append(element('small',String(count)));
    items.append(btn);return btn;
  }
  items.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)||isIMEEvent(e))return;
    const step=['ArrowUp','ArrowLeft'].includes(e.key)?-1:1;
    const index=Array.from(items.children).indexOf(e.target);
    if(index>=0){e.preventDefault();items.children[index+step]?.focus();}
  };
  function reveal(){
    const active=items.querySelector('[aria-pressed=true]');
    if(active)active.scrollIntoView?.({block:'nearest',inline:'nearest'});
  }
  return {nav,items,page,link,reveal};
}
function panelSearch(placeholder,onInput){
  const box=element('div',undefined,'panel-search'),input=element('input');
  input.type='search';input.placeholder=placeholder;input.autocomplete='off';input.spellcheck=false;
  input.setAttribute('aria-label',placeholder);input.oninput=()=>onInput(input.value.trim().toLowerCase());
  box.append(panelIcon('search'),input);
  return {box,input};
}
function filterPanelList(parent,placeholder){
  const list=element('div',undefined,'panel-filter-list');
  const empty=element('p','没有匹配的结果','empty');empty.hidden=true;
  const {box}=panelSearch(placeholder,query=>{
    let count=0;
    for(const row of list.querySelectorAll('.row,.kbd-row')){
      row.hidden=!row.textContent.toLowerCase().includes(query);
      if(!row.hidden)count++;
    }
    for(const section of list.querySelectorAll('.panel-section')){
      section.hidden=!!query&&!section.querySelector('.row:not([hidden]),.kbd-row:not([hidden])');
    }
    empty.hidden=!!query&&!count;
  });
  parent.append(box,list,empty);return list;
}

function isRedUp(source){
  const mode=workspace?.appearance?.colors;
  const g=marketGroups[source];
  return mode==='red'||(mode==='market'&&(source==='ashare'||g==='cn'||g==='hk'||g==='metal'));
}
function mixedPnlRedUp(){
  return workspace.appearance.mixedPnlColors!=='green';
}
function mixedPnlSetting(body){
  const select=dropdown({red:'红盈绿亏',green:'绿盈红亏'},mixedPnlRedUp()?'red':'green',value=>{
    workspace.appearance.mixedPnlColors=value;
    saveWorkspace();
    scheduleMenuBarSync(true);
  });
  select.id='mixed-pnl-colors';
  const line=row(body,'混合持仓盈亏颜色',select);
  line.title='同一组持仓既有红涨也有绿涨时，今日盈亏和累计盈亏使用这套颜色。';
  line.hidden=workspace.appearance.colors!=='market';
  return line;
}
// Keep the user's quote / P&L convention independent of the candle palette.
// Only validated hex values may reach the chart, SVG or tray bridge.
const isHexColor=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
function customCandles(){
  const c=workspace?.appearance?.candleColors;
  return c?.enabled===true&&isHexColor(c.up)&&isHexColor(c.down)?{up:c.up,down:c.down}:null;
}
function themedCandles(){
  if(workspace?.appearance?.followThemeCandles!==true)return null;
  const look=workspace.themeWorkshop?.active.look;
  if(!look||(!look.colors.rise&&!look.colors.fall))return null;
  const c=KlyncThemes.resolve(look,workspace.themeWorkshop.active).colors;
  return {...customCandles(),...(look.colors.rise?{up:c.rise}:{}),...(look.colors.fall?{down:c.fall}:{})};
}
function candlePalette(source,base=workspace?.appearance?.theme,pair=themedCandles()||customCandles()){
  const theme=getThemeMeta(base);
  const market=isRedUp(source)?{up:theme.red,down:theme.green}:{up:theme.green,down:theme.red};
  return pair?{...market,...pair}:market;
}
function nameFirstMarket(source){
  return ['ashare','hkstock'].includes(markets[source]?.kind||source)||['cn','hk'].includes(marketGroups[source]);
}
function assetDisplayName(asset){
  if(!asset)return '';
  const raw=(asset.name||'').trim();
  if(raw && raw.toUpperCase()!==String(asset.symbol||'').toUpperCase())return raw;
  const alias=searchAliases[asset.symbol];
  if(!alias)return '';
  const first=nameFirstMarket(asset.source)&&/^\d+$/.test(asset.symbol)?alias:alias.split(/\s+/)[0]||'';
  return first.toUpperCase()===String(asset.symbol||'').toUpperCase()?'':first;
}
function formatPrice(value, source, symbol){
  const n=Number(value);
  if(!Number.isFinite(n))return '—';
  const kind=markets[source]?.kind||source;
  const sym=String(symbol||'').toUpperCase();
  if(kind==='crypto_index'){
    if(sym.endsWith('.D'))return n.toFixed(2)+'%';
    if(Math.abs(n)>=1000)return (n/1000).toFixed(2)+'T';
    return n.toFixed(2)+'B';
  }
  const digits=resolvePricePrecision(source,n,symbol);
  return n.toLocaleString('zh-CN',{minimumFractionDigits:digits,maximumFractionDigits:digits});
}
function formatDelta(diff, source, symbol){
  const abs=Math.abs(diff);
  const kind=markets[source]?.kind||source;
  const sym=String(symbol||'').toUpperCase();
  if(kind==='crypto_index'){
    const sign=diff>0?'+':diff<0?'-':'';
    if(sym.endsWith('.D'))return sign+abs.toFixed(2)+'%';
    if(abs>=1000)return sign+(abs/1000).toFixed(2)+'T';
    if(abs>=1)return sign+abs.toFixed(2)+'B';
    return sign+(abs*1000).toFixed(2)+'M';
  }
  const digits=resolvePricePrecision(source,abs,symbol);
  return (diff>0?'+':diff<0?'-':'')+abs.toLocaleString('zh-CN',{minimumFractionDigits:digits,maximumFractionDigits:digits});
}

let liveFxRates = { USD: 1, CNY: 7.20, HKD: 7.78 };
const PNL_CCY_CHOICES = { native: '原币种', CNY: '人民币 (¥)', USD: '美元 ($)' };
const CCY_SYMBOLS = { CNY: '¥', USD: '$', HKD: 'HK$' };

function getPnlCurrency(){
  const c=workspace?.appearance?.pnlCurrency;
  return (c==='CNY'||c==='USD'||c==='native')?c:'native';
}
function assetCurrency(asset){
  if(!asset)return 'USD';
  const src=String(markets[asset.source]?.kind||asset.source||'').toLowerCase();
  const sym=String(asset.symbol||'').toUpperCase();
  if(src==='hkstock'||src==='hk'||sym.endsWith('.HK')||sym.endsWith('/HKD'))return 'HKD';
  if(src==='ashare'||src==='sina'||src==='tencent'||sym.endsWith('.SS')||sym.endsWith('.SZ')||sym.endsWith('/CNY'))return 'CNY';
  return 'USD';
}
function convertMoney(amount, fromCcy, toCcy){
  if(!Number.isFinite(amount))return null;
  if(!toCcy || toCcy==='native' || fromCcy===toCcy)return amount;
  const rFrom=Number(liveFxRates[fromCcy])||1;
  const rTo=Number(liveFxRates[toCcy])||1;
  return amount*(rTo/rFrom);
}
function resolveDisplayCcy(asset){
  const pref=getPnlCurrency();
  return pref==='native'?assetCurrency(asset):pref;
}
function fmtMoneyWithCcy(amount, ccy, signed=true){
  if(!Number.isFinite(amount))return '—';
  const sym=CCY_SYMBOLS[ccy]||'';
  const absStr=Math.abs(amount).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  if(!signed)return (amount<0?'-':'')+sym+absStr;
  return (amount>=0?'+':'-')+sym+absStr;
}
function setPnlCurrency(mode){
  if(!workspace || !['native','CNY','USD'].includes(mode))return;
  workspace.appearance.pnlCurrency=mode;
  saveWorkspace();
  updatePriceChange();
  renderAlertLines();
  scheduleMenuBarSync(true);
}

function formatAssetLabel(source, symbol){
  if(!nameFirstMarket(source))return symbol;
  const saved=workspace?.watch?.find(w=>w.source===source&&w.symbol===symbol);
  const cn=assetDisplayName(saved||{source,symbol});
  return (cn&&cn!==symbol)?(cn+' '+symbol):symbol;
}
window.formatAssetLabel=formatAssetLabel;
function syncActiveAssetTitle(){
  if(!view)return;
  const lbl=formatAssetLabel(view.source,view.symbol);
  if($('title')&&$('title').textContent!==lbl)$('title').textContent=lbl;
  if($('trigger-symbol')&&$('trigger-symbol').textContent!==lbl)$('trigger-symbol').textContent=lbl;
  if(chart&&chart.getSymbol?.()?.ticker!==lbl){
    const prec=chart.getSymbol?.()?.pricePrecision??resolvePricePrecision(view.source,view.latest?.close,view.symbol);
    chart.setSymbol({ticker:lbl,pricePrecision:prec,volumePrecision:2});
  }
}

function updatePriceChange(){
  const pill=$('price-change');
  if(pill&&view){
    const cached=quoteBook.get(currentKey());
    const useExt=!replayState?.active&&Boolean(cached?.session)&&Number.isFinite(cached?.price);
    const price=useExt?cached.price:view.latest?.close;
    if(useExt && $('price'))$('price').textContent=formatPrice(price,view.source,view.symbol);
    const ref=replayState?.active?replayState.fullBars[replayState.index-1]?.close:
      (Number.isFinite(cached?.prev)&&cached.prev>0?cached.prev:(Number.isFinite(view.refClose)&&view.refClose>0?view.refClose:null));
    if(!Number.isFinite(price)||!ref){pill.hidden=true;}
    else{
      const diff=price-ref, pct=(diff/ref)*100;
      pill.textContent=formatDelta(diff,view.source,view.symbol)+' ('+(pct>0?'+':'')+pct.toFixed(2)+'%)';
      pill.className='change-pill'+(isRedUp(view.source)?' red-up':'')+(diff>0?' positive':diff<0?' negative':'');
      pill.hidden=false;
    }
  }
  const extBadge=$('ext-badge');
  if(extBadge&&view){
    const cached=quoteBook.get(currentKey());
    if(!replayState?.active && cached?.session){
      extBadge.textContent=cached.session;
      const isCN=view.source==='ashare'||markets[view.source]?.group==='cn';
      extBadge.title=quoteSourceText(cached)||((isCN?'A 股':'美股')+cached.session+'报价');
      if(Number.isFinite(cached.regPrice))extBadge.title+=' · 常规收盘 '+formatPrice(cached.regPrice,view.source)+(Number.isFinite(cached.regPct)?(' ('+(cached.regPct>=0?'+':'')+cached.regPct.toFixed(2)+'%)'):'');
      extBadge.hidden=false;
    }else{
      extBadge.hidden=true;
    }
  }
  const posPill=$('pos-pill');
  if(posPill&&view){
    const m=calcPositionMetrics(view);
    if(!m){posPill.hidden=true;}
    else{
      const priv=!!workspace?.appearance?.privacyMode;
      const pctTxt=Number.isFinite(m.totalPct)?((m.totalPct>=0?'+':'')+m.totalPct.toFixed(1)+'%'):'';
      const dispCcy=resolveDisplayCcy(view);
      const dispPnl=convertMoney(m.totalPnl,m.currency,dispCcy);
      const pnlTxt=priv?'••••':fmtMoneyWithCcy(dispPnl,dispCcy,true);
      posPill.textContent='持 '+pnlTxt+(!priv&&pctTxt?' ('+pctTxt+')':'');
      posPill.className='pos-inline-pill'+(isRedUp(view.source)?' red-up':'')+(!priv&&Number.isFinite(m.totalPnl)?(m.totalPnl>=0?' positive':' negative'):'');
      posPill.hidden=false;
    }
  }
}

function isFavorite(asset){return workspace.watch.some(x=>assetKey(x)===assetKey(asset));}
function changeFavorite(asset, groupId=workspace.activeGroup){
  const id=assetKey(asset);
  if(isFavorite(asset)){
    if(Array.isArray(workspace.hubPins))workspace.hubPins=workspace.hubPins.filter(k=>k!==id);
    workspace.watch=workspace.watch.filter(x=>assetKey(x)!==id);
    removeFavoriteMemberships(asset);
  }else{
    const entry={source:asset.source,symbol:asset.symbol};
    const cname=assetDisplayName(asset);
    if(cname)entry.name=cname;
    workspace.watch.push(entry);
    assignNewFavorite(asset,groupId);
    // 若主图或缓存里已有该标的 K 线，立刻提取迷你走势图，加自选零等待出图（A股改走今日分时）
    const curQ=quoteBook.get(id)||{};
    if(asset.source!=='ashare' && (!Array.isArray(curQ.spark)||curQ.spark.length<6)){
      const cached1d=window.getCachedBars?.(asset.source,asset.symbol,'1d')
        ||(view&&currentKey()===id?window.getCachedBars?.(asset.source,asset.symbol,view.period):null);
      if(cached1d?.bars?.length>=2){
        const spark=cached1d.bars.slice(-28).map(b=>b.close);
        if(Number.isFinite(curQ.price))spark[spark.length-1]=curQ.price;
        quoteBook.set(id,{...curQ,spark});
      }
    }
  }
  scheduleMenuBarSync(true);
  saveWorkspace(); renderWatch(); refreshWatchQuotes();
}
function switchTo(asset){
  if(!markets[asset.source]){notify(unavailableSourceMessage(asset));return;}
  rememberAlertAsset(view);
  if(typeof isMarketHubOpen==='function' && isMarketHubOpen())closeMarketHub(false);
  const previous=$('source').value;
  $('source').value=asset.source; $('symbol').value=asset.symbol;
  if(previous!==asset.source && ['alpaca','ashare'].includes(asset.source))period='1d';
  if(!periodAllowed(asset.source,period))period='1d';
  drawNav();show();
}

function quoteSourceText(q){
  if(!q?.liveAt||!q.provider)return '';
  const at=Number.isFinite(q.exchangeAt)?'美东 '+new Date(q.exchangeAt).toLocaleString('zh-CN',{timeZone:'America/New_York',hour12:false}):'成交时间未知';
  return q.provider+' · '+(q.session||'')+'快照 · '+at;
}
function paintQuote(node,asset){
  const quote=quoteBook.get(assetKey(asset));
  node.replaceChildren();
  const price=element('span',Number.isFinite(quote?.price)?formatPrice(quote.price,asset.source,asset.symbol):'—','watch-price');
  const hasChange=Number.isFinite(quote?.change);
  const change=hasChange?(quote.change>0?'+':'')+quote.change.toFixed(2)+'%':'—';
  const line=element('span',change,'watch-change');
  if(isRedUp(asset.source))line.classList.add('red-up');
  if(hasChange && quote.change!==0)line.classList.add(quote.change>0?'positive':'negative');
  const source=quoteSourceText(quote);
  node.title=quote?.error?'最近一次刷新失败':source||(quote?.session?quote.session+'报价':quote?.ts?'行情时间 '+new Date(quote.ts).toLocaleString('zh-CN'):'正在获取行情');
  if(quote?.session&&Number.isFinite(quote.regPrice))node.title+=' · 收盘 '+formatPrice(quote.regPrice,asset.source);
  node.append(price,line);
  const tagEl=node.parentElement?.querySelector?.('.market-tag');
  if(tagEl){
    const baseTag=source?quote.provider:venueNames[asset.source]||asset.source;
    tagEl.textContent=quote?.session?(baseTag+' · '+quote.session):baseTag;
    tagEl.classList.toggle('is-ext',Boolean(quote?.session));
    const select=node.parentElement;
    if(select.classList.contains('watch-select')){
      const cname=assetDisplayName(asset);
      select.setAttribute('aria-label',asset.symbol+(cname?' '+cname:'')+' '+tagEl.textContent);
    }
  }
}
function reorderWatchGroup(fromId, toId, placeAfter){
  if(!fromId||!toId||fromId===toId)return;
  const arr=workspace.watchGroups;
  const fromIdx=arr.findIndex(g=>g.id===fromId);
  if(fromIdx<0)return;
  const [moved]=arr.splice(fromIdx,1);
  let toIdx=arr.findIndex(g=>g.id===toId);
  if(toIdx<0){arr.push(moved);}else{arr.splice(placeAfter?toIdx+1:toIdx,0,moved);}
  saveWorkspace();renderWatch();
}

function moveWatchAsset(key, fromGroupId, toGroupId, targetKey, placeAfter){
  if(!key)return;
  // 1. 跨分组移动归属
  if(fromGroupId!==toGroupId){
    if(fromGroupId && fromGroupId!=='loose' && fromGroupId!=='all'){
      const srcG=findWatchGroup(fromGroupId);
      if(srcG)srcG.members=srcG.members.filter(k=>k!==key);
    }
    if(toGroupId && toGroupId!=='loose' && toGroupId!=='all'){
      const dstG=findWatchGroup(toGroupId);
      if(dstG){
        dstG.members=dstG.members.filter(k=>k!==key);
        if(targetKey && dstG.members.includes(targetKey)){
          const idx=dstG.members.indexOf(targetKey);
          dstG.members.splice(placeAfter?idx+1:idx,0,key);
        }else{
          dstG.members.push(key);
        }
        notify('已移至分组「'+dstG.name+'」');
      }
    }else if(toGroupId==='loose'){
      for(const g of workspace.watchGroups)g.members=g.members.filter(k=>k!==key);
      notify('已移至未分组');
    }
    saveWorkspace();renderWatch();
    return;
  }
  // 2. 同分组内排序
  if(!targetKey||key===targetKey)return;
  if(toGroupId && toGroupId!=='all' && toGroupId!=='loose'){
    const g=findWatchGroup(toGroupId);
    if(g){
      g.members=g.members.filter(k=>k!==key);
      const idx=g.members.indexOf(targetKey);
      if(idx>=0)g.members.splice(placeAfter?idx+1:idx,0,key);
      else g.members.push(key);
    }
  }
  // 同步调整全局 watch 顺序
  const fromIdx=workspace.watch.findIndex(a=>assetKey(a)===key);
  if(fromIdx>=0){
    const [moved]=workspace.watch.splice(fromIdx,1);
    const toIdx=workspace.watch.findIndex(a=>assetKey(a)===targetKey);
    if(toIdx>=0)workspace.watch.splice(placeAfter?toIdx+1:toIdx,0,moved);
    else workspace.watch.push(moved);
  }
  saveWorkspace();renderWatch();
}

function clearWatchDropMarks(){
  for(const el of $('watch-rows').querySelectorAll('.drop-before,.drop-after,.drop-into,.is-dragging')){
    el.classList.remove('drop-before','drop-after','drop-into','is-dragging');
  }
}

function buildWatchRow(asset, sectionGroupId, draggable){
  const key=assetKey(asset);
  const cname=assetDisplayName(asset);
  const choose=button('',()=>switchTo(asset),'watch-select');
  choose.setAttribute('aria-current',String(view && currentKey()===key));
  choose.oncontextmenu=e=>openWatchContextMenu(e,asset);
  const left=element('div',undefined,'watch-left');
  const head=element('div',undefined,'watch-sym-line');
  const isCN=nameFirstMarket(asset.source)&&Boolean(cname);
  head.append(element('b',isCN?cname:asset.symbol));
  const subLabel=isCN?asset.symbol:cname;
  if(subLabel)head.append(element('span',subLabel,'watch-cn'));
  if(workspace?.positions?.[key]?.qty>0){
    const pb=element('span','持','watch-pos-tag');
    pb.title='已有持仓，点击编辑持仓与成本';
    pb.onclick=e=>{e.stopPropagation();openPositionEditor(asset);};
    head.append(pb);
  }
  left.append(head,element('span',venueNames[asset.source]||asset.source,'market-tag'));
  const right=element('div',undefined,'right');
  right.dataset.quote=key;
  choose.append(left,right);
  paintQuote(right,asset);
  const item=element('div',undefined,'watch-row');
  item.append(choose);
  const aiQuick=button('✦',e=>{
    e.stopPropagation();
    openAIDrawer?.({source:asset.source,symbol:asset.symbol,name:cname},{autoRun:false});
  },'watch-ai-btn');
  aiQuick.title='打开 '+(cname||asset.symbol)+' 的 AI 投研面板（预打包实时数据，可自选方向与是否附带持仓）';
  if(desktopSupports('ai'))item.append(aiQuick);
  const more=button('···',e=>openWatchContextMenu(e,asset),'watch-more');
  more.title=watchAssetTitle(asset)+' · 更多操作';
  more.setAttribute('aria-label',more.title);more.setAttribute('aria-haspopup','menu');
  item.append(more);
  choose.onkeydown=e=>{
    if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))openWatchContextMenu(e,asset);
  };
  const remove=button('×',()=>removeWatchAsset(asset),'watch-remove');
  remove.title='从自选列表移除 '+watchAssetTitle(asset);remove.setAttribute('aria-label',remove.title);
  item.append(remove);

  if(draggable){
    item.draggable=true;
    item.ondragstart=e=>{
      watchDrag={type:'asset',key,groupId:sectionGroupId};
      item.classList.add('is-dragging');
      try{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',key);}catch{}
    };
    item.ondragend=()=>{watchDrag=null;clearWatchDropMarks();};
    item.ondragover=e=>{
      if(!watchDrag||watchDrag.type!=='asset'||(watchDrag.key===key&&watchDrag.groupId===sectionGroupId))return;
      e.preventDefault();
      const r=item.getBoundingClientRect();
      const after=e.clientY>r.top+r.height/2;
      item.classList.toggle('drop-before',!after);
      item.classList.toggle('drop-after',after);
    };
    item.ondragleave=()=>item.classList.remove('drop-before','drop-after');
    item.ondrop=e=>{
      if(!watchDrag||watchDrag.type!=='asset')return;
      e.preventDefault();
      const r=item.getBoundingClientRect();
      const after=e.clientY>r.top+r.height/2;
      const d=watchDrag;watchDrag=null;clearWatchDropMarks();
      moveWatchAsset(d.key,d.groupId,sectionGroupId,key,after);
    };
  }
  return item;
}

function renderWatch(){
  if(typeof syncWatchStreams==='function' && watchStreamSig)syncWatchStreams();
  $('layout').classList.toggle('no-list',!workspace.sidebar);
  $('watch').hidden=!workspace.sidebar;
  $('list-toggle').setAttribute('aria-pressed',String(workspace.sidebar&&!window.paperDesk?.replacesList?.()));
  if(view){
    const yes=isFavorite(view);
    $('favorite').textContent=yes?'★':'☆';
    $('favorite').dataset.saved=String(yes);
    $('favorite').title=yes?'移出自选':'加入自选';
    $('favorite').setAttribute('aria-label',$('favorite').title);
    $('favorite').setAttribute('aria-pressed',String(yes));
  }
  renderGroupPicker();
  syncSortHeaders();
  const list=$('watch-rows');list.replaceChildren();
  workspace.collapsedGroups=workspace.collapsedGroups||{};
  const fq=watchFilterQuery.trim().toLowerCase();
  const matchFilter=a=>{
    if(!fq)return true;
    const hay=(a.symbol+' '+assetDisplayName(a)+' '+(searchAliases[a.symbol]||'')+' '+(venueNames[a.source]||a.source)+' '+a.source).toLowerCase();
    return hay.includes(fq);
  };

  // 选择「全部」且默认排序且无搜索词时，采用分组折叠 + 组/标的拖拽排序模式
  if(!fq && workspace.activeGroup==='all' && watchSort.by==='default' && workspace.watchGroups?.length){
    const assetByKey=new Map(workspace.watch.map(a=>[assetKey(a),a]));
    let renderedRows=0;
    const appendSection=(groupId, title, assets, canDragGroup)=>{
      const collapsed=!!workspace.collapsedGroups[groupId];
      const head=element('div',undefined,'watch-section-head');
      head.dataset.groupId=groupId;
      head.oncontextmenu=e=>openWatchGroupContextMenu(e,groupId);
      const left=element('div',undefined,'watch-sec-left');
      left.append(
        element('span',collapsed?'▸':'▾','watch-sec-caret'),
        element('span',title,'watch-sec-name'),
        element('span',String(assets.length),'watch-sec-count')
      );
      head.append(left);
      if(canDragGroup)head.append(element('span','⋮⋮','watch-drag-grip'));
      head.title=canDragGroup?'点击折叠/展开 · 拖拽调整分组顺序 · 可将标的拖入此组':'点击折叠/展开 · 可将标的拖入未分组';
      head.onclick=()=>{
        workspace.collapsedGroups[groupId]=!collapsed;
        saveWorkspace();renderWatch();
      };
      if(canDragGroup){
        head.draggable=true;
        head.ondragstart=e=>{
          watchDrag={type:'group',groupId};
          head.classList.add('is-dragging');
          try{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',groupId);}catch{}
        };
        head.ondragend=()=>{watchDrag=null;clearWatchDropMarks();};
      }
      head.ondragover=e=>{
        if(!watchDrag)return;
        if(watchDrag.type==='group' && canDragGroup && watchDrag.groupId!==groupId){
          e.preventDefault();
          const r=head.getBoundingClientRect();
          const after=e.clientY>r.top+r.height/2;
          head.classList.toggle('drop-before',!after);
          head.classList.toggle('drop-after',after);
        }else if(watchDrag.type==='asset' && watchDrag.groupId!==groupId){
          e.preventDefault();
          head.classList.add('drop-into');
        }
      };
      head.ondragleave=()=>head.classList.remove('drop-before','drop-after','drop-into');
      head.ondrop=e=>{
        if(!watchDrag)return;
        e.preventDefault();
        const d=watchDrag;watchDrag=null;clearWatchDropMarks();
        if(d.type==='group' && canDragGroup){
          const r=head.getBoundingClientRect();
          reorderWatchGroup(d.groupId,groupId,e.clientY>r.top+r.height/2);
        }else if(d.type==='asset'){
          moveWatchAsset(d.key,d.groupId,groupId,null,true);
        }
      };
      list.append(head);
      if(!collapsed){
        for(const asset of assets){
          list.append(buildWatchRow(asset,groupId,true));
          renderedRows++;
        }
      }
    };

    for(const group of workspace.watchGroups){
      const members=[];
      for(const k of group.members){const a=assetByKey.get(k);if(a)members.push(a);}
      appendSection(group.id,group.name,members,true);
    }
    const looseAssets=workspace.watch.filter(a=>!workspace.watchGroups.some(g=>g.members.includes(assetKey(a))));
    if(looseAssets.length){
      appendSection('loose','未分组',looseAssets,false);
    }
    if(!workspace.watch.length)list.append(element('p','点击「添加自选」搜索标的','empty'));
    return;
  }

  let visible=[...visibleAssets()].filter(matchFilter);
  // 单分组默认排序时按该组 members 的拖拽顺序排列
  if(watchSort.by==='default' && workspace.activeGroup!=='all' && workspace.activeGroup!=='loose'){
    const g=findWatchGroup(workspace.activeGroup);
    if(g){
      const order=new Map(g.members.map((k,i)=>[k,i]));
      visible.sort((a,b)=>(order.get(assetKey(a))??999)-(order.get(assetKey(b))??999));
    }
  }else if(watchSort.by==='symbol'){
    visible.sort((a,b)=>(watchSort.dir==='asc'?1:-1)*a.symbol.localeCompare(b.symbol));
  }else if(watchSort.by==='change'){
    visible.sort((a,b)=>{
      const ca=quoteBook.get(assetKey(a))?.change, cb=quoteBook.get(assetKey(b))?.change;
      const va=Number.isFinite(ca)?ca:-1e9, vb=Number.isFinite(cb)?cb:-1e9;
      return watchSort.dir==='asc'?va-vb:vb-va;
    });
  }
  const canDrag=watchSort.by==='default';
  for(const asset of visible){
    list.append(buildWatchRow(asset,workspace.activeGroup,canDrag));
  }
  if(!visible.length)list.append(element('p',fq?'暂无匹配的自选':workspace.activeGroup==='all'?'点击「添加自选」搜索标的':'此分组暂无标的','empty'));
  scheduleMenuBarSync();
}
function syncSortHeaders(){
  const sBtn=$('sort-symbol'), cBtn=$('sort-change');
  if(sBtn){
    sBtn.textContent='代码 / 市场'+(watchSort.by==='symbol'?(watchSort.dir==='asc'?' ↑':' ↓'):'');
    if(watchSort.by==='symbol')sBtn.dataset.dir=watchSort.dir;else delete sBtn.dataset.dir;
  }
  if(cBtn){
    cBtn.textContent='最新价 / 涨跌%'+(watchSort.by==='change'?(watchSort.dir==='asc'?' ↑':' ↓'):'');
    if(watchSort.by==='change')cBtn.dataset.dir=watchSort.dir;else delete cBtn.dataset.dir;
  }
}
function toggleWatchSort(by){
  if(watchSort.by!==by)watchSort={by,dir:by==='change'?'desc':'asc'};
  else if(watchSort.dir===(by==='change'?'desc':'asc'))watchSort.dir=by==='change'?'asc':'desc';
  else watchSort={by:'default',dir:'desc'};
  renderWatch();
}
function prepareWatchMenu(e){
  e.preventDefault();e.stopPropagation();
  closeFlyout();closeContextMenu();
  const menu=$('ctx-menu');
  const addItem=(label,action,danger=false)=>{
    const btn=button('',e=>{e.stopPropagation();closeContextMenu();action();},'ctx-item'+(danger?' danger':''));
    btn.setAttribute('role','menuitem');
    btn.append(element('span',label,'ctx-left'));
    menu.append(btn);
    return btn;
  };
  return {menu,addItem};
}
function openWatchContextMenu(e,asset){
  const anchor=e.currentTarget;
  const {menu,addItem}=prepareWatchMenu(e);
  if(window.isAIConfigured?.()){
    addItem('✦ AI 投研快筛',()=>openAIDrawer?.({source:asset.source,symbol:asset.symbol,name:assetDisplayName(asset)},{autoRun:true}));
    addItem('🧠 四大师并行会诊',()=>openAIDrawer?.({source:asset.source,symbol:asset.symbol,name:assetDisplayName(asset)},{autoRun:true,skill:'investment-team'}));
  }
  menu.append(element('div',asset.symbol+' · '+venueNames[asset.source],'ctx-head'));
  addItem('打开图表',()=>switchTo(asset));
  addItem('复制此标的行情…',()=>openQuoteCopy(asset));
  addItem('设置持仓与成本…',()=>openPositionEditor(asset));
  addItem('添加监控警报',()=>openAlertsPanel(undefined,null,'create',asset));
  addItem('选择自选分组…',()=>openFavoriteGroups(anchor,asset));
  menu.append(element('div',undefined,'ctx-sep'));
  addItem('移出自选列表',()=>removeWatchAsset(asset),true);
  if(anchor&&(e.type==='keydown'||e.type==='click')){
    const r=anchor.getBoundingClientRect();
    showWatchMenu(menu,{clientX:r.right,clientY:r.bottom});
    if(e.type==='keydown'||!e.detail)menu.querySelector('button')?.focus({preventScroll:true});
  }else showWatchMenu(menu,e);
}
function removeWatchAsset(asset){
  const key=assetKey(asset),index=workspace.watch.findIndex(a=>assetKey(a)===key);
  if(index<0)return;
  const groups=workspace.watchGroups.map(g=>[g.id,g.members.indexOf(key)]).filter(([,i])=>i>=0);
  const pin=workspace.hubPins?.indexOf(key)??-1;
  changeFavorite(asset);
  notify('已移出 '+watchAssetTitle(asset),()=>{
    if(!isFavorite(asset))workspace.watch.splice(index,0,asset);
    for(const [id,i] of groups){
      const g=findWatchGroup(id);
      if(g&&!g.members.includes(key))g.members.splice(i,0,key);
    }
    if(pin>=0&&Array.isArray(workspace.hubPins)&&!workspace.hubPins.includes(key))workspace.hubPins.splice(pin,0,key);
    saveWorkspace();renderWatch();scheduleMenuBarSync(true);refreshWatchQuotes();
  });
}
function showWatchMenu(menu,e){
  // The modal dialog makes all its siblings inert, regardless of z-index.
  if($('panel').open && !$('panel').contains(menu))$('panel').append(menu);
  menu.hidden=false;
  const vw=window.innerWidth||1200, vh=window.innerHeight||760;
  const mw=menu.offsetWidth||210, mh=menu.offsetHeight||180;
  menu.style.left=Math.max(8,e.clientX+mw>vw-8?e.clientX-mw:e.clientX)+'px';
  menu.style.top=Math.max(8,Math.min(vh-mh-8,e.clientY))+'px';
}

let refreshingWatch=false, menuBarSyncTimer=null, menuBarRotateTimer=null, menuBarRotateIdx=0;
function getMenuBarTickerMode(){
  const a=workspace?.appearance||{};
  if(a.menuBarTicker==='pin'||a.menuBarTicker==='rotate'||a.menuBarTicker==='off')return a.menuBarTicker;
  return a.menuBarPrice?'pin':'off';
}
function fmtMenuBarPrice(v, it){
  if(!Number.isFinite(v))return '';
  const kind=it?.sourceKind||markets[it?.source]?.kind||it?.source||'';
  const sym=String(it?.symbol||'').toUpperCase();
  if(kind==='crypto_index'){
    if(sym.endsWith('.D'))return v.toFixed(2)+'%';
    if(Math.abs(v)>=1000)return (v/1000).toFixed(2)+'T';
    return v.toFixed(2)+'B';
  }
  const a=Math.abs(v);
  const d=kind==='forex'?(a<0.1?5:4):(a>=1000?2:a>=10?2:a>=1?4:a>=0.01?5:6);
  return v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
}
function fmtTickerLine(it){
  if(!it||!Number.isFinite(it.price))return '';
  const shortSym=it.symbol.replace('/USDT','').replace('/USD','');
  const pctStr=Number.isFinite(it.pct)?(' '+(it.pct>=0?'+':'')+it.pct.toFixed(1)+'%'):'';
  return shortSym+' '+fmtMenuBarPrice(it.price,it)+pctStr;
}
// 自选只决定关注列表。移出自选后，持仓仍需独立报价、汇总和管理。
function watchAndPositionAssets(){
  const assets=new Map((workspace?.watch||[]).map(a=>[assetKey(a),a]));
  for(const [key,pos] of Object.entries(workspace?.positions||{})){
    if(assets.has(key)||!(Number(pos?.qty)>0))continue;
    const split=key.indexOf(':');
    if(split>0 && split<key.length-1)assets.set(key,{source:key.slice(0,split),symbol:key.slice(split+1)});
  }
  return [...assets.values()];
}
window.watchAndPositionAssets=watchAndPositionAssets;
function positionQuote(asset){
  const key=assetKey(asset);
  const q=quoteBook.get(key)||{};
  const liveView=!replayState?.active && view && currentKey()===key ? view : null;
  const liveClose=Number.isFinite(liveView?.latest?.close)?liveView.latest.close:null;
  const price=Number.isFinite(q.price)?q.price:liveClose;
  const prev=Number.isFinite(q.prev)?q.prev:(Number.isFinite(liveView?.refClose)?liveView.refClose:null);
  return {price,prev};
}
function calcPositionMetrics(asset,pos=workspace?.positions?.[assetKey(asset)]){
  if(!pos||!(Number(pos.qty)>0))return null;
  const qty=Number(pos.qty), cost=Number(pos.cost)||0;
  const {price,prev}=positionQuote(asset);
  const value=price!==null?price*qty:null;
  const todayPnl=(price!==null&&prev!==null)?(price-prev)*qty:null;
  const totalPnl=(price!==null&&cost>0)?(price-cost)*qty:null;
  const totalPct=(price!==null&&cost>0)?((price/cost-1)*100):null;
  return {qty,cost,value,todayPnl,totalPnl,totalPct,currency:assetCurrency(asset)};
}
function openPositionEditor(asset){
  openPortfolioPanel(asset?assetKey(asset):null);
}
function refreshPortfolio(){
  const panel=$('portfolio');
  if(!$('panel').open||!panel)return;
  const {page,key}=panel.dataset;
  if(page==='edit'&&!(workspace.positions?.[key]?.qty>0))openPortfolioPanel();
  else openPortfolioPanel(key||null,'',page);
}
function confirmPositionRemoval(key){
  const position=workspace.positions?.[key];
  if(!(position?.qty>0))return;
  const [source,...parts]=key.split(':');
  const label=parts.join(':')+' · '+(venueShort[source]||source);
  const dialog=element('dialog');
  dialog.setAttribute('aria-label','删除持仓');
  dialog.style.cssText='padding:18px;width:min(370px,90vw)';
  dialog.append(element('strong','确认删除 '+label+' 的持仓？'),element('p','仅删除本地持仓记录，保留自选和警报。','hint'));
  const cancel=button('取消',()=>dialog.close());
  const confirmBtn=button('确认删除',()=>{
    dialog.close();
    if(workspace.positions?.[key]!==position||workspace.appearance.privacyMode){
      openPortfolioPanel(null,'持仓或隐私设置已变更，请重新确认。');return;
    }
    delete workspace.positions[key];
    saveWorkspace();renderWatch();updatePriceChange();renderAlertLines();scheduleMenuBarSync(true);
    openPortfolioPanel(null,'已删除 '+label+' 的持仓');
  },'danger');
  confirmBtn.classList.add('confirm-remove');
  actions(dialog,cancel,confirmBtn);
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  cancel.focus();
}
function openPortfolioPanel(selectedKey=null,flashMsg='',page=selectedKey?'edit':'list',drafts=new Map()){
  const root=openPanel('本地持仓与盈亏');
  const panel=element('section',undefined,'portfolio');
  panel.id='portfolio';
  const assets=watchAndPositionAssets();
  const held=assets.map(asset=>({asset,m:calcPositionMetrics(asset)})).filter(row=>row.m);
  panel.classList.toggle('many-positions',held.length>2);
  const adding=assets.filter(asset=>!(workspace.positions?.[assetKey(asset)]?.qty>0));
  if(view&&currentKey()===selectedKey&&!assets.some(a=>assetKey(a)===selectedKey))adding.unshift(view);
  const editing=held.find(({asset})=>assetKey(asset)===selectedKey)?.asset;
  if(page==='edit'&&!editing)page='add';
  const priv=!!workspace.appearance.privacyMode;
  if(priv)drafts.clear();
  const tabs=element('nav',undefined,'panel-segments portfolio-tabs');
  tabs.setAttribute('aria-label','本地持仓');
  const body=element('div',undefined,'portfolio-page');
  panel.dataset.page=page;
  if(selectedKey)panel.dataset.key=selectedKey;
  panel.append(tabs,body);root.append(panel);
  for(const [id,label] of [['list','持仓记录'],['add','添加持仓'],['settings','显示设置']]){
    const tab=button(label,()=>{
      if(page!==id)openPortfolioPanel(id==='add'?drafts.keys().next().value:null,'',id,drafts);
    });
    tab.id='portfolio-'+id;
    tab.setAttribute('aria-pressed',String(id===(page==='edit'?'list':page)));
    if(id==='list')tab.append(element('small',String(held.length)));
    if(id===page&&id!=='add')tab.dataset.initialFocus='';
    tabs.append(tab);
  }
  if(flashMsg){
    const status=element('div',flashMsg,'portfolio-status');
    status.setAttribute('role','status');body.append(status);
  }
  if(page==='settings'){
    row(body,'盈亏显示货币',dropdown(PNL_CCY_CHOICES,getPnlCurrency(),setPnlCurrency));
    mixedPnlSetting(body);
    const privacy=checkbox(priv,()=>window.togglePrivacyMode());
    privacy.id='portfolio-privacy';
    row(body,'隐私模式',privacy);
    body.append(element('p','开启后隐藏数量、成本和盈亏，暂停编辑持仓。工作台和悬浮窗同步生效。','hint'));
    sectionTitle(body,'本地记录');
    body.append(element('p','数量和均价由你手动录入，均价使用标的原币种。修改显示货币只影响盈亏换算。这里的记录与模拟交易账本相互独立。','hint'));
    return;
  }
  if(page==='list'){renderPositionList(body,held,priv);return;}
  if(priv){
    body.append(element('p','隐私模式已开启，关闭后可编辑持仓。','hint'),
      button('前往显示设置',()=>$('portfolio-settings').click(),'panel-text'));
    return;
  }
  if(page==='add'&&!adding.length){
    body.append(element('p',held.length?'自选中的标的都已记录。可在持仓记录中修改，或先添加其他自选。':'先把需要记录的标的加入自选。','empty'),
      button('添加自选',()=>openWatchSearch(),'primary'));
    return;
  }
  const key=selectedKey||(view&&currentKey());
  renderPositionEditor(body,page==='edit'?[editing]:adding,key,page==='edit',drafts);
}

function renderPositionList(body,held,priv){
  const count=held.length;
  if(!count){
    const empty=element('div',undefined,'portfolio-empty');
    empty.append(panelIcon('sub'),element('strong','还没有持仓记录'),
      element('span','录入数量和均价，在本机跟踪持仓市值与盈亏。'),
      button('添加持仓',()=>$('portfolio-add').click(),'primary'));
    body.append(empty);return;
  }
  const currencies=new Set(held.map(x=>x.m.currency)),pref=getPnlCurrency();
  const ccy=pref==='native'?(currencies.size===1?held[0].m.currency:'CNY'):pref;
  const head=element('div',undefined,'portfolio-caption');
  head.append(element('span',count+' 笔持仓 · '+ccy+(currencies.size>1?' 折算':'')),
    button('复制自选与持仓快照',()=>copyAISnapshot(),'panel-text'));
  const stats=element('div',undefined,'portfolio-stats');
  const firstRedUp=isRedUp(held[0].asset.source);
  const mixed=held.some(({asset})=>isRedUp(asset.source)!==firstRedUp);
  stats.classList.toggle('red-up',mixed?mixedPnlRedUp():firstRedUp);
  let partial=false;
  for(const [field,title] of [['value','市值'],['todayPnl','今日盈亏'],['totalPnl','累计盈亏']]){
    const priced=held.filter(({m})=>Number.isFinite(m[field]));
    const sum=priced.reduce((total,{m})=>total+convertMoney(m[field],m.currency,ccy),0);
    const metric=element('div');
    const amount=priv?'••••':priced.length?fmtMoneyWithCcy(sum,ccy,field!=='value'):'—';
    const figure=element('strong',amount);
    if(!priv&&field!=='value'&&sum)figure.className=sum>0?'positive':'negative';
    metric.append(element('span',title+' '),figure);
    if(!priv&&priced.length<count){
      metric.append(element('small','已计入 '+priced.length+' / '+count+' 笔'));partial=true;
    }
    stats.append(metric);
  }
  body.append(head,stats);
  if(partial)body.append(element('p','报价、前收或均价不全，合计只计入可计算的持仓。','hint'));
  if(!priv&&held.some(({m})=>m.currency!==ccy)){
    const fx=[...new Set([...currencies,ccy])].filter(c=>c!=='USD').map(c=>c+' '+Number(liveFxRates[c]).toFixed(2));
    body.append(element('p','参考汇率 · 1 USD ≈ '+fx.join(' ≈ '),'portfolio-rate'));
  }
  const list=element('div',undefined,'portfolio-rows');
  const empty=element('p','没有匹配的持仓','empty');empty.hidden=true;
  if(count>5){
    const {box}=panelSearch('搜索持仓名称、代码或市场',q=>{
      for(const line of list.children)line.hidden=!line.dataset.search.includes(q);
      empty.hidden=!!list.querySelector(':scope > :not([hidden])');
    });
    body.append(box);
  }
  body.append(list,empty);
  for(const {asset,m} of held){
    const k=assetKey(asset),label=formatAssetLabel(asset.source,asset.symbol);
    const source=venueShort[asset.source]||asset.source;
    const line=element('div',undefined,'portfolio-row');
    line.dataset.search=(label+' '+asset.symbol+' '+source).toLowerCase();
    const info=element('div'),pnl=element('div',undefined,'portfolio-pnl');
    const display=resolveDisplayCcy(asset);
    const amount=m.totalPnl===null?null:convertMoney(m.totalPnl,m.currency,display);
    const title=element('b',label);title.title=label+' · '+source;
    info.append(title,element('small',source+(priv?' · ••••':' · 数量 '+m.qty+' · 均价 '+(m.cost>0?m.cost:'—'))));
    const value=element('b',priv?'••••':fmtMoneyWithCcy(amount,display,true));
    if(!priv&&amount)value.className=(amount>0)!==isRedUp(asset.source)?'up':'down';
    pnl.append(value,element('small',!priv&&m.totalPct!==null?(m.totalPct>0?'+':'')+m.totalPct.toFixed(2)+'%':'累计盈亏'));
    line.append(info,pnl);
    if(!priv){
      const ops=element('div',undefined,'layer-opts');
      const edit=button('编辑',()=>openPortfolioPanel(k),'panel-text');
      const remove=button('删除',()=>confirmPositionRemoval(k),'panel-text danger');
      edit.setAttribute('aria-label','编辑 '+label);remove.setAttribute('aria-label','删除 '+label);
      ops.append(edit,remove);line.append(ops);
    }
    list.append(line);
  }
}

function renderPositionEditor(body,assets,selectedKey,editing,drafts){
  const sel=element('select');sel.id='portfolio-symbol';
  for(const asset of assets){
    const o=element('option',formatAssetLabel(asset.source,asset.symbol)+' · '+(venueShort[asset.source]||asset.source));
    o.value=assetKey(asset);sel.append(o);
  }
  if(assets.some(a=>assetKey(a)===selectedKey))sel.value=selectedKey;
  sel.disabled=editing;
  const qtyIn=element('input'),costIn=element('input');
  qtyIn.id='portfolio-qty';costIn.id='portfolio-cost';
  for(const input of [qtyIn,costIn]){
    input.type='number';input.step='any';input.min='0';input.inputMode='decimal';
    input.onkeydown=e=>{if(e.key==='Enter'&&!isIMEEvent(e)){e.preventDefault();saveBtn.click();}};
    input.oninput=()=>{
      if(!editing)drafts.set(sel.value,{qty:qtyIn.value,cost:costIn.value});
      preview();
    };
  }
  qtyIn.placeholder='输入持有数量';costIn.placeholder='选填，按原币种录入';
  if(editing){
    const back=button('‹ 持仓记录',()=>$('portfolio-list').click(),'panel-text');
    body.append(back);
  }
  row(body,editing?'编辑持仓':'选择标的',sel);
  row(body,'持仓数量',qtyIn);
  const costRow=element('div',undefined,'row portfolio-cost');
  const label=element('label');label.htmlFor=costIn.id;
  const fields=element('div'),fill=button('填现价',()=>{
    const {price}=positionQuote(chosen());
    if(Number.isFinite(price)){costIn.value=String(price);costIn.oninput();costIn.focus();}
  });
  fields.append(costIn,fill);costRow.append(label,fields);
  const estimate=element('p','','portfolio-estimate');estimate.setAttribute('role','status');
  body.append(costRow,estimate);
  const chosen=()=>assets[sel.selectedIndex];
  function preview(){
    estimate.classList.remove('form-error');
    const asset=chosen(),{price}=positionQuote(asset);
    fill.disabled=!Number.isFinite(price);
    const m=calcPositionMetrics(asset,{qty:qtyIn.value,cost:costIn.value});
    if(!m||m.value===null){
      estimate.textContent='现价 '+(fill.disabled?'—':formatPrice(price,asset.source,asset.symbol))+' · 仅保存在本机，填写均价后可查看成本线。';
      return;
    }
    const to=resolveDisplayCcy(asset);
    const money=(n,signed=true)=>fmtMoneyWithCcy(convertMoney(n,m.currency,to),to,signed);
    estimate.textContent='市值 '+money(m.value,false)+(m.todayPnl!==null?' · 今日 '+money(m.todayPnl):'')+
      (m.totalPnl!==null?' · 累计 '+money(m.totalPnl):'');
  }
  const load=()=>{
    $('portfolio').dataset.key=sel.value;
    const data=editing?workspace.positions[sel.value]:drafts.get(sel.value);
    qtyIn.value=data?.qty??'';
    costIn.value=editing&&!data?.cost?'':data?.cost??'';
    label.textContent='持仓均价 · '+assetCurrency(chosen());
    preview();
  };
  sel.onchange=()=>{load();qtyIn.focus();};
  load();
  function save(again){
    if(!sel.isConnected||!$('panel').open||workspace.appearance.privacyMode)return;
    const k=sel.value,qty=Number(qtyIn.value),cost=Number(costIn.value);
    const fail=(msg,field)=>{
      estimate.classList.add('form-error');estimate.textContent=msg;field.focus();
    };
    if(!Number.isFinite(qty)||qty<=0||qtyIn.validity.badInput)return fail('持仓数量须为正数。',qtyIn);
    if(!Number.isFinite(cost)||cost<0||costIn.validity.badInput)return fail('持仓均价须为非负数。',costIn);
    if((workspace.positions?.[k]?.qty>0)!==editing){
      openPortfolioPanel(null,'持仓已变更，请重新选择标的。');return;
    }
    workspace.positions=workspace.positions||{};
    workspace.positions[k]={qty,cost};drafts.delete(k);
    saveWorkspace();renderWatch();updatePriceChange();renderAlertLines();scheduleMenuBarSync(true);
    openPortfolioPanel(null,'已保存 '+chosen().symbol+' 的持仓',again?'add':'list',drafts);
  }
  const saveBtn=button('保存此笔持仓',()=>save(false),'primary');
  qtyIn.dataset.initialFocus='';
  const other=editing?button('清除当前标的持仓',()=>confirmPositionRemoval(sel.value),'panel-text danger')
    :assets.length>1?button('保存并继续',()=>save(true)):null;
  actions(body,...(other?[other]:[]),saveBtn);
}
function copyAISnapshot({fromMenuBar=false}={}){
  const now=new Date();
  const stamp=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0')+' '+
    [now.getHours(),now.getMinutes(),now.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
  const priv=!!workspace?.appearance?.privacyMode;
  const lines=['# Klync 实时行情快照 ('+stamp+')',''];
  if(view && !fromMenuBar){
    const last=replayState?.active?getCachedBars(view.source,view.symbol,view.period)?.bars.at(-1):chart?.getDataList?.()?.at(-1);
    const inds=Object.entries(workspace.indicators||{}).filter(([,s])=>s.visible!==false).map(([n])=>n).join(', ')||'无';
    lines.push('## 当前图表：'+view.symbol+' ('+(venueNames[view.source]||view.source)+' · '+period+')');
    if(last){
      lines.push('- 最新 K 线：开 '+formatPrice(last.open,view.source)+' / 高 '+formatPrice(last.high,view.source)+' / 低 '+formatPrice(last.low,view.source)+' / 收 '+formatPrice(last.close,view.source)+' / 量 '+Math.round(last.volume||0));
    }
    lines.push('- 已启用指标：'+inds,'');
  }
  lines.push('## 自选与持仓行情');
  let hasPos=false;
  const posLines=[];
  for(const asset of watchAndPositionAssets()){
    const q=quoteBook.get(assetKey(asset))||{};
    const p=Number.isFinite(q.price)?formatPrice(q.price,asset.source):'—';
    const ch=Number.isFinite(q.change)?((q.change>=0?'+':'')+q.change.toFixed(2)+'%'):'—';
    lines.push('- '+asset.symbol+' ('+(venueShort[asset.source]||asset.source)+'): '+p+' ('+ch+')');
    const m=calcPositionMetrics(asset);
    if(m){
      hasPos=true;
      if(priv)posLines.push('- '+asset.symbol+': 持仓已开启隐私遮蔽');
      else posLines.push('- '+asset.symbol+': 数量 '+m.qty+' / 均价 '+m.cost
        +(m.todayPnl!==null?' / 今日盈亏 '+(m.todayPnl>=0?'+':'')+m.todayPnl.toFixed(2):'')
        +(m.totalPnl!==null?' / 累计盈亏 '+(m.totalPnl>=0?'+':'')+m.totalPnl.toFixed(2):''));
    }
  }
  if(hasPos){lines.push('','## 本地持仓盈亏',...posLines);}
  const text=lines.join('\n');
  if(fromMenuBar)return nativeWorkspace({action:'copy_text',text}).then(ok=>ok===true).catch(()=>false);
  return copyText(text,'已复制全部自选与持仓快照');
}
function ensureMenuBarRotator(items){
  const enabled=workspace?.appearance?.menuBar!==false && getMenuBarTickerMode()==='rotate';
  if(!enabled || items.length<2){
    clearInterval(menuBarRotateTimer);menuBarRotateTimer=null;menuBarRotateIdx=0;
    return;
  }
  if(menuBarRotateTimer!==null)return;
  menuBarRotateTimer=setInterval(()=>{
    if(workspace?.appearance?.menuBar===false || getMenuBarTickerMode()!=='rotate'){
      clearInterval(menuBarRotateTimer);menuBarRotateTimer=null;return;
    }
    const list=(workspace.watch||[]).map(a=>{
      const q=quoteBook.get(assetKey(a))||{};
      return {source:a.source,symbol:a.symbol,price:q.price,pct:q.change};
    }).filter(x=>Number.isFinite(x.price));
    if(!list.length)return;
    menuBarRotateIdx=(menuBarRotateIdx+1)%list.length;
    nativeWorkspace({action:'menubar_status',text:fmtTickerLine(list[menuBarRotateIdx])}).catch(()=>{});
  },6000);
}
function syncMenuBarNow(){
  if(!workspace||!desktopSupports('menuBar'))return;
  const a=workspace.appearance||{};
  const enabled=a.menuBar!==false;
  const tickerMode=getMenuBarTickerMode();
  const showPrice=tickerMode!=='off';
  const kindTag={crypto:'加密',us:'美股',cn:'A股',hk:'港股',forex:'外汇',metal:'贵金属',index:'市占率',custom:'自选'};
  const groups=(workspace.watchGroups||[]).map(g=>({id:g.id,name:g.name}));
  const watched=new Set((workspace.watch||[]).map(assetKey));
  const items=watchAndPositionAssets().map(asset=>{
    const key=assetKey(asset), q=quoteBook.get(key)||{};
    const mk=marketGroups[asset.source]||'custom';
    const memberOf=(workspace.watchGroups||[]).filter(g=>Array.isArray(g.members)&&g.members.includes(key)).map(g=>g.id);
    const m=calcPositionMetrics(asset);
    return {
      key, watched:watched.has(key), source:asset.source, symbol:asset.symbol,
      sourceKind:markets[asset.source]?.kind||asset.source,
      name:assetDisplayName(asset),
      venue:quoteSourceText(q)?q.provider:venueShort[asset.source]||asset.source,
      marketKind:mk, groupTag:kindTag[mk]||'自选',
      groups:memberOf,
      periods:periodsForAsset(asset.source,asset.symbol),
      zone:markets[asset.source]?.zone||'UTC',
      price:Number.isFinite(q.price)?q.price:null,
      quoteAt:Number.isFinite(q.exchangeAt)?q.exchangeAt:q.liveAt||0,
      displayOnly:!!q.displayOnly,
      pct:Number.isFinite(q.change)?q.change:null,
      prev:Number.isFinite(q.prev)?q.prev:null,
      session:q.session||'',
      auction:q.auction||null,
      redUp:isRedUp(asset.source),
      spark:(asset.source==='ashare' && q.session==='待竞价')
        ? []
        : (asset.source==='ashare' && (q.session==='竞价'||q.session==='待开'||q.session==='尾盘竞价'))
          ? (Array.isArray(q.auctionSpark)?q.auctionSpark.slice(-36):[])
          : (Array.isArray(q.spark)?q.spark.slice(-36):[]),
      pos:m&&a.privacyMode&&window.klyncDesktop?{masked:true,currency:m.currency}:m?{qty:m.qty,cost:m.cost,value:m.value,todayPnl:m.todayPnl,totalPnl:m.totalPnl,totalPct:m.totalPct,currency:m.currency}:null
    };
  });
  const activeKey=view?currentKey():'';
  const priced=items.filter(x=>x.watched&&Number.isFinite(x.price));
  const focus=tickerMode==='rotate'&&priced.length
    ? priced[menuBarRotateIdx%priced.length]
    : (items.find(x=>x.key===activeKey&&Number.isFinite(x.price))||priced[0]);
  const statusText=showPrice?fmtTickerLine(focus):'';
  const now=new Date();
  const updatedAt=[now.getHours(),now.getMinutes(),now.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
  nativeWorkspace({action:'menubar_sync',payload:{
    enabled, showPrice, tickerMode, locked:!!a.menuBarLocked, privacyMode:!!a.privacyMode,
    ...(window.klyncDesktop?{floatingBall:a.floatingBall===true}:
      {monitorAlerts:(workspace.alerts||[]).some(al=>al.type==='move'&&!al.triggered&&!al.paused&&markets[al.source])}),
    pricePrecision:String(a.pricePrecision??'2'),
    iconMode:resolveIconMode(a),
    theme:a.theme||'dark', colorMode:a.colors||'default', mixedPnlRedUp:mixedPnlRedUp(), candleColors:themedCandles()||customCandles(),
    look:workspace.themeWorkshop?{...workspace.themeWorkshop.active.look,name:'Klync'}:null,
    autoContrast:workspace.themeWorkshop?.active.autoContrast!==false,
    pnlCurrency:getPnlCurrency(), fxRates:{...liveFxRates},
    aiConfigured:Boolean(window.isAIConfigured?.()),
    groups, items, statusText, updatedAt
  }}).catch(()=>{});
  ensureMenuBarRotator(priced);
}
function scheduleMenuBarSync(immediate=false){
  if(!desktopSupports('menuBar'))return;
  if(immediate){clearTimeout(menuBarSyncTimer);menuBarSyncTimer=null;syncMenuBarNow();return;}
  if(menuBarSyncTimer)return;
  menuBarSyncTimer=setTimeout(()=>{menuBarSyncTimer=null;syncMenuBarNow();},250);
}
window.openAssetFromMenuBar=req=>{
  if(req?.source && req?.symbol && markets[req.source]){
    switchTo({source:req.source,symbol:req.symbol});
    if(req.askAI && typeof openAIDrawer==='function'){
      setTimeout(()=>openAIDrawer({source:req.source,symbol:req.symbol},{autoRun:true}), 120);
    }
  }
};
window.setMenuBarTickerMode=mode=>{
  if(!workspace||!['off','pin','rotate'].includes(mode))return;
  workspace.appearance.menuBarTicker=mode;
  workspace.appearance.menuBarPrice=mode!=='off';
  saveWorkspace();scheduleMenuBarSync(true);
};
window.toggleMenuBarPrice=()=>{
  if(!workspace)return;
  const order=['off','pin','rotate'];
  window.setMenuBarTickerMode(order[(order.indexOf(getMenuBarTickerMode())+1)%order.length]);
};
window.toggleFloatingBall=()=>{
  if(!window.klyncDesktop||!workspace||workspace.appearance.menuBar===false)return;
  const enabled=workspace.appearance.floatingBall!==true;
  workspace.appearance.floatingBall=enabled;
  if($('floating-ball'))$('floating-ball').checked=enabled;
  saveWorkspace();scheduleMenuBarSync(true);
};
window.toggleMenuBarLock=()=>{
  if(!workspace)return;
  workspace.appearance.menuBarLocked=!workspace.appearance.menuBarLocked;
  saveWorkspace();scheduleMenuBarSync(true);
};
window.removeWatchFromMenuBar=req=>{
  if(!workspace||!req?.source||!req?.symbol)return;
  const asset={source:req.source,symbol:req.symbol};
  if(isFavorite(asset))changeFavorite(asset);
  scheduleMenuBarSync(true);
};
window.reorderWatchFromMenuBar=req=>{
  if(!workspace||!req?.fromKey||!req?.toKey||req.fromKey===req.toKey)return;
  const gid=req.groupId||'all';
  if(gid==='all'){
    const fromIdx=workspace.watch.findIndex(a=>assetKey(a)===req.fromKey);
    const toIdx=workspace.watch.findIndex(a=>assetKey(a)===req.toKey);
    if(fromIdx<0||toIdx<0)return;
    const [item]=workspace.watch.splice(fromIdx,1);
    const nextIdx=workspace.watch.findIndex(a=>assetKey(a)===req.toKey);
    workspace.watch.splice(req.placeAfter?nextIdx+1:nextIdx,0,item);
    saveWorkspace();renderWatch();scheduleMenuBarSync(true);
  }else{
    moveWatchAsset(req.fromKey,gid,gid,req.toKey,!!req.placeAfter);
    scheduleMenuBarSync(true);
  }
};
window.reorderGroupFromMenuBar=req=>{
  if(!workspace||!req?.fromId||!req?.toId||req.fromId===req.toId)return;
  reorderWatchGroup(req.fromId,req.toId,!!req.placeAfter);
  scheduleMenuBarSync(true);
};
window.assignGroupFromMenuBar=req=>{
  if(!workspace||!req?.key||!req?.targetGroupId||req.targetGroupId==='all')return;
  const g=findWatchGroup(req.targetGroupId);
  if(!g)return;
  if(req.fromGroupId && req.fromGroupId!=='all' && req.fromGroupId!==req.targetGroupId){
    moveWatchAsset(req.key,req.fromGroupId,req.targetGroupId,null,false);
  }else{
    if(!g.members.includes(req.key))g.members.push(req.key);
    saveWorkspace();renderWatch();
  }
  scheduleMenuBarSync(true);
};
// The chart also writes liveAt. Only a market snapshot can take priority over
// subsequent candles, for the same 15 s window as the watchlist refresh.
function freshAshareSnapshot(q){
  return Number.isFinite(q.ashareSnapshotAt)&&Date.now()-q.ashareSnapshotAt<15000;
}
function asharePreviousClose(q,ts){
  if(freshAshareSnapshot(q)&&q.prev>0)return q.prev;
  const prev=Number(ts?.preClose);
  return Number.isFinite(prev)&&prev>0?prev:q.prev;
}
function sampleTimeshareSpark(ts, livePrice){
  if(!ts || ts.phase==='pre_auction')return [];
  const raw=(Array.isArray(ts.points)?ts.points:[]).map(p=>Number(p?.price)).filter(v=>Number.isFinite(v)&&v>0);
  if(!raw.length)return [];
  const maxN=36;
  let out=raw;
  if(raw.length>maxN){
    out=[];
    for(let i=0;i<maxN;i++){
      const idx=i===maxN-1?raw.length-1:Math.round((i*(raw.length-1))/(maxN-1));
      out.push(raw[idx]);
    }
  }
  if(Number.isFinite(livePrice)&&livePrice>0){
    if(out.length===1)out=[out[0],livePrice];
    else out[out.length-1]=livePrice;
  }
  return out;
}
// Keep the first tray message small, but let the chart ask for the rest on demand.
const miniPageSize=96;
function miniFirstPage(data){
  const bars=data.bars||[];
  return {bars:bars.slice(-miniPageSize),more:bars.length>miniPageSize||!!data.more};
}
window.loadMenuBarChart=async req=>{
  if(!req?.source||!req?.symbol)return;
  const reqId=req.reqId||'', source=req.source, symbol=req.symbol;
  const isCN=(markets[source]?.kind||source)==='ashare';
  if(!markets[source]){
    await nativeWorkspace({action:'menubar_chart_data',payload:{reqId,source,symbol,period:req.period,bars:[],error:'该行情源已停用，请先启用'}});
    return;
  }
  const basePeriods=periodsForAsset(source,symbol);
  const supported=isCN?['ts',...basePeriods]:basePeriods;
  const per=supported.includes(req.period)?req.period:(isCN?'ts':(supported.includes('1h')?'1h':(supported.includes('1d')?'1d':supported[0])));
  if(req.before!==undefined){
    const before=req.before;
    if(req.refresh||per==='ts'||per!==req.period||!Number.isSafeInteger(before)||before<=0||before>Date.now()+86400000)return;
    const payload={reqId,source,symbol,period:per,before};
    try{
      // Only use cache when it contains the cursor. A replacement cache may have a gap.
      const cached=window.getCachedBars?.(source,symbol,per);
      const index=cached?.bars.findIndex(b=>b.timestamp===before);
      const page=index>0?{bars:cached.bars.slice(0,index),more:cached.more}:
        await earlierBars({source,symbol,period:per,abort:new AbortController()},before);
      payload.bars=page.bars;
      payload.more=!!page.more;
    }catch(e){payload.error=e?.message||'历史 K 线加载失败';}
    return nativeWorkspace({action:'menubar_chart_data',payload}).catch(()=>{});
  }
  if(per==='ts' && isCN){
    try{
      const ts=await backendCall({op:'ashare_timeshare',symbol});
      const k=source+':'+symbol;
      const old=quoteBook.get(k)||{};
      const sp=sampleTimeshareSpark(ts,old.price);
      if(sp.length>=2 || ts.phase==='pre_auction'){
        quoteBook.set(k,{...old,prev:asharePreviousClose(old,ts),spark:sp,sparkKind:'ts',checked:Date.now()});
        scheduleMenuBarSync();
      }
      nativeWorkspace({action:'menubar_chart_data',payload:{
        reqId, source, symbol, period:'ts',
        timeshare:ts,
        label:venueNames[source]||source,
        periods:supported,
        zone:'Asia/Shanghai'
      }}).catch(()=>{});
    }catch(e){
      nativeWorkspace({action:'menubar_chart_data',payload:{
        reqId, source, symbol, period:'ts', bars:[], error:e?.message||'分时加载失败', periods:supported
      }}).catch(()=>{});
    }
    return;
  }
  if(req.refresh){
    // 用数据源的实际时间戳判断换柱，避免用本地时钟生成休市或盘外 K 线。
    const payload={reqId,source,symbol,period:per,periods:supported,refresh:true};
    try{
      const context={source,symbol,period:per,abort:new AbortController()};
      const res=await history(context,{refresh:'1'});
      payload.bars=res.bars||[];
      window.mergeBarCache?.(source,symbol,per,payload.bars);
    }catch(e){payload.error=e?.message||'刷新失败';}
    nativeWorkspace({action:'menubar_chart_data',payload}).catch(()=>{});
    return;
  }
  const cached=window.getCachedBars?.(source,symbol,per);
  if(cached?.bars?.length){
    nativeWorkspace({action:'menubar_chart_data',payload:{
      reqId, source, symbol, period:per,
      ...miniFirstPage(cached),
      label:cached.label||venueNames[source]||source,
      periods:supported,
      zone:markets[source]?.zone||'UTC'
    }}).catch(()=>{});
    if(Date.now()-cached.ts<25000)return;
  }
  try{
    const res=await history({source,symbol,period:per,abort:new AbortController()},{});
    window.cacheBars?.(source,symbol,per,res);
    nativeWorkspace({action:'menubar_chart_data',payload:{
      reqId, source, symbol, period:per,
      // Revalidation must not rebuild a chart the user has already scrolled.
      ...miniFirstPage(res),refresh:!!cached?.bars?.length,
      label:res.label||venueNames[source]||source,
      periods:supported,
      zone:markets[source]?.zone||'UTC'
    }}).catch(()=>{});
  }catch(e){
    if(cached?.bars?.length)return;
    nativeWorkspace({action:'menubar_chart_data',payload:{
      reqId, source, symbol, period:per, bars:[], error:e?.message||'行情加载失败', periods:supported
    }}).catch(()=>{});
  }
};
window.togglePrivacyMode=()=>{
  if(!workspace)return;
  workspace.appearance.privacyMode=!workspace.appearance.privacyMode;
  window.paperDesk?.sync();
  saveWorkspace();updatePriceChange();renderAlertLines();scheduleMenuBarSync(true);
  refreshPortfolio();
};
window.setPnlCurrencyFromMenuBar=c=>{setPnlCurrency(c);refreshPortfolio();};
window.openSettingsFromMenuBar=()=>settingsPanel();
window.savePositionFromMenuBar=req=>{
  if(!workspace||!req?.key)return;
  if(window.klyncDesktop&&(workspace.appearance.privacyMode||
      !watchAndPositionAssets().some(asset=>assetKey(asset)===req.key)))return;
  workspace.positions=workspace.positions||{};
  if(req.remove===true)delete workspace.positions[req.key];
  else{
    const qty=Number(req.qty), cost=Number(req.cost??0);
    if(!Number.isFinite(qty)||qty<=0||!Number.isFinite(cost)||cost<0)return;
    workspace.positions[req.key]={qty,cost};
  }
  saveWorkspace();renderWatch();updatePriceChange();renderAlertLines();scheduleMenuBarSync(true);
  refreshPortfolio();
};
window.copyAISnapshot=copyAISnapshot;

// A summary, its chart and the sidebar may ask for the same daily bars at once.
// A short tail refresh cannot substitute for a full history request.
const quoteDailyPending=new Map();
function quoteDailyHistory(asset,refresh){
  const key=assetKey(asset)+(refresh?'|tail':'|full');
  if(!quoteDailyPending.has(key)){
    const request=history({...asset,period:'1d',abort:new AbortController()},refresh?{refresh:'1'}:{});
    quoteDailyPending.set(key,request.finally(()=>quoteDailyPending.delete(key)));
  }
  return quoteDailyPending.get(key);
}
async function refreshWatchQuotes(force=false){
  if(force)pollLiveBatchQuotes(true);
  const needBackground=workspace?.appearance?.menuBar!==false;
  const visibleWatch=()=>workspace.sidebar||window.isMarketHubOpen?.();
  if(refreshingWatch || (!visibleWatch() && !needBackground) || (document.hidden && !needBackground))return;
  refreshingWatch=true;
  const btn=$('watch-refresh');
  if(btn)btn.classList.add('spinning');
  try{
    const needSparkFor=x=>{const s=quoteBook.get(assetKey(x))?.spark;return !Array.isArray(s)||s.length<6;};
    const queue=watchAndPositionAssets().filter(x=>markets[x.source]&&(force||needSparkFor(x)||Date.now()-(quoteBook.get(assetKey(x))?.checked||0)>40000));
    // 缺缩略图的新加标的排在最前，优先补齐走势图
    queue.sort((a,b)=>(needSparkFor(b)?1:0)-(needSparkFor(a)?1:0));
    const worker=async()=>{
      while(queue.length && ((!document.hidden && visibleWatch()) || needBackground)){
        const asset=queue.shift(), id=assetKey(asset), prior=quoteBook.get(id);
        try{
          if(asset.source==='ashare'){
            // A 股缩略图直接同步今日分时曲线（与点进去的分时图 100% 一致）
            const ts=await backendCall({op:'ashare_timeshare',symbol:asset.symbol});
            const live=quoteBook.get(id)||{};
            const hasFreshTick=Number.isFinite(live.price)&&Date.now()-(live.liveAt||0)<15000;
            const lastPt=ts?.points?.at(-1);
            const price=hasFreshTick?live.price:(Number.isFinite(lastPt?.price)?lastPt.price:live.price);
            const prevClose=asharePreviousClose(live,ts);
            const pctChange=hasFreshTick&&Number.isFinite(live.change)?live.change:(price&&prevClose?(price/prevClose-1)*100:live.change??null);
            const spark=sampleTimeshareSpark(ts,price);
            quoteBook.set(id,{...live,price:price??live.price,prev:prevClose??live.prev,change:pctChange,spark,sparkKind:'ts',checked:Date.now(),error:false});
          }else{
            const needSpark=!Array.isArray(prior?.spark)||prior.spark.length<6;
            const result=await quoteDailyHistory(asset,!needSpark);
            if(needSpark && result?.bars?.length)window.cacheBars?.(asset.source,asset.symbol,'1d',result);
            else if(result?.bars?.length)window.mergeBarCache?.(asset.source,asset.symbol,'1d',result.bars);
            const latest=result.bars.at(-1),prev=result.bars.at(-2);
            if(!latest)continue;
            const live=quoteBook.get(id);
            const hasFreshTick=live && Number.isFinite(live.price) && Date.now()-(live.liveAt||0)<15000;
            const price=hasFreshTick?live.price:latest.close;
            const prevClose=hasFreshTick && Number.isFinite(live.prev)?live.prev:prev?.close;
            const pctChange=hasFreshTick && Number.isFinite(live.change)?live.change:(prevClose?(price/prevClose-1)*100:null);
            let spark=Array.isArray(prior?.spark)?[...prior.spark]:[];
            if(needSpark && result.bars.length>=2){
              spark=result.bars.slice(-28).map(b=>b.close);
              if(hasFreshTick && spark.length)spark[spark.length-1]=price;
            }else if(spark.length){
              spark[spark.length-1]=price;
            }else{
              spark=result.bars.map(b=>b.close);
            }
            const daily=hasFreshTick?live:{...live,liveAt:undefined,provider:'',session:'',exchangeAt:undefined,
              displayOnly:false,alertReference:undefined,regPrice:undefined,regPct:undefined,auction:null,auctionSpark:null};
            quoteBook.set(id,{...daily,price,prev:prevClose,change:pctChange,ts:latest.timestamp,checked:Date.now(),spark,error:false,needsKey:false});
          }
        }catch(err){
          // A failed history request (e.g. missing IEX key) can coexist with a
          // valid independent snapshot. Keep its time and origin visible.
          const q=quoteBook.get(id)||prior;
          const fresh=Number.isFinite(q?.price)&&Date.now()-(q?.liveAt||0)<15000;
          quoteBook.set(id,{...q,error:!fresh,needsKey:needsAlpacaKey(asset.source,err?.message),checked:Date.now()});
        }
        for(const node of $('watch-rows').querySelectorAll('[data-quote]'))if(node.dataset.quote===id)paintQuote(node,asset);
        if(view && currentKey()===id)updatePriceChange();
        scheduleMenuBarSync();
      }
    };
    await Promise.all([worker(),worker(),worker(),worker()]);
    scheduleMenuBarSync(true);
  }finally{
    refreshingWatch=false;
    window.scheduleHubUpdate?.();
    if(btn)btn.classList.remove('spinning');
  }
}
window.refreshWatchQuotes=refreshWatchQuotes;

/* ============ 全市场每秒实时同步引擎（加密货币多币种 WebSocket + A股/美股/港股 1 秒批量快照） ============ */
let liveBatchBusy=null, watchStreamSig='', watchStreamSockets=[], watchStreamTimers=[];
const wsLastTick=new Map();
let quotesSleeping=false;

function invalidateLiveQuotes(){
  liveBatchBusy=null;
  wsLastTick.clear();
  watchStreamSig='';
  window.paperDesk?.clearQuotes?.();
}

function applyLiveTick(key, asset, price, prev, pct, fromWs=false, liveName='', meta=null, now=Date.now(), actionable=true){
  if(!workspace || !Number.isFinite(price) || price<=0)return;
  if(fromWs)wsLastTick.set(key,now);
  if(actionable && (fromWs || meta))window.paperDesk?.tick(key,price,now,meta);
  let nameBackfilled=false;
  if(liveName && typeof liveName==='string'){
    const cleanName=liveName.trim();
    if(cleanName){
      const aliasAdded=!searchAliases[asset.symbol];
      if(aliasAdded)searchAliases[asset.symbol]=cleanName;
      const wItem=(workspace.watch||[]).find(w=>assetKey(w)===key);
      if(wItem && !wItem.name){
        wItem.name=cleanName;
        nameBackfilled=true;
      }
      if(aliasAdded || nameBackfilled){
        if(view && currentKey()===key)syncActiveAssetTitle();
        renderTabBar();
      }
    }
  }
  const old=quoteBook.get(key)||{};
  const prevClose=Number.isFinite(prev)&&prev>0?prev:(Number.isFinite(old.prev)&&old.prev>0?old.prev:null);
  const change=Number.isFinite(pct)?pct:(prevClose?(price/prevClose-1)*100:old.change??null);
  const spark=Array.isArray(old.spark)&&old.spark.length?[...old.spark.slice(0,-1),price]:old.spark;
  const moved=Number.isFinite(old.price) && old.price!==price;
  const session=meta?(typeof meta.session==='string'?meta.session:''):(old.session||'');
  const auction=session?(meta && meta.auction!==undefined?meta.auction:(old.auction||null)):null;
  const auctionSpark=session?(Array.isArray(meta?.auctionSpark)?meta.auctionSpark:(old.auctionSpark||null)):null;
  const regPrice=meta && Number.isFinite(meta.regPrice)?meta.regPrice:old.regPrice;
  const regPct=meta && Number.isFinite(meta.regPct)?meta.regPct:old.regPct;
  const provider=typeof meta?.provider==='string'?meta.provider:'';
  // A delayed snapshot can be displayed but cannot consume an alert crossing or edit a candle.
  const previous=old.displayOnly?old.alertReference:old.price;
  quoteBook.set(key,{...old,price,prev:prevClose,change,session,auction,auctionSpark,regPrice,regPct,provider,
    ...(asset.source==='ashare'?{ashareSnapshotAt:now}:{}),
    exchangeAt:meta?.exchangeAt,liveAt:now,spark,error:false,displayOnly:!actionable,alertReference:actionable?undefined:previous});
  window.scheduleHubUpdate?.();
  if(nameBackfilled){saveWorkspace();renderWatch();}

  for(const node of $('watch-rows').querySelectorAll('[data-quote]')){
    if(node.dataset.quote===key)paintQuote(node,asset);
  }
  // 全局实时价格预警检测：不限于当前主图标的，所有自选与已设警报标的均实时触发与推送钉钉
  if(actionable)checkPriceAlerts(asset,price,previous,meta?.printType==='indicative'?null:
    {at:now,amount:meta?.dayTurnover,day:meta?.turnoverDay});
  if(isMultiGridActive()){
    for(const inst of multiGridInstances){
      if(assetKey(inst.pane)!==key)continue;
      if(actionable&&!session)inst.patchTick?.(price,now);
      renderAssetLinesIntoLayer(inst.alertsLayer,inst.chart,inst.pane,inst.el);
    }
  }
  // 同步当前主图报价、最新 K 线蜡烛、盘前/盘后/夜盘参考线、持仓胶囊与预警线
  if(chart && view && currentKey()===key && !replayState?.active){
    const cur=view.latest;
    const isExt=Boolean(session);
    if(isExt||!actionable){
      // 盘前/盘后/夜盘保持常规 K 线收盘柱体不失真，用独立彩色水平线在主图实时标出盘外价
      $('price').textContent=formatPrice(price,view.source);
      const at=actionable?now:meta?.exchangeAt;
      $('stamp').textContent=Number.isFinite(at)?
        new Intl.DateTimeFormat('zh-CN',{timeZone:view.zone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(at):'成交时间未知';
    }else if(cur && (!fromWs || cur.close!==price)){
      const patched={...cur,close:price,high:Math.max(cur.high,price),low:Math.min(cur.low,price)};
      view.lastTickAt=now;
      if(cur.close!==price && pushChartBar(view,patched))view.latest=patched;
      $('price').textContent=formatPrice(price,view.source);
      $('stamp').textContent=new Intl.DateTimeFormat('zh-CN',{timeZone:view.zone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(now);
    }
    updatePriceChange();
    const hasAlert=(workspace?.alerts||[]).some(a=>alertMatchesAsset(a,view.source,view.symbol));
    if(isExt || hasAlert || workspace?.positions?.[key]?.qty>0)renderAlertLines();
  }
  if(moved || !old.liveAt || old.prev!==prevClose || old.change!==change)scheduleMenuBarSync();
}

function closeWatchStreams(){
  for(const t of watchStreamTimers)clearTimeout(t);
  watchStreamTimers=[];
  for(const s of watchStreamSockets){try{s.onclose=null;s.close();}catch{}}
  watchStreamSockets=[];
}

function getCryptoChangeMode(){return workspace?.appearance?.cryptoChangeMode==='24h'?'24h':'utc0';}

function syncWatchStreams(){
  if(!workspace || quotesSleeping || typeof WebSocket!=='function')return;
  window.moveAlerts?.sync();
  const list=new Map((workspace.watch||[]).map(a=>[assetKey(a),a]));
  for(const a of workspace.alerts||[]){
    if(a.type==='move'&&!a.vol&&!a.triggered&&!a.paused)list.set(assetKey(a),a);
  }
  const cryptoMode=getCryptoChangeMode();
  const byKind={binance:[],okx:[],kraken:[]};
  for(const a of list.values()){
    if(!markets[a.source])continue;
    const kind=markets[a.source]?.kind||a.source;
    if(byKind[kind] && typeof a.symbol==='string' && a.symbol.includes('/'))byKind[kind].push(a);
  }
  const sig=cryptoMode+'|'+['binance','okx','kraken'].map(k=>k+':'+byKind[k].map(a=>a.source+'>'+a.symbol).sort().join(',')).join('|');
  if(sig===watchStreamSig)return;
  watchStreamSig=sig;
  closeWatchStreams();

  const openResilient=(url, onOpen, onMsg)=>{
    let dead=false;
    const connect=()=>{
      if(dead || sig!==watchStreamSig)return;
      let ws;
      const retry=()=>{
        if(dead||sig!==watchStreamSig)return;
        const timer=setTimeout(()=>{
          watchStreamTimers=watchStreamTimers.filter(x=>x!==timer);
          connect();
        },3500);
        watchStreamTimers.push(timer);
      };
      try{ws=new WebSocket(url);}catch{retry();return;}
      watchStreamSockets.push(ws);
      ws.onopen=()=>{if(!dead && sig===watchStreamSig && onOpen)onOpen(ws);};
      ws.onmessage=ev=>{if(!dead && sig===watchStreamSig)onMsg(ev.data);};
      ws.onerror=()=>{try{ws.close();}catch{}};
      ws.onclose=()=>{
        watchStreamSockets=watchStreamSockets.filter(x=>x!==ws);
        ws.onclose=ws.onmessage=ws.onopen=ws.onerror=null;
        retry();
      };
    };
    connect();
    watchStreamSockets.push({close(){dead=true;}});
  };

  if(byKind.binance.length){
    const map=new Map();
    const streams=[];
    // UTC 0:00 模式订阅 @kline_1d 直接获取实时价与当日 UTC 0:00 开盘价（零点自动翻日）；24h 模式订阅 @miniTicker
    const suffix=cryptoMode==='24h'?'@miniTicker':'@kline_1d';
    for(const a of byKind.binance){
      const id=a.symbol.replace('/','').toUpperCase();
      map.set(id,a);
      streams.push(id.toLowerCase()+suffix);
    }
    openResilient('wss://data-stream.binance.vision/stream?streams='+streams.join('/'),null,raw=>{
      let msg;try{msg=JSON.parse(raw);}catch{return;}
      const d=msg?.data||msg;
      const k=d?.k;
      const sym=d?.s||k?.s;
      const a=sym&&map.get(sym);
      if(!a)return;
      if(d.E!=null&&Math.abs(Date.now()-Number(d.E))>15000)return;
      const c=Number(k?k.c:d.c), o=Number(k?k.o:d.o);
      if(Number.isFinite(c)&&c>0)applyLiveTick(assetKey(a),a,c,Number.isFinite(o)&&o>0?o:null,null,true);
    });
  }

  if(byKind.okx.length){
    const map=new Map();
    const args=[];
    for(const a of byKind.okx){
      const instId=a.symbol.replace('/','-').toUpperCase();
      map.set(instId,a);
      args.push({channel:'tickers',instId});
    }
    openResilient('wss://ws.okx.com:8443/ws/v5/public',
      ws=>{try{ws.send(JSON.stringify({op:'subscribe',args}));}catch{}},
      raw=>{
        let msg;try{msg=JSON.parse(raw);}catch{return;}
        const row=msg?.data?.[0];
        const a=row?.instId&&map.get(row.instId);
        if(!a)return;
        if(row.ts!=null&&Math.abs(Date.now()-Number(row.ts))>15000)return;
        const c=Number(row.last), o=Number(cryptoMode==='24h'?row.open24h:(row.sodUtc0||row.open24h));
        if(Number.isFinite(c)&&c>0)applyLiveTick(assetKey(a),a,c,Number.isFinite(o)&&o>0?o:null,null,true);
      }
    );
  }

  if(byKind.kraken.length){
    const map=new Map();
    const syms=[];
    for(const a of byKind.kraken){
      map.set(a.symbol.toUpperCase(),a);
      syms.push(a.symbol.toUpperCase());
    }
    openResilient('wss://ws.kraken.com/v2',
      ws=>{try{ws.send(JSON.stringify({method:'subscribe',params:{channel:'ticker',symbol:syms}}));}catch{}},
      raw=>{
        let msg;try{msg=JSON.parse(raw);}catch{return;}
        if(msg?.channel!=='ticker'||!Array.isArray(msg.data))return;
        for(const row of msg.data){
          const a=row?.symbol&&map.get(row.symbol);
          if(!a)continue;
          const c=Number(row.last), pct=cryptoMode==='24h'?Number(row.change_pct):NaN;
          if(Number.isFinite(c)&&c>0)applyLiveTick(assetKey(a),a,c,null,Number.isFinite(pct)?pct:null,true);
        }
      }
    );
  }
}

// The batch adapter has no quote API for these sources. Poll the chosen source
// independently so an off-chart alert remains active without blocking faster feeds.
const barOnlyKinds=new Set(['yahoo','naver','custom_json']);
const barOnlyAsset=a=>barOnlyKinds.has(markets[a.source]?.kind||a.source);
const alertFeedErrors=new Set();
async function alertBarQuote(asset){
  const {source,symbol}=asset, periods=periodsForAsset(source,symbol);
  const period=periods.includes('1d')?'1d':periods[0];
  const res=await history({source,symbol,period,abort:new AbortController()},{refresh:'1'});
  const price=res?.bars?.at(-1)?.close;
  if(!Number.isFinite(price)||price<=0)throw new Error('无有效报价');
  return {price,prev:period==='1d'?res.bars.at(-2)?.close:null};
}
let pollingBarAlerts=false;
async function pollBarAlerts(){
  if(pollingBarAlerts||!workspace)return;
  const targets=new Map();
  for(const a of workspace.alerts||[]){
    if(!a.triggered && !a.paused && markets[a.source] && barOnlyAsset(a))targets.set(assetKey(a),a);
  }
  for(const key of alertFeedErrors)if(!targets.has(key))alertFeedErrors.delete(key);
  if(!targets.size)return;
  pollingBarAlerts=true;
  const queue=[...targets], worker=async()=>{
    while(queue.length){
      const [key,a]=queue.shift(), market=markets[a.source];
      if(!market)continue;
      const startedAt=Date.now();
      try{
        const {price,prev}=await alertBarQuote(a);
        if(markets[a.source]!==market || !workspace.alerts.some(item=>alertMatchesAsset(item,a.source,a.symbol)))continue;
        if(alertFeedErrors.delete(key))renderActiveAlerts();
        if((quoteBook.get(key)?.liveAt||0)>startedAt)continue;
        applyLiveTick(key,{source:a.source,symbol:a.symbol},price,prev,null);
      }catch{
        if(!alertFeedErrors.has(key)){alertFeedErrors.add(key);renderActiveAlerts();}
      }
    }
  };
  try{await Promise.all(Array.from({length:Math.min(3,queue.length)},worker));}
  finally{pollingBarAlerts=false;}
}

async function pollLiveBatchQuotes(force=false){
  if(!workspace || quotesSleeping || liveBatchBusy)return;
  const hasActiveAlerts=(workspace.alerts||[]).some(a=>!a.triggered&&!a.paused);
  const paperAssets=window.paperDesk?.symbols()||[];
  const needBackground=workspace?.appearance?.menuBar!==false || hasActiveAlerts || paperAssets.length>0;
  if(!force && document.hidden && !needBackground)return;
  const now=Date.now();
  const seen=new Set(), items=[], assetByKey=new Map();
  const add=a=>{
    if(!a?.source||!a?.symbol||!markets[a.source]||barOnlyAsset(a))return;
    const k=assetKey(a);
    if(seen.has(k))return;
    // 若加密货币 WebSocket 过去 4 秒刚推过实时成交，跳过重复 REST 请求；断流则自动接管兜底
    if(!force && now-(wsLastTick.get(k)||0)<4000)return;
    seen.add(k);
    items.push({source:a.source,symbol:a.symbol});
    assetByKey.set(k,a);
  };
  for(const al of (workspace.alerts||[]))if(!al.triggered&&!al.paused)add({source:al.source,symbol:al.symbol});
  if(view)add(view);
  for(const inst of multiGridInstances)add(inst.pane);
  for(const a of watchAndPositionAssets())add(a);
  for(const a of window.hubExtraAssets?.()||[])add(a);
  for(const a of paperAssets)add(a);
  if(!items.length)return;

  const request={};
  liveBatchBusy=request;
  try{
    const res=await backendCall({op:'batch_quotes',items,cryptoChangeMode:getCryptoChangeMode()});
    if(liveBatchBusy!==request)return;
    const received=Date.now();
    const fresh=at=>Number.isSafeInteger(at)&&at<=received&&received-at<=15000;
    if(res?.fxRates && typeof res.fxRates==='object'){
      for(const [k,v] of Object.entries(res.fxRates)){if(Number.isFinite(Number(v))&&Number(v)>0)liveFxRates[k]=Number(v);}
    }
    const quotes=res?.quotes;
    if(!quotes || typeof quotes!=='object')return;
    let updated=0;
    for(const [k,q] of Object.entries(quotes)){
      const asset=assetByKey.get(k);
      if(!asset || !markets[asset.source] || !Number.isFinite(q?.price) ||
         !fresh(q.observedAt) || wsLastTick.get(k)>=now)continue;
      // A dated market print and a local observation are different clocks.
      // Keep delayed/indicative stock data visible without acting on it.
      const dated=Object.hasOwn(q,'exchangeAt');
      const actionable=!dated || fresh(q.exchangeAt);
      const at=dated&&actionable?Math.min(q.observedAt,q.exchangeAt):q.observedAt;
      if((!actionable && !q.printType) || at<=(wsLastTick.get(k)||0))continue;
      applyLiveTick(k,asset,q.price,q.prev,q.pct,false,q.name||'',q,at,actionable);
      updated++;
    }
    if(updated)scheduleMenuBarSync();
  }catch{}
  finally{if(liveBatchBusy===request)liveBatchBusy=null;}
}
window.addEventListener('klync-sleep',()=>{
  quotesSleeping=true;
  window.moveAlerts?.stop();
  invalidateLiveQuotes();
  closeWatchStreams();
});
function restartLiveQuotes(){
  if(!workspace || quotesSleeping)return;
  invalidateLiveQuotes();
  syncWatchStreams();
  pollLiveBatchQuotes(true);
}
window.addEventListener('klync-wake',()=>{
  quotesSleeping=false;
  restartLiveQuotes();
});
if(!window.klyncDesktop)window.addEventListener('online',restartLiveQuotes);
window.addEventListener('pagehide',()=>{closeWatchStreams();window.moveAlerts?.stop();});
function activeQuote(asset,bar){
  if(!workspace||replayState?.active)return;
  const id=assetKey(asset), old=quoteBook.get(id)||{};
  if(isFavorite(asset) && !old.session && !freshAshareSnapshot(old)){
    const spark=Array.isArray(old.spark)&&old.spark.length?[...old.spark.slice(0,-1),bar.close]:old.spark;
    quoteBook.set(id,{...old,price:bar.close,change:old.prev?(bar.close/old.prev-1)*100:null,provider:'',exchangeAt:undefined,displayOnly:false,alertReference:undefined,liveAt:Date.now(),ts:bar.timestamp,spark});
    for(const node of $('watch-rows').querySelectorAll('[data-quote]'))if(node.dataset.quote===id)paintQuote(node,asset);
    scheduleMenuBarSync();
  }
  updatePriceChange();
  if(view && currentKey()===assetKey(asset) && workspace?.positions?.[currentKey()]?.qty>0)renderAlertLines();
}

/* ============ Spotlight 全市场标的快速搜索弹窗（⌘K / 点击顶栏标的胶囊，TradingView 风格多市场候选联想 + 键盘导航） ============ */
function openSymbolSearch(initialMarket, accepts=null, onPick=null, pickerTitle='选择总览标的'){
  const body=openPanel(onPick?pickerTitle:accepts?'选择模拟交易标的':'切换标的与市场');
  mountSymbolSearch(body,{initialMarket,accepts,onPick});
}
function openWatchSearch(groupId){
  if(!Object.keys(markets).length){settingsPanel('sources');return;}
  const watchGroup=typeof groupId==='string'?groupId:workspace.activeGroup;
  mountSymbolSearch(openPanel('添加自选'),{watchMode:true,watchGroup});
}
function mountSymbolSearch(body,{initialMarket,accepts,onPick,quickAssets,quickGroups,watchMode=false,watchGroup}){
  let activeMarket=typeof initialMarket==='string' && markets[initialMarket]?initialMarket:'all', remoteHits=[], searchTimer=null, searchSeq=0, selectedIdx=0;
  const watchKeys=quickAssets?new Set(workspace.watch.map(assetKey)):null;
  const search=element('input');
  search.type='search';
  search.autocomplete='off';search.spellcheck=false;
  search.placeholder=quickGroups?'搜索代码、名称或拼音首字母':'输入标的名称或代码';
  if(accepts&&initialMarket==='ashare')search.placeholder='输入沪深个股名称或六位股票代码';
  if(accepts&&initialMarket==='hkstock')search.placeholder='输入港股名称或股票代码';
  search.setAttribute('aria-label','搜索全市场标的代码或名称');
  body.append(search);

  const tabs=element('div',undefined,'search-tabs');
  tabs.addEventListener('wheel',e=>{
    if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){tabs.scrollLeft+=e.deltaY;e.preventDefault();}
  },{passive:false});
  const tabDefs=accepts?[[initialMarket,venueShort[initialMarket]]]:[...Object.keys(quickGroups||{}).map(k=>[k,k]),['all','全部市场'],
    ...Object.entries(venueShort).filter(([id])=>markets[id])];
  if(quickGroups)activeMarket=quickGroups.最近.length<=1&&quickGroups.自选.length?'自选':'最近';
  const quickGroup=()=>quickGroups?.[activeMarket];
  const list=element('div',undefined,'search-list');
  const status=element('div',undefined,'search-status');status.setAttribute('role','status');
  const group=watchMode && findWatchGroup(watchGroup);
  const destination=group?'加入「'+group.name+'」':watchGroup==='loose'?'加入未分组':'按市场归组';
  const hint=watchMode?'点击标的或星标'+destination+'，点箭头可多选分组。':'';
  status.hidden=!hint;status.textContent=hint;
  body.append(tabs,list,status);

  let ranking=null;
  const showRanking=()=>!search.value.trim()&&['ashare','hkstock'].includes(activeMarket);
  const hasCJK=s=>/[\u4e00-\u9fa5]/.test(s);

  function buildLocalCandidates(){
    const seen=new Set(), rows=[];
    const push=(source,symbol,isWatch,extraName='')=>{
      const k=source+':'+symbol;
      if(seen.has(k))return;
      seen.add(k);
      const alias=extraName||searchAliases[symbol]||'';
      rows.push({source,symbol,isWatch,alias});
    };
    const query=search.value.trim();
    for(const w of quickGroup()||quickAssets||workspace.watch)push(w.source,w.symbol,true,w.name||'');
    if(quickGroup())return rows;
    for(const [source,info] of Object.entries(markets)){
      for(const symbol of info.tickers||[]){
        // Older configurations may still contain a curated list. Keep user watchlists intact.
        if(!query&&nameFirstMarket(source)&&/^(?:SH|SZ|HK)?\d{5,6}$/.test(symbol))continue;
        push(source,symbol,false);
      }
    }
    // Offline aliases only apply to an explicit name or code, never to an empty query.
    if(query){
      for(const [source,names] of Object.entries(stockNames)){
        if(!markets[source])continue;
        const code=normalizeSymbolInput(source,query);
        for(const [symbol,alias] of Object.entries(names)){
          if(symbol===code||alias.includes(query)||(quickGroups&&alertInitialsMatch(alias,query)))push(source,symbol,false,alias);
        }
      }
    }
    return rows;
  }

  function rememberName(item){
    if(item.isDirect||!item.name||item.name===item.symbol)return;
    if(['ashare','hkstock'].includes(item.source)&&/^\d{5,6}$/.test(item.symbol)){
      stockNames[item.source][item.symbol]=item.name;
      searchAliases[item.symbol]=item.name;
    }else if(!searchAliases[item.symbol])searchAliases[item.symbol]=item.name;
  }

  function pickCandidate(item){
    if(!search.isConnected || !$('panel').open)return;
    clearTimeout(searchTimer);
    ++searchSeq;
    rememberName(item);
    if(onPick){onPick(item);return;}
    closePanel();
    switchTo({source:item.source,symbol:item.symbol});
  }

  function syncSelection(){
    const items=[...list.querySelectorAll('.search-row')];
    if(!items.length){selectedIdx=showRanking()?-1:0;return;}
    selectedIdx=Math.max(0,Math.min(selectedIdx,items.length-1));
    items.forEach((el,i)=>el.classList.toggle('is-selected',i===selectedIdx));
    items[selectedIdx]?.scrollIntoView?.({block:'nearest'});
  }

  function renderTabs(){
    const prevScroll=tabs.scrollLeft;
    tabs.replaceChildren();
    let activeBtn=null;
    for(const [key,label] of tabDefs){
      const b=button(label,()=>{
        activeMarket=key;selectedIdx=0;
        if(quickGroup())search.value='';
        renderTabs();triggerRemoteSearch();renderList(Boolean(search.value.trim()));
        if(quickGroups)search.focus({preventScroll:true});
      },'search-tab');
      const pressed=activeMarket===key;
      b.setAttribute('aria-pressed',String(pressed));
      if(pressed)activeBtn=b;
      tabs.append(b);
    }
    tabs.scrollLeft=prevScroll;
    activeBtn?.scrollIntoView?.({inline:'nearest',block:'nearest'});
  }

  function appendCandidateRow(item, idx){
    const rowEl=document.createElement('div');
    rowEl.className='search-row'+(idx===selectedIdx?' is-selected':'');
    rowEl.setAttribute('role','option');
    rowEl.onmousemove=()=>{
      if(selectedIdx===idx)return;
      selectedIdx=idx;
      for(const el of list.querySelectorAll('.search-row'))el.classList.toggle('is-selected',el===rowEl);
    };
    rowEl.onclick=()=>pickCandidate(item);

    const nameFirst=!item.isDirect&&nameFirstMarket(item.source)&&item.name&&item.name!==item.symbol;
    const primaryTxt=nameFirst?(/^\d+$/.test(item.symbol)?item.name:item.name.split(/\s+/)[0]):item.symbol;
    const secondaryTxt=nameFirst?item.symbol:(item.name||'');
    const left=element('span',undefined,'search-item-left'+(nameFirst?' name-first':''));
    if(showRanking())left.append(element('span',String(idx+1).padStart(2,'0'),'search-rank'));
    left.append(element('span',primaryTxt,'search-item-sym'));
    if(secondaryTxt)left.append(element('span',secondaryTxt,'search-item-meta'));

    const right=element('span',undefined,'search-item-right');
    if(watchKeys?.has(assetKey(item)))right.append(element('span','自选','search-item-meta'));
    right.append(element('span',item.exchange||venueNames[item.source]||item.source,'search-item-badge'));
    if(!onPick&&!accepts){
      const asset={source:item.source,symbol:item.symbol,name:item.isDirect?'':item.name||''};
      const controls=element('span',undefined,'favorite-actions');
      const star=button('',e=>{e.stopPropagation();act('toggle');},'search-item-star');
      const arrow=button('',e=>{e.stopPropagation();act('groups');},'favorite-groups');
      arrow.title='选择自选分组';arrow.setAttribute('aria-label','选择 '+item.symbol+' 的自选分组');
      arrow.setAttribute('aria-haspopup','menu');arrow.setAttribute('aria-expanded','false');
      function sync(){
        const saved=isFavorite(asset);
        star.textContent=saved?'★':'☆';
        star.classList.toggle('is-fav',saved);
        star.title=saved?'移出自选':'加入自选';
        star.setAttribute('aria-label',star.title+' · '+item.symbol);
        star.setAttribute('aria-pressed',String(saved));
      }
      let verified=!item.isDirect;
      async function act(kind){
        if(star.disabled||!rowEl.isConnected||!$('panel').open)return;
        if(!verified&&!isFavorite(asset)){
          star.disabled=arrow.disabled=true;
          status.hidden=false;status.textContent='正在核对 '+item.symbol+'…';
          try{
            await history({...asset,period:'1d',abort:new AbortController()},{refresh:'1'});
            verified=true;
          }catch(error){
            if(rowEl.isConnected)status.textContent='无法添加 '+item.symbol+' · '+error.message;
            return;
          }finally{star.disabled=arrow.disabled=false;}
          if(!rowEl.isConnected||!$('panel').open)return;
          status.textContent=hint;status.hidden=!hint;
        }
        rememberName(item);
        if(kind==='groups'||(kind==='add'&&isFavorite(asset))){
          openFavoriteGroups(arrow,asset,sync);return;
        }
        closeContextMenu();
        changeFavorite(asset,watchGroup);
        sync();
        if(watchMode){
          const groups=workspace.watchGroups.filter(g=>g.members.includes(assetKey(asset))).map(g=>g.name);
          status.textContent=item.symbol+(isFavorite(asset)?' 已加入「'+(groups.join('、')||'未分组')+'」':' 已移出自选');
          search.focus({preventScroll:true});search.select();
        }
      }
      if(watchMode)rowEl.onclick=e=>{e.stopPropagation();act('add');};
      sync();controls.append(star,arrow);right.append(controls);
    }
    rowEl.append(left,right);
    list.append(rowEl);
  }

  function renderList(loadingRemote=false){
    if(watchMenuAnchor&&list.contains(watchMenuAnchor))closeContextMenu();
    status.hidden=!hint;status.textContent=hint;
    list.replaceChildren();
    list.scrollTop=0;
    const rawQ=search.value.trim();
    const q=rawQ.toLowerCase();
    const flatQ=q.replace(/[\/.\-]/g,'');

    const local=showRanking()?[]:buildLocalCandidates().filter(item=>{
      if(!quickGroup()&&activeMarket!=='all' && item.source!==activeMarket)return false;
      if(!q)return true;
      const flat=item.symbol.replace(/[\/.\-]/g,'');
      if(quickGroups){
        const fields=[item.symbol,flat,item.alias,searchAliases[item.symbol],venueNames[item.source],venueShort[item.source],item.source].join(' ').toLowerCase();
        return q.split(/\s+/).every(part=>{
          const code=part.replace(/[\/.\-]/g,'');
          return fields.includes(part)||(code&&flat.toLowerCase().includes(code))||alertInitialsMatch(item.alias,part);
        });
      }
      return (item.symbol+' '+flat+' '+item.alias+' '+(venueNames[item.source]||'')+' '+item.source).toLowerCase().includes(q)
        || (flatQ.length>=2 && flat.toLowerCase().includes(flatQ));
    });

    const combined=[], seenKeys=new Set();
    const pushItem=it=>{
      if(!markets[it.source])return;
      if(accepts){
        it={...it,symbol:normalizeSymbolInput(it.source,it.symbol)};
        if(!accepts(it))return;
      }
      if(!quickGroup()&&activeMarket!=='all' && it.source!==activeMarket)return;
      const k=it.source+':'+it.symbol;
      if(seenKeys.has(k))return;
      seenKeys.add(k);
      combined.push(it);
    };

    // 1. 有搜索词时：优先展示已自选匹配 + 全市场实时联机候选（加密/美股/A股/港股/外汇/贵金属）
    if(q){
      for(const item of local){
        if(item.isWatch)pushItem({source:item.source,symbol:item.symbol,name:item.alias,exchange:venueNames[item.source]});
      }
      for(const hit of remoteHits){
        pushItem({source:hit.source,symbol:hit.symbol,name:hit.name||'',exchange:hit.exchange||venueNames[hit.source]});
      }
      for(const item of local){
        pushItem({source:item.source,symbol:item.symbol,name:item.alias,exchange:venueNames[item.source]});
      }
      const exact=it=>it.symbol.replace(/[\/.\-]/g,'').toLowerCase()===flatQ;
      combined.sort((a,b)=>Number(exact(b))-Number(exact(a)));
      // 仅在远程联想完成后、无完全匹配且非纯中文时，在最底部补一条直接加载兜底入口
      if(!loadingRemote && !hasCJK(rawQ)){
        let targetSource=activeMarket==='all'?(view?.source||'binance'):activeMarket;
        if(activeMarket==='all'){
          if(markets.ashare&&/^\d{6}$/.test(rawQ))targetSource='ashare';
          else if(markets.hkstock&&/^\d{5}$/.test(rawQ))targetSource='hkstock';
          else if(targetSource==='ashare')targetSource='binance';
        }
        const cleanSym=normalizeSymbolInput(targetSource,rawQ);
        if(markets[targetSource] && cleanSym && !seenKeys.has(targetSource+':'+cleanSym) && (!accepts||accepts({source:targetSource,symbol:cleanSym}))){
          combined.push({
            source:targetSource,symbol:cleanSym,
            name:'手动直达代码',exchange:(venueNames[targetSource]||targetSource)+' · 回车',isDirect:true
          });
        }
      }
    }else if(showRanking()){
      for(const item of ranking?.items||[])pushItem(item);
      const header=element('div',undefined,'search-rank-header');
      header.append(element('span','总市值降序'));
      if(combined.length){
        const at=new Date(ranking.fetchedAt);
        const when=Number.isFinite(at.getTime())?at.toLocaleString('zh-CN',{
          month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false
        })+' 获取':'';
        header.append(element('span',[ranking.provider,ranking.stale?'缓存':'',when].filter(Boolean).join(' · ')));
      }
      list.append(header);
      if(!combined.length){
        const msg=element('div',ranking?'市值榜暂不可用，仍可输入名称或代码搜索。':'正在获取市值榜…','hint search-loading-hint');
        msg.setAttribute('role','status');
        if(ranking)msg.append(button('重试',()=>{triggerRemoteSearch();renderList();},'search-retry'));
        list.append(msg);
        return;
      }
    }else{
      for(const item of local){
        pushItem({source:item.source,symbol:item.symbol,name:item.alias,exchange:venueNames[item.source]});
      }
    }

    if(selectedIdx>=combined.length)selectedIdx=showRanking()?-1:0;
    combined.forEach((it,i)=>appendCandidateRow(it,i));

    if(loadingRemote && q){
      list.append(element('p','正在联想全市场候选标的…','hint search-loading-hint'));
    }else if(!combined.length){
      const empty=quickGroup()?'暂无'+activeMarket+'标的，可直接搜索。':'未匹配到标的，请尝试其他名称或代码。';
      list.append(element('p',accepts?'未匹配到可模拟交易的标的，请输入其他名称或代码。':empty,'hint'));
    }
  }

  function currentSearch(seq){
    return seq===searchSeq && search.isConnected && $('panel').open;
  }
  async function queryRemote(seq){
    if(!currentSearch(seq))return;
    let res;
    try{res=await backendCall({op:'search_symbols',q:search.value.trim(),market:activeMarket});}catch{}
    if(!currentSearch(seq))return;
    remoteHits=Array.isArray(res?.items)?res.items:[];
    selectedIdx=0;
    // When an asynchronous match arrives, keep the group picker on its row.
    if(watchMenuAnchor && list.contains(watchMenuAnchor)){
      watchMenuAnchor.addEventListener('groupmenuclose',()=>queueMicrotask(()=>{
        if(currentSearch(seq)&&!watchMenuAnchor)renderList();
      }),{once:true});
    }else renderList(false);
  }
  async function loadRanking(seq,market){
    let res;
    try{res=await backendCall({op:'stock_ranking',market});}catch{}
    if(!currentSearch(seq)||market!==activeMarket||!showRanking())return;
    ranking=Array.isArray(res?.items)?res:{items:[]};
    // Keep names available for explicit searches even when the lookup service goes offline.
    for(const item of ranking.items)if(item.source===market)rememberName(item);
    renderList();
  }
  function triggerRemoteSearch(){
    clearTimeout(searchTimer);
    remoteHits=[];
    ranking=null;
    const seq=++searchSeq;
    if(showRanking()){
      selectedIdx=-1;
      void loadRanking(seq,activeMarket);
    }else if(search.value.trim())searchTimer=setTimeout(()=>queryRemote(seq),110);
  }

  search.oninput=()=>{
    if(quickGroup()&&search.value.trim()){activeMarket='all';renderTabs();}
    selectedIdx=0;triggerRemoteSearch();renderList(Boolean(search.value.trim()));
  };
  search.onkeydown=async e=>{
    if(isIMEEvent(e))return;
    if(e.key==='ArrowDown'){
      e.preventDefault();
      selectedIdx++;
      syncSelection();
      return;
    }
    if(e.key==='ArrowUp'){
      e.preventDefault();
      selectedIdx--;
      syncSelection();
      return;
    }
    if(e.key==='Enter'){
      e.preventDefault();
      const rows=[...list.querySelectorAll('.search-row')];
      if(rows[selectedIdx]){rows[selectedIdx].click();return;}
      if(showRanking())return;
      if(rows[0]){rows[0].click();return;}
      const rawQ=search.value.trim();
      if(!rawQ)return;
      clearTimeout(searchTimer);
      const seq=++searchSeq;
      await queryRemote(seq);
      if(!currentSearch(seq))return;
      const first=list.querySelector('.search-row');
      if(first)first.click();
      else notify('未找到名为「'+rawQ+'」的标的');
    }
  };
  renderTabs();
  triggerRemoteSearch();
  renderList();
  return search;
}

/* ============ TradingView 画线系统（左侧飞出菜单 + 浮动属性条 + 全局控制） ============ */
// Earlier v1 archives may include an opaque or partial drawing. Keep it in
// storage and undo history without passing an undefined id/pen to KLineChart.
function drawingRecords(){
  const records=workspace.drawings[currentKey()];
  return Array.isArray(records)?records:[];
}
function editableDrawing(item){
  if(!item||typeof item.id!=='string'||!item.id||typeof item.name!=='string'||
     !Object.hasOwn(drawNames,item.name)||!Array.isArray(item.points))return false;
  const needed=['priceChannelLine','parallelStraightLine'].includes(item.name)?3:
    ['segment','rayLine','straightLine','horizontalSegment','verticalSegment','fibonacciLine'].includes(item.name)?2:1;
  return item.points.length>=needed&&item.points.every(p=>p&&
    (Number.isFinite(p.value)||Number.isFinite(p.timestamp)||Number.isFinite(p.dataIndex)));
}
function drawingList(){
  return drawingRecords().filter(editableDrawing).map(item=>
    item.pen && typeof item.pen==='object' ? item : {...item,pen:{...workspace.pen}});
}
function closeFlyout(){
  const box=$('flyout');
  if(!box)return;
  box.hidden=true;
  box.classList.remove('period-flyout','drawing-clear-flyout');
  if(flyoutKey==='layout-preview')box.removeAttribute('inert');
  if(flyoutKey==='clear-drawings'||flyoutKey==='rail-label'){
    box.setAttribute('role','menu');
    box.removeAttribute('aria-labelledby');
  }
  box.replaceChildren();
  flyoutKey=null;
  for(const b of document.querySelectorAll('[aria-expanded=true]:not(.tree-branch,#paper-btn,#guide-help)'))b.setAttribute('aria-expanded','false');
}

/* ============ 图表周期快捷栏与收藏下拉面板 ============ */
const PERIOD_GROUPS=[
  {title:'分', items:[['1m','1分'],['3m','3分'],['5m','5分'],['15m','15分'],['30m','30分']]},
  {title:'小时', items:[['1h','1小时'],['2h','2小时'],['4h','4小时'],['6h','6小时'],['8h','8小时'],['12h','12小时']]},
  {title:'天 · 周 · 月', items:[['1d','1天'],['3d','3天'],['1w','1周'],['1M','1月'],['3M','3月'],['12M','12个月']]}
];
const ALL_PERIOD_ORDER=PERIOD_GROUPS.flatMap(g=>g.items.map(x=>x[0]));
function getFavoritePeriods(){
  const fav=Array.isArray(workspace?.favoritePeriods)&&workspace.favoritePeriods.length
    ? workspace.favoritePeriods.filter(k=>periods[k])
    : ['5m','15m','1h','4h','1d','1w'];
  return ALL_PERIOD_ORDER.filter(k=>fav.includes(k));
}
function renderPeriodBar(srcKey){
  const el=$('periods');
  if(!el)return;
  const sKey=srcKey||(markets[$('source').value]?$('source').value:Object.keys(markets)[0]);
  const allowed=ALL_PERIOD_ORDER.filter(k=>periodAllowed(sKey,k));
  const favs=getFavoritePeriods().filter(k=>allowed.includes(k));
  const shown=favs.length?[...favs]:allowed.slice(0,6);
  if(period && allowed.includes(period) && !shown.includes(period))shown.push(period);
  el.replaceChildren();
  for(const key of shown){
    const p=periods[key];
    if(!p)continue;
    const btn=document.createElement('button');
    btn.type='button';
    btn.textContent=p[2];
    btn.title=periodTitles[key]||p[2];
    btn.setAttribute('aria-pressed',String(key===period));
    btn.onclick=()=>{period=key;renderPeriodBar(sKey);show();};
    el.append(btn);
  }
  const moreBtn=document.createElement('button');
  moreBtn.type='button';
  moreBtn.className='period-more-btn';
  moreBtn.textContent='▾';
  moreBtn.title='更多周期（支持 ★ 收藏置顶）';
  moreBtn.setAttribute('aria-label','选择周期，当前'+(periodTitles[period]||period));
  moreBtn.setAttribute('aria-haspopup','menu');
  moreBtn.setAttribute('aria-expanded',String(flyoutKey==='period'));
  moreBtn.onclick=e=>{e.stopPropagation();openPeriodFlyout(moreBtn,sKey);};
  el.append(moreBtn);
}
window.renderPeriodBar=renderPeriodBar;

function openPeriodFlyout(anchor, srcKey){
  if(flyoutKey==='period'){closeFlyout();return;}
  closeFlyout();
  const sKey=srcKey||(markets[$('source').value]?$('source').value:Object.keys(markets)[0]);
  const box=$('flyout');
  box.classList.add('period-flyout');
  const head=element('div',undefined,'pf-head');
  head.append(element('span','图表周期','pf-title'),element('span','点 ★ 固定到顶栏','pf-hint'));
  const searchIn=element('input',undefined,'pf-search');
  searchIn.type='search';
  const examples=['15m','8h','12M','1d','1w','1M'].filter(k=>periodAllowed(sKey,k)).slice(0,3);
  searchIn.placeholder=examples.length?'搜索周期，如 '+examples.join('、')+'…':'搜索周期';
  const gridWrap=element('div',undefined,'pf-body');
  const focusTrigger=()=>$('periods').querySelector('.period-more-btn')?.focus();
  const handlePeriodKey=e=>{
    if(isIMEEvent(e))return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();closeFlyout();focusTrigger();
    }else if(e.target===searchIn && e.key==='Enter'){
      e.preventDefault();
      // 分钟与月份只差大小写，优先选择精确匹配的 1m 或 1M。
      const options=[...gridWrap.querySelectorAll('.pf-opt')];
      const exact=options.find(option=>option.dataset.period===searchIn.value.trim());
      (exact||options[0])?.click();
    }else if(e.target.classList.contains('pf-opt') && (e.key==='Enter'||e.key===' ')){
      e.preventDefault();e.stopPropagation();e.target.click();
    }
  };
  searchIn.onkeydown=gridWrap.onkeydown=handlePeriodKey;

  const paintGrid=()=>{
    const q=searchIn.value.replace(/\s+/g,'').toLowerCase();
    const favSet=new Set(getFavoritePeriods());
    gridWrap.replaceChildren();
    let totalShown=0;
    for(const grp of PERIOD_GROUPS){
      const matched=grp.items.filter(([k,lbl])=>{
        if(!periodAllowed(sKey,k))return false;
        if(!q)return true;
        const labels=[k,lbl,periodTitles[k],periods[k]?.[2]];
        if(k==='12M')labels.push('1Y','1年','12月');
        return labels.some(s=>s?.replace(/\s+/g,'').toLowerCase().includes(q));
      });
      if(!matched.length)continue;
      totalShown+=matched.length;
      gridWrap.append(element('div',grp.title,'pf-sec'));
      const grid=element('div',undefined,'pf-grid');
      for(const [k,lbl] of matched){
        const isCur=k===period;
        const isFav=favSet.has(k);
        const cell=document.createElement('div');
        cell.className='pf-opt'+(isCur?' is-active':'')+(isFav?' is-fav':'');
        cell.setAttribute('role','menuitemradio');
        cell.dataset.period=k;
        cell.tabIndex=0;
        cell.setAttribute('aria-checked',String(isCur));
        cell.title=periodTitles[k]||lbl;
        cell.onclick=()=>{
          period=k;
          closeFlyout();
          renderPeriodBar(sKey);
          show();
          focusTrigger();
        };
        cell.append(element('span',lbl,'pf-opt-lbl'));
        const star=document.createElement('button');
        star.type='button';
        star.className='pf-star';
        star.textContent=isFav?'★':'☆';
        star.title=isFav?'取消顶部快捷固定':'固定到顶部周期栏';
        star.setAttribute('aria-label',star.title+' '+lbl);
        star.setAttribute('aria-pressed',String(isFav));
        star.onclick=e=>{
          e.stopPropagation();
          const curFav=new Set(getFavoritePeriods());
          if(curFav.has(k))curFav.delete(k);
          else curFav.add(k);
          workspace.favoritePeriods=ALL_PERIOD_ORDER.filter(x=>curFav.has(x));
          saveWorkspace();
          renderPeriodBar(sKey);
          // 保持展开指示态
          const mb=$('periods')?.querySelector('.period-more-btn');
          if(mb)mb.setAttribute('aria-expanded','true');
          paintGrid();
        };
        cell.append(star);
        grid.append(cell);
      }
      gridWrap.append(grid);
    }
    if(!totalShown)gridWrap.append(element('p','当前市场无匹配周期','pf-empty'));
  };
  searchIn.oninput=paintGrid;
  searchIn.onclick=e=>e.stopPropagation();
  box.append(head,searchIn,gridWrap);
  paintGrid();
  flyoutKey='period';
  anchor.setAttribute('aria-expanded','true');
  positionFlyout(anchor,'bottom');
  setTimeout(()=>{try{searchIn.focus();}catch{}},20);
}

function positionFlyout(anchor, side='right'){
  const box=$('flyout');
  const rect=anchor.getBoundingClientRect?.()||{top:48,bottom:76,left:46,right:46};
  box.hidden=false;
  const vw=window.innerWidth||1080, vh=window.innerHeight||710;
  const bw=box.offsetWidth||220, bh=box.offsetHeight||200;
  const right=side==='right'||side==='right-center';
  let left=right?rect.right+6:rect.left;
  let top=right?rect.top:(side==='top'?rect.top-bh-6:rect.bottom+6);
  if(side==='right-center')top+=(rect.bottom-rect.top-bh)/2;
  if(left+bw>vw-8)left=Math.max(8,vw-bw-8);
  if(top+bh>vh-32)top=Math.max(8,vh-bh-32);
  if(top<8)top=8;
  box.style.left=left+'px';
  box.style.top=top+'px';
}

function openRailFlyout(groupKey, anchor){
  if(flyoutKey==='rail:'+groupKey){closeFlyout();return;}
  closeFlyout();
  const group=drawGroups[groupKey];
  if(!group||!toolsReady)return;
  const supported=klinecharts.getSupportedOverlays();
  const box=$('flyout');
  box.append(element('div',group.title,'flyout-title'));
  for(const name of group.items){
    if(!supported.includes(name))continue;
    const item=button('',()=>{
      railMemory[groupKey]=name;
      syncRailIcons();
      closeFlyout();
      chooseDrawing(name);
    },'flyout-item');
    item.setAttribute('role','menuitemradio');
    item.setAttribute('aria-checked',String(drawing?.name===name || railMemory[groupKey]===name));
    item.append(drawIconSvg(name,16),element('span',drawNames[name]),element('span',drawPointsHint[name]||'','flyout-meta'));
    box.append(item);
  }
  flyoutKey='rail:'+groupKey;
  anchor.setAttribute('aria-expanded','true');
  positionFlyout(anchor,'right');
}

function openCandleFlyout(anchor){
  if(flyoutKey==='candle'){closeFlyout();return;}
  closeFlyout();
  const box=$('flyout');
  box.append(element('div','K 线样式','flyout-title'));
  for(const [key,label] of Object.entries(candleTypes)){
    const item=button(label,()=>{
      workspace.appearance.candle=key;
      applyAppearance();saveWorkspace();closeFlyout();
    },'flyout-item');
    item.setAttribute('role','menuitemradio');
    item.setAttribute('aria-checked',String(workspace.appearance.candle===key));
    box.append(item);
  }
  flyoutKey='candle';
  anchor.setAttribute('aria-expanded','true');
  positionFlyout(anchor,'bottom');
}

function themeKey(){
  return (workspace.themeWorkshop&&KlyncThemes.appliedKey(workspace.themeWorkshop,'palette'))||workspace.appearance.theme;
}
function activeThemeMeta(){
  const base=getThemeMeta(workspace.appearance.theme);
  const look=workspace.themeWorkshop?.active.look;
  if(!look)return base;
  const v=KlyncThemes.resolve(look,workspace.themeWorkshop.active),c=v.colors;
  const custom=Object.keys(look.colors).length;
  return {...base,design:v,...(custom?{grid:c.grid,axis:c.axis,text:c.muted,cross:c.crosshair,
    crossBg:c.crosshairLabel,crossText:KlyncThemes.inkOn(c.crosshairLabel),area:c.accent,
    areaTop:c.accent+'36',areaBot:c.accent+'04',exportBg:c.background}:{})};
}
function changePalette(key,after){
  if(window.KlyncWorkshop)return KlyncWorkshop.choose(key,after);
  workspace.appearance.theme=key;
  applyAppearance(true);saveWorkspace();after?.();
}
function currentThemeChoices(){
  const dark=getThemeMeta(workspace.appearance.theme).isDark;
  const current=themeKey();
  const choices=Object.entries(themeOptions).filter(([key])=>
    getThemeMeta(key).isDark===dark&&(Object.hasOwn(defaultThemeOptions,key)||key===current));
  const items=workspace.themeWorkshop?.items||[];
  const palettes=new Set(items.filter(x=>x.theme.kind==='palette').map(x=>x.theme.name));
  for(const {id,theme} of items){
    if(getThemeMeta(theme.base).isDark!==dark)continue;
    const suffix=!theme.kind&&palettes.has(theme.name)?' · 主题':'';
    choices.push([id,theme.name+suffix]);
  }
  return choices;
}

// The trails live only inside the switch, centred on its fixed sun.
function eclipseTrails(track,dark){
  track.querySelector('canvas')?.remove();
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  if(reduced?.matches||document.documentElement.matches('[data-design~=transition-none]'))return;
  const canvas=element('canvas');
  canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  track.append(canvas);
  ctx.translate(256,256);
  ctx.lineCap='round';
  const start=performance.now()+(dark?175:0);
  const colors=['#fffdea','#ffde9c','#ffac78','#f798a0','#a9baff','#dbe9ff'];
  const sparks=Array.from({length:360},()=>({
    angle:Math.random()*2*Math.PI,travel:52+Math.random()*178,
    delay:Math.random()*.26,size:Math.random()
  }));
  function draw(now){
    if(reduced?.matches||!canvas.isConnected||canvas.closest('[hidden],dialog:not([open])'))return canvas.remove();
    const t=(now-start)/670;
    if(t>=1)return canvas.remove();
    requestAnimationFrame(draw);
    if(t<0)return;
    ctx.clearRect(-256,-256,512,512);
    // Stagger the arcs so a tight gold ring opens out into scattered starlight.
    for(const spark of sparks){
      const p=(t-spark.delay)/.74;
      if(p<0||p>1)continue;
      const distance=dark?p:1-p;
      const r=36+spark.travel*distance;
      const angle=spark.angle+(dark?1:-1)*p*3.5-r*.014;
      ctx.globalAlpha=Math.min(1,p*7)*(1-p*p)*(.45+spark.size*.55);
      ctx.strokeStyle=colors[Math.floor(distance*4+spark.size*2)];
      ctx.lineWidth=.6+spark.size*.95;
      ctx.beginPath();
      ctx.arc(0,0,r,angle,angle+(.05+.21*spark.size)*(1-distance*.8));
      ctx.stroke();
    }
  }
  requestAnimationFrame(draw);
}

function themeModeSwitch(inMenu,change){
  const control=element('button',undefined,'theme-mode');
  control.type='button';
  control.setAttribute('role',inMenu?'menuitemcheckbox':'switch');
  control.setAttribute('aria-label','深色模式');
  control.setAttribute('aria-checked',String(getThemeMeta(workspace.appearance.theme).isDark));
  const light=element('span','浅色'),dark=element('span','深色');
  let track;
  if(inMenu){
    const sky=element('span',undefined,'theme-sky');
    sky.setAttribute('aria-hidden','true');
    track=element('span',undefined,'theme-orbit');
    track.append(element('span',undefined,'theme-sun'),element('span',undefined,'theme-moon'));
    sky.append(track);
    control.append(light,sky,dark);
  }else{
    light.prepend(panelIcon('sun'));
    dark.prepend(panelIcon('moon'));
    control.append(light,dark);
  }
  function choose(isDark){
    if(window.KlyncWorkshop?.pending||isDark===getThemeMeta(workspace.appearance.theme).isDark)return;
    control.setAttribute('aria-checked',String(isDark));
    change(isDark?'black':'light');
    if(track)eclipseTrails(track,isDark);
  }
  control.onclick=e=>{
    if(dark.contains(e.target))choose(true);
    else if(light.contains(e.target))choose(false);
    else choose(!getThemeMeta(workspace.appearance.theme).isDark);
  };
  control.onkeydown=e=>{
    if(isIMEEvent(e)||e.altKey||e.ctrlKey||e.metaKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();choose(e.key==='ArrowRight');
  };
  return control;
}

function openThemeFlyout(anchor){
  if(flyoutKey==='theme'){closeFlyout();return;}
  closeFlyout();
  const box=$('flyout'),picker=element('div',undefined,'theme-picker');
  const list=element('div',undefined,'theme-choices');
  list.setAttribute('role','group');
  list.setAttribute('aria-label','界面主题');
  function renderChoices(){
    list.replaceChildren();
    for(const [key,label] of currentThemeChoices()){
      const custom=workspace.themeWorkshop?.items.find(x=>x.id===key);
      const design=custom&&KlyncThemes.resolve(custom.theme,custom);
      const meta=custom?{swBg:design.colors.panel,swAc:design.panelInk.accent}:getThemeMeta(key);
      const item=button('',()=>{
        if(key!==themeKey()||custom)changePalette(key);
        closeFlyout();anchor.focus({preventScroll:true});
      },'flyout-item');
      item.setAttribute('role','menuitemradio');
      item.setAttribute('aria-checked',String(themeKey()===key));
      const sw=element('span',undefined,'theme-swatch');
      sw.style.setProperty('--tsw',meta.swBg);
      sw.style.setProperty('--tsw-ac',meta.swAc);
      item.append(sw,element('span',label));
      if(key===themeKey())item.append(panelIcon('check'));
      list.append(item);
    }
  }
  const toggle=themeModeSwitch(true,key=>changePalette(key));
  picker.append(toggle,list);
  if(window.KlyncWorkshop){
    const workshop=button('',()=>{
      closeFlyout();
      anchor.focus({preventScroll:true});
      KlyncWorkshop.open();
    },'theme-workshop-link');
    workshop.setAttribute('role','menuitem');
    workshop.setAttribute('aria-haspopup','dialog');
    workshop.append(panelIcon('store'),element('span','主题工坊'),panelIcon('back'));
    picker.append(workshop);
  }
  picker.refresh=()=>{
    const focus=list.contains(document.activeElement);
    toggle.setAttribute('aria-checked',String(getThemeMeta(workspace.appearance.theme).isDark));
    renderChoices();
    positionFlyout(anchor,'bottom');
    if(focus)(list.querySelector('[aria-checked=true]')||toggle).focus({preventScroll:true});
  };
  picker.onkeydown=e=>{
    if(isIMEEvent(e))return;
    // Space and the arrows belong to this menu, even during replay.
    if(!e.altKey&&!e.ctrlKey&&!e.metaKey)e.stopPropagation();
    if(e.key==='Escape'){
      e.preventDefault();closeFlyout();anchor.focus({preventScroll:true});return;
    }
    const buttons=[...picker.querySelectorAll('button')];
    if(e.key==='Tab'&&e.target===(e.shiftKey?toggle:buttons.at(-1))){
      closeFlyout();anchor.focus({preventScroll:true});return;
    }
    if(e.altKey||e.ctrlKey||e.metaKey||!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    const step=e.key==='ArrowDown'?1:-1;
    buttons[(buttons.indexOf(e.target)+step+buttons.length)%buttons.length].focus();
  };
  box.append(picker);
  flyoutKey='theme';
  anchor.setAttribute('aria-expanded','true');
  picker.refresh();
  toggle.focus({preventScroll:true});
}

function openPrecisionFlyout(anchor){
  if(flyoutKey==='precision'){closeFlyout();return;}
  closeFlyout();
  const box=$('flyout');
  box.append(element('div','右侧价格小数位数','flyout-title'));
  const cur=String(workspace.appearance.pricePrecision??'2');
  for(const [key,label] of Object.entries(precisionOptions)){
    const item=button(label,()=>{
      workspace.appearance.pricePrecision=key;
      applyAppearance();saveWorkspace();closeFlyout();
      notify('价格轴小数位已设为 '+(key==='auto'?'自动适配':key+' 位'));
    },'flyout-item');
    item.setAttribute('role','menuitemradio');
    item.setAttribute('aria-checked',String(cur===key));
    box.append(item);
  }
  flyoutKey='precision';
  anchor.setAttribute('aria-expanded','true');
  positionFlyout(anchor,'top');
}

function syncRailIcons(){
  for(const [gKey,group] of Object.entries(drawGroups)){
    const btn=$(group.btn);
    if(!btn)continue;
    const activeTool=railMemory[gKey];
    btn.replaceChildren(drawIconSvg(activeTool,18));
    btn.title=drawNames[activeTool]+'（单击选用，双击展开'+group.title+'）';
  }
}

function syncToolBadges(){
  if(!workspace)return;
  const indCount=Object.keys(workspace.indicators||{}).length;
  const indBadge=$('indicators-badge');
  if(indBadge){indBadge.textContent=String(indCount);indBadge.hidden=!indCount;}
  const scCount=(workspace.activeScripts||[]).length;
  const scBadge=$('scripts-badge');
  if(scBadge){scBadge.textContent=String(scCount);scBadge.hidden=!scCount;}
  const activeAlerts=(workspace.alerts||[]).length;
  const alBadge=$('alerts-badge');
  if(alBadge){
    alBadge.textContent=String(activeAlerts);alBadge.hidden=!activeAlerts;
    alBadge.title='查看当前警报（'+activeAlerts+'）';
    alBadge.setAttribute('aria-label',alBadge.title);
  }
  const alertCount=document.querySelector('.alerts-browser [data-id=active] small');
  if(alertCount)alertCount.textContent=String(activeAlerts);
  if($('replay-btn'))$('replay-btn').setAttribute('aria-pressed',String(!!(replayState?.active||replayState?.picking)));
  const list=view?drawingList():[];
  const objCount=list.length;
  const objBadge=$('objects-badge');
  if(objBadge){objBadge.textContent=String(objCount);objBadge.hidden=!objCount;}
  const log=view?stack(currentKey()):{back:[],ahead:[]};
  if($('undo'))$('undo').disabled=!toolsReady||!log.back.length;
  if($('redo'))$('redo').disabled=!toolsReady||!log.ahead.length;
  if($('clear-drawings'))$('clear-drawings').disabled=!toolsReady||!objCount;
  if(recentDrawingClear&&!canRevertDrawingClear(recentDrawingClear)){
    if(recentDrawingClear.notice?.isConnected)$('notice').hidden=true;
    recentDrawingClear=null;
  }
  refreshObjectTree?.();

  // 同步磁吸 / 保持画线 / 全局锁定 / 全局隐藏开关状态
  const mode=workspace.pen.mode||'normal';
  const magBtn=$('magnet-toggle'), magTag=$('magnet-tag');
  if(magBtn){
    magBtn.setAttribute('aria-pressed',String(mode!=='normal'));
    magBtn.title='磁吸模式：'+(mode==='weak_magnet'?'弱吸附':mode==='strong_magnet'?'强吸附':'关闭')+'（点击切换）';
    if(magTag){magTag.textContent=mode==='weak_magnet'?'弱':mode==='strong_magnet'?'强':'';magTag.hidden=mode==='normal';}
  }
  if($('stay-drawing'))$('stay-drawing').setAttribute('aria-pressed',String(!!workspace.pen.stayInDrawing));
  const allLocked=objCount>0 && list.every(x=>x.lock);
  const allHidden=objCount>0 && list.every(x=>x.visible===false);
  if($('lock-all')){
    $('lock-all').disabled=!toolsReady||!objCount;
    $('lock-all').setAttribute('aria-pressed',String(allLocked));
    $('lock-all').title=allLocked?'解锁全部画线':'锁定全部画线';
  }
  if($('hide-all')){
    $('hide-all').disabled=!toolsReady||!objCount;
    $('hide-all').setAttribute('aria-pressed',String(allHidden));
    $('hide-all').title=allHidden?'显示全部画线':'隐藏全部画线';
  }
}

function updateSelectedOverlay(mutator){
  const list=drawingList();
  const target=list.find(x=>x.id===selected);
  if(!target)return;
  const next=mutator(structuredClone(target));
  chart.overrideOverlay({
    id:next.id,
    lock:next.lock,
    visible:next.visible,
    extendData:next.text,
    styles:{line:{color:resolvedOverlayLineColor(next.name,next.pen),size:next.pen.size,style:next.pen.style},point:{color:next.pen.color}}
  });
  setDrawingList(list.map(x=>x.id===next.id?next:x));
  syncDrawingButtons();
}

function updateActiveDrawingPen(patch){
  Object.assign(workspace.pen,patch);
  saveWorkspace();
  if(drawing?.id && chart){
    chart.overrideOverlay({
      id:drawing.id,
      styles:{line:{color:workspace.pen.color,size:workspace.pen.size,style:workspace.pen.style},point:{color:workspace.pen.color}}
    });
  }
  syncDrawingButtons();
}

// TradingView 浮动画线属性条：画线中改画笔、选中已画线条实时改单根线条！
function syncDrawingButtons(){
  const name=drawing?.name;
  $('pointer').setAttribute('aria-pressed',String(!name));
  for(const [gKey,group] of Object.entries(drawGroups)){
    const btn=$(group.btn);
    if(btn)btn.setAttribute('aria-pressed',String(!!name && group.items.includes(name)));
    if(name && group.items.includes(name)){railMemory[gKey]=name;}
  }
  syncRailIcons();
  document.querySelector('.plot')?.classList.toggle('drawing',!!name);

  const bar=$('drawing-hint');
  bar.replaceChildren();

  if(name){
    bar.hidden=false;
    bar.append(element('span',drawNames[name],'fd-label'),element('span',drawHelp[name]||'点击图表放置','fd-tip'));
    bar.append(element('i',undefined,'fd-sep'));
    const colors=element('div',undefined,'fd-colors');
    for(const hex of penPresets){
      const dot=button('',()=>updateActiveDrawingPen({color:hex}),'fd-dot');
      dot.style.setProperty('--swatch',hex);
      dot.setAttribute('aria-pressed',String(workspace.pen.color.toLowerCase()===hex));
      dot.title='切换画笔颜色 '+hex;
      colors.append(dot);
    }
    const picker=element('input',undefined,'fd-color-input');
    picker.type='color';picker.value=workspace.pen.color;picker.title='自定义颜色';
    picker.oninput=()=>updateActiveDrawingPen({color:picker.value});
    colors.append(picker);
    bar.append(colors,element('i',undefined,'fd-sep'));
    for(const sz of [1,2,3]){
      const sb=button(sz+'px',()=>updateActiveDrawingPen({size:sz}),'fd-btn');
      sb.setAttribute('aria-pressed',String(workspace.pen.size===sz));
      bar.append(sb);
    }
    const dashBtn=button(workspace.pen.style==='dashed'?'虚线':'实线',()=>{
      updateActiveDrawingPen({style:workspace.pen.style==='dashed'?'solid':'dashed'});
    },'fd-btn');
    dashBtn.setAttribute('aria-pressed',String(workspace.pen.style==='dashed'));
    bar.append(dashBtn,element('i',undefined,'fd-sep'));
    bar.append(button('Esc 取消',leaveDrawing,'fd-btn'));
  }else if(selected && toolsReady){
    const item=drawingList().find(x=>x.id===selected);
    if(!item){bar.hidden=true;syncToolBadges();return;}
    bar.hidden=false;
    bar.append(element('span',drawNames[item.name]||'画线','fd-label'));
    bar.append(element('i',undefined,'fd-sep'));

    const colors=element('div',undefined,'fd-colors');
    const isFib=item.name==='fibonacciLine';
    const isFibRainbow=isFib && item.pen.rainbow!==false;
    if(isFib){
      const rb=button('',()=>updateSelectedOverlay(it=>{it.pen.rainbow=true;return it;}),'fd-dot');
      rb.style.setProperty('--swatch','conic-gradient(#f23645,#f59e0b,#10d98e,#06b6d4,#3b82f6,#a78bfa,#f23645)');
      rb.setAttribute('aria-pressed',String(isFibRainbow));
      rb.title='彩虹分级配色（TradingView 默认）';
      colors.append(rb);
    }
    for(const hex of penPresets){
      const dot=button('',()=>updateSelectedOverlay(it=>{it.pen.color=hex;if(isFib)it.pen.rainbow=false;return it;}),'fd-dot');
      dot.style.setProperty('--swatch',hex);
      dot.setAttribute('aria-pressed',String(!isFibRainbow && (item.pen.color||'').toLowerCase()===hex));
      dot.title='修改线条颜色 '+hex;
      colors.append(dot);
    }
    const picker=element('input',undefined,'fd-color-input');
    picker.type='color';picker.value=item.pen.color||'#38bdf8';picker.title='自定义线条颜色';
    picker.oninput=()=>updateSelectedOverlay(it=>{it.pen.color=picker.value;if(isFib)it.pen.rainbow=false;return it;});
    colors.append(picker);
    bar.append(colors,element('i',undefined,'fd-sep'));

    for(const sz of [1,2,3,4]){
      const sb=button(sz+'px',()=>updateSelectedOverlay(it=>{it.pen.size=sz;return it;}),'fd-btn');
      sb.setAttribute('aria-pressed',String(item.pen.size===sz));
      bar.append(sb);
    }
    const dashBtn=button(item.pen.style==='dashed'?'虚线':'实线',()=>{
      updateSelectedOverlay(it=>{it.pen.style=it.pen.style==='dashed'?'solid':'dashed';return it;});
    },'fd-btn');
    dashBtn.setAttribute('aria-pressed',String(item.pen.style==='dashed'));
    bar.append(dashBtn,element('i',undefined,'fd-sep'));

    if(item.name==='simpleAnnotation'||item.name==='simpleTag'){
      bar.append(button('改文字',()=>{
        const body=openPanel('修改标注文字');
        const field=element('input');field.maxLength=160;field.value=item.text||'';
        row(body,'显示文字',field);
        const ok=button('保存',()=>{
          const val=field.value.trim();if(!val)return;
          updateSelectedOverlay(it=>{it.text=val;return it;});
          closePanel();
        },'primary');
        actions(body,ok);
        field.onkeydown=e=>{if(e.key==='Enter'&&!isIMEEvent(e)){e.preventDefault();ok.click();}};
      },'fd-btn'));
    }
    const cloneBtn=button('克隆',cloneSelectedOverlay,'fd-btn');
    cloneBtn.title='克隆当前画线 (⌘D)';
    const lockBtn=button(item.lock?'已锁定':'锁定',()=>updateSelectedOverlay(it=>{it.lock=!it.lock;return it;}),'fd-btn');
    lockBtn.setAttribute('aria-pressed',String(!!item.lock));
    const hideBtn=button('隐藏',()=>updateSelectedOverlay(it=>{it.visible=false;return it;}),'fd-btn');
    const delBtn=button('删除',()=>{chart.removeOverlay({id:selected});},'fd-btn danger');
    const closeBtn=button('×',()=>{selected=null;syncDrawingButtons();},'fd-btn');
    closeBtn.title='取消选中';
    bar.append(cloneBtn,lockBtn,hideBtn,delBtn,closeBtn);
  }else{
    bar.hidden=true;
  }
  syncToolBadges();
}

function leaveDrawing(){
  if(drawing && chart){const id=drawing.id;drawing=null;if(id)chart.removeOverlay({id});}
  if(measureMode||measureState)clearMeasure();
  syncDrawingButtons();
}
const singleChartHint='请先双击子图顶栏放大，再使用此功能';
function syncSingleChartTools(){
  const multi=isMultiGridActive();
  for(const btn of document.querySelectorAll('#draw-rail button,#favorite,#favorite-groups,#replay-btn,#scripts-btn,#indicators,#export,#goto-date,#range-bar button,#undo,#redo')){
    // 单图请求失败时仍能编辑脚本和指标。恢复后画线历史由 syncToolBadges 同步。
    btn.disabled=['scripts-btn','indicators'].includes(btn.id)?multi||!chart:!toolsReady;
    if(multi){
      if(!btn.hasAttribute('data-single-title'))btn.dataset.singleTitle=btn.title;
      btn.title=singleChartHint;
    }else if(btn.hasAttribute('data-single-title')){
      btn.title=btn.dataset.singleTitle;
      delete btn.dataset.singleTitle;
    }
  }
}
function resetTools(){
  drawing=null;selected=null;toolsReady=false;closeFlyout();closeContextMenu();clearMeasure();stopReplay(true);syncDrawingButtons();
  $('indicator-bar').replaceChildren();
  $('indicator-bar').hidden=true;
  syncSingleChartTools();
  renderAlertLines();
  scheduleMenuBarSync();
}
function stack(key){
  if(!undoStacks.has(key))undoStacks.set(key,{back:[],ahead:[]});
  return undoStacks.get(key);
}
function setDrawingList(list){
  const key=currentKey(),before=drawingRecords();
  const retained=before.filter(item=>!editableDrawing(item));
  if(retained.length)list=[...retained,...list];
  if(JSON.stringify(list)===JSON.stringify(before))return;
  const log=stack(key);log.back.push(before);if(log.back.length>30)log.back.shift();log.ahead=[];
  workspace.drawings[key]=list;saveWorkspace();syncToolBadges();
}
function resolvedOverlayLineColor(name, pen){
  return (name==='fibonacciLine' && pen?.rainbow!==false)?'rainbow':(pen?.color||'#38bdf8');
}
function hexToRgba(hex, alpha){
  const m=String(hex||'').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if(!m)return 'rgba(56,189,248,'+alpha+')';
  let h=m[1];
  if(h.length===3)h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
  return 'rgba('+parseInt(h.slice(0,2),16)+','+parseInt(h.slice(2,4),16)+','+parseInt(h.slice(4,6),16)+','+alpha+')';
}
function saveOverlay(overlay, pen){
  const points=overlay.points.map(p=>{
    const pt={};if(Number.isFinite(p.timestamp))pt.timestamp=p.timestamp;else if(Number.isFinite(p.dataIndex))pt.dataIndex=p.dataIndex;
    if(Number.isFinite(p.value))pt.value=p.value;return pt;
  });
  if(!points.length)return;
  const list=drawingList();
  const prev=list.find(x=>x.id===overlay.id);
  const srcPen=prev?.pen||pen;
  const nextPen={color:srcPen.color,size:srcPen.size,mode:srcPen.mode,style:srcPen.style};
  if(overlay.name==='fibonacciLine' && srcPen.rainbow!==undefined)nextPen.rainbow=srcPen.rainbow;
  const item={id:overlay.id,name:overlay.name,points,pen:nextPen,
    text:typeof overlay.extendData==='string'?overlay.extendData:'',
    lock:!!overlay.lock,visible:overlay.visible!==false};
  setDrawingList(prev?list.map(x=>x.id===item.id?item:x):[...list,item]);
}
// 覆盖 KLineChart 内置斐波那契画线：采用 TradingView 样式（仅跨起点→终点宽度 + 彩虹/单色切换 + 柔和色带 + 对角虚线）
if(typeof klinecharts!=='undefined' && typeof klinecharts.registerOverlay==='function'){
  const TV_FIB_LEVELS=[
    {r:0,     lbl:'0',     color:'#787b86', fill:'rgba(242,54,69,0.08)'},
    {r:0.236, lbl:'0.236', color:'#f23645', fill:'rgba(245,158,11,0.08)'},
    {r:0.382, lbl:'0.382', color:'#f59e0b', fill:'rgba(16,217,142,0.08)'},
    {r:0.5,   lbl:'0.5',   color:'#10d98e', fill:'rgba(6,182,212,0.09)'},
    {r:0.618, lbl:'0.618', color:'#06b6d4', fill:'rgba(59,130,246,0.08)'},
    {r:0.786, lbl:'0.786', color:'#3b82f6', fill:'rgba(148,163,184,0.07)'},
    {r:1,     lbl:'1',     color:'#787b86', fill:null}
  ];
  klinecharts.registerOverlay({
    name:'fibonacciLine',
    totalStep:3,
    needDefaultPointFigure:true,
    needDefaultXAxisFigure:true,
    needDefaultYAxisFigure:true,
    createPointFigures:({chart:ch,coordinates,overlay,yAxis})=>{
      const pts=overlay?.points||[];
      if(coordinates.length<2 || !Number.isFinite(pts[0]?.value) || !Number.isFinite(pts[1]?.value))return [];
      let prec=2;
      if(!yAxis || yAxis.isInCandle?.()!==false){
        prec=ch?.getSymbol?.()?.pricePrecision??2;
      }else{
        (ch?.getIndicators?.({paneId:overlay.paneId})||[]).forEach(ind=>{prec=Math.max(prec,ind.precision||2);});
      }
      const x1=Math.min(coordinates[0].x,coordinates[1].x);
      const x2=Math.max(coordinates[0].x,coordinates[1].x);
      const endX=Math.max(x2,x1+2);
      const dy=coordinates[0].y-coordinates[1].y;
      const dv=pts[0].value-pts[1].value;
      const rawCol=overlay?.styles?.line?.color;
      const useRainbow=!rawCol || rawCol==='rainbow';
      const lineSize=Math.max(1,Number(overlay?.styles?.line?.size)||1.2);
      const lineStyle=overlay?.styles?.line?.style==='dashed'?'dashed':'solid';
      const figs=[];
      const ys=TV_FIB_LEVELS.map(lv=>coordinates[1].y+dy*lv.r);
      // 1. 相邻比率区间柔和半透明色带（严格限定在 x1 → endX）
      for(let i=0;i<TV_FIB_LEVELS.length-1;i++){
        const fill=useRainbow?TV_FIB_LEVELS[i].fill:hexToRgba(rawCol,i%2===0?0.09:0.04);
        if(!fill)continue;
        const yTop=Math.min(ys[i],ys[i+1]), h=Math.abs(ys[i+1]-ys[i]);
        if(h<0.5)continue;
        figs.push({
          type:'rect',isCheckEvent:false,
          attrs:{x:x1,y:yTop,width:endX-x1,height:h},
          styles:{style:'fill',color:fill,borderColor:'transparent',borderSize:0}
        });
      }
      // 2. 起止锚点对角虚线（TradingView 经典引导线）
      figs.push({
        type:'line',
        attrs:{coordinates:[coordinates[0],coordinates[1]]},
        styles:{style:'dashed',dashedValue:[4,4],color:useRainbow?'rgba(148,163,184,0.65)':hexToRgba(rawCol,0.65),size:1}
      });
      // 3. 各比率水平线段与左侧比率/价格标签（起点→终点宽度）
      for(let i=0;i<TV_FIB_LEVELS.length;i++){
        const lv=TV_FIB_LEVELS[i], y=ys[i];
        const lvCol=useRainbow?lv.color:rawCol;
        const rawVal=(pts[1].value+dv*lv.r).toFixed(prec);
        const fmtVal=ch?.getDecimalFold?.()?.format?.(ch?.getThousandsSeparator?.()?.format?.(rawVal)??rawVal)??rawVal;
        figs.push({
          type:'line',
          attrs:{coordinates:[{x:x1,y},{x:endX,y}]},
          styles:{style:lineStyle,dashedValue:[4,4],color:lvCol,size:lineSize}
        });
        figs.push({
          type:'text',isCheckEvent:false,
          attrs:{x:x1+4,y:y-1,text:lv.lbl+' ('+fmtVal+')',align:'left',baseline:'bottom'},
          styles:{color:lvCol,size:11,weight:'500',backgroundColor:'transparent',borderColor:'transparent',paddingLeft:2,paddingRight:2,paddingTop:1,paddingBottom:1}
        });
      }
      return figs;
    }
  });
}

function overlayOptions(owner, name, pen, text){
  const valid=()=>view===owner&&!replaying;
  return {
    name,paneId:'candle_pane',mode:pen.mode||'normal',extendData:text,
    styles:{line:{color:resolvedOverlayLineColor(name,pen),size:pen.size,style:pen.style},point:{color:pen.color}},
    onDrawEnd:({overlay})=>{
      if(!valid())return;
      const finishedName=drawing?.name||name;
      drawing=null;selected=overlay.id;
      saveOverlay(overlay,pen);
      if(workspace.pen.stayInDrawing && !['simpleAnnotation','simpleTag'].includes(finishedName)){
        selected=null;
        beginDrawing(finishedName);
      }else{
        syncDrawingButtons();
      }
    },
    onPressedMoveEnd:({overlay})=>{if(valid())saveOverlay(overlay,pen);},
    onSelected:({overlay})=>{if(valid()){selected=overlay.id;syncDrawingButtons();}},
    onDeselected:({overlay})=>{if(valid()&&selected===overlay.id){selected=null;syncDrawingButtons();}},
    onRemoved:({overlay})=>{
      if(!valid())return;
      if(selected===overlay.id)selected=null;
      if(drawing?.id===overlay.id)drawing=null;
      const list=drawingList();
      if(list.some(x=>x.id===overlay.id))setDrawingList(list.filter(x=>x.id!==overlay.id));
      syncDrawingButtons();
    }
  };
}
function renderDrawings(clear=false){
  replaying=true;
  try{
    if(clear)chart.removeOverlay({});
    for(const item of drawingList()){
      chart.createOverlay({...overlayOptions(view,item.name,item.pen,item.text),id:item.id,points:item.points,lock:item.lock,visible:item.visible});
    }
  }finally{replaying=false;}
}
function restoreTools(){
  if(toolsReady||!chart||isMultiGridActive())return;
  toolsReady=true;renderDrawings();syncSingleChartTools();
  renderIndicatorBar();
  renderAlertLines();
  requestAnimationFrame(()=>renderAlertLines());
  refreshActiveCustomScripts();
  syncToolBadges();
}
function beginDrawing(name,text=''){
  if(!toolsReady)return;
  leaveDrawing();closePanel();closeFlyout();
  const id=chart.createOverlay(overlayOptions(view,name,{...workspace.pen},text));
  if(id){drawing={id,name};syncDrawingButtons();}
}
function chooseDrawing(name,railAnchor){
  if(name==='simpleAnnotation'||name==='simpleTag'){
    const field=element('input');field.maxLength=160;field.placeholder='输入要显示的文字';
    const ok=button('在图上放置',()=>{if(field.value.trim())beginDrawing(name,field.value.trim());},'primary');
    if(railAnchor){
      // A modal for the remembered label would intercept the second click.
      leaveDrawing();closeFlyout();
      const box=$('flyout'),title=element('div',drawNames[name],'flyout-title');
      title.id='rail-label-title';
      box.setAttribute('role','dialog');box.setAttribute('aria-labelledby',title.id);
      field.setAttribute('aria-labelledby',title.id);
      const editor=element('div',undefined,'rail-label-editor');
      editor.append(field,ok);box.append(title,editor);
      flyoutKey='rail-label';
      positionFlyout(railAnchor);
      field.focus({preventScroll:true});
    }else{
      const body=openPanel(drawNames[name]);
      row(body,'显示文字',field);actions(body,ok);
    }
    field.onkeydown=e=>{
      if(isIMEEvent(e))return;
      if(e.key==='Enter'){e.preventDefault();ok.click();}
      if(railAnchor&&e.key==='Escape'){e.preventDefault();e.stopPropagation();closeFlyout();railAnchor.focus({preventScroll:true});}
    };
  }else beginDrawing(name);
}

function drawPanel(){
  const body=openPanel('全部画线工具与默认样式');
  const supported=new Set(klinecharts.getSupportedOverlays());
  for(const group of Object.values(drawGroups)){
    const valid=group.items.filter(x=>supported.has(x));
    if(!valid.length)continue;
    sectionTitle(body,group.title);
    const grid=element('div',undefined,'tool-grid');
    for(const name of valid){
      const b=button('',()=>chooseDrawing(name));
      b.append(drawIconSvg(name,15),element('span',drawNames[name]));
      grid.append(b);
    }
    body.append(grid);
  }
  sectionTitle(body,'默认画笔样式');
  const pen=workspace.pen;
  const pickerWrap=element('div',undefined,'color-picker');
  const color=element('input');color.type='color';color.value=pen.color;
  const syncSwatches=()=>{
    for(const s of pickerWrap.querySelectorAll('.swatch'))s.setAttribute('aria-pressed',String(s.dataset.color===pen.color.toLowerCase()));
  };
  for(const hex of penPresets){
    const sw=button('',()=>{pen.color=hex;color.value=hex;saveWorkspace();syncSwatches();},'swatch');
    sw.dataset.color=hex;sw.style.setProperty('--swatch',hex);sw.title=hex;
    pickerWrap.append(sw);
  }
  color.onchange=()=>{pen.color=color.value;saveWorkspace();syncSwatches();};
  pickerWrap.append(color);syncSwatches();
  row(body,'画线颜色',pickerWrap);
  for(const [title,key,choices] of [
    ['线宽','size',{'1':'1 px','2':'2 px','3':'3 px','4':'4 px'}],
    ['线型','style',{solid:'实线',dashed:'虚线'}],
    ['吸附到 K 线','mode',{normal:'关闭',weak_magnet:'弱吸附',strong_magnet:'强吸附'}]
  ]){
    row(body,title,dropdown(choices,String(pen[key]),val=>{pen[key]=key==='size'?Number(val):val;saveWorkspace();syncToolBadges();}));
  }
  row(body,'保持画线模式',checkbox(!!pen.stayInDrawing,checked=>{pen.stayInDrawing=checked;saveWorkspace();syncToolBadges();}));
}

function undoDrawing(redo=false){
  if(!toolsReady)return;leaveDrawing();
  const record=stack(currentKey()),from=redo?record.ahead:record.back,to=redo?record.back:record.ahead;
  if(!from.length)return;
  to.push(drawingRecords());workspace.drawings[currentKey()]=from.pop();
  selected=null;renderDrawings(true);saveWorkspace();syncDrawingButtons();
}

// A clear-specific undo must never consume a later edit or another chart's history.
let recentDrawingClear=null;
function canRevertDrawingClear(step){
  return step&&step===recentDrawingClear&&toolsReady&&view&&currentKey()===step.key&&
    drawingRecords()===step.after&&!step.after.some(editableDrawing)&&stack(step.key).back.at(-1)===step.before;
}
function revertDrawingClear(step){
  if(canRevertDrawingClear(step))undoDrawing();
}
function confirmDrawingClear({trigger,anchor}={}){
  if(anchor){
    if(anchor.hasAttribute('inert'))return;
    if(flyoutKey==='clear-drawings'){closeFlyout();return;}
    closeFlyout();closeContextMenu();
  }
  if(!view||!toolsReady)return;
  const key=currentKey(),before=drawingRecords(),list=drawingList();
  if(!list.length)return;
  const host=trigger?.parentElement||(anchor?$('flyout'):openPanel('清空画线'));
  const box=element('section',undefined,'drawing-confirm');
  const label=formatAssetLabel(view.source,view.symbol);
  const hidden=list.filter(item=>item.visible===false).length,locked=list.filter(item=>item.lock).length;
  const details=[venueShort[view.source]||view.source];
  if(hidden)details.push(hidden+' 条已隐藏');
  if(locked)details.push(locked+' 条已锁定');
  const question=element('strong');
  if(trigger)question.append(element('span',label),' · 全部 '+list.length+' 条画线');
  else question.append('清空 ',element('span',label),' 的全部 '+list.length+' 条画线？');
  question.id=anchor?'rail-clear-question':trigger?'tree-clear-question':'drawing-clear-question';
  box.setAttribute('aria-labelledby',question.id);
  const detail=details.join(' · ')+'。技术指标和价格警报会保留。';
  function dismiss(){
    if(anchor)closeFlyout();
    else if(trigger)host.replaceChildren(trigger);
    else closePanel();
    const target=trigger&&document.documentElement.classList.contains('pointer-input')?$('object-tree'):anchor||trigger;
    target?.focus({preventScroll:true});
  }
  const cancel=button('取消',dismiss);
  cancel.dataset.press='';
  cancel.dataset.initialFocus='';
  const confirm=button(anchor?'清空':'确认清空',e=>{
    if(e.detail>1||!box.isConnected)return;
    if(trigger?$('object-tree').hidden||$('panel').open:anchor?host.hidden:!$('panel').open)return;
    if(!toolsReady||!view||currentKey()!==key||drawingRecords()!==before||drawingList().length!==list.length){
      dismiss();
      notify('标的或画线已变化，请重新确认。');return;
    }
    leaveDrawing();selected=null;
    setDrawingList([]);renderDrawings(true);syncDrawingButtons();
    const message='已清空 '+label+' 的 '+list.length+' 条画线';
    const step={key,before,after:drawingRecords(),message};
    recentDrawingClear=step;
    refreshObjectTree?.();
    if(!trigger){
      dismiss();
      notify(message,()=>revertDrawingClear(step),'撤回清空');
      step.notice=$('notice').querySelector('button');
      step.notice.dataset.press='';
    }
  },'danger confirm-remove');
  box.append(question);
  if(trigger||anchor){
    box.classList.add('compact');
    question.title=trigger?'清空 '+label+' 的全部 '+list.length+' 条画线？'+detail:detail;
    box.setAttribute('aria-description',detail);
    box.append(confirm,cancel);
  }else{
    box.append(element('p',detail,'hint'));
    actions(box,confirm,cancel);
  }
  box.onkeydown=e=>{
    if(e.key==='Escape'&&!isIMEEvent(e)){e.preventDefault();e.stopPropagation();cancel.click();}
  };
  host.replaceChildren(box);
  if(anchor){
    flyoutKey='clear-drawings';
    host.classList.add('drawing-clear-flyout');
    host.setAttribute('role','dialog');
    host.setAttribute('aria-labelledby',question.id);
    anchor.setAttribute('aria-expanded','true');
    positionFlyout(anchor,'right-center');
  }
  cancel.focus({preventScroll:true});
}

// The tree stays open while the chart changes. Keep the search field and fold
// state mounted, and replace rows only when their underlying objects change.
let refreshObjectTree=null;
// Keep the full chart viewport. Only the legends need to clear the overlaid tree.
function chartLegendLeft(compact=false){
  const tree=$('object-tree');
  return 4+(compact||tree.hidden?0:tree.offsetWidth);
}
function setObjectTreeVisible(open){
  $('object-tree').hidden=!open;
  $('objects').setAttribute('aria-pressed',String(open));
  $('clear-drawings').toggleAttribute('inert',open);
  if(chart){
    const offsetLeft=chartLegendLeft();
    chart.setStyles({candle:{tooltip:{offsetLeft}},indicator:{tooltip:{offsetLeft}}});
  }
}
function closeObjectTree(){
  const root=$('object-tree');
  if(root.hidden)return;
  const focused=root.contains(document.activeElement);
  refreshObjectTree=null;
  setObjectTreeVisible(false);
  root.onkeydown=null;
  root.querySelector('.panel-search')?.remove();
  $('tree-list').replaceChildren();
  $('tree-actions').replaceChildren();
  if(focused)$('objects').focus({preventScroll:true});
}
function layers(){
  const root=$('object-tree'),entries=$('tree-list'),footer=$('tree-actions');
  closeContextMenu();closeFlyout();
  if(!root.hidden||isMultiGridActive())return;
  setObjectTreeVisible(true);
  const folded=new Set(),searchFolded=new Set();
  const empty=element('p','没有匹配的结果','empty');
  const {box,input}=panelSearch('搜索指标、画线或标注',()=>{
    searchFolded.clear();
    filter();
    entries.scrollTop=0;
  });
  entries.before(box);
  function folds(){return input.value.trim()?searchFolded:folded;}
  function filter(){
    const query=input.value.trim().toLowerCase();
    let matches=false;
    for(const section of entries.querySelectorAll('.tree-section')){
      const group=section.querySelector('.tree-children');
      for(const row of group.querySelectorAll('.row'))row.hidden=!row.textContent.toLowerCase().includes(query);
      section.hidden=!!query&&!group.querySelector('.row:not([hidden])');
      if(!section.hidden)matches=true;
      group.hidden=folds().has(group.id);
      section.querySelector('.tree-branch').setAttribute('aria-expanded',String(!group.hidden));
    }
    empty.hidden=!query||matches;
  }
  function branch(id,title,count){
    const section=element('section',undefined,'tree-section');
    const group=element('div',undefined,'tree-children');
    group.id=id;
    const toggle=button('',()=>{
      const collapsed=folds();
      if(group.hidden)collapsed.delete(id);else collapsed.add(id);
      group.hidden=!group.hidden;
      toggle.setAttribute('aria-expanded',String(!group.hidden));
    },'tree-branch');
    toggle.dataset.press='';
    toggle.setAttribute('aria-controls',id);
    toggle.append(element('span',title),element('small',count));
    toggle.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      if(group.hidden===(e.key==='ArrowRight'))toggle.click();
    };
    section.append(toggle,group);
    entries.append(section);
    return group;
  }
  root.onkeydown=e=>{
    if(isIMEEvent(e))return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      if(input.value){input.value='';input.oninput();}
      else closeObjectTree();
    }else if([' ','Delete','Backspace'].includes(e.key))e.stopPropagation();
  };
  let previous=[];
  refreshObjectTree=()=>{
    if(isMultiGridActive()){closeObjectTree();return;}
    const key=view&&currentKey(),records=key&&workspace.drawings[key];
    // Undoing a batch removal can splice records back into the same array.
    const state=[key,toolsReady,records,records?.length,JSON.stringify(workspace.indicators),recentDrawingClear];
    if(state.every((value,i)=>value===previous[i]))return;
    if(key!==previous[0]){input.value='';searchFolded.clear();}
    const top=key===previous[0]?entries.scrollTop:0;
    previous=state;
    entries.replaceChildren();footer.replaceChildren();footer.hidden=true;
    if(!view||!toolsReady){
      entries.append(element('p','等待当前图表就绪','hint'));
      return;
    }
    renderTreeObjects(branch,footer);
    entries.append(empty);
    filter();
    entries.scrollTop=top;
  };
  refreshObjectTree();
  const target=document.documentElement.classList.contains('pointer-input')?root:input;
  target.focus({preventScroll:true});
}
function renderTreeObjects(branch,footer){
  function toolGroup(title){
    const opts=element('div',undefined,'layer-opts');
    opts.setAttribute('role','group');
    opts.setAttribute('aria-label',title.textContent);
    title.title=title.textContent;
    return opts;
  }
  function tool(icon,label,action,cls){
    const btn=button('',()=>{if(btn.isConnected&&toolsReady)action();},cls);
    btn.append(panelIcon(icon));
    btn.title=label;
    btn.setAttribute('aria-label',label);
    return btn;
  }
  const indEntries=Object.entries(workspace.indicators||{});
  const indicators=branch('tree-indicators','技术指标',indEntries.length+' 个');
  if(!indEntries.length)indicators.append(element('p','当前未添加技术指标。','hint'));
  for(const [name,spec] of indEntries){
    const hidden=spec.visible===false;
    const ctl=element('div',undefined,'row');
    const title=element('span',name+' · '+(indicatorNames[name]||'')+(spec.placement==='main'?'（主图）':'（副图）'),'layer-name');
    if(hidden)title.style.opacity='0.48';
    const opts=toolGroup(title);
    opts.append(
      tool(hidden?'eyeOff':'eye',hidden?'显示':'隐藏',()=>toggleIndicatorVisibility(name)),
      tool('adjust','参数与颜色',()=>indicatorOptions(name),'ind-layer-param'),
      tool('trash','删除',()=>removeIndicatorByName(name),'danger')
    );
    ctl.append(title,opts);indicators.append(ctl);
  }

  const list=drawingList();
  const drawings=branch('tree-drawings',view.symbol+' 画线对象',list.length+' 条');
  const skipped=drawingRecords().length-list.length;
  if(skipped)drawings.append(element('p',skipped+' 条旧画线缺少坐标或使用了未知格式，已保留原始记录。','hint'));
  const cleared=canRevertDrawingClear(recentDrawingClear)?recentDrawingClear:null;
  if(!list.length&&!cleared)drawings.append(element('p','从左侧工具栏选择画线工具。','hint'));
  list.forEach((item,i)=>{
    const ctl=element('div',undefined,'row');
    const name=element('span',(i+1)+' · '+drawNames[item.name]+(item.text?' · '+item.text:''),'layer-name');
    const opts=toolGroup(name);
    const visible=item.visible!==false;
    if(!visible)name.style.opacity='0.55';
    for(const [key,enabled,icon,label] of [
      ['visible',visible,visible?'eye':'eyeOff',visible?'隐藏':'显示'],
      ['lock',!!item.lock,item.lock?'locked':'unlocked',item.lock?'解锁':'锁定']
    ]){
      opts.append(tool(icon,label,()=>{
        const changed={...item,[key]:!enabled};
        chart.overrideOverlay({id:item.id,[key]:changed[key]});
        setDrawingList(drawingList().map(x=>x.id===item.id?changed:x));
      }));
    }
    opts.append(tool('trash','删除',()=>chart.removeOverlay({id:item.id}),'danger'));
    ctl.append(drawIconSvg(item.name,15),name,opts);drawings.append(ctl);
  });
  footer.hidden=!list.length&&!cleared;
  if(list.length){
    const bar=element('div',undefined,'drawing-actions');
    const clear=button('清空',()=>confirmDrawingClear({trigger:clear}),'drawing-clear-trigger');
    clear.dataset.press='';
    clear.prepend(panelIcon('trash'));
    clear.title='清空当前标的全部 '+list.length+' 条画线';
    bar.append(clear);footer.append(bar);
  }else if(cleared){
    const status=element('div',undefined,'drawing-actions drawing-cleared');
    status.setAttribute('role','status');
    const revert=button('撤回清空',()=>revertDrawingClear(cleared),'panel-text');
    revert.dataset.press='';
    status.append(element('span',cleared.message),revert);
    footer.append(status);
  }
}

/* ============ 技术指标（27 种内置指标 + 显隐 + 图例栏 + 模板） ============ */
const indicatorNames={MA:'均线',EMA:'指数均线',SMA:'平滑均线',BOLL:'布林带',SAR:'抛物线转向',BBI:'多空指标',AVP:'均价',VOL:'成交量',MACD:'指数平滑异同移动平均线',KDJ:'随机指标',RSI:'相对强弱',BIAS:'乖离率',BRAR:'人气意愿',CCI:'顺势指标',DMI:'趋向指标',CR:'中间意愿',DMA:'平均线差',EMV:'简易波动',MTM:'动量',OBV:'能量潮',PSY:'心理线',PVT:'价量趋势',ROC:'变动率',TRIX:'三重指数平滑',VR:'成交量比率',WR:'威廉指标',AO:'动量振荡'};
const builtinTemplates=[
  {id:'tpl_clean',name:'纯净成交量',indicators:{VOL:{placement:'sub',params:null,visible:true}}},
  {id:'tpl_trend',name:'均线趋势（MA + VOL）',indicators:{MA:{placement:'main',params:[5,10,30,60],visible:true},VOL:{placement:'sub',params:null,visible:true}}},
  {id:'tpl_swing',name:'波段通道（BOLL + MACD + VOL）',indicators:{BOLL:{placement:'main',params:null,visible:true},MACD:{placement:'sub',params:null,visible:true},VOL:{placement:'sub',params:null,visible:true}}},
  {id:'tpl_momentum',name:'动量震荡（EMA + RSI + KDJ）',indicators:{EMA:{placement:'main',params:[12,26],visible:true},RSI:{placement:'sub',params:null,visible:true},KDJ:{placement:'sub',params:null,visible:true}}}
];

const variableIndicators=new Set(['MA','EMA','VOL','RSI','BIAS','WR']);
const indicatorLineLabels={
  BOLL:['上轨 UP','中轨 MID','下轨 DN'],MACD:['DIF','DEA'],KDJ:['K','D','J'],
  BRAR:['BR','AR'],DMI:['PDI','MDI','ADX','ADXR'],CR:['CR','MA1','MA2','MA3','MA4'],
  DMA:['DMA','AMA'],EMV:['EMV','MAEMV'],MTM:['MTM','MAMTM'],OBV:['OBV','MAOBV'],
  PSY:['PSY','MAPSY'],ROC:['ROC','MAROC'],TRIX:['TRIX','MATRIX'],VR:['VR','MAVR'],
  SAR:[],AO:[]
};
const indicatorMarks={
  VOL:{upColor:'上涨柱',downColor:'下跌柱',noChangeColor:'平盘柱'},
  MACD:{upColor:'正值柱',downColor:'负值柱',noChangeColor:'零值柱'},
  AO:{upColor:'上升柱',downColor:'持平或下降柱'},
  SAR:{upColor:'上升圆点',downColor:'下降圆点'}
};
function indicatorLines(name,params){
  if(!variableIndicators.has(name))return indicatorLineLabels[name]||[name];
  return (params||defaultIndicatorParams[name]).map(p=>(name==='VOL'?'MA':name)+p);
}
const hiddenIndicatorRows=spec=>new Set(Array.isArray(spec?.hiddenRows)?spec.hiddenRows:[]);
function copyIndicatorVisibility(name,source,target){
  const hidden=hiddenIndicatorRows(source);
  if(!hidden.size)return;
  // A preset can replace the period list. Do not hide an unrelated period
  // just because it occupies the same slot as a hidden one.
  const from=indicatorLines(name,source.params),to=indicatorLines(name,target.params);
  const rows=Object.keys(indicatorMarks[name]||{}).filter(key=>hidden.has(key));
  to.forEach((label,i)=>{
    const previous=from[i]===label?i:from.indexOf(label);
    if(previous>=0&&hidden.has('line'+previous))rows.push('line'+i);
  });
  if(rows.length)target.hiddenRows=rows;
}
function themeMA(){
  return workspace?.themeWorkshop?.active.look.colors.ma?activeThemeMeta().design.colors.ma:null;
}
function indicatorStyles(name,spec,base){
  const colors=spec.colors||{},styles={},hidden=hiddenIndicatorRows(spec);
  const lines=indicatorLines(name,spec.params);
  // KLineChart replaces the whole line palette and cycles it by figure index.
  const ma=name==='MA'&&themeMA();
  if(ma||lines.some((_,i)=>hidden.has('line'+i)||isHexColor(colors['line'+i]))){
    const visible=lines.map((_,i)=>{
      const line=base.lines[i%base.lines.length],color=colors['line'+i];
      return {...line,color:isHexColor(color)?color:(i===0&&ma)||line.color};
    }).filter((_,i)=>!hidden.has('line'+i));
    if(visible.length)styles.lines=visible;
  }
  const marks=Object.keys(indicatorMarks[name]||{}).filter(key=>hidden.has(key)||isHexColor(colors[key]));
  if(marks.length){
    const type=name==='SAR'?'circles':'bars';
    // Leave unedited directions to the figure's live market/candle palette.
    const shape={...base[type][0],upColor:null,downColor:null};
    for(const key of marks)shape[key]=hidden.has(key)?'transparent':colors[key];
    styles[type]=[shape];
  }
  return styles;
}
function indicatorConfig(name,spec,prefix='local_',targetChart){
  const main=spec.placement==='main';
  const config={id:prefix+name,name,paneId:main?'candle_pane':'local_pane_'+name};
  // 内置 AVP 缺成交额时按 0 处理，此处对无成交额区段留空。
  if(name==='AVP')config.calc=bars=>{
    let volume=0,turnover=0,complete=true;
    return bars.map(b=>{
      if(b.volume>0 && !Number.isFinite(b.turnover))complete=false;
      volume+=b.volume||0;turnover+=b.turnover||0;
      return complete&&volume>0?{avp:turnover/volume}:{};
    });
  };
  if(spec.params)config.calcParams=spec.params;
  if((spec.colors||spec.hiddenRows||(name==='MA'&&themeMA()))&&targetChart)config.styles=indicatorStyles(name,spec,targetChart.getStyles().indicator);
  return config;
}
// Keep the original figure keys for calculators such as MA and VOL, which look
// up figures by parameter index. Only plotted figures contribute to the Y range.
const originalIndicatorFigures=new WeakMap();
function applyIndicatorRows(target,id,spec){
  const indicator=target.getIndicators({id})[0];
  if(!indicator)return;
  const hidden=hiddenIndicatorRows(spec);
  const original=originalIndicatorFigures.get(indicator);
  if(!hidden.size){
    if(original){
      target.overrideIndicator({id,...original});
      originalIndicatorFigures.delete(indicator);
    }
    return;
  }
  if(!original)originalIndicatorFigures.set(indicator,{
    figures:indicator.figures,calc:indicator.calc,visible:indicator.visible,
    createTooltipDataSource:indicator.createTooltipDataSource
  });
  const {figures,calc}=originalIndicatorFigures.get(indicator);
  const marks=Object.keys(indicatorMarks[indicator.name]||{});
  const showMarks=marks.some(key=>!hidden.has(key));
  const visible=figures.filter((figure,i)=>figure.type==='line'?!hidden.has('line'+i):showMarks);
  const changes={id,figures:visible,visible:visible.length>0};
  if(variableIndicators.has(indicator.name)){
    changes.calc=(bars,study)=>calc(bars,{...study,figures});
    const params=indicator.calcParams.filter((_,i)=>!hidden.has('line'+i));
    changes.createTooltipDataSource=()=>({calcParamsText:params.length?'('+params.join(' · ')+')':''});
  }
  target.overrideIndicator(changes);
}
function addIndicator(name,target=chart,prefix='local_'){
  const spec=workspace.indicators[name];
  const config=indicatorConfig(name,spec,prefix,target);
  const id=target.createIndicator(config,true);
  if(id&&spec.hiddenRows)applyIndicatorRows(target,config.id,spec);
  return id;
}
function toggleIndicatorVisibility(name){
  const spec=workspace.indicators[name];
  if(!spec||!chart)return;
  const nextVisible=spec.visible===false;
  if(!nextVisible){
    const actual=chart.getIndicators?.({id:'local_'+name})?.[0];
    if(Array.isArray(actual?.calcParams)&&actual.calcParams.length)indicatorParamCache.set(name,[...actual.calcParams]);
  }
  spec.visible=nextVisible;
  if(nextVisible)addIndicator(name);
  else chart.removeIndicator({id:'local_'+name});
  saveWorkspace();renderIndicatorBar();syncToolBadges();
}
function toggleAllIndicatorsVisibility(){
  const names=Object.keys(workspace.indicators||{});
  if(!names.length||!chart)return;
  const allHidden=names.every(n=>workspace.indicators[n].visible===false);
  for(const name of names){
    if(!allHidden){
      const actual=chart.getIndicators?.({id:'local_'+name})?.[0];
      if(Array.isArray(actual?.calcParams)&&actual.calcParams.length)indicatorParamCache.set(name,[...actual.calcParams]);
    }
    workspace.indicators[name].visible=allHidden;
    if(allHidden)addIndicator(name);
    else chart.removeIndicator({id:'local_'+name});
  }
  saveWorkspace();renderIndicatorBar();syncToolBadges();
  notify(allHidden?'已显示所有技术指标':'已隐藏所有技术指标');
}
function saveIndicatorPref(name, spec){
  if(!workspace||!name||!spec)return;
  workspace.indicatorPrefs=workspace.indicatorPrefs||{};
  workspace.indicatorPrefs[name]={placement:spec.placement,params:Array.isArray(spec.params)?[...spec.params]:null};
  if(spec.colors)workspace.indicatorPrefs[name].colors={...spec.colors};
  if(spec.hiddenRows)workspace.indicatorPrefs[name].hiddenRows=[...hiddenIndicatorRows(spec)];
}
function defaultIndicatorSpec(name){
  const pref=workspace?.indicatorPrefs?.[name];
  return {
    placement:pref?.placement||(priceIndicators.has(name)?'main':'sub'),
    params:Array.isArray(pref?.params)?[...pref.params]:null,
    ...(pref?.colors?{colors:{...pref.colors}}:{}),
    ...(pref?.hiddenRows?{hiddenRows:[...hiddenIndicatorRows(pref)]}:{}),
    visible:true
  };
}
function removeIndicatorByName(name){
  if(!workspace.indicators[name])return;
  saveIndicatorPref(name,workspace.indicators[name]);
  chart?.removeIndicator({id:'local_'+name});
  delete workspace.indicators[name];
  saveWorkspace();renderIndicatorBar();syncToolBadges();
}
function applyIndicatorTemplate(tpl){
  if(!chart||!tpl?.indicators)return;
  for(const old of Object.keys(workspace.indicators||{}))chart.removeIndicator({id:'local_'+old});
  workspace.indicators=structuredClone(tpl.indicators);
  for(const [name,spec] of Object.entries(workspace.indicators)){
    // Built-ins specify the studies and periods. User templates carry their own palette.
    const pref=workspace.indicatorPrefs?.[name];
    if(builtinTemplates.includes(tpl)&&pref){
      if(pref.colors)spec.colors={...pref.colors};
      copyIndicatorVisibility(name,pref,spec);
    }
    if(klinecharts.getSupportedIndicators().includes(name) && spec.visible!==false)addIndicator(name);
  }
  saveWorkspace();renderIndicatorBar();syncToolBadges();
  notify('已应用指标模板「'+tpl.name+'」');
}
function openTemplateFlyout(anchor){
  if(flyoutKey==='templates'){closeFlyout();return;}
  closeFlyout();
  const box=$('flyout');
  box.append(element('div','内置指标模板','flyout-title'));
  for(const tpl of builtinTemplates){
    box.append(button(tpl.name,()=>{applyIndicatorTemplate(tpl);closeFlyout();},'flyout-item'));
  }
  const customs=workspace.indicatorTemplates||[];
  if(customs.length){
    box.append(element('div',undefined,'flyout-sep'),element('div','自定义模板','flyout-title'));
    for(const tpl of customs){
      const rowBtn=button('',()=>{applyIndicatorTemplate(tpl);closeFlyout();},'flyout-item');
      rowBtn.append(element('span',tpl.name),element('span',Object.keys(tpl.indicators).length+' 项','flyout-meta'));
      box.append(rowBtn);
    }
  }
  box.append(element('div',undefined,'flyout-sep'));
  box.append(button('＋ 保存当前指标为模板…',()=>{
    closeFlyout();
    const body=openPanel('保存指标模板');
    const field=element('input');field.maxLength=30;field.placeholder='例如：短线突破组合';
    row(body,'模板名称',field);
    const saveBtn=button('保存模板',()=>{
      const name=field.value.trim();if(!name){field.focus();return;}
      workspace.indicatorTemplates=workspace.indicatorTemplates||[];
      workspace.indicatorTemplates=workspace.indicatorTemplates.filter(t=>t.name!==name);
      workspace.indicatorTemplates.push({id:'ctpl_'+Date.now(),name,indicators:structuredClone(workspace.indicators)});
      saveWorkspace();closePanel();notify('已保存模板「'+name+'」');
    },'primary');
    actions(body,saveBtn);
    field.onkeydown=e=>{if(e.key==='Enter'&&!isIMEEvent(e)){e.preventDefault();saveBtn.click();}};
  },'flyout-item'));
  if(customs.length){
    box.append(button('管理自定义模板…',()=>{
      closeFlyout();
      const body=openPanel('自定义指标模板');
      for(const tpl of workspace.indicatorTemplates||[]){
        row(body,tpl.name+'（'+Object.keys(tpl.indicators).join(', ')+'）',button('删除',()=>{
          workspace.indicatorTemplates=workspace.indicatorTemplates.filter(t=>t.id!==tpl.id);
          saveWorkspace();closePanel();notify('已删除模板「'+tpl.name+'」');
        },'danger'));
      }
    },'flyout-item'));
  }
  flyoutKey='templates';
  anchor.setAttribute('aria-expanded','true');
  positionFlyout(anchor,'bottom');
}

function indicatorAdjustButton(title,action){
  const btn=button('',action,'ind-chip-btn ind-adjust');
  btn.append(panelIcon('adjust'));
  btn.title=title;
  btn.setAttribute('aria-label',title);
  return btn;
}

function renderIndicatorBar(){
  const bar=$('indicator-bar');
  if(!bar||!workspace)return;
  if(!toolsReady){bar.hidden=true;return;}
  const entries=Object.entries(workspace.indicators||{});
  const activeIds=Array.isArray(workspace.activeScripts)?workspace.activeScripts:[];
  bar.replaceChildren();
  if(!entries.length && !activeIds.length){bar.hidden=true;return;}
  bar.hidden=false;
  for(const [name,spec] of entries){
    const hidden=spec.visible===false;
    const chip=element('div',undefined,'ind-chip'+(hidden?' is-hidden':''));
    chip.append(element('span',name,'ind-chip-name'));
    const actual=chart?.getIndicators?.({id:'local_'+name})?.[0];
    if(Array.isArray(actual?.calcParams)&&actual.calcParams.length)indicatorParamCache.set(name,[...actual.calcParams]);
    const params=spec.params||actual?.calcParams||indicatorParamCache.get(name)||defaultIndicatorParams[name];
    if(Array.isArray(params)&&params.length){
      const label=element('span',undefined,'ind-chip-params');
      const hidden=hiddenIndicatorRows(spec);
      params.forEach((value,i)=>{
        if(i)label.append(' · ');
        if(variableIndicators.has(name)&&hidden.has('line'+i))label.append(element('s',value));
        else label.append(String(value));
      });
      chip.append(label);
    }
    const eye=button('',()=>toggleIndicatorVisibility(name),'ind-chip-btn eye-btn');
    eye.append(eyeIconSvg(!hidden));
    eye.title=hidden?'显示 '+name:'隐藏 '+name+'（保留参数）';
    eye.setAttribute('aria-label',eye.title);
    const adjust=indicatorAdjustButton(name+' 参数、颜色与位置',()=>indicatorOptions(name));
    const del=button('×',()=>removeIndicatorByName(name),'ind-chip-btn danger');
    del.title='移除 '+name;
    del.setAttribute('aria-label',del.title);
    chip.append(eye,adjust,del);
    bar.append(chip);
  }
  for(const sid of activeIds){
    const rt=currentScriptRun(sid);
    const title=rt?.result?.title||rt?.script?.name||scriptCatalogCache.find(s=>s.id===sid)?.name||sid;
    const bt=rt?.result?.backtest;
    const chip=element('div',undefined,'ind-chip is-script');
    const nameEl=element('span',title,'ind-chip-name');
    nameEl.style.cursor='pointer';
    nameEl.title='点击打开策略代码与回测详情';
    nameEl.onclick=()=>openScriptStudio(sid);
    chip.append(nameEl);
    if(bt){
      const retStr=(bt.totalReturnPct>=0?'+':'')+(Math.abs(bt.totalReturnPct)<0.05?bt.totalReturnPct:bt.totalReturnPct.toFixed(1))+'%';
      const meta=element('span',retStr+' · 胜率'+bt.winRatePct+'%','ind-chip-params');
      meta.style.color=bt.totalReturnPct>=0?'var(--candle-up)':'var(--candle-down)';
      meta.style.cursor='pointer';
      meta.onclick=()=>openScriptStudio(sid);
      chip.append(meta);
    }
    const state=rt?.error?'重算失败':rt?.loading?'计算中…':rt?.result?'快照 '+scriptTime(rt.calculatedAt):'待运行';
    const statusLabel=button(state,()=>openScriptStudio(sid),'ind-chip-params');
    statusLabel.style.height='18px';
    statusLabel.style.padding='0 2px';
    statusLabel.title=rt?.error||(rt?.result?'快照计算于 '+new Date(rt.calculatedAt).toLocaleString('zh-CN')+'，行情更新后请重新运行':'打开策略工作室');
    chip.append(statusLabel);
    const editBtn=indicatorAdjustButton('编辑脚本与回测',()=>openScriptStudio(sid));
    const delBtn=button('×',()=>unloadCustomScript(sid),'ind-chip-btn danger');
    delBtn.title='从图表卸载策略';
    chip.append(editBtn,delBtn);
    bar.append(chip);
  }
  bar.append(element('div',undefined,'ind-bar-spacer'));
  if(entries.length){
    const allHidden=entries.every(([,s])=>s.visible===false);
    const toggleAll=button(allHidden?'全部显示':'全部隐藏',toggleAllIndicatorsVisibility,'ind-bar-act');
    bar.append(toggleAll);
  }
  const tplBtn=button('模板 ▾',e=>{e.stopPropagation();openTemplateFlyout(tplBtn);},'ind-bar-act');
  tplBtn.id='indicator-templates';
  tplBtn.setAttribute('aria-haspopup','menu');
  bar.append(tplBtn);
}

/* ============ 自定义策略与指标工作室（Pine v5 常用子集 + Python 双模式 + K 线信号与回测） ============ */
let scriptCatalogCache=[];
const scriptRuntimeMap=new Map();
// Keep unsaved edits separate from the sources that may be auto-run on a new chart.
const scriptDrafts=new Map();
const sameScriptCode=(a,b)=>a?.lang===b?.lang && a?.code===b?.code;
const scriptTime=ts=>new Date(ts).toLocaleTimeString('zh-CN',{hour12:false});
function currentScriptRun(sid){
  const run=scriptRuntimeMap.get(sid);
  if(!run||run.owner!==view||run.source!==view?.source||run.symbol!==view?.symbol||run.period!==period)return null;
  const saved=scriptCatalogCache.find(s=>s.id===sid);
  return run.script&&!sameScriptCode(saved,run.script)?null:run;
}
function updateScriptStatus(sid){
  renderIndicatorBar();
  $('panel-body')?.querySelector('.studio-results')?.refresh?.(sid);
}
function invalidateScript(sid){
  scriptRuntimeMap.delete(sid);
  removeScriptFromChart(sid);
  updateScriptStatus(sid);
}

function scriptIndName(sid){return 'KLYNC_S_'+String(sid).replace(/[^A-Za-z0-9_]/g,'_');}
function removeScriptFromChart(sid){
  if(!chart)return;
  const indId='script_'+sid;
  try{chart.removeIndicator({id:indId});}catch{}
  try{chart.removeIndicator({paneId:'script_pane_'+sid,id:indId});}catch{}
}
function unloadCustomScript(sid){
  workspace.activeScripts=(workspace.activeScripts||[]).filter(x=>x!==sid);
  invalidateScript(sid);
  saveWorkspace();syncToolBadges();
}

function applyScriptResultToChart(scriptObj, res){
  if(!chart || !view || !res)return;
  const sid=scriptObj.id, indName=scriptIndName(sid), indId='script_'+sid;
  const tsList=res.barTimestamps||[];
  const tsToIdx=new Map();
  for(let i=0;i<tsList.length;i++)tsToIdx.set(tsList[i],i);
  const plots=Array.isArray(res.plots)?res.plots:[];
  const hlines=Array.isArray(res.hlines)?res.hlines:[];
  const markers=Array.isArray(res.markers)?res.markers:[];
  const segments=(Array.isArray(res.segments)?res.segments:[]).map(s=>({
    ...s, ts1:tsList[s.i1], ts2:tsList[s.i2]
  })).filter(s=>s.ts1!==undefined && s.ts2!==undefined);
  const boxes=(Array.isArray(res.boxes)?res.boxes:[]).map(b=>({
    ...b, ts1:tsList[b.i1], ts2:tsList[b.i2]
  })).filter(b=>b.ts1!==undefined && b.ts2!==undefined);
  const markersByTs=new Map();
  for(const m of markers){
    const ts=tsList[m.index];
    if(ts!==undefined){
      if(!markersByTs.has(ts))markersByTs.set(ts,[]);
      markersByTs.get(ts).push(m);
    }
  }
  const figures=plots.map(p=>({
    key:p.key, title:(p.title||p.key)+' ',
    type:p.style==='bar'?'bar':'line',
    styles:()=>({color:p.color||'#38bdf8',size:p.width||1.8,style:'solid'})
  }));
  klinecharts.registerIndicator({
    name:indName,
    shortName:(res.title||scriptObj.name||'策略').slice(0,16),
    series:res.overlay?'price':'normal',
    precision:res.overlay?resolvePricePrecision(view.source,view.latest?.close):2,
    figures,
    calc:kList=>kList.map(k=>{
      const idx=tsToIdx.get(k.timestamp);
      const row={};
      if(idx!==undefined){
        for(const p of plots){
          const v=p.values?.[idx];
          if(v!==null && v!==undefined && Number.isFinite(v))row[p.key]=v;
        }
      }
      return row;
    }),
    draw:({ctx,chart:ch,bounding,xAxis,yAxis})=>{
      if(!ctx||!bounding)return false;
      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left,bounding.top,bounding.width,bounding.height);
      ctx.clip();
      const needChartIdx=(boxes.length||segments.length)&&res.overlay;
      let chartIdxByTs=null;
      if(needChartIdx){
        chartIdxByTs=new Map();
        const dlist=ch.getDataList?.()||[];
        for(let i=0;i<dlist.length;i++)chartIdxByTs.set(dlist[i].timestamp,i);
      }
      // 0a. 半透明区间框（如缠论中枢 [ZD, ZG]）
      if(boxes.length && chartIdxByTs){
        ctx.font='600 10px -apple-system,"PingFang SC",sans-serif';
        ctx.textAlign='left';
        ctx.textBaseline='top';
        for(const b of boxes){
          const ci1=chartIdxByTs.get(b.ts1), ci2=chartIdxByTs.get(b.ts2);
          if(ci1===undefined||ci2===undefined)continue;
          const x1=xAxis.convertToPixel(ci1), x2=xAxis.convertToPixel(ci2);
          const yTop=yAxis.convertToPixel(b.high), yBot=yAxis.convertToPixel(b.low);
          if(!Number.isFinite(x1)||!Number.isFinite(x2)||!Number.isFinite(yTop)||!Number.isFinite(yBot))continue;
          const rx=Math.min(x1,x2), rw=Math.max(4,Math.abs(x2-x1));
          const ry=Math.min(yTop,yBot), rh=Math.max(2,Math.abs(yBot-yTop));
          if(rx+rw<bounding.left||rx>bounding.left+bounding.width)continue;
          ctx.fillStyle=b.fill||'rgba(167,139,250,0.11)';
          ctx.fillRect(rx,ry,rw,rh);
          ctx.strokeStyle=b.color||'#a78bfa';
          ctx.lineWidth=1;
          ctx.setLineDash([4,3]);
          ctx.strokeRect(rx+0.5,ry+0.5,rw-1,rh-1);
          ctx.setLineDash([]);
          if(b.label && rw>=44){
            ctx.fillStyle=b.color||'#a78bfa';
            ctx.fillText(b.label,Math.max(bounding.left+4,rx+5),ry+4);
          }
        }
      }
      // 0b. 折线段（如缠论确认笔/未完成笔）
      if(segments.length && chartIdxByTs){
        for(const s of segments){
          const ci1=chartIdxByTs.get(s.ts1), ci2=chartIdxByTs.get(s.ts2);
          if(ci1===undefined||ci2===undefined)continue;
          const x1=xAxis.convertToPixel(ci1), y1=yAxis.convertToPixel(s.p1);
          const x2=xAxis.convertToPixel(ci2), y2=yAxis.convertToPixel(s.p2);
          if(!Number.isFinite(x1)||!Number.isFinite(y1)||!Number.isFinite(x2)||!Number.isFinite(y2))continue;
          if(Math.max(x1,x2)<bounding.left-8||Math.min(x1,x2)>bounding.left+bounding.width+8)continue;
          ctx.strokeStyle=s.color||'#f59e0b';
          ctx.lineWidth=s.width||1.8;
          ctx.setLineDash(s.dashed?[5,4]:[]);
          ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
          ctx.setLineDash([]);
          if(!s.dashed){
            ctx.fillStyle=s.color||'#f59e0b';
            ctx.beginPath();ctx.arc(x2,y2,2.4,0,Math.PI*2);ctx.fill();
          }
        }
      }
      // 1. 水平参考线（hline）
      for(const hl of hlines){
        const y=yAxis.convertToPixel(hl.price);
        if(!Number.isFinite(y)||y<bounding.top||y>bounding.top+bounding.height)continue;
        ctx.strokeStyle=hl.color||'#64748b';
        ctx.lineWidth=1;
        ctx.setLineDash([4,4]);
        ctx.beginPath();ctx.moveTo(bounding.left,y);ctx.lineTo(bounding.left+bounding.width,y);ctx.stroke();
        ctx.setLineDash([]);
        if(hl.title){
          ctx.font='600 10px -apple-system,sans-serif';
          ctx.fillStyle=hl.color||'#94a3b8';
          ctx.fillText(hl.title,bounding.left+6,y-3);
        }
      }
      // 2. K 线买卖信号箭头与标签（plotshape / strategy.entry / ctx.buy & sell）
      if(markersByTs.size && res.overlay){
        const list=ch.getDataList?.()||[];
        const range=ch.getVisibleRange?.();
        const from=Math.max(0,(range?.from??0)-2), to=Math.min(list.length-1,(range?.to??list.length-1)+2);
        ctx.font='700 10px -apple-system,"PingFang SC",sans-serif';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        for(let i=from;i<=to;i++){
          const bar=list[i];
          const ms=bar && markersByTs.get(bar.timestamp);
          if(!ms)continue;
          const x=xAxis.convertToPixel(i);
          if(!Number.isFinite(x)||x<bounding.left-12||x>bounding.left+bounding.width+12)continue;
          for(let k=0;k<ms.length;k++){
            const mk=ms[k], above=mk.position==='above';
            const anchorY=yAxis.convertToPixel(above?bar.high:bar.low);
            if(!Number.isFinite(anchorY))continue;
            const y=above?(anchorY-16-k*18):(anchorY+16+k*18);
            const label=(above?'▼ ':'▲ ')+(mk.text||'');
            const w=Math.max(26,ctx.measureText(label).width+10), h=16, rx=x-w/2, ry=y-h/2;
            ctx.fillStyle=mk.color||(above?'#f23645':'#10d98e');
            ctx.beginPath();
            if(ctx.roundRect)ctx.roundRect(rx,ry,w,h,4);
            else ctx.rect(rx,ry,w,h);
            ctx.fill();
            ctx.fillStyle='#ffffff';
            ctx.fillText(label,x,y+0.5);
          }
        }
      }
      ctx.restore();
      return false;
    }
  });
  removeScriptFromChart(sid);
  const paneId=res.overlay?'candle_pane':('script_pane_'+sid);
  chart.createIndicator({name:indName,id:indId,paneId},true,res.overlay?undefined:{id:paneId,height:118});
}

async function runScriptForChart(script,manual=false){
  const {id:sid,lang,code}=script;
  const run={owner:view,source:view.source,symbol:view.symbol,period,script:{...script},loading:true};
  scriptRuntimeMap.set(sid,run);
  removeScriptFromChart(sid);
  updateScriptStatus(sid);
  try{
    const res=await backendCall({op:'run_script',lang,code,source:run.source,symbol:run.symbol,period:run.period});
    // A later run, unload, edit or chart switch cancels this completion.
    if(currentScriptRun(sid)!==run)return false;
    if(!res?.barTimestamps?.length)throw new Error('未收到有效的策略行情数据');
    applyScriptResultToChart(script,res);
    run.result=res;
    run.calculatedAt=Date.now();
    if(manual && !workspace.activeScripts?.includes(sid)){
      (workspace.activeScripts??=[]).push(sid);
      saveWorkspace();
    }
    return true;
  }catch(e){
    if(currentScriptRun(sid)!==run)return false;
    run.error=e.message||'策略运行失败';
    return false;
  }finally{
    if(currentScriptRun(sid)===run){
      run.loading=false;
      updateScriptStatus(sid);
      syncToolBadges();
    }
  }
}

async function refreshActiveCustomScripts(){
  const activeIds=Array.isArray(workspace?.activeScripts)?[...workspace.activeScripts]:[];
  if(!activeIds.length||!view||!chart)return;
  const snapView=view, snapPeriod=period;
  if(!scriptCatalogCache.length){
    try{
      const r=await backendCall({op:'list_scripts'});
      if(view!==snapView||period!==snapPeriod)return;
      scriptCatalogCache=Array.isArray(r?.items)?r.items:[];
    }catch(e){
      if(view===snapView&&period===snapPeriod)notify('策略自动加载失败：'+e.message);
      return;
    }
  }
  for(const sid of activeIds){
    if(view!==snapView||period!==snapPeriod)return;
    if(!workspace.activeScripts?.includes(sid))continue;
    const sc=scriptCatalogCache.find(x=>x.id===sid);
    if(!sc)continue;
    await runScriptForChart(sc);
  }
}

async function openScriptStudio(focusId=null){
  const body=openPanel('自定义策略与指标（Pine / Python）',true);
  const loading=element('p','正在加载本地脚本库…','hint');
  body.append(loading);
  try{
    const res=await backendCall({op:'list_scripts'});
    if(!loading.isConnected)return;
    scriptCatalogCache=Array.isArray(res?.items)?res.items:[];
  }catch(e){
    if(!loading.isConnected)return;
    body.replaceChildren(element('p','脚本库读取失败：'+e.message,'studio-err'));
    return;
  }
  const studioItems=()=>[...scriptCatalogCache,...[...scriptDrafts.values()].filter(d=>!scriptCatalogCache.some(s=>s.id===d.id))];
  let rememberDraft=()=>{};
  let curId=(focusId && scriptCatalogCache.some(x=>x.id===focusId))
    ? focusId
    : ((workspace.activeScripts||[])[0] || scriptCatalogCache[0]?.id || null);

  const wrap=element('div',undefined,'studio-wrap');
  const side=element('div',undefined,'studio-side');
  const newRow=element('div',undefined,'studio-new-row');
  const listEl=element('div',undefined,'studio-list');
  const main=element('div',undefined,'studio-main');

  const createNew=lang=>{
    rememberDraft();
    const id='usr_'+Date.now().toString(36);
    const tpl=lang==='python'
      ? '# Python 自定义策略\nctx.overlay = True\nfast = ta.ema(close, 10)\nslow = ta.ema(close, 20)\nctx.plot(fast, title="EMA10", color="#38bdf8", width=2)\nctx.plot(slow, title="EMA20", color="#f59e0b", width=2)\nctx.buy(ta.crossover(fast, slow), label="买")\nctx.sell(ta.crossunder(fast, slow), label="卖")\n'
      : '//@version=5\nstrategy("我的 Pine 策略", overlay=true)\nfast = ta.ema(close, 9)\nslow = ta.ema(close, 21)\nplot(fast, title="EMA9", color=color.aqua, linewidth=2)\nplot(slow, title="EMA21", color=color.orange, linewidth=2)\nif ta.crossover(fast, slow)\n    strategy.entry("Long", strategy.long)\nif ta.crossunder(fast, slow)\n    strategy.close("Long")\n';
    const item={id,name:lang==='python'?'新建 Python 策略':'新建 Pine 策略',lang,builtin:false,code:tpl};
    scriptDrafts.set(id,item);
    curId=id;
    renderStudio();
  };
  newRow.append(button('＋ Pine',()=>createNew('pine')),button('＋ Python',()=>createNew('python')));
  side.append(newRow,listEl);
  wrap.append(side,main);
  const disclaimer=element('div','⚠️ 免责声明：Klync 仅为本地看盘工具，内置策略模板与回测结果仅供功能测试与语法演示，不构成任何投资建议，盈亏自负。','status-banner');
  body.replaceChildren(disclaimer,wrap);

  function renderBacktestBox(parent, run){
    const bt=run.result.backtest;
    if(!bt)return;
    const box=element('div',undefined,'bt-box');
    const hd=element('div',undefined,'bt-head');
    hd.append(
      element('span','策略回测统计（'+run.symbol+' · '+run.period+' · 买卖各收 0.05%）'),
      element('span',bt.openPosition?('持仓浮动盈亏 '+(bt.openPosition.unrealizedPct>=0?'+':'')+bt.openPosition.unrealizedPct+'%'):'当前空仓','sub')
    );
    const kpis=element('div',undefined,'bt-kpis');
    const addKpi=(lbl,val,cls='')=>{
      const c=element('div',undefined,'bt-kpi');
      const b=element('b',val,cls);
      c.append(element('span',lbl),b);
      kpis.append(c);
    };
    addKpi('总收益率',(bt.totalReturnPct>=0?'+':'')+bt.totalReturnPct+'%',bt.totalReturnPct>=0?'positive':'negative');
    addKpi('胜率',bt.winRatePct+'% ('+bt.winCount+'胜/'+bt.lossCount+'负)');
    addKpi('最大回撤',(bt.maxDrawdownPct>0?'-':'')+bt.maxDrawdownPct+'%',bt.maxDrawdownPct>15?'negative':'');
    const pf=!bt.tradeCount?'—':bt.lossCount===0?'无亏损':('PF '+bt.profitFactor);
    addKpi('交易笔数 / 盈利因子',bt.tradeCount+' 笔 · '+pf);
    box.append(hd,kpis);

    if(bt.trades?.length){
      const tw=element('div',undefined,'bt-table-wrap');
      const tbl=element('table',undefined,'bt-table');
      const thead=element('thead'), hr=element('tr');
      for(const h of ['买入时间','买入价','卖出时间','卖出价','盈亏 %','持仓 K 线'])hr.append(element('th',h));
      thead.append(hr);
      const tbody=element('tbody');
      const fmtT=ts=>new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(ts);
      for(const tr of [...bt.trades].reverse()){
        const rowEl=element('tr');
        const pEl=element('td',(tr.pnlPct>=0?'+':'')+tr.pnlPct+'%',tr.pnlPct>=0?'positive':'negative');
        rowEl.append(
          element('td',fmtT(tr.entryTime)),
          element('td',formatPrice(tr.entryPrice,run.source)),
          element('td',fmtT(tr.exitTime)),
          element('td',formatPrice(tr.exitPrice,run.source)),
          pEl,
          element('td',tr.barsHeld+' 根')
        );
        tbody.append(rowEl);
      }
      tbl.append(thead,tbody);tw.append(tbl);box.append(tw);
    }
    parent.append(box);
  }

  function renderStudio(errMsg=''){
    listEl.replaceChildren();
    const activeSet=new Set(workspace.activeScripts||[]);
    for(const item of studioItems()){
      const btn=button('',()=>{rememberDraft();curId=item.id;renderStudio();},'studio-item');
      btn.setAttribute('aria-current',String(item.id===curId));
      const draft=scriptDrafts.get(item.id);
      const nm=element('span',(draft?'* ':'')+(draft?.name||item.name),'studio-item-name');
      const badges=element('span',undefined,'studio-badges');
      if(activeSet.has(item.id))badges.append(element('span',undefined,'studio-on-dot'));
      badges.append(element('span',item.lang==='python'?'Py':'Pine','lang-pill '+(item.lang==='python'?'is-py':'is-pine')));
      btn.append(nm,badges);
      listEl.append(btn);
    }

    main.replaceChildren();
    rememberDraft=()=>{};
    const cur=scriptDrafts.get(curId)||scriptCatalogCache.find(x=>x.id===curId);
    if(!cur){main.append(element('p','点击左侧 ＋ 新建 Pine 或 Python 策略。','hint'));return;}

    const toolbar=element('div',undefined,'studio-toolbar');
    const nameIn=element('input');nameIn.value=cur.name;nameIn.placeholder='策略名称';nameIn.maxLength=40;
    const langTag=element('span',cur.lang==='python'?'Python 3':'Pine v5','lang-pill '+(cur.lang==='python'?'is-py':'is-pine'));
    const errBox=element('div',errMsg,'studio-err');errBox.hidden=!errMsg;
    const editor=element('textarea',undefined,'studio-editor');
    editor.value=cur.code;editor.spellcheck=false;
    const results=element('div',undefined,'studio-results');
    const readDraft=()=>({...cur,name:nameIn.value,code:editor.value});
    rememberDraft=()=>{
      const draft=readDraft(),saved=scriptCatalogCache.find(s=>s.id===cur.id);
      if(saved&&draft.name===saved.name&&sameScriptCode(saved,draft))scriptDrafts.delete(cur.id);
      else scriptDrafts.set(cur.id,draft);
    };
    editor.oninput=nameIn.oninput=()=>{rememberDraft();results.refresh(cur.id);};

    const persistCurrent=async()=>{
      rememberDraft();
      const draft=readDraft(),{id,lang,code}=draft;
      const name=draft.name.trim()||scriptCatalogCache.find(s=>s.id===id)?.name;
      if(!name)throw new Error('请输入脚本名称');
      const saved=await backendCall({op:'save_script',id,name,lang,code});
      const item=saved?.items?.find(s=>s.id===id);
      if(!item)throw new Error('脚本保存失败，请重试');
      scriptCatalogCache=saved.items;
      const latest=scriptDrafts.get(id);
      if(latest?.name===draft.name&&sameScriptCode(latest,draft))scriptDrafts.delete(id);
      if(!sameScriptCode(scriptRuntimeMap.get(id)?.script,item))invalidateScript(id);
      return item;
    };

    const runBtn=button('运行并加载到图表',async()=>{
      runBtn.disabled=true;errBox.hidden=true;
      const owner=view,snapPeriod=period;
      try{
        const item=await persistCurrent();
        if(!owner||owner!==view||period!==snapPeriod)throw new Error('图表已切换，请重新运行');
        if(await runScriptForChart(item,true))notify('策略「'+item.name+'」已加载到图表');
        if(editor.isConnected)renderStudio();
      }catch(e){
        errBox.textContent=e.message;errBox.hidden=false;
      }finally{runBtn.disabled=false;}
    },'primary');

    const saveBtn=button('仅保存',async()=>{
      try{
        const item=await persistCurrent();
        notify('已保存脚本「'+item.name+'」');
        if(editor.isConnected)renderStudio();
      }
      catch(e){errBox.textContent=e.message;errBox.hidden=false;}
    });

    const isLoaded=activeSet.has(cur.id);
    const unloadBtn=button('卸载',()=>{rememberDraft();unloadCustomScript(cur.id);renderStudio();});
    unloadBtn.disabled=!isLoaded;

    const delBtn=button(cur.builtin?'恢复默认':'删除',async()=>{
      try{
        const r=await backendCall({op:'delete_script',id:cur.id});
        scriptCatalogCache=Array.isArray(r?.items)?r.items:[];
        scriptDrafts.delete(cur.id);
        if(!cur.builtin && activeSet.has(cur.id))unloadCustomScript(cur.id);
        else invalidateScript(cur.id);
        if(!editor.isConnected)return;
        if(!cur.builtin)curId=scriptCatalogCache[0]?.id||null;
        notify(cur.builtin?'已恢复模板默认代码':'已删除脚本');
        renderStudio();
      }catch(e){errBox.textContent=e.message;errBox.hidden=false;}
    },'danger');

    toolbar.append(nameIn,langTag,runBtn,saveBtn,unloadBtn,delBtn);

    editor.onkeydown=e=>{
      if(isIMEEvent(e)||e.altKey||e.repeat&&e.ctrlKey)return;
      if((e.metaKey||e.ctrlKey) && e.key==='Enter'){e.preventDefault();runBtn.click();return;}
      if(e.key==='Tab'){
        e.preventDefault();
        const s=editor.selectionStart, end=editor.selectionEnd;
        editor.value=editor.value.slice(0,s)+'    '+editor.value.slice(end);
        editor.selectionStart=editor.selectionEnd=s+4;
        editor.oninput();
      }
    };

    const hintTxt=cur.lang==='python'
      ? 'Python 接口：bars / open / high / low / close / volume / ta (sma, ema, rsi, macd, bb, atr, supertrend, crossover, crossunder) / ctx.overlay / ctx.plot / ctx.hline / ctx.segment / ctx.box / ctx.marker / ctx.buy / ctx.sell · 按 ⌘↵ 运行'
      : 'Pine v5 常用子集：indicator / strategy / input.int / input.float / ta.sma / ta.ema / ta.rsi / ta.macd / ta.bb / ta.atr / ta.supertrend / ta.crossover / ta.crossunder / plot / hline / plotshape / strategy.entry / strategy.close · 按 ⌘↵ 运行';
    const hint=element('div',hintTxt+(cur.lang==='pine'?' · 仅做多，if 内仅支持下单和平仓':' · 逐根取指标值请用 series.values[i]'),'studio-hint');
    main.append(toolbar,editor,errBox,hint,results);
    results.refresh=sid=>{
      if(sid!==cur.id)return;
      const rt=currentScriptRun(sid);
      const draft=scriptDrafts.get(sid);
      results.replaceChildren();
      errBox.textContent=errMsg||(!draft&&rt?.error?'策略运行失败：'+rt.error:'');
      errBox.hidden=!errBox.textContent;
      if(draft){
        results.append(element('p','草稿未保存，本次使用期间切换脚本会保留。运行后查看新结果。','studio-hint'));
      }else if(rt?.loading){
        results.append(element('p','正在计算 '+rt.symbol+' · '+rt.period+'…','studio-hint'));
      }else if(rt?.result){
        const last=new Date(rt.result.barTimestamps.at(-1)).toLocaleString('zh-CN',{hour12:false});
        const at=new Date(rt.calculatedAt).toLocaleString('zh-CN',{hour12:false});
        results.append(element('p',rt.source+' · '+rt.symbol+' · '+rt.period+' · 快照计算于 '+at+'，末根 K 线时间 '+last+'。行情更新后请重新运行。','studio-hint'));
        if(rt.result.backtest)renderBacktestBox(results,rt);
        else if(rt.result.segments?.length||rt.result.boxes?.length||rt.result.markers?.length){
          results.append(element('p','已叠加至图表：'+(rt.result.segments?.length||0)+' 条笔折线 · '+(rt.result.boxes?.length||0)+' 个中枢区间 · '+(rt.result.markers?.length||0)+' 个信号标记。','hint'));
        }
      }else if(isLoaded&&!rt?.error){
        results.append(element('p','当前图表和脚本版本暂无结果，请重新运行。','studio-hint'));
      }
    };
    results.refresh(cur.id);
  }
  renderStudio();
}

function showIndicators(){
  indicatorBrowser();
}
function indicatorBrowser({scope='all',query='',top=0,order}={}){
  const {nav,page,link,reveal}=panelBrowser('技术指标','indicator-browser');
  // 打开时优先显示已启用项，勾选和编辑期间不重排。
  const names=order||[...klinecharts.getSupportedIndicators()].sort((a,b)=>
    Number(!!workspace.indicators[b])-Number(!!workspace.indicators[a]));
  const labels={all:'全部指标',enabled:'已启用',main:'主图叠加',sub:'独立副图'};
  const placement=name=>workspace.indicators[name]?.placement||defaultIndicatorSpec(name).placement;
  const matches=(name,id)=>id==='all'||(id==='enabled'?!!workspace.indicators[name]:placement(name)===id);
  nav.prepend(element('div','指标分类','panel-caption'));
  const tabs={};
  for(const [id,label] of Object.entries(labels)){
    tabs[id]=link(id,label,id,scope===id,()=>{
      scope=id;list.scrollTop=0;draw();
    },0);
  }
  const {box,input}=panelSearch('搜索指标名称或缩写',()=>{list.scrollTop=0;draw();});
  input.value=query;
  const list=element('div',undefined,'panel-results');
  const footer=element('div',undefined,'panel-summary');
  footer.setAttribute('role','status');
  page.append(box,list,footer);
  function openOptions(name){
    const previous={scope,query:input.value,top:list.scrollTop,order:names};
    indicatorOptions(name,()=>indicatorBrowser(previous));
  }
  function indicatorRow(name){
    const spec=workspace.indicators[name];
    const wrap=element('div',undefined,'ind-row');
    wrap.dataset.indicator=name;
    const label=element('label',undefined,'ind-label');
    const check=checkbox(!!spec,enabled=>{
      if(enabled){
        workspace.indicators[name]=defaultIndicatorSpec(name);addIndicator(name);
        saveWorkspace();renderIndicatorBar();syncToolBadges();
      }else removeIndicatorByName(name);
      draw();
    });
    check.className='panel-check';
    const info=element('span',undefined,'indicator-name');
    const title=element('span');
    title.append(element('b',name),element('span',indicatorNames[name]||''));
    const params=(spec||defaultIndicatorSpec(name)).params||defaultIndicatorParams[name];
    const desc=[placement(name)==='main'?'主图':'副图'];
    if(params?.length)desc.push(params.join(' · '));
    if(spec?.visible===false)desc.push('已隐藏');
    const meta=element('small',desc.join(' · '));meta.title=meta.textContent;
    info.append(title,meta);
    label.append(check,info);wrap.append(label);
    if(spec){
      const hidden=spec.visible===false;
      const toggle=button(hidden?'显示':'隐藏',()=>{toggleIndicatorVisibility(name);draw();},'panel-text ind-toggle');
      toggle.prepend(eyeIconSvg(!hidden));
      const edit=button('参数与颜色',()=>openOptions(name),'ind-edit');
      toggle.setAttribute('aria-label',toggle.textContent+' '+name);
      edit.setAttribute('aria-label',name+' 参数、颜色与显示位置');
      wrap.append(toggle,edit);
    }
    return wrap;
  }
  function draw(){
    for(const [id,tab] of Object.entries(tabs)){
      tab.setAttribute('aria-pressed',String(scope===id));
      tab.querySelector('small').textContent=names.filter(n=>matches(n,id)).length;
    }
    const filter=input.value.trim().toLowerCase();
    const shown=names.filter(n=>matches(n,scope)&&(n+' '+(indicatorNames[n]||'')).toLowerCase().includes(filter));
    const active=document.activeElement;
    const focused=active?.closest?.('[data-indicator]')?.dataset.indicator;
    const scroll=list.scrollTop;
    list.replaceChildren(...shown.map(indicatorRow));
    if(!shown.length)list.append(element('p',filter?'没有匹配的指标，试试名称或缩写':scope==='enabled'?'尚未启用指标，可在「全部指标」中勾选':'当前分类没有指标','empty'));
    footer.replaceChildren(element('span',labels[scope]+' · '+shown.length+' 项'),element('span','取消勾选移除指标，隐藏可保留配置'));
    list.scrollTop=scroll;
    if(focused){
      const row=list.children[shown.indexOf(focused)];
      const target=active.classList.contains('ind-toggle')?'.ind-toggle':'input';
      (row?.querySelector(target)||input).focus({preventScroll:true});
    }
  }
  draw();list.scrollTop=top;reveal();
}
// Parameter order follows the chart engine. Some inputs are shared by several
// figures, while a line such as DIF needs two periods of its own.
const sharedIndicatorParams={
  BOLL:['周期','标准差倍数'],BBI:['周期 1','周期 2','周期 3','周期 4'],
  SAR:['初始值 %','步长 %','最大值 %'],KDJ:['回看周期'],BRAR:['周期'],
  DMI:['周期','平滑周期'],AO:['短周期','长周期']
};
const indicatorLineParams={
  SMA:[['周期','权重']],MACD:[['快线','慢线'],['信号周期']],DMA:[['短周期','长周期'],['平滑周期']],
  KDJ:[['平滑周期'],['平滑周期'],[]],OBV:[[],['均线周期']]
};
function indicatorEditor(body,name,spec,defaults,values,err){
  const variable=variableIndicators.has(name);
  const hidden=hiddenIndicatorRows(spec);
  const base=chart.getStyles().indicator;
  const heading=sectionTitle(body,variable?'周期与颜色':defaults.length?'参数与颜色':'指标颜色');
  const palette=element('div',undefined,'indicator-palette');
  const grid=element('div',undefined,'indicator-lines');
  const lines=[],marks=[];
  const fields=()=>[...lines,...marks];
  let active=null;
  const mixer=colorMixer(color=>{if(active)update(active,color);},'indicator-mixer');
  function show(field){
    active?.picker.setAttribute('aria-expanded','false');
    active=field;
    mixer.box.hidden=!field;
    if(!field){palette.append(mixer.box);return;}
    field.picker.setAttribute('aria-expanded','true');
    field.cell.after(mixer.box);
    mixer.sync(field.label.textContent,field.color||field.fallback);
    mixer.box.scrollIntoView?.({block:'nearest'});
  }
  function update(field,color){
    const {hex,picker,reset,label,fallback}=field;
    field.color=color;
    const current=color||fallback;
    hex.value=current.toUpperCase();
    hex.removeAttribute('aria-invalid');
    reset.disabled=!color;
    picker.style.setProperty('--swatch',current);
    if(active===field)mixer.sync(label.textContent,current);
  }
  function parameter(parent,label,value){
    const group=element('label',label,'indicator-value');
    const input=element('input',undefined,'indicator-param');
    const fractional=name==='SAR'||label==='标准差倍数'||label==='权重';
    input.type='number';input.step=fractional?'any':'1';input.min=fractional?'0':'1';
    input.value=value??'';input.autocomplete='off';input.required=true;
    input.oninput=()=>{input.removeAttribute('aria-invalid');err.textContent='';};
    group.append(input);parent.append(group);
    return input;
  }
  function colorRow(parent,key,title,original,shown=!hidden.has(key)){
    // SAR uses translucent RGB defaults. Only explicit edits become opaque hex overrides.
    const fallback=isHexColor(original)?original:'#'+original.match(/\d+/g).slice(0,3)
      .map(x=>Number(x).toString(16).padStart(2,'0')).join('');
    const cell=element('div',undefined,'candle-field indicator-color');
    cell.dataset.indColor=key;
    const label=element('span',title,'indicator-series');
    const params=element('div',undefined,'indicator-values');
    const hex=element('input');
    hex.type='text';hex.maxLength=7;hex.spellcheck=false;hex.autocomplete='off';
    const picker=button('',()=>show(active===field?null:field),'candle-swatch');
    picker.setAttribute('aria-expanded','false');picker.setAttribute('aria-controls',mixer.box.id);
    const reset=button('↺',()=>{update(field,null);err.textContent='';},'panel-text indicator-reset');
    const eye=button('',()=>{field.shown=!field.shown;updateEye();},'panel-text indicator-eye');
    const field={cell,label,params,hex,picker,reset,fallback,shown};
    function updateEye(){
      if(eye.getAttribute('aria-pressed')!==String(field.shown))eye.replaceChildren(eyeIconSvg(field.shown));
      eye.title=(field.shown?'隐藏 ':'显示 ')+label.textContent;
      eye.setAttribute('aria-label',eye.title);
      eye.setAttribute('aria-pressed',String(field.shown));
      cell.classList.toggle('is-hidden',!field.shown);
    }
    function rename(text){
      label.textContent=text;
      updateEye();
      hex.setAttribute('aria-label',text+' 色值，六位十六进制');
      picker.title='选择 '+text+' 颜色';picker.setAttribute('aria-label',picker.title);
      reset.title='恢复 '+text+' 默认颜色';reset.setAttribute('aria-label',reset.title);
      if(active===field)mixer.sync(text,field.color||field.fallback);
    }
    field.rename=rename;
    rename(title);
    hex.onfocus=()=>{if(active&&active!==field)show(field);};
    hex.oninput=()=>{
      const color='#'+hex.value.trim().replace(/^#/,'').toLowerCase();
      if(isHexColor(color)){update(field,color);err.textContent='';}
      else{hex.setAttribute('aria-invalid','true');reset.disabled=false;}
    };
    hex.onkeydown=e=>{
      if(isIMEEvent(e))return;
      if(e.key==='Escape'||e.key==='Enter'){
        e.stopPropagation();e.preventDefault();
        if(e.key==='Escape')update(field,field.color);
        hex.blur();
      }
    };
    cell.append(eye,label,params,picker,hex,reset);
    parent.append(cell);
    return field;
  }
  const lineDefault=i=>(name==='MA'&&i===0&&themeMA())||base.lines[i%base.lines.length].color;
  function renumber(){
    lines.forEach((field,i)=>{
      field.cell.dataset.indColor='line'+i;
      // The engine assigns defaults by position. Keep a surviving row's color
      // when deleting a different row changes its position in the palette.
      const fallback=lineDefault(i);
      if(fallback!==field.fallback){
        const color=field.color||field.fallback;
        field.fallback=fallback;
        if(!field.hex.hasAttribute('aria-invalid'))update(field,color===fallback?null:color);
      }
      field.remove.disabled=lines.length===1;
      field.remove.title='删除第 '+(i+1)+' 行';
      field.remove.setAttribute('aria-label',field.remove.title);
      field.input.setAttribute('aria-label',name+' 第 '+(i+1)+' 行周期');
    });
  }
  function appendPeriod(value,color,shown=true){
    const i=lines.length,prefix=name==='VOL'?'MA':name;
    const field=colorRow(grid,'line'+i,prefix,lineDefault(i),shown);
    const input=field.input=parameter(field.params,'周期',value);
    const rename=()=>field.rename(prefix+input.value);
    input.addEventListener('input',rename);rename();
    field.remove=button('',()=>{
      if(lines.length===1)return;
      show(null);
      const index=lines.indexOf(field);
      lines.splice(index,1);
      field.cell.remove();
      renumber();err.textContent='';
      (lines[index]||lines.at(-1)).input.focus();
    },'panel-text indicator-remove');
    field.remove.append(panelIcon('close'));field.cell.append(field.remove);
    lines.push(field);
    update(field,color);
    return field;
  }
  const saved=key=>isHexColor(spec.colors?.[key])?spec.colors[key]:null;
  if(variable){
    values.forEach((value,i)=>appendPeriod(value,saved('line'+i),!hidden.has('line'+i)));
    renumber();
    const add=button('添加一行',()=>{
      show(null);
      const used=new Set(lines.map(field=>(field.color||field.fallback).toLowerCase()));
      const next=lineDefault(lines.length);
      const available=used.has(next.toLowerCase())?base.lines.find(line=>!used.has(line.color.toLowerCase())):null;
      const field=appendPeriod(null,available?.color||null);
      renumber();
      field.input.focus();field.cell.scrollIntoView?.({block:'nearest'});
    },'panel-text indicator-add');
    add.prepend(panelIcon('add'));
    palette.append(grid,add);
  }else{
    let index=0;
    const shared=sharedIndicatorParams[name];
    if(shared){
      const group=element('div',undefined,'indicator-values indicator-shared');
      for(const label of shared)parameter(group,label,values[index++]);
      palette.append(group);
    }
    indicatorLines(name,values).forEach((title,i)=>{
      const field=colorRow(grid,'line'+i,title,lineDefault(i));
      const labels=indicatorLineParams[name]?.[i]??(shared||!defaults.length?[]:['周期']);
      for(const label of labels)parameter(field.params,label,values[index++]);
      update(field,saved('line'+i));
      lines.push(field);
    });
    if(lines.length)palette.append(grid);
  }
  for(const [key,label] of Object.entries(indicatorMarks[name]||{})){
    const field=colorRow(palette,key,label,base[name==='SAR'?'circles':'bars'][0][key]);
    update(field,saved(key));marks.push(field);
  }
  heading.append(button('恢复默认颜色',()=>{
    for(const field of fields())update(field,null);
    err.textContent='';
  },'panel-text'));
  palette.append(mixer.box);body.append(palette);
  const inputs=()=>[...palette.querySelectorAll('.indicator-param')];
  return {
    reset(){
      show(null);
      if(variable){
        const previous=lines.slice();
        grid.replaceChildren();lines.length=0;
        defaults.forEach((value,i)=>appendPeriod(value,previous[i]?.color,previous[i]?.shown));
        renumber();
      }else inputs().forEach((input,i)=>{input.value=defaults[i];input.removeAttribute('aria-invalid');});
      err.textContent='';inputs()[0]?.focus();
    },
    read(){
      const params=[];
      for(const input of inputs()){
        if(!(input.valueAsNumber>0)||!input.validity.valid){
          err.textContent=input.step==='any'?'请输入大于零的数值。':'周期请输入正整数。';
          input.setAttribute('aria-invalid','true');input.focus();return;
        }
        params.push(input.valueAsNumber);
      }
      const colors={},hiddenRows=[];
      for(const field of fields()){
        if(field.hex.hasAttribute('aria-invalid')){
          err.textContent='请输入六位十六进制色值，例如 #387EFF。';field.hex.focus();return;
        }
        if(field.color)colors[field.cell.dataset.indColor]=field.color;
        if(!field.shown)hiddenRows.push(field.cell.dataset.indColor);
      }
      return {params,colors,hiddenRows};
    }
  };
}
function indicatorOptions(name,back=closePanel){
  const spec=workspace.indicators[name];
  if(!spec)return;
  const body=openPanel(name+' 参数与颜色');
  sectionTitle(body,indicatorNames[name]||name);
  const place=dropdown({main:'叠加在主图',sub:'独立副图'},spec.placement,()=>{});
  const visible=checkbox(spec.visible!==false,()=>{});
  row(body,'显示位置',place);
  row(body,'在图表中显示',visible);
  const defaults=defaultIndicatorParams[name]||[];
  const values=spec.params?.length?spec.params:defaults;
  if(name==='AVP')body.append(element('p','按已载入行情的累计成交额和成交量计算。数据源缺少成交额时均价留空。','hint'));
  const err=element('p','','hint form-error');err.setAttribute('role','alert');
  const editor=indicatorEditor(body,name,spec,defaults,values,err);
  body.append(err);
  const apply=button('应用',()=>{
    const result=editor.read();
    if(!result)return;
    const {params,colors:edits,hiddenRows}=result;
    const id='local_'+name;
    const samePane=spec.visible!==false&&visible.checked&&spec.placement===place.value&&
      params.join()===values.join()&&chart.getIndicators({id}).length>0;
    const visibilityChanged=hiddenRows.join()!==[...hiddenIndicatorRows(spec)].join();
    spec.placement=place.value;spec.visible=visible.checked;
    spec.params=params.length&&params.join()!==defaults.join()?params:null;
    if(Object.keys(edits).length)spec.colors=edits;
    else delete spec.colors;
    if(hiddenRows.length)spec.hiddenRows=hiddenRows;
    else delete spec.hiddenRows;
    indicatorParamCache.delete(name);
    saveIndicatorPref(name,spec);
    if(samePane){
      // Preserve pane size and order when changing colors or row visibility.
      const styles=indicatorStyles(name,spec,chart.getStyles().indicator);
      chart.overrideIndicator({id,styles:{lines:null,bars:null,circles:null,...styles}});
      if(visibilityChanged)applyIndicatorRows(chart,id,spec);
      chart.layout({update:true});
    }else{
      chart.removeIndicator({id});
      if(spec.visible)addIndicator(name);
    }
    saveWorkspace();renderIndicatorBar();syncToolBadges();back();
  },'primary');
  body.querySelector('.indicator-palette').onkeydown=e=>{
    if(e.target.matches('.indicator-param')&&e.key==='Enter'&&!isIMEEvent(e)){
      e.preventDefault();apply.click();
    }
  };
  const reset=button('恢复默认参数',editor.reset,'panel-text reset-params');
  apply.dataset.press='';
  actions(body,...(defaults.length?[reset]:[]),button('取消',back),apply);
}

/* ============ 外观、主题与底栏刻度同步 ============ */
function chartZone(){return workspace.appearance.zone==='market'?(markets[view.source]?.zone||view.zone||'UTC'):workspace.appearance.zone;}
function syncScaleButtons(){
  const axis=workspace?.appearance?.axis||'normal';
  if($('scale-pct'))$('scale-pct').setAttribute('aria-pressed',String(axis==='percentage'));
  if($('scale-log')){
    const log=$('scale-log'),enabled=axis==='logarithm';
    log.setAttribute('aria-pressed',String(enabled));
    log.title=(enabled?'切回普通刻度':'切换对数刻度')+' (⌥L) · 对数刻度让相同涨跌幅的高度更接近，适合比较长期走势。普通刻度按价格差显示。';
    log.setAttribute('aria-label',log.title);
  }
  if($('candle-quick-label'))$('candle-quick-label').textContent=candleShort[workspace?.appearance?.candle]||'蜡烛';
  const pBtn=$('scale-precision');
  if(pBtn){
    const pref=String(workspace?.appearance?.pricePrecision??'2');
    pBtn.textContent=pref==='auto'?'自动位':(pref+'位');
  }
}
function applyChartStylesTo(targetChart, source, compact=false, keepAxis=false){
  if(!targetChart)return;
  const a=workspace.appearance;
  const m=activeThemeMeta();
  targetChart.setStyles(m.isDark?'dark':'light');
  const {up,down}=candlePalette(source);
  // The library merges styles in place, including omitted properties.
  const lastText=window.KlyncThemes?.priceText(m.design);
  const tipRule=compact?'follow_cross':a.tooltip;
  const offsetLeft=chartLegendLeft(compact);
  targetChart.setStyles({
    grid:{show:a.grid,horizontal:{color:m.grid,style:'dashed',dashedValue:[3,3]},vertical:{color:m.grid,style:'dashed',dashedValue:[3,3]}},
    separator:{color:m.axis},
    xAxis:{axisLine:{color:m.axis},tickLine:{color:m.axis},tickText:{color:m.text}},
    yAxis:{axisLine:{color:m.axis},tickLine:{color:m.axis},tickText:{color:m.text}},
    crosshair:{show:a.cross,
      horizontal:{line:{color:m.cross},text:{backgroundColor:m.crossBg,color:m.crossText||'#f8fafc'}},
      vertical:{line:{color:m.cross},text:{backgroundColor:m.crossBg,color:m.crossText||'#f8fafc'}}},
    candle:{type:a.candle,
      bar:{upColor:up,downColor:down,upBorderColor:up,downBorderColor:down,upWickColor:up,downWickColor:down},
      area:{lineColor:m.area,backgroundColor:[{offset:0,color:m.areaBot},{offset:1,color:m.areaTop}]},
      priceMark:{last:{show:a.last,upColor:up,downColor:down,noChangeColor:'#64748b',
        ...(lastText?{text:lastText}:{})}},
      tooltip:{
        showRule:tipRule,offsetLeft,
        title:{show:false},
        legend:{
          color:m.text,
          template:({prev,current})=>{
            if(!current)return [];
            const ref=(prev && Number.isFinite(prev.close) && prev.close>0)?prev.close:current.open;
            const diff=Number.isFinite(ref)&&ref>0?(current.close-ref):0;
            const pct=Number.isFinite(ref)&&ref>0?(diff/ref)*100:0;
            const amp=Number.isFinite(ref)&&ref>0?((current.high-current.low)/ref)*100:0;
            const chgColor=diff>0?up:diff<0?down:'#64748b';
            const chgText=formatDelta(diff,source)+' ('+(pct>0?'+':'')+pct.toFixed(2)+'%)';
            return [
              {title:'open',value:'{open}'},
              {title:'high',value:'{high}'},
              {title:'low',value:'{low}'},
              {title:'close',value:'{close}'},
              {title:'涨跌：',value:{text:chgText,color:chgColor}},
              {title:'振幅：',value:{text:amp.toFixed(2)+'%',color:m.text}},
              {title:'volume',value:'{volume}'}
            ];
          }
        }
      }},
    indicator:{bars:targetChart.getStyles().indicator.bars.map(bar=>({...bar,upColor:up,downColor:down,noChangeColor:'#64748b'})),tooltip:{showRule:tipRule,offsetLeft}}
  });
  if(keepAxis){
    const id=compact?'sub_MA':'local_MA',spec=workspace.indicators?.MA;
    if(spec&&targetChart.getIndicators?.({id})?.length){
      const styles=indicatorStyles('MA',spec,targetChart.getStyles().indicator);
      targetChart.overrideIndicator({id,styles:{lines:styles.lines||null}});
    }
  }else applyPriceAxis(targetChart);
}
function applyPriceAxis(targetChart){
  // Dragging locks the price range. Reapplying the candle axis restores auto-fit.
  const a=workspace.appearance;
  targetChart.overrideYAxis({paneId:'candle_pane',name:a.axis,position:a.position,reverse:a.reverse});
}
const iconChoices=[
  ['dark','黑·白'],
  ['dark-green','黑·绿'],
  ['dark-red','黑·红'],
  ['light','白·黑'],
  ['light-green','白·绿'],
  ['light-red','白·红'],
  ['auto','随主题']
];
function resolveIconMode(a){
  const v=a?.iconTheme||'dark';
  if(v==='auto')return getThemeMeta(a?.theme).isDark?'dark':'light';
  return ['dark','dark-green','dark-red','light','light-green','light-red'].includes(v)?v:'dark';
}
function klyncIconSvg(mode, size=28){
  const isLight=String(mode).startsWith('light');
  const bg=isLight?'#FFFFFF':'#11141C';
  const rim=isLight?'#CBD5E1':'#334155';
  const kfg=isLight?'#111318':'#F8FAFC';
  const cfg=String(mode).endsWith('-green')?(isLight?'#059669':'#10D98E')
    :String(mode).endsWith('-red')?(isLight?'#DC2626':'#F23645'):kfg;
  const cid='ic_'+mode+'_'+size;
  return '<svg viewBox="0 0 256 256" width="'+size+'" height="'+size+'" aria-hidden="true">'
    +'<defs><clipPath id="'+cid+'"><rect x="8" y="8" width="240" height="240" rx="54"/></clipPath></defs>'
    +'<rect x="8" y="8" width="240" height="240" rx="54" fill="'+bg+'"/>'
    +'<g clip-path="url(#'+cid+')"><rect x="74" y="8" width="12" height="240" fill="'+cfg+'"/>'
    +'<rect x="62" y="72" width="36" height="112" rx="6" fill="'+cfg+'"/>'
    +'<path fill="'+kfg+'" d="M110 128 L166 72 H198 L142 128 L198 184 H166 Z"/></g>'
    +'<rect x="10" y="10" width="236" height="236" rx="52" fill="none" stroke="'+rim+'" stroke-width="8"/></svg>';
}
function applyAppearance(themeOnly=false){
  if(workspace.themeWorkshop){
    const active=workspace.themeWorkshop.active;
    KlyncThemes.paint(document.documentElement,active.look,active);
  }
  const a=workspace.appearance;
  document.documentElement.dataset.theme=a.theme;
  // Refresh the currently mounted menu, including a new menu opened during a save.
  if(flyoutKey==='theme')$('flyout').querySelector('.theme-picker')?.refresh();
  document.documentElement.dataset.colorMode=a.colors==='red'?'red-up':'green-up';
  const iconMode=resolveIconMode(a);
  nativeWorkspace({action:'theme',theme:a.theme}).catch(()=>{});
  if(desktopSupports('icon'))nativeWorkspace({action:'icon',mode:iconMode}).catch(()=>{});
  syncScaleButtons();
  if(chart && view){
    const targetPrec=resolvePricePrecision(view.source,view.latest?.close,view.symbol);
    if(!themeOnly&&chart.getSymbol?.()?.pricePrecision!==targetPrec){
      chart.setSymbol({ticker:formatAssetLabel(view.source,view.symbol),pricePrecision:targetPrec,volumePrecision:2});
    }
    applyChartStylesTo(chart,view.source,false,themeOnly);
    if(!themeOnly){
      view.zone=chartZone();chart.setTimezone(view.zone);$('zone').textContent='时区 '+view.zone;
      if(view.latest)quote(view,view.latest);
    }
  }
  for(const inst of multiGridInstances){
    if(inst.chart){
      const sp=resolvePricePrecision(inst.pane.source);
      if(!themeOnly&&inst.chart.getSymbol?.()?.pricePrecision!==sp){
        inst.chart.setSymbol({ticker:formatAssetLabel(inst.pane.source,inst.pane.symbol),pricePrecision:sp,volumePrecision:2});
      }
      applyChartStylesTo(inst.chart,inst.pane.source,true,themeOnly);
      const z=a.zone==='market'?(markets[inst.pane.source]?.zone||'UTC'):a.zone;
      if(!themeOnly)inst.chart.setTimezone(z);
    }
  }
  updatePriceChange();
  for(const node of $('watch-rows').querySelectorAll('[data-quote]')){
    const asset=workspace.watch.find(x=>assetKey(x)===node.dataset.quote);
    if(asset)paintQuote(node,asset);
  }
  renderAlertLines();
  scheduleMenuBarSync(themeOnly);
}

/* ============ 动态自由数据源注册表与编辑器 ============ */
function unavailableSourceMessage(pane){
  return (venueNames[pane.source]||pane.source)+' 已停用或移除。请在设置中恢复该数据源，或切换标的。';
}
function showUnavailableSource(){
  const tab=getActiveTab(), pane=tab.panes[tab.activePane]||tab.panes[0];
  if(isMultiGridActive(tab)){notify(unavailableSourceMessage(pane));return;}
  if(view){leaveDrawing();view.abort.abort();}
  stop();stop=()=>{};
  if(chart){klinecharts.dispose($('chart'));chart=null;}
  view={...pane,zone:'UTC',abort:new AbortController(),lastTime:0,unavailable:true};
  window.paperDesk?.sync();
  $('source').value='';
  $('symbol').value=pane.symbol;
  $('trigger-symbol').textContent=$('title').textContent=formatAssetLabel(pane.source,pane.symbol);
  $('trigger-market').textContent=venueShort[pane.source]||pane.source;
  $('origin').textContent=venueNames[pane.source]||pane.source;
  $('price').textContent='—';$('stamp').textContent='';$('zone').textContent='';
  $('price-change').hidden=true;
  if($('pos-pill'))$('pos-pill').hidden=true;
  if($('ext-badge'))$('ext-badge').hidden=true;
  resetTools();renderWatch();
  $('chart-retry').textContent='打开数据源设置';
  setChartState('error',unavailableSourceMessage(pane));
  status('数据源不可用 · 已保留原标的','error');
}
function applySourceCatalog(catalog){
  if(!Array.isArray(catalog))return;
  window.moveAlerts?.stop();
  invalidateLiveQuotes();
  const activeList=catalog.filter(item=>item.enabled!==false);
  const oldSources=new Set(Object.keys(markets));
  for(const k of Object.keys(markets))delete markets[k];
  for(const k of Object.keys(venueNames))delete venueNames[k];
  for(const k of Object.keys(venueShort))delete venueShort[k];
  for(const k of Object.keys(marketGroups))delete marketGroups[k];
  const select=$('source');
  const prevVal=select.value;
  select.replaceChildren();
  for(const item of catalog){
    venueNames[item.id]=item.name;
    venueShort[item.id]=item.shortName||item.name.slice(0,4);
    marketGroups[item.id]=item.group||'custom';
  }
  for(const item of activeList){
    markets[item.id]={
      name:item.name,
      kind:item.kind||item.id,
      tickers:Array.isArray(item.tickers)&&item.tickers.length?item.tickers:['ETH/USDT'],
      zone:item.zone||'UTC',
      periods:Array.isArray(item.periods)&&item.periods.length?item.periods:Object.keys(periods)
    };
    const opt=element('option',item.name);
    opt.value=item.id;
    select.append(opt);
  }
  // Keep the asset and the user's global favorites when a saved interval is unavailable.
  for(const tab of workspace.tabs||[]){
    for(const pane of tab.panes||[]){
      if(pane&&markets[pane.source]&&['8h','12M'].includes(pane.period)){
        pane.period=validPeriod(pane.source,pane.symbol,pane.period);
      }
    }
  }
  if(view){
    syncWatchStreams();
    const tab=getActiveTab();
    const visible=isMultiGridActive(tab)?tab.panes.slice(0,paneCountForLayout(tab.layout)):[tab.panes[tab.activePane]||tab.panes[0]];
    if(visible.some(p=>p && oldSources.has(p.source)!==!!markets[p.source]) ||
       (markets[view.source]&&['8h','12M'].includes(view.period)&&!periodAllowed(view.source,view.period,view.symbol))){
      activateCurrentTab();
      return;
    }
  }
  select.value=markets[prevVal]?prevVal:(!view?activeList[0]?.id||'':'');
  if(!view&&!workspace.tabs?.length&&!markets[prevVal]&&markets[select.value]){
    $('symbol').value=markets[select.value].tickers[0];
  }
  drawNav();
  if(view && $('trigger-market'))$('trigger-market').textContent=venueShort[view.source]||view.source;
  if(view){renderWatch();renderTabBar();}
}

function buildSourceKindSelect(currentKind, onChange){
  const select=element('select');
  const groups=[
    ['免填密钥的行情源',[
      ['binance','币安现货 (Binance)'],
      ['okx','OKX 现货'],
      ['kraken','Kraken 现货'],
      ['coinbase','Coinbase 现货 (USD)'],
      ['hkstock','港股专线（腾讯行情）'],
      ['forex','外汇 · 实时汇率'],
      ['crypto_index','加密市占率 / 指数'],
      ['metal','贵金属 / 期货（沪金·COMEX）'],
      ['yahoo','Yahoo Finance 全球（美/港/台/金）'],
      ['naver','韩国股市（Naver · KRX）'],
      ['tencent','腾讯财经（A股 / 港股 / 美股）'],
      ['sina','新浪财经（沪深 A 股）'],
      ['ashare','东方财富 / 沪深 A 股']
    ]],
    ['需 API Key / 自定义接口',[
      ['alpaca','Alpaca 美股（需 API Key）'],
      ['custom_json','自定义接口（地址 + 可选密钥）']
    ]]
  ];
  for(const [label,opts] of groups){
    const og=document.createElement('optgroup');
    og.label=label;
    for(const [val,txt] of opts){
      const o=element('option',txt);o.value=val;
      og.append(o);
    }
    select.append(og);
  }
  select.value=currentKind;
  select.onchange=()=>onChange(select.value);
  return select;
}

function openSourceEditor(existing, catalog=[]){
  const isNew=!existing;
  const usedIds=new Set((catalog||[]).map(c=>c.id));
  const nextId=base=>{
    const prefix=base==='custom_json'?'custom':base;
    if(!usedIds.has(prefix))return prefix;
    let n=2;while(usedIds.has(prefix+'_'+n))n++;
    return prefix+'_'+n;
  };
  const defaultNewKind=['yahoo','coinbase','naver','tencent','sina','hkstock','metal','binance','okx','kraken','ashare'].find(k=>!usedIds.has(k))||'custom_json';
  const initKind=existing?(existing.kind||'custom_json'):defaultNewKind;
  const tpl0=sourceTemplates[initKind]||sourceTemplates.custom_json;
  let seed=existing?structuredClone(existing):{...structuredClone(tpl0),id:nextId(initKind),enabled:true};

  const body=openPanel(isNew?'新增数据源':'编辑数据源 · '+seed.name);

  const nameInput=element('input');nameInput.value=seed.name||'';nameInput.placeholder='显示名称，如 港股 / Yahoo / 我的行情源';
  const tickersInput=element('input');tickersInput.value=(seed.tickers||[]).join(', ');tickersInput.placeholder='输入常用代码，多个代码用逗号分隔';
  const idInput=element('input');idInput.value=seed.id||'';idInput.disabled=!isNew;idInput.placeholder='自动生成，如 yahoo';
  const shortInput=element('input');shortInput.value=seed.shortName||'';shortInput.placeholder='简称，如 港股';
  const groupSel=dropdown({crypto:'加密货币',us:'美股',cn:'A 股',hk:'港股',forex:'外汇',index:'指数',metal:'贵金属 / 期货',custom:'其他 / 自定义'},seed.group||'custom',()=>{});
  const zoneSel=dropdown({'Asia/Shanghai':'上海 (Asia/Shanghai)','UTC':'UTC','America/New_York':'纽约 (America/New_York)','Asia/Hong_Kong':'香港 (Asia/Hong_Kong)'},seed.zone||'UTC',()=>{});
  let enabledVal=seed.enabled!==false;
  const enabledChk=checkbox(enabledVal,c=>{enabledVal=c;});

  const kindSel=buildSourceKindSelect(initKind, newKind=>{
    if(isNew){
      const t=sourceTemplates[newKind]||sourceTemplates.custom_json;
      seed={...structuredClone(t),id:nextId(newKind),enabled:enabledVal};
      idInput.value=seed.id;
      nameInput.value=seed.name;
      shortInput.value=seed.shortName;
      groupSel.value=seed.group;
      zoneSel.value=seed.zone;
      tickersInput.value=(seed.tickers||[]).join(', ');
    }
    renderExtra();
  });
  kindSel.disabled=!isNew;

  row(body,'数据来源',kindSel);
  const extra=element('div');
  body.append(extra);

  row(body,'显示名称',nameInput);
  row(body,'常用代码',tickersInput);

  const advDetails=document.createElement('details');
  advDetails.className='adv-details';
  const advSummary=element('summary','更多选项（标识 ID / 简称 / 分类 / 时区）');
  const advBody=element('div',undefined,'adv-body');
  row(advBody,'数据源 ID',idInput);
  row(advBody,'简称',shortInput);
  row(advBody,'市场分类',groupSel);
  row(advBody,'默认时区',zoneSel);
  row(advBody,'启用此数据源',enabledChk);
  advDetails.append(advSummary,advBody);
  body.append(advDetails);

  let extraGetters={};

  function renderExtra(){
    extra.replaceChildren();
    extraGetters={};
    const kind=kindSel.value;
    const tpl=sourceTemplates[kind]||sourceTemplates.custom_json;
    const cfg=seed.config||{};

    if(tpl.publicFree){
      const note=element('div',undefined,'source-free-note');
      note.append(
        element('b','无需填写 API Key'),
        element('span',tpl.desc)
      );
      extra.append(note);
    }

    if(kind==='tencent'||kind==='hkstock'){
      const fqtSel=dropdown({qfq:'前复权 (推荐)',hfq:'后复权',raw:'不复权'},cfg.fqt||'qfq',()=>{});
      row(extra,'复权方式',fqtSel);
      extraGetters.config=()=>({fqt:fqtSel.value});
      extraGetters.periods=()=>tpl.periods;
    }else if(kind==='sina'){
      extraGetters.config=()=>({});
      extraGetters.periods=()=>['5m','15m','30m','1h','1d','12M'];
    }else if(kind==='ashare'){
      const provSel=dropdown({auto:'自动择优（年线优先东方财富）',tencent:'仅腾讯财经（日/周/月/季/年）',sina:'仅新浪财经',eastmoney:'仅东方财富'},cfg.ashare_provider||'auto',()=>{});
      const fqtSel=dropdown({'0':'不复权','1':'前复权','2':'后复权'},String(cfg.ashare_fqt??0),()=>{});
      row(extra,'数据源策略',provSel);
      row(extra,'复权方式',fqtSel);
      extraGetters.config=()=>({ashare_provider:provSel.value,ashare_fqt:Number(fqtSel.value)});
      extraGetters.periods=()=>tpl.periods;
    }else if(kind==='alpaca'){
      const feedSel=dropdown({iex:'IEX（免费实时）',sip:'SIP（付费全市场）'},cfg.alpaca_feed||'iex',()=>{});
      const adjSel=dropdown({raw:'不复权 (raw)',split:'拆股复权 (split)',all:'前复权 (all)'},cfg.alpaca_adjustment||'raw',()=>{});
      const keyIn=element('input');keyIn.type='password';keyIn.placeholder='填写 Alpaca API Key ID（留空保持当前）';
      const secIn=element('input');secIn.type='password';secIn.placeholder='填写 Alpaca API Secret（留空保持当前）';
      for(const field of [keyIn,secIn]){field.autocomplete='off';field.spellcheck=false;}
      extra.append(element('p','可用 Alpaca 的 Paper 模拟账户。免费方案选择 IEX，只覆盖该交易所。','hint'));
      row(extra,'API Key ID',keyIn);
      row(extra,'API Secret',secIn);
      row(extra,'行情 Feed',feedSel);
      row(extra,'复权方式',adjSel);
      extraGetters.config=()=>({alpaca_feed:feedSel.value,alpaca_adjustment:adjSel.value});
      extraGetters.alpaca=()=>({alpaca_feed:feedSel.value,alpaca_adjustment:adjSel.value,alpacaKeyId:keyIn.value.trim(),alpacaSecretKey:secIn.value.trim()});
    }else if(kind==='custom_json'){
      const urlIn=element('input');urlIn.value=cfg.url||'';urlIn.placeholder='https://api.example.com/klines?symbol={symbol_nodash}&interval={period}';
      const keyIn=element('input');keyIn.type='password';keyIn.autocomplete='off';
      keyIn.placeholder=seed.hasApiKey?('同一地址留空保留 Key（'+seed.apiKeyMask+'）'):'可选：填写 API Key / Token';
      const keyModeSel=dropdown({
        header_bearer:'Header: Authorization Bearer',
        header_x_api_key:'Header: X-API-Key',
        query_apikey:'URL 参数 ?apikey=...',
        none:'无需 Key'
      },cfg.apiKeyMode||'header_bearer',()=>{});
      let clearKeyVal=false;

      row(extra,'接口地址 (URL)',urlIn);
      row(extra,'API Key',keyIn);
      row(extra,'Key 传递方式',keyModeSel);
      if(seed.hasApiKey){
        row(extra,'清除已存 Key',checkbox(false,c=>{clearKeyVal=c;}));
      }
      extra.append(element('p','URL 支持占位符：{symbol}、{symbol_lower}、{symbol_nodash}、{period}、{limit}、{apikey}；仅允许 https:// 或本机 127.0.0.1 / localhost。','hint'));

      const parseDetails=document.createElement('details');
      parseDetails.className='adv-details';
      parseDetails.append(element('summary','响应解析与附加请求头（默认适配 [时间,开,高,低,收,量]）'));
      const parseBody=element('div',undefined,'adv-body');
      const pathIn=element('input');pathIn.value=cfg.dataPath||'';pathIn.placeholder='留空表示响应根就是数组，如 data.list';
      const tsUnitSel=dropdown({auto:'自动识别',ms:'毫秒时间戳',s:'秒级时间戳',iso:'日期字符串 (YYYY-MM-DD)'},cfg.tsUnit||'auto',()=>{});
      const f=cfg.fields||{ts:'0',o:'1',h:'2',l:'3',c:'4',v:'5'};
      const fIn=element('input');fIn.value=[f.ts??'0',f.o??'1',f.h??'2',f.l??'3',f.c??'4',f.v??'5'].join(',');
      fIn.placeholder='依次: ts,open,high,low,close,vol（数字下标或键名）';
      row(parseBody,'K 线数组路径',pathIn);
      row(parseBody,'时间格式',tsUnitSel);
      row(parseBody,'字段/列映射',fIn);
      const hdrLabel=element('p','附加请求头 JSON（同一地址留空保留原值'+(seed.hasHeaders?'，当前已配: '+seed.headerKeys.join(', '):'')+'）','hint');
      const hdrArea=element('textarea',undefined,'textarea-field');
      hdrArea.placeholder='{"X-Custom-Header": "value"}';
      parseBody.append(hdrLabel,hdrArea);
      parseDetails.append(parseBody);
      extra.append(parseDetails);

      extraGetters.extraPayload=()=>({clearApiKey:clearKeyVal});
      extraGetters.config=()=>{
        const parts=fIn.value.split(/[,，\s]+/).map(s=>s.trim());
        const out={
          url:urlIn.value.trim(),
          apiKeyMode:keyModeSel.value,
          dataPath:pathIn.value.trim(),
          tsUnit:tsUnitSel.value,
          fields:{ts:parts[0]||'0',o:parts[1]||'1',h:parts[2]||'2',l:parts[3]||'3',c:parts[4]||'4',v:parts[5]||'5'}
        };
        if(keyIn.value.trim())out.apiKey=keyIn.value.trim();
        const rawHdr=hdrArea.value.trim();
        if(rawHdr){
          try{
            const parsed=JSON.parse(rawHdr);
            if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('请求头必须为 JSON 对象');
            out.headers=parsed;
          }catch(e){throw new Error('请求头 JSON 格式无效：'+e.message);}
        }
        return out;
      };
    }else{
      extraGetters.config=()=>({});
      extraGetters.periods=()=>tpl.periods;
    }
  }
  renderExtra();

  const err=element('p','','hint');err.setAttribute('role','status');
  const saveBtn=button(isNew?'添加数据源':'保存修改',async()=>{
    saveBtn.disabled=true;err.textContent='正在保存…';
    try{
      const cfg=extraGetters.config?extraGetters.config():{};
      const extraPayload=extraGetters.extraPayload?extraGetters.extraPayload():{};
      if(extraGetters.alpaca){
        const ap=extraGetters.alpaca();
        await backendCall({op:'save_sources',...ap});
      }
      const res=await backendCall({
        op:'save_source_item',
        id:idInput.value.trim().toLowerCase(),
        name:nameInput.value.trim(),
        shortName:shortInput.value.trim()||nameInput.value.trim().slice(0,4),
        kind:isNew?kindSel.value:initKind,
        group:groupSel.value,
        zone:zoneSel.value,
        tickers:tickersInput.value,
        periods:extraGetters.periods?extraGetters.periods():seed.periods,
        enabled:enabledVal,
        config:cfg,
        ...extraPayload
      });
      if(res.catalog)applySourceCatalog(res.catalog);
      notify((isNew?'已添加':'已保存')+'数据源「'+nameInput.value.trim()+'」');
      settingsPanel('sources');
    }catch(e){err.textContent=e.message;}
    finally{saveBtn.disabled=false;}
  },'primary');

  actions(body,saveBtn,button('返回列表',()=>settingsPanel('sources')));
  body.append(err);
}

function needsAlpacaKey(source,message){
  return (markets[source]?.kind||source)==='alpaca' &&
    /请先配置 Alpaca|多份模拟账户密钥|HTTP 401\b|检查 Paper Key/.test(message||'');
}
function yahooSearchButton(){
  const source=Object.keys(markets).find(id=>markets[id].kind==='yahoo');
  if(!source)return null;
  const jump=button('用 Yahoo 搜索美股',()=>openSymbolSearch(source),'panel-text');
  jump.id='source-yahoo-search';jump.dataset.press='';
  return jump;
}
function sourceToolbar(content,buttons){
  const bar=element('div',undefined,'source-toolbar');
  const left=element('div',undefined,'actions');
  buttons[0].id='source-add';
  if(buttons[1])buttons[1].id='source-restore';
  left.append(...buttons);
  const help=button('',()=>window.klyncGuide.sources(),'panel-text');
  help.id='source-help';help.dataset.press='';help.title='如何配置数据源';
  help.setAttribute('aria-label',help.title);
  help.setAttribute('aria-controls','source-guide');help.setAttribute('aria-expanded','false');
  help.append(panelIcon('help'));bar.append(left,help);content.append(bar);
}
function openAlpacaKey(){
  const body=openPanel('配置 Alpaca 行情密钥');
  const note=element('p','Alpaca 的 K 线需要密钥。可在 app.alpaca.markets 的 Paper 模拟账户生成。密钥仅保存在本机，用于请求行情。','hint');
  const key=element('input'),secret=element('input'),feedback=element('p','','hint');
  feedback.setAttribute('role','status');
  body.append(note);
  for(const [field,id,label] of [[key,'alpaca-key-id','API Key ID'],[secret,'alpaca-secret','Secret Key']]){
    field.id=id;field.type='password';field.autocomplete='off';field.spellcheck=false;
    field.placeholder='输入 '+label;row(body,label,field);
  }
  const clear=()=>{key.value='';secret.value='';};
  $('panel').addEventListener('close',clear,{once:true});
  const yahoo=yahooSearchButton();
  if(yahoo){
    const alternative=element('div',undefined,'status-banner');
    alternative.append(element('span','无需密钥，行情可能延迟或限流。'),yahoo);
    yahoo.addEventListener('click',clear);
    body.append(alternative);
  }
  const save=button('保存并重新加载',async()=>{
    if(save.disabled)return;
    if(!key.value.trim()||!secret.value.trim()){
      feedback.textContent='请同时填写 Key ID 和 Secret Key';
      (key.value.trim()?secret:key).focus();return;
    }
    save.disabled=true;feedback.textContent='正在保存…';
    try{
      const data=await backendCall({op:'save_sources',alpacaKeyId:key.value.trim(),alpacaSecretKey:secret.value.trim()});
      clear();
      if(!save.isConnected||!$('panel').open)return;
      if(!data.ok || !data.alpaca?.configured || data.alpaca.origin?.startsWith('环境变量')){
        feedback.textContent=data.alpaca?.origin?.startsWith('环境变量')?'已保存，当前环境变量优先。请检查环境变量配置。':'保存未生效，请检查本机配置。';return;
      }
      for(const id of barCache.keys())if((markets[id.split(':')[0]]?.kind||id.split(':')[0])==='alpaca')barCache.delete(id);
      closePanel();activateCurrentTab();
    }catch{feedback.textContent='密钥保存失败，请检查本机配置目录和写入权限。';}
    finally{save.disabled=false;}
  },'primary');
  save.id='alpaca-key-save';
  secret.onkeydown=e=>{if(e.key==='Enter'&&!isIMEEvent(e)){e.preventDefault();save.click();}};
  actions(body,button('取消',closePanel),save);body.append(feedback);
}
function renderBackupSettings(body){
  const root=element('div',undefined,'backup-settings');
  const exportBox=element('section'), importBox=element('section');
  const status=element('div','','backup-status');
  status.setAttribute('role','status');
  const connections=checkbox(false,()=>{});
  const save=button('导出加密备份',()=>run('export_backup'),'primary');
  const load=button('选择备份文件',()=>run('import_backup'));
  const folder=button('查看自动备份',()=>run('show_backups'),'backup-folder');
  exportBox.append(element('h3','备份这台 Mac'),
    element('p','将自选和分组、画线、指标、提醒、持仓、工作台布局与偏好、策略脚本、模拟账本和 AI 研报保存到一个文件。'));
  const option=element('label',undefined,'backup-option');
  option.append(connections,element('span','同时迁移连接配置和密钥'));
  exportBox.append(option,element('p','包括自定义行情源、Alpaca、AI 和钉钉。关闭时保留新机的连接设置。','backup-detail'));
  const exportActions=element('div',undefined,'backup-actions');
  exportActions.append(save,element('span','请牢记备份密码，遗忘后无法找回。'));
  exportBox.append(exportActions);
  const importActions=element('div',undefined,'backup-actions');
  importActions.append(load,folder);
  importBox.append(element('h3','从备份恢复'),
    element('p','选择 .klyncbackup 文件，输入密码后先预览。确认后，Klync 会先用同一密码备份本机数据，再替换所选范围内的内容。'),importActions);
  root.append(exportBox,importBox,status);
  body.append(root);

  async function run(action){
    const controls=[save,load,folder,connections];
    controls.forEach(b=>b.disabled=true);
    status.classList.remove('is-error');
    const exporting=action==='export_backup';
    status.textContent=exporting?'正在准备备份…':action==='import_backup'?'正在准备恢复…':'';
    try{
      if(exporting){
        if(saveBlocked)throw Error('无法读取本机工作区，已暂停导出以保护原数据。');
        // Persist current edits before the native host takes its snapshot.
        if(window.KlyncWorkshop?.pending)await KlyncWorkshop.pending;
        await nativeWorkspace({action:'save',value:JSON.parse(JSON.stringify(workspace))});
      }
      const ok=await nativeWorkspace(exporting?{action,connections:connections.checked}:{action});
      if(action==='show_backups')status.textContent=ok?'':'暂无自动备份。';
      else if(!ok)status.textContent='已取消。';
      else status.textContent=exporting?'导出成功，请将备份文件妥善保存在另一台设备。':'已恢复，正在重新加载…';
    }catch(e){
      status.classList.add('is-error');
      status.textContent=e?.message||String(e);
    }finally{
      controls.forEach(b=>b.disabled=false);
      if(window.klyncDesktop&&status.isConnected&&status.textContent)
        status.scrollIntoView?.({block:'nearest'});
    }
  }
}

// Update decisions and preferences belong to the native host, never to an imported workspace.
let appUpdateState=null;
window.klyncUpdateState=state=>{
  if(!state||typeof state.version!=='string')return;
  appUpdateState=state;
  window.klyncGuide?.update(state);
  const available=state.enabled&&state.available&&!state.busy;
  const gear=$('settings');
  gear.classList.toggle('update-dot',!!available);
  gear.setAttribute('aria-label',available?'工作台设置，有新版本':'工作台设置');
  if(!gear.dataset.defaultTitle)gear.dataset.defaultTitle=gear.title;
  gear.title=available?'发现新版本 · '+state.available:gear.dataset.defaultTitle;
  const nav=document.querySelector('.settings-browser [data-id="updates"]');
  if(nav)nav.classList.toggle('update-dot',!!available);
  const page=$('update-preferences');
  if(!page)return;
  $('update-current').textContent='Klync '+state.version;
  const disabled=!state.enabled;
  $('update-channel').textContent=disabled?'未启用':state.localInstall?'本地安装 · 正式通道':state.preview?'本机测试':'正式版';
  $('update-description').textContent=disabled?'当前更新通道不可用。':
    window.klyncDesktop && state.preview?'仅验证本机签名清单，不会下载、安装或重启。':
    '确认后下载并验证更新，安装完成后重新启动 Klync。';
  $('update-automatic').disabled=!state.enabled;
  $('update-automatic').checked=!disabled&&!!state.automatic;
  $('update-check').disabled=!state.enabled||!!state.busy;
  $('update-check').textContent=state.busy?'处理中…':available?'查看更新':'检查更新';
  $('update-status').textContent=state.message||(state.busy?'正在检查更新…':available?'发现新版本 · '+state.available:'');
  $('update-time').textContent=state.checked?'上次检查  '+new Date(state.checked).toLocaleString('zh-CN',{hour12:false}):'尚未检查';
  $('update-detail').textContent=disabled?'当前不会自动检查更新。':
    state.preview&&!state.localInstall?'仅检查本机测试包，不访问公开发布通道。':
    !state.automatic?'已关闭自动检查，仍可手动检查更新。':
    window.klyncDesktop?'每 12 小时检查一次。发现新版时，右上角会显示提示卡。关闭卡片后仍可点击红点查看更新。':
    '运行期间每 12 小时检查一次，只在发现新版本时显示红点。';
};
function renderUpdateSettings(body){
  const root=element('div',undefined,'backup-settings');
  root.id='update-preferences';
  function field(tag,id,cls){
    const node=element(tag,'',cls);
    node.id='update-'+id;
    return node;
  }
  const section=element('section'),summary=element('div',undefined,'update-summary');
  const name=field('h3','current'),channel=field('span','channel');
  name.textContent='Klync';
  summary.append(name,channel);
  const status=field('div','status','backup-status');
  status.setAttribute('role','status');
  const controls=element('div',undefined,'backup-actions');
  const auto=checkbox(false,enabled=>request({action:'update_auto',enabled}));
  const check=button('检查更新',()=>request({action:'check_update'}),'primary');
  auto.id='update-automatic';check.id='update-check';
  auto.disabled=check.disabled=true;
  controls.append(check,field('span','time'));
  section.append(summary,field('p','description'),controls,status);
  const options=element('section');
  row(options,'自动检查更新',auto);
  options.append(field('p','detail'));
  const log=field('section','log');
  log.append(element('h3','更新日志'));
  const platform=window.klyncDesktop?'windows':'macos';
  if(typeof releaseHighlights!=='undefined'){
    const list=element('ul');
    for(const item of releaseHighlights){
      if(item.platform&&item.platform!==platform)continue;
      const line=element('li');
      line.append(element('strong',item.title),element('span',item.detail));
      list.append(line);
    }
    log.append(list);
  }
  if(typeof releaseHistory!=='undefined'){
    for(const [version,changes] of releaseHistory[platform]){
      const item=element('details');
      item.append(element('summary','Klync '+version),...changes.map(text=>element('p',text)));
      log.append(item);
    }
  }
  root.append(section,options,log);
  body.append(root);
  async function request(body){
    auto.disabled=check.disabled=true;
    try{
      const state=await nativeWorkspace(body);
      if(!root.isConnected)return;
      if(state?.version)window.klyncUpdateState(state);
      else if(appUpdateState)window.klyncUpdateState(appUpdateState);
      else status.textContent='暂时无法获取当前版本。';
    }catch{
      if(!root.isConnected)return;
      if(appUpdateState)window.klyncUpdateState(appUpdateState);
      status.textContent='操作未完成，请稍后重试。';
    }
  }
  if(appUpdateState)window.klyncUpdateState(appUpdateState);
  else request({action:'update_status'});
}

// Some desktop WebKit builds render input[type=color] as a text field.
// Keep the same keyboard-accessible controls in both desktop clients.
function colorMixer(change,id){
  const box=element('div',undefined,'candle-mixer');
  box.id=id;box.hidden=true;
  const heading=element('strong'),chips=element('div',undefined,'color-picker');
  const ranges=element('div',undefined,'candle-ranges');
  const sliders=[];
  for(const [title,color] of [
    ['青绿','#089981'],['薄荷绿','#10d98e'],['草绿','#84cc16'],['天蓝','#38bdf8'],
    ['蓝','#387eff'],['紫','#a855f7'],['粉','#ed64a6'],['红','#f23645'],
    ['橙','#ff9847'],['金黄','#facc15'],['白','#ffffff'],['灰','#94a3b8']
  ]){
    const chip=button('',()=>change(color,true),'swatch');
    chip.title=title+' '+color;chip.setAttribute('aria-label',chip.title);
    chip.dataset.color=color;chip.dataset.press='';chip.style.setProperty('--swatch',color);
    chips.append(chip);
  }
  for(const channel of ['红','绿','蓝']){
    const row=element('label',channel),slider=element('input');
    slider.type='range';slider.min='0';slider.max='255';
    sliders.push(slider);
    slider.oninput=slider.onchange=e=>{
      const color='#'+sliders.map(s=>Number(s.value).toString(16).padStart(2,'0')).join('');
      change(color,e.type==='change');
    };
    row.append(slider);ranges.append(row);
  }
  box.append(heading,chips,ranges);
  function sync(label,color){
    heading.textContent=label+'颜色';
    for(const chip of chips.children)chip.setAttribute('aria-pressed',String(chip.dataset.color===color.toLowerCase()));
    sliders.forEach((slider,i)=>{
      slider.value=parseInt(color.slice(1+2*i,3+2*i),16);
    });
  }
  return {box,sync};
}
function renderCandleSettings(body,apply){
  const a=workspace.appearance;
  const box=element('div',undefined,'candle-palette');
  const controls={};
  let active=null;
  const mixer=colorMixer((color,save)=>{
    const pair={...customCandles(),[active]:color};
    if(save)commit(pair);else preview(pair);
  },'candle-mixer');
  function showMixer(key){
    active=active===key?null:key;
    mixer.box.hidden=!active;
    for(const [k,{picker}] of Object.entries(controls))picker.setAttribute('aria-expanded',String(k===active));
    if(active){
      preview(customCandles());
      mixer.box.scrollIntoView?.({block:'nearest'});
    }
  }
  const mode=dropdown({default:'绿涨红跌',red:'红涨绿跌',market:'按市场习惯',custom:'自定义 K 线'},
    customCandles()?'custom':a.colors,value=>{
      box.hidden=value!=='custom';
      if(box.hidden){
        showMixer(null);
        if(a.candleColors)a.candleColors={...a.candleColors,enabled:false};
        apply('colors',value);
      }else{
        const saved=a.candleColors;
        commit(isHexColor(saved?.up)&&isHexColor(saved?.down)?saved:candlePalette(view?.source));
      }
      mixedRow.hidden=a.colors!=='market';
    });
  mode.id='candle-color-mode';
  row(body,'涨跌颜色',mode);
  function preview(pair){
    for(const k of ['up','down']){
      const {label,hex}=controls[k];
      box.style.setProperty('--sample-'+k,pair[k]);
      if(active===k)mixer.sync(label,pair[k]);
      hex.value=pair[k].toUpperCase();
      hex.removeAttribute('aria-invalid');
    }
  }
  function commit({up,down}){
    if(!isHexColor(up)||!isHexColor(down))return;
    preview({up,down});
    const last=customCandles();
    if(last?.up===up&&last?.down===down)return;
    a.candleColors={enabled:true,up,down};
    if(view&&chart)applyChartStylesTo(chart,view.source,false,true);
    for(const inst of multiGridInstances)applyChartStylesTo(inst.chart,inst.pane.source,true,true);
    saveWorkspace();scheduleMenuBarSync();
  }
  const sample=element('div',undefined,'candle-sample');
  sample.setAttribute('aria-hidden','true');
  for(const [rise,offset,height] of [[1,9,12],[1,0,19],[0,3,9],[1,-3,16],[0,-7,10],[0,3,15],[1,5,9]]){
    const bar=element('i');
    bar.style.cssText='background:var(--sample-'+(rise?'up':'down')+');top:'+offset+'px;height:'+height+'px';
    sample.append(bar);
  }
  box.append(sample);
  for(const [k,label] of [['up','上涨'],['down','下跌']]){
    const field=element('div',undefined,'candle-field'),hex=element('input');
    const picker=button('',()=>showMixer(k),'candle-swatch');
    picker.id='candle-'+k;picker.dataset.press='';picker.title='选择'+label+'颜色';
    picker.setAttribute('aria-label',picker.title);picker.setAttribute('aria-controls',mixer.box.id);
    picker.setAttribute('aria-expanded','false');
    picker.style.setProperty('--swatch','var(--sample-'+k+')');
    hex.type='text';hex.id=picker.id+'-hex';hex.maxLength=7;hex.spellcheck=false;hex.autocomplete='off';
    hex.setAttribute('aria-label',label+'色值，六位十六进制');
    hex.onfocus=()=>{if(active&&active!==k)showMixer(k);};
    hex.oninput=()=>{
      const color='#'+hex.value.trim().replace(/^#/,'').toLowerCase();
      if(isHexColor(color))commit({...customCandles(),[k]:color});
      else hex.setAttribute('aria-invalid','true');
    };
    hex.onblur=()=>{if(!box.hidden)preview(customCandles());};
    hex.onkeydown=e=>{
      if(isIMEEvent(e))return;
      if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();hex.blur();}
    };
    controls[k]={label,picker,hex};
    field.append(element('span',label),picker,hex);box.append(field);
  }
  const swap=button('互换',()=>{
    const {up,down}=customCandles();
    commit({up:down,down:up});
  },'panel-text');
  swap.id='candle-swap';swap.dataset.press='';swap.title='互换上涨和下跌颜色';
  box.append(swap,mixer.box,element('small','点色块选色，或输入六位色值。自选和持仓沿用原来的涨跌配色。'));
  box.hidden=mode.value!=='custom';
  if(!box.hidden)preview(customCandles());
  body.append(box);
  const mixedRow=mixedPnlSetting(body);
}
function settingsPanel(activeTab='chart'){
  const pages=[['chart','图表外观'],['sources','数据源配置'],['dingtalk','钉钉推送']];
  if(desktopSupports('ai'))pages.push(['ai_config','AI 配置'],['ai_plugins','AI 插件']);
  if(desktopSupports('backup'))pages.push(['backup','备份与恢复'],['updates','软件更新']);
  if(!pages.some(([id])=>id===activeTab))activeTab='chart';
  const {page:body,link,reveal}=panelBrowser('工作台设置','settings-browser');
  const a=workspace.appearance;
  for(const [id,label] of pages){
    const btn=link(id,label,id,id===activeTab,()=>settingsPanel(id));
    if(id==='updates'&&appUpdateState?.available&&!appUpdateState.busy)btn.classList.add('update-dot');
    if(id===activeTab)btn.dataset.initialFocus='';
  }
  reveal();

  if(activeTab==='updates'){
    renderUpdateSettings(body);
    return;
  }
  if(activeTab==='backup'){
    renderBackupSettings(body);
    return;
  }
  if(activeTab==='ai_config'){
    const content=element('div');
    body.append(content);
    window.renderAIConfigTab?.(content);
    return;
  }
  if(activeTab==='ai_plugins'){
    const content=element('div');
    body.append(content);
    window.renderAIPluginsTab?.(content);
    return;
  }

  if(activeTab==='chart'){
    let onThemeChange=null;
    function apply(key,value){a[key]=value;applyAppearance();saveWorkspace();}
    sectionTitle(body,'外观与主题');
    const themeRow=element('div',undefined,'row theme-row');
    const pick=key=>changePalette(key,()=>{updateChoices();onThemeChange?.();});
    const choice=dropdown({},themeKey(),pick);
    choice.id='theme-choice';
    const label=element('label',window.KlyncWorkshop?'配色':'主题');
    label.htmlFor=choice.id;
    function updateChoices(){
      choice.replaceChildren(...currentThemeChoices().map(([key,name])=>new Option(name,key)));
      if(themeKey()==='snapshot'){
        const snapshot=new Option('当前 · 修改前的配色','snapshot');
        snapshot.disabled=true;choice.prepend(snapshot);
      }
      choice.value=themeKey();
    }
    updateChoices();
    themeRow.append(label,themeModeSwitch(false,pick),choice);
    body.append(themeRow);
    window.KlyncWorkshop?.settings(body);
    row(body,'图表样式',dropdown(candleTypes,a.candle,value=>apply('candle',value)));
    renderCandleSettings(body,apply);
    row(body,'加密涨跌幅基准',dropdown({utc0:'UTC 0:00（北京 08:00 日线）','24h':'24 小时滚动'},getCryptoChangeMode(),value=>{
      a.cryptoChangeMode=value;invalidateLiveQuotes();saveWorkspace();
      for(const [k,v] of quoteBook.entries()){
        const src=k.split(':')[0];
        if(cryptoSpotSources.has(src)||markets[src]?.group==='crypto')quoteBook.set(k,{...v,prev:null,change:null});
      }
      syncWatchStreams();
      pollLiveBatchQuotes(true);
      updatePriceChange();
      scheduleMenuBarSync(true);
    }));
    const iconGrid=element('div',undefined,'icon-picker-grid');
    const paintIconGrid=()=>{
      iconGrid.replaceChildren();
      const cur=a.iconTheme||'dark';
      for(const [val,label] of iconChoices){
        const btn=button('',()=>{apply('iconTheme',val);paintIconGrid();},'icon-pick-btn');
        btn.setAttribute('aria-pressed',String(cur===val));
        const visualMode=val==='auto'?(getThemeMeta(a.theme).isDark?'dark':'light'):val;
        const ic=element('span',undefined,'icon-pick-svg');
        ic.innerHTML=klyncIconSvg(visualMode,28);
        btn.append(ic,element('span',label,'icon-pick-label'));
        iconGrid.append(btn);
      }
    };
    onThemeChange=paintIconGrid;
    paintIconGrid();
    const iconRow=element('div',undefined,'icon-picker-block');
    iconRow.append(element('div','应用图标 (Dock · 黑白底 × 红绿柱)','icon-picker-title'),iconGrid);
    if(desktopSupports('icon'))body.append(iconRow);
    if(desktopSupports('menuBar')){
      row(body,'常驻顶部菜单栏',checkbox(a.menuBar!==false,value=>{
        apply('menuBar',value);
        if($('floating-ball'))$('floating-ball').disabled=!value;
        scheduleMenuBarSync(true);
      }));
      if(window.klyncDesktop&&desktopSupports('floatingBall')){
        const ball=checkbox(a.floatingBall===true,()=>window.toggleFloatingBall());
        ball.id='floating-ball';ball.disabled=a.menuBar===false;
        row(body,'桌面悬浮球（需要托盘）',ball);
        body.append(element('p','拖动调整位置，单击展开行情，右键可隐藏。','ball-help'));
      }
      if(window.klyncDesktop&&desktopSupports('notifications')){
        row(body,'价格警报系统通知（需要托盘）',checkbox(!!a.systemNotifications,value=>apply('systemNotifications',value)));
      }else if(!window.klyncDesktop){
        const toggle=checkbox(macPriceNotifications,async enabled=>{
          toggle.disabled=true;
          try{
            macPriceNotifications=await nativeWorkspace({action:'alert_notifications',enabled})===true;
            if(enabled&&!macPriceNotifications)notify('请在系统设置的「通知」中允许 Klync 发送通知。');
          }catch{notify('无法更改系统通知设置。');}
          finally{toggle.checked=macPriceNotifications;toggle.disabled=false;}
        });
        toggle.id='mac-price-notifications';
        row(body,'价格警报系统通知（仅本机）',toggle);
      }
      row(body,'顶部菜单栏展示',dropdown({off:'仅显示图标',pin:'固定当前标的现价',rotate:'自动轮播自选现价'},getMenuBarTickerMode(),value=>{
        a.menuBarTicker=value;a.menuBarPrice=value!=='off';saveWorkspace();scheduleMenuBarSync(true);
      }));
    }
    row(body,'隐私模式（隐藏盈亏）',checkbox(!!a.privacyMode,value=>{
      a.privacyMode=value;window.paperDesk?.sync();saveWorkspace();updatePriceChange();renderAlertLines();scheduleMenuBarSync(true);
    }));
    row(body,'盈亏显示货币',dropdown(PNL_CCY_CHOICES,getPnlCurrency(),value=>setPnlCurrency(value)));
    row(body,'本地持仓与盈亏',button('管理持仓与成本…',()=>openPortfolioPanel()));

    sectionTitle(body,'坐标与刻度');
    for(const [title,key,choices] of [
      ['右侧小数位数','pricePrecision',precisionOptions],
      ['价格坐标','axis',{normal:'线性',percentage:'百分比',logarithm:'对数'}],
      ['价格轴位置','position',{right:'右侧',left:'左侧'}],
      ['时区','zone',{market:'跟随市场',UTC:'UTC','Asia/Shanghai':'上海','America/New_York':'纽约','Europe/London':'伦敦','Asia/Tokyo':'东京'}]
    ])row(body,title,dropdown(choices,String(a[key]??(key==='pricePrecision'?'2':'')),value=>apply(key,value)));
    row(body,'倒置价格轴',checkbox(a.reverse,value=>apply('reverse',value)));

    sectionTitle(body,'图表辅助元素');
    row(body,'行情提示','tooltip' in a?dropdown({always:'常显',follow_cross:'跟随十字光标',none:'隐藏'},a.tooltip,value=>apply('tooltip',value)):dropdown({},'always',()=>{}));
    for(const [title,key] of [['网格线','grid'],['十字光标','cross'],['最新价标记','last']])row(body,title,checkbox(a[key],value=>apply(key,value)));
    actions(body,button('重置图表视图',()=>{closePanel();resetChartView();}),button('放大',()=>zoomActiveCharts(1.25)),button('缩小',()=>zoomActiveCharts(0.8)),
      button('回到最新',()=>{closePanel();activeChart()?.scrollToRealTime(160);}));
    if(window.klyncDesktop)actions(body,button('关于 Klync',()=>{
      nativeWorkspace({action:'about'}).catch(e=>notify(e.message));
    }));
    return;
  }

  const content=element('div');
  content.append(element('p','正在读取本机安全配置…','hint'));
  body.append(content);

  backendCall({op:'get_settings'}).then(cfg=>{
    if(!body.contains(content))return;
    content.replaceChildren();
    if(activeTab==='sources'){
      const catalog=cfg.catalog||[];
      const alp=cfg.alpaca||{};
      const removed=cfg.removedBuiltins||[];
      const banner=element('div',undefined,'status-banner');
      banner.append(
        element('span','已管理 '+catalog.length+' 个数据源 · Alpaca：'+(alp.configured?(alp.origin+' · '+alp.keyMask):'未配置')),
        element('span','~/.config/klinechart/ (0600)')
      );
      content.append(banner);

      const topBtns=[
        button('＋ 新增数据源',()=>openSourceEditor(null,catalog),'primary')
      ];
      if(removed.length){
        topBtns.push(button('恢复已移除的内置源 ('+removed.length+')',async()=>{
          try{
            const res=await backendCall({op:'restore_builtin_sources'});
            if(res.catalog)applySourceCatalog(res.catalog);
            notify('已恢复 '+removed.length+' 个已移除的内置数据源');
            settingsPanel('sources');
          }catch(e){notify(e.message);}
        }));
      }
      sourceToolbar(content,topBtns);

      sectionTitle(content,'全部数据源（可自由启停 / 编辑 / 测试 / 删除）',catalog.length+' 项');
      for(const item of catalog){
        const card=element('div',undefined,'src-card'+(item.enabled===false?' is-disabled':''));
        const feedback=element('p','','src-result');feedback.setAttribute('role','status');
        const info=element('div',undefined,'src-card-info');
        const head=element('div',undefined,'src-card-title');
        head.append(element('span',item.name),element('span',adapterLabels[item.kind]||item.kind,'src-kind-tag'));
        const sub=element('span',item.id+(['cn','hk'].includes(item.group)?'':' · 默认代码 '+(item.tickers||[]).slice(0,3).join(', '))+(item.builtin?' · 内置':' · 自定义'),'src-card-sub');
        info.append(head,sub);

        const ops=element('div',undefined,'src-card-ops');
        const toggle=checkbox(item.enabled!==false,async checked=>{
          try{
            const res=await backendCall({op:'save_source_item',...item,enabled:checked});
            if(res.catalog)applySourceCatalog(res.catalog);
            settingsPanel('sources');
          }catch(e){feedback.textContent=e.message;toggle.checked=!checked;}
        });
        toggle.title=item.enabled!==false?'点击停用':'点击启用';
        toggle.setAttribute('aria-label',toggle.title+' '+item.name);

        const testBtn=button('测试',async()=>{
          testBtn.disabled=true;feedback.textContent='正在测试 '+item.name+'…';
          const t0=Date.now();
          try{
            const sym=(item.tickers&&item.tickers[0])||'ETH/USDT';
            const p=(item.periods&&item.periods.includes('1d'))?'1d':((item.periods&&item.periods[0])||'1d');
            const res=await history({source:item.id,symbol:sym,period:p,abort:new AbortController()},{refresh:'1'});
            feedback.textContent='✓ '+item.name+' ('+sym+') 连通正常 · '+res.bars.length+' 根 · '+(Date.now()-t0)+'ms · '+res.label;
          }catch(e){
            feedback.textContent='✗ '+item.name+' 测试失败：'+e.message;
          }finally{testBtn.disabled=false;}
        });
        const editBtn=button('编辑',()=>openSourceEditor(item,catalog));
        const delBtn=button('删除',async()=>{
          try{
            const res=await backendCall({op:'delete_source_item',id:item.id});
            if(res.catalog)applySourceCatalog(res.catalog);
            notify('已删除数据源「'+item.name+'」');
            settingsPanel('sources');
          }catch(e){feedback.textContent=e.message;}
        },'danger');
        card.dataset.kind=item.kind||item.id;
        testBtn.classList.add('src-test');editBtn.classList.add('src-edit');
        ops.append(toggle,testBtn,editBtn,delBtn);
        card.append(info,ops,feedback);
        content.append(card);
      }
      return;
    }

    if(activeTab==='dingtalk'){
      const dt=cfg.dingtalk||{};
      const banner=element('div',undefined,'status-banner');
      banner.append(
        element('span','当前状态：'+(dt.hasWebhook?(dt.enabled?'已启用':'已配置（未启用）'):'未配置')+(dt.webhookMask?' · '+dt.webhookMask:'')),
        element('span',dt.hasSecret?'已加签':'未加签')
      );
      content.append(banner);

      sectionTitle(content,'钉钉自定义机器人推送');
      let enabledVal=!!dt.enabled;
      const enableChk=checkbox(enabledVal,checked=>{enabledVal=checked;});
      const hookInput=element('input');hookInput.type='password';hookInput.autocomplete='off';
      hookInput.placeholder=dt.hasWebhook?'留空保留当前 Webhook 地址':'https://oapi.dingtalk.com/robot/send?access_token=...';
      const secretInput=element('input');secretInput.type='password';secretInput.autocomplete='off';
      secretInput.placeholder=dt.hasSecret?'同一地址留空保留密钥，更换地址请重新填写':'可选：SEC... 加签密钥';
      const kwInput=element('input');kwInput.type='text';kwInput.maxLength=40;kwInput.value=dt.keyword||'';
      kwInput.placeholder='可选：钉钉安全关键词（如 行情）';

      row(content,'警报触发时推送钉钉',enableChk);
      row(content,'Webhook 地址',hookInput);
      row(content,'加签密钥 Secret',secretInput);
      row(content,'安全关键词',kwInput);
      content.append(element('p','仅支持官方 https://oapi.dingtalk.com/robot/send 地址。密钥保存在本机 ~/.config/klinechart/dingtalk.json（权限 0600），绝不写入普通工作区。','hint'));

      const feedback=element('p','','hint');feedback.setAttribute('role','status');
      const saveBtn=button('保存钉钉配置',async()=>{
        saveBtn.disabled=true;feedback.textContent='正在保存…';
        try{
          await backendCall({
            op:'save_dingtalk',
            enabled:enabledVal,
            webhook:hookInput.value.trim(),
            secret:secretInput.value.trim(),
            keyword:kwInput.value.trim()
          });
          notify('钉钉推送配置已保存');
          settingsPanel('dingtalk');
        }catch(e){feedback.textContent=e.message;}
        finally{saveBtn.disabled=false;}
      },'primary');

      const testBtn=button('发送测试消息',async()=>{
        testBtn.disabled=true;feedback.textContent='正在发送钉钉测试消息…';
        try{
          await backendCall({
            op:'test_dingtalk',
            enabled:enabledVal,
            webhook:hookInput.value.trim(),
            secret:secretInput.value.trim(),
            keyword:kwInput.value.trim()
          });
          feedback.textContent='测试消息已发送，本次测试未修改配置。若要应用更改，请点击“保存钉钉配置”。';
          notify('钉钉测试推送成功');
        }catch(e){feedback.textContent=e.message+'。本次测试未修改配置。';}
        finally{testBtn.disabled=false;}
      });

      const actBtns=[saveBtn,testBtn];
      if(dt.hasWebhook){
        actBtns.push(button('清除配置',async()=>{
          try{
            await backendCall({op:'save_dingtalk',clearDingtalk:true});
            notify('已清除钉钉推送配置');
            settingsPanel('dingtalk');
          }catch(e){feedback.textContent=e.message;}
        },'danger'));
      }
      actions(content,...actBtns);
      content.append(feedback);
    }
  }).catch(e=>{
    if(!body.contains(content))return;
    content.replaceChildren(element('p','无法读取本机配置服务：'+(e?.message||'请使用 Mac 客户端运行'),'hint'));
  });
}

/* ============ TradingView 核心交互移植：重置、右键菜单、克隆、测距、跳日期、跨度、快捷键 ============ */
async function copyText(text, confirmation){
  const value=String(text);
  try{
    if(window.klyncDesktop||window.webkit?.messageHandlers?.workspace){
      if(!await nativeWorkspace({action:'copy_text',text:value}))throw Error('copy');
    }else{
      await navigator.clipboard.writeText(value);
    }
    notify(confirmation||('已复制价格 '+value));
    return true;
  }catch{
    notify('复制失败，请检查剪贴板是否被占用后重试');
    return false;
  }
}

function resetPriceScale(){
  if(!chart)return;
  workspace.appearance.axis='normal';
  workspace.appearance.reverse=false;
  applyPriceAxis(chart);
  syncScaleButtons();saveWorkspace();
  requestAnimationFrame(renderAlertLines);
  notify('已重置价格刻度');
}

function resetPaneView(targetChart,key,el,rightMargin){
  targetChart.setBarSpace(defaultBarSpace(key,el));
  targetChart.setOffsetRightDistance(rightMargin);
  applyPriceAxis(targetChart);
  targetChart.scrollToRealTime(160);
}

function resetGridPanes(panes){
  syncingGridZoom=true;
  try{
    for(const inst of panes){
      if(inst.chart)resetPaneView(inst.chart,inst.pane.period,inst.el,60);
    }
  }finally{syncingGridZoom=false;}
  requestAnimationFrame(renderAlertLines);
}

function activeChart(){
  if(!isMultiGridActive())return chart;
  return multiGridInstances.find(x=>x.index===getActiveTab().activePane)?.chart;
}
function zoomActiveCharts(scale){
  if(isMultiGridActive()){
    if(workspace.appearance.syncGridZoom!==false){
      syncingGridZoom=true;
      try{for(const inst of multiGridInstances)inst.chart?.zoomAtCoordinate(scale);}
      finally{syncingGridZoom=false;}
    }else{
      activeChart()?.zoomAtCoordinate(scale);
    }
    return;
  }
  chart?.zoomAtCoordinate(scale);
}

function resetChartView(){
  if(isMultiGridActive()){
    resetGridPanes(multiGridInstances);
    notify('已重置全部 '+multiGridInstances.length+' 个窗口视图');
    return;
  }
  if(!chart)return;
  clearMeasure();
  if(workspace.appearance.reverse){
    workspace.appearance.reverse=false;
    saveWorkspace();
  }
  resetPaneView(chart,view?.period,$('chart'),80);
  requestAnimationFrame(renderAlertLines);
  notify('已重置图表视图');
}

function placeHorizontalAtPrice(price, timestamp){
  if(!toolsReady||!Number.isFinite(price))return;
  leaveDrawing();
  const pt={value:price};
  if(Number.isFinite(timestamp))pt.timestamp=timestamp;
  const pen={...workspace.pen};
  const opt=overlayOptions(view,'horizontalStraightLine',pen,'');
  const id=chart.createOverlay({...opt,points:[pt]});
  if(id){
    const created=chart.getOverlays({id})[0];
    if(created){
      selected=id;
      saveOverlay(created,pen);
      syncDrawingButtons();
      notify('已在 '+formatPrice(price,view.source)+' 放置水平线');
    }
  }
}

function cloneSelectedOverlay(){
  if(!toolsReady||!selected)return;
  const source=drawingList().find(x=>x.id===selected);
  if(!source)return;
  const cloned=structuredClone(source);
  cloned.id='clone_'+Date.now()+'_'+Math.random().toString(36).slice(2,6);
  cloned.lock=false;
  const vertical=['verticalStraightLine','verticalRayLine','verticalSegment'].includes(cloned.name);
  const bars=chart.getDataList?.()||[];
  const stepMs=bars.length>1?Math.abs(bars.at(-1).timestamp-bars.at(-2).timestamp):3600000;
  cloned.points=cloned.points.map(p=>{
    const next={...p};
    if(vertical && Number.isFinite(next.timestamp))next.timestamp+=stepMs*2;
    else if(Number.isFinite(next.value))next.value=Number((next.value*1.012).toPrecision(8));
    return next;
  });
  replaying=true;
  try{
    chart.createOverlay({...overlayOptions(view,cloned.name,cloned.pen,cloned.text),id:cloned.id,points:cloned.points,lock:false,visible:cloned.visible});
  }finally{replaying=false;}
  selected=cloned.id;
  setDrawingList([...drawingList(),cloned]);
  syncDrawingButtons();
  notify('已克隆 '+drawNames[cloned.name]);
}

function openGoToDate(){
  if(!chart)return;
  const body=openPanel('跳转到指定日期');
  const field=element('input');
  field.type='text';
  const now=new Date();
  const pad=n=>String(n).padStart(2,'0');
  field.value=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
  field.placeholder='YYYY-MM-DD 或 YYYY-MM-DD HH:mm';
  row(body,'目标日期时间',field);
  const hint=element('p','将在当前已加载 K 线中定位至最接近该日期的 K 线位置。','hint');
  body.append(hint);
  const go=button('立即跳转',()=>{
    const raw=field.value.trim().replace(/\//g,'-');
    const ts=Date.parse(raw.includes(' ')?raw.replace(' ','T'):raw+'T00:00:00');
    if(!Number.isFinite(ts)){hint.textContent='日期格式无效，请输入如 2026-12-01 或 2026-12-01 09:30。';field.focus();return;}
    const bars=chart.getDataList?.()||[];
    if(!bars.length){hint.textContent='当前尚未加载 K 线数据。';return;}
    const first=bars[0].timestamp, last=bars.at(-1).timestamp;
    const clamped=Math.min(Math.max(ts,first),last);
    chart.scrollToTimestamp(clamped,160);
    closePanel();
    notify(ts<first?'已定位至当前最早已加载 K 线（可继续左拖加载更早历史）':'已跳转至 '+raw);
  },'primary');
  actions(body,go);
  field.onkeydown=e=>{if(e.key==='Enter'&&!isIMEEvent(e)){e.preventDefault();go.click();}};
}

function applyTimeRange(rangeKey){
  if(!chart||!view)return;
  const preferred={
    '1D':{ms:86400000,period:'15m',fallback:'15m'},
    '5D':{ms:5*86400000,period:'1h',fallback:'1h'},
    '1M':{ms:30*86400000,period:'4h',fallback:'1d'},
    '3M':{ms:90*86400000,period:'1d',fallback:'1d'},
    '1Y':{ms:365*86400000,period:'1d',fallback:'1d'}
  };
  const fitBars=count=>{
    const size=chart.getSize('candle_pane','main')||{width:760};
    const width=Math.max(240,(size.width||760)-40);
    const space=Math.min(26,Math.max(2.5,width/Math.max(12,count)));
    chart.setBarSpace(space);
    chart.setOffsetRightDistance(48);
    chart.scrollToRealTime(160);
  };
  if(rangeKey==='ALL'){
    const bars=chart.getDataList?.()||[];
    if(bars.length)fitBars(bars.length);
    return;
  }
  const spec=preferred[rangeKey];
  if(!spec)return;
  const bars=chart.getDataList?.()||[];
  if(bars.length>=2){
    const span=bars.at(-1).timestamp-bars[0].timestamp;
    const targetCount=bars.filter(b=>b.timestamp>=bars.at(-1).timestamp-spec.ms).length;
    if(targetCount>=8 && span>=spec.ms*0.55){
      fitBars(targetCount);
      return;
    }
  }
  const nextPeriod=periodAllowed(view.source,spec.period)?spec.period:spec.fallback;
  if(nextPeriod!==period && periodAllowed(view.source,nextPeriod)){
    period=nextPeriod;drawNav();show();
    setTimeout(()=>{
      const loaded=chart?.getDataList?.()||[];
      if(!loaded.length)return;
      const cnt=loaded.filter(b=>b.timestamp>=loaded.at(-1).timestamp-spec.ms).length;
      fitBars(cnt>=8?cnt:loaded.length);
    },450);
  }else if(bars.length){
    fitBars(bars.length);
  }
}

/* ============ TradingView 多标签页 + 单标签页 1/2/4 多图分屏监控 ============ */
function defaultPanesForTab(firstSource, firstSymbol, firstPeriod){
  const list=[{source:firstSource,symbol:firstSymbol,period:firstPeriod}];
  const pool=[...(workspace?.watch||[]),
    {source:'binance',symbol:'BTC/USDT'},{source:'binance',symbol:'ETH/USDT'},
    {source:'alpaca',symbol:'AAPL'},{source:'ashare',symbol:'SH000001'}];
  for(const item of pool){
    if(list.length>=4)break;
    if(!markets[item.source])continue;
    if(list.some(x=>x.source===item.source&&x.symbol===item.symbol))continue;
    const p=periodAllowed(item.source,firstPeriod,item.symbol)?firstPeriod:(markets[item.source].periods?.includes('1d')?'1d':'1h');
    list.push({source:item.source,symbol:item.symbol,period:p});
  }
  while(list.length<4)list.push({...list[0]});
  return list;
}
function ensureTabs(){
  if(!Array.isArray(workspace.tabs)||!workspace.tabs.length){
    workspace.tabs=[{
      id:'tab_'+Date.now(),
      title:'',
      layout:'1',
      activePane:0,
      maximized:false,
      panes:defaultPanesForTab($('source').value||'binance',($('symbol').value||'ETH/USDT').trim().toUpperCase(),period||'1h')
    }];
  }
  if(!workspace.tabs.some(t=>t.id===workspace.activeTabId)){
    workspace.activeTabId=workspace.tabs[0].id;
  }
}
function getActiveTab(){
  ensureTabs();
  return workspace.tabs.find(t=>t.id===workspace.activeTabId)||workspace.tabs[0];
}
function paneCountForLayout(layout){return layout==='4'?4:(layout==='2h'||layout==='2v')?2:1;}
function isMultiGridActive(tab=getActiveTab()){
  return tab && paneCountForLayout(tab.layout)>1 && !tab.maximized;
}

function renderTabBar(){
  const bar=$('tabbar');
  if(!bar||!workspace)return;
  ensureTabs();
  bar.replaceChildren();
  const hubActive=typeof isMarketHubOpen==='function' && isMarketHubOpen();
  const aiFull=typeof isAIFullscreen==='function' && isAIFullscreen();
  const hubTab=button('',null,'tab-item tab-hub');
  hubTab.setAttribute('role','tab');
  hubTab.setAttribute('aria-selected',String(!aiFull && hubActive));
  hubTab.title='市场总览 · 行情、市场排行与宏观数据 (⌘0)';
  hubTab.innerHTML='<svg class="ic tab-hub-ic" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><rect x="2" y="2.2" width="5" height="5" rx="1.2" fill="currentColor" fill-opacity=".85"/><rect x="9" y="2.2" width="5" height="3.2" rx="1" fill="currentColor" fill-opacity=".55"/><rect x="9" y="7.2" width="5" height="6.6" rx="1.2" fill="currentColor" fill-opacity=".85"/><rect x="2" y="9" width="5" height="4.8" rx="1" fill="currentColor" fill-opacity=".55"/></svg><span class="tab-label">市场总览</span><kbd class="tab-hub-kbd" aria-hidden="true">⌘0</kbd>';
  hubTab.onclick=()=>{
    if(aiFull){closeAIDrawer?.();openMarketHub(false);return;}
    if(hubActive)closeMarketHub(true); else openMarketHub(false);
  };
  bar.append(hubTab);
  const sep=element('i',undefined,'v-sep tab-hub-sep');
  sep.setAttribute('aria-hidden','true');
  bar.append(sep);
  for(const tab of workspace.tabs){
    const active=!aiFull && !hubActive && tab.id===workspace.activeTabId;
    const activePane=tab.panes[tab.activePane]||tab.panes[0];
    const autoTitle=tab.title || (formatAssetLabel(activePane.source,activePane.symbol)+' · '+(periods[activePane.period]?.[2]||activePane.period));
    const el=element('div',undefined,'tab-item');
    el.setAttribute('role','tab');
    el.setAttribute('aria-selected',String(active));
    el.title=autoTitle+'（双击重命名）';
    el.onclick=e=>{if(!e.target.closest('.tab-close'))switchTab(tab.id);};
    el.ondblclick=e=>{
      if(e.target.closest('.tab-close'))return;
      const body=openPanel('重命名标签页');
      const field=element('input');field.maxLength=24;field.value=tab.title||'';field.placeholder='留空自动显示当前标的';
      row(body,'标签名称',field);
      const ok=button('保存',()=>{tab.title=field.value.trim();saveWorkspace();renderTabBar();closePanel();},'primary');
      actions(body,ok);
      field.onkeydown=ev=>{if(ev.key==='Enter'&&!isIMEEvent(ev)){ev.preventDefault();ok.click();}};
    };
    el.append(element('span',undefined,'tab-dot'),element('span',autoTitle,'tab-label'));
    const cnt=paneCountForLayout(tab.layout);
    if(cnt>1)el.append(element('span',cnt+'屏','tab-layout-tag'));
    if(workspace.tabs.length>1){
      const x=button('×',e=>{e.stopPropagation();closeTab(tab.id);},'tab-close');
      x.title='关闭标签页 (⌘W)';
      x.setAttribute('aria-label','关闭标签页');
      el.append(x);
    }
    bar.append(el);
  }
  const addBtn=button('＋',createTab,'tab-add');
  addBtn.title='新建标签页 (⌘T)';
  addBtn.setAttribute('aria-label','新建标签页');
  bar.append(addBtn);

  const cur=getActiveTab();
  const cnt=paneCountForLayout(cur.layout);
  const multi=isMultiGridActive(cur);
  if($('restore-grid-btn')){
    $('restore-grid-btn').hidden=!(cnt>1 && cur.maximized);
    if($('restore-grid-label'))$('restore-grid-label').textContent='返回 '+cnt+' 屏';
  }
  if($('sync-zoom-btn')){
    $('sync-zoom-btn').hidden=!multi;
    const synced=workspace.appearance.syncGridZoom!==false;
    $('sync-zoom-btn').setAttribute('aria-pressed',String(synced));
    $('sync-zoom-btn').textContent=synced?'🔗 同步缩放':'独立缩放';
  }
  if($('layout-quick')){
    $('layout-quick').setAttribute('aria-pressed',String(cnt>1));
  }
}

function createTab(){
  if(typeof isAIFullscreen==='function' && isAIFullscreen())closeAIDrawer();
  if(typeof isMarketHubOpen==='function' && isMarketHubOpen())closeMarketHub(false);
  const cur=getActiveTab();
  const base=cur.panes[cur.activePane]||cur.panes[0];
  const nextTab={
    id:'tab_'+Date.now()+'_'+Math.random().toString(36).slice(2,5),
    title:'',
    layout:'1',
    activePane:0,
    maximized:false,
    panes:defaultPanesForTab(base.source,base.symbol,base.period)
  };
  workspace.tabs.push(nextTab);
  workspace.activeTabId=nextTab.id;
  saveWorkspace();
  activateCurrentTab();
}
function closeTab(id){
  if(workspace.tabs.length<=1){notify('至少保留一个标签页');return;}
  const idx=workspace.tabs.findIndex(t=>t.id===id);
  if(idx<0)return;
  workspace.tabs.splice(idx,1);
  if(workspace.activeTabId===id){
    workspace.activeTabId=workspace.tabs[Math.max(0,idx-1)].id;
    saveWorkspace();
    activateCurrentTab();
  }else{
    saveWorkspace();
    renderTabBar();
  }
}
function switchTab(id){
  const wasAIFull=typeof isAIFullscreen==='function' && isAIFullscreen();
  const wasHub=typeof isMarketHubOpen==='function' && isMarketHubOpen();
  if(wasAIFull)closeAIDrawer();
  if(wasHub)closeMarketHub(false);
  if(workspace.activeTabId===id){
    if(wasHub||wasAIFull)renderTabBar();
    return;
  }
  workspace.activeTabId=id;
  saveWorkspace();
  activateCurrentTab();
}
function cycleWorkspaceTab(delta=1){
  if($('panel')?.open)return;
  const list=workspace?.tabs||[];
  if(list.length<2)return;
  const cur=list.findIndex(t=>t.id===workspace.activeTabId);
  const next=((cur<0?0:cur)+delta+list.length)%list.length;
  switchTab(list[next].id);
}
window.cycleWorkspaceTab=cycleWorkspaceTab;

function disposeMultiGrid(){
  for(const inst of multiGridInstances){
    try{inst.abort?.abort();}catch{}
    try{inst.stop?.();}catch{}
    try{if(inst.chart && inst.el)klinecharts.dispose(inst.el);}catch{}
  }
  multiGridInstances=[];
  const grid=$('multi-grid');
  if(grid){grid.hidden=true;grid.replaceChildren();}
}
function resizeMultiGrid(){
  for(const inst of multiGridInstances){
    inst.chart?.resize?.();
    renderAssetLinesIntoLayer(inst.alertsLayer,inst.chart,inst.pane,inst.el);
  }
}

function focusGridPane(index){
  const tab=getActiveTab();
  const cnt=paneCountForLayout(tab.layout);
  tab.activePane=Math.max(0,Math.min(cnt-1,index));
  const pane=tab.panes[tab.activePane];
  if(pane){
    $('source').value=markets[pane.source]?pane.source:'';
    $('symbol').value=pane.symbol;
    period=pane.period;
    drawNav();
    const paneLabel=formatAssetLabel(pane.source,pane.symbol);
    if($('trigger-symbol'))$('trigger-symbol').textContent=paneLabel;
    if($('trigger-market'))$('trigger-market').textContent=venueShort[pane.source]||pane.source;
    $('title').textContent=paneLabel;
    $('origin').textContent=markets[pane.source]?.name||pane.source;
    view={source:pane.source,symbol:pane.symbol,period:pane.period,needsKey:multiGridInstances.find(i=>i.index===index)?.needsKey,zone:markets[pane.source]?.zone||'UTC',abort:new AbortController(),lastTime:0};
    window.paperDesk?.sync();
    renderWatch();
    if(markets[pane.source])window.syncAIWithActiveAsset?.(pane.source,pane.symbol,assetDisplayName(pane));
    else status(unavailableSourceMessage(pane),'error');
  }
  for(const inst of multiGridInstances){
    inst.cell?.classList.toggle('is-active',inst.index===tab.activePane);
  }
  saveWorkspace();
  renderTabBar();
}

function syncGridZoomFrom(sourceInst){
  if(syncingGridZoom || workspace.appearance.syncGridZoom===false || !sourceInst?.chart)return;
  const bar=sourceInst.chart.getBarSpace?.()?.bar;
  if(!Number.isFinite(bar))return;
  syncingGridZoom=true;
  try{
    for(const other of multiGridInstances){
      if(other!==sourceInst && other.chart){
        other.chart.setBarSpace(bar);
      }
    }
  }finally{syncingGridZoom=false;}
}

function toggleSyncGridZoom(){
  workspace.appearance.syncGridZoom=workspace.appearance.syncGridZoom===false;
  saveWorkspace();
  renderTabBar();
  notify(workspace.appearance.syncGridZoom?'已开启多屏同步缩放':'已切换为单屏独立缩放');
}

function openGridPaneContextMenu(e, inst){
  e.preventDefault();e.stopPropagation();
  focusGridPane(inst.index);
  closeFlyout();closeContextMenu();
  const menu=$('ctx-menu');
  const addItem=(label,action,{kbd='',checked=null}={})=>{
    const btn=button('',()=>{closeContextMenu();action();},'ctx-item');
    const left=element('span',undefined,'ctx-left');
    if(checked!==null)left.append(element('span',checked?'✓':'','ctx-check'));
    left.append(element('span',label));
    btn.append(left);
    if(kbd)btn.append(element('span',kbd,'ctx-kbd'));
    menu.append(btn);
  };
  menu.append(element('div',inst.pane.symbol+' · '+(venueShort[inst.pane.source]||inst.pane.source),'ctx-head'));
  addItem('重置此窗口视图',()=>{resetGridPanes([inst]);notify('已重置 '+inst.pane.symbol+' 视图');});
  addItem('重置全部 '+multiGridInstances.length+' 个窗口视图',resetChartView,{kbd:'⌥R'});
  menu.append(element('div',undefined,'ctx-sep'));
  addItem('多屏同步缩放',toggleSyncGridZoom,{checked:workspace.appearance.syncGridZoom!==false});
  addItem('最大化此窗口（进入画线）',()=>toggleMaximizePane(inst.index),{kbd:'双击顶栏'});
  addItem('切换此窗口标的…',openSymbolSearch,{kbd:'⌘K'});
  addItem('复制此标的行情…',()=>openQuoteCopy(inst.pane));
  if(window.paperDesk)addItem('模拟交易…',()=>window.paperDesk.open());
  menu.hidden=false;
  const vw=window.innerWidth||1200, vh=window.innerHeight||760;
  const mw=menu.offsetWidth||230, mh=menu.offsetHeight||210;
  menu.style.left=(e.clientX+mw>vw-8?Math.max(8,e.clientX-mw):e.clientX)+'px';
  menu.style.top=(e.clientY+mh>vh-8?Math.max(8,vh-mh-8):e.clientY)+'px';
}

function mountGridPane(index, pane, cell){
  const head=element('div',undefined,'pane-head');
  const left=element('div',undefined,'pane-title-wrap');
  const symBtn=button(formatAssetLabel(pane.source,pane.symbol),e=>{e.stopPropagation();focusGridPane(index);openSymbolSearch();},'pane-sym');
  symBtn.title=symBtn.textContent+' · 点击切换该窗口标的';
  const srcTag=element('span',venueShort[pane.source]||pane.source,'pane-src');
  const allowed=periodsForAsset(pane.source,pane.symbol);
  if(markets[pane.source]&&!allowed.includes(pane.period))pane.period=allowed.includes('1d')?'1d':allowed[0];
  const perBtn=button(periods[pane.period]?.[2]||pane.period,e=>{
    e.stopPropagation();
    const nextP=allowed[(allowed.indexOf(pane.period)+1)%allowed.length];
    pane.period=nextP;saveWorkspace();
    if(getActiveTab().activePane===index){period=nextP;drawNav();}
    renderMultiGrid();
  },'pane-per');
  perBtn.title='点击切换该窗口周期';
  left.append(symBtn,srcTag,perBtn);

  const right=element('div',undefined,'pane-right');
  const priceEl=element('span','—','pane-price');
  const chgEl=element('span','','pane-chg');
  const maxBtn=button('',e=>{e.stopPropagation();toggleMaximizePane(index);},'pane-act');
  const svgWrap=document.createElement('span');
  svgWrap.innerHTML='<svg class="ic" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 6.2V3.2a.7.7 0 0 1 .7-.7h3M9.8 2.5h3a.7.7 0 0 1 .7.7v3M13.5 9.8v3a.7.7 0 0 1-.7.7h-3M6.2 13.5h-3a.7.7 0 0 1-.7-.7v-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  maxBtn.append(svgWrap.firstChild);
  maxBtn.title='最大化该窗口（进入单图精细画线，随时可点「返回分屏」）';
  maxBtn.setAttribute('aria-label','最大化该窗口');
  right.append(priceEl,chgEl,maxBtn);
  head.append(left,right);
  head.ondblclick=()=>toggleMaximizePane(index);

  const stage=element('div',undefined,'pane-stage');
  stage.inert=true;
  const canvas=element('div',undefined,'pane-canvas');
  const alertsLayer=element('div',undefined,'alerts-layer');
  alertsLayer.hidden=true;
  stage.append(canvas,alertsLayer);
  const overlayStatus=element('div','加载中…','pane-status');
  function showPaneChart(){
    overlayStatus.hidden=true;
    stage.inert=false;
  }
  cell.append(head,stage,overlayStatus);
  cell.onclick=()=>focusGridPane(index);
  if(!markets[pane.source]){
    perBtn.disabled=true;
    overlayStatus.textContent=unavailableSourceMessage(pane);
    multiGridInstances.push({index,pane,cell,el:canvas,alertsLayer,chart:null});
    return;
  }

  const zone=workspace.appearance.zone==='market'?(markets[pane.source]?.zone||'UTC'):workspace.appearance.zone;
  const subChart=klinecharts.init(canvas,{locale:'zh-CN',timezone:zone});
  const cachedSub=window.getCachedBars?.(pane.source,pane.symbol,pane.period);
  subChart.setSymbol({ticker:formatAssetLabel(pane.source,pane.symbol),pricePrecision:resolvePricePrecision(pane.source,cachedSub?.bars?.at(-1)?.close),volumePrecision:2});
  subChart.setPeriod({span:periods[pane.period][0],type:periods[pane.period][1]});
  applyChartStylesTo(subChart,pane.source,true);
  if(pane.period==='12M')subChart.setBarSpace(defaultBarSpace(pane.period,canvas));

  const ctx={source:pane.source,symbol:pane.symbol,period:pane.period,zone,abort:new AbortController(),lastTime:0,refClose:null};
  const inst={index,pane,cell,el:canvas,alertsLayer,chart:subChart,abort:ctx.abort,stop:()=>{}};
  const paintPaneLines=()=>renderAssetLinesIntoLayer(alertsLayer,subChart,pane,canvas);
  function gridKeyError(err){
    if(ctx.abort.signal.aborted||!needsAlpacaKey(ctx.source,err.message))return;
    inst.needsKey=true;
    if(getActiveTab().activePane===index && view && currentKey()===assetKey(pane)){
      view.needsKey=true;window.paperDesk?.sync();
    }
    const keyButton=button('配置 Alpaca 密钥',e=>{e.stopPropagation();openAlpacaKey();},'primary');
    overlayStatus.replaceChildren(keyButton);overlayStatus.hidden=false;
  }

  subChart.subscribeAction?.('onZoom',()=>{syncGridZoomFrom(inst);paintPaneLines();});
  subChart.subscribeAction?.('onScroll',()=>paintPaneLines());
  followPriceDrag(canvas,alertsLayer,paintPaneLines);
  canvas.addEventListener('contextmenu',e=>openGridPaneContextMenu(e,inst));
  canvas.addEventListener('dblclick',e=>{
    const r=canvas.getBoundingClientRect();
    if(r.height>0 && e.clientY-r.top>r.height-28){
      resetGridPanes([inst]);
      notify('已重置 '+pane.symbol+' 视图');
    }else if(subChart.getDom('candle_pane','yAxis')?.contains(e.target)){
      // The chart library auto-fits this pane internally on double click.
      requestAnimationFrame(paintPaneLines);
    }
  });

  const paintPaneQuote=(bar,live=false)=>{
    if(!bar)return;
    ctx.latest=bar;
    ctx.lastTime=bar.timestamp;
    priceEl.textContent=formatPrice(bar.close,pane.source);
    const qPrev=quoteBook.get(assetKey(pane))?.prev;
    const ref=(Number.isFinite(qPrev)&&qPrev>0)?qPrev:ctx.refClose;
    if(Number.isFinite(ref)&&ref>0){
      const pct=(bar.close/ref-1)*100;
      chgEl.textContent=(pct>0?'+':'')+pct.toFixed(2)+'%';
      chgEl.className='pane-chg'+(isRedUp(pane.source)?' red-up':'')+(pct>0?' positive':pct<0?' negative':'');
    }
    if(live && !quoteBook.get(assetKey(pane))?.session)checkPriceAlerts(pane,bar.close,ctx.prevPrice);
    ctx.prevPrice=bar.close;
    paintPaneLines();
  };

  inst.patchTick=(price,now)=>{
    const b=ctx.latest;
    if(!b||b.close===price)return;
    ctx.lastTickAt=now;
    const patched={...b,close:price,high:Math.max(b.high,price),low:Math.min(b.low,price)};
    if(pushChartBar(ctx,patched))paintPaneQuote(patched);
  };
  subChart.setDataLoader({
    async getBars({type,timestamp,callback}){
      if(type==='backward'){callback([],false);return;}
      const live=type!=='forward';
      if(live){
        const hit=window.getCachedBars?.(pane.source,pane.symbol,pane.period);
        if(hit?.bars?.length){
          showPaneChart();
          ctx.refClose=hit.bars.length>1?hit.bars.at(-2).close:hit.bars[0]?.open??null;
          paintPaneQuote(hit.bars.at(-1));
          callback(hit.bars.slice(),{forward:hit.more,backward:false});
          requestAnimationFrame(paintPaneLines);
          const startedAt=Date.now();
          history(ctx,{refresh:'1'}).then(fresh=>{
            if(ctx.abort.signal.aborted||!fresh?.bars?.length)return;
            for(const b of fresh.bars){
              if(b.timestamp===ctx.lastTime && ctx.lastTickAt>=startedAt)continue;
              if(pushChartBar(ctx,b))paintPaneQuote(b,b===fresh.bars.at(-1));
            }
            requestAnimationFrame(paintPaneLines);
          }).catch(gridKeyError);
          return;
        }
      }
      try{
        const data=await history(ctx,type==='forward'?{before:String(timestamp)}:{});
        if(ctx.abort.signal.aborted)return;
        if(live){
          window.cacheBars?.(pane.source,pane.symbol,pane.period,data);
          showPaneChart();
          ctx.refClose=data.bars.length>1?data.bars.at(-2).close:data.bars[0]?.open??null;
          paintPaneQuote(data.bars.at(-1));
        }
        callback(data.bars,{forward:data.more,backward:false});
        if(live)requestAnimationFrame(paintPaneLines);
      }catch(err){
        if(!ctx.abort.signal.aborted){
          callback([],false);
          if(type!=='forward'){overlayStatus.hidden=false;overlayStatus.textContent=err.message;gridKeyError(err);}
        }
      }
    },
    subscribeBar({callback}){
      if(!ctx.abort.signal.aborted && ctx.lastTime){
        inst.stop();
        // 独立实时流/轮询，不干扰主图全局 view
        const config=streamConfig(ctx);
        let closed=false, pollBusy=false, timer, wsSeen=0;
        ctx.pushBar=callback;
        const push=(b,live=true)=>{if(!closed && pushChartBar(ctx,b))paintPaneQuote(b,live);};
        const poll=async()=>{
          if(closed||pollBusy)return;
          pollBusy=true;
          const streamAt=wsSeen, startedAt=Date.now();
          try{
            const newest=await history(ctx,{refresh:'1'});
            if(closed||streamAt!==wsSeen)return;
            for(const b of newest.bars){
              if(b.timestamp===ctx.lastTime && ctx.lastTickAt>=startedAt)continue;
              push(b,b===newest.bars.at(-1));
            }
          }catch{}finally{pollBusy=false;}
        };
        const stream=candleStream(config,()=>!closed,bar=>{wsSeen=Date.now();push(bar);},
          ()=>{wsSeen=0;poll();});
        inst.resumeQuotes=()=>{if(!closed){wsSeen=0;stream.resume();poll();}};
        timer=setInterval(()=>{if(!closed&&(!wsSeen||Date.now()-wsSeen>22000))poll();},pane.source==='ashare'?30000:15000);
        inst.stop=()=>{closed=true;ctx.pushBar=null;inst.resumeQuotes=null;clearInterval(timer);stream.close();};
      }
    },
    unsubscribeBar(){inst.stop();inst.stop=()=>{};}
  });

  // 同步当前已启用且可见的主图指标到子图（保持轻巧）
  for(const [name,spec] of Object.entries(workspace.indicators||{})){
    if(spec.visible!==false && spec.placement==='main' && klinecharts.getSupportedIndicators().includes(name)){
      addIndicator(name,subChart,'sub_');
    }
  }
  multiGridInstances.push(inst);
}

function renderMultiGrid(){
  const tab=getActiveTab();
  disposeMultiGrid();
  if(!isMultiGridActive(tab))return;
  if(view){leaveDrawing();view.abort.abort();}stop();stop=()=>{};
  if(chart){klinecharts.dispose($('chart'));chart=null;}
  resetTools();
  setChartState('ready');
  const grid=$('multi-grid');
  const cnt=paneCountForLayout(tab.layout);
  grid.dataset.layout=tab.layout;
  grid.hidden=false;
  for(let i=0;i<cnt;i++){
    if(!tab.panes[i])tab.panes[i]={...tab.panes[0]};
    const cell=element('div',undefined,'pane-cell'+(i===tab.activePane?' is-active':''));
    grid.append(cell);
    mountGridPane(i,tab.panes[i],cell);
  }
  focusGridPane(tab.activePane);
  status(cnt+' 屏监控 · 双击子图顶栏放大后可画线、编辑指标、回放或导出','live');
}

function toggleMaximizePane(index){
  const tab=getActiveTab();
  if(typeof index==='number')tab.activePane=index;
  tab.maximized=!tab.maximized;
  saveWorkspace();
  activateCurrentTab();
}
function setTabLayout(layout){
  const tab=getActiveTab();
  tab.layout=layout;
  tab.maximized=false;
  if(tab.activePane>=paneCountForLayout(layout))tab.activePane=0;
  saveWorkspace();
  activateCurrentTab();
}
function openLayoutFlyout(anchor,preview=false){
  if(flyoutKey==='layout'&&!preview){closeFlyout();return;}
  closeFlyout();
  const tab=getActiveTab();
  const box=$('flyout');
  box.append(element('div',preview?'分屏监控布局 · 预览':'分屏监控布局','flyout-title'));
  for(const [key,label,meta] of [
    ['1','单图模式','精细画线'],
    ['2h','左右双图','2 屏监控'],
    ['2v','上下双图','2 屏监控'],
    ['4','四图网格 (2×2)','4 屏监控']
  ]){
    const item=button('',()=>{setTabLayout(key);closeFlyout();},'flyout-item');
    item.setAttribute('role','menuitemradio');
    item.setAttribute('aria-checked',String(tab.layout===key && !tab.maximized));
    item.append(element('span',label),element('span',meta,'flyout-meta'));
    box.append(item);
  }
  box.append(element('div',undefined,'flyout-sep'));
  const syncItem=button('',()=>{toggleSyncGridZoom();closeFlyout();},'flyout-item');
  const synced=workspace.appearance.syncGridZoom!==false;
  syncItem.setAttribute('role','menuitemcheckbox');
  syncItem.setAttribute('aria-checked',String(synced));
  syncItem.append(element('span',(synced?'✓ ':'')+'多屏同步缩放'),element('span',synced?'已开启':'独立','flyout-meta'));
  box.append(syncItem);
  if(paneCountForLayout(tab.layout)>1 && tab.maximized){
    box.append(button('返回 '+paneCountForLayout(tab.layout)+' 屏布局',()=>{toggleMaximizePane();closeFlyout();},'flyout-item'));
  }
  flyoutKey=preview?'layout-preview':'layout';
  if(preview)box.setAttribute('inert','');
  anchor.setAttribute('aria-expanded','true');
  positionFlyout(anchor,'bottom');
}

function activateCurrentTab(){
  const tab=getActiveTab();
  const pane=tab.panes[tab.activePane]||tab.panes[0];
  $('source').value=markets[pane.source]?pane.source:'';
  $('symbol').value=pane.symbol;
  if(markets[pane.source])pane.period=validPeriod(pane.source,pane.symbol,pane.period);
  period=pane.period;
  drawNav();
  renderTabBar();
  const multi=isMultiGridActive(tab);
  document.querySelector('.plot')?.classList.toggle('is-multigrid',!!multi);
  applyAppearance();
  if(multi){
    renderMultiGrid();
    if(markets[pane.source])window.syncAIWithActiveAsset?.(pane.source,pane.symbol,assetDisplayName(pane));
  }else{
    disposeMultiGrid();
    if(markets[pane.source])show();
    else showUnavailableSource();
  }
  if(window.isAIDrawerOpen?.())window.renderAIDrawer?.();
}

function syncActiveTabPaneFromControls(source,symbol,curPeriod){
  if(!markets[source]){showUnavailableSource();return true;}
  $('chart-retry').textContent='重新加载';
  if(!workspace?.tabs?.length)return false;
  const tab=getActiveTab();
  const idx=tab.activePane||0;
  tab.panes[idx]={source,symbol,period:curPeriod};
  saveWorkspace();
  if(isMultiGridActive(tab)){
    renderMultiGrid();
    return true;
  }
  return false;
}

function openShortcutsPanel(){
  const body=filterPanelList(openPanel('快捷键速查'),'搜索操作或快捷键');
  const groups=[
    ['导航与多标签',[
      ...(window.klyncDesktop?[['工作台设置','Ctrl+,'],['全屏 / 退出全屏','F11 / Esc'],['最小化','Ctrl+M'],
        ['退出 Klync','Ctrl+Q'],['运行策略脚本','Ctrl+Enter']]:[]),
      ['打开 / 关闭市场总览','⌘0'],
      ...(desktopSupports('ai')?[['打开 / 关闭 AI 投研抽屉','⌘J']]:[]),
      ['切换标的 / 搜索','⌘K 或 /'],
      ['切换上/下一只自选','↑ / ↓'],
      ['刷新当前 K 线与自选','⌘R'],
      ['新建标签页','⌘T'],
      ['关闭当前标签页','⌘W'],
      ['下一个 / 上一个标签页','⌃Tab / ⌃⇧Tab'],
      ['左右切换标签页','⌘⇧] / ⌘⇧['],
      ['切换第 1~9 标签页','⌘1 ~ ⌘9'],
      ['重置图表视图','⌥R'],
      ['跳转到指定日期','⌥G'],
      ['放大 / 缩小 K 线','+ / -'],
      ['左右微调滚动','← / →'],
      ['切换自选列表','⌘B'],
      ['新建价格警报','⌥A'],
      ['回放播放 / 暂停','Space']
    ]],
    ['画线与测距',[
      ['标尺区间测距','Shift + 点击'],
      ['趋势线段','⌥T'],
      ['水平线','⌥H'],
      ['垂直线','⌥V'],
      ['斐波那契回撤','⌥F'],
      ['价格通道','⌥C'],
      ['克隆选中画线','⌘D'],
      ...(window.klyncDesktop
        ? [['撤销 / 重做','Ctrl+Z / Ctrl+Y'],['重做画线（备用）','Ctrl+Shift+Z']]
        : [['撤销 / 重做','⌘Z / ⇧⌘Z']]),
      ['删除选中画线','Delete'],
      ['退出画线 / 指针','Esc']
    ]],
    ['坐标刻度与右键',[
      ['对数坐标','⌥L'],
      ['百分比坐标','⌥P'],
      ['倒置价格轴','⌥I'],
      ['价格刻度 · 仅恢复高度','双击价格轴'],
      ['上下文菜单','右键图表 / 坐标轴']
    ]]
  ];
  for(const [title,rows] of groups){
    const section=element('section',undefined,'panel-section');
    sectionTitle(section,title);
    const grid=element('div',undefined,'kbd-list');
    for(const [name,key] of rows){
      const item=element('div',undefined,'kbd-row');
      item.append(element('span',name),element('kbd',key));
      grid.append(item);
    }
    section.append(grid);body.append(section);
  }
}

/* ============ TradingView 标尺测距工具（独立轻量覆层，不侵入 16 种 overlay） ============ */
function formatDuration(ms){
  const mins=Math.max(0,Math.round(Math.abs(ms)/60000));
  if(mins<60)return mins+' 分';
  const hrs=Math.floor(mins/60), remM=mins%60;
  if(hrs<24)return hrs+' 小时'+(remM?' '+remM+' 分':'');
  const days=Math.floor(hrs/24), remH=hrs%24;
  return days+' 天'+(remH?' '+remH+' 小时':'');
}
function formatVolCompact(v){
  if(!Number.isFinite(v)||v<=0)return '0';
  if(v>=1e9)return (v/1e9).toFixed(2)+'B';
  if(v>=1e6)return (v/1e6).toFixed(2)+'M';
  if(v>=1e3)return (v/1e3).toFixed(2)+'K';
  return v.toFixed(2);
}
function clearMeasure(){
  measureMode=false;measureState=null;
  const layer=$('measure-layer');
  if(layer){layer.hidden=true;layer.replaceChildren();}
  if($('measure-tool'))$('measure-tool').setAttribute('aria-pressed','false');
  document.querySelector('.plot')?.classList.remove('measuring');
}
function toggleMeasureMode(force){
  if(!toolsReady)return;
  const next=typeof force==='boolean'?force:!measureMode;
  if(!next){clearMeasure();return;}
  leaveDrawing();closeFlyout();closeContextMenu();
  measureMode=true;measureState=null;
  if($('measure-tool'))$('measure-tool').setAttribute('aria-pressed','true');
  document.querySelector('.plot')?.classList.add('measuring');
  notify('标尺测距已启动：点击起点与终点（Esc 退出）');
}
function pointFromChartEvent(e){
  const rect=$('chart').getBoundingClientRect();
  const x=e.clientX-rect.left, y=e.clientY-rect.top;
  const res=chart.convertFromPixel({x,y},{paneId:'candle_pane'})||{};
  const pt=Array.isArray(res)?res[0]:res;
  return {x,y,value:pt?.value,dataIndex:pt?.dataIndex,timestamp:pt?.timestamp};
}
function renderMeasure(){
  const layer=$('measure-layer');
  if(!layer||!measureState?.start||!measureState?.end){if(layer)layer.hidden=true;return;}
  const {start,end}=measureState;
  if(!Number.isFinite(start.value)||!Number.isFinite(end.value)){layer.hidden=true;return;}
  const left=Math.min(start.x,end.x), top=Math.min(start.y,end.y);
  const w=Math.max(2,Math.abs(end.x-start.x)), h=Math.max(2,Math.abs(end.y-start.y));
  const diff=end.value-start.value;
  const pct=start.value?(diff/start.value)*100:0;
  const redUp=isRedUp(view.source);
  const isNeg=diff<0;

  const bars=chart.getDataList?.()||[];
  const i0=Number.isFinite(start.dataIndex)?Math.max(0,Math.min(bars.length-1,Math.round(start.dataIndex))):0;
  const i1=Number.isFinite(end.dataIndex)?Math.max(0,Math.min(bars.length-1,Math.round(end.dataIndex))):0;
  const lo=Math.min(i0,i1), hi=Math.max(i0,i1);
  const barCount=Math.abs(i1-i0);
  let volSum=0;
  for(let i=lo;i<=hi && i<bars.length;i++)volSum+=bars[i]?.volume||0;
  const durMs=(bars[hi]?.timestamp&&bars[lo]?.timestamp)?(bars[hi].timestamp-bars[lo].timestamp):0;

  layer.replaceChildren();
  layer.hidden=false;
  const box=element('div',undefined,'measure-box'+(redUp?' red-up':'')+(isNeg?' measure-down':''));
  box.style.left=left+'px';box.style.top=top+'px';box.style.width=w+'px';box.style.height=h+'px';
  const card=element('div',undefined,'measure-card'+(redUp?' red-up':'')+(isNeg?' measure-down':''));
  card.append(
    element('strong',formatDelta(diff,view.source)+' ('+(pct>0?'+':'')+pct.toFixed(2)+'%)'),
    element('span',barCount+' 根 K 线'+(durMs?' · '+formatDuration(durMs):'')),
    element('span','成交量 '+formatVolCompact(volSum))
  );
  const stageW=$('chart').clientWidth||800, stageH=$('chart').clientHeight||420;
  const cardX=Math.min(Math.max(8,left+w/2-90),Math.max(8,stageW-195));
  const cardY=end.y>=start.y?Math.min(stageH-74,top+h+8):Math.max(8,top-70);
  card.style.left=cardX+'px';card.style.top=cardY+'px';
  layer.append(box,card);
}

/* ============ TradingView 价格警报（⌥A / 右键一键建警报 / 主图虚线 / 实时触发） ============ */
const cryptoSpotSources = new Set(['binance','okx','kraken','coinbase']);
function alertMatchesAsset(al, source, symbol){
  if(!al || al.triggered || al.paused)return false;
  return (al.source && al.symbol ? assetKey(al) : al.key)===source+':'+symbol;
}
function resolveUserAssetSource(source, symbol){
  if(source)return source;
  if(view?.symbol===symbol)return view.source;
  const hits=(workspace?.watch||[]).filter(x=>x.symbol===symbol);
  return hits.length===1?hits[0].source:null;
}
function playAlertTone(){
  try{
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx)return;
    const ctx=new Ctx(), osc=ctx.createOscillator(), gain=ctx.createGain();
    osc.type='sine';osc.frequency.setValueAtTime(880,ctx.currentTime);
    osc.frequency.setValueAtTime(1174,ctx.currentTime+0.12);
    gain.gain.setValueAtTime(0.08,ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+0.36);
    osc.connect(gain);gain.connect(ctx.destination);
    osc.onended=()=>ctx.close?.();
    osc.start();osc.stop(ctx.currentTime+0.36);
  }catch{}
}
function renderAssetLinesIntoLayer(layer, chartInst, asset, containerEl){
  if(!layer)return;
  if(!chartInst||!asset||!workspace){layer.replaceChildren();layer.hidden=true;return;}
  const key=assetKey(asset);
  const showAlerts=workspace.appearance?.showAlertLines!==false;
  const active=showAlerts?(workspace.alerts||[]).filter(a=>a.type!=='move'&&alertMatchesAsset(a,asset.source,asset.symbol)):[];
  const pos=(workspace.positions||{})[key];
  const hasPos=pos && Number(pos.qty)>0 && Number(pos.cost)>0;
  const q=quoteBook.get(key);
  const hasExt=Boolean(q?.session) && Number.isFinite(q?.price) && q.price>0;
  layer.replaceChildren();
  if(!active.length && !hasPos && !hasExt){layer.hidden=true;return;}
  const pane=chartInst.getSize?.('candle_pane','main');
  const minY=pane?pane.top+6:6;
  const maxY=pane?(pane.top+pane.height-6):((containerEl?.clientHeight||420)-6);
  let shown=0;
  if(hasExt){
    const extColors={'盘前':'#f59e0b','盘后':'#06b6d4','夜盘':'#6366f1','竞价':'#f59e0b','待开':'#06b6d4','尾盘竞价':'#f59e0b'};
    const extCol=extColors[q.session]||'#f59e0b';
    const pt=chartInst.convertToPixel?.({value:q.price},{paneId:'candle_pane'});
    const rawY=Array.isArray(pt)?pt[0]?.y:pt?.y;
    if(Number.isFinite(rawY)){
      const offTop=rawY<minY, offBot=rawY>maxY;
      const offscreen=offTop||offBot;
      const y=offTop?minY+12:(offBot?maxY-12:rawY);
      const line=element('div',undefined,'ext-line'+(offscreen?' offscreen':''));
      line.style.top=Math.round(y)+'px';
      line.style.setProperty('--ext-color',extCol);
      const dirHint=offTop?'↑ ':offBot?'↓ ':'';
      const pill=element('span',undefined,'ext-line-pill');
      const aucTxt=q.auction?.matchedVol>0?(' · 匹'+q.auction.matchedVol+'手'):'';
      pill.append(document.createTextNode(dirHint+q.session+' '+formatPrice(q.price,asset.source,asset.symbol)));
      if(Number.isFinite(q.change)){
        pill.append(element('span','('+(q.change>=0?'+':'')+q.change.toFixed(2)+'%)'+aucTxt,'ext-line-pct'));
      }
      line.append(pill);
      layer.append(line);
      shown++;
    }
  }
  let topOffIdx=0, botOffIdx=0;
  const redUpAlert=isRedUp(asset.source);
  for(const al of active){
    const pt=chartInst.convertToPixel?.({value:al.price},{paneId:'candle_pane'});
    const rawY=Array.isArray(pt)?pt[0]?.y:pt?.y;
    if(!Number.isFinite(rawY))continue;
    const offTop=rawY<minY, offBot=rawY>maxY;
    const offscreen=offTop||offBot;
    const y=offTop?(minY+12+topOffIdx++*22):(offBot?(maxY-12-botOffIdx++*22):rawY);
    const isAbove=al.cond==='above';
    const col=isAbove?(redUpAlert?'#ef4444':'#10b981'):(redUpAlert?'#10b981':'#ef4444');
    const line=element('div',undefined,'alert-line'+(offscreen?' offscreen':''));
    line.style.top=Math.round(y)+'px';
    line.style.setProperty('--alert-color',col);
    const dirLabel=isAbove?'上涨提醒':'下跌提醒';
    const arrow=offTop?'↑ ':offBot?'↓ ':(isAbove?'↑ ':'↓ ');
    const tag=element('span',undefined,'alert-tag');
    tag.title='编辑价格警报';
    tag.onclick=e=>{e.stopPropagation();openAlertsPanel(undefined,al);};
    tag.append(
      element('span','🔔 '+arrow+dirLabel,'alert-kind'),
      element('span',formatPrice(al.price,asset.source,asset.symbol),'alert-price'),
    );
    if(al.note && al.note!=='AI 预警'){
      tag.append(element('span','· '+al.note,'alert-note'));
    }
    const del=element('button','×','alert-del');
    del.type='button';
    del.title='删除此价格提醒';
    del.onclick=e=>{
      e.stopPropagation();
      removePriceAlert(al);
    };
    tag.append(del);
    line.append(tag);
    layer.append(line);
    shown++;
  }
  if(hasPos){
    const cost=Number(pos.cost), qty=Number(pos.qty);
    const pt=chartInst.convertToPixel?.({value:cost},{paneId:'candle_pane'});
    const rawY=Array.isArray(pt)?pt[0]?.y:pt?.y;
    if(Number.isFinite(rawY)){
      const offTop=rawY<minY, offBot=rawY>maxY;
      const offscreen=offTop||offBot;
      const y=offTop?minY+12:(offBot?maxY-12:rawY);
      const line=element('div',undefined,'pos-line'+(offscreen?' offscreen':''));
      line.style.top=Math.round(y)+'px';

      const pill=element('div',undefined,'pos-pill');
      pill.title='点击修改 '+formatAssetLabel(asset.source,asset.symbol)+' 持仓数量与成本均价';
      pill.onclick=e=>{e.stopPropagation();openPositionEditor(asset);};

      const priv=!!workspace.appearance.privacyMode;
      const costSeg=element('span',undefined,'pos-cost');
      const dirHint=offTop?'↑ ':offBot?'↓ ':'';
      costSeg.append(document.createTextNode(dirHint+'持仓成本 '+(priv?'••••':formatPrice(cost,asset.source))));
      costSeg.append(element('span','×'+(priv?'••':qty),'pos-qty'));

      const qPrice=quoteBook.get(key)?.price;
      const lastBarClose=replayState?.active?null:chartInst.getDataList?.()?.at(-1)?.close;
      const curPrice=Number.isFinite(qPrice)?qPrice:(Number.isFinite(lastBarClose)?lastBarClose:null);
      const pnlSeg=element('span',undefined,'pos-pnl');
      if(curPrice!==null){
        const pnl=(curPrice-cost)*qty;
        const pct=((curPrice/cost)-1)*100;
        const redUp=isRedUp(asset.source);
        const cls=pnl>=0?(redUp?'pos-down':'pos-up'):(redUp?'pos-up':'pos-down');
        if(!priv)pnlSeg.classList.add(cls);
        const dispCcy=resolveDisplayCcy(asset);
        const dispPnl=convertMoney(pnl,assetCurrency(asset),dispCcy);
        const pnlStr=fmtMoneyWithCcy(dispPnl,dispCcy,true);
        const pctStr=(pct>=0?'+':'')+pct.toFixed(2)+'%';
        pnlSeg.textContent=priv?'盈亏 ••••':(pnlStr+' ('+pctStr+')');
      }else{
        pnlSeg.textContent='等待行情';
      }
      pill.append(costSeg,pnlSeg);
      line.append(pill);
      layer.append(line);
      shown++;
    }
  }
  layer.hidden=!shown;
}
// KLineCharts does not emit onZoom/onScroll for a manual Y range change.
// Follow the gesture even when there is no quote to repaint the HTML layer.
function followPriceDrag(container,layer,paint){
  function start(e){
    if(!layer||layer.hidden||(e.type==='mousedown'&&e.button!==0))return;
    const touch=e.type==='touchstart';
    const move=touch?'touchmove':'mousemove',end=touch?'touchend':'mouseup';
    let pending=false;
    function schedule(){
      if(pending)return;
      pending=true;
      requestAnimationFrame(()=>{
        pending=false;
        if(container.isConnected&&!layer.hidden)paint();
      });
    }
    function finish(){
      window.removeEventListener(move,schedule,true);
      window.removeEventListener(end,finish,true);
      window.removeEventListener('blur',finish);
      if(touch)window.removeEventListener('touchcancel',finish,true);
    }
    window.addEventListener(move,schedule,{capture:true,passive:true});
    window.addEventListener(end,finish,true);
    window.addEventListener('blur',finish);
    if(touch)window.addEventListener('touchcancel',finish,true);
  }
  container.addEventListener('mousedown',start,true);
  container.addEventListener('touchstart',start,{capture:true,passive:true});
}
function renderAlertLines(){
  if(!workspace)return; // The first resize can precede the asynchronous workspace load.
  const layer=$('alerts-layer');
  if(isMultiGridActive()){
    if(layer){layer.replaceChildren();layer.hidden=true;}
    for(const inst of multiGridInstances){
      renderAssetLinesIntoLayer(inst.alertsLayer,inst.chart,inst.pane,inst.el);
    }
    return;
  }
  renderAssetLinesIntoLayer(layer,chart,view,$('chart'));
}
// Keep rules separate from delivery receipts. Never persist webhook errors or secrets.
function alertAssetName(asset){
  return formatAssetLabel(asset.source,asset.symbol);
}
function renderAlertReceipts(){
  const records=workspace.alertHistory||[];
  const count=document.querySelector('.alerts-browser [data-id=history] small');
  if(count)count.textContent=String(records.length);
  const list=$('alert-receipts');
  if(!list)return;
  const query=list.dataset.query||'';
  const states={sent:'钉钉已送达',skipped:'钉钉未开启',pending:'钉钉发送中',failed:'钉钉发送失败',unknown:'送达状态未知'};
  const rows=[];
  for(const rec of records){
    const name=alertAssetName(rec),src=venueShort[rec.source]||rec.source;
    if(query&&![name,src,assetDisplayName(rec),rec.type==='move'?'异动通知':'到价提醒'].join(' ').toLowerCase().includes(query))continue;
    const time=new Date(rec.at).toLocaleString('zh-CN',{hour12:false});
    const line=element('div',undefined,'alert-record');
    const title=element('div',undefined,'alert-record-name');
    title.append(element('strong',name),element('small',src+' · '+time));
    const price=element('div',undefined,'alert-record-price');
    if(rec.type==='move'){
      const label=element('strong',moveAlerts.hitLabel(rec));
      label.style.color=rec.change>0?'var(--candle-up)':'var(--candle-down)';
      const fmt=p=>formatPrice(p,rec.source,rec.symbol);
      price.append(label,element('small',fmt(rec.from)+' → '+fmt(rec.price)+moveAlerts.amountText(rec)));
    }else price.append(element('strong','触发价 '+rec.price),element('small','目标 '+(rec.cond==='above'?'≥ ':'≤ ')+rec.target));
    const result=element('span',states[rec.delivery]||states.unknown,'alert-delivery');
    if(rec.delivery==='failed')result.classList.add('is-failed');
    line.append(title,price,result);
    rows.push(line);
  }
  list.replaceChildren(...(rows.length?rows:[element('p',query?'没有匹配的记录':'暂无触发记录','empty')]));
}

function persistAlertChange(){
  syncWatchStreams();
  if(!window.klyncDesktop)scheduleMenuBarSync(true);
  saveWorkspace();renderAlertLines();syncToolBadges();renderActiveAlerts();
}
function removePriceAlert(alert){
  const alerts=workspace.alerts||[];
  const index=alerts.indexOf(alert);
  if(index<0)return;
  if(alert.type==='move')moveAlerts.reset(alert);
  alerts.splice(index,1);
  persistAlertChange();
  const undo=()=>{
    $('alert-undo')?.remove();
    if(workspace.alerts.some(item=>item.id===alert.id))return;
    workspace.alerts.splice(index,0,alert);
    persistAlertChange();
  };
  const text='已删除 '+alert.symbol+' 的价格警报';
  const list=$('active-alerts');
  if(list&&$('panel').open){
    $('alert-undo')?.remove();
    const bar=element('div',undefined,'alert-undo');bar.id='alert-undo';bar.setAttribute('role','status');
    bar.append(element('span',text),button('撤销',undo,'panel-text'));
    list.after(bar);
    setTimeout(()=>bar.remove(),6000);
  }else notify(text,undo);
}
function renderActiveAlerts(){
  const items=workspace.alerts||[];
  const list=$('active-alerts');
  if(!list)return;
  const query=list.dataset.query||'';
  const rows=[];
  for(const al of items){
    const src=venueShort[al.source]||al.source,name=alertAssetName(al);
    if(query&&![name,src,assetDisplayName(al),al.note,al.type==='move'?'异动通知':'到价提醒'].join(' ').toLowerCase().includes(query))continue;
    const move=al.type==='move';
    const state=al.paused?'已暂停':al.triggered?'已触发':!markets[al.source]?'数据源已停用':alertFeedErrors.has(assetKey(al))
      ?'报价异常，等待重试':barOnlyAsset(al)?'每 30 秒检查最新 K 线':(move&&moveAlerts.status(al))||'监控中';
    const line=element('div',undefined,'alert-record'+(move?' alert-movement':''));
    const label=element('div',undefined,'alert-record-name');
    const note=element('small',[src,move?'异动通知':'',al.note].filter(Boolean).join(' · '));
    note.title=note.textContent;
    label.append(element('strong',name),note);
    const condition=element('div',undefined,'alert-record-price');
    const above=al.cond==='above';
    if(move){
      const value=element('strong',moveAlerts.period(al)+'内'+moveAlerts.direction(al)+' ≥ '+al.percent+'%');
      const detail=element('small',moveAlerts.repeat(al)+moveAlerts.filter(al));
      condition.append(value,detail,element('small',state));
    }else{
      const value=element('strong',(above?'涨至 ≥ ':'跌至 ≤ ')+formatPrice(al.price,al.source,al.symbol));
      value.style.color=above?'var(--candle-up)':'var(--candle-down)';
      condition.append(value,element('small',state));
    }
    const options=element('div',undefined,'alert-record-actions');
    if(al.triggered)options.append(button('重启',()=>{al.triggered=false;persistAlertChange();},'panel-text'));
    else options.append(button('编辑',()=>list.editAlert(al),'panel-text'));
    if(move)options.append(button(al.paused?'恢复':'暂停',()=>{
      al.paused=!al.paused;moveAlerts.reset(al);persistAlertChange();
    },'panel-text'));
    options.append(button('删除',()=>removePriceAlert(al),'panel-text danger'));
    line.append(label,condition,options);
    rows.push(line);
  }
  list.replaceChildren(...(rows.length?rows:[element('p',query?'没有匹配的警报':'暂无警报。点「新建警报」添加异动通知或到价提醒。','empty')]));
}

// Use the WebView's Chinese collation for local names, including watch entries
// not in the bundled aliases. Remote name/code lookup remains available.
const alertInitialsMatch=(()=>{
  const compare=new Intl.Collator('zh-CN-u-co-pinyin').compare;
  const letters='abcdefghjklmnopqrstwxyz',bounds='阿八嚓咑妸发旮哈讥喀垃妈拿噢啪期然撒塌挖昔压匝';
  const cache=new Map();
  return (name,q)=>{
    if(!/^[a-z]+$/i.test(q)||!name)return false;
    if(!cache.has(name)){
      let result='';
      const phonetic=name.replaceAll('银行','银h').replaceAll('重庆','c庆').replaceAll('长江','c江');
      for(const c of phonetic.match(/[\u4e00-\u9fffa-z]/g)||[]){
        if(c<'\u4e00'){result+=c;continue;}
        let i=bounds.length-1;
        while(i>0&&compare(c,bounds[i])<0)i--;
        result+=letters[i];
      }
      if(cache.size>=4096)cache.clear();
      cache.set(name,result);
    }
    return cache.get(name).includes(q.toLowerCase());
  };
})();
const recentAlertAssets=new Map();
function rememberAlertAsset(a){
  if(!a?.source||!a.symbol)return;
  const key=assetKey(a);
  recentAlertAssets.delete(key);
  recentAlertAssets.set(key,{source:a.source,symbol:a.symbol});
  if(recentAlertAssets.size>12)recentAlertAssets.delete(recentAlertAssets.keys().next().value);
}
function alertAssetGroups(){
  const recent=new Map();
  for(const a of [view,...[...recentAlertAssets.values()].reverse(),...workspace.alerts,...(workspace.alertHistory||[]),
    ...workspace.tabs.map(t=>t.panes[t.activePane]||t.panes[0])]){
    if(a?.symbol&&markets[a.source]&&!recent.has(assetKey(a)))recent.set(assetKey(a),a);
    if(recent.size>=12)break;
  }
  const live=watchAndPositionAssets().filter(a=>markets[a.source]);
  return {最近:[...recent.values()],自选:workspace.watch.filter(a=>markets[a.source]),
    持仓:live.filter(a=>workspace.positions?.[assetKey(a)]?.qty>0)};
}
function alertEditor(initialAsset,prefillPrice,editing,openPicker,done){
  const editor=element('div',undefined,'alert-editor');
  const form=element('div',undefined,'alert-fields');
  editor.append(form);
  let asset=null,live=null,condition=editing?.cond||'above',manualDirection=false;
  if(editing)form.append(element('h3','编辑警报'));
  const reference=button('',()=>openPicker(selectAsset,editing),'alert-reference');
  const instrument=element('span',undefined,'alert-record-name');
  const quote=element('span',undefined,'alert-record-price'),amount=element('strong');
  quote.append(element('small','参考价'),amount);
  reference.append(instrument,quote);
  reference.id='alert-symbol';
  reference.setAttribute('aria-keyshortcuts','Meta+K Control+K');
  const change=element('span','切换标的','alert-change');
  change.prepend(panelIcon('search'));change.append(element('kbd','⌘K'));reference.append(change);
  const types=element('div',undefined,'panel-segments alert-types');
  types.setAttribute('role','group');types.setAttribute('aria-label','警报类型');
  const recent=element('div',undefined,'alert-recent');
  const ticker=element('div',undefined,'alert-ticker');
  ticker.append(reference,recent);
  form.append(types,ticker);
  if(replayState?.active)form.append(element('p','警报只按实时价格触发，回放数据不参与判断。','hint'));
  const choices=element('div',undefined,'panel-segments alert-conditions');
  choices.setAttribute('role','group');choices.setAttribute('aria-label','触发条件');
  const price=element('input');
  price.id='alert-target';price.type='text';price.inputMode='decimal';price.autocomplete='off';
  price.placeholder='输入目标价格';
  const note=element('input');
  note.id='alert-note';note.maxLength=40;note.autocomplete='off';note.placeholder='备注（选填，如突破前高）';
  note.value=editing?.note||'';
  const distance=element('p','','hint');distance.id='alert-distance';
  const err=element('p','','hint form-error');err.setAttribute('role','alert');
  const fixed=element('div',undefined,'alert-fixed'),movement=movementFields(editing,err);
  let moving=editing?editing.type==='move':!Number.isFinite(prefillPrice);
  const hint=element('span','','hint');
  function setType(value){
    moving=value;
    fixed.hidden=moving;movement.root.hidden=!moving;
    if(moving)movement.options.insertBefore(noteLine,movement.reset);
    else fixed.append(noteLine);
    reference.toggleAttribute('data-initial-focus',moving||!asset);
    for(const b of types.children)b.setAttribute('aria-pressed',String((b.id==='alert-move')===moving));
    hint.textContent=moving?'':'触发一次后移入「触发记录」';
    err.textContent='';
  }
  for(const [key,title,icon] of [['fixed','到价提醒','target'],['move','异动通知','move']]){
    const b=button(title,()=>{setType(key==='move');if(!moving){price.focus();price.select();}});
    b.id='alert-'+key;b.prepend(panelIcon(icon));types.append(b);
  }
  function renderRecent(){
    const groups=alertAssetGroups();
    const other=a=>!asset||assetKey(a)!==assetKey(asset);
    const source=groups.最近.some(other)?'最近':'自选';
    const candidates=groups[source].filter(other).slice(0,3);
    recent.hidden=!candidates.length;
    recent.replaceChildren(element('span',source));
    for(const a of candidates){
      const same=[asset,...candidates].some(b=>b&&b.symbol===a.symbol&&b.source!==a.source);
      const name=nameFirstMarket(a.source)?assetDisplayName(a)||a.symbol:a.symbol;
      const item=button(name+(same?' · '+venueShort[a.source]:''),()=>{
        selectAsset(a);reference.focus({preventScroll:true});
      },'panel-text');
      item.title=alertAssetName(a)+' · '+venueNames[a.source];recent.append(item);
    }
  }
  const target=()=>Number(price.value.trim().replace(/,/g,''));
  function refresh(){
    for(const item of choices.children)item.setAttribute('aria-pressed',String(item.dataset.cond===condition));
    const n=target(),delta=live>0?(n/live-1)*100:NaN;
    const reached=condition==='above'?n<=live:n>=live;
    distance.textContent=Number.isFinite(delta)&&n>0?'相对参考价 '+(delta>0?'+':'')+delta.toFixed(2)+'%'+(reached?' · 参考价已满足条件':''):'';
  }
  // The draft owns its instrument. A delayed quote can only update its own reference,
  // never the chart, a user-entered target, or a subsequent selection.
  async function selectAsset(next,initial=false){
    if(!initial&&asset&&assetKey(next)===assetKey(asset))return;
    const chosen=next?{source:next.source,symbol:next.symbol}:null;
    if(!initial){rememberAlertAsset(asset);rememberAlertAsset(chosen);}
    asset=chosen;
    const key=asset?assetKey(asset):'';
    const market=markets[asset?.source];
    const name=asset?alertAssetName(asset):'选择标的';
    const venue=venueNames[asset?.source]||asset?.source||'';
    instrument.replaceChildren(element('strong',name),element('small',venue));
    reference.toggleAttribute('data-initial-focus',moving||!asset);
    movement.select(asset);
    renderRecent();
    const cached=quoteBook.get(key);
    const last=(!cached?.error?cached?.price:null)??(!replayState?.active&&view&&key===currentKey()?view.latest?.close:null);
    live=Number.isFinite(last)&&last>0?last:null;
    const fromChart=initial&&Number.isFinite(prefillPrice);
    const initialPrice=fromChart?Number(prefillPrice.toPrecision(8)):live;
    price.value=initial?String(editing?.price??initialPrice??''):'';
    if(!manualDirection&&(!editing||!initial))condition=fromChart&&live&&prefillPrice<live?'below':'above';
    amount.textContent=live?formatPrice(live,asset.source,asset.symbol):market?'获取中…':'—';
    err.textContent='';
    refresh();
    if(live||!market)return;
    let result;
    try{
      if(barOnlyAsset(chosen))result=await alertBarQuote(chosen);
      else{
        const batch=await backendCall({op:'batch_quotes',items:[chosen],cryptoChangeMode:getCryptoChangeMode()});
        result=batch.quotes?.[key];
      }
    }catch{} // A missing reference must not prevent setting a manual target.
    if(asset!==chosen||markets[chosen.source]!==market)return;
    const latest=quoteBook.get(key);
    const value=latest&&!latest.error&&latest.price>0?latest.price:result?.price;
    live=Number.isFinite(value)&&value>0?value:null;
    amount.textContent=live?formatPrice(live,asset.source,asset.symbol):'暂无报价';
    if(!editing&&fromChart&&!manualDirection&&live&&target()===initialPrice)
      condition=prefillPrice<live?'below':'above';
    refresh();
  }
  for(const [id,text] of [['above','上涨至 ≥'],['below','下跌至 ≤']]){
    const option=button(text,()=>{manualDirection=true;condition=id;err.textContent='';refresh();});
    option.dataset.cond=id;choices.append(option);
  }
  const direction=element('div',undefined,'row');
  direction.append(element('span','触发条件'),choices);
  fixed.append(direction);
  row(fixed,'目标价格',price);fixed.append(distance);
  const noteLine=row(fixed,'警报备注',note);
  form.append(movement.root,fixed);
  setType(moving);
  const submit=button(editing?'保存修改':'创建警报',()=>{
    if(!asset){err.textContent='请先选择警报标的。';reference.focus();return;}
    if(!markets[asset.source]){err.textContent='请先启用当前标的的行情源。';return;}
    if(editing&&!workspace.alerts.includes(editing)){err.textContent='警报已触发或删除，无法继续编辑。';return;}
    const n=target();
    if(moving&&!movement.validate())return;
    if(moving&&barOnlyAsset(asset)&&moveAlerts.windowMs(movement.read())<30000){
      err.textContent='此行情源每 30 秒检查一次，请选择至少 30 秒的时间范围。';return;
    }
    if(!moving&&(!Number.isFinite(n)||n<=0)){err.textContent='请输入有效的正数目标价格。';price.focus();return;}
    const fields=moving?movement.read():{cond:condition,price:n};
    if(moving&&workspace.alerts.some(a=>a!==editing&&a.type==='move'&&!a.triggered&&assetKey(a)===assetKey(asset)
        &&a.direction===fields.direction&&a.vol===fields.vol&&a.percent===fields.percent&&moveAlerts.windowMs(a)===moveAlerts.windowMs(fields))){
      err.textContent='已有相同的异动条件，请在「当前警报」中编辑或恢复。';return;
    }
    const next={id:editing?.id||'al_'+Date.now()+'_'+Math.random().toString(36).slice(2,8),
      key:assetKey(asset),...asset,...fields,note:note.value.trim(),triggered:false,paused:!!editing?.paused&&moving};
    if(editing)workspace.alerts.splice(workspace.alerts.indexOf(editing),1,next);
    else workspace.alerts.unshift(next);
    rememberAlertAsset(asset);
    persistAlertChange();
    done(true);
    notify((editing?'已修改':'已创建')+(moving?'异动通知 · ':'警报 · ')+asset.symbol+
      (moving?' · '+moveAlerts.describe(fields):(condition==='above'?' ≥ ':' ≤ ')+formatPrice(n,asset.source,asset.symbol)));
  },'primary');
  editor.append(err);
  actions(editor,hint,
    button(editing?'取消修改':'取消',()=>done(false)),submit);
  price.oninput=()=>{err.textContent='';refresh();};
  form.onkeydown=e=>{if(e.target.matches('input')&&e.key==='Enter'&&!isIMEEvent(e)){e.preventDefault();submit.click();}};
  void selectAsset(editing||initialAsset,true);
  return editor;
}

function openAlertsPanel(prefillPrice,editing=null,initial='create',initialAsset=view){
  const {page,link,nav,reveal}=panelBrowser('价格警报','alerts-browser');
  const links={},queries={active:'',history:''},drafts=new Map();
  const definitions=[['create','新建警报','add'],['active','当前警报','alerts',workspace.alerts.length],
                     ['history','触发记录','history',(workspace.alertHistory||[]).length]];
  for(const [id,name,icon,count] of definitions)
    links[id]=link(id,name,icon,false,()=>show(id),count);
  links.active.querySelector('small').setAttribute('aria-live','polite');
  const push=button('钉钉推送',()=>settingsPanel('dingtalk'),'panel-text alert-push');
  nav.append(push);
  backendCall({op:'get_settings'}).then(cfg=>{
    const dt=cfg?.dingtalk;
    push.textContent='钉钉 · '+(dt?.enabled&&dt?.hasWebhook?'已开启':dt?.hasWebhook?'未开启':'未配置');
  }).catch(()=>{push.textContent='配置钉钉';});
  push.title='打开钉钉推送设置';
  function openPicker(onPick,selected){
    const picker=element('div',undefined,'alert-picker');
    picker.id='alert-picker';
    const head=element('div',undefined,'panel-page-head');
    const restore=()=>show(selected?'active':'create',selected);
    const back=()=>{restore();$('alert-symbol').focus({preventScroll:true});};
    head.append(element('h3','选择监控标的'),button('返回',back,'panel-text'));
    picker.append(head);page.replaceChildren(picker);
    const quickGroups=alertAssetGroups();
    const quickAssets=Object.values(quickGroups).flat();
    const search=mountSymbolSearch(picker,{quickAssets,quickGroups,onPick:item=>{onPick(item);restore();}});
    picker.onkeydown=e=>{
      if(e.key==='Escape'&&!isIMEEvent(e)){e.preventDefault();e.stopPropagation();back();}
    };
    search.focus({preventScroll:true});
  }
  nav.parentElement.onkeydown=e=>{
    if(isIMEEvent(e)||e.defaultPrevented||e.altKey)return;
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault();e.stopPropagation();
      if($('alert-symbol'))$('alert-symbol').click();
      else page.querySelector('input[type=search]')?.focus();
    }else if($('alert-symbol')&&!e.ctrlKey&&!e.metaKey&&/^[a-z0-9]$/i.test(e.key)&&!e.target.closest('input,textarea,select')){
      e.preventDefault();e.stopPropagation();$('alert-symbol').click();
      const search=page.querySelector('input[type=search]');
      search.value=e.key;search.dispatchEvent(new Event('input'));
    }
  };
  function show(id,selected=null){
    for(const [key,btn] of Object.entries(links))btn.setAttribute('aria-pressed',String(key===id));
    page.replaceChildren();
    reveal();
    if(id==='create'||selected){
      const draftKey=selected||'new';
      if(!drafts.has(draftKey))drafts.set(draftKey,alertEditor(initialAsset,prefillPrice,selected,openPicker,saved=>{
        drafts.delete(draftKey);
        if(!saved&&!selected){closePanel();return;}
        if(!selected)prefillPrice=undefined;
        if(saved)queries.active='';
        show('active');
      }));
      page.append(drafts.get(draftKey));
      const field=page.querySelector('[data-initial-focus]')||$('alert-target');
      field.focus({preventScroll:true});
      field.select?.();
      return;
    }
    const active=id==='active';
    const list=element('div',undefined,'panel-results alert-records');
    list.id=active?'active-alerts':'alert-receipts';
    list.editAlert=al=>show('active',al);
    const render=active?renderActiveAlerts:renderAlertReceipts;
    const search=panelSearch(active?'搜索名称、代码、市场或备注':'搜索名称、代码或市场',query=>{
      list.dataset.query=queries[id]=query;
      render();list.scrollTop=0;
    });
    search.input.value=list.dataset.query=queries[id];
    page.append(search.box,list);
    if(!active)page.append(element('span','仅保存在本机 · 最近 50 条','hint'));
    render();
  }
  show(editing?'active':initial,editing);
}

function checkPriceAlerts(asset,price,prevPrice,sample=null){
  if(!workspace?.alerts?.length || !Number.isFinite(price))return;
  const remove=new Set();
  let fired=false,statusChanged=false;
  for(const al of workspace.alerts){
    if(!alertMatchesAsset(al,asset.source,asset.symbol))continue;
    let move=null;
    if(al.type==='move'){
      // Only the quote monitor supplies timed samples. Chart refreshes, different
      // pane periods, the editor reference and historical replay must never mix in.
      if(!sample||quotesSleeping||!markets[al.source])continue;
      const before=moveAlerts.status(al);
      move=moveAlerts.step(al,price,sample);
      if(before!==moveAlerts.status(al))statusChanged=true;
      if(!move)continue;
    }else{
      if(sample?.stream)continue;
      const hit=al.cond==='above'
        ?(Number.isFinite(prevPrice)?(prevPrice<al.price && price>=al.price):(price>=al.price))
        :(Number.isFinite(prevPrice)?(prevPrice>al.price && price<=al.price):(price<=al.price));
      if(!hit)continue;
    }
    if(!move||al.repeat==='once')remove.add(al);
    fired=true;
    deliverPriceAlert(al,price,move);
  }
  if(remove.size){
    workspace.alerts=workspace.alerts.filter(x=>!remove.has(x));
    persistAlertChange();
  }else{
    if(fired)saveWorkspace();
    if(statusChanged)renderActiveAlerts();
  }
  if(fired)renderAlertReceipts();
}
let macPriceNotifications=false;
function deliverPriceAlert(al,price,move){
  playAlertTone();
  const dirLabel=move?'异动通知':al.cond==='above'?'上涨提醒':'下跌提醒';
  const fmt=p=>formatPrice(p,al.source,al.symbol);
  const curStr=fmt(price);
  const sourceName=venueNames[al.source]||al.source;
  const condition=move?moveAlerts.hitLabel(move):(al.cond==='above'?'涨破 ≥ ':'跌破 ≤ ')+fmt(al.price);
  const detail=move?fmt(move.from)+' → '+curStr+moveAlerts.amountText(move):'当前 '+curStr;
  const heading=al.symbol+' '+condition;
  notify('🔔 '+sourceName+' · '+heading+(al.note?'（'+al.note+'）':'')+' · '+(move?detail:'已触发'));
  if(window.klyncDesktop?desktopSupports('notifications')&&workspace.appearance.systemNotifications&&workspace.appearance.menuBar!==false:macPriceNotifications){
    const text=workspace.appearance.privacyMode?'有一条价格警报触发，请打开 Klync 查看。':
      (heading+' · '+detail).slice(0,180);
    nativeWorkspace({action:'price_alert',text}).catch(()=>{});
  }
  const receipt={source:al.source,symbol:al.symbol,price,at:Date.now(),delivery:'pending',
    ...(move?{type:'move',...move}:{cond:al.cond,target:al.price})};
  workspace.alertHistory=[receipt,...(workspace.alertHistory||[])].slice(0,50);
  const nowStr=new Date(receipt.at).toLocaleString('zh-CN',{hour12:false});
  const md='### 🔔 '+al.symbol+' '+dirLabel+'触发\n\n'
    +'- 行情源：'+sourceName+'\n'
    +'- 触发条件：'+(move?moveAlerts.describe(al):condition)+'\n'
    +(move?'- 异动：**'+condition+'** · '+detail+'\n':'- 当前价格：**'+curStr+'**\n')
    +(al.note?'- 备注：'+al.note+'\n':'')
    +'- 时间：'+nowStr;
  backendCall({op:'push_dingtalk',title:dirLabel+'：'+heading,text:md})
    .then(r=>{receipt.delivery=r?.ok?'sent':r?.skipped?'skipped':'failed';})
    .catch(()=>{receipt.delivery='failed';})
    .finally(()=>{
      if(receipt.delivery==='failed')notify('钉钉推送失败 · '+sourceName+' '+al.symbol+' · 触发记录已保留');
      renderAlertReceipts();saveWorkspace();
    });
}
/* ============ TradingView K 线复盘回放（Bar Replay） ============ */
function renderReplayBar(){
  const bar=$('replay-bar');
  if(!bar)return;
  bar.replaceChildren();
  if(replayState?.picking){
    bar.hidden=false;
    bar.append(element('span','左键拖动查看历史 · 双击 K 线选起点','replay-pick-hint'),
      button('取消 Esc',()=>stopReplay(true),'fd-btn'));
    return;
  }
  if(!replayState?.active){bar.hidden=true;return;}
  bar.hidden=false;
  const playBtn=button(replayState.playing?'暂停':'播放',toggleReplayPlay,'fd-btn');
  playBtn.setAttribute('aria-pressed',String(replayState.playing));
  const stepBtn=button('单步 ▸',stepReplayBar,'fd-btn');
  stepBtn.disabled=replayState.index>=replayState.fullBars.length-1;
  const speedBtn=button(replayState.speed+'x',()=>{
    const speeds=[0.5,1,2,5];
    replayState.speed=speeds[(speeds.indexOf(replayState.speed)+1)%speeds.length];
    if(replayState.playing){clearInterval(replayState.timer);replayState.timer=setInterval(stepReplayBar,Math.round(700/replayState.speed));}
    renderReplayBar();
  },'fd-btn');
  const info=element('span',(replayState.index+1)+' / '+replayState.fullBars.length,'replay-meta');
  const exitBtn=button('退出回放',()=>stopReplay(false),'fd-btn danger');
  bar.append(element('span','⏮ 回放','fd-label'),playBtn,stepBtn,speedBtn,info);
  if(window.paperDesk){
    const launch=button('回放练习',()=>window.paperDesk.open(),'fd-btn');
    launch.id='replay-practice';launch.title='展开独立的回放模拟账户';
    bar.append(launch);
  }
  bar.append(exitBtn);
}
function toggleReplayMode(){
  if(!toolsReady)return;
  if(replayState?.active||replayState?.picking){stopReplay(false);return;}
  const bars=chart?.getDataList?.()||[];
  if(bars.length<2){notify('历史 K 线数量不足，无法回放');return;}
  leaveDrawing();clearMeasure();closeFlyout();closeContextMenu();
  replayState={picking:true,active:false};
  const notice=$('notice');
  if(notice&&!notice.querySelector('button')){clearTimeout(noticeTimer);notice.hidden=true;}
  document.querySelector('.plot')?.classList.add('replaying-pick');
  window.paperDesk?.sync();
  renderReplayBar();syncToolBadges();
}
function startReplayAtIndex(idx){
  if(!replayState?.picking)return;
  // Panning can prepend whole pages between entering selection and double-clicking.
  const bars=chart.getDataList();
  if(!Number.isInteger(idx)||idx<0||idx>=bars.length)return;
  if(idx===bars.length-1){notify('请双击更早的 K 线，最新一根之后没有可回放的数据');return;}
  const c=view;
  const state={picking:false,active:true,fullBars:structuredClone(bars),index:idx,playing:false,speed:1,timer:null,push:null};
  replayState=state;
  stop();stop=()=>{};
  document.querySelector('.plot')?.classList.remove('replaying-pick');
  clearTimeout(noticeTimer);if($('notice'))$('notice').hidden=true;
  const start=state.fullBars[idx];
  window.paperDesk?.beginPractice(start);
  let more=c.hasEarlier;
  chart.setDataLoader({
    async getBars({type,timestamp,callback}){
      if(type==='init'){
        callback(state.fullBars.slice(0,state.index+1),{forward:more,backward:false});
        return;
      }
      if(type!=='forward'||!more){callback([],false);return;}
      let data;
      try{data=await earlierBars(c,timestamp);}
      catch(error){
        if(replayState!==state)return;
        callback([],{forward:true,backward:false});
        notify('更早的 K 线加载失败：'+error.message);
        return;
      }
      if(replayState!==state||state.fullBars[0].timestamp!==timestamp)return;
      // Prepending older candles must never advance practice or reveal a future bar.
      more=data.more;
      const first=state.index===0;
      state.fullBars=data.bars.concat(state.fullBars);
      state.index+=data.bars.length;
      callback(data.bars,{forward:more,backward:false});
      if(first)updatePriceChange();
      renderReplayBar();
    },
    subscribeBar({callback}){state.push=callback;},
    unsubscribeBar(){state.push=null;}
  });
  c.lastTime=0;
  quote(c,start);
  status('K 线回放模式（Space 播放/暂停 · → 单步）','warn');
  renderReplayBar();syncToolBadges();
}
function stepReplayBar(){
  if(!replayState?.active)return;
  if(replayState.index>=replayState.fullBars.length-1){
    if(replayState.playing)toggleReplayPlay();
    notify('已回放至最新一根 K 线');
    return;
  }
  replayState.index++;
  const nextBar=replayState.fullBars[replayState.index];
  if(replayState.push)replayState.push(nextBar);
  quote(view,nextBar);
  window.paperDesk?.advancePractice(nextBar);
  renderReplayBar();
}
function toggleReplayPlay(){
  if(!replayState?.active)return;
  if(replayState.playing){
    clearInterval(replayState.timer);replayState.timer=null;replayState.playing=false;
  }else{
    replayState.playing=true;
    replayState.timer=setInterval(stepReplayBar,Math.round(700/replayState.speed));
  }
  renderReplayBar();
}
function stopReplay(silent=false){
  if(!replayState)return;
  const wasActive=replayState.active;
  clearInterval(replayState.timer);
  replayState=null;
  window.paperDesk?.endPractice();
  document.querySelector('.plot')?.classList.remove('replaying-pick');
  renderReplayBar();syncToolBadges();
  if(wasActive && !silent){show();notify('已退出回放并恢复实时行情');}
}

/* ============ TradingView 上下文右键菜单（主图 / 价格轴 / 选中画线） ============ */
let watchMenuAnchor=null;
function closeContextMenu(){
  const menu=$('ctx-menu');
  if(!menu)return;
  watchMenuAnchor?.setAttribute('aria-expanded','false');
  watchMenuAnchor?.dispatchEvent(new Event('groupmenuclose'));
  watchMenuAnchor=null;
  menu.classList.remove('favorite-menu');
  menu.hidden=true;
  menu.replaceChildren();
  if(menu.parentElement===$('panel'))$('panel').before(menu);
}
function isOnPriceAxis(relX){
  const main=chart?.getSize?.('candle_pane','main');
  const total=$('chart').clientWidth||0;
  if(!main||!total)return false;
  if(workspace.appearance.position==='left')return relX<main.left;
  return relX>main.left+main.width;
}
function isOnTimeAxis(relY){
  const total=$('chart').clientHeight||0;
  return total>0 && relY>total-28;
}
function openContextMenu(e){
  if(!chart||!view)return;
  e.preventDefault();
  closeFlyout();closeContextMenu();
  const menu=$('ctx-menu');
  const rect=$('chart').getBoundingClientRect();
  const relX=e.clientX-rect.left, relY=e.clientY-rect.top;
  const onYAxis=isOnPriceAxis(relX);
  const pt=pointFromChartEvent(e);

  const addHead=text=>menu.append(element('div',text,'ctx-head'));
  const addSep=()=>menu.append(element('div',undefined,'ctx-sep'));
  const addItem=(label,action,{kbd='',checked=null,danger=false,disabled=false}={})=>{
    const btn=button('',()=>{closeContextMenu();action();},'ctx-item'+(danger?' danger':''));
    btn.disabled=disabled;
    const left=element('span',undefined,'ctx-left');
    if(checked!==null)left.append(element('span',checked?'✓':'','ctx-check'));
    left.append(element('span',label));
    btn.append(left);
    if(kbd)btn.append(element('span',kbd,'ctx-kbd'));
    menu.append(btn);
  };

  if(onYAxis){
    const a=workspace.appearance;
    addHead('价格坐标轴');
    addItem('重置价格刻度',resetPriceScale);
    addSep();
    const precCur=String(a.pricePrecision??'2');
    const precRow=element('div',undefined,'ctx-prec-row');
    precRow.append(element('span','小数位','ctx-prec-lbl'));
    for(const [val,lbl] of [['0','0'],['1','1'],['2','2'],['3','3'],['4','4'],['auto','自动']]){
      const pb=button(lbl,()=>{
        closeContextMenu();
        a.pricePrecision=val;applyAppearance();saveWorkspace();
        notify('价格轴小数位已设为 '+(val==='auto'?'自动适配':val+' 位'));
      },'ctx-prec-btn');
      pb.setAttribute('aria-pressed',String(precCur===val));
      precRow.append(pb);
    }
    menu.append(precRow);
    addSep();
    addItem('对数坐标',()=>{a.axis=a.axis==='logarithm'?'normal':'logarithm';applyAppearance();saveWorkspace();},{kbd:'⌥L',checked:a.axis==='logarithm'});
    addItem('百分比坐标',()=>{a.axis=a.axis==='percentage'?'normal':'percentage';applyAppearance();saveWorkspace();},{kbd:'⌥P',checked:a.axis==='percentage'});
    addItem('倒置价格轴',()=>{a.reverse=!a.reverse;applyAppearance();saveWorkspace();},{kbd:'⌥I',checked:!!a.reverse});
    addSep();
    addItem(a.position==='left'?'价格轴移至右侧':'价格轴移至左侧',()=>{a.position=a.position==='left'?'right':'left';applyAppearance();saveWorkspace();});
    addItem('显示最新价标签',()=>{a.last=!a.last;applyAppearance();saveWorkspace();},{checked:!!a.last});
    const showAl=a.showAlertLines!==false;
    addItem('显示价格提醒线',()=>{a.showAlertLines=!showAl;saveWorkspace();renderAlertLines();notify(a.showAlertLines?'已显示价格提醒线':'已隐藏价格提醒线（到价仍会触发提醒）');},{checked:showAl});
    addSep();
    addItem('图表设置…',settingsPanel);
  }else{
    if(selected && toolsReady){
      const item=drawingList().find(x=>x.id===selected);
      if(item){
        addHead('当前画线 · '+(drawNames[item.name]||'画线'));
        addItem('克隆画线',cloneSelectedOverlay,{kbd:'⌘D'});
        addItem(item.lock?'解锁此画线':'锁定此画线',()=>updateSelectedOverlay(it=>{it.lock=!it.lock;return it;}));
        addItem('隐藏此画线',()=>updateSelectedOverlay(it=>{it.visible=false;return it;}));
        addItem('删除此画线',()=>{chart.removeOverlay({id:selected});},{kbd:'Del',danger:true});
        addSep();
      }
    }
    addItem('重置图表视图',resetChartView,{kbd:'⌥R'});
    if(Number.isFinite(pt.value) && pt.value>0){
      const formatted=formatPrice(pt.value,view.source);
      addItem('复制价格 '+formatted,()=>copyText(formatted));
      addItem('在 '+formatted+' 放置水平线',()=>placeHorizontalAtPrice(pt.value,pt.timestamp),{kbd:'⌥H',disabled:!toolsReady});
      addItem('在 '+formatted+' 添加价格警报',()=>openAlertsPanel(pt.value),{kbd:'⌥A',disabled:!toolsReady});
    }
    addSep();
    addItem('跳转到指定日期…',openGoToDate,{kbd:'⌥G'});
    addItem('测量价格与时间区间',()=>toggleMeasureMode(true),{kbd:'⇧+点击',disabled:!toolsReady});
    addItem(replayState?.active?'退出 K 线回放':replayState?.picking?'取消回放选点':'K 线回放复盘',toggleReplayMode,{disabled:!toolsReady});
    addSep();
    const list=drawingList();
    const allHidden=list.length>0 && list.every(x=>x.visible===false);
    const allLocked=list.length>0 && list.every(x=>x.lock);
    const indNames=Object.keys(workspace.indicators||{});
    const allIndHidden=indNames.length>0 && indNames.every(n=>workspace.indicators[n].visible===false);
    addItem(allHidden?'显示所有画线':'隐藏所有画线',()=>$('hide-all').click(),{disabled:!toolsReady||!list.length});
    addItem(allLocked?'解锁所有画线':'锁定所有画线',()=>$('lock-all').click(),{disabled:!toolsReady||!list.length});
    addItem('清空当前标的画线'+(list.length?' ('+list.length+')':''),()=>confirmDrawingClear(),{danger:true,disabled:!toolsReady||!list.length});
    addItem(allIndHidden?'显示所有指标':'隐藏所有指标',toggleAllIndicatorsVisibility,{disabled:!indNames.length});
    const showAl=workspace.appearance?.showAlertLines!==false;
    addItem(showAl?'隐藏价格提醒线':'显示价格提醒线',()=>{
      workspace.appearance.showAlertLines=!showAl;
      saveWorkspace();renderAlertLines();
      notify(workspace.appearance.showAlertLines?'已显示价格提醒线':'已隐藏价格提醒线（到价仍会触发提醒）');
    });
    addSep();
    addItem('技术指标…',showIndicators);
    addItem('对象树（指标与画线）…',layers,{disabled:!toolsReady});
    addItem('本地持仓与盈亏…',()=>openPortfolioPanel());
    if(window.paperDesk)addItem('模拟交易…',()=>window.paperDesk.open());
    addItem('复制此标的行情…',()=>openQuoteCopy(view));
    addItem('复制全部自选与持仓快照',copyAISnapshot);
    addItem('导出图表快照 (PNG)',()=>$('export').click(),{disabled:!toolsReady});
    addItem('快捷键速查…',openShortcutsPanel,{kbd:'?'});
    addItem('图表设置…',settingsPanel);
  }

  menu.hidden=false;
  const vw=window.innerWidth||1200, vh=window.innerHeight||760;
  const mw=menu.offsetWidth||240, mh=menu.offsetHeight||320;
  const left=e.clientX+mw>vw-8?Math.max(8,e.clientX-mw):e.clientX;
  const top=e.clientY+mh>vh-8?Math.max(8,vh-mh-8):e.clientY;
  menu.style.left=left+'px';
  menu.style.top=top+'px';
}

// WKWebView can omit click when focus moves. Navigation may run on press, but
// confirmations and layer edits require a fresh press AND release on the same button.
function installButtonPresses(){
  const immediate=[
    '[data-press]','.panel-nav button','.panel-segments button','.search-tab','.hub-pill',
    '.ind-row button','.alert-editor .actions button','#alert-symbol','.alert-picker .panel-text',
    '.watch-add','#watch-new-group','.group-pill','.group-name-form button',
    '.favorite-actions button','.favorite-create',
    '#symbol-trigger','#settings','#guide-help','#update-check','#indicators','#scripts-btn','#alerts-btn','#alerts-badge',
    '#goto-date','#shortcuts-btn','#zone-btn','#close-panel','#objects'
  ].join(',');
  const onReleaseOnly='#guide-stop,.guide-layer button,.confirm-remove,.object-tree .layer-opts button,.favorite-group,.portfolio-page button';
  let pressed=null,armed=null,pointerHeld=false;
  function reset(){pressed=null;armed=null;pointerHeld=false;}
  function onPress(e){
    document.documentElement.classList.toggle('pointer-input',true);
    const btn=e.target.closest?.('button:enabled');
    // A press may already have replaced its target (clear → cancel, undo → clear).
    // Do not send the same physical press to the newly exposed button or chart.
    if(e.type==='mousedown'&&pointerHeld&&(pressed||armed||btn?.matches(onReleaseOnly))){
      e.preventDefault();e.stopImmediatePropagation();return;
    }
    reset();
    if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.isPrimary===false||
       e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents)return;
    if(!btn||btn.closest('[draggable=true]')||btn.matches('[aria-disabled=true]'))return;
    pointerHeld=e.type==='pointerdown';
    if(btn.matches(onReleaseOnly)){
      armed={btn,id:e.pointerId};
      e.preventDefault();
      return;
    }
    if(btn.matches('.danger'))return;
    if(btn.matches(immediate)){
      pressed=btn;
      e.preventDefault();
      btn.click();
    }else if(e.type==='mousedown'&&document.activeElement?.matches('input,textarea,[contenteditable=true]')){
      // Avoid losing an ordinary button to a redraw when an editor blurs.
      e.preventDefault();
    }
  }
  function onRelease(e){
    if(armed&&e.type==='pointerup'&&armed.id!==e.pointerId)return;
    pointerHeld=false;
    if(!armed)return;
    const {btn}=armed;
    armed=null;
    if(e.defaultPrevented||e.button!==0||e.ctrlKey||!btn.isConnected||
       e.target.closest?.('button:enabled')!==btn||btn.closest('dialog:not([open])'))return;
    pressed=btn;
    e.preventDefault();
    btn.click();
  }
  document.addEventListener('pointerdown',onPress,true);
  document.addEventListener('mousedown',onPress,true);
  document.addEventListener('pointerup',onRelease,true);
  document.addEventListener('mouseup',onRelease,true);
  document.addEventListener('pointercancel',reset,true);
  window.addEventListener('blur',reset);
  document.addEventListener('keydown',e=>{
    document.documentElement.classList.toggle('pointer-input',false);
    if(e.key==='Enter'||e.key===' '||e.key==='Escape')reset();
  },true);
  document.addEventListener('click',e=>{
    // A WebView mouse click can have detail 0. Its pointer type or coordinates
    // distinguish it from keyboard activation and the button.click() above.
    if(!pressed||!(e.detail||e.pointerType||e.clientX||e.clientY))return;
    reset();e.preventDefault();e.stopImmediatePropagation();
  },true);
}

function installControls(){
  installButtonPresses();
  syncRailIcons();
  $('symbol-trigger').onclick=openSymbolSearch;
  $('candle-quick').onclick=e=>{e.stopPropagation();openCandleFlyout($('candle-quick'));};

  $('pointer').onclick=()=>{leaveDrawing();selected=null;syncDrawingButtons();};
  if($('measure-tool'))$('measure-tool').onclick=()=>toggleMeasureMode();
  for(const grp of document.querySelectorAll('.rail-group')){
    const key=grp.dataset.group,btn=$(drawGroups[key].btn),arrow=grp.querySelector('.rail-expand');
    const expand=e=>{
      if(btn.disabled||e.button!==0||e.ctrlKey)return;
      e.stopPropagation();
      if(flyoutKey!=='rail:'+key)openRailFlyout(key,arrow);
    };
    btn.onclick=e=>{
      if(!toolsReady||btn.disabled)return;
      // Select on the first click, without a timer. Do not restart a drawing
      // on the second click preceding the native dblclick event.
      if(e.detail===2)return expand(e);
      e.stopPropagation();closeContextMenu();
      chooseDrawing(railMemory[key],btn);
    };
    btn.ondblclick=expand;
    arrow.onclick=e=>{e.stopPropagation();openRailFlyout(key,arrow);};
    grp.oncontextmenu=e=>{e.preventDefault();openRailFlyout(key,arrow);};
  }

  $('magnet-toggle').onclick=()=>{
    const order=['normal','weak_magnet','strong_magnet'];
    const next=order[(order.indexOf(workspace.pen.mode||'normal')+1)%order.length];
    workspace.pen.mode=next;saveWorkspace();syncToolBadges();
    notify('磁吸模式：'+(next==='weak_magnet'?'弱吸附':next==='strong_magnet'?'强吸附':'关闭'));
  };
  $('stay-drawing').onclick=()=>{
    workspace.pen.stayInDrawing=!workspace.pen.stayInDrawing;saveWorkspace();syncToolBadges();
    notify(workspace.pen.stayInDrawing?'已开启保持画线模式（Esc 退出）':'已关闭保持画线模式');
  };
  $('lock-all').onclick=()=>{
    const list=drawingList();if(!list.length)return;
    const nextLock=!list.every(x=>x.lock);
    const updated=list.map(x=>({...x,lock:nextLock}));
    for(const item of updated)chart.overrideOverlay({id:item.id,lock:nextLock});
    setDrawingList(updated);syncDrawingButtons();
    notify(nextLock?'已锁定当前标的全部画线':'已解锁当前标的全部画线');
  };
  $('hide-all').onclick=()=>{
    const list=drawingList();if(!list.length)return;
    const nextVisible=list.every(x=>x.visible===false);
    const updated=list.map(x=>({...x,visible:nextVisible}));
    for(const item of updated)chart.overrideOverlay({id:item.id,visible:nextVisible});
    setDrawingList(updated);syncDrawingButtons();
    notify(nextVisible?'已显示当前标的全部画线':'已隐藏当前标的全部画线');
  };
  const trash=$('clear-drawings');
  trash.onclick=e=>{e.stopPropagation();confirmDrawingClear({anchor:trash});};
  const closeTrashPrompt=()=>{if(flyoutKey==='clear-drawings')closeFlyout();};
  document.addEventListener('pointerdown',e=>{
    if(flyoutKey==='clear-drawings'&&!e.target.closest?.('#flyout,#clear-drawings'))closeFlyout();
  },true);
  $('draw-rail').addEventListener('scroll',closeTrashPrompt);
  window.addEventListener('resize',closeTrashPrompt);
  window.addEventListener('blur',closeTrashPrompt);

  $('drawing-tools').onclick=drawPanel;
  $('objects').onclick=()=>$('object-tree').hidden?layers():closeObjectTree();
  $('close-object-tree').onclick=closeObjectTree;
  $('indicators').onclick=showIndicators;
  if($('scripts-btn'))$('scripts-btn').onclick=()=>openScriptStudio();
  if($('ai-btn'))$('ai-btn').onclick=()=>{
    if(typeof isAIDrawerOpen==='function' && isAIDrawerOpen())closeAIDrawer();
    else openAIDrawer?.(view);
  };
  if($('ai-quick-ask'))$('ai-quick-ask').onclick=()=>openAIDrawer?.(view,{autoRun:true});
  if($('alerts-btn'))$('alerts-btn').onclick=()=>openAlertsPanel();
  if($('alerts-badge'))$('alerts-badge').onclick=()=>openAlertsPanel(undefined,null,'active');
  if($('replay-btn'))$('replay-btn').onclick=toggleReplayMode;
  if($('sort-symbol'))$('sort-symbol').onclick=()=>toggleWatchSort('symbol');
  if($('sort-change'))$('sort-change').onclick=()=>toggleWatchSort('change');
  $('settings').onclick=()=>settingsPanel(appUpdateState?.available?'updates':'chart');
  if($('zone-btn'))$('zone-btn').onclick=()=>settingsPanel('chart');
  $('undo').onclick=()=>undoDrawing(false);
  $('redo').onclick=()=>undoDrawing(true);
  $('zoom-in').onclick=()=>zoomActiveCharts(1.25);
  $('zoom-out').onclick=()=>zoomActiveCharts(0.8);
  $('latest').onclick=resetChartView;
  if($('sync-zoom-btn'))$('sync-zoom-btn').onclick=toggleSyncGridZoom;
  if($('goto-date'))$('goto-date').onclick=openGoToDate;
  if($('shortcuts-btn'))$('shortcuts-btn').onclick=openShortcutsPanel;
  for(const btn of document.querySelectorAll('#range-bar [data-range]')){
    btn.onclick=()=>applyTimeRange(btn.dataset.range);
  }

  // 图表上下文右键菜单 + 双击坐标轴重置 + Shift+点击标尺测距
  const chartEl=$('chart');
  followPriceDrag(chartEl,$('alerts-layer'),renderAlertLines);
  chartEl.addEventListener('contextmenu',openContextMenu);
  chartEl.addEventListener('dblclick',e=>{
    if(!chart||drawing||measureMode)return;
    const rect=chartEl.getBoundingClientRect();
    const relX=e.clientX-rect.left, relY=e.clientY-rect.top;
    if(isOnPriceAxis(relX)){
      applyPriceAxis(chart);
      requestAnimationFrame(renderAlertLines);
      notify('已自动适配 K 线高度');
      return;
    }
    if(isOnTimeAxis(relY)){resetChartView();return;}
    if(replayState?.picking&&e.button===0&&!replayState.dragged){
      const main=chart.getSize('candle_pane','main');
      if(!main)return;
      const x=relX-main.left,y=relY-main.top;
      if(x<0||x>=main.width||y<0||y>=main.height)return;
      const point=chart.convertFromPixel({x},{paneId:'candle_pane'});
      startReplayAtIndex(point.dataIndex);
    }
  });
  chartEl.addEventListener('mousedown',e=>{
    if(e.button!==0)return;
    closeContextMenu();
    if(replayState?.picking){
      // Some webviews emit dblclick even when the second press became a pan.
      if(e.detail<2)replayState.dragged=false;
      replayState.press={x:e.clientX,y:e.clientY};
      return;
    }
    if(measureState?.locked && !e.shiftKey && !measureMode){clearMeasure();return;}
    if(!measureMode && e.shiftKey && toolsReady && !drawing){
      e.preventDefault();
      measureMode=true;
      if($('measure-tool'))$('measure-tool').setAttribute('aria-pressed','true');
      document.querySelector('.plot')?.classList.add('measuring');
      const pt=pointFromChartEvent(e);
      measureState={start:pt,end:pt,locked:false};
      renderMeasure();
      return;
    }
    if(measureMode){
      e.preventDefault();
      const pt=pointFromChartEvent(e);
      if(!measureState || measureState.locked){
        measureState={start:pt,end:pt,locked:false};
        renderMeasure();
      }else{
        measureState.end=pt;measureState.locked=true;measureMode=false;
        if($('measure-tool'))$('measure-tool').setAttribute('aria-pressed','false');
        document.querySelector('.plot')?.classList.remove('measuring');
        renderMeasure();
      }
    }
  });
  chartEl.addEventListener('mousemove',e=>{
    const press=replayState?.press;
    if(press&&(e.buttons&1)&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>4)replayState.dragged=true;
    if(measureMode && measureState && !measureState.locked){
      measureState.end=pointFromChartEvent(e);
      renderMeasure();
    }
  });

  $('scale-pct').onclick=()=>{
    workspace.appearance.axis=workspace.appearance.axis==='percentage'?'normal':'percentage';
    applyAppearance();saveWorkspace();
  };
  $('scale-log').onclick=()=>{
    workspace.appearance.axis=workspace.appearance.axis==='logarithm'?'normal':'logarithm';
    applyAppearance();saveWorkspace();
  };
  if($('scale-precision'))$('scale-precision').onclick=e=>{e.stopPropagation();openPrecisionFlyout($('scale-precision'));};
  if($('pos-pill'))$('pos-pill').onclick=()=>{if(view)openPositionEditor(view);};
  if($('watch-search'))$('watch-search').oninput=e=>{watchFilterQuery=e.target.value;renderWatch();};
  $('theme-quick').onclick=e=>{e.stopPropagation();openThemeFlyout($('theme-quick'));};
  if($('layout-quick'))$('layout-quick').onclick=e=>{e.stopPropagation();openLayoutFlyout($('layout-quick'));};
  if($('restore-grid-btn'))$('restore-grid-btn').onclick=()=>toggleMaximizePane();

  $('watch-add').onclick=()=>openWatchSearch();
  $('watch-new-group').onclick=openInlineWatchGroup;
  $('panel').addEventListener('close',()=>{
    if(!$('panel').open && $('panel').contains($('ctx-menu')))closeContextMenu();
    window.scheduleHubUpdate?.();
  });
  $('watch-refresh').onclick=()=>refreshWatchQuotes(true);
  $('favorite').onclick=()=>changeFavorite(view);
  $('favorite-groups').onclick=e=>{
    e.stopPropagation();
    if(view)openFavoriteGroups(e.currentTarget,{source:view.source,symbol:view.symbol,name:assetDisplayName(view)});
  };
  $('watch-filter').oncontextmenu=e=>openWatchGroupContextMenu(e,e.target.closest('.group-pill')?.dataset.groupId);
  $('list-toggle').onclick=()=>{
    if(window.paperDesk?.replacesList?.()){
      window.paperDesk.revealList();
      workspace.sidebar=true;
    }else workspace.sidebar=!workspace.sidebar;
    saveWorkspace();renderWatch();refreshWatchQuotes();
  };
  $('chart-configure').onclick=openAlpacaKey;
  $('chart-retry').onclick=()=>view?.unavailable?settingsPanel('sources'):show();

  $('panel').onclick=e=>{
    if(e.target===$('panel')){
      const r=$('panel').getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('close-panel').click();
    }
  };
  document.addEventListener('contextmenu',e=>{
    // Block WebView's page menu, while preserving native editing and custom menus.
    if(!e.target.closest?.('input,textarea,[contenteditable]:not([contenteditable=false])'))e.preventDefault();
    if(!$('ctx-menu').hidden&&!e.target.closest?.('#ctx-menu'))closeContextMenu();
  },true);
  document.addEventListener('keydown',e=>{
    if(isIMEEvent(e))return;
    const menu=$('ctx-menu');
    if(!menu.hidden && e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      const anchor=watchMenuAnchor;
      closeContextMenu();anchor?.focus({preventScroll:true});return;
    }
    if(!menu.hidden&&menu.contains(e.target)&&!e.target.closest('input')&&['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();e.stopPropagation();
      const choices=[...menu.querySelectorAll('button:enabled')];
      const i=choices.indexOf(e.target),step=e.key==='ArrowUp'?-1:1;
      const next=i<0?(step<0?choices.length-1:0):(i+choices.length+step)%choices.length;
      choices[next]?.focus();return;
    }
    if((e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey))&&e.target.closest?.('[data-group-id][aria-haspopup=menu],.group-browser .panel-link')){
      e.preventDefault();
      const rect=e.target.getBoundingClientRect();
      e.target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:rect.left,clientY:rect.bottom}));
      menu.querySelector('button')?.focus();
    }
  },true);
  document.addEventListener('click',e=>{
    // The guide owns its preview, including the click that advanced to this step.
    if(flyoutKey && flyoutKey!=='layout-preview' && !e.target?.closest?.('#flyout,.rail-expand,.period-more-btn,#candle-quick,#theme-quick,#layout-quick,#indicator-templates,#scale-precision'))closeFlyout();
    if(!$('ctx-menu').hidden && !e.composedPath().includes($('ctx-menu')))closeContextMenu();
  });

  $('fullscreen').onclick=()=>nativeWorkspace({action:'fullscreen'}).catch(e=>notify(e.message));
  $('export').onclick=async()=>{
    if(!toolsReady)return;
    try{
      const bg=activeThemeMeta().exportBg;
      const data=chart.getConvertPictureUrl(true,'png',bg);
      const filename=view.symbol.replace(/[^A-Za-z0-9._-]+/g,'-')+'_'+period+'.png';
      if(await nativeWorkspace({action:'png',data,filename}))notify('图表快照已导出');
    }catch(e){notify('导出失败 · '+e.message);}
  };

  function stepWatchSelection(delta){
    // 跟随筛选、分组折叠和排序后实际展示的顺序，跨组重复标的只访问一次。
    const rows=$('watch-rows');
    const available=new Map(workspace.watch.filter(asset=>markets[asset.source]).map(asset=>[assetKey(asset),asset]));
    const keys=[...new Set([...rows.querySelectorAll('.watch-select [data-quote]')].map(el=>el.dataset.quote))].filter(key=>available.has(key));
    if(!keys.length)return;
    const cur=view?currentKey():'';
    const idx=keys.indexOf(cur);
    const nextKey=idx<0?(delta>0?keys[0]:keys.at(-1)):keys[(idx+delta+keys.length)%keys.length];
    if(nextKey===cur)return;
    switchTo(available.get(nextKey));
    rows.querySelector('.watch-select[aria-current="true"]')?.scrollIntoView?.({block:'nearest'});
  }

  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||isIMEEvent(e))return;
    const editor=e.target?.closest?.('input,textarea,[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]');
    if(e.target?.isContentEditable||(editor&&!['button','checkbox','radio','range'].includes(editor.type)))return;
    const mod=e.metaKey||e.ctrlKey;
    if(e.repeat&&(mod||e.altKey||e.key==='Escape'||e.key===' '))return;
    if(window.klyncDesktop){
      // AltGr is reported as Ctrl+Alt on some Windows keyboard layouts.
      if(e.metaKey||(e.ctrlKey&&e.altKey)||e.getModifierState?.('AltGraph'))return;
      if(e.repeat&&e.key==='F11')return;
      if(e.key==='F11'&&!mod&&!e.altKey&&!e.shiftKey){
        e.preventDefault();nativeWorkspace({action:'fullscreen'}).catch(e=>notify(e.message));return;
      }
    }
    if(mod && !e.altKey && !e.shiftKey && e.key.toLowerCase()==='a'){
      const editable=e.target?.closest?.('input,textarea,[contenteditable="true"],[contenteditable=""],.ai-md,.ai-msg-user');
      if(!editable){e.preventDefault();return;}
    }
    if(e.ctrlKey && !e.metaKey && !e.altKey && e.key==='Tab'){e.preventDefault();cycleWorkspaceTab(e.shiftKey?-1:1);return;}
    if(window.klyncDesktop && e.ctrlKey && !e.altKey && e.key===','){
      e.preventDefault();settingsPanel();return;
    }
    const tabModifier=window.klyncDesktop ? e.ctrlKey && !e.metaKey : e.metaKey && !e.ctrlKey;
    if(tabModifier && e.shiftKey && !e.altKey && (e.code==='BracketLeft'||e.code==='BracketRight')){
      e.preventDefault();cycleWorkspaceTab(e.code==='BracketLeft'?-1:1);return;
    }
    if(e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey && (e.key==='ArrowLeft'||e.key==='ArrowRight')){
      e.preventDefault();cycleWorkspaceTab(e.key==='ArrowLeft'?-1:1);return;
    }
    if(mod && e.key.toLowerCase()==='j' && desktopSupports('ai')){
      e.preventDefault();
      if(typeof isAIDrawerOpen==='function' && isAIDrawerOpen())closeAIDrawer();
      else openAIDrawer?.(view);
      return;
    }
    if(mod && e.key.toLowerCase()==='k'){e.preventDefault();openSymbolSearch();return;}
    if(mod && e.key.toLowerCase()==='b'){e.preventDefault();$('list-toggle').click();return;}
    if(mod && e.key==='0'){
      e.preventDefault();
      if(typeof isMarketHubOpen==='function' && isMarketHubOpen())closeMarketHub(true);
      else if(typeof openMarketHub==='function')openMarketHub(false);
      return;
    }
    if(mod && e.key.toLowerCase()==='r' && !e.shiftKey){
      e.preventDefault();
      if(typeof isMarketHubOpen==='function' && isMarketHubOpen()){loadMarketHub?.(true);notify('正在刷新市场总览…');return;}
      if(view){barCache?.delete?.(view.source+':'+view.symbol+':'+period);show();}
      refreshWatchQuotes(true);
      notify('正在刷新当前 K 线与自选…');
      return;
    }
    if($('panel').open && mod && (/^[1-9]$/.test(e.key)||['t','w'].includes(e.key.toLowerCase()))){e.preventDefault();return;}
    if(mod && e.key.toLowerCase()==='t'){e.preventDefault();createTab();return;}
    if(mod && e.key.toLowerCase()==='w'){e.preventDefault();if(workspace.tabs?.length>1)closeTab(workspace.activeTabId);return;}
    if(mod && e.key>='1' && e.key<='9'){
      const idx=Number(e.key)-1;
      if(workspace.tabs?.[idx]){e.preventDefault();switchTab(workspace.tabs[idx].id);return;}
    }
    if($('panel').open||e.target?.closest?.('input,textarea,select,[contenteditable=true]'))return;
    if(window.klyncDesktop&&e.ctrlKey&&!e.altKey&&!e.shiftKey&&['m','q'].includes(e.key.toLowerCase())){
      if(e.target?.isContentEditable)return;
      e.preventDefault();
      nativeWorkspace({action:e.key.toLowerCase()==='m'?'minimize':'quit'}).catch(e=>notify(e.message));
      return;
    }
    if(e.key==='/'){e.preventDefault();openSymbolSearch();return;}
    if(e.key==='?'){e.preventDefault();openShortcutsPanel();return;}
    if(window.isMarketHubOpen?.()){
      if(e.key==='Escape'){e.preventDefault();if(!window.cancelHubEdit?.())closeMarketHub();}
      return;
    }
    if(e.key==='Escape'){
      if($('ctx-menu') && !$('ctx-menu').hidden){closeContextMenu();return;}
      if(flyoutKey){closeFlyout();return;}
      if(replayState?.picking){stopReplay(true);return;}
      if(measureMode||measureState){clearMeasure();return;}
      if(drawing){leaveDrawing();return;}
      if(selected){selected=null;syncDrawingButtons();return;}
      if(refreshObjectTree){closeObjectTree();return;}
      if(window.klyncDesktop)nativeWorkspace({action:'fullscreen',exit:true}).catch(()=>{});
      return;
    }
    // WebView2 辅助输入可能没有物理键码。仅 Windows 的单个英文字母可作为回退。
    const code=window.klyncDesktop && e.altKey && (!e.code||e.code==='Unidentified') && /^[a-z]$/i.test(e.key)
      ? 'Key'+e.key.toUpperCase() : e.code;
    // Some input methods consume Ctrl+Shift+Z before it reaches WebView2.
    const redoKey=window.klyncDesktop&&e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='y';
    const historyKey=redoKey||(mod&&e.key.toLowerCase()==='z');
    if(((e.altKey&&!mod&&['KeyG','KeyT','KeyH','KeyV','KeyF','KeyC'].includes(code))||historyKey)&&isMultiGridActive()){
      e.preventDefault();notify(singleChartHint);return;
    }
    if(e.key===' ' && replayState?.active){e.preventDefault();toggleReplayPlay();return;}
    if((e.key==='Delete'||e.key==='Backspace')&&selected){e.preventDefault();chart.removeOverlay({id:selected});return;}
    if(historyKey){e.preventDefault();undoDrawing(redoKey||e.shiftKey);return;}
    if(mod&&e.key.toLowerCase()==='d'&&selected){e.preventDefault();cloneSelectedOverlay();return;}
    // macOS Option 键会产出特殊字符，仍按物理按键匹配。
    if(e.altKey&&!mod){
      if(code==='KeyA'){e.preventDefault();openAlertsPanel(undefined,null,'create');return;}
      if(code==='KeyR'){e.preventDefault();resetChartView();return;}
      if(code==='KeyG'){e.preventDefault();openGoToDate();return;}
      if(code==='KeyT'){e.preventDefault();chooseDrawing('segment');return;}
      if(code==='KeyH'){e.preventDefault();chooseDrawing('horizontalStraightLine');return;}
      if(code==='KeyV'){e.preventDefault();chooseDrawing('verticalStraightLine');return;}
      if(code==='KeyF'){e.preventDefault();chooseDrawing('fibonacciLine');return;}
      if(code==='KeyC'){e.preventDefault();chooseDrawing('priceChannelLine');return;}
      if(code==='KeyL'){e.preventDefault();$('scale-log').click();return;}
      if(code==='KeyP'){e.preventDefault();$('scale-pct').click();return;}
      if(code==='KeyI'){e.preventDefault();workspace.appearance.reverse=!workspace.appearance.reverse;applyAppearance();saveWorkspace();notify(workspace.appearance.reverse?'已倒置价格轴':'已恢复正常价格轴');return;}
    }
    if(!mod&&!e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')){e.preventDefault();stepWatchSelection(e.key==='ArrowUp'?-1:1);return;}
    if(!mod&&!e.altKey&&(e.key==='='||e.key==='+')){e.preventDefault();zoomActiveCharts(1.25);}
    if(!mod&&!e.altKey&&e.key==='-'){e.preventDefault();zoomActiveCharts(0.8);}
    if(!mod&&!e.altKey&&e.key==='ArrowLeft'){e.preventDefault();activeChart()?.scrollByDistance(80,120);}
    if(!mod&&!e.altKey&&e.key==='ArrowRight'){e.preventDefault();if(replayState?.active)stepReplayBar();else activeChart()?.scrollByDistance(-80,120);}
  });
}

if(window.klyncDesktop){
  let lastResume=0, lastBarCheck=0;
  window.onKlyncDesktopEvent=event=>{
    if(!workspace)return;
    if(event==='resize'||event==='resume'){
      requestAnimationFrame(()=>{chart?.resize?.();resizeMultiGrid();renderAlertLines();});
    }
    const now=Date.now();
    if(event==='pulse'){
      // WebView2 can throttle hidden-page timers. The host pulses only while hidden.
      if(!document.hidden)return;
      pollLiveBatchQuotes(false);
      if(now-lastBarCheck>=30000){lastBarCheck=now;pollBarAlerts();}
      return;
    }
    if(event!=='resume'||(now>=lastResume&&now-lastResume<1000))return;
    lastResume=now;
    window.moveAlerts?.reconnect();
    invalidateLiveQuotes();syncWatchStreams();
    if(!replayState?.active&&!replayState?.picking){
      if(isMultiGridActive())multiGridInstances.forEach(p=>p.resumeQuotes?.());
      else view?.resumeQuotes?.();
    }
    refreshWatchQuotes(true);pollBarAlerts();scheduleMenuBarSync();
    if(window.isMarketHubOpen?.())loadMarketHub(true);
  };
  window.addEventListener('online',()=>window.onKlyncDesktopEvent('resume'));
}

async function startWorkspace(){
  let stored={};
  try{
    const raw=await nativeWorkspace({action:'load'});
    // 经 JSON 往返彻底解除 WKWebView 桥接可能产生的空数组引用共享
    stored=raw&&typeof raw==='object'?JSON.parse(JSON.stringify(raw)):{};
  }catch{saveBlocked=true;notify('无法读取本机配置，已暂停保存以保护原数据');}
  workspace={...structuredClone(defaults),...stored,
    appearance:{...defaults.appearance,...stored.appearance},pen:{...defaults.pen,...stored.pen}};
  if(!window.klyncDesktop){
    try{macPriceNotifications=await nativeWorkspace({action:'alert_notifications'})===true;}catch{}
  }
  // 清洗历史被共享数组污染的非字符串 activeScripts / 异常 indicatorTemplates
  let cleaned=false;
  if(Array.isArray(workspace.activeScripts)){
    const cleanScripts=workspace.activeScripts.filter(x=>typeof x==='string');
    if(cleanScripts.length!==workspace.activeScripts.length){workspace.activeScripts=cleanScripts;cleaned=true;}
  }else{workspace.activeScripts=[];}
  if(Array.isArray(workspace.indicatorTemplates)){
    const cleanTpls=workspace.indicatorTemplates.filter(x=>x&&typeof x==='object'&&typeof x.name==='string'&&x.indicators&&typeof x.indicators==='object');
    if(cleanTpls.length!==workspace.indicatorTemplates.length){workspace.indicatorTemplates=cleanTpls;cleaned=true;}
  }else{workspace.indicatorTemplates=[];}
  if(!Array.isArray(workspace.alerts))workspace.alerts=[];
  workspace.alertHistory=(Array.isArray(workspace.alertHistory)?workspace.alertHistory:[])
    .filter(r=>r&&r.symbol&&r.source).slice(0,50)
    .map(r=>r.delivery==='pending'?{...r,delivery:'unknown'}:r);
  if(cleaned)saveWorkspace();
  if(typeof workspace.appearance.theme!=='string'||!Object.hasOwn(themeOptions,workspace.appearance.theme))workspace.appearance.theme='nord';
  if(window.KlyncThemes){
    workspace.themeWorkshop=KlyncThemes.restore(workspace.themeWorkshop,workspace.appearance.theme);
    workspace.appearance.theme=workspace.themeWorkshop.active.look.base;
  }
  try{
    const cfg=await backendCall({op:'get_settings'});
    if(Array.isArray(cfg?.catalog)&&cfg.catalog.length)applySourceCatalog(cfg.catalog);
  }catch(e){if(window.klyncDesktop)notify(e?.message||'未能载入行情源配置，请检查本机文件');}
  loadWatchGroups();
  ensureTabs();
  installControls();
  window.paperDesk?.restore();
  activateCurrentTab();
  renderWatch();
  syncWatchStreams();
  if(!saveBlocked)window.klyncGuide?.ready();
  // 首屏 350ms 立即拉取全市场首批实时快照，随后每秒增量同步；450ms 后补齐迷你走势图与日线缓存
  setTimeout(()=>pollLiveBatchQuotes(true),350);
  setInterval(()=>pollLiveBatchQuotes(false),1000);
  setTimeout(pollBarAlerts,400);
  setInterval(pollBarAlerts,30000);
  setTimeout(()=>refreshWatchQuotes(),500);
  setInterval(refreshWatchQuotes,60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){pollLiveBatchQuotes(true);syncWatchStreams();}});
}

/* ============ AI Copilot 工作台直接操控执行器（支持一键撤销） ============ */
const aiActionUndoMap = new Map();

function requireAIAsset(asset) {
  if (!asset?.source || !asset.symbol) throw new Error('请明确指定行情源和标的');
  if (!Object.hasOwn(markets, asset.source) || !markets[asset.source] || markets[asset.source].enabled === false) {
    throw new Error(unavailableSourceMessage(asset));
  }
}

// Keep only affected entries. An older undo must not replace the whole workspace.
function aiWatchState(key) {
  const index = workspace.watch.findIndex(item => assetKey(item) === key);
  const memberships = (workspace.watchGroups || [])
    .map(g => ({ id: g.id, index: g.members.indexOf(key) }))
    .filter(m => m.index >= 0);
  const asset = index < 0 ? null : structuredClone(workspace.watch[index]);
  const signature = JSON.stringify([asset, memberships.map(m => m.id).sort()]);
  return { key, index, memberships, asset, signature };
}

function undoAIWatchChanges(changes, newGroups) {
  // A manual move, deletion or re-addition of the same symbol takes precedence.
  if (changes.some(c => aiWatchState(c.key).signature !== c.after)) return false;
  for (const c of changes.sort((a, b) => a.index - b.index)) {
    if (!c.asset) workspace.watch = workspace.watch.filter(item => assetKey(item) !== c.key);
    else if (!workspace.watch.some(item => assetKey(item) === c.key)) {
      workspace.watch.splice(c.index, 0, c.asset);
    }
  }
  for (const group of workspace.watchGroups) {
    const restore = [];
    for (const c of changes) {
      const old = c.memberships.find(m => m.id === group.id);
      const index = group.members.indexOf(c.key);
      if (!old && index >= 0) group.members.splice(index, 1);
      if (old && index < 0) restore.push({ key: c.key, index: old.index });
    }
    for (const item of restore.sort((a, b) => a.index - b.index)) group.members.splice(item.index, 0, item.key);
  }
  workspace.watchGroups = workspace.watchGroups.filter(g =>
    g.members.length || !newGroups.has(g.id) || newGroups.get(g.id) !== g.name);
  if (newGroups.has(workspace.activeGroup) && !findWatchGroup(workspace.activeGroup)) workspace.activeGroup = 'all';
  saveWorkspace(); renderWatch(); refreshWatchQuotes(); scheduleMenuBarSync(true);
}

function ensureSingleChartView(source, symbol, targetPeriod) {
  requireAIAsset({ source, symbol });
  if (typeof isMarketHubOpen === 'function' && isMarketHubOpen()) closeMarketHub(false);
  const tab = getActiveTab();
  const useSrc = source;
  const usePer = targetPeriod && periodAllowed(useSrc, targetPeriod, symbol) ? targetPeriod : (periodAllowed(useSrc, period, symbol) ? period : '1d');
  const alreadyHere = !isMultiGridActive(tab) && view?.source === useSrc && view?.symbol === symbol && view?.period === usePer;
  if (alreadyHere) return false;
  tab.layout = '1';
  tab.maximized = false;
  tab.activePane = 0;
  tab.panes[0] = { source: useSrc, symbol, period: usePer };
  saveWorkspace();
  activateCurrentTab();
  return true;
}

window.executeKlyncAIAction = act => {
  if (!act || !workspace) return { ok: false, error: '工作区未就绪' };
  const id = act.id || ('act_' + Date.now());
  try {
    if (act.type === 'manage_watchlist' || act.type === 'open_charts') {
      if (!Array.isArray(act.items) || !act.items.length) throw new Error('无标的');
      act.items.forEach(requireAIAsset);
    } else if (act.type === 'manage_indicator') {
      requireAIAsset(view);
    } else if (['create_alert', 'draw_overlay', 'clear_ai_drawings'].includes(act.type)) {
      requireAIAsset(act);
    }
    if (act.type === 'create_alert') {
      const useSrc = resolveUserAssetSource(act.source, act.symbol);
      const al = {
        id: 'al_ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        key: useSrc + ':' + act.symbol,
        source: useSrc,
        symbol: act.symbol,
        cond: act.cond === 'below' ? 'below' : 'above',
        price: Number(act.price),
        note: act.note || 'AI 预警',
        triggered: false,
      };
      workspace.alerts = workspace.alerts || [];
      workspace.alerts.unshift(al);
      saveWorkspace(); renderAlertLines(); syncToolBadges();
      notify('✦ ' + (act.summary || ('已创建价格预警 ' + al.symbol)));
      const created = JSON.stringify(al);
      aiActionUndoMap.set(id, () => {
        if (JSON.stringify(workspace.alerts?.find(x => x.id === al.id)) !== created) return false;
        workspace.alerts = (workspace.alerts || []).filter(x => x.id !== al.id);
        saveWorkspace(); renderAlertLines(); syncToolBadges();
      });
      return { ok: true, canUndo: true };
    }

    if (act.type === 'draw_overlay') {
      const useSrc = resolveUserAssetSource(act.source, act.symbol);
      const key = useSrc + ':' + act.symbol;
      const ovId = 'ai_ov_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const item = {
        id: ovId,
        name: act.overlayName,
        points: Array.isArray(act.points) ? act.points : [],
        pen: { ...workspace.pen, color: act.color || workspace.pen.color || '#38bdf8' },
        text: act.text || '',
        lock: false,
        visible: true,
        byAI: true,
      };
      const curList = Array.isArray(workspace.drawings[key]) ? workspace.drawings[key] : [];
      if (view && currentKey() === key) {
        setDrawingList([...drawingList(), item]);
      } else {
        workspace.drawings[key] = [...curList, item];
        saveWorkspace();
      }
      const switched = ensureSingleChartView(useSrc, act.symbol, act.period);
      if (!switched && toolsReady) {
        renderDrawings(true);
        syncDrawingButtons();
      }
      notify('✦ ' + (act.summary || '已在图表完成绘制'));
      const created = JSON.stringify(item);
      aiActionUndoMap.set(id, () => {
        if (JSON.stringify(workspace.drawings[key]?.find(x => x.id === ovId)) !== created) return false;
        const list = (workspace.drawings[key] || []).filter(x => x.id !== ovId);
        workspace.drawings[key] = list;
        saveWorkspace();
        if (view && currentKey() === key && toolsReady) { renderDrawings(true); syncDrawingButtons(); }
        syncToolBadges();
      });
      return { ok: true, canUndo: true };
    }

    if (act.type === 'clear_ai_drawings') {
      const key = act.source + ':' + act.symbol;
      const removed = [];
      const kept = (workspace.drawings[key] || []).filter((x, index) => {
        if (!x.byAI && !String(x.id || '').startsWith('ai_ov_')) return true;
        removed.push({ index, drawing: structuredClone(x) });
        return false;
      });
      workspace.drawings[key] = kept;
      saveWorkspace();
      if (view && currentKey() === key && toolsReady) { renderDrawings(true); syncDrawingButtons(); }
      syncToolBadges();
      notify('✦ ' + (act.summary || '已清除 AI 画线'));
      if (removed.length) aiActionUndoMap.set(id, () => {
        const list = workspace.drawings[key] ||= [];
        for (const { index, drawing } of removed) {
          if (!list.some(x => x.id === drawing.id)) list.splice(index, 0, drawing);
        }
        saveWorkspace();
        if (view && currentKey() === key && toolsReady) { renderDrawings(true); syncDrawingButtons(); }
        syncToolBadges();
      });
      return { ok: true, canUndo: removed.length > 0 };
    }

    if (act.type === 'manage_watchlist') {
      const items = Array.isArray(act.items) ? act.items : [];
      const groupName = String(act.group || '').trim();
      const prevWatch = [...new Set(items.map(assetKey))].map(aiWatchState);
      const prevGroups = new Set(workspace.watchGroups.map(g => g.id));
      const normGroup = s => String(s || '').replace(/\s+/g, '').toLowerCase();
      const ensureGroup = name => {
        if (!name) return null;
        const n = normGroup(name);
        let g = (workspace.watchGroups || []).find(x => normGroup(x.name) === n || normGroup(x.id) === n);
        if (g) return g;
        // 若命中内置分组名（如「贵金属」「外汇」「港股」），使用标准 id 避免重复分组
        const builtinId = Object.keys(groupTitles).find(k => normGroup(groupTitles[k]) === n || normGroup(k) === n);
        if (builtinId) {
          g = { id: builtinId, name: groupTitles[builtinId], members: [] };
        } else {
          g = { id: crypto.randomUUID(), name, members: [] };
        }
        workspace.watchGroups.push(g);
        return g;
      };
      const explicitGroup = groupName && act.op !== 'remove' ? ensureGroup(groupName) : null;
      for (const it of items) {
        if (!it?.source || !it?.symbol) continue;
        const k = assetKey(it);
        const existing = (workspace.watch || []).find(x => assetKey(x) === k);
        if (act.op === 'remove') {
          if (existing) {
            workspace.watch = workspace.watch.filter(x => assetKey(x) !== k);
            removeFavoriteMemberships(existing);
          }
        } else if (act.op === 'move' || (act.op === 'add' && existing && explicitGroup)) {
          // 移动已有自选到目标分组（不存在则先加入自选）；未指定分组时按市场归入默认分组
          const entry = existing || (() => {
            const e = { source: it.source, symbol: it.symbol };
            if (it.name) e.name = it.name;
            workspace.watch.push(e);
            return e;
          })();
          const target = explicitGroup || ensureGroup(groupTitles[marketGroups[entry.source]] || '');
          if (target) {
            if (act.op === 'move') removeFavoriteMemberships(entry);
            if (!target.members.includes(assetKey(entry))) target.members.push(assetKey(entry));
          }
        } else if (act.op === 'add' && !existing) {
          const entry = { source: it.source, symbol: it.symbol };
          if (it.name) entry.name = it.name;
          workspace.watch.push(entry);
          // 指定分组则归入目标分组；未指定时传 'all' 让其按标的所属市场自动归组（而非塞进当前选中 tab）
          assignNewFavorite(entry, explicitGroup ? explicitGroup.id : 'all');
        }
      }
      saveWorkspace(); renderWatch(); refreshWatchQuotes(); scheduleMenuBarSync(true);
      notify('✦ ' + (act.summary || '已更新自选列表'));
      const changes = prevWatch.map(c => ({ ...c, after: aiWatchState(c.key).signature }))
        .filter(c => c.signature !== c.after);
      const newGroups = new Map(workspace.watchGroups.filter(g => !prevGroups.has(g.id)).map(g => [g.id, g.name]));
      if (changes.length) aiActionUndoMap.set(id, () => undoAIWatchChanges(changes, newGroups));
      return { ok: true, canUndo: changes.length > 0 };
    }

    if (act.type === 'open_charts') {
      const items = Array.isArray(act.items) ? act.items : [];
      if (!items.length) return { ok: false, error: '无标的' };
      if (typeof isMarketHubOpen === 'function' && isMarketHubOpen()) closeMarketHub(false);
      if (act.mode === 'single' || items.length === 1) {
        const it = items[0];
        ensureSingleChartView(it.source, it.symbol, it.period);
      } else if (act.mode === 'tabs') {
        ensureTabs();
        let lastTabId = workspace.activeTabId;
        for (const it of items) {
          const useSrc = it.source;
          const usePer = periodAllowed(useSrc, it.period, it.symbol) ? it.period : '1d';
          const nt = {
            id: 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            layout: '1', activePane: 0, maximized: false,
            panes: defaultPanesForTab(useSrc, it.symbol, usePer),
          };
          workspace.tabs.push(nt);
          lastTabId = nt.id;
        }
        workspace.activeTabId = lastTabId;
        saveWorkspace();
        activateCurrentTab();
      } else {
        const tab = getActiveTab();
        tab.layout = items.length <= 2 ? '2h' : '4';
        tab.maximized = false;
        tab.activePane = 0;
        const count = paneCountForLayout(tab.layout);
        while (tab.panes.length < count) tab.panes.push({ source: 'binance', symbol: 'BTC/USDT', period: '1d' });
        items.slice(0, count).forEach((it, idx) => {
          const useSrc = it.source;
          const usePer = periodAllowed(useSrc, it.period, it.symbol) ? it.period : '1d';
          tab.panes[idx] = { source: useSrc, symbol: it.symbol, period: usePer };
        });
        saveWorkspace();
        activateCurrentTab();
      }
      notify('✦ ' + (act.summary || '已打开图表'));
      return { ok: true, canUndo: false };
    }

    if (act.type === 'manage_indicator') {
      const name = String(act.name || '').toUpperCase();
      const prevSpec = workspace.indicators[name] ? structuredClone(workspace.indicators[name]) : null;
      const prevPref = structuredClone(workspace.indicatorPrefs?.[name] || null);
      if (act.op === 'remove') {
        removeIndicatorByName(name);
      } else if (act.op === 'toggle') {
        if (workspace.indicators[name]) toggleIndicatorVisibility(name);
      } else {
        const pref = workspace.indicatorPrefs?.[name];
        const placement = act.placement || prevSpec?.placement || pref?.placement || (['MA','EMA','SMA','BOLL','SAR','BBI','AVP'].includes(name) ? 'main' : 'sub');
        const params = Array.isArray(act.params) && act.params.length ? act.params : (prevSpec?.params || (Array.isArray(pref?.params) ? [...pref.params] : null));
        if (workspace.indicators[name]) chart?.removeIndicator({ id: 'local_' + name });
        workspace.indicators[name] = { placement, params, visible: true };
        const colors=prevSpec?prevSpec.colors:pref?.colors;
        if(colors)workspace.indicators[name].colors={...colors};
        copyIndicatorVisibility(name,prevSpec||pref,workspace.indicators[name]);
        saveIndicatorPref(name, workspace.indicators[name]);
        if (chart && klinecharts.getSupportedIndicators().includes(name)) addIndicator(name);
        saveWorkspace(); renderIndicatorBar(); syncToolBadges();
      }
      notify('✦ ' + (act.summary || ('已调整指标 ' + name)));
      const signature = () => JSON.stringify([workspace.indicators[name], workspace.indicatorPrefs?.[name]]);
      const after = signature();
      aiActionUndoMap.set(id, () => {
        if (signature() !== after) return false;
        chart?.removeIndicator({ id: 'local_' + name });
        if (prevPref) (workspace.indicatorPrefs ||= {})[name] = prevPref;
        else if (workspace.indicatorPrefs) delete workspace.indicatorPrefs[name];
        if (prevSpec) {
          workspace.indicators[name] = prevSpec;
          if (chart && prevSpec.visible !== false) addIndicator(name);
        } else {
          delete workspace.indicators[name];
        }
        saveWorkspace(); renderIndicatorBar(); syncToolBadges();
      });
      return { ok: true, canUndo: true };
    }

    return { ok: false, error: '未知动作类型' };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
};

window.undoKlyncAIAction = id => {
  const fn = aiActionUndoMap.get(id);
  if (!fn) return false;
  if (fn() === false) {
    notify('该项已发生变化，未撤销，以保留后续编辑。');
    return false;
  }
  aiActionUndoMap.delete(id);
  notify('已撤销 AI 执行的操作');
  return true;
};
