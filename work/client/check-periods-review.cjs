// Use the real chart engine with deterministic calendar-year and intraday candles.
'use strict';
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:ev,pause,errors}=require('./review-test-dom.cjs');
const requests=[];
const series=p=>Array.from({length: p==='12M'?12:60},(_,i)=>({
  timestamp:p==='12M'?Date.UTC(2015+i,0,1):Date.UTC(2026,9,1)+i*8*3600000,
  open:i+100,high:i+102,low:i+99,close:i+101,volume:i+5
}));
w.webkit={messageHandlers:{
  workspace:{postMessage:async()=>({})},
  marketBars:{postMessage:async r=>{
    requests.push(r);
    return {bars:r.before?[]:series(r.period),label:'offline',more:false};
  }}
}};
const more=()=>d.querySelector('#periods .period-more-btn').click();
const option=k=>d.querySelector('.pf-opt[data-period="'+k+'"]');
function filter(v){
  const field=d.querySelector('.pf-search');
  field.value=v;field.dispatchEvent(new w.Event('input',{bubbles:true}));
  return field;
}
(async()=>{
  ev(read('../market/vendor/klinecharts.min.js'));
  for(const file of ['watch-groups','features','app']){
    ev(read('ui/'+file+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  }
  ev("workspace=structuredClone(defaults);workspace.indicators.MA={placement:'main',params:[5]};loadWatchGroups();ensureTabs();installControls();switchTo({source:'binance',symbol:'ETH/USDT'});");
  await pause(100);
  for(const [key,query,span,type] of [['8h','8 小时',8,'hour'],['12M','年线',12,'month']]){
    more();
    assert(option('8h')&&option('12M'));
    filter(query);assert(option(key));assert.equal(d.querySelectorAll('.pf-opt').length,1);
    option(key).querySelector('.pf-star').click();
    assert(ev('workspace.favoritePeriods.includes('+JSON.stringify(key)+')'));
    const field=filter(key==='12M'?'12 个月':'8h');
    field.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    await pause(120);
    assert.equal(ev('view.period'),key);
    assert.equal(requests.at(-1).period,key);
    assert.equal(ev('getActiveTab().panes[0].period'),key);
    assert.equal(ev('chart.getPeriod().span'),span);
    assert.equal(ev('chart.getPeriod().type'),type);
    assert.equal(ev('chart.getDataList().length'),series(key).length);
    assert.equal(ev("chart.getIndicators({id:'local_MA'})[0].result.length"),series(key).length);
    assert.equal(ev("chart.getIndicators({id:'local_MA'})[0].result.at(-1).ma1"),98+series(key).length);
    if(key==='12M')assert(ev('chart.getBarSpace().bar>10'));
    assert.equal(d.querySelector('#periods button[aria-pressed=true]').textContent,key);
  }
  assert(ev("streamConfig({source:'binance',symbol:'BTC/USDT',period:'8h'}).url.endsWith('@kline_8h')"));
  for(const src of ['binance','okx','kraken']){
    assert.equal(ev("streamConfig({source:'"+src+"',symbol:'BTC/USD',period:'12M'})"),null);
    if(src!=='binance')assert.equal(ev("streamConfig({source:'"+src+"',symbol:'BTC/USD',period:'8h'})"),null);
  }
  ev("markets.metal=sourceTemplates.metal;markets.hkstock=sourceTemplates.hkstock;markets.crypto_index=sourceTemplates.crypto_index");
  for(const [src,symbol] of [['ashare','600000'],['hkstock','00700'],['metal','GOLD'],['crypto_index','STABLE.C']]){
    assert.equal(ev("periodAllowed('"+src+"','8h','"+symbol+"')"),false);
    assert.equal(ev("periodAllowed('"+src+"','12M','"+symbol+"')"),true);
  }
  ev("workspace.indicators.AVP=defaultIndicatorSpec('AVP');addIndicator('AVP')");
  await pause(80);
  assert(ev("chart.getIndicators({id:'local_AVP'})[0].result.every(row=>row.avp==null)"));
  ev("setTabLayout('2h')");await pause(150);
  assert(ev("multiGridInstances.every(p=>p.chart.getIndicators({id:'sub_AVP'})[0].result.every(row=>row.avp==null))"),
    'no grid AVP value without turnover');
  assert.equal(ev('multiGridInstances[0].chart.getPeriod().span'),12);
  assert.equal(ev('multiGridInstances[0].chart.getPeriod().type'),'month');
  // Simulate saved panes and custom source settings from the previous build.
  const from=requests.length;
  ev(`
    Object.assign(getActiveTab(),{activePane:0,panes:[
      {source:'kraken',symbol:'BTC/USD',period:'12M'},
      {source:'metal',symbol:'AU0',period:'8h'}
    ]});
    applySourceCatalog(Object.entries(sourceTemplates).map(([id,t])=>({
      ...t,id,periods:[...new Set([...t.periods,'8h','12M'])]
    })));
    activateCurrentTab();
  `);
  await pause(130);
  assert.equal(ev('multiGridInstances.map(i=>i.pane.period).join(",")'),'1d,1d');
  assert.equal(ev('view.period'),'1d');
  assert.equal(ev('multiGridInstances[1].chart.getPeriod().type'),'day');
  assert(!requests.slice(from).some(r=>['8h','12M'].includes(r.period)));
  for(const [source,symbol,hours,year] of [
    ['kraken','BTC/USD',true,false],['forex','USDCNY',false,true],['yahoo','AAPL',true,false],
    ['metal','AU0',false,true],['metal','XAGUSD',false,true],['metal','GC',true,true],
    ['crypto_index','BTC.D',false,false],['crypto_index','STABLE.D',false,false],
    ['crypto_index','STABLE.C',false,true],['custom_json','TEST',false,false],
    ['ashare','600000',false,true],['alpaca','AAPL',true,true],['okx','ETH/USDT',true,true]
  ]){
    ev(`$('source').value='${source}';$('symbol').value='${symbol}';drawNav();`);
    const top=[...d.querySelectorAll('#periods button')].map(el=>el.textContent);
    more();
    for(const [k,expected] of [['8h',hours],['12M',year]]){
      assert.equal(!!option(k),expected,source+' '+symbol+' '+k+' menu');
      if(!expected)assert(!d.querySelector('.pf-search').placeholder.includes(k));
      assert.equal(top.includes(k),expected,source+' '+symbol+' '+k+' favorites');
    }
    ev('closeFlyout()');
  }
  await w.loadMenuBarChart({source:'forex',symbol:'USDCNY',period:'8h',refresh:true});
  assert.equal(requests.at(-1).source,'forex');
  assert.notEqual(requests.at(-1).period,'8h');
  assert.deepEqual(errors,[]);
  console.log('PASS 8h/12M period search, pinning, candles, MA, AVP, WebSocket guards and grid');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
