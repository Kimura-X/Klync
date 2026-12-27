const assert=require('node:assert/strict');
const {read,w,d,$,evaluate,pause,errors,bars}=require('./review-test-dom.cjs');
const state={enabled:true,version:'1.3.2',build:'9',preview:true,automatic:true,available:'构建 9.1'};
const actions=[];
w.webkit={messageHandlers:{
  workspace:{postMessage:async req=>{
    if(req.action==='update_status')return {...state};
    if(req.action==='update_auto'){actions.push(JSON.stringify(req));state.automatic=req.enabled;return {...state};}
    if(req.action==='check_update'){actions.push(JSON.stringify(req));return true;}
    return {};
  }},
  marketBars:{postMessage:async()=>({bars:structuredClone(bars),more:false,label:'测试'})}
}};
(async()=>{
  for(const file of ['../market/vendor/klinecharts.min.js','ui/watch-groups.js','ui/features.js','ui/app.js'])evaluate(read(file));
  await pause(80);
  evaluate("settingsPanel('updates')");
  await pause(1);
  assert.equal($('update-current').textContent,'Klync 1.3.2');
  w.klyncUpdateState({...state,version:'1.4.0',build:'13',preview:false,available:''});
  assert.equal($('update-current').textContent,'Klync 1.4.0');
  w.klyncUpdateState(state);
  assert.equal($('update-channel').textContent,'本机测试');
  assert.ok($('settings').classList.contains('update-dot'));
  assert.ok(d.querySelector('[data-id=updates]').classList.contains('update-dot'));
  assert.equal($('update-check').textContent,'查看更新');
  assert.equal($('update-automatic').checked,true);
  assert(!$('update-notes'));
  assert($('update-automatic').compareDocumentPosition($('update-log'))&w.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.match($('update-log').textContent,/更新日志/);
  w.klyncUpdateState({...state,localInstall:true});
  assert.match($('update-channel').textContent,/正式通道/);
  assert(!$('update-automatic').disabled&&!$('update-check').disabled);
  assert.doesNotMatch($('update-detail').textContent,/仅检查本机/);
  w.klyncUpdateState(state);
  $('update-automatic').click();await pause(1);
  $('update-check').click();await pause(1);
  assert.deepEqual(actions.map(s=>JSON.parse(s)),[{action:'update_auto',enabled:false},{action:'check_update'}]);
  w.klyncUpdateState({...state,busy:true,available:''});
  assert.ok($('update-check').disabled);
  w.klyncUpdateState({...state,available:'',message:'更新校验失败，已停止更新。'});
  assert.match($('update-status').textContent,/校验失败/);
  assert.equal($('settings').classList.contains('update-dot'),false);
  assert.equal(d.querySelector('[data-id=updates]').classList.contains('update-dot'),false);
  w.klyncUpdateState({...state});
  assert.ok($('settings').classList.contains('update-dot'));
  w.klyncUpdateState({...state,available:'',message:'已是最新版本'});
  assert.equal($('update-status').textContent,'已是最新版本');
  assert.equal($('update-automatic').checked,false);
  assert.equal($('settings').classList.contains('update-dot'),false);
  for(const preview of [true,false]){
    w.klyncUpdateState({...state,preview,enabled:false,automatic:true,message:'更新组件不可用。'});
    assert.equal($('update-channel').textContent,'未启用');
    assert.ok($('update-automatic').disabled&&!$('update-automatic').checked&&$('update-check').disabled);
    assert.equal($('settings').classList.contains('update-dot'),false);
    assert.match($('update-detail').textContent,/不会自动检查/);
    assert.equal($('update-status').textContent,'更新组件不可用。');
  }
  w.klyncUpdateState({...state,preview:false,available:'',automatic:false});
  assert.equal($('update-channel').textContent,'正式版');
  assert.doesNotMatch($('update-detail').textContent,/每 12 小时/);
  w.klyncUpdateState({...state,available:'<i>test</i>'});
  assert.equal($('update-status').querySelector('i'),null);
  w.klyncDesktop={features:['backup']};
  const summary=()=>$('update-preferences').textContent;
  w.klyncUpdateState({...state});
  assert.match(summary(),/不会下载、安装或重启/);
  assert.doesNotMatch(summary(),/确认后下载/);
  w.klyncUpdateState({...state,enabled:false,available:''});
  assert.equal($('update-channel').textContent,'未启用');
  assert.doesNotMatch(summary(),/确认后下载|仅检查本机测试包/);
  assert.ok($('update-check').disabled && $('update-automatic').disabled);
  w.klyncUpdateState({...state,preview:false});
  assert.match(summary(),/确认后下载/);
  assert.equal($('update-channel').textContent,'正式版');
  assert.deepEqual(errors,[]);
  console.log('PASS update preferences, badge, native-only check, disabled state and text escaping');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
