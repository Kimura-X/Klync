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
async function axisOnly(chart,paintLines){
  const original=height(chart), width=chart.getBarSpace().bar;
  const top=()=>chart.getDom().ownerDocument.querySelector('#alerts-layer .pos-line').style.top;
  paintLines();
  const costTop=top();
  chart.setBarSpace(width*1.5);
  await dragAxis(chart,1.6);
  paintLines();
  assert.notEqual(top(),costTop);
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
  await chooseReset(chart,'重置图表视图');
  assert.equal(chart.getBarSpace().bar,width,'reset candle spacing');
  assert.equal(height(chart),original,'reset candle height after dragging the right price axis');
  await dragAxis(chart,0.65);
  await chooseReset(chart,'重置图表视图');
  assert.equal(height(chart),original,'vertical-only zoom must reset even at default bar spacing');
}
async function grid(first,second){
  const a=height(first),b=height(second);
  await dragAxis(first,1.6);
  await dragAxis(second,0.65);
  const manual=height(second);
  await chooseReset(first,'重置此窗口视图');
  assert.equal(height(first),a,'reset the selected pane');
  assert.equal(height(second),manual,'leave the other pane unchanged');
  await dragAxis(first,1.6);
  await chooseReset(second,'重置全部');
  assert.equal(height(first),a,'reset all panes including the unfocused pane');
  assert.equal(height(second),b,'reset the focused pane');
  console.log('PASS price-axis drag, horizontal and vertical reset, individual and all grid panes');
}
module.exports={single,grid,axisOnly};
