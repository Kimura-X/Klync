// Drive the bundled chart's price-axis gestures and the real context menu in jsdom.
const assert=require('node:assert/strict');
const {setTimeout:pause}=require('node:timers/promises');
const paneId='candle_pane';
const height=chart=>{
  const {high,low}=chart.getDataList().at(-1);
  const y=value=>chart.convertToPixel({value},{paneId}).y;
  return Math.abs(y(high)-y(low));
};
async function dragAxis(chart,factor){
  const node=chart.getDom(paneId,'yAxis'), w=node.ownerDocument.defaultView;
  const box=chart.getSize(paneId,'yAxis');
  const x=box.left+box.width/2, y=box.top+box.height*0.45;
  const before=height(chart);
  for(const type of ['mousedown','mousemove','mouseup']){
    node.dispatchEvent(new w.MouseEvent(type,{clientX:x,clientY:type==='mousedown'?y:y*factor,
      bubbles:true,cancelable:true,buttons:type==='mouseup'?0:1,view:w}));
  }
  await pause(30);
  assert.notEqual(height(chart),before,'dragging the price axis must change the candle height');
}
async function chooseReset(chart,label,area='main'){
  const node=chart.getDom(paneId,area), doc=node.ownerDocument, w=doc.defaultView;
  const box=chart.getSize(paneId,area);
  node.dispatchEvent(new w.MouseEvent('contextmenu',{clientX:box.left+box.width/2,clientY:box.top+box.height/2,
    bubbles:true,cancelable:true,button:2,view:w}));
  const item=[...doc.querySelectorAll('#ctx-menu .ctx-item')].find(b=>b.textContent.startsWith(label));
  assert.ok(item,label);
  item.click();
  await pause(220); // Includes the 160 ms scroll back to the latest bar.
}
async function axisOnly(chart,paintLines,cost){
  const original=height(chart), width=chart.getBarSpace().bar;
  const top=()=>chart.getDom().ownerDocument.querySelector('#alerts-layer .pos-line').style.top;
  paintLines();
  const costTop=top();
  chart.setBarSpace(width*1.5);
  await pause(40);
  await dragAxis(chart,1.6);
  assert.notEqual(top(),costTop,'dragged axis must repaint the cost line before the next quote');
  assert.equal(top(),Math.round(chart.convertToPixel({value:cost},{paneId}).y)+'px');
  await chooseReset(chart,'重置价格刻度','yAxis');
  assert.equal(chart.getBarSpace().bar,width*1.5,'price-axis reset keeps horizontal zoom');
  assert.equal(height(chart),original);
  assert.equal(top(),costTop,'cost line tracks the recalculated price axis');
  chart.setBarSpace(width);
  await pause(30);
}
async function single(chart){
  const original=height(chart), width=chart.getBarSpace().bar;
  chart.setBarSpace(width*1.5);
  await pause(30);
  await dragAxis(chart,1.6);
  const doc=chart.getDom().ownerDocument;
  const viewport=()=>[height(chart),chart.getBarSpace().bar,JSON.stringify(chart.getVisibleRange())];
  const dragged=viewport();
  for(const open of [true,false]){
    doc.getElementById('objects').click();
    await pause(30);
    assert.equal(!doc.getElementById('object-tree').hidden,open);
    assert.deepEqual(viewport(),dragged,'toggling the tree keeps manual price scaling, spacing and range');
  }
  await chooseReset(chart,'重置图表视图');
  assert.equal(chart.getBarSpace().bar,width,'reset candle spacing');
  assert.equal(height(chart),original,'reset candle height after dragging the right price axis');
  await dragAxis(chart,0.65);
  await chooseReset(chart,'重置图表视图');
  assert.equal(height(chart),original,'vertical-only zoom must reset even at default bar spacing');
}
async function grid(run){
  const [first,second]=run('multiGridInstances');
  const alerts=run('workspace.alerts'), previous=alerts.slice();
  const price=first.chart.getDataList().at(-1).close;
  alerts.splice(0,alerts.length,{id:'grid-line',key:run('assetKey(multiGridInstances[0].pane)'),price,cond:'below'});
  try{
    run('renderAlertLines()');
    await resetGrid(first.chart,second.chart,first.alertsLayer,price);
  }finally{
    alerts.splice(0,alerts.length,...previous);
    run('renderAlertLines()');
  }
}
async function resetGrid(first,second,layer,price){
  const a=height(first),b=height(second);
  const checkLine=()=>assert.equal(layer.querySelector('.alert-line').style.top,
    Math.round(first.convertToPixel({value:price},{paneId}).y)+'px','grid alert follows price without a tick');
  checkLine();
  await dragAxis(first,1.6);
  checkLine();
  await dragAxis(second,0.65);
  const manual=height(second);
  await chooseReset(first,'重置此窗口视图');
  assert.equal(height(first),a,'reset the selected pane');
  checkLine();
  assert.equal(height(second),manual,'leave the other pane unchanged');
  await dragAxis(first,1.6);
  await chooseReset(second,'重置全部');
  assert.equal(height(first),a,'reset all panes including the unfocused pane');
  assert.equal(height(second),b,'reset the focused pane');
  console.log('PASS price-axis drag, horizontal and vertical reset, individual and all grid panes');
}
async function heightOnly(run,mode){
  const chart=run('chart'), width=chart.getBarSpace().bar;
  run("workspace.appearance.axis='"+mode+"';workspace.appearance.reverse=true;applyAppearance();saveWorkspace()");
  chart.setBarSpace(width*1.25);
  await pause(60);
  const lines=()=>run("JSON.stringify([...document.querySelectorAll('#alerts-layer .alert-line,#alerts-layer .pos-line')].map(e=>e.style.top))");
  run('renderAlertLines()');
  const original=height(chart), before=lines(), range=JSON.stringify(chart.getVisibleRange());
  await dragAxis(chart,1.6);
  const node=chart.getDom(paneId,'yAxis'),w=node.ownerDocument.defaultView;
  const box=chart.getSize(paneId,'yAxis');
  node.dispatchEvent(new w.MouseEvent('dblclick',{clientX:box.left+box.width/2,clientY:box.top+box.height/2,
    bubbles:true,cancelable:true,view:w}));
  await pause(60);
  assert.equal(run('workspace.appearance.axis'),mode,'double-click keeps scale mode');
  assert.equal(run('workspace.appearance.reverse'),true,'double-click keeps axis direction');
  assert.equal(chart.getYAxes({paneId})[0].name,mode);
  assert.equal(chart.getBarSpace().bar,width*1.25);
  assert.equal(JSON.stringify(chart.getVisibleRange()),range);
  assert.equal(height(chart),original,'double-click restores automatic height');
  assert.equal(lines(),before,'alert and position lines follow automatic height');
  chart.setBarSpace(width);
  await pause(40);
}
async function preferences(run){
  const chart=run('chart');
  for(const mode of ['logarithm','percentage']){
    await heightOnly(run,mode);
    await chooseReset(chart,'重置价格刻度','yAxis');
    assert.equal(run('workspace.appearance.axis'),'normal');
    assert.equal(run('workspace.appearance.reverse'),false);
  }
  run("workspace.appearance.axis='logarithm';workspace.appearance.reverse=true;applyAppearance()");
  await chooseReset(chart,'重置图表视图');
  assert.equal(run('workspace.appearance.axis'),'logarithm');
  assert.equal(run('workspace.appearance.reverse'),false);
  await chooseReset(chart,'重置价格刻度','yAxis');
  console.log('PASS double-click restores height only, menu resets scale and full reset preserves mode');
}
module.exports={single,grid,axisOnly,heightOnly,preferences};
