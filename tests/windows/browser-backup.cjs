'use strict';
// Same sequence of synthetic choices as FixtureDialogs. The actual dialogs stay native.
const assert=require('node:assert/strict');
module.exports=async function verifyBackups({cmd,size,run,until},{click,key,escape}){
  await size(602,390,2);
  async function settings(){
    await key(',','Comma',188,2);
    await until("document.querySelector('#panel[open] .search-tab')");
    await click('#panel-body .search-tab',1,'备份与恢复');
    await until("document.querySelector('.backup-actions .primary')");
    assert.equal(await run("document.querySelector('.backup-option input').checked"),false);
  }
  async function restore(){
    await settings();
    await click('.backup-actions button',1,'选择备份文件');
    await until("document.querySelector('.backup-status')?.textContent.includes('已恢复')",'backup committed');
    await run('window.beforeRestore=true');
    await cmd('Page.reload');
    await until("!window.beforeRestore && workspace && !saveBlocked && !$('panel').open && (toolsReady || isMultiGridActive())",
      'fresh workspace after native reload');
  }
  async function sample(invalid){
    assert.equal(await run('workspace.watchGroups[0].name'),'中文分组');
    assert.equal(await run('workspace.appearance.privacyMode'),true);
    assert.equal(await run('workspace.activeScripts.length'),0);
    assert.equal(await run("workspace.drawings['binance:ETH/USDT'][0].type"),'line');
    assert.equal(await run("backendCall({op:'ai_plugin_status'}).then(s=>s.config.invalidService)"),invalid);
    const state=await run("backendCall({op:'paper_snapshot',ccy:'USDT'})");
    assert.equal(state.positions[0].basis,'200.20000000');
    assert.equal(state.trades.length,1);
  }
  await restore();
  await sample(false);
  await settings();
  await click('.backup-option');
  await click('.backup-actions .primary');
  await until("document.querySelector('.backup-status').textContent.includes('导出成功')",'Windows export');
  await escape();
  await until("!$('panel').open");
  await restore();
  await sample(true);
  await restore();
  await sample(false);
  await restore();
  assert.equal(await run("workspace.watch.length"),6);
  assert.equal(await run("backendCall({op:'paper_snapshot',ccy:'USDT'}).then(s=>s.positions[0].qty)"),'1.25');
  await size(1280,760,1);
  console.log('PASS Chromium user clicks → Windows Core → both Mac scopes, export, reimport and automatic undo');
};
