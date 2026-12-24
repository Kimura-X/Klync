'use strict';
const assert = require('node:assert/strict');

// Exercise the same structured actions returned during a model turn without contacting a model.
module.exports=async function actions({run},waitFor){
  async function apply(tool,args){
    const message={op:'ai_run_tool',tool:'klync_'+tool,...args};
    const result=await run('backendCall('+JSON.stringify(message)+')');
    assert.ok(result.action,tool);
    const applied=run('window.executeKlyncAIAction('+JSON.stringify(result.action)+')');
    assert.equal(applied.ok,true,applied.error);
    return ()=>run('window.undoKlyncAIAction('+JSON.stringify(result.action.id)+')');
  }
  const eth={source:'binance',symbol:'ETH/USDT',period:'1h'};
  const prices=run('workspace.alerts.length');
  const undoAlert=await apply('price_alert',{...eth,price:1234,cond:'above',note:'合成提醒'});
  assert.equal(run('workspace.alerts[0].note'),'合成提醒');
  assert.equal(undoAlert(),true);
  assert.equal(run('workspace.alerts.length'),prices);
  const undoWatch=await apply('manage_watchlist',{source:'binance',symbols:['SOL/USDT'],group:'合成观察',action:'add'});
  assert.ok(run("workspace.watchGroups.some(x=>x.name==='合成观察'&&x.members.includes('binance:SOL/USDT'))"));
  assert.equal(undoWatch(),true);
  assert.equal(run("workspace.watch.some(x=>x.symbol==='SOL/USDT')"),false);
  for(const kind of ['annotation','horizontal','fibonacci','trendline']){
    const undo=await apply('draw_chart',{...eth,kind,text:'中文标注',price:104});
    await waitFor(()=>run("toolsReady&&drawingList().some(x=>x.byAI)"),kind);
    assert.equal(run('chart.getOverlays().length'),1,kind);
    if(kind==='annotation'){
      const undoClear=await apply('draw_chart',{...eth,kind:'clear_ai'});
      assert.equal(run('chart.getOverlays().length'),0);
      assert.equal(undoClear(),true);
    }
    assert.equal(undo(),true,kind);
    assert.equal(run('chart.getOverlays().length'),0);
  }
  await apply('open_charts',{mode:'grid',items:[eth,{...eth,symbol:'BTC/USDT'}]});
  await waitFor(()=>run("multiGridInstances.length===2&&multiGridInstances.every(x=>x.chart.getDataList().length)"),'AI chart grid');
  await apply('open_charts',{mode:'single',items:[eth]});
  await waitFor(()=>run('toolsReady && !isMultiGridActive() && view.symbol==="ETH/USDT"'),'AI single chart');
  console.log('PASS offline AI commands, undo watch and alert, 4 drawing modes and clear, single and grid');
};
