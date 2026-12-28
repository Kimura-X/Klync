// Exercise both chart loaders against paged, memory-only candles.
'use strict';
const assert=require('node:assert/strict');
const {read,w,$,evaluate:run,pause,errors,bars}=require('./review-test-dom.cjs');
const page=n=>bars.map(b=>({...b,timestamp:b.timestamp-n*bars.length*3600000}));
const requests=[];
let release;
w.webkit={messageHandlers:{
  workspace:{postMessage:async()=>({})},
  marketBars:{postMessage:async req=>{
    if(!req.before)return {bars:page(0),more:true,label:'fixture'};
    requests.push(+req.before);
    const n=1+(bars[0].timestamp-Number(req.before))/(bars.length*3600000);
    if(n===2){
      await new Promise(resolve=>{release=resolve;});
      // A source may include the page boundary or newer candles. Never expose them.
      return {bars:[...page(n),page(1)[0],bars.at(-1)],more:false,label:'fixture'};
    }
    return {bars:page(n),more:n<2,label:'fixture'};
  }}
}};
const mouse=(type,x,y,detail=1)=>run('chart.getDom("candle_pane","main")').dispatchEvent(new w.MouseEvent(type,{
  view:w,bubbles:true,cancelable:true,button:0,buttons:type==='mousedown'||type==='mousemove'?1:0,clientX:x,clientY:y,detail
}));
function doubleClick(x,y){
  for(const count of [1,2])for(const type of ['mousedown','mouseup','click'])mouse(type,x,y,count);
  mouse('dblclick',x,y,2);
}
function drag(){
  mouse('mousedown',110,130);mouse('mousemove',280,130);
  mouse('mousemove',610,130);mouse('mouseup',610,130);
}
const data=()=>run('chart.getDataList()');
const main=()=>run('chart.getSize("candle_pane","main")');
const at=index=>{
  const {x,y}=run('chart.convertToPixel({dataIndex:'+index+',value:100})');
  return [main().left+x,main().top+y];
};
(async()=>{
  for(const file of ['../market/vendor/klinecharts.min.js','ui/watch-groups.js','ui/features.js','ui/app.js'])run(read(file));
  await pause(75);
  $('replay-btn').click();
  mouse('mousedown',450,130);mouse('mouseup',450,130);
  mouse('click',450,130);
  assert(run('replayState?.picking'),'clicking must leave the live loader in place');
  doubleClick(220,main().height+12); // indicator pane
  doubleClick(main().width-3,120); // future whitespace
  doubleClick(...at(bars.length-1)); // last candle has no next step
  assert(run('replayState?.picking'),'only historical bars on the main plot are selectable');
  $('chart').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert(!run('replayState')&&$('replay-bar').hidden);

  run('workspace.appearance.position="left";applyAppearance()');
  await pause(40);
  $('replay-btn').click();
  assert.match($('replay-bar').textContent,/双击/);
  const before=run('chart.getVisibleRange().from');
  drag();
  assert(run('chart.getVisibleRange().from')<before,'left drag pans the chart');
  mouse('dblclick',610,130,2);
  assert(run('replayState.picking'),'a double-click synthesized at the end of a drag must not select a bar');
  drag();drag();
  await pause(40);
  assert(run('replayState.picking'));
  assert.deepEqual(requests,[bars[0].timestamp]);
  assert.equal(data().length,360);
  assert(main().left>0);
  const chosen=page(1)[163];
  doubleClick(...at(163));
  assert(run('replayState.active'));
  assert.equal(data().at(-1).timestamp,chosen.timestamp,'use the newly loaded bar, accounting for the left price axis');
  assert.equal(run('view.latest.timestamp'),chosen.timestamp);
  assert.equal(run('replayState.fullBars.at(-1).timestamp'),bars.at(-1).timestamp);
  drag();drag();drag();
  await pause(20);
  assert.equal(requests[1],page(1)[0].timestamp,'older bars remain available in replay');
  run('stepReplayBar()');
  release();await pause(40);
  assert.equal(data()[0].timestamp,page(2)[0].timestamp);
  assert.equal(data().length,345,'only strictly earlier candles are added');
  assert.equal(data().at(-1).timestamp,page(1)[164].timestamp);
  assert.equal(run('view.latest.timestamp'),page(1)[164].timestamp);
  run('stepReplayBar()');
  assert.equal(data().at(-1).timestamp,page(1)[165].timestamp,'paging must not rewind playback');

  run('stopReplay(false)');await pause(55);
  assert.equal(data().length,180);
  $('replay-btn').click();
  // Confirm a point before a pending live page can return.
  run('chart.scrollByDistance(1300)');
  doubleClick(...at(1));
  await pause(50);
  assert.equal(data().at(-1).timestamp,bars[1].timestamp,'do not move an early start to the sixth candle');
  assert.equal(data().filter(b=>b.timestamp===page(1)[0].timestamp).length,1,'no duplicate late live page');
  assert.equal(requests.length,3);
  release=null;
  run('chart.scrollByDistance(1450)');
  assert(release,'another page is in flight');
  run('stopReplay(false)');
  release();await pause(50);
  assert.equal(data().length,180,'an obsolete replay must not extend the live chart');
  assert.equal(run('view.latest.timestamp'),bars.at(-1).timestamp);
  assert.deepEqual(errors,[]);
  console.log('PASS replay drag, double-click, Esc, left axis, history before and during playback and pending page isolation');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>w.close());
