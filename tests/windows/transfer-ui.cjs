'use strict';
const assert = require('node:assert/strict');

// Fixed native choices in FixtureDialogs. Password, paths and clear text never travel
// with the browser request. Open a new document after each successful restore.
module.exports = async function transferUI(page,boot,windows,waitFor) {
  const status=()=>page.run("document.querySelector('.backup-status').textContent");
  async function restore(){
    page.run("settingsPanel('backup');document.querySelector('.backup-settings section:last-of-type button').click()");
    await waitFor(()=>status().includes('已恢复'),'successful restore');
    const sent=page.sent.findLast(x=>x.body.action==='import_backup');
    assert.deepEqual(Object.keys(sent.body),['action']);
    windows.delete(page.w);
    page.w.close();
    page=boot();
    await waitFor(()=>page.run("!$('chart-error').hidden||toolsReady&&chart?.getDataList().length"),'restored startup');
    assert.equal(page.run("$('chart-error').hidden"),true,page.run("$('chart-error-msg').textContent"));
    assert.equal(page.run('saveBlocked'),false);
  }
  async function sample(group,invalidService,edited=false){
    assert.equal(page.run('workspace.watch.length'),2);
    assert.equal(page.run("workspace.watch[1].name"),'上证指数');
    assert.equal(page.run('workspace.watchGroups[0].name'),group);
    assert.equal(page.run('workspace.appearance.privacyMode'),true);
    assert.equal(page.run('workspace.activeScripts.length'),0);
    assert.equal(page.run("workspace.positions['binance:ETH/USDT'].qty"),2);
    assert.equal(page.run("workspace.drawings['binance:ETH/USDT'].length"),edited?2:1);
    assert.equal(page.run("JSON.stringify(workspace.drawings['binance:ETH/USDT'][0])"),'{"type":"line"}');
    assert.equal(page.run('chart.getOverlays().length'),edited?1:0);
    assert.equal(page.run("workspace.alerts[0].price"),200);
    const config=await page.run("backendCall({op:'ai_plugin_status'})");
    // The synthetic connections vector has a placeholder key but no custom URL.
    // It is retained on disk and intentionally unavailable for use.
    assert.equal(config.config.invalidService,invalidService);
    assert.equal(config.config.hasApiKey,false);
    assert.ok(!JSON.stringify(config).includes('EXAMPLE-ONLY'));
    const report=await page.run("backendCall({op:'ai_read_report',id:'示例/样例.md'})");
    assert.equal(report.content,'期末示例\n第二行\n');
    const scripts=await page.run("backendCall({op:'list_scripts'})");
    assert.ok(scripts.items.some(x=>x.id==='example'));
    const book=await page.run("backendCall({op:'paper_snapshot',ccy:'USDT'})");
    assert.equal(book.trades.length,1);
    assert.equal(book.positions[0].basis,'200.20000000');
  }
  await restore(); // Mac standard
  await sample('中文分组',false);
  page.run("layers()");
  assert.match(page.run("$('object-tree').textContent"),/已保留原始记录/);
  page.run("closeObjectTree();placeHorizontalAtPrice(105);$('lock-all').click();$('hide-all').click();$('hide-all').click()");
  assert.equal(page.run("drawingList()[0].lock"),true);
  page.run("$('clear-drawings').click()");
  assert.equal(page.run("drawingList().length"),1);
  page.run("$('flyout').querySelector('.confirm-remove').click()");
  assert.equal(page.run("JSON.stringify(drawingRecords())"),'[{"type":"line"}]');
  page.run("undoDrawing();undoDrawing(true);undoDrawing()");
  assert.equal(page.run('chart.getOverlays().length'),1);
  page.run("workspace.watchGroups[0].name='Windows 改名';settingsPanel('backup');document.querySelector('.backup-option input').click();document.querySelector('.backup-settings section .primary').click()");
  await waitFor(()=>status().includes('导出成功'),'Windows UI re-export');
  const sent=page.sent.findLast(x=>x.body.action==='export_backup');
  assert.deepEqual(Object.keys(sent.body).sort(),['action','connections']);
  assert.equal(sent.body.connections,true);
  await restore(); // Mac including fake credentials
  await sample('中文分组',true);
  await restore(); // the edited Windows export, including the previous empty key scope
  await sample('Windows 改名',false,true);
  await restore(); // original automatic backup
  assert.equal(page.run("workspace.watch.some(a=>a.symbol==='NVDA')"),true);
  assert.equal(page.run("workspace.hubLayout.settings['ranks:2'].size"),3);
  assert.equal(page.run("chart.getOverlays().length"),1);
  console.log('PASS settings buttons → native v1 restore → restart, both Mac scopes, edit, re-export, re-import and undo');
};
