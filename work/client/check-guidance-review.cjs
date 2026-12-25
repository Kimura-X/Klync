// Hosted on both WebKit and WebView2. No real profile, browser storage, or native updates.
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate,pause,errors,bars}=require('./review-test-dom.cjs');
const calls=[];
let status={version:'1.3.5',lastVersion:'1.3.4',guideShown:true,enabled:true,available:'1.3.9',preview:false};
async function host(req){
  calls.push(req);
  if(req.action==='load')return {appearance:{menuBar:true}};
  if(req.action==='update_status')return status;
  if(req.action==='release_seen')return true;
  return {};
}
w.webkit={messageHandlers:{workspace:{postMessage:host},marketBars:{postMessage:async()=>({bars:structuredClone(bars),more:false,label:'测试'})}}};
const el=selector=>d.querySelector(selector);
const key=k=>d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
const ack=()=>calls.filter(c=>c.action==='release_seen').length;
const rect=(x,y,width,height)=>({x,y,left:x,top:y,width,height,right:x+width,bottom:y+height});
w.HTMLElement.prototype.getBoundingClientRect=function(){
  if(this.hidden||this.closest('[hidden]'))return rect(0,0,0,0);
  if(this.classList.contains('guide-card'))return rect(0,0,315,190);
  return this.id==='settings'||this.id==='guide-help'?rect(772,4,24,24):rect(16,50,104,27);
};
(async()=>{
  assert($('guide-help'),'permanent help entry');
  const load=()=>{evaluate(read('ui/release-notes.js'));evaluate(read('ui/guidance.js'));};
  for(const file of ['../market/vendor/klinecharts.min.js','ui/watch-groups.js','ui/features.js'])evaluate(read(file));
  load();
  evaluate(read('ui/app.js'));
  w.klyncUpdateState(status);
  await pause(120);
  const card=()=>el('.guide-card');
  const title=()=>el('.guide-card h2')?.textContent;
  assert.match(card().textContent,/1\.3\.5/);
  assert.doesNotMatch(card().textContent,/1\.3\.9|悬浮球|开始引导/);
  const newsActions=()=>[...card().querySelectorAll('button')].map(b=>b.textContent);
  assert.deepEqual(newsActions(),['知道了']);
  assert.equal(ack(),1);
  w.klyncUpdateState({...status,busy:true});w.klyncUpdateState(status);
  assert.equal(ack(),1);
  key('Escape');assert(!card());
  // Use the real button styles. An inherited 28px button box clipped the two-line menu.
  for(const file of ['style','guidance']){
    const style=d.createElement('style');
    style.textContent=read('ui/'+file+'.css');
    d.head.append(style);
  }
  $('guide-help').dispatchEvent(new w.MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0}));
  const rows=[...d.querySelectorAll('.guide-menu .guide-entry')];
  assert.equal(rows.length,3);
  for(const row of rows){
    assert.equal(w.getComputedStyle(row).height,'auto','each menu row must grow with its label and description');
    assert.equal(w.getComputedStyle(row).whiteSpace,'normal');
  }
  assert.notEqual(d.activeElement,rows[0],'mouse opening does not preselect a row');
  const firstRunEvents=()=>calls.filter(c=>['guide_seen','release_seen'].includes(c.action)).length;
  assert($('guide-replay'),'help lets an existing user replay the welcome');
  const priorSeen=firstRunEvents();
  for(const choice of ['guide-enter','guide-begin']){
    const replay=$('guide-replay');
    for(const type of ['mousedown','mouseup'])replay.dispatchEvent(new w.MouseEvent(type,{bubbles:true,cancelable:true,button:0}));
    assert(!el('.guide-menu'));
    assert(el('dialog.guide-welcome[open]'));
    assert.equal(title(),'Klync');
    assert(el('.welcome-brand svg'));
    assert(!$('welcome-hint'));
    assert.deepEqual(newsActions(),['直接进入','开始引导']);
    w.klyncUpdateState(status);
    $(choice).click(); // The buttons must work even during the opening animation.
    if(choice==='guide-begin'){assert(el('.guide-ring'));key('Escape');}
    assert(!card());
    assert.equal(firstRunEvents(),priorSeen,'manual playback does not acknowledge a release or onboarding');
    $('guide-help').click();
  }
  key('Escape');
  key('Enter');$('guide-help').click();
  assert.equal(d.activeElement,$('guide-start'),'keyboard users land on the first action');
  $('guide-news').click();assert.match(title(),/更新/);
  assert.deepEqual(newsActions(),['知道了']);
  assert.equal(d.activeElement,$('guide-ok'));
  $('guide-ok').click();assert(!card());
  $('guide-help').click();$('guide-start').click();
  assert.match(title(),/标的/);
  assert(el('.guide-ring'));
  const ime=new w.KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true});
  d.activeElement.dispatchEvent(ime);assert(card(),'IME escape is not a tour command');
  $('guide-try').click();
  assert($('panel').open);assert(!card());assert($('guide-stop'));
  evaluate('closePanel()');$('panel').dispatchEvent(new w.Event('close'));await pause(20);
  assert.match(title(),/自选/);
  key('ArrowLeft');assert.match(title(),/标的/);
  key('ArrowRight');assert.match(title(),/自选/);
  const prior=JSON.stringify(evaluate('workspace'));
  for(let i=0;i<18&&$('guide-next');++i)$('guide-next').click();
  assert(!card(),'finish returns to chart');
  assert.equal(JSON.stringify(evaluate('workspace')),prior);
  $('guide-help').click();$('guide-start').click();$('guide-try').click();$('guide-stop').click();
  assert($('panel').open,'stopping the tutorial must not close an active form');
  evaluate('closePanel()');$('panel').dispatchEvent(new w.Event('close'));await pause(10);
  assert(!card());assert(!$('guide-stop'));
  $('guide-help').click();$('guide-start').click();key('Escape');
  assert(!card());assert.equal(d.activeElement,$('guide-help'));
  w.klyncUpdateState(status);assert(!card());assert.equal(ack(),1);
  evaluate("settingsPanel('updates')");$('update-notes').click();
  assert(!$('panel').open);assert.match(card().textContent,/1\.3\.5/);key('Escape');
  assert.equal(ack(),1);
  w.klyncDesktop={features:['menuBar','backup','floatingBall'],send:(_,body)=>host(body)};
  evaluate("settingsPanel('chart')");
  assert(!$('floating-ball').checked);
  $('floating-ball').click();
  assert.equal(calls.filter(c=>c.action==='menubar_sync').at(-1).payload.floatingBall,true);
  w.toggleFloatingBall();assert(!$('floating-ball').checked);
  evaluate('closePanel()');
  $('guide-help').click();$('guide-news').click();
  assert.match(card().textContent,/悬浮球/);key('Escape');
  // Simulate normal launches, upgrades and old preferences that only recorded an announcement.
  for(const [lastVersion,version,guideShown,expected,packageVersion] of [
    ['','1.0.0',false,'guide_seen'],['1.3.4','1.3.5',false,'guide_seen'],
    ['1.3.5','1.3.5',false,'guide_seen'],['1.3.5','1.3.5',true,null],
    ['1.3.5','1.3.4',true,null],['1.3.9','1.3.10',true,'release_seen'],
    ['1.2.3','2.0.0',true,'release_seen'],
    ['0.1.113','0.1.0-dev',true,'release_seen','0.1.114']
  ]){
    delete require.cache[require.resolve('./review-test-dom.cjs')];
    const env=require('./review-test-dom.cjs');
    try{
      const seen=[];
      env.w.webkit={messageHandlers:{workspace:{postMessage:async req=>seen.push(req)}}};
      let laidOut=false;
      env.w.HTMLElement.prototype.getBoundingClientRect=()=>laidOut?rect(16,50,100,30):rect(0,0,0,0);
      for(const file of ['ui/features.js','ui/release-notes.js','ui/guidance.js'])env.evaluate(read(file));
      env.evaluate('installButtonPresses()');
      const current={lastVersion,version,guideShown,packageVersion},api=env.w.klyncGuide;
      const surface=()=>env.d.querySelector('.guide-card');
      env.$('panel').showModal();
      if(!lastVersion)api.update(current);
      api.ready();api.update(current);
      assert(!surface());assert.equal(seen.length,0);
      env.$('panel').close();env.$('panel').dispatchEvent(new env.w.Event('close'));await pause(1);
      if(expected==='guide_seen'){
        assert(!surface());assert.equal(seen.length,0,'no acknowledgement without a visible target');
      }
      laidOut=true;
      env.w.dispatchEvent(new env.w.Event('resize'));
      api.update(current);
      if(expected==='guide_seen'){
        const welcome=env.d.querySelector('dialog.guide-welcome[open]');
        assert(welcome,'first launch offers a choice before showing any highlights');
        assert.equal(welcome.querySelector('h2').textContent,'Klync');
        assert.equal(welcome.getAttribute('aria-label'),'欢迎使用 Klync');
        assert.equal(welcome.getAttribute('aria-describedby'),'welcome-detail');
        assert(!env.$('welcome-hint'));
        assert(env.$('welcome-detail'));
        assert.deepEqual([...welcome.querySelectorAll('button')].map(b=>b.textContent),['直接进入','开始引导']);
        assert(!env.d.querySelector('.guide-news,.guide-ring'));
        api.update(current);
        assert.equal(env.d.querySelectorAll('.guide-welcome').length,1);
        assert.equal(seen.length,1);
        if(lastVersion===version){
          const escape=()=>new env.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});
          welcome.dispatchEvent(new env.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,isComposing:true}));
          assert(welcome.open,'IME escape keeps the welcome open');
          welcome.dispatchEvent(escape());
        }else{
          const target=env.$(lastVersion?'guide-enter':'guide-begin');
          target.dispatchEvent(new env.w.MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}));
          assert(welcome.open,'wait for release on the same button');
          target.dispatchEvent(new env.w.MouseEvent('mouseup',{button:0,bubbles:true,cancelable:true}));
        }
        assert(!welcome.isConnected);
        if(!lastVersion){
          assert(env.d.querySelector('.guide-tour .guide-ring'));
          assert.match(surface().textContent,/搜索标的/);
          env.$('guide-skip').click();
        }else{
          assert(!surface(),'direct entry and Esc return straight to the workbench');
          env.$('guide-help').click();env.$('guide-start').click();
          assert(env.d.querySelector('.guide-ring'),'manual replay bypasses welcome');
          env.$('guide-skip').click();
        }
      }else if(expected==='release_seen'){
        assert(env.d.querySelector('.guide-news'));
        assert(surface().textContent.includes(packageVersion||version));
        assert.deepEqual([...surface().querySelectorAll('button')].map(b=>b.textContent),['知道了']);
        env.$('guide-ok').click();
      }
      api.update(current);env.d.dispatchEvent(new env.w.Event('visibilitychange'));
      assert(!surface(),'skip, close and repeated update notifications do not start another flow');
      assert.deepEqual(JSON.parse(JSON.stringify(seen)),expected?[{action:expected}]:[]);
      assert.deepEqual(env.errors,[]);
    }finally{env.w.close();}
  }
  assert.deepEqual(errors,[]);
  console.log('PASS offline welcome choices, announcements, version gating, replay, tutorial navigation, real dialogs and Windows floating preference');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
