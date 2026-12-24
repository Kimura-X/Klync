// Run from the source tree with jsdom installed. All bridge calls and feeds stay in memory.
const assert=require('node:assert/strict');
const chartReset=require('./review-chart-reset.cjs');
const {read,w,d,$,evaluate,pause,errors,bars}=require('./review-test-dom.cjs');
const pending=new Map();
const hit=symbol=>({items:[{source:'ashare',symbol,name:'测试'+symbol}]});
w.webkit={messageHandlers:{
  workspace:{postMessage:async({action,payload})=>{
    if(action==='backend'&&payload.op==='search_symbols'){
      if(payload.q.startsWith('延迟'))return new Promise(resolve=>pending.set(payload.q,resolve));
      return hit(payload.q);
    }
    return {};
  }},
  marketBars:{postMessage:async req=>({bars:structuredClone(bars),more:false,label:req.source})}
}};
function key(el,key,options={}){
  if(el===d)el=d.body;
  el.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options}));
}
function type(el,value){
  el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}));
}
function search(){
  $('symbol-trigger').click();
  return d.querySelector('#panel-body input[type=search]');
}
const visible=()=>{
  const enabled=evaluate('Object.keys(markets)');
  return Array.from(d.querySelectorAll('#watch-rows .watch-select [data-quote]'),el=>el.dataset.quote)
    .filter(id=>enabled.includes(id.split(':')[0]));
};
async function run(){
  for(const file of ['../market/vendor/klinecharts.min.js','ui/watch-groups.js','ui/features.js','ui/app.js'])evaluate(read(file));
  await pause(80);
  assert(evaluate('toolsReady'));
  evaluate('workspace.positions[currentKey()]={qty:1,cost:103}');
  await chartReset.axisOnly(evaluate('chart'),evaluate('renderAlertLines'),evaluate('workspace.positions[currentKey()].cost'));
  evaluate("workspace.alerts.push({id:'axis',key:currentKey(),price:104,cond:'above'});renderAlertLines()");
  assert.equal(d.querySelectorAll('#alerts-layer .alert-line,#alerts-layer .pos-line').length,2);
  await chartReset.preferences(evaluate);
  evaluate('workspace.alerts.pop()');
  evaluate('delete workspace.positions[currentKey()];renderAlertLines()');
  await chartReset.single(evaluate('chart'));
  $('scale-log').click();await pause(40);
  await chartReset.single(evaluate('chart'));
  assert.equal(evaluate("chart.getYAxes({paneId:'candle_pane'})[0].name"),'logarithm');
  $('scale-log').click();
  require('./review-group-menu.cjs')({w,run:evaluate});
  require('./review-panels.cjs')({w,run:evaluate});

  const q=search();
  type(q,'002475');await pause(150);
  assert.match(d.querySelector('.search-row').textContent,/002475/);
  type(q,'600519');
  assert(!d.querySelector('#panel-body').textContent.includes('002475'));
  key(q,'Enter');await pause(50);
  assert.equal(evaluate('view.symbol'),'600519');
  const late=search();
  type(late,'延迟一');key(late,'Enter');
  type(late,'延迟二');key(late,'Enter');
  pending.get('延迟一')(hit('002475'));await pause(10);
  assert($('panel').open);
  assert.equal(evaluate('view.symbol'),'600519');
  $('close-panel').click();
  const reopened=search();
  pending.get('延迟二')(hit('002475'));await pause(10);
  assert($('panel').open&&reopened.isConnected);
  assert.equal(evaluate('view.symbol'),'600519');
  $('close-panel').click();
  console.log('#01 search selection and delayed responses passed');

  type($('watch-search'),'BTC');
  assert.deepEqual(visible(),['binance:BTC/USDT']);
  d.querySelector('#watch-rows .watch-select').click();
  key(d,'ArrowDown');
  assert.equal(evaluate('currentKey()'),'binance:BTC/USDT');
  type($('watch-search'),'');
  evaluate("watchSort={by:'symbol',dir:'desc'};renderWatch()");
  const sorted=visible(), cursor=sorted.indexOf(evaluate('currentKey()'));
  assert(cursor>=0&&sorted.length>2);
  key(d,'ArrowDown');assert.equal(evaluate('currentKey()'),sorted[(cursor+1)%sorted.length]);
  key(d,'ArrowUp');assert.equal(evaluate('currentKey()'),sorted[cursor]);
  evaluate("watchSort.by='default'; workspace.collapsedGroups[workspace.watchGroups.find(g=>g.members.includes(currentKey())).id]=true;renderWatch()");
  assert(!visible().includes('binance:BTC/USDT'));
  const last=visible().at(-1);
  key(d,'ArrowUp');assert.equal(evaluate('currentKey()'),last);
  console.log('#08 watch filter, sort and collapsed groups passed');

  await pause(80);
  assert(evaluate('toolsReady'));
  const tools=['trend','objects','measure-tool','export','indicators','scripts-btn','replay-btn','goto-date'];
  evaluate("setTabLayout('4')");await pause(80);
  assert.equal(d.querySelectorAll('.pane-cell').length,4);
  assert(evaluate('!toolsReady && !chart'));
  evaluate("workspace.alerts=[{id:'grid-line',key:assetKey(multiGridInstances[0].pane),price:99,cond:'below'}];renderAlertLines()");
  const [firstPane,secondPane]=evaluate('multiGridInstances');
  await chartReset.grid(firstPane.chart,secondPane.chart,firstPane.alertsLayer);
  evaluate('workspace.alerts=[];renderAlertLines()');
  for(const id of tools){
    assert($(id).disabled,id);
    assert.match($(id).title,/放大/,id);
    $(id).click();
  }
  for(const options of [{altKey:true,code:'KeyT',isComposing:true},{ctrlKey:true,keyCode:229}]){
    const composing=new w.KeyboardEvent('keydown',{key:'t',bubbles:true,cancelable:true,...options});
    d.body.dispatchEvent(composing);
    assert(!composing.defaultPrevented,'IME events must stay with the input method');
  }
  const editor=d.createElement('textarea');
  d.body.append(editor);
  for(const [key,options] of [['t',{code:'KeyT',altKey:true}],['z',{metaKey:true}],['k',{ctrlKey:true}]]){
    const event=new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options});
    editor.dispatchEvent(event);
    assert(!event.defaultPrevented,'native text editing takes precedence over chart shortcuts');
  }
  editor.remove();
  key(d,'t',{code:'KeyT',altKey:true});
  assert.match($('notice').textContent,/放大/);
  assert(evaluate('!drawing && !replayState'));
  $('list-toggle').click();$('list-toggle').click();
  assert($('trend').disabled);
  evaluate('toggleMaximizePane(0)');await pause(80);
  assert(evaluate('toolsReady && chart'));
  for(const id of tools){
    assert(!$(id).disabled,id);
    assert.doesNotMatch($(id).title,/请先双击/,id);
  }
  $('indicators').click();assert($('panel').open);
  const tabs=evaluate('workspace.tabs.length');
  key(d,'t',{ctrlKey:true});assert.equal(evaluate('workspace.tabs.length'),tabs);
  $('close-panel').click();
  key(d,'t',{metaKey:true,repeat:true});
  assert.equal(evaluate('workspace.tabs.length'),tabs,'holding a shortcut must not create extra tabs');
  const repeatedUndo=new w.KeyboardEvent('keydown',{key:'z',metaKey:true,repeat:true,bubbles:true,cancelable:true});
  d.body.dispatchEvent(repeatedUndo);
  assert(!repeatedUndo.defaultPrevented,'holding undo must not consume drawing history');
  evaluate('toggleMaximizePane()');key(d,'t',{ctrlKey:true});await pause(60);
  assert(evaluate('toolsReady && chart'));
  key(d,'1',{ctrlKey:true});await pause(60);
  assert(evaluate('!toolsReady && !chart'));
  key(d,'2',{ctrlKey:true});await pause(60);
  assert(evaluate('toolsReady && chart'));
  console.log('#19 grid, sidebar, maximize and tab transitions passed');

  evaluate("switchTo({source:'binance',symbol:'BTC/USDT'})");
  await pause(60);
  const more=()=>d.querySelector('#periods .period-more-btn');
  assert.match(more().getAttribute('aria-label'),/选择周期/);
  more().click();
  const field=d.querySelector('.pf-search');
  type(field,'15m');key(field,'Enter');
  assert.equal(evaluate('period'),'15m');
  assert($('flyout').hidden);
  more().click();
  const month=d.querySelector('.pf-search');
  type(month,'1M');key(month,'Enter');
  assert.equal(evaluate('period'),'1M');
  more().click();
  const option=d.querySelector('.pf-opt');
  assert.equal(option.tabIndex,0);
  key(option,'Escape');
  assert($('flyout').hidden&&d.activeElement===more());
  more().click();key(d.querySelector('.pf-opt'),' ');
  assert.equal(evaluate('period'),'1m');
  console.log('#22 period menu keyboard selection passed');
  await pause(50);
  assert.deepEqual(errors,[]);
}
run().catch(err=>{console.error(err,errors);process.exitCode=1;}).finally(()=>w.close());
