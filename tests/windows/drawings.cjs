'use strict';
const assert=require('node:assert/strict');

module.exports=async function drawings({run,w}) {
  assert.equal(run('toolsReady&&drawingList().length===0'),true);
  const names=Array.from(run('Object.keys(drawNames)'));
  assert.equal(names.length,16);
  run(`{
    const pts=chart.getDataList().slice(70,78).map(b=>({timestamp:b.timestamp,value:b.close}));
    const items=Object.keys(drawNames).map(name=>{
      const n=name==='brush'?pts.length:Number.parseInt(drawPointsHint[name],10)||1;
      const pen={...workspace.pen,color:'#3589ff',size:3,style:'dashed'};
      if(name==='fibonacciLine')pen.rainbow=false;
      return {id:'item_'+name,name,points:pts.slice(0,n),pen,text:'中文标注',lock:false,visible:true};
    });
    delete items[0].pen;
    setDrawingList(items);
    renderDrawings(true);
  }`);
  assert.deepEqual(Array.from(run('drawingList().map(x=>x.name)')),names);
  assert.deepEqual(Array.from(run('chart.getOverlays().map(x=>x.name)')).sort(),names.slice().sort());
  assert.equal(run("drawingList()[0].pen.mode"),'normal','legacy object receives a display pen');
  assert.equal(run("drawingList().find(x=>x.name==='fibonacciLine').pen.rainbow"),false);
  run("selected='item_segment';updateSelectedOverlay(x=>({...x,lock:true}));cloneSelectedOverlay()");
  assert.equal(run("chart.getOverlays().length"),17);
  assert.equal(run("drawingList().at(-1).lock"),false);
  assert.equal(run("drawingList()[0].lock"),true);
  run("undoDrawing();$('hide-all').click();$('lock-all').click()");
  assert.equal(run("drawingList().every(x=>x.lock&&!x.visible)"),true);
  run("layers()");
  assert.equal(run("!$('object-tree').hidden&&!$('panel').open"),true);
  assert.equal(run("$('tree-drawings').querySelectorAll('.layer-name').length"),16);
  assert.doesNotMatch(run("$('object-tree').textContent"),/undefined/);
  run("closeObjectTree();$('clear-drawings').click()");
  assert.equal(run("drawingList().length"),16,'trash must ask before deleting');
  assert.equal(run("!$('panel').open && !$('flyout').hidden"),true);
  run("$('flyout').querySelector('.confirm-remove').click()");
  assert.equal(run("drawingList().length"),0);
  run("undoDrawing()");
  assert.equal(run("chart.getOverlays().length"),16);
  const key=(name,options={})=>{
    const event=new w.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,ctrlKey:true,...options});
    w.document.body.dispatchEvent(event);
    return event.defaultPrevented;
  };
  for(const options of [{isComposing:true},{altKey:true},{shiftKey:true},{repeat:true},{metaKey:true},{ctrlKey:false}]){
    assert.equal(key('y',options),false);
    assert.equal(run("chart.getOverlays().length"),16);
  }
  assert.equal(key('y'),true,'Ctrl+Y must redo if Ctrl+Shift+Z is intercepted before WebView2');
  assert.equal(run("chart.getOverlays().length"),0);
  assert.ok(key('z'));
  assert.equal(run("chart.getOverlays().length"),16);
  assert.ok(key('Z',{shiftKey:true}));
  assert.equal(run("chart.getOverlays().length"),0);
  assert.match(run("$('redo').title"),/Ctrl\+Y/);
  assert.match(run("$('redo').title"),/Ctrl\+Shift\+Z/);
  run('openShortcutsPanel()');
  assert.match(run("$('panel-body').textContent"),/Ctrl\+Y/);
  run('closePanel()');
  console.log("PASS all 16 drawing types, missing pen, copy, lock, hide, object tree, clear, undo and redo");
};
