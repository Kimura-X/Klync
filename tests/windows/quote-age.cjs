'use strict';
const assert=require('node:assert/strict');

// A real isolated ledger has two open ETH limits (1 and 2). Control the response,
// not timers or the ledger clock. Only the late price would cross the second one.
module.exports=async function({w,run,deliver,sent},waitFor){
  const key='binance:ETH/USDT';
  const snapshot=()=>run("backendCall({op:'paper_snapshot',ccy:'USDT'})");
  const before=await snapshot();
  assert.equal(before.pending.length,2);
  const matches=()=>sent.filter(x=>x.body.payload?.op==='paper_match').length;
  const prior=matches();
  await waitFor(()=>!run('liveBatchBusy')&&run('paperDesk.symbols().length'),'initial batch');
  const original=w.chrome.webview.postMessage, clock=w.Date.now;
  const catalog=run('Object.entries(markets).map(([id,m])=>({...m,id,group:marketGroups[id]}))');
  let time=clock()-16000, held, intercept=false;
  const observed=[];
  w.Date.now=()=>time;
  w.chrome.webview.postMessage=msg=>{
    if(intercept && msg.body.payload?.op==='batch_quotes'){
      held=msg.id;
      intercept=false;
    }else original(msg);
  };
  const check=run('checkPriceAlerts');
  // The chart also replays its independent synthetic 102 close on resume.
  const extra=w.hubExtraAssets;
  const stock={source:'alpaca',symbol:'MSFT'}, us='alpaca:MSFT';
  const oldUS=run("quoteBook.get('alpaca:MSFT')");
  w.recordPrice=(a,p)=>{if(p!==102 && [key,us].includes(a.source+':'+a.symbol))observed.push(p);};
  run('checkPriceAlerts=window.recordPrice');
  async function batch(row,change=()=>{},target=key){
    intercept=true;
    const pending=run('pollLiveBatchQuotes(true)');
    assert.equal(intercept,false,'requested batch');
    const id=held;
    change();
    deliver({id,result:{ts:time,quotes:{[target]:{price:1.5,...row}}}});
    await pending;
  }
  try{
    await batch({observedAt:time},()=>{time+=16000});
    await batch({});
    await batch({observedAt:time,exchangeAt:time-16000});
    w.hubExtraAssets=()=>[stock];
    await batch({observedAt:time,exchangeAt:time-60000,printType:'indicative',session:'盘前',provider:'新浪美股'},undefined,us);
    w.hubExtraAssets=extra;
    assert.equal(run("quoteBook.get('alpaca:MSFT').provider"),'新浪美股','delayed snapshot remains visible');
    assert.equal(run("quoteBook.get('alpaca:MSFT').exchangeAt"),time-60000);
    assert.deepEqual(observed,[],'delayed premarket snapshot cannot trigger alerts');
    assert.equal(matches(),prior,'delayed premarket snapshot cannot reach paper matching');
    await batch({observedAt:time+1000});
    time+=2000;
    await batch({observedAt:time},()=>deliver({lifecycle:'resume'}));
    await waitFor(()=>!run('liveBatchBusy'),'resume batch');
    w.testCatalog=catalog;
    await batch({observedAt:time},()=>run("applySourceCatalog(testCatalog.map(m=>m.id==='binance'?{...m,enabled:false}:m));applySourceCatalog(testCatalog)"));
    await waitFor(()=>!run('liveBatchBusy')&&run('toolsReady && view.latest'),'reactivated source');
    await batch({observedAt:time},()=>run("applySourceCatalog(testCatalog.map(m=>m.id==='binance'?{...m,kind:'okx'}:m));applySourceCatalog(testCatalog)"));
    assert.deepEqual(observed,[],'stale, undated, future, pre-resume and obsolete configuration');
    await batch({observedAt:time},()=>run('applyLiveTick(currentKey(),view,103,null,null,true)'));
    assert.deepEqual(observed,[103],'same-millisecond websocket wins');
    time+=1000;
    await batch({price:104,observedAt:time},()=>{time+=200});
    assert.equal(run('quoteBook.get(currentKey()).liveAt'),time-200);
    assert.deepEqual(observed,[103,104],'first current batch processed once');
    assert.equal(matches(),prior);
    const after=await snapshot();
    for(const field of ['cash','revision','pending','positions','trades'])assert.deepEqual(after[field],before[field]);
  }finally{
    w.hubExtraAssets=extra;
    if(oldUS)run('quoteBook').set(us,oldUS);else run('quoteBook').delete(us);
    w.Date.now=clock;
    w.chrome.webview.postMessage=original;
    w.recordPrice=check;
    run('checkPriceAlerts=window.recordPrice;paperDesk.clearQuotes?.()');
    delete w.recordPrice;
    delete w.testCatalog;
  }
  console.log('PASS delayed quote, missing time, source replacement, resume, newer push and unchanged wide-ID limits');
};
