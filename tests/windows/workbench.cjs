// In-process DOM and WebView2 transport substitute. Uses the real scripts, chart, C# dispatcher and store.
'use strict';
const { JSDOM } = require('jsdom');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const resources = path.join(root, 'work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources');
const read = name => fs.readFileSync(path.join(resources, 'web', name), 'utf8');
const child = spawn('dotnet', [path.join(__dirname, 'bin/Release/net10.0/Klync.Smoke.dll'), resources, '--ui'],
  {stdio: ['pipe','pipe','inherit'],env:{...process.env,KLYNC_TEST_WIDE_IDS:'1'}});
const exit = once(child, 'exit');
const records = [], errors = [], windows = new Set();
const replies = createInterface({input: child.stdout});
replies.on('line', line => {
  const deliver = records.shift();
  assert.ok(deliver, 'reply without request');
  deliver(JSON.parse(line));
});
function boot(isTray=false) {
  if(!isTray)child.stdin.write('{"newDocument":true}\n'); // native ContentLoading
  const readMain=read;
  const page=isTray?'menubar.html':'index.html';
  const local=isTray?name=>fs.readFileSync(path.join(resources,'tray',name),'utf8'):readMain;
  const dom = new JSDOM(local(page), {url:isTray?'https://tray.klync.example/menubar.html':'https://klync.example/index.html',
    runScripts:'outside-only', pretendToBeVisual:true});
  const w = dom.window;
  windows.add(w);
  const styles = w.document.createElement('style');
  styles.textContent = read('windows.css');
  w.document.head.append(styles);
  w.structuredClone = structuredClone;
  w.addEventListener('error', e => errors.push(e.message));
  w.HTMLCanvasElement.prototype.getContext = function () {
    return this.ctx ??= new Proxy({canvas:this, measureText:t=>({width:String(t).length*7}),
      createLinearGradient:()=>({addColorStop(){}}),getLineDash:()=>[],getImageData:()=>({data:[]})},
    {get:(o,k)=>k in o ? o[k] : (()=>{})});
  };
  for (const [field,n] of [['clientWidth',1024], ['clientHeight',560]])
    Object.defineProperty(w.HTMLElement.prototype, field, {get(){return n;}});
  w.ResizeObserver = class {
    constructor(callback){this.callback=callback;}
    observe(target){if(target?.id==='chart')this.callback([{target}]);}
    disconnect(){}
    unobserve(){}
  };
  w.matchMedia = ()=>({matches:false,addListener(){},removeListener(){}});
  const sockets=[];
  w.WebSocket = class {
    constructor(url){this.url=url;this.closed=false;sockets.push(this);}
    close(){this.closed=true;}
    send(){}
  };
  w.HTMLDialogElement.prototype.showModal = function(){this.open=true;};
  w.HTMLDialogElement.prototype.close = function(){this.open=false;};
  const sent = [];
  let counterpart;
  const link = handler=>{counterpart=handler;};
  let receive, retired=false;
  w.chrome = {webview:{
    addEventListener(name, handler) {assert.equal(name,'message');receive = handler;},
    postMessage(msg) {
      sent.push(msg);
      if(isTray){
        records.push(data=>{
          if(!data.tray){errors.push('rejected tray command '+msg.action);return;}
          if(windows.has(w))counterpart?.(data);
        });
        child.stdin.write(JSON.stringify({tray:msg})+'\n');
        return;
      }
      records.push(data => {
        assert.equal(data.id,msg.id);
        // The test pipe serializes requests. Polls queued while the restore
        // was running reach Core after commit, before the next ContentLoading.
        // WPF drops those callbacks. Verify none could touch the new data.
        if (retired) {
          assert.match(data.error, /导入后需要重新加载工作区/);
          return;
        }
        if(msg.body.action==='import_backup' && data.result===true)retired=true;
        if (data.error) errors.push(msg.body.action + ' ' + data.error);
        if (windows.has(w)){
          receive({data});
          if (['menubar_sync','menubar_chart_data','menubar_copy_result'].includes(msg.body.action))
            counterpart?.({action:msg.body.action,payload:structuredClone(msg.body.payload)});
        }
      });
      child.stdin.write(JSON.stringify(msg)+'\n');
    }
  }};
  const run = code => vm.runInContext(code,dom.getInternalVMContext());
  for (const el of w.document.scripts) run(local(el.getAttribute('src')));
  return {w,run,sent,sockets,link,deliver:data=>receive({data})};
}
const waitFor = async (predicate, description) => {
  for (let i=0;i<300;++i) {
    assert.deepEqual(errors,[]);
    if (predicate()) return;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw Error('Timed out waiting for '+description);
};
async function verifyResearch(run) {
  assert.notEqual(run("getComputedStyle($('ai-btn')).display"), 'none');
  await run("ensureAIPlugin(true)");
  assert.equal(run('aiPlugin.skillsCount'),23);
  assert.equal(run('aiPlugin.toolsCount'),14);
  run("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'j',code:'KeyJ',ctrlKey:true,bubbles:true,cancelable:true}))");
  await waitFor(()=>run("aiOpen && !!document.querySelector('.ai-setup-gate')"),'AI configuration gate');
  assert.equal(run("!!document.querySelector('.ai-tabs')"),true,'offline archives and toolbox without provider key');
  run("document.querySelector('.ai-tabs button:last-child').click()");
  assert.equal(run("!!document.querySelector('.ai-tools-body')"),true);
  const calculation=await run("backendCall({op:'ai_run_tool',tool:'financial_rigor',cmd:'calc',expr:'2+3*4'})");
  assert.match(calculation.output,/14\.00/);
  const cfg=await run("backendCall({op:'ai_save_config',provider:'custom',baseUrl:'https://fixture.invalid/v1',apiKey:'placeholder-only-fixture',fastModel:'test',deepModel:'test'})");
  assert.equal(cfg.config.hasApiKey,true);
  assert.ok(!JSON.stringify(cfg).includes('placeholder-only-fixture'));
  const models=await run("backendCall({op:'ai_list_models'})");
  assert.deepEqual(models.models,['fixture']);
  await run("ensureAIPlugin(true);");
  await run("openAIDrawer(null,{tab:'chat'})");
  run("document.querySelector('.ai-head-r button').click()");
  assert.equal(run("isAIFullscreen()"),true);
  run("document.querySelector('.ai-head-r button').click()");
  assert.equal(run("isAIFullscreen()"),false);
  await run("sendAIQuestion('仅测试本机界面与合成响应')");
  await waitFor(()=>run("aiMessages.at(-1)?.status==='done'"),'AI stream and report');
  assert.match(run("aiMessages.at(-1).text"),/合成报告/);
  assert.equal(run("document.querySelectorAll('.ai-thread script').length"),0);
  const action=await run("backendCall({op:'ai_run_tool',tool:'klync_manage_indicator',name:'RSI',action:'add'})");
  assert.equal(run("window.executeKlyncAIAction("+JSON.stringify(action.action)+").ok"),true);
  assert.ok(run("workspace.indicators.RSI"));
  assert.equal(run("window.undoKlyncAIAction("+JSON.stringify(action.action.id)+")"),true);
  assert.equal(run("!!workspace.indicators.RSI"),false);
  assert.equal(run("window.executeKlyncAIAction({type:'paper_confirm',id:'blocked'}).ok"),false);
  await run("backendCall({op:'ai_save_config',clearApiKey:true})");
  await run("ensureAIPlugin(true)");
  await run("openAIDrawer(null,{tab:'reports'})");
  assert.equal(run('aiReports.length'),1);
  assert.match((await run("backendCall({op:'ai_read_report',id:aiReports[0].id})")).content,/合成报告/);
  await run("backendCall({op:'ai_delete_report',id:aiReports[0].id})");
  await run("refreshAIReports()");
  assert.equal(run("aiReports.length"),0);
  run("closeAIDrawer()");
  console.log('PASS Windows AI drawer, offline tools, masked key, synthetic models/stream, indicator undo, archives without credentials');
}

async function verifyStudio(run) {
  assert.equal(run("klinecharts.getSupportedIndicators().length"),27);
  run("applyIndicatorTemplate(builtinTemplates.find(t=>t.id==='tpl_swing'));toggleIndicatorVisibility('MACD')");
  assert.equal(run("workspace.indicators.MACD.visible"),false);
  run("toggleIndicatorVisibility('MACD')");
  assert.equal(run("chart.getIndicators({id:'local_MACD'}).length"),1);
  assert.notEqual(run("getComputedStyle($('scripts-btn')).display"), 'none');
  run("$('scripts-btn').click()");
  await waitFor(()=>run("!!document.querySelector('.studio-editor')"),'strategy studio');
  assert.equal(run("scriptCatalogCache.filter(s=>s.builtin).length"),5);
  run("document.querySelector('.studio-editor').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}))");
  await waitFor(()=>run("!!scriptRuntimeMap.get('tpl_ema_cross')?.result"), 'Ctrl+Enter Pine execution');
  assert.equal(run("scriptRuntimeMap.get('tpl_ema_cross').result.barCount"),130);
  assert.equal(run("workspace.activeScripts.includes('tpl_ema_cross')"),true);
  run("unloadCustomScript('tpl_ema_cross');document.querySelector('.studio-new-row button:last-child').click()");
  const code = 'ctx.plot(close)\nctx.buy(0)\nctx.sell(4)';
  run("document.querySelector('.studio-toolbar input').value='中文策略';document.querySelector('.studio-editor').value="+JSON.stringify(code));
  run("document.querySelector('.studio-toolbar .primary').click()");
  await waitFor(()=>run("!!currentScriptRun(workspace.activeScripts[0])?.result"), 'Python diagram and backtest');
  assert.equal(run("currentScriptRun(workspace.activeScripts[0]).result.backtest.tradeCount"),1);
  const saved = await run("backendCall({op:'list_scripts'})");
  assert.ok(saved.items.some(i=>i.name==='中文策略' && i.code===code));
  run("document.querySelector('.studio-toolbar .danger').click()");
  await waitFor(()=>run("scriptCatalogCache.length===5"),'delete custom script');
  run("closePanel()");
  assert.equal(run("workspace.activeScripts.length"),0);
  console.log('PASS Windows indicators, template, visibility, strategy editor, Ctrl+Enter, Pine and Python backtest, save/delete and unload');
}
async function verifyPaper(run) {
  assert.equal(run('typeof window.paperDesk'), 'object');
  assert.notEqual(run("getComputedStyle($('paper-btn')).display"), 'none');
  const orders=await run("backendCall({op:'paper_pending'})");
  assert.deepEqual(orders.pending.map(o=>o.id),['9007199254740992','9007199254740993']);
  run("$('paper-btn').click()");
  await waitFor(()=>run("!!$('paper-buy-qty')"), 'paper desk');
  run("paperDesk.tick(currentKey(),100,Date.now());$('paper-buy-kind').value='market';$('paper-buy-kind').onchange();$('paper-buy-qty').value='1.25';$('paper-buy-qty').oninput();$('paper-buy').click()");
  await waitFor(()=>run("!!$('paper-confirm')"), 'manual confirmation');
  assert.match(run("$('paper-desk').textContent"),/确认模拟买入/);
  assert.equal((await run("backendCall({op:'paper_snapshot',ccy:'USDT'})")).trades.length,0);
  run("$('paper-confirm').click();$('paper-confirm').click()");
  await waitFor(()=>run("$('paper-desk').textContent.includes('模拟买入成交')"), 'one simulated fill');
  const state=await run("backendCall({op:'paper_snapshot',ccy:'USDT'})");
  assert.equal(state.trades.length,1);
  assert.equal(state.positions[0].basis,'125.12500000');
  assert.equal(state.revision,'9999999999999999');
  assert.equal(state.history[0].id,'9007199254740994');
  assert.equal(run("$('paper-positions').getAttribute('aria-pressed')"),'true');
  assert.ok(run("document.querySelector('.pd-position') && !$('paper-trades') && !$('paper-history')"));
  run("$('paper-orders').click()");
  assert.equal(run("document.querySelectorAll('button[data-order]').length"),2);
  run("document.querySelector('button[data-order]').click()");
  await waitFor(()=>run("document.querySelectorAll('button[data-order]').length===1"),'cancel selected wide order');
  const after=await run("backendCall({op:'paper_snapshot',ccy:'USDT'})");
  assert.equal(after.revision,'10000000000000000');
  assert.deepEqual(after.pending.map(o=>o.id),['9007199254740992']);
  assert.equal(run("document.querySelector('button[data-order]').dataset.order"),'9007199254740992');
  run("document.querySelector('button[data-order]').click()");
  await waitFor(()=>run("!document.querySelector('button[data-order]')"),'cancel other wide order');
  console.log('PASS 64-bit pending order IDs, selected cancellation and revision crossing a decimal boundary');
  assert.equal(run("Object.keys(workspace.positions).length"),0);
  run("replayState={active:true};paperDesk.sync()");
  await waitFor(()=>run("$('paper-desk').textContent.includes('暂停下单')"), 'replay blocks new orders');
  assert.equal(run("!!$('paper-buy')"),false);
  run("replayState=null;$('paper-close').click()");
  console.log('PASS Windows paper desk → real worker, preview, explicit confirm, double click, isolated positions and replay guard');
}
async function verify() {
  const first = boot(), run = first.run;
  await waitFor(()=>run('toolsReady && chart.getDataList().length>0'),'chart startup');
  assert.ok(first.w.document.querySelector('#chart canvas'));
  assert.equal(run('view.symbol'),'ETH/USDT');
  assert.equal(run('view.latest.close'),102);
  assert.equal(await run("copyText('模拟 Markdown 文本','已复制研报 Markdown')"),true);
  assert.equal(run("$('notice').textContent"),'已复制研报 Markdown');
  assert.ok(first.sent.some(x=>x.body.action==='copy_text'&&x.body.text==='模拟 Markdown 文本'));
  const sender=first.w.chrome.webview.postMessage;
  try{
    first.w.chrome.webview.postMessage=msg=>{
      if(msg.body?.action==='copy_text')first.deliver({id:msg.id,result:false});
      else sender(msg);
    };
    assert.equal(await run("copyText('仅测试字段','成功')"),false);
    assert.match(run("$('notice').textContent"),/复制失败/);
    assert.doesNotMatch(run("$('notice').textContent"),/仅测试字段|成功/);
  }finally{first.w.chrome.webview.postMessage=sender;}
  console.log('PASS native clipboard success, failure and private notification text');
  await require('./quote-copy.cjs')(first,waitFor);
  assert.match(first.w.document.querySelector('#settings').title,/Ctrl\+,/);
  run("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:',',code:'Comma',ctrlKey:true,bubbles:true,cancelable:true}))");
  assert.equal(run("$('panel').open"),true);
  assert.doesNotMatch(run("$('panel-body').textContent"),/Dock|菜单栏/);
  assert.match(run("$('panel-body').textContent"),/系统托盘/);
  assert.match(run("$('panel-body').textContent"),/备份与恢复/);
  assert.equal(run("document.querySelectorAll('.icon-pick-btn').length"),7);
  assert.match(run("document.querySelector('.icon-picker-title').textContent"),/窗口、任务栏和托盘/);
  const modes=['dark','dark-green','dark-red','light','light-green','light-red','light'];
  for(const [index,mode] of modes.entries()){
    const offset=first.sent.length;
    run("document.querySelectorAll('.icon-pick-btn')["+index+"].click();scheduleMenuBarSync(true)");
    const messages=first.sent.slice(offset).map(x=>x.body);
    assert.equal(messages.findLast(x=>x.action==='icon')?.mode,mode);
    assert.equal(messages.findLast(x=>x.action==='menubar_sync')?.payload.iconMode,mode);
    assert.equal(run("document.querySelectorAll('.icon-pick-btn')["+index+"].getAttribute('aria-pressed')"),'true');
  }
  console.log('PASS six icon choices and follow-theme match window and menu bar payloads');
  run("settingsPanel('backup')");
  assert.equal(run("$('panel-body').querySelectorAll('[type=password]').length"),0);
  assert.equal(run("$('panel-body').querySelector('[type=checkbox]').checked"),false);
  assert.doesNotMatch(run("$('panel-body').textContent"),/Mac/);
  run("$('panel-body').querySelector('.backup-folder').click()");
  await waitFor(()=>run("$('panel-body').querySelector('[role=status]').textContent.includes('暂无')"),'empty backup folder');
  run("closePanel()");
  await require('./navigation.cjs')(first,waitFor);
  await require('./lifecycle.cjs')(first,waitFor);
  await require('./drawings.cjs')(first);
  await require('./quote-age.cjs')(first,waitFor);
  await verifyPaper(run);
  await require('./indicators.cjs')(first,waitFor);
  await verifyStudio(run);
  await verifyResearch(run);
  await require('./ai-actions.cjs')(first,waitFor);
  await require('./overview.cjs')(first,waitFor);
  await require('./tray.cjs')(first,()=>boot(true),waitFor,windows);
  await require('./alerts.cjs')(first,waitFor);
  run("changeFavorite({source:'alpaca',symbol:'NVDA'});$('theme-quick').click()");
  assert.equal(run("$('flyout').querySelectorAll('.flyout-item').length"),1);
  run("$('flyout').querySelector('.theme-mode').click()");
  await waitFor(()=>run('!KlyncWorkshop.pending'),'durable appearance change');
  run("scheduleMenuBarSync(true)");
  assert.equal(first.sent.findLast(x=>x.body.action==='theme').body.theme,'black');
  assert.equal(first.sent.findLast(x=>x.body.action==='menubar_sync').body.payload.theme,'black');
  assert.equal(run("$('flyout').querySelectorAll('.flyout-item').length"),1);
  run("$('flyout').querySelector('.theme-workshop-link').click();$('tw-type-palette').click()");
  const night="document.querySelector('.tw-gallery .tw-quick[aria-label*=暗蓝科技]')";
  await waitFor(()=>run('!!'+night),'optional dark palette in local catalog');
  run(night+'.click()');
  await waitFor(()=>run("!KlyncWorkshop.pending&&workspace.appearance.theme==='dark'"),'durable palette change');
  run("$('theme-quick').click()");
  assert.equal(run("$('flyout').querySelectorAll('.flyout-item').length"),2);
  assert.equal(run("$('flyout').querySelector('[aria-checked=true].flyout-item').textContent"),'暗蓝科技');
  run('closeFlyout()');
  run(`{
    const pts=[{timestamp:1750018000000,value:98},{timestamp:1750036000000,value:102}];
    const opt=overlayOptions(view,'segment',workspace.pen,'');
    const id=chart.createOverlay({...opt,points:pts});
    opt.onDrawEnd({overlay:chart.getOverlays({id})[0]});
  }`);
  run("[...$('periods').querySelectorAll('button')].find(b=>b.textContent.trim()==='15m').click()");
  await waitFor(()=>run("toolsReady && view.period==='15m' && chart.getOverlays().length===1"),'15m chart with line');
  run("switchTo({source:'alpaca',symbol:'AAPL'})");
  await waitFor(()=>run("toolsReady && view.symbol==='AAPL' && chart.getOverlays().length===0"),'other symbol');
  run("switchTo({source:'binance',symbol:'OFFLINE/USDT'})");
  await waitFor(()=>run("!$('chart-error').hidden && $('chart-error-msg').textContent.includes('网络不可用')"),'offline error');
  run("switchTo({source:'binance',symbol:'ETH/USDT'})");
  await waitFor(()=>run("toolsReady && view.symbol==='ETH/USDT' && chart.getOverlays().length===1"),'chart recovery');
  await require('../../work/client/review-chart-reset.cjs').heightOnly(run,'logarithm');
  await waitFor(()=>records.length===0,'persist saves');
  windows.delete(first.w);
  first.w.close();
  const second=boot();
  await waitFor(()=>second.run('toolsReady && chart.getDataList().length>0'),'restart');
  assert.equal(second.run("workspace.watch.some(a=>a.symbol==='NVDA')"),true);
  assert.equal(second.run("workspace.alerts[0].price"),200);
  assert.equal(second.run("workspace.alertHistory[0].delivery"),'unknown');
  assert.equal(second.run("workspace.alertHistory.length"),3);
  assert.equal(second.run("workspace.appearance.theme"),'dark');
  assert.equal(second.run("workspace.appearance.axis"),'logarithm');
  assert.equal(second.run("workspace.appearance.reverse"),true);
  assert.equal(second.run("chart.getYAxes({paneId:'candle_pane'})[0].name"),'logarithm');
  assert.equal(second.run("chart.getOverlays().length"),1);
  assert.equal(second.run("workspace.hubLayout.settings['ranks:2'].scope"),'us');
  assert.equal(second.run("workspace.hubLayout.settings['ranks:2'].size"),3);
  await require('./transfer-ui.cjs')(second,boot,windows,waitFor);
  assert.deepEqual(errors,[]);
  console.log('PASS Windows web assets → C# bridge → workspace, chart, interval, symbol, offline recovery, Ctrl+, watchlist, theme and restored drawing');
}
verify().catch(e => {console.error(e); process.exitCode=1;}).finally(async () => {
  for (const win of windows) win.close();
  windows.clear();
  child.stdin.end();
  const [code]=await exit;
  if (code!==0) process.exitCode=1;
});
