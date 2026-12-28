// Use the bundled chart so the controls stay in step with its actual figures.
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:run,errors}=require('./review-test-dom.cjs');
const saves=[];
w.webkit={messageHandlers:{workspace:{postMessage:async req=>{
  if(req.action==='save')saves.push(req.value);
  return {};
}}}};
const one=sel=>$('panel-body').querySelector(sel);
const edit=(field,value)=>{
  field.value=value;
  field.dispatchEvent(new w.Event('input',{bubbles:true}));
};
const action=name=>[...$('panel-body').querySelectorAll('button')].find(b=>b.textContent===name).click();
const cell=key=>one('[data-ind-color="'+key+'"]');
const hex=key=>cell(key).querySelector('input');
const swatch=key=>cell(key).querySelector('button');
const actual=name=>run("chart.getIndicators({id:'local_"+name+"'})[0]");
function open(name){run("indicatorOptions('"+name+"')");}

try{
  run(read('../market/vendor/klinecharts.min.js'));
  for(const file of ['watch-groups','features','app']){
    run(read('ui/'+file+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  }
  run(`workspace=structuredClone(defaults);loadWatchGroups();ensureTabs();
    chart=klinecharts.init($('chart'));applyChartStylesTo(chart,'binance');
    toolsReady=true;workspace.indicators={};`);
  for(const name of run('klinecharts.getSupportedIndicators()')){
    run("workspace.indicators."+name+"=defaultIndicatorSpec('"+name+"');addIndicator('"+name+"')");
    open(name);
    const lines=actual(name).figures.filter(f=>f.type==='line');
    const extra={MACD:3,VOL:3,AO:2,SAR:2}[name]||0;
    assert.equal(d.querySelectorAll('[data-ind-color]').length,lines.length+extra,name+' color slots');
    for(const [i,f] of lines.entries()){
      const label=['WR','RSI'].includes(name)?name+actual(name).calcParams[i]:f.title.split(':')[0];
      assert(cell('line'+i).textContent.includes(label),name+' '+label);
    }
    action('取消');
    run("chart.removeIndicator({id:'local_"+name+"'});delete workspace.indicators."+name);
  }
  run('applyIndicatorTemplate(builtinTemplates[1])');
  const before=run('JSON.stringify(workspace.indicators)');
  open('MA');swatch('line0').click();
  one('#indicator-mixer [data-color="#387eff"]').click();
  assert.equal(hex('line0').value,'#387EFF');
  edit(one('#indicator-mixer input[type=range]'),'33');
  assert.equal(hex('line0').value,'#217EFF');
  action('取消');
  assert.equal(run('JSON.stringify(workspace.indicators)'),before);
  open('MA');
  edit(one('#indicator-params'),'7，14, 28, 56, 80, 100');
  assert(cell('line5').textContent.includes('MA100'));
  edit(hex('line0'),'abc');action('应用');
  assert.equal(hex('line0').getAttribute('aria-invalid'),'true');
  assert.equal(run('JSON.stringify(workspace.indicators)'),before);
  edit(hex('line0'),'ABCDEf');edit(hex('line5'),'#113355');action('应用');
  const ma=actual('MA'),base=run('chart.getStyles().indicator');
  assert.equal(ma.styles.lines[0].color,'#abcdef');
  assert.equal(ma.styles.lines[5].color,'#113355');
  assert.equal(ma.styles.lines[5].size,base.lines[0].size);
  assert.equal(ma.styles.lines[1].color,base.lines[1].color);
  assert.equal(saves.at(-1).indicators.MA.colors.line5,'#113355');
  assert.equal(actual('VOL').styles?.lines,undefined);
  run("toggleIndicatorVisibility('MA')");
  open('MA');assert.equal(hex('line5').value,'#113355');
  action('恢复默认颜色');action('取消');
  run("toggleIndicatorVisibility('MA');removeIndicatorByName('MA');workspace.indicators.MA=defaultIndicatorSpec('MA');addIndicator('MA')");
  assert.equal(actual('MA').styles.lines[5].color,'#113355');
  run('const custom={name:"colors",indicators:structuredClone(workspace.indicators)};applyIndicatorTemplate(builtinTemplates[1])');
  assert.equal(actual('MA').styles.lines[0].color,'#abcdef');
  run('applyIndicatorTemplate(custom)');
  const existing=actual('MA');
  open('MA');action('恢复默认颜色');action('应用');
  assert.equal(actual('MA'),existing,'color edits keep the chart instance');
  assert.equal(actual('MA').styles?.lines??null,null);
  assert.equal(saves.at(-1).indicators.MA.colors,undefined);
  assert.equal(actual('MA').calcParams.join(),'7,14,28,56,80,100');
  run('applyIndicatorTemplate(custom)');
  assert.equal(actual('MA').styles.lines[0].color,'#abcdef');
  run('applyIndicatorTemplate(builtinTemplates[2])');
  open('MACD');
  edit(hex('line1'),'#fef123');edit(hex('upColor'),'ff2323');action('应用');
  const macd=actual('MACD');
  assert.equal(macd.styles.lines[1].color,'#fef123');
  const color=(indicator,current)=>indicator.figures.at(-1).styles({
    indicator,data:{current},defaultStyles:run('chart.getStyles().indicator')
  }).color;
  assert.equal(color(macd,{macd:1}),'#ff2323');
  run("workspace.appearance.candleColors={enabled:true,up:'#123456',down:'#fedcba'};applyChartStylesTo(chart,'binance')");
  assert.equal(color(macd,{macd:-1}),'#fedcba');
  assert.equal(color(macd,{macd:1}),'#ff2323');
  assert.equal(color(actual('VOL'),{open:1,close:2}),'#123456');
  open('MACD');edit(hex('downColor'),'010203');action('应用');
  assert.equal(color(macd,{macd:-1}),'#010203');
  open('MACD');cell('downColor').querySelector('.panel-text').click();action('应用');
  assert.equal(color(macd,{macd:-1}),'#fedcba');
  assert.equal(color(macd,{macd:1}),'#ff2323');
  for(const [name,bar] of [['VOL',{open:1,close:1}],['SAR',{sar:0,high:2,low:1}],['AO',{ao:1}]]){
    if(!actual(name))run("workspace.indicators."+name+"=defaultIndicatorSpec('"+name+"');addIndicator('"+name+"')");
    open(name);edit(hex(name==='VOL'?'noChangeColor':'upColor'),'#0077bb');action('应用');
    assert.equal(color(actual(name),bar),'#0077bb',name);
  }
  run(`workspace.indicators.BOLL.colors={line0:'url(invalid)',line1:'red',line2:'#abcdff',other:'bogus'};
    chart.removeIndicator({id:'local_BOLL'});addIndicator('BOLL')`);
  assert.equal(actual('BOLL').styles.lines[0].color,base.lines[0].color);
  assert.equal(actual('BOLL').styles.lines[2].color,'#abcdff');
  assert.deepEqual(errors,[]);
  console.log('PASS 27 indicator palettes, per-series colors, validation, cancel, reset, templates, marker styles and theme fallback');
}finally{w.close();}
