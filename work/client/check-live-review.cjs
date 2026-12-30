// Run with Node + jsdom. Exercise real KLineChart subscriptions against offline quote fixtures.
const assert=require('node:assert/strict');
const {read,w,$,evaluate:e,pause,errors,bars}=require('./review-test-dom.cjs');
let offline=false, requests=0, saved, batch, delivery={error:'offline'};
const sent=[];
bars[79].close=93;
bars[80].close=94;
w.webkit={messageHandlers:{
  workspace:{postMessage:async r=>{
    if(r.action==='save')saved=structuredClone(r.value);
    if(r.action==='backend'){
      if(r.payload.op==='batch_quotes')batch=r.payload.items;
      if(r.payload.op==='push_dingtalk'){sent.push(r.payload);return delivery;}
    }
    return {};
  }},
  marketBars:{postMessage:async req=>{
    requests++;
    if(offline)return {error:'offline'};
    return {bars:structuredClone(req.refresh?bars.slice(-3):bars),label:req.source,more:false};
  }}
}};
async function run(){
  for(const name of ['../market/vendor/klinecharts.min.js','ui/watch-groups.js','ui/features.js','ui/move-alerts.js','ui/app.js'])e(read(name));
  await pause(65);
  e("switchTo({source:'ashare',symbol:'600519'})");
  await pause(45);
  const close=()=>e('chart.getDataList().at(-1).close');
  e('applyLiveTick(currentKey(),view,105,100,5)');
  assert.equal(close(),105);
  assert.equal(e('view.latest.close'),105);
  e("applyLiveTick(currentKey(),view,109,100,9,false,'',{session:'盘后'})");
  assert.equal(close(),105);
  assert.equal(Number($('price').textContent),109);
  e("applyLiveTick(currentKey(),view,105,100,5,false,'',{})");
  bars.push({...bars.at(-1),timestamp:bars.at(-1).timestamp+3600000,high:112,close:112});
  e('show()');await pause(50);
  assert.equal(close(),112);
  assert.equal(e('chart.getDataList().length'),181);
  assert.equal(e('getCachedBars(view.source,view.symbol,view.period).bars.length'),181);
  offline=true;
  e('show()');await pause(50);
  assert.equal(close(),112);
  assert.match($('status').textContent,/缓存.*重试/);
  assert.equal($('status').getAttribute('role'),'button');
  offline=false;const before=requests;
  bars.at(-1).close=111;
  $('status').click();await pause(45);
  assert(requests>before);
  assert.equal(close(),111);
  assert.equal($('status').getAttribute('role'),'status');
  e("setTabLayout('4')");await pause(65);
  e("applyLiveTick('ashare:600519',{source:'ashare',symbol:'600519'},117,100,17)");
  assert.equal(e('multiGridInstances[0].chart.getDataList().at(-1).close'),117);
  assert.equal(e('multiGridInstances[1].chart.getDataList().at(-1).close'),111);
  e("setTabLayout('1')");await pause(40);
  console.log('#02 #07 main, grid, extended session, cached update, retry passed');

  e("markets.metal={...sourceTemplates.metal,kind:'metal',periods:['1h','1d','1w','1M','3M']}");
  assert.equal(e("periodsForAsset('metal','XAGUSD').join(',')"),'1d,1w,1M,3M');
  assert.equal(e("periodAllowed('metal','1h','GC')"),true);
  e("switchTo({source:'binance',symbol:'ETH/USDT'})");await pause(50);
  e(`const eth={source:'binance',symbol:'ETH/USDT'}, us={source:'alpaca',symbol:'AAPL'};
     const newAlert=(id,a,price,cond='above')=>({id,...a,key:assetKey(a),price,cond});
     const tick=(a,price)=>applyLiveTick(assetKey(a),a,price,100,price-100);
     tick(eth,100);tick(us,100);
     workspace.alerts=[newAlert('ex',eth,120)];
     tick({...eth,source:'okx'},121);openAlertsPanel(undefined,null,'active')`);
  assert.equal(e('workspace.alerts.length'),1);
  assert.equal(sent.length,0);
  e('tick(eth,122);tick(eth,123)');await pause(20);
  assert.equal(sent.length,1);
  assert.equal(saved.alertHistory[0].delivery,'failed');
  assert.equal(saved.alerts.length,0);
  assert.match($('active-alerts').textContent,/暂无警报/);
  assert.equal($('alert-receipts'),null);
  e("document.querySelector('.alerts-browser [data-id=history]').click()");
  assert.match($('alert-receipts').textContent,/发送失败/);
  delivery={ok:false,skipped:true};
  e(`closePanel();workspace.alerts=[newAlert('us',us,105),newAlert('hist',eth,98,'below')];
     toggleReplayMode();startReplayAtIndex(79);stepReplayBar()`);
  assert.equal(e('view.latest.close'),94);
  e("openAlertsPanel(undefined,null,'create')");
  assert.equal($('alert-target').value,'123');
  assert.match($('panel-body').textContent,/回放数据不参与/);
  e('closePanel()');
  assert.equal(e('quoteBook.get(assetKey(eth)).price'),123);
  assert.equal(sent.length,1);
  e('tick(us,106);tick(us,107);tick(eth,124)');await pause(20);
  assert.equal(sent.length,2);
  assert.equal(saved.alertHistory[0].delivery,'skipped');
  assert.equal(close(),94);
  assert.equal(e('quoteBook.get(assetKey(eth)).price'),124);
  assert.equal(e('workspace.alerts[0].id'),'hist');
  delivery={ok:true};
  e('tick(eth,95)');await pause(20);
  assert.equal(saved.alertHistory[0].delivery,'sent');
  assert.equal(sent.length,3);
  assert.equal(close(),94);
  e('stopReplay(false)');await pause(50);
  console.log('#04 #09 #11–13 spot periods, venue isolation, replay and delivery receipts passed');

  await e(`workspace.watch=Array.from({length:81},(_,i)=>({source:'ashare',symbol:String(600001+i)}));
    workspace.alerts=[newAlert('late',{source:'ashare',symbol:'600888'},105)];
    workspace.positions={'alpaca:MSFT':{qty:1,cost:50}};pollLiveBatchQuotes(true)`);
  assert.equal(batch[0].symbol,'600888');
  assert(batch.some(a=>a.symbol==='600081'));
  assert(batch.some(a=>a.symbol==='MSFT'));
  e(`markets.yahoo={kind:'yahoo',periods:['1d']};
    const spx={source:'yahoo',symbol:'^GSPC'};
    workspace.alerts=[newAlert('index',spx,110)];openAlertsPanel(undefined,null,'active')`);
  offline=true;
  await e('pollBarAlerts()');
  assert.match($('active-alerts').textContent,/报价异常/);
  offline=false;
  await e('pollBarAlerts()');await pause(20);
  assert.equal(saved.alertHistory[0].symbol,'^GSPC');
  assert.equal(saved.alertHistory[0].price,111);
  assert.equal(saved.alerts.length,0);
  e("closePanel();quoteBook.delete('alpaca:MSFT');openPortfolioPanel()");
  assert.match($('panel-body').textContent,/只计入可计算的持仓/);
  assert.match($('panel-body').textContent,/市值 —/);
  assert.deepEqual(errors,[]);
  console.log('#10 priority polling, tail coverage, bar-only feeds and unlisted position passed');
}
run().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>w.close());
