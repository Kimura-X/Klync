// Verify the bundled chart repositions both overlays without an incoming tick.
'use strict';
const assert=require('node:assert/strict');
const browserTest=require('./browser.cjs');

browserTest(async ({open,delay})=>{
  const {run,cmd,until}=await open();
  const mouse=(type,x,y,buttons=1,clickCount=1)=>cmd('Input.dispatchMouseEvent',
    {type,x,y,button:'left',buttons,clickCount});
  const pane=index=>index<0
    ? "{chart,el:$('chart'),alertsLayer:$('alerts-layer'),pane:view}"
    : 'multiGridInstances['+index+']';
  for(const index of [-1,0,1]){
    if(index===0){
      await run("setTabLayout('2h');void 0");
      await until("multiGridInstances.length===2 && multiGridInstances.every(i=>i.chart?.getDataList().length)");
    }
    const target=pane(index);
    // First-run fonts, the indicator strip and the first watch refresh can
    // change pane height after the initial candles are already visible.
    await run('document.fonts.ready.then(()=>true)');
    await delay(550);
    await until(`(()=>{
      const {chart:c,el}=${target},main=c.getSize('candle_pane','main');
      const size=[main.height,main.width,el.clientHeight,el.clientWidth].join('/');
      if(el.dataset.axisSize!==size){
        el.dataset.axisSize=size;
        el.dataset.axisSince=performance.now();
      }
      return main.height>0 && performance.now()-Number(el.dataset.axisSince)>300;
    })()`,'stable chart bounds');
    const seed=await run(`(()=>{
      const {chart:c,el,pane}=${target}, box=el.getBoundingClientRect(), id='candle_pane';
      const axis=c.getSize(id,'yAxis'), main=c.getSize(id,'main');
      const value=f=>c.convertFromPixel({x:main.left+main.width/2,y:main.top+main.height*f},{paneId:id}).value;
      const price=value(.74),cost=value(.25),key=assetKey(pane);
      workspace.alerts=[{id:'height',key,price,cond:'below'}];
      workspace.positions[key]={qty:2,cost};
      renderAlertLines();
      return {x:box.x+axis.left+axis.width/2,y:box.y+axis.top+axis.height*.38,
        dy:Math.round(axis.height*.29),price,cost};
    })()`);
    const measure=()=>run(`(()=>{
      const {chart:c,alertsLayer:layer}=${target};
      const point=(sel,value)=>[parseFloat(layer.querySelector(sel).style.top),
        Math.round(c.convertToPixel({value},{paneId:'candle_pane'}).y)];
      return [point('.pos-line',${seed.cost}),point('.alert-line',${seed.price})];
    })()`);
    function verify(lines,where){
      for(const [actual,expected] of lines)assert.equal(actual,expected,'misplaced line '+where);
    }
    const before=await measure();
    verify(before,'before drag');
    const {x,y,dy}=seed;
    await mouse('mouseMoved',x,y,0);
    await mouse('mousePressed',x,y);
    for(let i=1;i<=4;i++)await mouse('mouseMoved',x,y+i*dy/4);
    await delay(100);
    const held=await measure();
    await mouse('mouseReleased',x,y+dy,0);
    await delay(100);
    const after=await measure();
    console.log('axis',index,JSON.stringify({before,held,after}));
    for(let i=0;i<2;i++)assert.ok(Math.abs(before[i][1]-after[i][1])>4,'drag did not scale the price axis');
    verify(held,'during drag in pane '+index);
    verify(after,'after drag in pane '+index);
    for(let n=1;n<=2;n++){
      await mouse('mousePressed',x,y,1,n);
      await mouse('mouseReleased',x,y,0,n);
    }
    await delay(180);
    const reset=await measure();
    verify(reset,'after double click in pane '+index);
    assert.deepEqual(reset,before,'auto fit restores both line coordinates');
  }
  console.log('PASS cost and alert lines track a live drag and double click in the chart and both grid panes');
}).catch(e=>{console.error(e);process.exitCode=1;});
