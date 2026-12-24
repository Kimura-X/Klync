'use strict';
const assert=require('node:assert/strict');

module.exports=async function verifyQuoteCopy({w,run,sent},waitFor){
  const byId=id=>w.document.getElementById(id);
  const ready=()=>waitFor(()=>byId('quote-copy-confirm')?.disabled===false,'single quote preview');
  const preview=()=>byId('quote-copy-preview').textContent;
  const rows=()=>preview().split('\n').filter(line=>/^\d{4}-\d\d-/.test(line)).length;
  const writes=()=>sent.filter(msg=>msg.body.action==='copy_text');
  const before=writes().length;
  const chartState=()=>run('JSON.stringify([view.source,view.symbol,view.period,workspace.watch,workspace.indicators])');
  const original=chartState();
  assert.ok(byId('copy-quote'),'Windows quote toolbar entry');
  byId('copy-quote').click();
  await ready();
  assert.match(preview(),/ETH\/USDT/);
  for(const name of ['MA','MACD','RSI'])assert.ok(preview().includes(name),name);
  assert.equal(rows(),60);
  byId('quote-copy-count').value='20';
  byId('quote-copy-count').dispatchEvent(new w.Event('change'));
  await ready();
  assert.equal(rows(),20);
  const text=preview();
  assert.equal(writes().length,before);
  byId('quote-copy-confirm').click();
  await waitFor(()=>!byId('panel').open,'Windows clipboard receipt');
  assert.equal(writes().length,before+1);
  assert.equal(writes().at(-1).body.text,text);

  run("openContextMenu(new MouseEvent('contextmenu',{clientX:80,clientY:80}))");
  assert.match(byId('ctx-menu').textContent,/复制此标的行情….*复制全部自选与持仓快照/);
  run('closeContextMenu()');

  run("openWatchContextMenu(new MouseEvent('contextmenu'),{source:'ashare',symbol:'SH600111',name:'测试股份'})");
  const copy=[...byId('ctx-menu').querySelectorAll('.ctx-item')].find(b=>b.textContent.includes('复制此标的行情'));
  assert.ok(copy);
  copy.click();
  await ready();
  assert.match(preview(),/SH600111/);
  assert.doesNotMatch(preview(),/ETH\/USDT|持仓/);
  run('closePanel()');
  assert.equal(writes().length,before+1);
  assert.equal(chartState(),original);
  console.log('PASS Windows quote preview, OHLCV range, indicators, clipboard receipt and watchlist cancellation');
};
