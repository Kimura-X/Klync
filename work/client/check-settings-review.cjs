// Offline UI checks. Execute the actual catalog, tab and editor functions with a tiny DOM.
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const code=['features.js','app.js'].map(name=>fs.readFileSync(__dirname+'/ui/'+name,'utf8')).join('\n');
function extract(name){
  const start=code.indexOf('function '+name+'(');
  assert.ok(start>=0,name);
  const first=code.indexOf('\n',start);
  return code.slice(start,code[first-1]==='}'?first:code.indexOf('\n}',first)+2);
}
const noop=()=>{}, dom={}, fields={}, controls={};
const element=(tag,textContent,className)=>({
  tag,textContent,className,children:[],classList:{toggle:noop},setAttribute:noop,
  append(...parts){this.children.push(...parts)},
  replaceChildren(...parts){this.children=parts},
  set value(v){this.raw=v},
  get value(){
    if(this.tag!=='select')return this.raw;
    const options=this.children.flatMap(c=>c.tag==='optgroup'?c.children:[c]);
    return options.some(c=>c.value===this.raw)?this.raw:'';
  }
});
const $=id=>dom[id]??=element(id==='source'?'select':'div');
const pane={source:'ashare',symbol:'600519',period:'1d'};
const tab={layout:'1',activePane:0,panes:[{...pane},{source:'binance',symbol:'ETH/USDT',period:'1d'}]};
const calls=[], saved=[], opened=[];
const ctx=vm.createContext({
  liveBatchBusy:{},wsLastTick:new Map([['ashare:600519',1]]),watchStreamSig:'old',quoteResets:0,
  window:{renderPeriodBar:noop,paperDesk:{sync:noop,clearQuotes:()=>ctx.quoteResets++}},document:{createElement:element,querySelector:()=>null},AbortController,structuredClone,
  workspace:{appearance:{zone:'market'},tabs:[tab]},markets:{ashare:{}},venueNames:{},venueShort:{},marketGroups:{},
  periods:{'1d':[1,'day','1D']},period:'1d',view:{...pane,abort:new AbortController()},chart:{},klinecharts:{dispose:noop},
  getActiveTab:()=>tab,saveWorkspace:()=>saved.push(structuredClone(tab)),renderWatch:noop,renderTabBar:noop,
  disposeMultiGrid:noop,leaveDrawing:noop,resetTools:noop,stop:noop,syncWatchStreams:noop,status:noop,notify:noop,
  formatAssetLabel:(_,sym)=>sym,element,$,multiGridInstances:[],sourceTemplates:{},assetDisplayName:()=>'',spotMetals:new Set(),
  applyAppearance:()=>{if(ctx.view)assert.ok(ctx.chartZone())},setChartState:(s,msg)=>calls.push([s,msg]),
  show:()=>{ctx.syncActiveTabPaneFromControls($('source').value,$('symbol').value,ctx.period);opened.push({...tab.panes[0]})},
  openPanel:()=>element('div'),row:(root,name,input)=>{fields[name]=input},settingsPanel:noop,actions:noop,
  button:(label,click)=>{controls[label]=click;return element('button')},backendCall:async payload=>{calls.push(payload);return {}}
});
const names=['invalidateLiveQuotes','applySourceCatalog','activateCurrentTab','showUnavailableSource','unavailableSourceMessage','switchTo',
  'chartZone','focusGridPane','mountGridPane','paneCountForLayout','isMultiGridActive','syncActiveTabPaneFromControls',
  'drawNav','periodsForAsset','periodAllowed','validPeriod','buildSourceKindSelect','openSourceEditor','dropdown','checkbox'];
vm.runInContext(names.map(extract).join('\n'),ctx);

const cn={id:'ashare',name:'沪深',tickers:['600519'],periods:['1d']};
const crypto={id:'binance',name:'币安',tickers:['ETH/USDT'],periods:['1d']};
ctx.applySourceCatalog([crypto,{...cn,enabled:false}]);
assert.equal(ctx.liveBatchBusy,null);
assert.equal(ctx.wsLastTick.size,0);
assert.equal(ctx.watchStreamSig,'');
assert.equal(ctx.quoteResets,1);
assert.deepEqual(calls.at(-1)[0],'error');
assert.match(calls.at(-1)[1],/停用/);
assert.equal($('source').value,'');
assert.equal(ctx.view.source,'ashare');
ctx.view=null;
ctx.activateCurrentTab(); // restart with persisted inactive source
ctx.switchTo(pane);
assert.equal(saved.length,0);
assert.equal(opened.length,0);
assert.deepEqual(tab.panes[0],pane);
ctx.applySourceCatalog([crypto,cn]);
assert.deepEqual(opened.at(-1),pane);
assert.equal($('chart-retry').textContent,'重新加载');
ctx.applySourceCatalog([crypto]); // removed entirely
tab.layout='2h';
const cell=element('div');
ctx.mountGridPane(0,pane,cell);
ctx.focusGridPane(0);
assert.match(cell.children.at(-1).textContent,/停用/);
assert.equal($('source').value,'');
assert.deepEqual(saved.at(-1).panes[0],pane);
ctx.focusGridPane(1);
assert.equal($('source').value,'binance');
tab.activePane=0;tab.layout='1';
ctx.applySourceCatalog([{...crypto,enabled:false}]);
assert.equal(Object.keys(ctx.markets).length,0);

(async()=>{
  for(const [kind,group] of [['forex','forex'],['crypto_index','index']]){
    const seed={kind,group,id:kind,name:'original',tickers:['ABC'],periods:['1d'],zone:'UTC'};
    ctx.sourceTemplates[kind]=seed;
    ctx.openSourceEditor(seed,[seed]);
    assert.equal(fields['数据来源'].value,kind);
    fields['显示名称'].value='Renamed';
    await controls['保存修改']();
    assert.equal(calls.at(-1).group,group);
    assert.equal(calls.at(-1).kind,kind);
    assert.equal(calls.at(-1).name,'Renamed');
  }
  console.log('PASS settings UI 40, 42: disable, restart, restore, grid and rename');
})().catch(e=>{console.error(e);process.exitCode=1});
