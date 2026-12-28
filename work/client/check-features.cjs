const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const dir='work/client/staged/Klync.app/Contents/Resources/web/';
let saved, errors=[];
const data=Array.from({length:100},(_,i)=>({timestamp:1750000000000+i*3600000,open:98,low:96,high:105,close:100,volume:80}));
function boot(){
  const dom=new JSDOM(fs.readFileSync(dir+'index.html','utf8'),{runScripts:'outside-only',pretendToBeVisual:true,url:'file:///tmp/client/index.html'});
  const w=dom.window;w.structuredClone=structuredClone;
  w.HTMLCanvasElement.prototype.getContext=function(){return this.ctx??=new Proxy({canvas:this,measureText:t=>({width:String(t).length*7}),createLinearGradient:()=>({addColorStop(){}}),getLineDash:()=>[],getImageData:()=>({data:[]})},{get:(o,k)=>k in o?o[k]:(()=>{})});};
  Object.defineProperty(w.HTMLElement.prototype,'clientWidth',{get(){return 800;}});
  Object.defineProperty(w.HTMLElement.prototype,'clientHeight',{get(){return 420;}});
  w.ResizeObserver=class{observe(){}disconnect(){}unobserve(){}};w.matchMedia=()=>({matches:false,addListener(){},removeListener(){}});
  w.WebSocket=class{close(){}send(){}};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.webkit={messageHandlers:{workspace:{postMessage:async r=>{
    if(r.action==='load')return structuredClone(saved||{});
    if(r.action==='save')saved=structuredClone(r.value);
    return true;
  }},marketBars:{postMessage:async r=>({bars:structuredClone(data),more:false,label:r.source})}}};
  w.addEventListener('error',e=>errors.push(e.message));
  const evaluate=s=>vm.runInContext(s,dom.getInternalVMContext());
  for(const file of ['chart.js','watch-groups.js','features.js','app.js'])evaluate(fs.readFileSync(dir+file,'utf8'));
  return {w,evaluate};
}
const pause=()=>new Promise(r=>setTimeout(r,65));
(async()=>{
  let {w,evaluate:e}=boot();await pause();
  assert(e('toolsReady'));assert.equal(e('klinecharts.getSupportedOverlays().length'),16);
  assert.equal(e('Object.keys(drawNames).length'),16);assert.equal(e('document.querySelectorAll(".watch-row").length'),6);
  const names=e('klinecharts.getSupportedIndicators().join(",")').split(',');
  console.log('registered instruments',16,'drawings,',names.length,'indicators');
  for(const name of names){
    const ok=e("(()=>{let name="+JSON.stringify(name)+";if(!workspace.indicators[name]){workspace.indicators[name]={placement:priceIndicators.has(name)?'main':'sub'};addIndicator(name);}return chart.getIndicators({id:'local_'+name}).length})()");
    assert.equal(ok,1,name);
    const actual=e("chart.getIndicators({id:'local_"+name+"'})[0].calcParams");
    assert.deepEqual(Array.from(actual||[]),Array.from(e("defaultIndicatorParams['"+name+"']||[]")),name+' parameter preview');
    if(name!=='VOL')e("chart.removeIndicator({id:'local_"+name+"'});delete workspace.indicators['"+name+"']");
  }
  e(`showIndicators();document.getElementById('close-panel').click(); settingsPanel();closePanel();drawPanel();closePanel();
    for(const name of klinecharts.getSupportedOverlays()){beginDrawing(name,'测试');if(!drawing.id)throw Error(name);leaveDrawing();}
    const owner=view;const pts=[{timestamp:1750018000000,value:98},{timestamp:1750036000000,value:102}];
    const opt=overlayOptions(view,'segment',workspace.pen,'');const id=chart.createOverlay({...opt,points:pts});
    opt.onDrawEnd({overlay:chart.getOverlays({id})[0]});
    changeFavorite({source:'alpaca',symbol:'NVDA'});`);
  assert.equal(saved.drawings['binance:ETH/USDT'].length,1);
  assert(saved.watch.some(v=>v.symbol==='NVDA'));
  e("period='15m';show()");await pause();assert.equal(e('chart.getOverlays().length'),1,'period');
  e("switchTo({source:'alpaca',symbol:'AAPL'})");await pause();assert.equal(e('chart.getOverlays().length'),0,'isolation');
  e("switchTo({source:'binance',symbol:'ETH/USDT'})");await pause();assert.equal(e('chart.getOverlays().length'),1);
  e("settingsPanel();workspace.appearance.axis='logarithm';workspace.appearance.candle='ohlc';workspace.appearance.theme='dark';applyAppearance();saveWorkspace();closePanel()");
  assert.equal(e("chart.getYAxes({paneId:'candle_pane'})[0].name"),'logarithm');
  assert.equal(e("chart.getStyles().candle.type"),'ohlc');
  e("layers();chart.removeOverlay({id:drawingList()[0].id});undoDrawing();closeObjectTree()");
  assert.equal(e('chart.getOverlays().length'),1);
  e(`indicatorOptions('VOL');
    document.querySelector('.indicator-add').click();
    document.querySelector('[data-ind-color=line3] .indicator-param').value='55';
    document.querySelector('[data-ind-color=line3] .candle-swatch').click();
    document.querySelector('#indicator-mixer [data-color="#387eff"]').click();
    document.querySelector('[data-ind-color=downColor] .candle-swatch').click();
    document.querySelector('#indicator-mixer [data-color="#ff9847"]').click();
    document.querySelector('#panel-body .actions .primary').click()`);
  assert.equal(saved.indicators.VOL.colors.downColor,'#ff9847');
  delete saved.watchGroups;delete saved.activeGroup; // Load a real 1.1-shaped workspace.
  e('stop();');w.close();({w,evaluate:e}=boot());await pause();
  assert.equal(e('chart.getOverlays().length'),1,'restart');
  assert.equal(e('workspace.watch.length'),7);
  assert.equal(e('chart.getStyles().candle.type'),'ohlc');
  assert.equal(e("chart.getIndicators({id:'local_VOL'})[0].styles.bars[0].downColor"),'#ff9847','indicator color survives restart');
  assert.equal(e("chart.getIndicators({id:'local_VOL'})[0].calcParams.join()"),'5,10,20,55');
  assert.equal(e("chart.getIndicators({id:'local_VOL'})[0].styles.lines[3].color"),'#387eff','new row survives restart');
  assert.equal(e('findWatchGroup("us").members.length'),2,'old favorites are grouped by market');
  const openGroups=()=>{
    const current=w.document.querySelector('.group-pill[aria-pressed=true]');
    current.dispatchEvent(new w.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
    Array.from(w.document.querySelectorAll('#ctx-menu button')).find(b=>b.textContent==='管理分组…').click();
  };
  const ctl=label=>Array.from(w.document.querySelectorAll('#panel-body label')).find(row=>row.firstChild.textContent===label).querySelector('input,select');
  const action=label=>{
    const menu=['重命名分组','删除分组'].includes(label);
    if(menu)w.document.querySelector('.group-browser .panel-link[aria-pressed=true]').dispatchEvent(new w.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
    Array.from(w.document.querySelectorAll(menu?'#panel #ctx-menu button':'#panel-body button')).find(button=>button.textContent===label).click();
  };
  openGroups();action('新建分组');ctl('新分组名称').value='跨市场观察';action('创建');
  const member=key=>w.document.querySelector('#panel-body [data-member="'+key+'"] input');
  member('alpaca:AAPL').click();member('binance:ETH/USDT').click();
  assert.equal(e('visibleAssets().length'),2);
  assert.equal(e('workspace.watch.length'),7);
  assert(e('findWatchGroup("us").members.includes("alpaca:AAPL")'));
  action('重命名分组');ctl('分组名称').value='重点';action('保存名称');assert.equal(e('findWatchGroup(workspace.activeGroup).name'),'重点');
  e('stop();');w.close();({w,evaluate:e}=boot());await pause();
  assert.equal(e('findWatchGroup(workspace.activeGroup).name'),'重点');
  assert.equal(e('document.querySelectorAll(".watch-row").length'),2);
  assert.equal(e('chart.getOverlays().length'),1);
  openGroups();action('删除分组');action('确认删除');
  assert.equal(e('workspace.watch.length'),7,'deleting a group preserves all favorites');
  assert.equal(e('visibleAssets().length'),7);
  e('closePanel();workspace.activeGroup="loose"');
  const ungrouped=Array.from(e('visibleAssets().map(assetKey)'));
  e('changeFavorite({source:"alpaca",symbol:"MSFT"})');
  // Preserve existing ungrouped defaults such as GOLD and USDCNY.
  assert.deepEqual(Array.from(e('visibleAssets().map(assetKey)')),[...ungrouped,'alpaca:MSFT']);
  e('workspace.activeGroup="us";changeFavorite({source:"alpaca",symbol:"AAPL"})');
  assert(!e('workspace.watchGroups.some(g=>g.members.includes("alpaca:AAPL"))'));
  e("workspace.positions['binance:ETH/USDT']={qty:2,cost:10};workspace.activeGroup='crypto';renderWatch()");
  openGroups();action('删除分组');
  w.document.querySelector('.remove-members input').click();
  w.document.querySelector('[data-remove-key="binance:BTC/USDT"] input').click();
  action('确认删除');await pause();
  e('stop()');w.close();({w,evaluate:e}=boot());await pause();
  assert.equal(e('workspace.activeGroup'),'all');
  assert(!e("findWatchGroup('crypto')"));
  assert(!e("workspace.watch.some(a=>assetKey(a)==='binance:ETH/USDT')"));
  assert(e("workspace.watch.some(a=>assetKey(a)==='binance:BTC/USDT')"));
  assert.equal(e("workspace.positions['binance:ETH/USDT'].qty"),2);
  assert.deepEqual(errors,[]);console.log('legacy migration, cross-group membership, filtering, rename/delete and restart validated');
  await pause();e('stop();');w.close();
})().catch(e=>{console.error(e.message,e.stack.split('\n').slice(1,4).join('\n'));process.exit(1)});
