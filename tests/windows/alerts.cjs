'use strict';
const assert = require('node:assert/strict');

module.exports = async function verifyAlerts({w,run,sent},waitFor) {
  const root=w.document.getElementById('panel-body');
  const button = text => [...root.querySelectorAll('button')].find(b=>b.textContent===text);
  const count = () => sent.filter(x=>x.body.action==='price_alert').length;
  const price = () => root.querySelector('[placeholder="输入目标价格"]');
  const note = () => root.querySelector('[placeholder^="备注"]');
  let tones=0, closed=0;
  w.AudioContext=class {
    currentTime=0;
    createOscillator(){return {frequency:{setValueAtTime(){}},connect(){},start(){tones++;},stop(){this.onended?.();}};}
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
    close(){closed++;}
  };
  run("settingsPanel('dingtalk')");
  await waitFor(()=>button('保存钉钉配置'),'DingTalk panel');
  assert.doesNotMatch(root.textContent,/0600|~\/\.config/);
  assert.match(root.textContent,/LOCALAPPDATA/);
  assert.equal(root.querySelector('[placeholder^="https://oapi"]').type,'password');
  run("closePanel();document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',altKey:true,bubbles:true,cancelable:true}))");
  price().value='-3';
  button('创建警报').click();
  assert.equal(run('workspace.alerts.length'),0);
  price().value='110';
  note().value='不要显示在系统通知中';
  price().dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));
  assert.equal(run('workspace.alerts.length'),0);
  button('创建警报').click();
  const id=run('workspace.alerts[0].id');
  button('编辑').click();
  price().value='111.5';
  button('保存修改').click();
  assert.equal(run('workspace.alerts[0].id'),id);
  assert.equal(run('workspace.alerts[0].price'),111.5);
  assert.equal(run('workspace.alerts.length'),1);
  run("checkPriceAlerts({source:'okx',symbol:'ETH/USDT'},112,105)");
  assert.equal(run('workspace.alerts.length'),1);
  run("checkPriceAlerts(view,112,110);checkPriceAlerts(view,112,110)");
  await waitFor(()=>run("workspace.alertHistory[0]?.delivery==='skipped'"),'DingTalk disabled');
  assert.equal(run('workspace.alerts.length'),0);
  assert.equal(tones,1);
  assert.equal(closed,1);
  assert.equal(count(),0,'system notifications are opt-in');
  run("workspace.appearance.systemNotifications=true;openAlertsPanel(95)");
  button('创建警报').click();
  run("checkPriceAlerts(view,94,97)");
  await waitFor(()=>count()===1,'notification');
  const payload=sent.findLast(x=>x.body.action==='price_alert').body;
  assert.match(payload.text,/ETH\/USDT/);
  assert.equal(run("workspace.alertHistory[0].cond"),'below');
  run("workspace.appearance.privacyMode=true;openAlertsPanel(123)");
  note().value='隐私备注';
  button('创建警报').click();
  run("checkPriceAlerts(view,124,122)");
  await waitFor(()=>count()===2 && run("workspace.alertHistory.every(x=>x.delivery==='skipped')"),'masked notification');
  const hidden = sent.findLast(x=>x.body.action==='price_alert').body;
  assert.doesNotMatch(JSON.stringify(hidden),/隐私备注|ETH|123|124/);
  assert.equal(run('workspace.alertHistory.length'),3);
  assert.doesNotMatch(run("JSON.stringify(workspace.alertHistory)"),/隐私备注|Webhook/);
  run(`workspace.appearance.privacyMode=false;workspace.appearance.systemNotifications=false;
    workspace.alertHistory[0].delivery='pending';openAlertsPanel(200);`);
  button('创建警报').click();
  run("closePanel();saveWorkspace()");
  console.log("PASS Windows alerts, IME, edit, per-source crossing once, audio cleanup, opt-in system privacy and skipped DingTalk");
};
