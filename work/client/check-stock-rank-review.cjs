// Deterministic picker behavior. No network, saved preferences, or real quotes.
'use strict';
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:ev,pause,errors,bars}=require('./review-test-dom.cjs');
const requests=[];
let resolvePending,mode='ok';
const cn={source:'ashare',symbol:'601398',name:'工商银行',exchange:'上交所'};
const hk={source:'hkstock',symbol:'00005',name:'汇丰控股',exchange:'港交所'};
const result=items=>({items,provider:'离线测试',stale:true,fetchedAt:Date.now()-360000});
w.webkit={messageHandlers:{
  marketBars:{postMessage:async()=>({bars:structuredClone(bars),label:'offline',more:false})},
  workspace:{postMessage:async r=>{
    const p=r.payload;
    if(r.action!=='backend')return true;
    if(p.op==='stock_ranking'){
      requests.push(p);
      if(mode==='slow')return new Promise(resolve=>{resolvePending=resolve;});
      if(mode==='failed')return {error:'offline'};
      return result(p.market==='ashare'?[cn,{...cn,symbol:'601939',name:'建设银行'}]:
        [hk,{...hk,symbol:'00700',name:'腾讯控股'}]);
    }
    if(p.op==='search_symbols'&&p.q==='汇丰')return result([hk]);
    return {};
  }}
}};
const rows=()=>[...d.querySelectorAll('.search-row')];
const names=()=>rows().map(el=>el.querySelector('.search-item-sym').textContent);
const codes=()=>rows().map(el=>el.querySelector('.search-item-meta')?.textContent);
const input=()=>d.querySelector('#panel-body input[type=search]');
function type(q){input().value=q;input().dispatchEvent(new w.Event('input',{bubbles:true}));}
function key(key){input().dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));}
function tab(label){[...d.querySelectorAll('.search-tab')].find(el=>el.textContent===label).click();}
(async()=>{
  ev(read('../market/vendor/klinecharts.min.js'));
  for(const file of ['watch-groups','features','paper-layout','paper','app']){
    ev(read('ui/'+file+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  }
  ev("workspace=structuredClone(defaults);loadWatchGroups();ensureTabs();installControls();"+
     "markets.hkstock=sourceTemplates.hkstock;$('source').append(new Option('港股','hkstock'));"+
     "markets.ashare.tickers=['002475','600519'];workspace.watch.push({source:'ashare',symbol:'601939',name:'建设银行'});"+
     "switchTo({source:'ashare',symbol:'SH000001'});");
  await pause(80);
  ev('openSymbolSearch()');
  assert.doesNotMatch($('panel-body').textContent,/立讯精密|002475/);
  tab('A 股');await pause(10);
  assert.deepEqual(Object.keys(requests[0]).sort(),['market','op']);
  assert.deepEqual(codes(),['601398','601939']);
  assert.deepEqual(names(),['工商银行','建设银行']);
  assert(rows()[1].querySelector('.is-fav'));
  assert.match($('panel-body').textContent,/总市值降序.*离线测试.*缓存/);
  assert(!d.querySelector('.search-row.is-selected'));
  key('Enter');assert($('panel').open);
  type('002475');assert.deepEqual(names(),['立讯精密']);
  type('立讯精密');assert.deepEqual(codes(),['002475']);
  mode='slow';type('');type('600519');resolvePending(result([cn]));await pause(10);
  assert.deepEqual(codes(),['600519']);
  type('');const late=resolvePending;
  mode='ok';tab('港股');await pause(20);late(result([cn]));await pause(10);
  assert.deepEqual(names(),['汇丰控股','腾讯控股']);
  assert.deepEqual(codes(),['00005','00700']);
  assert(!d.querySelector('.search-row.is-selected'));
  rows()[1].querySelector('.search-item-star').click();
  assert.deepEqual(codes(),['00005','00700']);
  assert(ev("isFavorite({source:'hkstock',symbol:'00700'})"));
  type('汇丰');await pause(170);
  assert.equal(names()[0],'汇丰控股');assert.equal(codes()[0],'00005');
  mode='failed';type('');await pause(10);
  assert.equal(rows().length,0);
  assert.match($('panel-body').textContent,/暂不可用/);
  type('00700');assert.equal(names()[0],'腾讯控股');
  type('');await pause(10);mode='ok';d.querySelector('.search-retry').click();await pause(10);
  key('ArrowDown');key('Enter');await pause(90);
  assert.equal(ev('view.symbol'),'00005');assert.equal(ev('view.source'),'hkstock');
  assert.equal($('title').textContent,'汇丰控股 00005');
  assert.equal(ev("formatAssetLabel('alpaca','AAPL')"),'AAPL');
  mode='slow';ev("openSymbolSearch('hkstock',x=>x.source==='hkstock');closePanel();openSymbolSearch()");
  resolvePending(result([hk]));await pause(20);
  assert(!d.querySelector('.search-rank-header'));
  assert.deepEqual(errors,[]);
  console.log('PASS A/HK market cap, no default choice, explicit search, names, watchlist, retry and late responses');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
