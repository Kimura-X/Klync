// Exercise the Mac bridge with controlled batch delivery and no real services.
'use strict';
const assert=require('node:assert/strict');
const {read,w,evaluate:run,pause,errors}=require('./review-test-dom.cjs');
let now=1800000000000;
w.Date.now=()=>now;
const key='binance:ETH/USDT',requests=[],ticks=[],alerts=[];
let responseKey=key,menu;
w.webkit={messageHandlers:{workspace:{postMessage:async ({action,payload})=>{
  if(action==='menubar_sync')menu=payload;
  if(action!=='backend')return true;
  if(payload.op==='batch_quotes')return new Promise(resolve=>requests.push(row=>{
    resolve({ts:now,quotes:{[responseKey]:{price:89,...row}}});
  }));
  if(payload.op==='push_dingtalk'){alerts.push(payload);return {skipped:true};}
  return {};
}}}};
function poll(){
  const done=run('pollLiveBatchQuotes(true)');
  assert.equal(requests.length,1,'one request started');
  const deliver=requests.shift();
  return async row=>{deliver(row);await done;};
}

(async()=>{
  for(const name of ['watch-groups','features','app'])
    run(read('ui/'+name+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  w.paperDesk={symbols:()=>[],tick:(_,price,at)=>ticks.push([price,at]),clearQuotes(){}};
  run(`workspace=structuredClone(defaults);
    const eth={source:'binance',symbol:'ETH/USDT'};
    workspace.watch=[eth];loadWatchGroups();ensureTabs();
    workspace.alerts=[{...eth,id:'fixture',cond:'below',price:90}];
    quoteBook.set(assetKey(eth),{price:100});
    const catalog=Object.entries(markets).map(([id,m])=>({...m,id,group:marketGroups[id]}));
    playAlertTone=()=>{}`);
  const first=poll(),start=now;
  now+=16000;
  await first({observedAt:start});
  await poll()({});
  await poll()({observedAt:now+1});
  await poll()({observedAt:now,exchangeAt:start});
  responseKey='alpaca:MSFT';
  run("const msft={source:'alpaca',symbol:'MSFT'};workspace.watch.push(msft);workspace.alerts.push({...msft,id:'us',price:90,cond:'below'});quoteBook.set('alpaca:MSFT',{price:100})");
  await poll()({observedAt:now,exchangeAt:now-60000,printType:'indicative',session:'盘前',provider:'新浪美股'});
  assert.equal(run("quoteBook.get('alpaca:MSFT').price"),89);
  assert.equal(run("quoteBook.get('alpaca:MSFT').exchangeAt"),now-60000);
  assert.equal(alerts.length,0);
  assert.equal(run('workspace.alerts.length'),2);
  assert.deepEqual(ticks,[]);
  run("syncMenuBarNow()");
  const item=menu.items.find(i=>i.key===responseKey);
  assert.equal(item.venue,'新浪美股');
  assert.equal(item.quoteAt,now-60000);
  assert.equal(item.displayOnly,true);
  await poll()({observedAt:now,exchangeAt:null,printType:'trade',provider:'新浪美股',price:88});
  assert.deepEqual(ticks,[]);
  // A delayed quote below 90 must not consume the crossing on the first fresh print.
  await poll()({observedAt:now,exchangeAt:now,printType:'trade',provider:'Alpaca SIP',price:87});
  await pause(5);
  assert.deepEqual(ticks.splice(0),[[87,now]]);
  assert.equal(alerts.splice(0).length,1);
  assert.equal(run("workspace.alerts.map(a=>a.id).join()"),'fixture');
  run("workspace.watch.pop()");
  responseKey=key;
  assert.deepEqual(ticks,[],'late, missing, future or expired source times cannot reach the book');
  const obsolete=poll();
  run("applySourceCatalog(catalog.map(m=>m.id==='binance'?{...m,enabled:false}:m));applySourceCatalog(catalog)");
  await obsolete({observedAt:now});
  const sleeping=poll();
  w.dispatchEvent(new w.Event('klync-sleep'));
  await run('pollLiveBatchQuotes(true)');
  assert.equal(requests.length,0);
  w.dispatchEvent(new w.Event('klync-wake'));
  assert.equal(requests.length,1,'wake schedules a new request');
  await sleeping({observedAt:now});
  assert.ok(run('!!liveBatchBusy'),'obsolete completion must not release the new request');
  requests.shift()({price:101,observedAt:now});
  await pause(5);
  assert.deepEqual(ticks,[[101,now]]);
  const competing=poll();
  run('applyLiveTick(assetKey(eth),eth,102,null,null,true)');
  await competing({observedAt:now});
  assert.deepEqual(ticks,[[101,now],[102,now]],'same-ms push wins');
  assert.equal(alerts.length,0);
  assert.equal(run('workspace.alerts.length'),1);
  now+=1000;
  const fresh=poll(),observedAt=now;
  now+=125;
  await fresh({observedAt,exchangeAt:observedAt-10});
  await pause(5);
  assert.deepEqual(ticks.at(-1),[89,observedAt-10]);
  assert.equal(alerts.length,1);
  assert.equal(run('workspace.alerts.length'),0);
  assert.deepEqual(errors,[]);
  console.log('PASS Mac delayed prices, same-ID source changes, sleep/wake, newer push and one valid alert');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>w.close());
