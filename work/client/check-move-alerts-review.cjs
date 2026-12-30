// Synthetic live events only. No account, live quotes or notification destinations.
'use strict';
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:run,pause,errors,bars}=require('./review-test-dom.cjs');
const sent=[],sockets=[],native=[],requests=[];
let granted=false,monitoring=false;
let now=Date.UTC(2026,10,12,8),saved;
w.Date.now=()=>now;
w.WebSocket=class{
  constructor(url){this.url=url;sockets.push(this);}
  close(){this.closed=true;}
  send(){}
};
w.webkit={messageHandlers:{
  workspace:{postMessage:async({action,payload:p,value,text,enabled})=>{
    if(action==='save')saved=structuredClone(value);
    if(action==='price_alert')native.push(text);
    if(action==='menubar_sync')monitoring=p.monitorAlerts;
    if(action==='alert_notifications'){
      if(enabled!==undefined)requests.push(enabled);
      return !!enabled&&granted;
    }
    if(p?.op==='push_dingtalk'){sent.push(p);return {skipped:true};}
    return {};
  }},
  marketBars:{postMessage:async()=>({bars:structuredClone(bars),more:false})}
}};
const click=title=>{
  const b=[...d.querySelectorAll('.alerts-browser button')].find(b=>b.textContent===title);
  assert.ok(b,title);b.click();
};
const type=(id,value)=>{
  const input=$(id);input.value=value;
  input.dispatchEvent(new w.Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));
};
const tab=id=>d.querySelector('.alerts-browser [data-id='+id+']').click();
const sample=(p,seconds=1,extra='')=>{
  now+=seconds*1000;
  run('applyLiveTick(currentKey(),view,'+p+',null,null,false,"",{},Date.now()'+extra+')');
};
(async()=>{
  for(const file of ['../market/vendor/klinecharts.min.js','ui/watch-groups.js','ui/features.js','ui/move-alerts.js','ui/app.js'])run(read(file));
  await pause(90);
  run('workspace.alerts=[];workspace.alertHistory=[];playAlertTone=()=>{}');
  // Compare both sliding extrema against a straightforward scan. Include
  // long monotone runs, equal prices and window edges after queue compaction.
  for(const direction of ['both','up','down']){
    const rule={...w.moveAlerts.defaults,direction,source:'ashare',symbol:'600519'};
    let points=[];
    for(let i=0;i<2400;i++){
      const at=i*1000,price=i<800?100+i*0.002:100+Math.round(Math.sin(i/56)*50)/10;
      points=points.filter(p=>at-p.at<=300000);
      const high=Math.max(...points.map(p=>p.price)),low=Math.min(...points.map(p=>p.price));
      const up=direction!=='down'&&price>=low*1.03-1e-9;
      const down=direction!=='up'&&price<=high*0.97+1e-9;
      const hit=w.moveAlerts.step(rule,price,{at});
      assert.equal(!!hit,up||down,direction+' at '+i);
      if(hit){assert.equal(hit.from,up?low:high);points=[];}
      points.push({price,at});
    }
  }
  const stock={...w.moveAlerts.defaults,source:'ashare',symbol:'600519',vol:2};
  const print=(p,t,amount,day=1)=>w.moveAlerts.step(stock,p,{at:t*1000,amount,day});
  assert.equal(print(100,0,0),undefined);
  assert.equal(print(100,30,300),undefined);
  assert.equal(print(130,25,900),undefined,'out-of-order print');
  assert.equal(print(103,40,500).multiple,2);
  assert.equal(print(120,45,2000,2),undefined,'new session');
  assert.equal(print(120,75,2300,2),undefined);
  assert.equal(print(125,80,undefined,2),undefined,'missing turnover fails closed');
  assert.equal(print(130,85,2900,2),undefined);
  // Start at 10/s. Exclude the whole 10x move, including the intermediate
  // print, so a fresh 2x move qualifies in either direction without warmup.
  print(100,100,0,3);
  print(100,130,300,3);
  print(101,135,800,3);
  assert.equal(print(103,140,1300,3).multiple,10);
  assert.equal(print(106.09,150,1500,3)?.multiple,2,'consecutive rise at the threshold');
  assert.equal(print(102,160,1700,3)?.multiple,2,'immediate reversal');
  assert.equal(print(102,160,1700,3),undefined,'duplicate quote');
  // Ordinary trading still updates the reference to (300 + 600) / 60 = 15/s.
  print(102,190,2300,3);
  assert.equal(print(106,200,2590,3),undefined,'below the refreshed threshold');
  assert.equal(print(106,210,2900,3)?.multiple,2);
  assert.equal(print(110,220,50,3),undefined,'turnover counter reset');
  assert.equal(print(114,230,900,3),undefined,'warm up again after reset');

  // The start of a long move can outlive the five-minute baseline. Exercise
  // history compaction, rewind, and expiry after five fresh normal minutes.
  const longRule={...stock,length:10};
  const longPrint=(p,t,amount)=>w.moveAlerts.step(longRule,p,{at:t*1000,amount,day:1});
  for(let i=0;i<=2400;i++)longPrint(100,i,i*10);
  for(let i=1;i<600;i++)longPrint(101,2400+i,24000+i*50);
  assert.equal(longPrint(103,3000,54000)?.multiple,5);
  assert.equal(longPrint(106.09,3010,54200)?.multiple,2);
  longPrint(106.09,3310,60200);
  assert.equal(longPrint(110,3320,60600)?.multiple,2,'fresh 20/s baseline');
  const row=d.querySelector('.watch-more');
  row.click();
  [...$('ctx-menu').querySelectorAll('button')].find(b=>b.textContent==='添加监控警报').click();
  assert.equal($('alert-move').getAttribute('aria-pressed'),'true');
  run('closePanel()');
  $('alerts-btn').click();
  assert.equal($('alert-move').getAttribute('aria-pressed'),'true');
  assert.equal($('alert-options').hidden,true);
  assert.match($('alert-summary').textContent,/5 分钟内涨跌达到 3%.*持续提醒/);
  click('创建警报');
  assert.equal(monitoring,true);
  assert.equal(run('workspace.alerts[0].type'),'move');
  assert.equal(d.querySelectorAll('.alert-line').length,0);
  sample(100);
  run('checkPriceAlerts(view,200,100);applyLiveTick("okx:ETH/USDT",{source:"okx",symbol:"ETH/USDT"},1,null,null)');
  sample(200,1,',false');
  sample(102.99,298);
  assert.equal(sent.length,0);
  sample(103);sample(103);sample(104);
  assert.equal(sent.length,1);
  sample(106.09);sample(102.9073);
  assert.equal(sent.length,3);
  assert.match(sent[0].text,/快速拉升.*|异动通知/);
  assert.match(sent[2].text,/快速下跌/);
  assert.equal(run('workspace.alerts.length'),1);
  click('暂停');sample(150);
  assert.equal(monitoring,false);
  assert.equal(run('workspace.alerts[0].paused'),true);
  click('恢复');sample(200);sample(180,301);
  assert.equal(sent.length,3);
  sample(135);sample(135);
  assert.equal(sent.length,4,'large jump fires once');
  await pause(15);
  assert.equal(saved.alerts[0].type,'move');
  assert.doesNotMatch(JSON.stringify(saved.alerts),/samples|points|lows|highs/);
  tab('history');
  assert.match($('alert-receipts').textContent,/快速下跌.*-25\.00%/);
  assert.match($('alert-receipts').textContent,/钉钉未开启/);
  tab('active');click('编辑');
  $('alert-disclose').click();
  click('仅上涨');click('仅提醒一次');
  type('alert-unit','sec');type('alert-length',30);type('alert-percent',0);
  click('保存修改');assert.match(d.querySelector('.alert-editor .form-error').textContent,/0.01/);
  type('alert-percent',1.5);click('保存修改');
  sample(100);sample(96);sample(97.44,30);
  assert.equal(sent.length,5);
  assert.equal(run('workspace.alerts.length'),0);
  tab('create');$('alert-disclose').click();type('alert-vol',2);click('创建警报');
  const ws=sockets.findLast(s=>!s.closed&&s.url.endsWith('/ethusdt@kline_1d'));
  assert.ok(ws,'filtered rules subscribe to turnover even off chart');
  function day(price,q,seconds){
    now+=seconds*1000;
    ws.onmessage({data:JSON.stringify({k:{t:Date.UTC(2026,10,12),o:100,h:140,l:80,c:price,v:500,q}})});
  }
  day(100,100,0);day(100,400,30);day(103,500,10);
  assert.equal(sent.length,5,'normal turnover is filtered');
  day(104,1000,10);
  assert.equal(sent.length,6);
  assert.match(sent.at(-1).text,/成交额/);
  day(108,1200,10);
  assert.equal(sent.length,7,'new burst without cooldown');
  assert.match(sent.at(-1).text,/成交额 2\.00 倍/);
  assert.equal(run('workspace.alertHistory[0].multiple'),2);
  await pause(10);
  click('删除');assert.ok(ws.closed);
  $('alert-undo').querySelector('button').click();
  assert.equal(run('workspace.alerts.length'),1);
  tab('create');
  const chart=run('currentKey()');
  run('workspace.positions={"alpaca:TSLA":{qty:1}}');
  $('alert-disclose').click();type('alert-percent',4);
  $('alert-symbol').click();click('持仓');
  assert.match($('alert-picker').querySelector('.search-list').textContent,/TSLA/);
  click('自选');assert.ok($('alert-picker').querySelector('.search-row'));
  const search=$('alert-picker').querySelector('input');
  search.value='YWD';search.dispatchEvent(new w.Event('input'));
  search.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));
  assert.ok($('alert-picker'));
  search.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  assert.match($('alert-symbol').textContent,/NVDA/);
  assert.equal($('alert-percent').value,'4');
  assert.equal(run('currentKey()'),chart);
  assert.equal($('alert-vol').disabled,true);
  assert.ok(run("alertInitialsMatch('贵州茅台','gzmt')&&alertInitialsMatch('平安银行','payh')"));
  const fast=d.querySelector('.alert-recent button');
  assert.ok(fast);fast.click();
  assert.match($('alert-symbol').textContent,/ETH/);
  assert.equal($('alert-percent').value,'4');
  $('alert-symbol').dispatchEvent(new w.KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}));
  assert.equal(d.activeElement,$('alert-picker').querySelector('input'));
  click('返回');
  $('alert-defaults').click();type('alert-vol',2);
  click('创建警报');
  assert.match(d.querySelector('.form-error').textContent,/相同/);
  assert.equal(run('workspace.alerts.length'),1);
  assert.deepEqual(native,[]);assert.deepEqual(requests,[]);
  run("settingsPanel('chart')");
  const enable=$('mac-price-notifications');
  enable.click();await pause(5);
  assert.equal(enable.checked,false,'permission denial leaves notifications off');
  granted=true;enable.click();await pause(5);
  assert.equal(enable.checked,true);
  assert.deepEqual(requests,[true,true]);
  run('closePanel();workspace.appearance.privacyMode=true;openAlertsPanel()');
  click('创建警报');
  sample(100);sample(103);
  assert.equal(native.length,1);
  assert.doesNotMatch(native[0],/ETH|3%|103/);
  run('workspace.appearance.privacyMode=false');
  sample(106.09);
  assert.match(native[1],/ETH.*3\.00%/);
  w.dispatchEvent(new w.Event('klync-sleep'));
  sample(111);
  w.dispatchEvent(new w.Event('klync-wake'));
  sample(120);
  assert.equal(native.length,2,'wake does not replay a stale move');
  await pause(10);
  assert.deepEqual(errors,[]);
  console.log('PASS rolling alerts, thresholds, reversals, reset, expiry, filtering, streams, pause, edit, receipts and picker');
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>w.close());
