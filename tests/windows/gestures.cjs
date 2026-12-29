'use strict';
// Drive Chromium hit testing and keyboard event delivery. JS supplies only synthetic
// quotes and the visible state, never an order or a click on behalf of a control.
const assert=require('node:assert/strict');

module.exports=async function gestures(page) {
  const {cmd,run,until,size}=page;
  async function click(selector,count=1,caption=''){
    const result=await run(`(()=>{
      const el=[...document.querySelectorAll(${JSON.stringify(selector)})]
        .find(x=>x.textContent.includes(${JSON.stringify(caption)}));
      if(!el)return null;
      el.scrollIntoView({behavior:'instant',block:'nearest',inline:'nearest'});
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      const hit=document.elementFromPoint(x,y);
      return {x,y,ok:el.contains(hit),blocked:hit?.id||hit?.className};
    })()`);
    assert.ok(result,'absent '+selector+' '+caption);
    assert.ok(result.ok,selector+' hidden by '+result.blocked);
    const {x,y}=result;
    await cmd('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    for(let clickCount=1;clickCount<=count;clickCount++){
      const point={x,y,button:'left',clickCount};
      await cmd('Input.dispatchMouseEvent',{type:'mousePressed',...point});
      await cmd('Input.dispatchMouseEvent',{type:'mouseReleased',...point});
    }
  }
  async function key(key,code,windowsVirtualKeyCode,modifiers=0){
    const event={key,code,windowsVirtualKeyCode,modifiers};
    await cmd('Input.dispatchKeyEvent',{type:'rawKeyDown',...event});
    await cmd('Input.dispatchKeyEvent',{type:'keyUp',...event});
  }
  const escape=()=>key('Escape','Escape',27);
  await key('t','KeyT',84,2);
  await until("toolsReady && workspace.tabs.length===2 && document.querySelector('.tab-item[aria-selected=true] .tab-label')");
  await click('.tab-item[aria-selected=true] .tab-label',2);
  await until("document.activeElement.matches('#panel-body input')",'double-click tab rename');
  await cmd('Input.insertText',{text:'中文 测试 𠮷'});
  await key('Enter','Enter',13);
  await until("!$('panel').open && getActiveTab().title==='中文 测试 𠮷'",'Chinese title saved');
  const saved=await run("window.klyncDesktop.send('workspace',{action:'load'})");
  assert.equal(saved.tabs.at(-1).title,'中文 测试 𠮷');
  await run('window.earlierDocument=true');
  await cmd('Page.reload');
  await until("!window.earlierDocument&&toolsReady&&getActiveTab().title==='中文 测试 𠮷'",'reopen saved tab');
  await key('w','KeyW',87,2);
  await until('toolsReady && workspace.tabs.length===1');
  console.log('PASS Chromium keyboard, tab double click, Unicode editing and reload from native storage');
  await size(620,405,1.5);
  await key(',','Comma',188,2);
  await until("document.querySelector('#panel[open] .search-tab')");
  await click('#panel-body .search-tab',1,'备份与恢复');
  await until("document.querySelector('.backup-actions .primary')");
  assert.equal(await run("document.querySelector('.backup-option input').checked"),false);
  await click('.backup-option');
  assert.equal(await run("document.querySelector('.backup-option input').checked"),true);
  await click('.backup-option');
  await click('.backup-folder');
  await until("document.querySelector('.backup-status').textContent==='暂无自动备份。'");
  assert.ok(await run("document.querySelector('.backup-status').getBoundingClientRect().bottom<=$('panel-body').getBoundingClientRect().bottom+1"),
    'hidden automatic backup feedback');
  await escape();
  await until("!$('panel').open",'Escape closes settings');
  await click('#paper-btn');
  await until("!!$('paper-buy-qty')");
  await click('#paper-buy-kind');
  await key('End','End',35);
  await key('Enter','Enter',13);
  // macOS headless Chromium leaves the native picker closed on End. Exercise
  // its focused select's type-ahead with the first character of the same option.
  if(process.platform==='darwin'&&await run("$('paper-buy-kind').value==='limit'")){
    assert(await run("document.activeElement===$('paper-buy-kind')"));
    await cmd('Input.dispatchKeyEvent',{type:'char',key:'市',text:'市',unmodifiedText:'市'});
  }
  await until("$('paper-buy-kind').value==='market' && $('paper-buy-price').readOnly",'market price chooser');
  await click('#paper-buy-qty');
  await cmd('Input.insertText',{text:'1.25'});
  await run("paperDesk.tick(currentKey(),100,Date.now());notify('图表快照已导出');void 0");
  await until("!$('paper-buy').disabled");
  await click('#paper-buy');
  await until("!!$('paper-confirm')");
  const count=async ()=>(await run("backendCall({op:'paper_snapshot',ccy:'USDT'})")).trades.length;
  assert.equal(await count(),0);
  await click('#paper-cancel');
  await until("!!$('paper-buy')&&!$('paper-buy').disabled");
  assert.equal(await count(),0);
  await click('#paper-buy');
  await until("!!$('paper-confirm')");
  await click('#paper-confirm');
  await until("$('paper-desk').textContent.includes('模拟买入成交')",'confirmed simulated order');
  assert.equal(await count(),1);
  await click('#paper-switch');
  await click('#paper-close');
  await until("$('paper-desk').hidden");
  console.log('PASS Chromium compact backup, connection toggle, folder feedback, paper preview, cancel, confirmation, book and close');
  await click('#scripts-btn');
  await until("document.querySelector('.studio-editor')");
  await click('.studio-editor');
  await key('Enter','Enter',13,2);
  await until("scriptRuntimeMap.get('tpl_ema_cross')?.result?.barCount===130",'keyboard Pine backtest');
  await click('.studio-toolbar button',1,'卸载');
  await until("!workspace.activeScripts.includes('tpl_ema_cross')");
  await escape();
  await until("!$('panel').open");
  await size(1392,864,1);
  console.log('PASS Chromium focused Studio, Ctrl+Enter, displayed backtest and manual unload');
  return {click,key,escape};
};
