'use strict';
const assert = require('node:assert/strict');

module.exports = async function verifyTray(main, boot, waitFor, windows) {
  const {run,sent}=main;
  const floating=()=>sent.findLast(x=>x.body.action==='menubar_sync')?.body.payload.floatingBall;
  run("workspace.appearance.floatingBall=false;syncMenuBarNow()");
  await waitFor(()=>floating()===false,'floating ball defaults off');
  main.deliver({tray:{action:'toggle_floating'}});
  await waitFor(()=>floating()===true,'floating ball opened from native menu');
  main.deliver({tray:{action:'toggle_floating'}});
  await waitFor(()=>floating()===false,'floating ball hidden from native menu');
  run(`if(!isFavorite({source:'ashare',symbol:'SH600111'}))changeFavorite({source:'ashare',symbol:'SH600111',name:'示例'});
    if(!isFavorite({source:'binance',symbol:'ETH/USDT'}))changeFavorite({source:'binance',symbol:'ETH/USDT'});
    workspace.watchGroups.push({id:'traytest',name:'托盘分组',members:[]});
    syncMenuBarNow();`);
  const tray=boot();
  // The previous snapshot can already have SH600111 when the new group is still in flight.
  const last=structuredClone(sent.findLast(x=>x.body.action==='menubar_sync').body.payload);
  last.groups=last.groups.filter(g=>g.id!=='traytest');
  tray.deliver({action:'menubar_sync',payload:last});
  main.link(tray.deliver);
  tray.link(main.deliver);
  const tr=tray.run;
  assert.equal(tr('typeof window.klyncDesktop'),'undefined','separate view cannot reach workspace');
  assert.equal(tr('typeof window.klyncTray.post'),'function');
  const sync=()=>run("syncMenuBarNow()");
  sync();
  await waitFor(()=>tr("state.items.some(x=>x.symbol==='SH600111') && state.groups.some(g=>g.id==='traytest')"),
    'tray snapshot with the new group');
  assert.equal(tr("$('m-settings').textContent"),'工作台设置…');
  assert.doesNotMatch(tr("$('mb-more-menu').textContent"),/复制|选择标的/);
  tray.deliver({action:'update_status',payload:{enabled:true,available:'1.3.10'}});
  assert.equal(tr("$('m-update').textContent"),'查看更新1.3.10');
  assert.ok(tr("$('mb-more-btn').classList.contains('update-dot')"));
  tr("$('m-update').click()");
  assert.ok(tray.sent.some(item=>item.action==='check_update'));
  tray.deliver({action:'update_status',payload:{enabled:true,available:'',message:'更新校验失败'}});
  assert.equal(tr("$('mb-more-btn').classList.contains('update-dot')"),false);
  assert.equal(tr("$('m-update').textContent"),'检查更新…');
  tray.deliver({action:'update_status',payload:{enabled:true,available:'1.3.10'}});
  assert.ok(tr("$('mb-more-btn').classList.contains('update-dot')"));
  const writes=()=>sent.filter(x=>x.body.action==='copy_text');
  const chart=()=>run("JSON.stringify([view.source,view.symbol,view.period,$('panel').open])");
  const originalChart=chart();
  async function copyOne(symbol,period){
    const before=writes().length;
    const start=tray.sent.length;
    assert.match(tr("$('mb-copy-ai').title"),/不含持仓/);
    tr("$('mb-copy-ai').click();$('mb-copy-ai').click()");
    const req=tray.sent[start];
    assert.equal(req.action,'copy_symbol_snapshot');
    assert.equal(req.symbol,symbol);
    assert.equal(req.period,period);
    assert.ok(req.reqId);
    assert.equal(tr("$('mb-copy-ai').disabled"),true);
    sync();
    await waitFor(()=>tr("$('mb-time').textContent.includes('已复制') && !$('mb-copy-ai').disabled"),'single quote receipt');
    assert.equal(writes().length,before+1);
    const text=writes().at(-1).body.text;
    assert.ok(text.includes(symbol));
    assert.ok(text.includes(' · '+(period==='ts'?'1d':period)+'  |  '));
    assert.match(text,/最新指标[\s\S]*MACD[\s\S]*历史 K 线 · 60 根/);
    assert.doesNotMatch(text,/持仓|81\.1234|当前图表/);
    assert.doesNotMatch(text,symbol==='SH600111'?/ETH\/USDT/:/SH600111/);
    assert.equal(chart(),originalChart);
  }
  assert.match(tr("$('mb-tabs').textContent"),/托盘分组/);
  tr("$('mb-pin').click();$('mb-lock').click()");
  await waitFor(()=>run("workspace.appearance.menuBarLocked"),'lock tray');
  tr("$('mb-lock').click()");
  await waitFor(()=>!run("workspace.appearance.menuBarLocked"),'unlock tray');
  for (const mode of ['pin','rotate','off']) {
    tr("document.querySelector('[data-ticker="+mode+"]').click()");
    await waitFor(()=>run("workspace.appearance.menuBarTicker")==mode,'ticker '+mode);
    assert.equal(run("getMenuBarTickerMode()"),mode);
    const state=sent.findLast(x=>x.body.action==='menubar_sync').body.payload;
    assert.equal(Boolean(state.statusText),mode!=='off');
  }
  run(`workspace.watchGroups.push({id:'deleting',name:'待删除',members:['ashare:SH600111']});
    confirmWatchGroupRemoval(findWatchGroup('deleting'));
    document.querySelector('.remove-members input').click()`);
  tr("post({action:'assign_group',key:'ashare:SH600111',targetGroupId:'traytest',fromGroupId:'all'})");
  await waitFor(()=>run("findWatchGroup('traytest').members.includes('ashare:SH600111')"),'group from tray');
  run("document.querySelector('.confirm-remove').click()");
  assert.ok(run("$('panel').open && !!findWatchGroup('deleting')"),'tray assignment changed the deletion scope');
  assert.match(run("$('panel-body').textContent"),/重新确认/);
  assert.match(run("$('panel-body').textContent"),/托盘分组/);
  run("[...$('panel-body').querySelectorAll('button')].find(b=>b.textContent==='取消').click()");
  assert.ok(run("findWatchGroup('traytest').members.includes('ashare:SH600111')"));
  run("workspace.watchGroups=workspace.watchGroups.filter(g=>g.id!=='deleting');saveWorkspace();syncMenuBarNow()");
  tr("openDetailView(state.items.find(x=>x.symbol==='ETH/USDT'))");
  await waitFor(()=>tr("!!miniChart && detail.bars.length>0"),'mini chart');
  assert.ok(tr("detail.bars.length<=96"));
  await copyOne('ETH/USDT','1h');
  tr("[...$('md-periods').querySelectorAll('button')].find(b=>b.textContent==='周').click()");
  await waitFor(()=>tr("detail.period==='1w' && detail.bars.length>0"),'weekly tray chart');
  await copyOne('ETH/USDT','1w');
  tr("$('mb-back').click();openDetailView(state.items.find(x=>x.symbol==='SH600111'))");
  await waitFor(()=>tr("detail?.period==='ts' && !!detail.timeshare && !$('mb-ts').hidden"),'A-share timeshare');
  assert.ok(tr("$('mb-ts').querySelector('svg')!==null"));
  assert.equal(tr("detail.timeshare.points[2].time"),'13:01');
  await copyOne('SH600111','ts');
  assert.equal(run("sampleTimeshareSpark({phase:'pre_auction',points:[{price:10}]},10).length"),0);
  tr("$('mb-back').click();openPosView('binance:ETH/USDT');$('mp-qty').value='7.25';$('mp-cost').value='81.1234';$('mp-save').click()");
  await waitFor(()=>run("workspace.positions['binance:ETH/USDT']?.cost===81.1234"),'tray position');
  tr("$('mp-eye').click()");
  await waitFor(()=>run("workspace.appearance.privacyMode")&&tr("$('mp-qty').disabled"),'privacy sync');
  assert.ok(!tr("state.items.some(x=>x.pos?.qty===7.25 || x.pos?.cost===81.1234)"),'masked values never cross to tray');
  await copyOne('ETH/USDT','1d');
  tr("$('mp-back').click()");
  assert.match(tr("$('mb-copy-ai').title"),/全部自选与持仓/);
  tr("$('mb-copy-ai').click()");
  assert.equal(tr("$('mb-copy-ai').disabled"),true,'wait for native clipboard');
  tray.deliver({action:'menubar_copy_result',payload:{reqId:'expired',ok:true}});
  assert.doesNotMatch(tr("$('mb-time').textContent"),/已复制/);
  await waitFor(()=>sent.some(x=>x.body.action==='copy_text' && x.body.text.includes('隐私遮蔽')),'masked snapshot');
  const all=writes().at(-1).body.text;
  assert.match(all,/SH600111/);
  assert.match(all,/ETH\/USDT/);
  assert.doesNotMatch(all,/81\.1234|当前图表/);
  await waitFor(()=>tr("$('mb-time').textContent.includes('已复制')"),'real clipboard receipt');
  assert.equal(tr("$('mb-copy-ai').disabled"),false);
  const sender=main.w.chrome.webview.postMessage;
  try{
    main.w.chrome.webview.postMessage=msg=>{
      if(msg.body?.action==='copy_text')main.deliver({id:msg.id,result:false});
      else sender(msg);
    };
    tr("$('mb-copy-ai').click();$('mb-copy-ai').click()");
    await waitFor(()=>tr("$('mb-time').textContent.includes('复制失败')"),'clipboard refusal');
    assert.equal(tr("$('mb-copy-ai').disabled"),false);
    const results=sent.filter(x=>x.body.action==='menubar_copy_result').map(x=>x.body.payload);
    assert.deepEqual(results.map(x=>x.ok),[true,true,true,true,true,false]);
    for(const r of results)assert.deepEqual(Object.keys(r).sort(),['ok','reqId']);
  }finally{main.w.chrome.webview.postMessage=sender;}
  assert.equal(chart(),originalChart);
  assert.ok(!tray.sent.some(x=>/^(open_|edit_position)/.test(x.action)),'copy stays in the tray');
  tr("openPosView('binance:ETH/USDT');$('mp-eye').click()");
  await waitFor(()=>tr("$('mp-qty').value==='7.25'"),'position unmasked');
  tr("$('mp-clear').click();$('mp-remove').click();$('mp-back').click()");
  await waitFor(()=>!run("workspace.positions['binance:ETH/USDT']"),'confirmed position removal');
  tr("post({action:'remove_watch',source:'ashare',symbol:'SH600111'})");
  await waitFor(()=>!run("workspace.watch.some(x=>x.symbol==='SH600111')"),'remove from tray');
  tr("$('m-settings').click()");
  await waitFor(()=>run("$('panel').open"),'settings from tray');
  const originalMode=run("$('candle-color-mode').value");
  const originalMixed=run("$('mixed-pnl-colors').value");
  run("$('candle-color-mode').value='market';$('candle-color-mode').onchange()");
  for(const choice of ['green','red']){
    run(`$('mixed-pnl-colors').value='${choice}';$('mixed-pnl-colors').onchange()`);
    await waitFor(()=>tr("state.colorMode==='market' && state.mixedPnlRedUp==="+(choice==='red')),'mixed P&L palette '+choice);
  }
  run(`$('mixed-pnl-colors').value='${originalMixed}';$('mixed-pnl-colors').onchange();
       $('candle-color-mode').value='${originalMode}';$('candle-color-mode').onchange()`);
  run("closePanel();workspace.watchGroups=workspace.watchGroups.filter(g=>g.id!=='traytest');saveWorkspace();syncMenuBarNow()");
  main.link(null);
  verifyGroupScroll(tray);
  windows.delete(tray.w);
  tray.w.close();
  console.log('PASS two simulated WebViews → C# tray validation → chart, tickers, groups, lock, timeshare, positions, one-click symbol and masked list copy, delete and settings');
};

function verifyGroupScroll(tray){
  const doc=tray.w.document, list=doc.getElementById('mb-list');
  const select=name=>[...doc.querySelectorAll('#mb-tabs .tab')].find(b=>b.firstChild.textContent===name).click();
  const sync=payload=>tray.deliver({action:'menubar_sync',payload});
  const groups=[{id:'x',name:'上海'},{id:'y',name:'深圳'}];
  const items=Array.from({length:36},(_,i)=>({
    source:'ashare',symbol:'TEST'+i,key:'ashare:TEST'+i,name:'测试'+i,groups:[groups[i%2].id],price:10
  }));
  sync({items,groups});
  list.scrollTop=255;
  select('上海');
  assert.equal(list.scrollTop,0);
  list.scrollTop=132;
  select('深圳');
  assert.equal(list.scrollTop,0);
  list.scrollTop=80;
  sync({groups:[groups[1],{id:'x',name:'沪市'}],privacyMode:true,
    items:items.map(it=>({...it,price:11,pos:{masked:true,currency:'CNY'}}))});
  assert.equal(list.scrollTop,80,'privacy redraw keeps the displayed offset');
  select('沪市');
  assert.equal(list.scrollTop,132,'offset follows the group ID after rename and reorder');
  tray.run("$('mb-search-btn').click();$('mb-search').value='测试';$('mb-search').dispatchEvent(new Event('input'))");
  assert.equal(list.scrollTop,0);
  list.scrollTop=36;
  select('深圳');
  assert.equal(list.scrollTop,0);
  tray.run("$('mb-search-btn').click()");
  assert.equal(list.scrollTop,80);
  select('全部');
  assert.equal(list.scrollTop,255);
  console.log('PASS Windows tray scroll positions across group changes, rename, reorder, privacy redraw and Chinese search');
}
