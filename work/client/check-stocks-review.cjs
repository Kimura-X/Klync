// Offline UI replay of the index and missing-key screenshots. Fake credentials never leave this DOM.
'use strict';
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:ev,pause,errors,bars}=require('./review-test-dom.cjs');
let phase='regular',fail='',saved=0;
const queries=[],ledgerOps=[];
w.webkit={messageHandlers:{
  marketBars:{postMessage:async q=>{
    queries.push(q);
    if(fail)return {error:fail};
    return {bars:structuredClone(bars),label:'offline',more:false};
  }},
  workspace:{postMessage:async r=>{
    if(r.action!=='backend')return true;
    const p=r.payload;
    if(p.op==='stock_ranking')return {provider:'测试',fetchedAt:Date.now(),
      items:[{source:'ashare',symbol:'600519',name:'贵州茅台',exchange:'上交所'}]};
    if(p.op==='save_sources'){
      assert.equal(p.alpacaSecretKey,'offline-test');
      saved++;fail='';
      return {ok:true,alpaca:{configured:true}};
    }
    if(p.op.startsWith('paper_'))ledgerOps.push(p);
    if(p.op==='paper_snapshot'){
      const regular=phase==='regular';
      const session={phase,label:regular?'连续竞价':'开盘竞价 · 不可撤单',known:true,start:Date.now()-40000,
        nextAt:Date.now()+60000,canLimit:true,canMarket:regular,canCancel:regular};
      return {ccy:p.ccy,session,cash:'100000',available:'100000',start:'100000',feeRate:'0.001',revision:0,
        trades:[],history:[],pending:[],positions:[],frozen:'0',realized:'0',fees:'0',pageSize:20,offset:0};
    }
    if(p.op==='paper_preview')return {expires:Date.now()+15000,delta:'-10010',fee:'10'};
    return {};
  }}
}};
const click=id=>{assert($(id)&&!$(id).disabled,id);$(id).click();};
const input=(id,value)=>{$(id).value=value;$(id).oninput();};
const load=async(source,symbol)=>{
  ev('barCache.clear();switchTo('+JSON.stringify({source,symbol})+')');await pause(90);
};
(async()=>{
  ev(read('../market/vendor/klinecharts.min.js'));
  for(const file of ['watch-groups','features','paper-margin','paper-layout','paper','app']){
    ev(read('ui/'+file+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  }
  ev('workspace=structuredClone(defaults);loadWatchGroups();ensureTabs();installControls();');
  await load('ashare','SH000001');
  click('paper-btn');await pause(10);
  assert.equal($('paper-currency').value,'CNY');
  assert.match($('paper-trade').textContent,/上证指数仅供看盘/);
  assert(!$('paper-buy'));click('paper-select');await pause(10);
  assert.equal(d.querySelector('.search-tab[aria-pressed=true]').textContent,'A 股');
  assert.doesNotMatch($('panel-body').textContent,/SH000001/);
  assert.match($('panel-body').textContent,/600519/);
  ev('closePanel()');
  await load('ashare','SH600519');assert.equal(ev('view.symbol'),'600519');
  ev('applyLiveTick(currentKey(),view,100,null,null,false,"",{exchangeAt:Date.now(),printType:"trade",lower:"90",upper:"110"})');
  input('paper-buy-qty','101');assert($('paper-buy').disabled);
  input('paper-buy-amount','25000');assert.equal($('paper-buy-qty').value,'200');
  click('paper-buy-pct-100');assert.equal($('paper-buy-qty').value,'900');
  input('paper-buy-price','111');assert($('paper-buy').disabled);
  input('paper-buy-price','99.99');click('paper-buy');await pause(10);
  assert.equal(ledgerOps.at(-1).printType,'trade');
  assert(ledgerOps.at(-1).exchangeAt>0);click('paper-cancel');
  phase='locked';await load('ashare','000001');
  assert($('paper-buy-kind').options[1].disabled&&$('paper-sell-kind').options[1].disabled);
  assert(!$('paper-margin')&&!$('paper-contract'),'cash only for A-shares');
  ev('paperDesk.tick(currentKey(),10,Date.now(),{exchangeAt:Date.now(),printType:"indicative"})');
  input('paper-buy-qty','100');assert(!$('paper-buy').disabled);
  phase='regular';fail='请先配置 Alpaca 模拟账户的行情密钥';
  await load('alpaca','AAPL');
  assert(!$('chart-configure').hidden);assert(!$('chart-error').hidden);
  assert($('paper-configure'));assert(!$('paper-buy'));
  assert.equal($('chart').inert,true);
  assert(!$('chart').contains($('chart-configure')));
  assert($('chart-configure').classList.contains('primary'));
  assert(!$('chart-retry').classList.contains('primary'));
  click('chart-configure');await pause(10);
  assert($('panel').open);assert.equal($('alpaca-secret').type,'password');
  $('alpaca-key-id').value='demo';click('alpaca-key-save');assert.equal(saved,0);
  $('alpaca-secret').value='offline-test';click('alpaca-key-save');await pause(120);
  assert.equal(saved,1);assert(!$('panel').open);assert($('chart-error').hidden);
  assert.equal($('chart').inert,false);
  assert.equal(queries.at(-1).symbol,'AAPL');assert.equal(ev('view.period'),'1d');
  assert(!ev('JSON.stringify(workspace)').includes('offline-test'));
  assert(!JSON.stringify(ledgerOps).includes('offline-test'));
  assert($('paper-margin')&&!$('paper-contract'));
  click('paper-margin');await pause(12);
  ev('paperDesk.tick(currentKey(),100,Date.now(),{exchangeAt:Date.now(),printType:"trade"})');
  $('paper-sell-kind').value='market';$('paper-sell-kind').onchange();input('paper-sell-qty','1');
  assert.match($('paper-sell').textContent,/卖出开空/);
  click('paper-sell');click('paper-confirm');
  assert.equal(ev('workspace.paperMargin["margin-USD"].positions[0].symbol'),'AAPL');
  assert(!$('paper-contract'));
  click('paper-spot');await pause(10);
  fail='请求超时';await load('alpaca','NVDA');
  assert($('chart-configure').hidden);assert(!$('chart-error').hidden);
  assert.equal($('chart-retry').textContent,'重新加载');
  assert.equal($('chart').inert,true);
  assert($('chart-retry').classList.contains('primary'));
  fail='';click('chart-retry');
  assert.equal($('chart').inert,true);
  await pause(90);
  assert($('chart-error').hidden && $('chart-loading').hidden);
  assert.equal($('chart').inert,false);
  // A failed grid pane cannot intercept clicks intended for its setup action.
  fail='请先配置 Alpaca 模拟账户的行情密钥';
  ev("barCache.clear();setTabLayout('2h')");await pause(90);
  const gridSetup=d.querySelector('.pane-status button.primary');
  assert(gridSetup);
  const stage=gridSetup.closest('.pane-cell').querySelector('.pane-stage');
  assert(stage.inert && !stage.contains(gridSetup));
  gridSetup.click();await pause(10);assert($('panel').open);
  ev("closePanel()");fail='';
  ev("renderMultiGrid()");await pause(90);
  assert([...d.querySelectorAll('.pane-stage')].every(stage=>!stage.inert));
  assert.deepEqual(errors,[]);
  console.log('PASS stock selection, sizing, session controls, quote timestamps and Alpaca key shortcut');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
