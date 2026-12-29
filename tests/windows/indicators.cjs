'use strict';
const assert=require('node:assert/strict');

module.exports=async function verifyIndicators({run},waitFor){
  const names=Array.from(run('klinecharts.getSupportedIndicators()'));
  assert.equal(names.length,27);
  assert.deepEqual(names.slice().sort(),Array.from(run('Object.keys(indicatorNames)')).sort());
  for(const name of names){
    const key=JSON.stringify(name);
    run(`{
      const name=${key};
      if(!workspace.indicators[name]){
        workspace.indicators[name]=defaultIndicatorSpec(name);
        addIndicator(name);
      }
    }`);
    const item=`chart.getIndicators({id:'local_'+${key}})[0]`;
    await waitFor(()=>run(`${item}?.result.length===130`),name+' calculation');
    const result=run(`${item}.result`);
    if(name==='AVP'){
      assert.ok(result.every(row=>row.avp==null),'no turnover on the fixture, so AVP must be empty');
      const calc=run(`${item}.calc([{volume:2,turnover:40},{volume:3,turnover:75},{volume:2}])`);
      assert.equal(calc[0].avp,20);
      assert.equal(calc[1].avp,23);
      assert.equal(calc[2].avp,undefined);
    }else{
      assert.ok(Object.values(result.at(-1)).some(Number.isFinite),name+' has no finite final value');
    }
    if(name!=='VOL')run(`chart.removeIndicator({id:'local_'+${key}});delete workspace.indicators[${key}]`);
  }
  for(const tpl of Array.from(run('builtinTemplates.map(t=>t.id)'))){
    run(`applyIndicatorTemplate(builtinTemplates.find(t=>t.id===${JSON.stringify(tpl)}))`);
    assert.equal(run("Object.keys(workspace.indicators).every(name=>chart.getIndicators({id:'local_'+name}).length===1)"),true,tpl);
  }
  run(`applyIndicatorTemplate(builtinTemplates[1]);indicatorOptions('MA');
    document.querySelector('.indicator-add').click();
    const extra=document.querySelector('[data-ind-color=line4] .indicator-param');
    extra.value='90';extra.dispatchEvent(new Event('input'));
    document.querySelector('[data-ind-color=line4] .candle-swatch').click();
    document.querySelector('#indicator-mixer [data-color="#ff9847"]').click();
    document.querySelector('[data-ind-color=line2] .indicator-remove').click();
    document.querySelector('[data-ind-color=line1] .candle-swatch').click();
    document.querySelector('#indicator-mixer [data-color="#a855f7"]').click();
    document.querySelector('[data-ind-color=line2] .indicator-eye').click();
    document.querySelector('#panel-body .actions .primary').click();`);
  assert.equal(run("chart.getIndicators({id:'local_MA'})[0].styles.lines[1].color"),'#a855f7');
  run("workspace.indicators.AVP=defaultIndicatorSpec('AVP');setTabLayout('4')");
  const pane="p.chart.getIndicators({id:'sub_AVP'})[0]";
  await waitFor(()=>run(`multiGridInstances.length===4&&multiGridInstances.every(p=>${pane}?.result.length===130)`),'grid AVP');
  assert.equal(run(`multiGridInstances.every(p=>${pane}.result.every(row=>row.avp==null))`),
    true,'grid AVP without turnover must stay blank like the single chart');
  assert.equal(run("multiGridInstances.every(p=>p.chart.getIndicators({id:'sub_MA'})[0]?.calcParams.join(',')==='5,10,60,90')"),true);
  assert.equal(run("multiGridInstances.every(p=>p.chart.getIndicators({id:'sub_MA'})[0]?.figures.map(f=>f.key).join()==='ma1,ma2,ma4')"),true);
  assert.equal(run("multiGridInstances.every(p=>p.chart.getIndicators({id:'sub_MA'})[0]?.styles.lines[2].color==='#ff9847')"),true);
  assert.equal(run("multiGridInstances.every(p=>p.chart.getIndicators({id:'sub_MA'})[0]?.styles.lines[1].color==='#a855f7')"),true);
  run("delete workspace.indicators.AVP;setTabLayout('1')");
  await waitFor(()=>run("toolsReady && chart?.getDataList().length===130"),'single chart after grid');
  assert.equal(run("chart.getIndicators({id:'local_MA'})[0].styles.lines[1].color"),'#a855f7');
  assert.equal(run("chart.getIndicators({id:'local_MA'})[0].figures.map(f=>f.key).join()"),'ma1,ma2,ma4');
  console.log('PASS all 27 indicators, 4 presets, grid visibility, colors and parameters, missing turnover in AVP');
};
