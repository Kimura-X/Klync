// Real shared desktop and tray resources, synthetic bars and no native order entry.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
require('./browser.cjs')(async({open,delay})=>{
  const desktop=await open(),tray=await open(true);
  const {run,size,cmd,until}=desktop;
  const out=process.env.KLYNC_TEST_SHOTS;
  const galleryTile=name=>`document.querySelector('.tw-gallery .tw-tile[title$="「${name}」"]')`;
  const openTile=async name=>{
    await until(galleryTile(name));
    await run(galleryTile(name)+'.click();void 0');
  };
  async function capture(name,selector,page={cmd,run}){
    if(!out)return;
    const rect=await page.run("document.querySelector("+JSON.stringify(selector)+").getBoundingClientRect().toJSON()");
    const clip={x:rect.x,y:rect.y,width:rect.width,height:rect.height,scale:1};
    const {data}=await page.cmd('Page.captureScreenshot',{format:'png',clip});
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'theme-'+name+'.png'),Buffer.from(data,'base64'));
  }
  await size(1450,880);
  await run(`closePanel();
    workspace.watch=Array.from({length:18},(_,i)=>({source:'alpaca',symbol:'ALFA'+(i+1),name:'演示行情'}));
    renderWatch();scheduleMenuBarSync(true);
    window.originalChart=chart;window.space=chart.getBarSpace().bar;window.dataSize=chart.getDataList().length;void 0`);
  await tray.until('state.items.length===18');
  // Force a quote refresh between real mouse down/up events, including over the eye SVG.
  await run(`workspace.positions={[assetKey(workspace.watch[0])]:{qty:1,cost:100}};
    workspace.appearance.pnlCurrency='native';workspace.appearance.privacyMode=false;
    scheduleMenuBarSync(true);void 0`);
  await tray.until("!!document.querySelector('#mb-summary .kpi-ccy')?.offsetWidth");
  const pressDuringSync=async selector=>{
    const point=await tray.run(`(()=>{
      const r=document.querySelector('#mb-summary ${selector}').getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2,button:'left',clickCount:1};
    })()`);
    await tray.cmd('Input.dispatchMouseEvent',{type:'mousePressed',...point});
    await tray.run(`(()=>{
      const {pnlCurrency}=state;
      renderMenuBar({updatedAt:'09:30:01',pnlCurrency:pnlCurrency==='USD'?'native':'USD'});
      renderMenuBar({updatedAt:'09:30:02',pnlCurrency});
    })()`);
    await tray.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',...point});
  };
  for(const currency of ['CNY','USD','native']){
    await pressDuringSync('.kpi-ccy');
    await until("getPnlCurrency()==='"+currency+"'","currency click survives quote refresh");
    await tray.until("state.pnlCurrency==='"+currency+"'");
  }
  for(const priv of [true,false]){
    await pressDuringSync('.kpi-eye');
    await tray.until("state.privacyMode==="+priv,"privacy click survives quote refresh");
    assert.equal(await tray.run("document.querySelector('.kpi-val').textContent==='••••'"),priv);
  }
  await run("workspace.positions={};scheduleMenuBarSync(true);void 0");
  await tray.until("!document.querySelector('#mb-summary .kpi-ccy')?.offsetWidth");
  console.log('PASS tray currency and privacy clicks across live refreshes');
  // WebViews can match :focus-visible when a dialog moves or restores focus.
  // Exercise those paths even when native pointer heuristics differ.
  const focusState=page=>page.run(`(()=>{
    const el=document.activeElement,css=getComputedStyle(el);
    return [el.id||el.getAttribute('role'),css.outlineStyle!=='none'&&parseFloat(css.outlineWidth)>0];
  })()`);
  await run("$('theme-quick').focus();void 0");
  assert.deepEqual(await focusState(desktop),['theme-quick',false]);
  await run(`$('theme-quick').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
    if($('flyout').hidden)$('theme-quick').click();
    document.querySelector('.theme-workshop-link').click();void 0`);
  assert.deepEqual(await focusState(desktop),['tw-gallery',false]);
  assert(await run("!$('tw-back')"));
  await run("$('close-panel').click();void 0");
  assert(await run("!$('panel').open"));
  assert.deepEqual(await focusState(desktop),['theme-quick',false]);
  await tray.run("document.querySelector('.item').focus();void 0");
  assert.deepEqual(await focusState(tray),['button',false]);
  for(const page of [desktop,tray]){
    await page.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await page.cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await page.run(page===tray?"document.querySelector('.item').focus();void 0":"$('theme-quick').focus();void 0");
    assert.equal((await focusState(page))[1],true,'keyboard focus remains visible');
    await page.run("document.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));void 0");
    assert.equal((await focusState(page))[1],false,'a new pointer press clears the ring');
  }
  console.log('PASS automatic, pointer, dialog return and keyboard focus in workbench and tray');
  // Read the actual rendered alpha, regardless of CSS color serialization.
  const lineAlpha=(page,selector)=>page.run(`(()=>{
    const css=getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
    if(!parseFloat(css.borderBottomWidth))return 0;
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.fillStyle=css.borderBottomColor;ctx.fillRect(0,0,1,1);
    return ctx.getImageData(0,0,1,1).data[3];
  })()`);
  const metrics={};
  for(const style of ['classic','minimal','terminal','glass','card']){
    await run(`settingsPanel();$('tw-settings-style').value='${style}';$('tw-settings-style').dispatchEvent(new Event('change'));void 0`);
    await until("!KlyncWorkshop.pending&&workspace.themeWorkshop.active.look.style==='"+style+"'");
    await tray.until("state.look?.style==='"+style+"'");
    await run("closePanel();void 0");await delay(220);
    assert(await run("chart===originalChart&&chart.getBarSpace().bar===space&&chart.getDataList().length===dataSize"));
    const data=await run(`(()=>{
      const list=$('watch-rows'),rows=Array.from(list.querySelectorAll('.watch-select'));
      const rect=x=>x.getBoundingClientRect(),edge=(r,s)=>rect(r.querySelector(s));
      return {height:rect(rows[0]).height,count:rows.filter(x=>rect(x).bottom<=rect(list).bottom).length,
        columns:rows.map(r=>[edge(r,'.watch-price').right,edge(r,'.watch-change').left]),
        fits:rows.every(r=>edge(r,'.watch-change').right<=rect(r).right&&edge(r,'.watch-price').left>=edge(r,'.watch-left').right)};
    })()`);
    assert(data.fits,style);
    if(style==='minimal'){
      const row=await lineAlpha(desktop,'#watch-rows .watch-row');
      const group=await lineAlpha(desktop,'#watch .columns');
      assert(row>0&&row<group&&group<60,'faint rows and a clearer section boundary');
      assert.equal(await lineAlpha(tray,'#mb-list .item'),row);
      assert.equal(await lineAlpha(tray,'#mb-summary .kpi'),group);
      assert.notEqual(await run("getComputedStyle($('watch')).boxShadow"),'none');
    }
    if(style==='terminal'){
      assert(data.columns.every(([a,b])=>a===data.columns[0][0]&&b===data.columns[0][1]&&a<b));
    }
    data.tray=await tray.run("Array.from(document.querySelectorAll('.item')).filter(x=>x.getBoundingClientRect().bottom<=$('mb-list').getBoundingClientRect().bottom).length");
    metrics[style]=data;
    console.log(style,'row height',data.height,'visible rows',data.count,'tray',data.tray);
    await capture('watch-'+style,'#watch');await capture('tray-'+style,'body',tray);
    if(style==='minimal'){
      const original=await run("document.documentElement.dataset.theme");
      await run("KlyncWorkshop.choose('black')");
      await tray.until("state.theme==='black'");
      await delay(200);await capture('minimal-tabs','.tabbar-shell');
      const [tabs,actions,toolbar,periods]=await run(`['.tabbar-shell','.tabbar-right','.topbar','#periods'].map(
        selector=>getComputedStyle(document.querySelector(selector)).backgroundColor)`);
      assert.equal(tabs,'rgb(0, 0, 0)','minimal black tabs match the pure black window title bar');
      assert.equal(actions,tabs,'AI actions and tabs share one background');
      assert.equal(toolbar,'rgb(13, 16, 22)','the chart toolbar keeps its original background');
      assert.equal(periods,toolbar,'periods blend into the toolbar');
      await run("KlyncWorkshop.choose('"+original+"')");
      await tray.until("state.theme==='"+original+"'");
    }
  }
  const {terminal,classic,card}=metrics;
  assert(terminal.height<classic.height&&classic.height<card.height);
  assert(terminal.count>classic.count&&classic.count>card.count&&terminal.tray>classic.tray);
  for(const base of ['black','dark','nord','light']){
    await run("KlyncWorkshop.choose('"+base+"')");
    await tray.until("state.theme==='"+base+"'");
    assert(await run("document.documentElement.dataset.design.includes('style-card') && document.documentElement.dataset.theme==='"+base+"'"));
    await capture('base-'+base,'#watch');
  }
  await run("settingsPanel();void 0");await delay(210);
  assert.deepEqual(await run("Array.from(document.querySelectorAll('.tw-tools button'),b=>b.textContent)"),['我的主题','']);
  assert(await run(`(()=>{
    const mine=$('tw-open').getBoundingClientRect(),shop=$('tw-shop').getBoundingClientRect();
    return mine.y===shop.y && mine.height===shop.height && shop.width===shop.height &&
      shop.left>mine.right && shop.left-mine.right<=8 &&
      [...document.querySelectorAll('.tw-tools button')].every(b=>b.querySelector('.panel-icon').getBoundingClientRect().width>=16);
  })()`),'shop icon button sits directly to the right of My Themes');
  await capture('settings-entry','#panel');
  await run("$('tw-shop').click();void 0");
  await until(galleryTile('深海座舱'));
  assert.equal(await run("$('tw-gallery').getAttribute('aria-pressed')"),'true');
  await run("$('close-panel').click();void 0");
  assert(await run("$('panel').open&&!!$('theme-choice')"));
  assert.deepEqual(await focusState(desktop),['tw-shop',false]);
  await run("$('tw-open').click();void 0");
  assert.deepEqual(await focusState(desktop),['tw-mine',false]);
  await cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until("$('panel').open&&!!$('theme-choice')");
  await run("$('tw-open').click();void 0");await delay(210);
  assert.equal(await run("document.querySelector('.tw-tabs [aria-pressed=true]').textContent"),'我的主题');
  assert.deepEqual(await run("Array.from(document.querySelectorAll('.tw-caption strong'),x=>x.textContent)"),['冷钛白','极简纯黑']);
  await capture('library','#panel');
  const libraryBounds=()=>run(`['#panel','.tw-tabs','.tw-card'].map(selector=>{
    const {x,y,width,height}=document.querySelector(selector).getBoundingClientRect();
    return [x,y,width,height];
  })`);
  const twoCards=await libraryBounds();
  await run("$('tw-gallery').click();void 0");
  await until(galleryTile('深海座舱'));
  assert.deepEqual(await libraryBounds(),twoCards,'switching libraries must not resize the dialog or cards');
  await run("document.querySelector('.tw-results').scrollTop=400;void 0");
  await until("document.querySelector('.tw-results').scrollTop>0");
  assert.deepEqual((await libraryBounds())[1],twoCards[1],'tabs stay visible while scrolling');
  await run("$('tw-mine').click();void 0");
  assert.deepEqual(await libraryBounds(),twoCards);
  console.log('PASS stable workshop dimensions and tabs across short and long libraries');
  await run("$('tw-type-style').click();void 0");
  assert.equal(await run("document.querySelectorAll('.tw-tile').length"),5);
  await delay(200);await capture('styles','#panel');
  await run("$('tw-type-theme').click();$('tw-new').click();void 0");
  await delay(160);await capture('create','#panel');
  await run("$('tw-ai').click();void 0");
  await delay(180);await capture('ai','#panel');
  // A closed <details> can retain nonzero layout dimensions in Chromium.
  const guideVisibility=()=>run("['tw-copy-brief','tw-copy-skill','tw-ai-text'].map(key=>$(key).checkVisibility())");
  assert.deepEqual(await guideVisibility(),[true,false,false]);
  await run("$('tw-copy-skill').closest('details').querySelector('summary').click();void 0");
  assert.deepEqual(await guideVisibility(),[true,true,false]);
  await capture('ai-advanced','#panel');
  await run("$('tw-ai-text').closest('details').querySelector('summary').click();void 0");
  assert.deepEqual(await guideVisibility(),[true,true,true]);
  assert(await run("$('tw-ai-text').offsetHeight>0&&$('tw-ai-text').readOnly"));
  await run("$('tw-back').click();$('tw-create-theme').click();void 0");
  // Compare rendered pixels rather than just checking the selected button.
  await run(`$('tw-rise').value='#09B2E8';$('tw-rise').oninput();
    $('tw-fall').value='#FFB922';$('tw-fall').oninput();
    window.previewPixels=()=>document.querySelector('.tw-stage .tw-chart canvas').toDataURL();
    window.draftPixels=previewPixels();$('tw-personal').click();void 0`);
  assert(await run("draftPixels!==previewPixels()"));
  assert(await run("$('tw-themed').click();draftPixels===previewPixels()"));
  await run("$('tw-restore').click();void 0");
  await run(`$('tw-style').value='minimal';$('tw-style').onchange();
    $('tw-dividers').closest('details').querySelector('summary').click();void 0`);
  assert.equal(await run("$('tw-dividers').value"),'subtle');
  const frame='.tw-stage .tw-pop',rule=frame+' .watch-row';
  const frameAlpha=await lineAlpha(desktop,frame);
  assert(frameAlpha>0);
  let previous=-1;
  for(const level of ['none','subtle','regular','strong']){
    await run(`$('tw-dividers').value='${level}';$('tw-dividers').onchange();void 0`);
    const alpha=await lineAlpha(desktop,'.tw-stage .tw-watch .watch-row');
    assert.equal(await lineAlpha(desktop,'.tw-stage .tw-pop .watch-row'),alpha);
    assert.equal(await lineAlpha(desktop,frame),frameAlpha);
    assert(level==='none'?alpha===0:alpha>previous,level);
    previous=alpha;
  }
  await run(`window.strokeScene=document.querySelector('.tw-stage .tw-scene');
    for(const [id,value] of Object.entries({borderColor:'#2684FF',borderOpacityRange:'60',dividerColor:'#FF815C',dividerOpacity:'20'})){
      const el=$('tw-'+id);el.value=value;el.dispatchEvent(new Event('input'));
    }`);
  assert(await run("strokeScene===document.querySelector('.tw-stage .tw-scene')"));
  assert.equal(await lineAlpha(desktop,frame),153);
  assert.equal(await lineAlpha(desktop,rule),51);
  assert(await run("document.querySelector('.tw-form').scrollWidth<=document.querySelector('.tw-form').clientWidth"));
  await run("$('tw-borders').value='none';$('tw-borders').onchange();void 0");
  assert.equal(await lineAlpha(desktop,frame),0);
  assert.equal(await lineAlpha(desktop,rule),51);
  await run("$('tw-borders').value='custom';$('tw-borders').onchange();void 0");
  assert.equal(await lineAlpha(desktop,frame),153);
  await run("$('tw-json').click();$('tw-visual').click();$('tw-borderColor').scrollIntoView({block:'center'});void 0");
  assert.equal(await lineAlpha(desktop,rule),51);
  assert.equal(await lineAlpha(desktop,frame),153);
  await delay(200);await capture('strokes','#panel');
  await run("$('tw-restore').click();document.querySelector('[data-view=desk]').click();void 0");
  console.log('PASS divider strength in the live watchlist, tray and isolated previews');
  const editColors=async(background,panel)=>{
    await run(`(()=>{
      for(const [id,color] of [['tw-background','${background}'],['tw-panel','${panel}']]){
        const picker=$(id).closest('.tw-field').querySelector('input[type=color]');
        picker.value=color;
        for(const type of ['input','change'])picker.dispatchEvent(new Event(type,{bubbles:true}));
      }
    })()`);
    return run("['.tw-chart','.tw-side'].map(sel=>getComputedStyle(document.querySelector('.tw-stage '+sel)).backgroundColor)");
  };
  assert.deepEqual(await editColors('#ffaa00','#fefcdd'),['rgb(255, 170, 0)','rgb(254, 252, 221)']);
  assert.deepEqual(await editColors('#ffaa00','#142038'),['rgb(255, 170, 0)','rgb(20, 32, 56)']);
  assert.deepEqual(await editColors('#080a14','#fefcdd'),['rgb(8, 10, 20)','rgb(254, 252, 221)']);
  await capture('independent-colors','#panel');
  const contrastEnabled=()=>run("$('tw-auto-contrast').checked");
  const panelInk=()=>run("getComputedStyle(document.querySelector('.tw-stage .tw-side')).color");
  assert(await contrastEnabled());
  await run("$('tw-text').value='#A4A48C';$('tw-text').oninput();void 0");
  assert.notEqual(await panelInk(),'rgb(164, 164, 140)');
  await run("$('tw-auto-contrast').click();void 0");
  assert.equal(await panelInk(),'rgb(164, 164, 140)');
  assert.match(await run("document.querySelector('.tw-warning').textContent"),/正文.*对比度不足/);
  await delay(290);await capture('contrast-off','#panel');
  await run("$('tw-json').click();$('tw-visual').click();void 0");
  assert(!await contrastEnabled());
  assert.equal(await panelInk(),'rgb(164, 164, 140)');
  await run("$('tw-restore').click();void 0");
  assert(await contrastEnabled());
  console.log('PASS contrast protection, exact colors, warning, JSON and reset');
  const sample=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../docs/themes/InkGold.klync-theme.json'),'utf8'));
  await run("$('tw-json').click();$('tw-source').value="+JSON.stringify(JSON.stringify(sample,null,2))+";$('tw-source').oninput();$('tw-visual').click();void 0");
  assert(await run("document.querySelector('.tw-scene').dataset.design.includes('style-terminal')&&workspace.appearance.theme==='light'"));
  await capture('editor','#panel');
  await run("$('tw-save').click()");
  await until("!KlyncWorkshop.pending&&$('tw-full')");
  await capture('scope','#panel');
  assert(await run("$('tw-full').getAttribute('aria-pressed')==='true'"));
  assert(await run("!!$('tw-export')&&!$('tw-submit')&&!document.querySelector('.tw-root a[href]')"));
  await run("$('tw-palette').click();void 0");
  await run("$('tw-apply').click()");
  await until("!KlyncWorkshop.pending&&!$('panel').open");
  assert(await run("workspace.appearance.theme==='black'&&workspace.themeWorkshop.active.look.style==='card'"));
  await run("settingsPanel();$('tw-open').click();document.querySelector('.tw-tile').click();$('tw-full').click();$('tw-apply').click()");
  await until("!KlyncWorkshop.pending&&workspace.themeWorkshop.active.look.style==='terminal'");
  assert(await run("chart===originalChart&&chart.getBarSpace().bar===space&&chart.getStyles().grid.horizontal.color==='#2A2A23'"));
  await delay(200);await capture('full','body');
  // A retained dialog must not suppress refresh in the separate quick picker.
  await run("$('theme-quick').click();document.querySelector('.theme-mode').click();void 0");
  await until("!KlyncWorkshop.pending&&workspace.appearance.theme==='light'");
  assert.deepEqual(await run("Array.from(document.querySelectorAll('.theme-choices button'),x=>x.textContent)"),['冷钛白']);
  assert(await run("document.querySelector('.theme-choices [aria-checked=true]').textContent==='冷钛白'"));
  await delay(320);await capture('light-menu','#flyout');
  await run("document.querySelector('.theme-mode').click();void 0");
  await until("!KlyncWorkshop.pending&&workspace.appearance.theme==='black'");
  assert.equal(await run("document.querySelectorAll('.theme-choices button').length"),2);
  assert.equal(await run("document.querySelector('.theme-workshop-link').textContent"),'主题工坊');
  await capture('toolbar-entry','#flyout');
  await run("document.querySelector('.theme-workshop-link').click();void 0");
  await until(galleryTile('深海座舱'));
  assert(await run("$('flyout').hidden&&$('tw-gallery').getAttribute('aria-pressed')==='true'"));
  await delay(230);await capture('gallery','#panel');
  // The current workspace has monospaced prices and outline buttons. A gallery
  // preview should show the featured design without inheriting those choices.
  await openTile('杏桃手账');
  assert(await run(`!getComputedStyle(document.querySelector('.tw-stage .watch-price')).fontFamily.includes('monospace')&&
    getComputedStyle(document.querySelector('.tw-stage .tw-demo-btn')).boxShadow==='none'`));
  await run("$('tw-back').click();void 0");
  await openTile('冰川薄荷');
  assert(await run("!!$('tw-save')&&!$('tw-apply')"));
  await run("$('tw-back').click();$('tw-type-style').click();$('tw-new').click();$('tw-create-style').click();$('tw-dialogRadius').closest('details').querySelector('summary').click();void 0");
  await until("document.querySelector('.tw-demo-body')");
  await run(`for(const [id,value] of Object.entries({dialogRadius:'14',dialogBlur:'strong',popover:'cards',toolbar:'compact'})){
    const el=$('tw-'+id);el.value=value;el.dispatchEvent(new Event(id==='dialogRadius'?'input':'change'));
  }
  $('tw-dialogRadius').scrollIntoView({block:'center'});void 0`);
  await delay(250);
  assert.equal(await run("getComputedStyle(document.querySelector('.tw-demo-body')).borderRadius"),'14px');
  await capture('tools','#panel');
  // The applied terminal style disables transitions. The draft still plays
  // in isolation, unless system accessibility settings suppress motion.
  await run(`window.demoDialog=()=>document.querySelector('.tw-demo-body');
    document.querySelector('[data-view=paper]').click();
    $('tw-transition').value='slide';$('tw-transition').onchange();
    $('tw-speed').value='fast';$('tw-speed').onchange();void 0`);
  const sampleMotion=()=>run(`(()=>{
    const a=demoDialog().getAnimations()[0];a.pause();
    const duration=a.effect.getTiming().duration;
    const frame=t=>{a.currentTime=t*duration;const css=getComputedStyle(demoDialog());
      const m=new DOMMatrix(css.transform==='none'?undefined:css.transform);
      return {y:m.m42,scale:m.a,opacity:Number(css.opacity)};};
    return {duration,first:frame(.12),again:frame(.62),end:frame(.95)};
  })()`);
  const slide=await sampleMotion();
  assert.equal(slide.duration,2100);
  assert(slide.first.y>20&&slide.again.y>20&&slide.end.y===0&&slide.end.opacity===1);
  await run("$('tw-speed').value='normal';$('tw-speed').onchange();$('tw-transition').value='zoom';$('tw-transition').onchange();void 0");
  const zoom=await sampleMotion();
  assert(zoom.duration>slide.duration&&zoom.first.scale<.95&&zoom.end.scale===1);
  await run("$('tw-transition').value='fade';$('tw-transition').onchange();void 0");
  const fade=await sampleMotion();
  assert(fade.first.opacity<.8&&fade.first.y===0&&fade.first.scale===1);
  await run("$('tw-actual').click();window.firstDialog=demoDialog();$('tw-replay').click();void 0");
  assert(await run("firstDialog!==demoDialog() && getComputedStyle(demoDialog()).animationName==='tw-fade' && getComputedStyle(demoDialog()).animationDuration==='0.175s'"));
  await run("$('tw-transition').value='none';$('tw-transition').onchange();void 0");
  assert(await run("!$('tw-replay') && $('tw-speed').disabled && demoDialog().getAnimations().length===0"));
  console.log('PASS candle pixel comparison, motion replay, slow and actual timing, and disabled transitions');
  await run("closePanel();KlyncWorkshop.choose(workspace.themeWorkshop.items[0].id)");
  assert.equal(await run("workspace.themeWorkshop.items.length"),1);
  await size(650,740,1.25);
  await cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await run("settingsPanel();$('tw-open').click();void 0");await delay(210);
  assert(await run("document.querySelector('.tw-root').scrollWidth<=document.querySelector('.tw-root').clientWidth"));
  await capture('narrow-home','#panel');
  await run("$('tw-new').click();$('tw-create-theme').click();$('tw-switch').click();void 0");await delay(230);
  assert(await run("document.querySelector('.tw-preview').offsetWidth>0&&!document.querySelector('.tw-editor').offsetWidth&&getComputedStyle($('panel')).animationName==='none'"));
  await capture('narrow','#panel');
  await run("$('tw-transition').value='slide';$('tw-transition').onchange();void 0");
  assert(await run("!$('tw-replay').offsetWidth&&document.querySelector('.tw-motion-reduced').offsetWidth>0&&demoDialog().getAnimations().length===0"));
  await cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until("!$('panel').open");
  assert(await run("workspace.themeWorkshop.active.look.style==='terminal'&&workspace.themeWorkshop.items.length===1"));
  console.log('PASS five layouts, column alignment, tray density, palette persistence, full appearance, reduced motion and cancellation');
  await size(1360,810);
  await run(`toggleReplayMode();startReplayAtIndex(90);
    window.replayBefore=replayState;window.viewBefore=view;window.replaySize=chart.getBarSpace().bar;void 0`);
  await until("replayState?.active&&chart.getDataList().length===91");
  await run("KlyncWorkshop.choose('light')");
  assert(await run("view===viewBefore&&chart===originalChart&&chart.getBarSpace().bar===replaySize&&replayState===replayBefore&&replayState.index===90&&chart.getDataList().length===91"));
  await run("stopReplay(false);void 0");
  await until("toolsReady&&chart.getDataList().length>91");
  await run("setTabLayout('4');void 0");
  await until("multiGridInstances.length===4&&multiGridInstances.every(p=>p.chart.getDataList().length)");
  await run(`window.gridBefore=multiGridInstances.map(p=>[p.chart,p.chart.getBarSpace().bar,p.chart.getDataList().length]);
    KlyncWorkshop.choose(workspace.themeWorkshop.items[0].id)`);
  assert(await run(`multiGridInstances.every(({chart:c},i)=>c===gridBefore[i][0]&&c.getBarSpace().bar===gridBefore[i][1]&&
    c.getDataList().length===gridBefore[i][2]&&c.getStyles().grid.horizontal.color==='#2A2A23')`));
  await run("window.beforeWorkshopReload=true");
  await cmd('Page.reload');
  await until("!window.beforeWorkshopReload&&workspace.themeWorkshop?.items?.length===1");
  assert(await run("workspace.appearance.theme==='black'&&workspace.themeWorkshop.active.look.style==='terminal'&&workspace.themeWorkshop.previous.look.base==='light'"));
  await size(1450,880);
  await run("settingsPanel();$('tw-open').click();$('tw-type-style').click();$('tw-gallery').click();void 0");
  await until(galleryTile('磷光雷达'));
  await delay(180);await capture('gallery-styles','#panel');
  await openTile('轻阅卡片');
  await run("$('tw-duplicate').click();$('tw-pair').value='light';$('tw-pair').onchange();void 0");
  assert(await run("!$('tw-base')&&!$('tw-accent')&&$('tw-watchlist').value==='cards'&&workspace.appearance.theme==='black'"));
  await delay(180);await capture('style-editor','#panel');
  await run("$('tw-save').click()");
  await until("!KlyncWorkshop.pending&&$('tw-apply')");
  assert(await run("!$('tw-full')&&workspace.themeWorkshop.active.styleId===null"));
  await run("$('tw-apply').click()");
  await until("!KlyncWorkshop.pending&&workspace.themeWorkshop.active.styleId");
  await run("KlyncWorkshop.open();$('tw-type-palette').click();void 0");
  await until(galleryTile('朱砂晨报'));
  await openTile('雾松白');
  await run("$('tw-duplicate').click();void 0");
  assert(await run("!$('tw-style')&&$('tw-ma').value==='#AD6226'"));
  await delay(180);await capture('palette-editor','#panel');
  await run("$('tw-save').click()");
  await until("!KlyncWorkshop.pending&&$('tw-apply')");
  await run("$('tw-apply').click()");
  await until("!KlyncWorkshop.pending&&workspace.appearance.theme==='light'");
  await run("window.beforeWorkshopReload=true");
  await cmd('Page.reload');
  await until("!window.beforeWorkshopReload&&workspace.themeWorkshop?.styleItems?.length===1");
  await run("settingsPanel();void 0");
  assert(await run("$('tw-settings-style').selectedOptions[0].textContent==='轻阅卡片'&&$('theme-choice').selectedOptions[0].textContent==='雾松白'"));
  assert(await run("workspace.themeWorkshop.active.look.components.buttonShape==='pill'&&workspace.themeWorkshop.active.look.colors.ma==='#AD6226'"));
  await delay(180);await capture('paired','#panel');
  await run("$('tw-open').click();$('tw-gallery').click();void 0");
  await until(galleryTile('冰川薄荷'));
  await run(galleryTile('冰川薄荷')+".closest('.tw-card').querySelector('.tw-quick').click();void 0");
  await until("!KlyncWorkshop.pending&&!$('panel').open");
  assert(await run("workspace.themeWorkshop.active.look.style==='glass'&&workspace.themeWorkshop.items.at(-1).origin==='gallery'"));
  await run("settingsPanel();$('tw-open').click();void 0");
  await delay(220);await capture('mixed','#panel');
  assert(await run("Array.from(document.querySelectorAll('.tw-tile')).every(b=>getComputedStyle(b).borderTopLeftRadius==='0px')"));
  assert(await run("document.querySelector('.tw-selected .tw-tile').textContent.includes('冰川薄荷')"));
  await run("$('tw-new').click();void 0");await delay(170);await capture('glass-create','#panel');
  assert(await run("document.querySelectorAll('.tw-create').length===3&&getComputedStyle($('tw-create-style')).borderTopLeftRadius==='12px'"));
  await run("closePanel();KlyncWorkshop.open();void 0");
  await openTile('蓝晒图纸');
  await run("document.querySelector('[data-view=watch]').click();void 0");
  assert.equal(await run("getComputedStyle(document.querySelector('.tw-stage .tw-pop')).backdropFilter"),'none');
  await run("$('tw-back').click();void 0");
  await until(galleryTile('蓝晒图纸'));
  await run(galleryTile('蓝晒图纸')+".closest('.tw-card').querySelector('.tw-quick').click();void 0");
  await until("!KlyncWorkshop.pending&&!$('panel').open");
  await tray.until("state.look?.components?.watchlist==='table'&&state.look.base==='light'&&document.querySelector('.sym-line .cn-name')");
  assert(await tray.run("Array.from(document.querySelectorAll('.sym')).every(el=>el.scrollWidth<=el.clientWidth+1)"),'tray codes fit');
  await tray.until("getComputedStyle(document.querySelector('.seg-btn[aria-pressed=true]')).color===getComputedStyle(document.querySelector('.sym')).color",'active mode text after the color transition');
  await run("settingsPanel();$('tw-open').click();void 0");
  await delay(200);await capture('manage','#panel');
  const remove=".tw-selected .tw-remove";
  assert(await run("!document.querySelector('.tw-card[data-source=builtins] .tw-remove')"));
  await run("document.querySelector('"+remove+"').click();void 0");
  await delay(200);await capture('remove','#panel');
  assert(await run("$('tw-delete-hint').textContent.includes('冷钛白')&&document.activeElement===$('tw-cancel-delete')"));
  await cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until("$('panel').open&&!$('tw-confirm-delete')&&document.activeElement.matches('.tw-remove')");
  await size(620,740,1.25);
  await run("document.querySelector('"+remove+"').click();void 0");await delay(150);
  assert(await run("document.querySelector('.tw-delete-prompt').scrollWidth<=document.querySelector('.tw-delete-prompt').clientWidth"));
  await capture('remove-narrow','#panel');
  await run("$('tw-confirm-delete').click();void 0");
  await until("!KlyncWorkshop.pending&&workspace.themeWorkshop.active.id===null&&document.querySelector('.tw-selected')?.textContent.includes('冷钛白')");
  const remaining=await run("workspace.themeWorkshop.items.map(x=>x.theme.name)");
  assert(!remaining.includes('蓝晒图纸')&&remaining.includes('冰川薄荷'));
  await run("window.beforeDeleteReload=true");await cmd('Page.reload');
  await until("!window.beforeDeleteReload&&multiGridInstances.length===4&&workspace.themeWorkshop?.active?.look?.base==='light'");
  assert.deepEqual(await run("workspace.themeWorkshop.items.map(x=>x.theme.name)"),remaining);
  await run("KlyncWorkshop.open();void 0");
  await until(galleryTile('蓝晒图纸'));
  assert.equal(await run(galleryTile('蓝晒图纸')+".closest('.tw-card').querySelector('.tw-quick').textContent"),'添加并应用');
  console.log('PASS two defaults, delete confirmation, cancel focus, narrow card, persistent removal and gallery recovery');
  console.log('PASS gallery preview isolation, tray symbol priority and active mode contrast');
  console.log('PASS independent style & palette editors, companion previews, save, apply and reload');
  console.log('PASS replay cursor, live chart identity, four pane zoom and native workspace reload');
}).catch(e=>{console.error(e);process.exitCode=1;});
