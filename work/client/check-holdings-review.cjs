// Offline WKWebView integration tests. Run with Node and jsdom, no live workspace or requests.
'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const {JSDOM}=require('jsdom');
const source=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const messages=[],menuPosts=[],errors=[];
const base=Date.UTC(2026,11,14,1);
const candle=(timestamp,close)=>({timestamp,open:100,high:close,low:99,close,volume:100});
const initial=Array.from({length:20},(_,i)=>candle(base-(19-i)*3600000,100));
let feed=initial;
function boot(menu){
  const dom=new JSDOM(source(menu?'ui/menubar.html':'ui/index.html'),{runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,run=code=>vm.runInContext(code,dom.getInternalVMContext());
  const timers=new Map();let id=0;
  w.setInterval=(fn,ms)=>{timers.set(++id,{fn,ms,left:ms});return id;};
  w.clearInterval=k=>timers.delete(k);
  const second=()=>{for(const t of timers.values())if((t.left-=1000)<=0){t.fn();t.left=t.ms;}};
  w.structuredClone=structuredClone;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose?.();};
  w.HTMLCanvasElement.prototype.getContext=function(){return this.ctx??=new Proxy({
    canvas:this,measureText:v=>({width:String(v).length*7}),createLinearGradient:()=>({addColorStop(){}}),getLineDash:()=>[]
  },{get:(o,k)=>k in o?o[k]:()=>{}});};
  for(const [key,n] of [['clientWidth',330],['clientHeight',225]])Object.defineProperty(w.HTMLElement.prototype,key,{get(){return n;}});
  w.ResizeObserver=class{observe(){}disconnect(){}unobserve(){}};
  w.matchMedia=()=>({matches:false,addListener(){},removeListener(){}});
  w.WebSocket=class{close(){}send(){}};
  w.webkit={messageHandlers:{
    workspace:{postMessage:async data=>{messages.push(structuredClone(data));return true;}},
    marketBars:{postMessage:async req=>({bars:structuredClone(feed),label:req.source,more:false})},
    menubar:{postMessage:data=>menuPosts.push(structuredClone(data))}
  }};
  w.addEventListener('error',event=>errors.push(event.message));
  run(source('../market/vendor/klinecharts.min.js'));
  if(menu)run(source('ui/menubar.js'));
  else{
    run(source('ui/watch-groups.js'));
    run(source('ui/features.js'));
    run(source('ui/app.js').replace(/\bstartWorkspace\(\);\s*$/,''));
    run('workspace=structuredClone(defaults);workspace.watchGroups=[];workspace.activeGroup="all";refreshWatchQuotes=async()=>{};');
  }
  return {w,run,second,timers,el:id=>w.document.getElementById(id)};
}

function checkHoldingColors(){
  const main=boot(false),menu=boot(true);
  const sync=code=>{
    main.run(code+';syncMenuBarNow()');
    menu.w.renderMenuBar(messages.findLast(x=>x.action==='menubar_sync').payload);
  };
  const summary=menu.el('mb-summary');
  const check=(today,total)=>{
    // The tray's up/down classes mean green/red, including when red means a gain.
    const values=summary.querySelectorAll('.kpi-val');
    for(const [i,color] of [today,total].entries()){
      const cls={green:'up',red:'down'}[color];
      for(const dir of ['up','down']){
        assert.equal(values[i].classList.contains(dir),dir===cls,values[i].textContent+' should be '+color);
        assert.equal(values[i].closest('.kpi').classList.contains('glow-'+dir),dir===cls);
      }
    }
  };
  try{
    sync(`workspace.appearance.colors='market';
      const cn={source:'ashare',symbol:'610001'},us={source:'alpaca',symbol:'TEST'};
      workspace.watch=[us,cn];
      workspace.watchGroups=[{id:'cn',name:'A 股',members:[assetKey(cn)]}];
      workspace.positions={[assetKey(cn)]:{qty:200,cost:12}};
      quoteBook.set(assetKey(cn),{price:10,prev:10.25,session:'竞价'});
      quoteBook.set(assetKey(us),{price:9,prev:10})`);
    check('green','green'); // A watched US stock without a position must not influence the totals.
    assert.match(summary.textContent,/-¥50\.00/);
    menu.el('mb-tabs').children[1].click();
    assert(summary.querySelector('.breadth-bar.red-up'));
    assert(menu.el('mb-list').querySelector('.pct-pill.up'));
    sync("quoteBook.get(assetKey(cn)).price=11");
    check('red','green');
    summary.querySelector('.kpi.clickable').click();
    assert(menu.el('mp-list').querySelector('.pos-row-pnl.up'));
    sync("workspace.appearance.colors='default'");
    assert(menu.el('mp-list').querySelector('.pos-row-pnl.down'));
    menu.el('mp-back').click();
    check('green','red');
    assert(!summary.querySelector('.breadth-bar.red-up'));
    sync("workspace.appearance.colors='red'");
    check('red','green');
    sync("workspace.appearance.colors='market';workspace.positions[assetKey(us)]={qty:1,cost:10}");
    check('red','green');
    menu.el('mb-tabs').children[0].click();
    check('red','green');
    const amounts=()=>[...summary.querySelectorAll('.kpi-val')].map(v=>v.textContent);
    assert.match(summary.querySelector('.kpi-val').title,/红盈绿亏/);
    assert(summary.querySelector('.breadth-bar.red-up'));
    const breadth=()=>summary.querySelector('.kpi-foot').textContent;
    const counts=breadth();
    const before=amounts();
    const checkPortfolio=redUp=>{
      main.run('openPortfolioPanel()');
      const stats=main.el('portfolio').querySelector('.portfolio-stats');
      assert.equal(stats.classList.contains('red-up'),redUp);
      const [value,today,total]=stats.querySelectorAll('strong');
      assert.equal(value.className,'');
      assert(today.classList.contains('positive')&&total.classList.contains('negative'));
      assert.deepEqual([today.textContent,total.textContent],before);
    };
    checkPortfolio(true);
    main.el('portfolio-settings').click();
    const pref=main.el('mixed-pnl-colors');
    assert.equal(pref.value,'red');
    pref.value='green';pref.dispatchEvent(new main.w.Event('change'));
    menu.w.renderMenuBar(messages.findLast(x=>x.action==='menubar_sync').payload);
    check('green','red');
    assert.deepEqual(amounts(),before);
    assert.match(summary.querySelector('.kpi-val').title,/绿盈红亏/);
    assert(!summary.querySelector('.breadth-bar.red-up'));
    assert.equal(breadth(),counts);
    checkPortfolio(false);
    main.run('closePanel()');
    menu.el('mb-tabs').children[1].click();
    check('red','green'); // An A-share group still follows its own market.
    menu.el('mb-tabs').children[0].click();
    sync("workspace.watch.reverse();workspace.appearance.pnlCurrency='USD'");
    check('green','red');
    // Only CN has a prior close, only US has a cost basis. Both cards keep the mixed palette.
    sync('quoteBook.get(assetKey(us)).prev=null;workspace.positions[assetKey(cn)].cost=0');
    check('green','red');
    sync("workspace.appearance.colors='red'");
    check('red','green');
    sync("workspace.appearance.colors='market';workspace.appearance.mixedPnlColors='red'");
    check('red','green');
    sync('workspace.appearance.privacyMode=true');
    check('neutral','neutral');
    assert.equal(summary.querySelector('.kpi-val').title,'');
    sync('workspace.appearance.privacyMode=false;quoteBook.get(assetKey(cn)).prev=null');
    check('neutral','green');
    sync('delete workspace.positions[assetKey(cn)];quoteBook.get(assetKey(us)).prev=10');
    check('red','red');
    sync('quoteBook.get(assetKey(us)).price=10');
    check('neutral','neutral');
    sync('quoteBook.get(assetKey(us)).price=11;workspace.appearance.privacyMode=true');
    check('neutral','neutral');
    assert([...summary.querySelectorAll('.kpi-val')].every(v=>v.textContent==='••••'));
  }finally{main.w.close();menu.w.close();}
}

function checkSummaryButtons(){
  const menu=boot(true),summary=menu.el('mb-summary');
  try{
    const sync=price=>menu.w.renderMenuBar({items:[{key:'alpaca:TEST',source:'alpaca',symbol:'TEST',price,prev:100,
      pos:{qty:1,cost:100,todayPnl:price-100,totalPnl:price-100,currency:'USD'}}]});
    sync(101);
    const ccy=summary.querySelector('.kpi-ccy'),eye=summary.querySelector('.kpi-eye');
    const start=menuPosts.length,label=ccy.firstChild,icon=eye.firstChild;
    ccy.focus();
    sync(102);sync(103);
    assert(ccy.isConnected&&eye.isConnected,'a quote must not replace the pressed controls');
    assert(icon.isConnected,'ordinary ticks keep the eye SVG');
    assert.equal(menu.w.document.activeElement,ccy);
    assert.equal(summary.querySelector('.kpi-val').textContent,'+$3.00');
    ccy.click();
    assert(label.isConnected&&label.data==='¥','a currency change preserves the pressed text node');
    eye.focus();sync(104);
    assert.equal(menu.w.document.activeElement,eye);
    eye.click();sync(105);
    assert.equal(summary.querySelector('.kpi-val').textContent,'••••');
    eye.click();
    assert.notEqual(summary.querySelector('.kpi-val').textContent,'••••');
    assert.deepEqual(menuPosts.slice(start),[{action:'set_pnl_currency',currency:'CNY'},
      {action:'toggle_privacy'},{action:'toggle_privacy'}]);
    summary.querySelector('.clickable').click();
    const posLabel=menu.el('mp-ccy').firstChild,posIcon=menu.el('mp-eye').firstChild;
    sync(106);menu.el('mp-ccy').click();
    assert(posIcon.isConnected&&posLabel.isConnected&&posLabel.data==='$');
    menu.el('mp-back').click();
    menu.w.renderMenuBar({items:[]});
    assert.match(summary.textContent,/盘面强弱/);
    assert.doesNotMatch(summary.textContent,/盈亏/);
  }finally{menu.w.close();}
}

function checkPositionEntry(){
  const menu=boot(true),el=menu.el;
  const held={key:'alpaca:AAA',source:'alpaca',symbol:'AAA',price:105,pos:{qty:4,cost:100}};
  const other={key:'alpaca:BBB',source:'alpaca',symbol:'BBB',price:42};
  const sync=items=>menu.w.renderMenuBar({items:structuredClone(items)});
  const choose=key=>{
    el('mp-sym').value=key;
    el('mp-sym').dispatchEvent(new menu.w.Event('change'));
  };
  const blank=()=>{
    assert.equal(el('mp-sym').value,'','management opens without selecting a holding');
    assert.equal(el('mp-qty').value,'');assert.equal(el('mp-cost').value,'');
    assert(el('mp-save').disabled&&el('mp-clear').disabled);
    assert(!el('mp-list').querySelector('.is-active'));
    assert(![...el('mp-sym').options].some(o=>o.value===held.key));
    assert(el('mb-copy-ai').disabled);
  };
  try{
    sync([held,other]);
    el('mb-pos-link').click();blank();
    choose(other.key);el('mp-qty').value='3';
    sync([held,{...other,price:45}]);
    assert.equal(el('mp-qty').value,'3','quotes preserve new entries');
    assert.match(el('mp-cur-price').textContent,/45/);
    const row=el('mp-list').querySelector('.pos-row'),pnl=row.querySelector('.pos-row-pnl');
    row.dispatchEvent(new menu.w.MouseEvent('mousedown',{bubbles:true,button:0}));
    sync([{...held,pos:{...held.pos,totalPnl:20}},other]);
    assert(pnl.isConnected,'a quote between press and release must not replace the holding');
    assert.match(pnl.textContent,/20\.00/);
    row.click();
    assert.equal(el('mp-sym').value,held.key);
    assert(el('mp-sym').disabled&&!el('mp-clear').disabled);
    assert.equal(el('mp-qty').value,'4');assert.equal(el('mp-cost').value,'100');
    el('mp-new').click();blank();
    el('mp-back').click();
    el('mb-more-btn').click();el('m-portfolio').click();blank();
    choose(other.key);el('mp-qty').value='7';
    // If another window adds this symbol, a pending add must never become an edit.
    sync([held,{...other,pos:{qty:8,cost:41}}]);
    blank();assert(el('mp-sym').disabled);
    el('mp-back').click();el('mb-total').click();blank();
    el('mp-list').lastElementChild.click();
    assert.equal(el('mp-qty').value,'8');
    sync([held,other]);blank();
    el('mp-back').click();
    el('mb-list').querySelector('.pos-badge').click();
    assert.equal(el('mp-qty').value,'4');
    el('mp-back').click();
    el('mb-list').querySelector('.pos-add').click();
    assert.equal(el('mp-sym').value,other.key);
    assert.equal(el('mp-qty').value,'');
    sync([]);blank();
  }finally{menu.w.close();}
}

function checkGroupBreadth(menu){
  const items=Array.from({length:15},(_,i)=>({
    key:'ashare:'+i,source:'ashare',symbol:String(610000+i),groups:['cn','other'],redUp:true,
    prev:100,price:i<2?101:i===2?100:99,pct:i<2?1:i===2?0:-1,pos:i?null:{qty:1,cost:100}
  }));
  const update=patch=>{
    Object.assign(items[2],patch);
    menu.w.renderMenuBar({items:[...items,{...items[0],key:'other',groups:['other']},
      {...items[0],key:'holding-only',watched:false}]});
  };
  const card=()=>menu.el('mb-summary').firstElementChild;
  const foot=()=>card().querySelector('.kpi-foot').textContent;
  const list=menu.el('mb-list');
  const third=()=>list.children[2].querySelector('.pct-pill');
  menu.w.renderMenuBar({groups:[{id:'cn',name:'A 股'},{id:'other',name:'其他'}]});
  update({});
  menu.el('mb-tabs').children[1].click();
  assert.equal(list.childElementCount,15);
  assert.equal(list.querySelectorAll('.pct-pill.down').length,2,'a flat quote cannot use the rising color');
  assert.equal(third().textContent,'0.00%');
  assert.equal(foot(),'↑2 ↓12 平1');
  const pill=third();
  update({price:101,pct:1});
  assert.equal(foot(),'↑3 ↓12');
  assert.equal(third(),pill,'live updates reuse the same row');
  assert.equal(list.querySelectorAll('.pct-pill.down').length,3);
  update({price:100.003,pct:0});
  assert.equal(foot(),'↑3 ↓12','a rounded zero cannot hide an actual gain');
  assert.equal(third().textContent,'+0.003%');
  update({price:101,pct:null,redUp:false});
  assert.equal(foot(),'↑3 ↓12','valid A-share last and previous close can supply a missing percent');
  assert(third().classList.contains('up'));
  update({price:null,pct:null});
  assert.equal(foot(),'↑2 ↓12 缺1');
  assert.equal(third().textContent,'—');
  update({price:100,pct:-0});
  assert.equal(foot(),'↑2 ↓12 平1');
  assert.equal(third().className,'pct-pill');
  menu.run('openDetailView(visibleItems()[2])');
  assert.equal(menu.el('md-pct').className,'pct-pill');
  assert.equal(menu.el('md-pct').textContent,'0.00%');
  menu.el('mb-back').click();
  items[0].pos=null;
  update({price:99,pct:-1});
  assert.equal(card().querySelector('.kpi-val').textContent,'2 涨 · 13 跌');
  menu.el('mb-search').value='610002';
  menu.el('mb-search').dispatchEvent(new menu.w.Event('input'));
  update({price:100,pct:0});
  assert.equal(foot(),'平1');
  assert.equal(card().querySelector('.breadth-up').style.width,'0%');
  assert.equal(card().querySelector('.breadth-down').style.width,'0%');
  menu.el('mb-search').value='';
  menu.el('mb-search').dispatchEvent(new menu.w.Event('input'));
  menu.el('mb-tabs').children[0].click();
}

async function checkBreadthRefresh(menu){
  const stream=boot(false),e=stream.run;
  let now=base;
  stream.w.Date.now=()=>now;
  const sync=()=>{
    e('scheduleMenuBarSync(true)');
    menu.w.renderMenuBar(messages.findLast(x=>x.action==='menubar_sync').payload);
  };
  const totals=()=>menu.el('mb-summary').querySelector('.kpi-foot').textContent;
  const rising=()=>[...menu.el('mb-list').children].filter(row=>row.querySelector('.pct-pill.up')).map(row=>row.querySelector('.sym').textContent);
  try{
    e(`
      markets.ashare=sourceTemplates.ashare;
      workspace.appearance.colors="green";
      workspace.watch=Array.from({length:15},(_,i)=>({source:"ashare",symbol:String(610000+i),name:"样本"+i}));
      workspace.watchGroups=[{id:"cn",name:"A 股",members:workspace.watch.map(assetKey)}];
      workspace.positions={[assetKey(workspace.watch[0])]:{qty:1,cost:100}};
      const stock=workspace.watch[2],key=assetKey(stock);
      for(const [i,it] of workspace.watch.entries()){
        applyLiveTick(assetKey(it),it,i<3?101:99,i===2?null:100,null);
      }
    `);
    sync();
    menu.el('mb-tabs').children[1].click();
    assert.equal(totals(),'↑2 ↓12 缺1');
    now+=1000;
    e('applyLiveTick(key,stock,101,100,1)');
    const queued=e('menuBarSyncTimer!==null');
    sync();
    assert.equal(totals(),'↑3 ↓12');
    assert.deepEqual(rising(),['样本0','样本1','样本2']);
    const foot=()=>menu.el('mb-summary').querySelector('.kpi-foot');
    assert(foot().title.includes(rising().join('、')),'the breakdown identifies the stocks counted as rising');
    menu.w.renderMenuBar({privacyMode:true});
    assert(!foot().title.includes(rising()[0]),'privacy mode only exposes counts in the breakdown');
    e('activeQuote(stock,{timestamp:Date.now()-60000,close:100})');
    sync();
    assert.equal(totals(),'↑3 ↓12','a late candle must not replace a fresh A-share snapshot');
    assert(queued,'the previous close arrived without a price move, refresh the tray');
    const bridge=stream.w.webkit.messageHandlers.workspace,send=bridge.postMessage;
    bridge.postMessage=data=>data.action==='backend'&&data.payload.op==='ashare_timeshare'
      ?Promise.resolve({preClose:101,points:[{price:99,time:'09:30'},{price:100,time:'09:31'}]}):send(data);
    await e('loadMenuBarChart({...stock,period:"ts"})');
    assert.equal(e('quoteBook.get(key).spark.length'),2);
    assert.equal(e('quoteBook.get(key).prev'),100,'a stale sparkline must not replace the snapshot reference');
    menu.w.timeshare=messages.findLast(x=>x.action==='menubar_chart_data').payload.timeshare;
    menu.run('renderTimeshareChart(window.timeshare,visibleItems()[2])');
    assert.match(menu.el('ts-tip').textContent,/\+1\.00%/,'the detail chart uses the same reference as the row');
    await stream.w.refreshWatchQuotes();
    assert.equal(e('quoteBook.get(key).prev'),100,'a background refresh also keeps the snapshot reference');
    now+=1000;
    e('applyLiveTick(key,stock,100,100,0)');
    sync();
    assert.equal(totals(),'↑2 ↓12 平1','a new tick still takes effect immediately');
    assert(foot().title.includes('平盘 1 · '+menu.el('mb-list').children[2].querySelector('.sym').textContent));
    now+=16000;
    e('activeQuote(stock,{timestamp:Date.now(),close:99})');
    sync();
    assert.equal(totals(),'↑2 ↓13','chart fallback resumes when the snapshot expires');
    menu.el('mb-tabs').children[0].click();
  }finally{stream.w.close();}
}

function checkGroupScroll(menu){
  const groups=[{id:'a',name:'分组甲'},{id:'b',name:'分组乙'}];
  const items=Array.from({length:32},(_,i)=>({
    source:'alpaca',symbol:'TEST'+i,key:'alpaca:TEST'+i,groups:[i%2?'b':'a'],price:100
  }));
  const list=menu.el('mb-list');
  const select=name=>[...menu.el('mb-tabs').children].find(b=>b.firstChild.textContent===name).click();
  const search=value=>{
    menu.el('mb-search').value=value;
    menu.el('mb-search').dispatchEvent(new menu.w.Event('input'));
  };
  menu.w.renderMenuBar({groups,items});
  list.scrollTop=310;
  select('分组甲');
  assert.equal(list.scrollTop,0,'a new group starts at the top');
  list.scrollTop=147;
  select('分组乙');
  assert.equal(list.scrollTop,0,'the second group must not inherit the first offset');
  list.scrollTop=63;
  select('全部');assert.equal(list.scrollTop,310);
  select('分组甲');assert.equal(list.scrollTop,147);
  list.scrollTop=165;
  menu.w.renderMenuBar({items:items.map(it=>({...it,price:101}))});
  assert.equal(list.scrollTop,165,'a quote update must not reapply an old offset');
  menu.el('mb-search-btn').click();
  search('TEST');assert.equal(list.scrollTop,0);
  list.scrollTop=45;
  select('分组乙');assert.equal(list.scrollTop,0);
  select('分组甲');assert.equal(list.scrollTop,45);
  select('分组乙');
  search('无匹配');assert.equal(list.scrollTop,0);
  menu.el('mb-search-btn').click();assert.equal(list.scrollTop,63);
  select('分组甲');assert.equal(list.scrollTop,165);
  menu.w.renderMenuBar({groups:[groups[1]]});
  assert.equal(list.scrollTop,310,'deleting the active group restores All');
  menu.w.renderMenuBar({groups});
  select('分组甲');assert.equal(list.scrollTop,0,'a removed group leaves no saved offset');
}

async function checkMiniHistory(){
  const main=boot(false),menu=boot(true),m=menu.run;
  const day=86400000, stock={source:'ashare',symbol:'SH600111',periods:['1d','1w']};
  const daily=Array.from({length:360},(_,i)=>candle(base-(359-i)*day,100+i));
  const calls=[];
  const deliver=async request=>{
    await main.w.loadMenuBarChart(request);
    const reply=messages.findLast(x=>x.action==='menubar_chart_data').payload;
    assert.equal(reply.reqId,request.reqId);
    menu.w.onMenuBarChartData(reply);
  };
  const count=()=>m('miniChart.getDataList().length');
  const first=()=>m('miniChart.getDataList()[0].timestamp');
  try{
    main.w.webkit.messageHandlers.marketBars.postMessage=async req=>{
      calls.push(req);
      if(req.refresh)return {bars:[candle(base,500)]};
      if(!req.before)return {bars:daily.slice(-180),more:true};
      // Overlap the cursor deliberately, as some sources return the boundary candle.
      return {bars:daily.slice(0,181),more:false};
    };
    menu.w.stock=stock;
    m('openDetailView(stock);requestDetailBars("1d")');
    await deliver(menuPosts.at(-1));
    assert.equal(count(),96);
    const recent=first();
    m('miniChart.setBarSpace(2);miniChart.scrollToDataIndex(0)');
    const page=menuPosts.at(-1);
    assert.equal(page.before,recent,'zooming out in the tray must request older daily bars');
    await deliver(page);
    assert.equal(count(),180);
    assert.equal(calls.length,1,'use the cached part of the first page before fetching older bars');
    assert.equal(first(),daily[180].timestamp);
    m('miniChart.scrollToDataIndex(0)');
    const older=menuPosts.at(-1);
    assert.equal(older.before,first());
    m('refreshMiniBars()');
    await deliver(menuPosts.at(-1));
    await deliver(older);
    assert.equal(calls.at(-1).before,String(older.before));
    assert.equal(count(),360);
    assert.equal(first(),daily[0].timestamp);
    assert.equal(m('miniChart.getDataList().at(-1).close'),500);
    assert.equal(m('detail.bars.at(-1).close'),500);
    const done=menuPosts.length;
    m('miniChart.scrollToDataIndex(0)');
    assert.equal(menuPosts.length,done,'stop at the end of history');
    assert.equal(main.run('getCachedBars("ashare","SH600111","1d").bars.length'),180);
    m('requestDetailBars("1d")');
    await deliver(menuPosts.at(-1));
    m('miniChart.scrollToDataIndex(0)');
    const delayed=menuPosts.at(-1);
    m('requestDetailBars("1w")');
    await deliver(menuPosts.at(-1));
    await deliver(delayed);
    assert.equal(m('detail.period'),'1w');
    assert.equal(count(),96,'a delayed daily page must not replace the weekly chart');
    // A stale cache opens immediately. Its late refresh must preserve a user's scroll.
    main.run('getCachedBars("ashare","SH600111","1d").ts-=30000');
    m('requestDetailBars("1d")');
    const index=messages.length;
    await main.w.loadMenuBarChart(menuPosts.at(-1));
    const [cached,fresh]=messages.slice(index).filter(x=>x.action==='menubar_chart_data');
    menu.w.onMenuBarChartData(cached.payload);
    m('miniChart.scrollToDataIndex(0)');
    await deliver(menuPosts.at(-1));
    const chart=m('miniChart');
    menu.w.onMenuBarChartData(fresh.payload);
    assert.equal(m('miniChart'),chart);
    assert.equal(count(),180);
    m('miniChart.scrollToDataIndex(0)');
    const failed=menuPosts.at(-1);
    menu.w.onMenuBarChartData({...failed,error:'offline'});
    assert.equal(count(),180);
    menu.w.Date.now=()=>Date.now()+3000;
    m('miniChart.scrollToDataIndex(0)');
    const retry=menuPosts.at(-1);
    assert.notEqual(retry.reqId,failed.reqId);
    assert.equal(retry.before,failed.before);
    await deliver(failed);
    assert.equal(count(),180,'ignore the original reply after retry');
    await deliver(retry);
    assert.equal(count(),360);
    console.log('PASS tray daily history, cached page, older bars, concurrent refresh, overlap and period changes');
  }finally{menu.w.close();main.w.close();}
}

(async()=>{
  const main=boot(false),menu=boot(true),e=main.run,m=menu.run;
  try{
    checkHoldingColors();
    checkSummaryButtons();
    checkPositionEntry();
    await checkMiniHistory();
    checkGroupBreadth(menu);
    await checkBreadthRefresh(menu);
    checkGroupScroll(menu);
    const context=el=>{
      const event=new menu.w.MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2});
      el.dispatchEvent(event);return event.defaultPrevented;
    };
    assert(context(menu.el('mb-list')),'suppress WebView page actions on the tray background');
    assert(!context(menu.el('mb-search')),'retain text editing in tray search');
    const last=action=>messages.findLast(x=>x.action===action).payload;
    const sync=()=>{e('syncMenuBarNow()');menu.w.renderMenuBar(last('menubar_sync'));};
    const button=text=>[...main.el('panel-body').querySelectorAll('button')].find(b=>b.textContent===text);
    const pos=()=>e('workspace.positions["hkstock:00700"]');
    const press=(w,el)=>el.dispatchEvent(new w.MouseEvent('pointerdown',{bubbles:true,button:0}));
    // #14 and #15. A saved position survives removal from favorites without being re-added.
    e('markets.hkstock=sourceTemplates.hkstock;workspace.appearance.pnlCurrency="CNY";'+
      'const hk={source:"hkstock",symbol:"00700"};workspace.watch=[hk,{source:"alpaca",symbol:"AAPL"},{source:"alpaca",symbol:"MSFT"}];'+
      'workspace.positions={"hkstock:00700":{qty:100,cost:300}};quoteBook.set(assetKey(hk),{price:310,prev:305});'+
      'quoteBook.set("alpaca:AAPL",{price:100,quoteAt:0});quoteBook.set("alpaca:MSFT",{price:90});');
    assert.equal(e('calcPositionMetrics(hk).currency'),'HKD');
    // A replay candle cannot supply either the live close or the daily reference.
    e('view={...hk,latest:{close:42},refClose:30};replayState={active:true};quoteBook.delete(assetKey(hk))');
    assert.equal(e('calcPositionMetrics(hk).value'),null);
    assert.equal(e('calcPositionMetrics(hk).totalPnl'),null);
    e('quoteBook.set(assetKey(hk),{price:310})');
    assert.equal(e('calcPositionMetrics(hk).todayPnl'),null);
    assert.equal(e('calcPositionMetrics(hk).totalPnl'),1000);
    e('view=null;replayState=null;quoteBook.set(assetKey(hk),{price:310,prev:305})');
    assert.equal(e('watchAndPositionAssets().length'),3);
    e('changeFavorite(hk);openPortfolioPanel()');sync();
    assert.equal(e('isFavorite(hk)'),false);
    assert.equal(e('watchAndPositionAssets().length'),3);
    assert.match(main.el('panel-body').textContent,/1 笔持仓.*925\.45/);
    const page=()=>main.el('portfolio').dataset.page;
    const tab=name=>main.el('portfolio-'+name).click();
    assert.equal(page(),'list');
    assert(!main.el('portfolio-symbol')&&!main.el('portfolio-privacy'));
    button('编辑').click();
    assert.equal(page(),'edit');
    assert.equal(main.el('portfolio-symbol').value,'hkstock:00700');
    assert(!main.el('portfolio-privacy')&&!button('编辑'));
    assert.match(menu.el('mb-summary').textContent,/925\.45/);
    assert.equal(m('visibleItems().length'),2);
    assert.equal(m('itemCcy({source:"hkstock",symbol:"00700"})'),'HKD');
    m('openPosView("hkstock:00700")');
    assert.match(menu.el('mp-calc').textContent,/925\.45/);
    // #16. Blank and negative quantities cannot remove the position via either editor or the bridge.
    const qty=main.el('panel-body').querySelector('input[type=number]');
    qty.value='';button('保存此笔持仓').click();
    assert.equal(pos().qty,100);
    assert.match(main.el('panel-body').textContent,/须为正数/);
    menu.el('mp-qty').value='-1';menu.el('mp-save').click();
    assert.equal(menuPosts.some(p=>p.action==='save_position'),false);
    assert.match(menu.el('mp-calc').textContent,/须为正数/);
    main.w.savePositionFromMenuBar({key:'hkstock:00700',qty:'',cost:0});
    assert.equal(pos().qty,100);
    // #17. Both editors react to the privacy toggle, including an already-open form.
    main.w.togglePrivacyMode();sync();
    for(const input of main.el('panel-body').querySelectorAll('input[type=number]')){
      assert.equal(input.value,'');assert.equal(input.disabled,true);
    }
    assert.doesNotMatch(main.el('panel-body').textContent,/925\.45|28,688|300|100/);
    assert.equal(menu.el('mp-qty').value,'');assert.equal(menu.el('mp-cost').value,'');
    assert.equal(menu.el('mp-save').disabled,true);assert.doesNotMatch(menu.el('mp-calc').textContent,/925\.45/);
    main.w.togglePrivacyMode();sync();
    assert.equal(menu.el('mp-qty').value,'100');
    // #18. Pointer press never deletes. Cancellation preserves the position, explicit confirmation removes it.
    const clear=button('清除当前标的持仓');
    press(main.w,clear);assert.equal(pos().qty,100);assert.equal(main.w.document.querySelectorAll('dialog[open]').length,1);
    clear.click();
    const modal=()=>main.w.document.querySelector('dialog[aria-label="删除持仓"]');
    modal().querySelector('button:not(.danger)').click();assert.equal(pos().qty,100);
    press(menu.w,menu.el('mp-clear'));assert.equal(menu.el('mp-confirm').open,false);
    menu.el('mp-clear').click();menu.el('mp-cancel').click();
    assert.equal(menuPosts.some(p=>p.action==='save_position'),false);
    menu.el('mp-list').querySelector('.pos-row-del').click();menu.el('mp-remove').click();
    assert.equal(menuPosts.at(-1).remove,true);
    main.w.savePositionFromMenuBar(menuPosts.at(-1));assert.equal(pos(),undefined);
    e('workspace.positions["hkstock:00700"]={qty:100,cost:300};openPortfolioPanel()');
    tab('settings');
    assert(main.el('portfolio-privacy')&&!main.el('portfolio-symbol')&&!button('编辑'));
    main.el('portfolio-privacy').click();
    assert.equal(page(),'settings');
    tab('list');
    assert.doesNotMatch(main.el('portfolio').textContent,/925\.45|28,688|300|100/);
    main.w.togglePrivacyMode();
    tab('add');
    assert.equal(page(),'add');
    assert(![...main.el('portfolio-symbol').options].some(o=>o.value==='hkstock:00700'),'adding cannot overwrite a holding');
    main.el('portfolio-qty').value='1.75';
    main.el('portfolio-cost').value='86.5';
    button('保存并继续').click();
    assert.equal(page(),'add');
    assert.equal(main.el('portfolio-symbol').value,'alpaca:MSFT');
    assert.equal(main.el('portfolio-qty').value,'');
    assert.equal(e('workspace.positions["alpaca:AAPL"].qty'),1.75);
    tab('list');
    e('openPositionEditor({source:"alpaca",symbol:"AAPL"})');
    assert.equal(page(),'edit');assert.equal(main.el('portfolio-cost').value,'86.5');
    main.el('portfolio-cost').value='90';
    button('保存此笔持仓').click();
    assert.equal(e('workspace.positions["alpaca:AAPL"].cost'),90);
    assert.equal(page(),'list');
    main.w.savePositionFromMenuBar({key:'alpaca:AAPL',remove:true});
    assert.equal(page(),'list');
    assert.match(main.el('portfolio').textContent,/1 笔持仓/);
    button('删除').click();modal().querySelector('button.danger').click();assert.equal(pos(),undefined);
    // #21. One status-bar timer, unaffected by a new snapshot every second.
    e('workspace.appearance.menuBarTicker="rotate"');
    for(let i=0;i<25;i++){e('syncMenuBarNow()');main.second();}
    assert.deepEqual(messages.filter(x=>x.action==='menubar_status').map(x=>x.text.split(' ')[0]),['MSFT','AAPL','MSFT','AAPL']);
    e('workspace.appearance.menuBarTicker="off"');sync();
    assert.equal(main.timers.size,0);
    // #20. Real bundled chart data, including a later bar and a delayed response after close.
    m('closePosView();openDetailView(state.items[0])');
    const deliver=async request=>{
      await main.w.loadMenuBarChart(request);
      menu.w.onMenuBarChartData(last('menubar_chart_data'));
    };
    await deliver(menuPosts.at(-1));
    const close=()=>m('miniChart.getDataList().at(-1).close');
    assert.equal(close(),100);
    e('workspace.appearance.candleColors={up:"#3388aa",down:"#ffad47",enabled:true}');sync();
    assert.equal(m('miniChart.getStyles().candle.bar.upWickColor'),'#3388aa');
    e('workspace.appearance.candleColors.enabled=false');sync();
    assert.notEqual(m('miniChart.getStyles().candle.bar.downColor'),'#ffad47');
    e('quoteBook.set("alpaca:AAPL",{price:105,liveAt:'+base+'+1000})');sync();
    assert.equal(close(),105);
    e('quoteBook.set("alpaca:AAPL",{price:106,session:"盘后"})');sync();
    assert.equal(close(),105);
    feed=[candle(base,105),candle(base+3600000,108)];
    for(let i=0;i<15;i++)menu.second();
    assert.equal(menuPosts.at(-1).refresh,true);
    await deliver(menuPosts.at(-1));
    assert.equal(close(),108);
    assert.equal(m('miniChart.getDataList().length'),21);
    const copy=menu.el('mb-copy-ai');
    const start=menuPosts.length;
    copy.click();
    assert.deepEqual(menuPosts.at(-1),{action:'copy_symbol_snapshot',source:'alpaca',symbol:'AAPL',period:m('detail.period')});
    assert.equal(copy.disabled,true);
    assert.doesNotMatch(menu.el('mb-time').textContent,/已复制/);
    menu.w.onMenuCopyResult(false);
    assert.equal(menu.el('mb-time').textContent,'复制失败');
    assert.equal(copy.disabled,false);
    menu.el('mb-back').click();menu.w.onMenuBarChartData(last('menubar_chart_data'));
    assert.equal(m('miniChart'),null);assert.equal(menu.timers.size,0);
    // Filtering the list never changes the scope. One click, one request, no picker.
    menu.el('mb-search-btn').click();
    menu.el('mb-search').value='MSFT';
    menu.el('mb-search').dispatchEvent(new menu.w.Event('input'));
    assert.equal(m('visibleItems().length'),1);
    copy.click();copy.click();
    assert.deepEqual(menuPosts.slice(start+1),[{action:'copy_ai_snapshot'}]);
    assert.match(copy.title,/全部自选与持仓/);
    assert.equal(copy.getAttribute('aria-label'),copy.title);
    assert.equal(menu.el('mb-copy-menu'),null);
    menu.el('mb-more-btn').click();
    assert.doesNotMatch(menu.el('mb-more-menu').textContent,/复制|选择标的/);
    menu.el('mb-more-btn').click();
    menu.w.onMenuCopyResult(true);
    assert.match(menu.el('mb-time').textContent,/已复制/);
    // Browsing a detail is read-only. The next copy follows its selected period.
    menu.el('mb-list').querySelector('.item').click();
    assert.deepEqual(menuPosts.slice(start+2).map(x=>x.action),['load_chart']);
    [...menu.el('md-periods').querySelectorAll('button')].find(b=>b.textContent==='周').click();
    assert.match(copy.getAttribute('aria-label'),/MSFT.*周.*不含持仓/);
    copy.click();
    assert.deepEqual(menuPosts.at(-1),{action:'copy_symbol_snapshot',source:'alpaca',symbol:'MSFT',period:'1w'});
    menu.el('mb-back').click();sync();
    assert.equal(copy.disabled,true);
    menu.w.onMenuCopyResult(true);
    assert.match(copy.title,/全部自选与持仓/);
    menu.el('mb-more-btn').click();menu.el('m-portfolio').click();
    assert.equal(menu.el('mb-pos-view').hidden,false);
    assert.equal(copy.disabled,true,'new holding needs an explicit symbol before copying');
    menu.el('mp-sym').value='alpaca:AAPL';
    menu.el('mp-sym').dispatchEvent(new menu.w.Event('change'));
    assert.match(copy.title,/AAPL.*不含持仓/);
    copy.click();
    assert.deepEqual(menuPosts.at(-1),{action:'copy_symbol_snapshot',source:'alpaca',symbol:'AAPL',period:'1d'});
    menu.w.onMenuCopyResult(true);
    menu.w.renderMenuBar({items:[]});
    assert.equal(copy.disabled,true);
    copy.click();
    assert.ok(menuPosts.slice(start).every(p=>['load_chart','copy_symbol_snapshot','copy_ai_snapshot'].includes(p.action)));
    menu.el('mp-back').click();
    assert.equal(copy.disabled,true);
    sync();
    assert.equal(copy.disabled,false);
    menu.el('mb-open-main').click();
    assert.deepEqual(menuPosts.at(-1),{action:'open_main'});
    assert.deepEqual(errors,[]);
    console.log('PASS group breadth and quote ordering, independent group scrolling, positions, privacy, confirmation, mini chart, rotation and one-click popover copy');
  }finally{
    await Promise.resolve();menu.w.close();main.w.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
