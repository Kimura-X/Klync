// Run against the real bundled chart and settings with synthetic sources only.
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:run,pause,errors,bars}=require('./review-test-dom.cjs');
const catalog=[
  {id:'alpaca',kind:'alpaca',name:'美股 · Alpaca',tickers:['AAPL']},
  {id:'yahoo',kind:'yahoo',name:'Yahoo Finance 全球',shortName:'Yahoo',tickers:['NVDA']}
];
const saves=[],requests=[];
w.webkit={messageHandlers:{
  workspace:{postMessage:async req=>{
    if(req.action==='save')saves.push(req.value);
    if(req.payload?.op==='get_settings')return {catalog,removedBuiltins:['binance']};
    return {};
  }},
  marketBars:{postMessage:async req=>{requests.push(req);return {bars:structuredClone(bars),more:false,label:'演示'};}}
}};
const set=(id,value,event='change')=>{
  const field=$(id);field.value=value;field.dispatchEvent(new w.Event(event,{bubbles:true}));
};
function press(el){
  for(const event of ['pointerdown','mousedown','pointerup','mouseup','click']){
    el.dispatchEvent(new w.MouseEvent(event,{bubbles:true,cancelable:true,button:0,detail:1}));
  }
}
function checkThemePicker(){
  const menu=$('flyout'),anchor=$('theme-quick');
  const items=()=>[...menu.querySelectorAll('[role=menuitemradio]')];
  const key=(target,key)=>target.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  const check=(theme,names)=>{
    assert.equal(d.documentElement.dataset.theme,theme);
    assert.equal(saves.at(-1).appearance.theme,theme);
    assert.equal(menu.hidden,false);
    assert.deepEqual(items().map(item=>item.textContent),names);
    assert.equal(items().filter(item=>item.getAttribute('aria-checked')==='true').length,1);
    assert.equal(menu.querySelector('.theme-mode').getAttribute('aria-checked'),String(theme!=='light'));
  };
  press(anchor);
  const toggle=menu.querySelector('.theme-mode');
  assert(toggle,'theme menu needs a light/dark switch');
  assert.deepEqual(items().map(item=>item.textContent),['冷钛白']);
  const dark=['极简纯黑'];
  press(toggle);
  check('black',dark);
  assert.equal(items()[0].getAttribute('aria-checked'),'true');
  press(items()[0]);assert(menu.hidden);
  run("changePalette('nord')");
  press(anchor);
  check('nord',[...dark,'北欧深蓝']);
  assert.equal(items()[1].getAttribute('aria-checked'),'true');
  const mode=menu.querySelector('.theme-mode');
  const before=saves.length;
  press(mode.lastElementChild);
  assert.equal(saves.length,before,'clicking the current mode keeps the chosen preset');
  const chartKeys=[];
  const trackKey=e=>chartKeys.push(e.key);
  d.addEventListener('keydown',trackKey);
  key(mode,' ');
  key(mode,'ArrowLeft');check('light',['冷钛白']);
  key(mode,'ArrowRight');check('black',dark);
  assert.equal(mode.querySelectorAll('canvas').length,1,'rapid reversal replaces old trails');
  key(mode,'ArrowDown');assert.equal(d.activeElement,items()[0]);
  key(d.activeElement,'ArrowRight');
  d.removeEventListener('keydown',trackKey);
  assert.deepEqual(chartKeys,[],'picker keys must not advance replay or scroll the chart');
  key(d.activeElement,'Escape');assert(menu.hidden);assert.equal(d.activeElement,anchor);
  run("changePalette('dark');settingsPanel()");
  const sw=$('panel-body').querySelector('.theme-mode'),select=$('theme-choice');
  assert.equal(sw.getAttribute('aria-checked'),'true');
  assert.deepEqual([...select.options].map(o=>o.textContent),[...dark,'暗蓝科技']);
  const [sun,moon]=sw.querySelectorAll('svg[aria-hidden=true]');
  assert(sun&&moon&&!sw.querySelector('.theme-sky'),'compact day and night controls in settings');
  set('theme-choice','dark');
  assert.equal(saves.at(-1).appearance.theme,'dark');
  press(moon.querySelector('path'));
  assert.equal(select.value,'dark','pressing the selected icon preserves a custom dark choice');
  press(sun);
  assert.equal(select.value,'light');
  assert.equal(sw.getAttribute('aria-checked'),'false');
  assert(!sw.querySelector('canvas'),'only the toolbar animates eclipse trails');
  key(sw,'ArrowRight');
  assert.equal(select.value,'black');
  assert.deepEqual([...select.options].map(o=>o.textContent),dark);
  assert.equal(sw.getAttribute('aria-checked'),'true');
  const matchMedia=w.matchMedia;
  w.matchMedia=()=>({matches:true});
  try{
    press(sw);
    assert.deepEqual([...select.options].map(o=>o.value),['light']);
    assert.equal(select.value,'light');
    assert(!sw.querySelector('canvas'));
    press(sw);press(sw);
    assert.equal(saves.at(-1).appearance.theme,'light');
    assert.equal(d.documentElement.dataset.theme,'light');
  }finally{w.matchMedia=matchMedia;}
}
(async()=>{
  run(read('../market/vendor/klinecharts.min.js'));
  for(const file of ['watch-groups','features','overview','guidance','app']){
    run(read('ui/'+file+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  }
  run('workspace=structuredClone(defaults);loadWatchGroups();ensureTabs();installControls()');
  checkThemePicker();
  console.log('PASS theme groups, defaults, explicit choice, keyboard navigation, settings and reduced motion');
  const mode=$('candle-color-mode');
  assert(mode,'custom candles belong to chart appearance');
  const mixed=$('mixed-pnl-colors');
  assert(mixed?.closest('.row').hidden,'fixed palettes do not need another color setting');
  set(mode.id,'market');
  assert(!mixed.closest('.row').hidden);
  assert.equal(mixed.value,'red');
  set(mixed.id,'green');
  assert.equal(saves.at(-1).appearance.mixedPnlColors,'green');
  assert(run('isRedUp("ashare")&&!isRedUp("alpaca")'));
  set(mode.id,'custom');
  const palette=()=>run('candlePalette("ashare")');
  press($('candle-up'));
  const mixer=$('candle-mixer');
  assert(!mixer.hidden);
  press(mixer.querySelector('[data-color="#387eff"]'));
  assert.equal(palette().up,'#387eff');
  const red=mixer.querySelector('input[type=range]');
  red.value='33';
  red.dispatchEvent(new w.Event('input'));
  assert.equal($('candle-up-hex').value,'#217EFF');
  red.dispatchEvent(new w.Event('change'));
  assert.equal(palette().up,'#217eff');
  press($('candle-up'));assert(mixer.hidden);
  set('candle-up-hex','#2185dc','input');set('candle-down-hex','ffa340','input');
  assert.equal(palette().up,'#2185dc');assert.equal(palette().down,'#ffa340');
  assert.equal(saves.at(-1).appearance.candleColors.down,'#ffa340');
  set('candle-down-hex','invalid','input');
  assert.equal(palette().down,'#ffa340');
  run('settingsPanel()');
  assert.equal($('candle-color-mode').value,'custom');
  assert.equal($('mixed-pnl-colors').value,'green');
  assert(!$('mixed-pnl-colors').closest('.row').hidden,'custom candles preserve the market quote palette');
  assert.equal($('candle-down-hex').value,'#FFA340');
  press($('candle-swap'));
  assert.equal(palette().up,'#ffa340');
  assert(run('isRedUp("ashare")&&!isRedUp("alpaca")'),'keep list and P&L direction convention');
  run('const demo=klinecharts.init($("chart"));applyChartStylesTo(demo,"alpaca",true)');
  const styles=run('demo.getStyles()');
  assert.equal(styles.candle.bar.upColor,'#ffa340');
  assert.equal(styles.candle.bar.downWickColor,'#2185dc');
  assert.equal(styles.candle.priceMark.last.downColor,'#2185dc');
  assert.equal(styles.indicator.bars[0].upColor,'#ffa340');
  run('const examplePlot=element("div");mountHeroChart(examplePlot,{style:"candle",source:"ashare",series:[[1,3],[2,2]],bars:[{open:2,close:3,low:1,high:4},{open:3,close:2,low:1,high:4}]})');
  assert.match(run('examplePlot.innerHTML'),/#ffa340/);assert.match(run('examplePlot.innerHTML'),/#2185dc/);
  set('candle-color-mode','red');
  assert($('mixed-pnl-colors').closest('.row').hidden);
  assert.equal(palette().up,run('getThemeMeta(workspace.appearance.theme).red'));
  set('candle-color-mode','custom');assert.equal(palette().up,'#ffa340');
  run('workspace.appearance.candleColors.up="invalid"');
  assert.equal(palette().up,run('getThemeMeta(workspace.appearance.theme).red'));
  run('settingsPanel("sources")');await pause(12);
  const help=$('source-help');
  assert(help&&help===help.parentElement.lastElementChild);
  assert.match(help.parentElement.textContent,/新增数据源/);
  const before=requests.length;
  press(help);
  assert.equal(help.getAttribute('aria-expanded'),'true');
  assert(!$('source-yahoo-search'));
  const info=[];
  for(let i=0;i<10&&$('guide-next');i++){
    assert($('source-guide').querySelector('.guide-ring'));
    info.push($('source-guide').textContent);
    press($('guide-next'));
  }
  assert(info.length>=4);
  for(const item of ['Yahoo','IEX','API Key ID','API Secret','自定义','测试'])assert(info.join('').includes(item),item);
  assert.equal(before,requests.length,'help does not request data');
  assert(!$('source-guide')&&$('panel').open);
  assert.equal(help.getAttribute('aria-expanded'),'false');
  press(help);
  w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert(!$('source-guide')&&$('panel').open);
  const card=d.querySelector('.src-card');
  [...card.querySelectorAll('button')].find(b=>b.textContent==='测试').click();
  await pause(20);
  assert.match(card.textContent,/连通正常/);
  run('markets.yahoo=sourceTemplates.yahoo;venueShort.yahoo="Yahoo";openAlpacaKey()');
  $('source-yahoo-search').click();
  assert.equal(d.querySelector('.search-tab[aria-pressed=true]').textContent,'Yahoo');
  run('delete markets.yahoo;openAlpacaKey()');
  assert(!$('source-yahoo-search'),'do not offer a disabled provider');
  run('workspace.watch=[{source:"alpaca",symbol:"MSFT"}];workspace.positions={};openPortfolioPanel()');
  press($('portfolio-add'));
  set('portfolio-qty','5','input');
  press(d.querySelector('.portfolio-page .actions .primary'));
  assert.equal(run('workspace.positions["alpaca:MSFT"].qty'),5);
  assert.equal($('portfolio').dataset.page,'list');
  press(d.querySelector('.portfolio-row .layer-opts button'));
  assert.equal($('portfolio').dataset.page,'edit');
  run('window.savePositionFromMenuBar({key:"alpaca:MSFT",remove:true})');
  assert.equal($('portfolio').dataset.page,'list');
  assert.deepEqual(errors,[]);
  console.log('PASS custom candle palette, chart and grid, overview, source help, local test results and keyless search');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
