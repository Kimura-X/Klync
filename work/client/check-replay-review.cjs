'use strict';
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:ev,pause,errors,bars}=require('./review-test-dom.cjs');
const calls=[],saves=[];
const example=structuredClone(bars);
example[6].open=96;example[6].low=93;example[6].close=102;
w.webkit={messageHandlers:{workspace:{postMessage:async r=>{
  if(r.action==='save'){saves.push(r.value);return true;}
  if(r.action==='backend'){
    calls.push(r.payload);
    return {ccy:'USDT',revision:1,positions:[],pending:[],trades:[],history:[],
      available:'50000',cash:'50000',feeRate:'0.001',fees:'0',realized:'0',
      statistics:{ccy:'USDT',fills:24,sells:12,wins:6,losses:6,realized:'-4.8',fees:'4.8',curve:['0','-4.8'],gain:'80',loss:'-84.8',best:'20',worst:'-30'}};
  }
}}}};
const click=id=>{assert($(id)&&!$(id).disabled,id);$(id).click();};
const input=(key,n)=>{const field=$('paper-'+key);field.value=n;field.oninput();};
const settle=async(side)=>{click('paper-'+side);await pause(3);click('paper-confirm');await pause(3);};
(async()=>{
  ev(read('../market/vendor/klinecharts.min.js'));
  for(const file of ['watch-groups','features','paper-practice','paper','app']){
    ev(read('ui/'+file+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  }
  ev('workspace=structuredClone(defaults);ensureTabs();view={source:"binance",symbol:"ETH/USDT",period:"1h",zone:"UTC",lastTime:0};chart=klinecharts.init($("chart"));chart.setSymbol({ticker:"ETH/USDT",pricePrecision:2,volumePrecision:2});chart.setPeriod({span:1,type:"hour"});toolsReady=true;');
  w.example=example;
  ev('replayState={picking:true,active:false,fullBars:example,speed:1};startReplayAtIndex(5)');
  await pause(20);click('replay-practice');await pause(20);
  const text=()=>$('paper-desk').textContent;
  assert.equal(ev('chart.getDataList().length'),6);
  assert.match(text(),/回放练习/);
  assert.equal($('paper-buy-price').value,'100');
  const utc=t=>new Date(t).toISOString().slice(11,16);
  assert($('paper-live').textContent.includes(utc(example[5].timestamp)),'practice price must use chart timezone');
  input('buy-qty','1');input('buy-price','95');
  await settle('buy');
  assert.match(text(),/已挂出/);
  ev('paperDesk.tick(currentKey(),20,Date.now())');
  assert.match(text(),/当前委托.*1/);
  click('paper-close');
  ev('stepReplayBar()');
  click('paper-btn');await pause(10);
  assert.equal(ev('chart.getDataList().length'),7);
  click('paper-positions');
  assert.match(text(),/95\.095/);
  click('paper-market');input('sell-qty','1');
  ev('toggleReplayPlay()');
  await settle('sell');
  assert(!ev('replayState.playing'));
  click('paper-stats');await pause(10);
  assert.match($('paper-report').textContent,/6\.803/);
  assert.match($('paper-report').textContent,/100%/);
  assert.match($('paper-report').textContent,/ETH\/USDT.*1h.*UTC/);
  assert($('paper-report').textContent.includes(utc(example[6].timestamp)));
  assert($('paper-report').querySelector('svg'));
  assert.equal(calls.length,0,'no live ledger requests during practice');
  ev('closePanel();stopReplay(true)');await pause(10);
  assert.equal(saves.at(-1).practiceHistory.length,1);
  assert.equal(saves.at(-1).practiceHistory[0].realized,'6.803');
  assert.equal(saves.at(-1).practiceHistory[0].zone,'UTC');
  ev('view.zone="Asia/Shanghai"');
  assert.equal(calls.length,1);
  assert.equal(calls[0].op,'paper_snapshot');
  click('paper-stats');await pause(12);
  assert(calls.at(-1).statistics);
  assert.match($('paper-report').textContent,/50%/);
  click('paper-report-past');assert.match($('paper-report').textContent,/6\.803/);
  assert($('paper-report').textContent.includes(utc(example[6].timestamp)));
  ev('closePanel();toolsReady=true;chart.setDataLoader({getBars({callback}){callback(example,false);}});chart.resetData();');
  await pause(20);
  click('paper-practice');
  assert(ev('replayState?.picking'));
  assert(!$('paper-buy')&&!$('paper-stats'),'no daily controls while choosing a replay start');
  assert.match(text(),/选择.*起点/);
  click('paper-practice');await pause(10);
  assert(!ev('replayState')&&$('paper-buy'));
  const count=calls.length;
  ev('view.symbol="BTC/ETH";replayState={picking:true,active:false,fullBars:example,speed:1};startReplayAtIndex(5)');
  assert(!$('paper-buy')&&!$('paper-stats'));
  assert.match(text(),/不支持回放练习/);
  assert.equal(calls.length,count);
  ev('view.symbol="ETH/USDT";stopReplay(true)');await pause(10);
  click('paper-stats');await pause(8);
  ev('window.togglePrivacyMode()');assert(!$('panel').open);
  assert.doesNotMatch(text(),/6\.803|50,000/);
  assert.deepEqual(errors,[]);
  console.log('PASS actual chart replay, practice while dock closed, market and limit fills, stats, history and live isolation');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
