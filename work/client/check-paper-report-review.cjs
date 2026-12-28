// Two documents, synthetic replay records and a memory-only workspace writer.
'use strict';
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {read,w,d,$,evaluate:ev,pause,errors,bars}=require('./review-test-dom.cjs');
const events=[],saved=[];
let fail=false,child;
const statistics={ccy:'USDT',fills:4,sells:2,wins:1,losses:1,gain:'15',loss:'-5',realized:'10',
  fees:'1',best:'15',worst:'-5',floating:'2',curve:['0','15','10']};
const sample={...statistics,source:'okx',symbol:'ETH/USDT',from:bars[0].timestamp,to:bars[3].timestamp,zone:'UTC',period:'1h'};
w.webkit={messageHandlers:{workspace:{postMessage:async r=>{
  if(r.action==='backend'){
    assert.equal(r.payload.op,'paper_snapshot');
    return {ccy:'USDT',cash:'1000',available:'1000',revision:1,feeRate:'0.001',positions:[],pending:[],
      trades:[],history:[],statistics};
  }
  if(r.action==='save'){
    if(fail)throw Error('disk full');
    saved.push(r.value);return true;
  }
  events.push(r.action);return true;
}}}};
w.open=()=>{
  child=new JSDOM('<!doctype html><body></body>',{pretendToBeVisual:true}).window;
  child.close=()=>{child.closed=true;};
  return child;
};
const click=(id,doc=d)=>{
  const b=doc.getElementById('paper-'+id);assert(b&&!b.disabled,id);b.click();
};
(async()=>{
  ev(read('../market/vendor/klinecharts.min.js'));
  for(const file of ['watch-groups','features','paper-practice','paper-margin','paper-layout','paper','app'])
    ev(read('ui/'+file+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  w.bars=bars;w.sample=sample;
  ev(`workspace=structuredClone(defaults);loadWatchGroups();ensureTabs();installControls();
    view={source:"okx",symbol:"ETH/USDT",period:"1h",zone:"UTC"};
    chart=klinecharts.init($("chart"));
    chart.setSymbol({ticker:"ETH/USDT",pricePrecision:2,volumePrecision:2});
    chart.setPeriod({span:1,type:"hour"});toolsReady=true;
    chart.setDataLoader({getBars({callback}){callback(window.bars,false);}});chart.resetData();
    workspace.practiceHistory=[{...window.sample,id:100},{...window.sample,id:101,mode:"contract"}];`);
  click('btn');await pause(25);click('layout-window');
  const mobile=child.document;
  const style=mobile.createElement('style');
  style.textContent=read('ui/paper.css');mobile.head.append(style);
  const shortcut=id=>{
    const {color,background}=child.getComputedStyle(mobile.getElementById('paper-'+id));
    return {color,background};
  };
  const idle=()=>assert.deepEqual(shortcut('practice'),shortcut('stats'),'idle replay should look like a regular shortcut');
  idle();
  click('practice',mobile);
  assert(ev('replayState.picking'));
  assert.equal(mobile.getElementById('paper-practice').textContent,'取消选点');
  assert.equal(events.at(-1),'paper_focus_main');
  assert.equal(d.activeElement,$('chart'));
  $('chart').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  await pause(8);
  assert(!ev('replayState'));
  assert.equal(events.at(-1),'paper_resume');
  idle();
  click('practice',mobile);ev('startReplayAtIndex(6)');
  assert.deepEqual(events.slice(-2),['paper_focus_main','paper_resume']);
  assert.notDeepEqual(shortcut('practice'),shortcut('stats'),'exit replay should remain distinct');
  assert(mobile.getElementById('paper-buy-qty')&&!child.closed);
  click('stats',mobile);
  assert.equal(events.at(-1),'paper_focus_main');
  assert(!$('paper-delete-run'));
  ev('closePanel()');$('panel').dispatchEvent(new w.Event('close'));
  assert.equal(events.at(-1),'paper_resume');
  ev('stopReplay(true)');await pause(10);
  idle();
  click('stats',mobile);await pause(6);
  assert($('paper-report').querySelector('.report-curve'));
  const graph=d.querySelector('.report-graph');
  graph.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));
  assert.equal(graph.getAttribute('aria-valuetext'),'+15.00 USDT');
  graph.dispatchEvent(new w.KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));
  assert.equal(graph.getAttribute('aria-valuetext'),'+10.00 USDT');
  assert(!$('paper-delete-run'),'daily trades cannot be deleted from statistics');
  click('report-past');
  const runs=()=>[...d.querySelectorAll('.report-run')];
  assert.equal(runs().length,2);
  const picker=$('paper-report-selector');
  picker.value='1';picker.dispatchEvent(new w.Event('change'));
  assert.equal(runs()[1].getAttribute('aria-pressed'),'true');
  assert.match(d.querySelector('.report-period').textContent,/合约/);
  const original=JSON.stringify(ev('workspace'));
  click('delete-run');click('delete-no');
  assert.equal(JSON.stringify(ev('workspace')),original);
  click('delete-run');
  $('paper-delete-no').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert($('panel').open&&!$('paper-delete-yes'));
  ev('saveBlocked=true');click('delete-run');click('delete-yes');await pause(6);
  assert.equal(JSON.stringify(ev('workspace')),original);
  ev('saveBlocked=false');
  fail=true;click('delete-run');click('delete-yes');await pause(6);
  assert.equal(JSON.stringify(ev('workspace')),original,'failed writes must restore the record');
  assert.match($('paper-report').textContent,/删除失败/);
  fail=false;click('delete-run');click('delete-yes');await pause(6);
  assert.deepEqual(Array.from(saved.at(-1).practiceHistory,v=>v.id),[100]);
  assert.equal(runs().length,1);
  const expected=JSON.parse(original);expected.practiceHistory.pop();
  assert.deepEqual(JSON.parse(JSON.stringify(ev('workspace'))),expected);
  click('delete-run');click('delete-yes');await pause(5);
  assert.equal(saved.at(-1).practiceHistory.length,0);
  assert(!$('paper-delete-run')&&$('paper-report').querySelector('.report-empty'));
  // A single session can contain spot, leveraged and futures records.
  ev(`workspace.practiceHistory=[{...sample,id:22},{...sample,id:'22-contract'},{...sample,id:'22-margin'},
      {...sample,id:23},{...sample,id:24},{...sample,id:25}];
    showPaperReport('USDT',{...sample,id:'22-contract'},null,22)`);
  click('report-past');
  assert.equal(runs().length,3,'do not expose sibling books of a live practice for deletion');
  click('delete-run');click('delete-yes');await pause(5);
  assert.deepEqual(Array.from(saved.at(-1).practiceHistory,v=>v.id),[22,'22-contract','22-margin',24,25]);
  assert.equal(runs()[0].getAttribute('aria-pressed'),'true','keep the adjacent record selected');
  assert.deepEqual(errors,[]);
  console.log('PASS companion focus, pick/cancel/resume, statistics, cancel/delete, failed save and live practice isolation');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
