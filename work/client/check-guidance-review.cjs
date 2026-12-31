// Hosted on both WebKit and WebView2. No real profile, browser storage, or native updates.
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate,pause,errors,bars}=require('./review-test-dom.cjs');
const calls=[];
let status={version:'1.3.5',lastVersion:'1.3.4',guideShown:true,enabled:true,available:'1.3.9',preview:false};
async function host(req){
  calls.push(req);
  if(req.action==='load')return {appearance:{menuBar:true}};
  if(req.payload?.op==='paper_snapshot')return {ccy:req.payload.ccy,revision:0,available:'100000',positions:[],pending:[],history:[],trades:[],feeRate:'0.001'};
  if(req.action==='update_status')return status;
  if(req.action==='release_seen'||req.action==='check_update')return true;
  return {};
}
w.webkit={messageHandlers:{workspace:{postMessage:host},marketBars:{postMessage:async()=>({bars:structuredClone(bars),more:false,label:'测试'})}}};
const el=selector=>d.querySelector(selector);
const key=k=>d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
const ack=()=>calls.filter(c=>c.action==='release_seen').length;
const rect=(x,y,width,height)=>({x,y,left:x,top:y,width,height,right:x+width,bottom:y+height});
w.HTMLElement.prototype.getBoundingClientRect=function(){
  if(this.hidden||this.closest('[hidden]'))return rect(0,0,0,0);
  if(this.id==='welcome-prompt')return rect(0,0,280,166);
  if(this.classList.contains('guide-card'))return rect(0,0,315,190);
  if(this.id==='layout-quick')return rect(820,40,28,28);
  if(this.id==='flyout')return rect(808,74,208,218);
  if(this.id==='paper-btn')return rect(350,el('.guide-paper')?w.innerHeight-24:w.innerHeight+180,64,20);
  return this.id==='settings'||this.id==='guide-help'?rect(772,4,24,24):rect(16,50,104,27);
};
(async()=>{
  assert($('guide-help'),'permanent help entry');
  const load=()=>{evaluate(read('ui/release-notes.js'));evaluate(read('ui/guidance.js'));};
  for(const file of ['../market/vendor/klinecharts.min.js','ui/watch-groups.js','ui/features.js','ui/quote-copy.js'])evaluate(read(file));
  evaluate(read('ui/paper-margin.js'));
  evaluate(read('ui/paper-layout.js'));
  evaluate(read('ui/paper.js'));
  load();
  evaluate(read('ui/app.js'));
  w.klyncUpdateState(status);
  await pause(120);
  const card=()=>el('.guide-card');
  const title=()=>el('.guide-card h2')?.textContent;
  assert.equal(el('.guide-news .guide-meta').textContent,'Klync 1.3.5');
  assert.doesNotMatch(card().textContent,/1\.3\.9|悬浮球|开始引导/);
  const newsActions=()=>[...card().querySelectorAll('button')].map(b=>b.textContent);
  assert.deepEqual(newsActions(),['知道了']);
  assert.equal(ack(),1);
  w.klyncUpdateState({...status,busy:true});w.klyncUpdateState(status);
  assert.equal(ack(),1);
  $('settings').focus();
  assert(d.querySelector('.guide-news'),'startup focus restoration must not swallow the announcement');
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
  assert.equal($('guide-start').querySelector('strong').textContent,'操作引导');
  for(const row of rows){
    assert.equal(w.getComputedStyle(row).height,'auto','each menu row must grow with its label and description');
    assert.equal(w.getComputedStyle(row).whiteSpace,'normal');
  }
  assert.notEqual(d.activeElement,rows[0],'mouse opening does not preselect a row');
  const firstRunEvents=()=>calls.filter(c=>['guide_seen','release_seen'].includes(c.action)).length;
  assert($('guide-replay'),'help lets an existing user replay the welcome');
  const priorSeen=firstRunEvents();
  const finishFilm=(doc,eventName='animationend',animationName='welcome-dock')=>{
    const scene=doc.querySelector('.welcome-scene');
    const event=new doc.defaultView.Event(eventName,{bubbles:true});
    Object.defineProperty(event,'animationName',{value:animationName});
    scene.dispatchEvent(event);
  };
  const docked=(doc,hub=false)=>{
    assert(!doc.querySelector('dialog.guide-welcome,.welcome-scene'),'no overlay left on the chart');
    assert(!doc.querySelector('.tabbar-right :is(#guide-begin,#guide-enter)'),'never insert choices into the toolbar');
    const prompt=doc.querySelector('.guide-layer.guide-prompt .guide-card#welcome-prompt');
    assert(prompt&&!prompt.hasAttribute('inert'));
    assert.equal(prompt.getAttribute('role'),'dialog');
    assert(!prompt.hasAttribute('aria-modal'));
    const heading=doc.getElementById(prompt.getAttribute('aria-labelledby'));
    const detail=doc.getElementById(prompt.getAttribute('aria-describedby'));
    assert(heading&&prompt.contains(heading)&&heading.textContent==='操作引导');
    assert(detail&&prompt.contains(detail)&&detail.textContent.includes('高亮'));
    assert.match(detail.textContent,hub?/行情卡片.*布局.*图表/:/搜索标的.*自选.*价格警报/);
    assert.doesNotMatch(detail.textContent,hub?/价格警报/:/行情卡片/);
    assert(prompt.querySelector('.guide-compass[aria-hidden="true"] svg'));
    assert.deepEqual([...prompt.querySelectorAll('button')].map(b=>b.textContent),['跳过','开始引导']);
    return prompt;
  };
  function staged(doc){
    const scene=doc.querySelector('.welcome-scene');
    const prompt=scene.querySelector('#welcome-prompt');
    assert(prompt&&prompt.hasAttribute('inert'),'measure the real prompt before the fold without exposing its controls');
    assert.equal(doc.querySelectorAll('#welcome-prompt').length,1);
    assert(!doc.querySelector('.tabbar-right #guide-begin'));
    return prompt;
  }
  for(const choice of ['guide-enter','guide-begin','guide-skip-film']){
    const replay=$('guide-replay');
    for(const type of ['mousedown','mouseup'])replay.dispatchEvent(new w.MouseEvent(type,{bubbles:true,cancelable:true,button:0}));
    assert(!el('.guide-menu'));
    const film=el('dialog.guide-welcome[open]');
    assert(film&&film.querySelector('.welcome-brand svg'));
    const destination=staged(d),scene=el('.welcome-scene');
    assert.equal(film.querySelector('.welcome-brand h2').textContent,'Klync');
    assert.equal(film.querySelector('#guide-skip-film').textContent,'跳过');
    const checkBounds=()=>{
      const r=destination.getBoundingClientRect(),help=$('guide-help').getBoundingClientRect();
      assert.equal(parseFloat(scene.style.left),help.right-r.width);
      assert.equal(parseFloat(scene.style.top),help.bottom+10);
      assert.equal(parseFloat(scene.style.width),r.width);
      assert.equal(parseFloat(scene.style.height),r.height);
    };
    checkBounds();
    destination.getBoundingClientRect=()=>rect(0,0,280,145);
    w.dispatchEvent(new w.Event('resize'));checkBounds();
    w.klyncUpdateState(status);
    finishFilm(d,'animationend','welcome-turn');
    assert(film.open,'inner animations cannot finish the intro');
    if(choice!=='guide-skip-film'){
      finishFilm(d);
      const floating=docked(d);
      assert.equal(floating,destination,'handoff keeps the same card and its controls');
      assert.equal(d.activeElement,floating);
      assert.equal(floating.style.left,scene.style.left);
      assert.equal(floating.style.top,scene.style.top);
      const helpBox=$('guide-help').getBoundingClientRect();
      assert.equal(parseFloat(floating.style.top),helpBox.bottom+10);
      assert.equal(parseFloat(floating.style.left)+floating.getBoundingClientRect().width,helpBox.right);
      w.dispatchEvent(new w.Event('resize'));
      assert.equal(d.querySelectorAll('#welcome-prompt').length,1);
    }
    $(choice).click();
    if(choice==='guide-begin'){assert(el('.guide-ring'));key('Escape');}
    assert(!card());assert(!el('.guide-welcome,#welcome-prompt'));
    assert.equal(firstRunEvents(),priorSeen,'manual playback does not acknowledge a release or onboarding');
    $('guide-help').click();
  }
  // Simulate a suspended animation timeline. The fallback must release the entire workbench.
  const originalTimeout=w.setTimeout;
  let fallback;
  w.setTimeout=(fn,ms,...args)=>{
    if(ms>2000&&ms<4000){fallback=fn;return 0;}
    return originalTimeout(fn,ms,...args);
  };
  try{$('guide-replay').click();}finally{w.setTimeout=originalTimeout;}
  assert(el('dialog.guide-welcome[open]')&&fallback);
  fallback();docked(d);
  $('guide-enter').click();$('guide-help').click();
  const originalMedia=w.matchMedia;
  w.matchMedia=()=>({matches:true});
  const priorHub=w.isMarketHubOpen;
  w.isMarketHubOpen=()=>true;
  $('guide-replay').click();docked(d,true);
  key('Escape');assert(!card(),'Esc dismisses the prompt');
  w.isMarketHubOpen=priorHub;
  $('guide-help').click();$('guide-replay').click();docked(d);
  const outside=new w.MouseEvent('pointerdown',{bubbles:true,cancelable:true,button:0});
  $('chart').dispatchEvent(outside);
  assert(!card()&&!outside.defaultPrevented,'one pointer press dismisses the prompt and reaches the chart');
  $('guide-help').click();$('guide-replay').click();docked(d);
  $('guide-help').click();assert(el('.guide-menu'),'one click switches from the prompt to Help');$('guide-replay').click();
  assert.equal(d.querySelectorAll('#welcome-prompt').length,1,'reduced motion bypasses the film and replay replaces the prompt');
  $('guide-help').click();$('guide-start').click();assert(!$('welcome-prompt'));key('Escape');
  w.matchMedia=originalMedia;
  $('guide-help').click();
  key('Escape');
  key('Enter');$('guide-help').click();
  assert.equal(d.activeElement,$('guide-start'),'keyboard users land on the first action');
  w.klyncUpdateState({...status,version:'1.4.0',preview:true,localInstall:true});
  $('guide-news').click();assert.match(title(),/更新/);
  assert.equal(el('.guide-news .guide-meta').textContent,'Klync 1.4.0');
  w.klyncUpdateState(status);
  assert.deepEqual(newsActions(),['知道了']);
  assert.equal(d.activeElement,$('guide-ok'));
  $('guide-ok').click();assert(!card());
  $('guide-help').click();$('guide-start').click();
  assert.match(title(),/标的/);
  assert.match(el('.guide-tour .guide-meta').textContent,/操作引导/);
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
  const preview=()=>{
    assert.equal(title(),'分屏布局');
    const menu=$('flyout');
    assert(!menu.hidden&&menu.hasAttribute('inert'),'layout opens as a preview without switching charts');
    assert.equal($('layout-quick').getAttribute('aria-expanded'),'true');
    assert.equal($('guide-help').getAttribute('aria-expanded'),'true');
    assert.deepEqual([...menu.querySelectorAll('[role=menuitemradio]')].map(b=>b.firstChild.textContent),
      ['单图模式','左右双图','上下双图','四图网格 (2×2)']);
    assert(menu.querySelector('[role=menuitemcheckbox]'));
    assert(parseFloat(card().style.left)+card().getBoundingClientRect().width<menu.getBoundingClientRect().left,'layout options stay visible');
    assert.equal(d.activeElement,$('guide-next'));
  };
  const closed=()=>{
    assert($('flyout').hidden&&!$('flyout').hasAttribute('inert'));
    assert.equal($('layout-quick').getAttribute('aria-expanded'),'false');
  };
  const advanceTo=name=>{
    for(let j=0;j<18&&$('guide-next')&&title()!==name;j++)$('guide-next').click();
    assert.equal(title(),name);
  };
  const visited=[];
  const beforeCopy=calls.filter(c=>c.action==='copy_text').length;
  for(let i=0;i<18&&$('guide-next');++i){
    visited.push(title());
    if(title()==='分屏布局'){
      preview();w.dispatchEvent(new w.Event('resize'));preview();
      key('ArrowLeft');closed();key('ArrowRight');preview();
    }else closed();
    if(title()==='复制行情')assert.match(card().textContent,/一键复制.*现价.*历史 K 线.*指标.*AI/);
    if(title()==='K 线回放')assert.match(card().textContent,/起点.*空格.*单步/);
    if(title()==='模拟交易'){
      assert.match(card().textContent,/虚拟资金.*不会.*真实订单/);
      assert(!$('paper-desk').hidden);
      assert.equal($('paper-btn').getAttribute('aria-expanded'),'true');
      assert.equal(parseFloat(el('.guide-ring').style.top),$('paper-desk').getBoundingClientRect().top-4);
    }
    if(['回放练习','交易统计'].includes(title())){
      assert(!$('paper-desk').hidden);
      assert($(title()==='回放练习'?'paper-practice':'paper-stats'));
    }
    $('guide-next').click();
  }
  for(const name of ['分屏布局','复制行情','K 线回放','模拟交易','回放练习','交易统计'])assert.equal(visited.filter(t=>t===name).length,1,name);
  assert(!card(),'finish returns to chart');
  assert(!el('.guide-paper'),'footer returns to its original place');
  assert(!calls.some(c=>c.payload?.op==='paper_confirm'));
  $('guide-help').click();$('guide-start').click();advanceTo('模拟交易');
  key('Escape');assert($('paper-desk').hidden);
  $('paper-btn').click();await pause(10);
  $('guide-help').click();$('guide-start').click();advanceTo('交易统计');
  key('Escape');assert(!$('paper-desk').hidden,'keep the user’s previous desk open');
  $('paper-btn').click();
  assert.equal(JSON.stringify(evaluate('workspace')),prior);
  assert(!$('panel').open&&$('paper-desk').hidden&&!evaluate('replayState'));
  for(const cancel of [()=>key('Escape'),()=>$('guide-skip').click(),()=>$('guide-close').click()]){
    $('guide-help').click();$('guide-start').click();advanceTo('分屏布局');preview();
    cancel();closed();assert(!card());
  }
  $('layout-quick').click();
  assert(!$('flyout').hidden&&!$('flyout').hasAttribute('inert'),'normal layout menu remains usable');
  $('layout-quick').click();closed();
  w.isMarketHubOpen=()=>true;
  $('guide-help').click();$('guide-start').click();
  for(let n=0;n<18&&$('guide-next');n++){
    assert(!visited.includes(title())||title()==='设置与备份','chart controls stay out of the overview tour');
    closed();$('guide-next').click();
  }
  w.isMarketHubOpen=priorHub;
  $('guide-help').click();$('guide-start').click();advanceTo('复制行情');
  $('guide-try').click();
  assert($('panel').open&&$('quote-copy-confirm')&&$('guide-stop'));
  evaluate('closePanel()');$('panel').dispatchEvent(new w.Event('close'));await pause(15);
  assert(el('.guide-tour')&&title()!=='复制行情');key('Escape');
  assert.equal(calls.filter(c=>c.action==='copy_text').length,beforeCopy,'no automatic copying');
  $('guide-help').click();$('guide-start').click();$('guide-try').click();$('guide-stop').click();
  assert($('panel').open,'stopping the tutorial must not close an active form');
  evaluate('closePanel()');$('panel').dispatchEvent(new w.Event('close'));await pause(10);
  assert(!card());assert(!$('guide-stop'));
  $('guide-help').click();$('guide-start').click();key('Escape');
  assert(!card());assert.equal(d.activeElement,$('guide-help'));
  w.klyncUpdateState(status);assert(!card());assert.equal(ack(),1);
  evaluate("settingsPanel('updates')");
  assert($('panel').open&&!$('update-notes'));
  assert.match($('update-log').textContent,/内置.*Python.*历史 K 线.*夜盘行情.*1\.5\.1.*异动通知/);
  assert.match($('update-log').textContent,/更新日志.*异动通知.*5 分钟.*3%.*连续放量.*浮窗持仓.*主题预览.*1\.5\.0.*主题工坊.*浮窗.*1\.4\.3.*指标.*双击.*1\.4\.2.*独立窗口.*交易统计.*1\.4\.1.*升级公告.*1\.4\.0.*1\.3\.5/);
  assert.doesNotMatch($('update-log').textContent,/悬浮球|Windows 旧版用户|Klync-Windows-x64|跳过此版本|桌面快捷方式/);
  evaluate('closePanel()');
  assert.equal(ack(),1);
  const found={...status,automatic:true,checked:100,lastVersion:status.version};
  w.klyncUpdateState(found);
  assert(!card(),'the Mac update channel retains its own UI');
  w.klyncDesktop={features:['menuBar','backup','floatingBall'],send:(_,body)=>host(body)};
  for(const flags of [{busy:true},{enabled:false},{automatic:false},{available:''},{available:'1.3.5'},{available:'1.3.4'}]){
    w.klyncUpdateState({...found,...flags});assert(!card());
  }
  $('panel').showModal();
  w.klyncUpdateState(found);assert(!card(),'wait for open dialogs');
  $('panel').close();$('panel').dispatchEvent(new w.Event('close'));await pause(1);
  const update=()=>el('.guide-update .guide-card');
  const badge=()=>$('settings').classList.contains('update-dot');
  assert(update()&&badge(),'automatic Windows check offers the new version next to Help');
  assert.match(title(),/发现新版本.*1\.3\.9/);
  assert.equal(parseFloat(update().style.left)+update().getBoundingClientRect().width,$('guide-help').getBoundingClientRect().right);
  assert.equal($('guide-update-now').textContent,'立即更新');
  assert.equal($('guide-update-skip').textContent,'跳过此版本');
  $('guide-close').click();w.klyncUpdateState(found);await pause(1);
  assert(!card()&&badge(),'closing keeps the red dot without re-opening on a duplicate status');
  w.klyncUpdateState({...found,checked:200});
  const checkCount=()=>calls.filter(c=>c.action==='check_update').length;
  const before=checkCount();
  $('guide-update-now').click();await pause(1);
  assert(!card()&&checkCount()===before+1,'request native review before installing');
  assert.deepEqual(Object.keys(calls.findLast(c=>c.action==='check_update')),['action']);
  assert(!calls.some(c=>c.action==='install_update'));
  w.klyncUpdateState({...found,checked:300,preview:true});
  assert(update()&&!update().textContent.includes('立即更新'),'offline previews cannot install');
  w.klyncUpdateState({...found,busy:true,available:''});
  assert(!card()&&!badge());
  w.klyncUpdateState({...found,checked:400});
  w.klyncUpdateState({...found,checked:500,available:'1.3.10'});
  assert.match(title(),/1\.3\.10/);
  const send=w.klyncDesktop.send,skips=[];
  w.klyncDesktop.send=async(channel,req)=>{
    if(req.action!=='skip_update')return send(channel,req);
    skips.push(JSON.stringify(req));
    if(skips.length===1)throw new Error('preference unavailable');
    return {...found,checked:500,available:''};
  };
  $('guide-update-skip').click();await pause(1);
  assert(update()&&badge()&&!$('guide-update-skip').disabled,'retry a failed preference write');
  $('guide-update-skip').click();$('guide-update-skip').click();await pause(1);
  assert.equal(skips.length,2);
  assert.deepEqual(JSON.parse(skips[1]),{action:'skip_update',version:'1.3.10'});
  assert(!card()&&!badge());assert.equal(ack(),1);
  w.klyncDesktop.send=send;
  w.klyncUpdateState(status);
  evaluate("settingsPanel('chart')");
  assert(!$('floating-ball').checked);
  $('floating-ball').click();
  assert.equal(calls.filter(c=>c.action==='menubar_sync').at(-1).payload.floatingBall,true);
  w.toggleFloatingBall();assert(!$('floating-ball').checked);
  evaluate('closePanel()');
  $('guide-help').click();$('guide-news').click();
  assert.equal(el('.guide-news .guide-meta').textContent,'Klync 1.3.5');
  function checkWindowsNews(root){
    assert.doesNotMatch(root.textContent,/内置 Python|夜盘行情|DMG/);
    assert.doesNotMatch(root.textContent,/旧版用户|手动下载安装|手动安装一次|Klync-Windows-x64/);
    assert.match(root.textContent,/异动通知.*5 分钟.*3%.*连续放量.*浮窗持仓.*主题预览.*慢放.*重播.*涨跌色/);
    assert.doesNotMatch(root.textContent,/自定义 K 线涨跌色/);
  }
  checkWindowsNews(card());
  assert.doesNotMatch(card().textContent,/桌面快捷方式|跳过此版本|独立窗口/);
  key('Escape');
  evaluate("settingsPanel('updates')");
  checkWindowsNews($('update-log'));
  assert.equal($('update-log').querySelector('summary').textContent,'Klync 1.2.0');
  assert.match($('update-log').textContent,/1\.2\.0.*主题工坊.*1\.1\.3.*指标.*双击.*1\.1\.2.*独立窗口.*回放练习.*交易统计.*删除.*右上角.*跳过此版本.*1\.1\.1.*桌面快捷方式.*更新助手.*1\.1\.0/);
  evaluate('closePanel()');
  // A skipped version belongs only to this platform, strictly between the two versions.
  function checkArchive(version,lastVersion,expected,flags={}){
    w.klyncUpdateState({...status,version,lastVersion,...flags});
    w.klyncGuide.news();
    const body=card().querySelector('.guide-news-body');
    assert(body&&!body.contains($('guide-ok'))&&!body.contains(el('.guide-meta')));
    assert.deepEqual([...body.querySelectorAll('h3')].map(x=>x.textContent),expected.map(v=>'Klync '+v));
    assert.equal(body.querySelectorAll('section').length,expected.length);
    if(expected.includes('1.5.1'))assert.match(body.textContent,/异动通知.*连续放量.*浮窗持仓.*主题预览/);
    for(const group of body.querySelectorAll('section'))assert(group.querySelectorAll('li').length>=2);
    if(expected.includes(w.klyncDesktop?'1.2.0':'1.5.0'))
      assert.match(body.textContent,/主题工坊.*只换颜色.*只换风格.*本地.*浮窗.*货币.*隐藏/);
    if(expected.includes('1.4.3')||expected.includes('1.1.3'))
      assert.match(body.textContent,/指标.*颜色.*隐藏.*双击.*主题.*持仓/);
    if(expected.includes('1.1.0')&&w.klyncDesktop)assert.match(body.textContent,/桌面悬浮球/);
    if(expected.includes('1.1.1')&&w.klyncDesktop)assert.match(body.textContent,/桌面快捷方式.*更新助手/);
    if(expected.includes('1.1.2'))assert.match(body.textContent,/右上角.*跳过此版本/);
    if(expected.includes('1.4.2')){
      assert.match(body.textContent,/独立窗口.*交易统计/);
      assert.doesNotMatch(body.textContent,/跳过此版本/);
    }
    if(expected.includes('1.4.1'))assert.match(body.textContent,/升级公告/);
    if(expected.includes('1.4.0'))assert.match(body.textContent,/回放练习/);
    if(!w.klyncDesktop)assert.doesNotMatch(body.textContent,/Windows 旧版用户|桌面悬浮球/);
    $('guide-ok').click();
  }
  checkArchive('1.2.1','1.2.0',[]);
  checkArchive('1.2.1','1.1.3',['1.2.0']);
  checkArchive('1.2.1','1.2.1',['1.2.0'],{upgradedFrom:'1.1.3'});
  checkArchive('1.2.0','1.1.3',[]);
  checkArchive('1.2.0','1.1.2',['1.1.3']);
  checkArchive('1.2.0','1.2.0',['1.1.3'],{upgradedFrom:'1.1.2'});
  checkArchive('1.1.3','1.1.2',[]);
  checkArchive('1.1.3','1.1.0',['1.1.2','1.1.1']);
  checkArchive('1.1.3','1.1.3',['1.1.2'],{upgradedFrom:'1.1.1'});
  checkArchive('1.1.2','1.1.1',[]);
  checkArchive('1.1.2','1.1.0',['1.1.1']);
  checkArchive('1.1.2','1.0.0',['1.1.1','1.1.0','1.0.1']);
  checkArchive('1.1.2','1.1.2',['1.1.1','1.1.0'],{upgradedFrom:'1.0.1'});
  checkArchive('1.1.1','1.0.0',['1.1.0','1.0.1']);
  checkArchive('1.1.1','1.0.1',['1.1.0']);
  checkArchive('1.1.1','1.1.0',[]);
  checkArchive('1.1.1','1.1.1',['1.1.0'],{upgradedFrom:'1.0.1'});
  delete w.klyncDesktop;
  checkArchive('1.5.2','1.5.1',[]);
  checkArchive('1.5.2','1.5.0',['1.5.1']);
  checkArchive('1.5.2','1.5.2',['1.5.1','1.5.0'],{upgradedFrom:'1.4.3'});
  checkArchive('1.5.1','1.5.0',[]);
  checkArchive('1.5.1','1.4.3',['1.5.0']);
  checkArchive('1.5.1','1.5.1',['1.5.0'],{upgradedFrom:'1.4.3'});
  checkArchive('1.5.0','1.4.3',[]);
  checkArchive('1.5.0','1.4.2',['1.4.3']);
  checkArchive('1.5.0','1.5.0',['1.4.3'],{upgradedFrom:'1.4.2'});
  checkArchive('1.4.3','1.4.2',[]);
  checkArchive('1.4.3','1.4.0',['1.4.2','1.4.1']);
  checkArchive('1.4.3','1.4.3',['1.4.2'],{upgradedFrom:'1.4.1'});
  checkArchive('1.4.2','1.4.1',[]);
  checkArchive('1.4.2','1.4.0',['1.4.1']);
  checkArchive('1.4.2','1.3.3',['1.4.1','1.4.0','1.3.5','1.3.4']);
  checkArchive('1.4.2','1.4.2',['1.4.1','1.4.0'],{upgradedFrom:'1.3.5'});
  checkArchive('1.4.1','1.3.3',['1.4.0','1.3.5','1.3.4']);
  checkArchive('1.4.1','1.3.5',['1.4.0']);
  checkArchive('1.4.1','1.4.0',[]);
  checkArchive('1.4.1','1.4.1',['1.4.0','1.3.5'],{upgradedFrom:'1.3.4'});
  checkArchive('1.4.1','',[]);
  checkArchive('1.4.1','',['1.4.0','1.3.5','1.3.4','1.3.3','1.3.2','1.3.1','1.3.0','1.2.0','1.1.0','1.0.0'],{releasePending:true});
  checkArchive('1.4.1','1.3.10',['1.4.0']);
  checkArchive('1.4.1','1.5.0',[]);
  checkArchive('1.4.1','invalid',[]);
  // Simulate normal launches, upgrades and old preferences that only recorded an announcement.
  for(const [lastVersion,version,guideShown,expected,packageVersion,releasePending=false,afterWelcome=false] of [
    ['','1.0.0',false,'guide_seen'],['1.3.4','1.3.5',false,'guide_seen',null,false,true],
    ['','1.4.0',false,'guide_seen',null,true,true],
    ['1.4.0','1.4.0',false,'guide_seen',null,true,true],
    ['1.4.0','1.4.0',true,'release_seen',null,true],
    ['1.4.0','1.4.0',true,null],
    ['1.3.3','1.4.1',true,'release_seen'],['1.4.0','1.4.1',true,'release_seen'],['1.1.0','1.1.1',true,'release_seen'],
    ['1.1.1','1.1.1',true,null],['1.4.1','1.4.1',true,null],
    ['1.5.1','1.5.2',true,'release_seen'],['1.5.2','1.5.2',true,null],
    ['1.5.0','1.5.1',true,'release_seen'],['1.2.0','1.2.1',true,'release_seen'],
    ['1.5.1','1.5.1',true,null],['1.2.1','1.2.1',true,null],
    ['1.4.3','1.5.0',true,'release_seen'],['1.1.3','1.2.0',true,'release_seen'],
    ['1.5.0','1.5.0',true,null],['1.2.0','1.2.0',true,null],
    ['1.4.2','1.4.3',true,'release_seen'],['1.1.2','1.1.3',true,'release_seen'],
    ['1.4.3','1.4.3',true,null],['1.1.3','1.1.3',true,null],
    ['1.4.1','1.4.2',true,'release_seen'],['1.1.1','1.1.2',true,'release_seen'],
    ['1.1.2','1.1.2',true,null],['1.4.2','1.4.2',true,null],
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
      const current={lastVersion,version,guideShown,packageVersion,releasePending},api=env.w.klyncGuide;
      const surface=()=>env.d.querySelector('.guide-card,.guide-welcome');
      env.$('panel').showModal();
      if(!lastVersion)api.update(current);
      api.ready();api.update(current);
      assert(!surface());assert.equal(seen.length,0);
      env.$('panel').close();env.$('panel').dispatchEvent(new env.w.Event('close'));await pause(1);
      assert(!surface());assert.equal(seen.length,0,'no acknowledgement without a visible target');
      laidOut=true;
      env.w.dispatchEvent(new env.w.Event('resize'));
      api.update(current);
      if(expected==='guide_seen'){
        const welcome=env.d.querySelector('dialog.guide-welcome[open]');
        assert(welcome,'first launch offers a choice before showing any highlights');
        const pending=staged(env.d);
        assert.equal(welcome.querySelector('.welcome-brand h2').textContent,'Klync');
        assert.equal(welcome.getAttribute('aria-label'),'欢迎使用 Klync');
        assert.equal(welcome.querySelector('#guide-skip-film').textContent,'跳过');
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
          finishFilm(env.d,lastVersion?'animationcancel':'animationend');
          const prompt=docked(env.d);
          assert.equal(prompt,pending,'an interrupted fold also releases the measured prompt');
          const target=env.$(lastVersion?'guide-enter':'guide-begin');
          target.dispatchEvent(new env.w.MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}));
          assert(prompt.isConnected,'wait for release on the same button');
          target.dispatchEvent(new env.w.MouseEvent('mouseup',{button:0,bubbles:true,cancelable:true}));
        }
        assert(!welcome.isConnected);
        if(!lastVersion){
          assert(env.d.querySelector('.guide-tour .guide-ring'));
          assert.match(surface().textContent,/搜索标的/);
          env.$('guide-skip').click();
        }else if(!afterWelcome){
          assert(!surface(),'skip and Esc return straight to the workbench');
          env.$('guide-help').click();env.$('guide-start').click();
          assert(env.d.querySelector('.guide-ring'),'manual replay bypasses welcome');
          env.$('guide-skip').click();
        }
        await pause(1);
      }
      if(expected==='release_seen'||afterWelcome){
        assert(env.d.querySelector('.guide-news'),'show outstanding news once the workbench is free');
        assert.equal(surface().querySelector('.guide-meta').textContent,'Klync '+(packageVersion||version));
        assert.deepEqual([...surface().querySelectorAll('button')].map(b=>b.textContent),['知道了']);
        if(lastVersion==='1.3.3'&&version==='1.4.1'){
          assert.deepEqual([...surface().querySelectorAll('h3')].map(h=>h.textContent),['Klync 1.4.0','Klync 1.3.5','Klync 1.3.4']);
        }
        env.$('guide-ok').click();
      }
      api.update(current);env.d.dispatchEvent(new env.w.Event('visibilitychange'));
      assert(!surface(),'skip, close and repeated update notifications do not start another flow');
      const actions=expected?[{action:expected}]:[];
      if(afterWelcome)actions.push({action:'release_seen'});
      assert.deepEqual(JSON.parse(JSON.stringify(seen)),actions);
      assert.deepEqual(env.errors,[]);
    }finally{env.w.close();}
  }
  assert.deepEqual(errors,[]);
  console.log('PASS offline full-window intro, seamless responsive fold into the operation guide, replay, reduced motion, announcements, Windows update card, skip and native review, version gating, interrupted animation, tutorial navigation, real dialogs and Windows floating preference');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
