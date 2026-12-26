'use strict';
// The workbench and its release highlights ship together. No network, web storage or imported flags.
(()=>{
  const $=id=>document.getElementById(id);
  const help=$('guide-help'), panel=$('panel');
  const windows=()=>!!window.klyncDesktop;
  const tourTitle='操作引导';
  const edge=10,gap=15;
  const icons={
    guide:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M16.6 7.4l-2.8 6.4-6.4 2.8 2.8-6.4z',
    arrow:'M4 12h16m-6-6 6 6-6 6',
    news:'M5 4h14v16H5z M8 8h8m-8 4h8m-8 4h5',
    keys:'M2 5h20v14H2z M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M7 14h10',
    ball:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 14l3-4 2 3 3-4',
    next:'M9 5l7 7-7 7',close:'M6 6l12 12M18 6L6 18'
  };
  function icon(name){
    const node=element('span',undefined,'guide-icon');
    if(name==='guide')node.classList.add('guide-compass');
    node.setAttribute('aria-hidden','true');
    node.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[name]+'"/></svg>';
    return node;
  }
  function action(id,text,run,cls){
    const b=button(text,run,cls);
    b.id='guide-'+id;
    return b;
  }
  let layer=null,card=null,ring=null,steps=[],index=0,waiting=false;
  let state=null,ready=false,offered=false;
  const anchor=step=>document.querySelector(step.target);
  function visible(step){
    const node=anchor(step);
    if(!node||node.closest('[hidden]'))return false;
    const r=node.getBoundingClientRect();
    // In the narrow, stacked layout the footer can be below the fold. Pin it for this step.
    return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.left<innerWidth&&
      (r.top<innerHeight||step.target==='#paper-btn');
  }
  function close(focus=true){
    if(!layer)return;
    if(flyoutKey==='layout-preview')closeFlyout();
    layer.remove();
    layer=card=ring=null;
    help.setAttribute('aria-expanded','false');
    if(focus)help.focus({preventScroll:true});
  }
  function openCard(mode,content=element('section',undefined,'guide-card')){
    close(false);
    layer=element('div',undefined,'guide-layer guide-'+mode);
    card=content;
    card.setAttribute('role','dialog');
    layer.append(card);
    document.body.append(layer);
    help.setAttribute('aria-expanded','true');
  }
  function shell(title,meta,mode){
    openCard(mode);
    card.setAttribute('aria-labelledby','guide-title');
    const head=element('div',undefined,'guide-head');
    const h=element('h2',title);h.id='guide-title';
    if(meta)head.append(element('span',meta,'guide-meta'));
    else head.append(h);
    if(mode!=='news'){
      const quit=action('close','',()=>close(),'guide-x');
      quit.setAttribute('aria-label',mode==='tour'?'结束引导':'关闭');
      quit.title=quit.getAttribute('aria-label')+' (Esc)';
      quit.append(icon('close'));
      head.append(quit);
    }
    card.append(head);
    if(meta)card.append(h);
  }
  function entry(name,title,description,run,id){
    const item=run?action(id,'',run,'guide-entry'):element('div',undefined,'guide-entry');
    const text=element('span');
    text.append(element('strong',title),element('small',description));
    item.append(icon(name),text);
    if(run)item.append(icon('next'));
    card.append(item);
  }
  function actionsRow(...buttons){
    const row=element('div',undefined,'guide-actions');
    row.append(...buttons);
    return row;
  }
  function helpMenu(){
    if(layer&&!layer.classList.contains('guide-prompt')){close();return;}
    shell('使用指南','','menu');
    $('guide-close').before(action('replay','重播欢迎页',()=>{close(false);welcome();},'guide-replay'));
    entry('guide',tourTitle,'跟着高亮提示，熟悉常用操作',start,'start');
    entry('news','更新公告','查看当前版本的变化',()=>news(),'news');
    entry('keys','快捷键速查','搜索常用操作和组合键',()=>{close();openShortcutsPanel();},'keys');
    place();
    // Keep pointer focus off individual actions. Keyboard activation starts on the first one.
    card.tabIndex=-1;
    const target=document.documentElement.classList.contains('pointer-input')?card:$('guide-start');
    target.focus({preventScroll:true});
  }
  // Decorative candles only. The intro never reads prices or the user's watchlist.
  function marketBackdrop(){
    const field=element('div',undefined,'welcome-market');
    field.setAttribute('aria-hidden','true');
    const levels=[535,558,496,471,485,446,491,518,575,539,547,492,474,405,430,386,
      342,377,395,355,407,431,419,450,421,459,484,452,485,473,440,469,423,380,421,
      366,353,319,362,390,349,322,280,298,248,262,202,176,232,242,296,315,289,245,
      269,224,191,150,187,138,116];
    const candles=levels.slice(1).map((y,i)=>{
      const from=levels[i],x=i*24+12,top=Math.min(from,y),bottom=Math.max(from,y);
      return '<path stroke="'+(y<from?'#4ee7e4':'#768af9')+'" d="M'+x+' '+(top-10-i*13%24)+'V'+(bottom+9+i*17%27)
        +' M'+(x-5)+' '+top+'h10V'+bottom+'h-10Z"/>';
    }).join('');
    field.innerHTML='<svg viewBox="0 0 1440 810" preserveAspectRatio="none" fill="none">'
      +'<defs><linearGradient id="welcome-light"><stop stop-color="#7182ff"/><stop offset=".5" stop-color="#68caff"/><stop offset="1" stop-color="#50ffdf"/></linearGradient>'
      +'<path id="welcome-trace" d="M-20 548C72 551 78 417 167 498S250 593 360 427 517 411 655 454 846 436 966 337 1092 153 1194 269 1332 147 1460 137"/></defs>'
      +'<g stroke-width="1.7" fill="currentColor">'+candles+'</g>'
      +'<use href="#welcome-trace" stroke="url(#welcome-light)" stroke-width="2"/>'
      +'<use href="#welcome-trace" class="welcome-pulse" stroke="#dbf9ff" stroke-width="3"/>'
      +'</svg>';
    return field;
  }
  function welcomePrompt(){
    const prompt=element('section',undefined,'guide-card');
    prompt.id='welcome-prompt';
    const head=element('div',undefined,'guide-head');
    const title=element('h2',tourTitle);
    title.id='guide-title';
    const detail=element('p',window.isMarketHubOpen?.()
      ?'跟着高亮，添加行情卡片、调整布局，再切换到图表。'
      :'跟着高亮提示，试试搜索标的、添加自选和设置价格警报。');
    detail.id='guide-description';
    prompt.setAttribute('aria-labelledby',title.id);
    prompt.setAttribute('aria-describedby',detail.id);
    head.append(icon('guide'),title);
    const begin=action('begin','开始引导',start,'primary');
    begin.append(icon('arrow'));
    prompt.append(head,detail,actionsRow(action('enter','跳过',()=>close(),'guide-skip'),begin));
    prompt.tabIndex=-1;
    return prompt;
  }
  function welcome(){
    const prompt=welcomePrompt();
    function reveal(){
      prompt.removeAttribute('inert');
      openCard('prompt',prompt);
      place();
      prompt.focus({preventScroll:true});
    }
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return reveal();

    // Lay out the real card under the film. Only the skip action is live during the fold.
    prompt.setAttribute('inert','');
    const dialog=element('dialog',undefined,'guide-layer guide-welcome');
    dialog.setAttribute('aria-label','欢迎使用 Klync');
    const scene=element('div',undefined,'welcome-scene guide-prompt');
    const film=element('div',undefined,'welcome-film');
    const brand=element('div',undefined,'welcome-brand');
    const track=element('span',undefined,'welcome-track');
    const face=element('span',undefined,'welcome-face');
    face.innerHTML=klyncIconSvg(resolveIconMode(workspace?.appearance),192);
    track.append(face);
    brand.append(track,element('h2','Klync'));
    film.append(marketBackdrop(),brand);

    function measure(){
      const {width,height}=prompt.getBoundingClientRect();
      const {left,top}=cardPosition(help.getBoundingClientRect(),width,height);
      Object.assign(scene.style,{left,top,width:width+'px',height:height+'px'});
      // Cover the changing frame without stretching the wordmark on wide or tall windows.
      scene.style.setProperty('--film-scale',Math.max(width/innerWidth,height/innerHeight));
    }
    let timer;
    function finish(dock){
      if(!dialog.open)return;
      clearTimeout(timer);
      window.removeEventListener('resize',measure);
      dialog.close();
      dialog.remove();
      if(dock)reveal();
    }
    const settle=e=>{
      if(e.target===scene&&e.animationName==='welcome-dock')finish(true);
    };
    scene.addEventListener('animationend',settle);
    scene.addEventListener('animationcancel',settle);
    dialog.oncancel=e=>{e.preventDefault();finish(false);};
    dialog.onkeydown=e=>{
      e.stopPropagation();
      if(e.key==='Escape'&&!isIMEEvent(e)){e.preventDefault();finish(false);}
    };
    film.append(action('skip-film','跳过',()=>finish(false)));
    scene.append(prompt,film);
    dialog.append(scene);
    document.body.append(dialog);
    dialog.showModal();
    measure();
    window.addEventListener('resize',measure);
    // A host that suspends animations must never leave an invisible modal over the chart.
    timer=setTimeout(()=>finish(true),2900);
  }
  function news(auto=false){
    const label=state?.preview?'本地预览':(windows()?'Windows':'macOS');
    const version=state?.version?'  ·  '+state.version:'';
    shell('本次更新','Klync  ·  '+label+version,'news');
    const platform=windows()?'windows':'macos';
    for(const item of releaseHighlights){
      if(!item.platform||item.platform===platform)entry(item.icon,item.title,item.detail);
    }
    const ok=action('ok','知道了',()=>close(),'primary');
    card.append(actionsRow(ok));
    place();
    if(auto)card.setAttribute('aria-live','polite');
    else ok.focus({preventScroll:true});
  }

  // The layout menu is a read-only preview. Only an explicit try opens a working dialog.
  function start(){
    const tray=windows()?'开启系统托盘后，可以在「图表外观」打开桌面悬浮球。':'在「图表外观」打开顶部菜单栏，就能从菜单栏查看自选。';
    const chart=[
      ['#symbol-trigger','搜索标的','点这里或按 ⌘K，输入名称或代码即可跨市场搜索。','试试搜索'],
      ['.instrument .favorite-actions','自选与分组','点星星加入自选，点旁边的箭头选择一个或多个分组。取消最后一个分组仍会保留自选。'],
      ['#watch-new-group','新建分组','点加号，在分组栏输入名称后回车。右键分组可以改名、管理成员或删除。'],
      ['#periods','切换 K 线周期','选分钟、小时或日线查看不同跨度。展开更多周期，点星星就能把常用周期放到前面。'],
      ['#layout-quick','分屏布局','选左右双图、上下双图或四图网格，对比不同标的或周期。开启「多屏同步缩放」后，各图会一起缩放。'],
      ['#indicators','添加技术指标','搜索 MA 或 MACD，选择要显示的指标。回到图表后，可在指标栏调整参数。','查看指标'],
      ['#trend','选用画线工具','单击选用当前工具，双击查看同组工具。选择趋势线段后，在图上依次点起点和终点，按 Esc 退出。'],
      ['#objects','管理指标与画线','打开左侧对象树，按名称查找、隐藏或锁定画线。清空只影响当前标的的画线，清空后可以撤回。'],
      ['#alerts-btn','设置价格警报','选择标的、方向和目标价，点创建后生效。点击铃铛旁的数字查看已有警报。','查看表单'],
      ['#copy-quote','复制行情','选好标的和周期，一键复制现价、历史 K 线和技术指标，再粘贴给 AI 分析。复制内容不含持仓。','预览行情'],
      ['#replay-btn','K 线回放',(document.querySelector('.plot.is-multigrid')?'先双击子图顶栏放大。':'')+'点「回放」，选一根历史 K 线作为起点。按空格播放或暂停，按 → 单步前进。'],
      ['#paper-btn','模拟交易','点底栏的「模拟交易」，用虚拟资金练习下单，查看持仓和成交记录。这里只做本机模拟，不会发送真实订单。'],
      ['.tab-hub','回到市场总览','点这里查看市场排行、自选、持仓和日历。通过「编辑总览」添加卡片、拖动排序。']
    ];
    const hub=[
      ['.tab-hub','市场总览','在这里集中查看各个市场。市场涨跌幅榜使用市场数据，自选涨跌幅榜只统计你的自选。'],
      ['.hub-header .hc-edit','按需添加卡片','点编辑图标，再点「添加卡片」。拖动卡片顶栏可排序，拖动下面两角可调整宽度。'],
      ['.hub-header .hc-add','添加卡片','选择行情、持仓或日历等卡片，拖动顶栏排序，点「完成」保存布局。'],
      ['.hub-head-actions','保存总览','点「完成」保存布局。若只想试试看，点「取消」即可放弃这次编辑。'],
      ['#tabbar .tab-item:not(.tab-hub)','进入图表','点击标的标签切换到 K 线。在图表里重新打开引导，可以学习自选、画线与警报。']
    ];
    steps=[...(window.isMarketHubOpen?.()?hub:chart),
      ['#settings','设置与备份',tray+' 换电脑前，可在「备份与恢复」导出加密备份。','打开设置']
    ].map(([target,title,detail,tryLabel])=>({target,title,detail,tryLabel})).filter(visible);
    stepAt(0);
  }
  function tryControl(){
    const target=anchor(steps[index]);
    if(!target||target.disabled||panel.open)return;
    close(false);target.click();
    if(!panel.open){stepAt(index);return;}
    waiting=true;
    // The user owns the dialog. Never dismiss a form or confirm a change for them.
    const stop=action('stop','结束引导',()=>finish(false),'guide-stop');
    const badge=element('span',undefined,'guide-practice');
    badge.append(element('span','关闭后继续引导'),stop);
    panel.querySelector('.dialog-head').insertBefore(badge,$('close-panel'));
    function finish(resume){
      panel.removeEventListener('close',onClose);
      badge.remove();waiting=false;
      if(resume&&!layer)stepAt(index+1);
    }
    function onClose(){if(!panel.open)finish(true);}
    panel.addEventListener('close',onClose);
  }
  function stepAt(i){
    const direction=i<index?-1:1;
    while(steps[i]&&!visible(steps[i]))i+=direction;
    const step=steps[i];
    if(!step){close();return;}
    index=i;
    shell(step.title,tourTitle+'  ·  '+(index+1)+' / '+steps.length,'tour');
    card.setAttribute('aria-modal','true');
    const progress=element('div',undefined,'guide-progress');
    for(let j=0;j<steps.length;j++)progress.append(element('i',undefined,j<=index?'done':''));
    card.querySelector('.guide-head').append(progress);
    card.append(element('p',step.detail));
    ring=step.tryLabel?button('',tryControl,'guide-ring'):element('div',undefined,'guide-ring');
    if(step.tryLabel){
      ring.tabIndex=-1;
      ring.setAttribute('aria-label',step.tryLabel);
      ring.title=step.tryLabel;
    }
    layer.prepend(ring);
    const options=[action('skip','跳过',()=>close(),'guide-skip')];
    if(step.tryLabel)options.push(action('try',step.tryLabel,tryControl,'guide-try'));
    if(index)options.push(action('back','上一步',()=>stepAt(index-1)));
    options.push(action('next',index===steps.length-1?'完成':'下一步',()=>stepAt(index+1),'primary'));
    card.append(actionsRow(...options));
    if(step.target==='#paper-btn')layer.classList.add('guide-paper');
    if(step.target==='#layout-quick')openLayoutFlyout(anchor(step),true);
    place();
    $('guide-next')?.focus({preventScroll:true});
  }

  function place(){
    if(!card)return;
    const target=ring?anchor(steps[index]):help;
    if(ring&&!visible(steps[index])){stepAt(index+1);return;}
    let menu;
    if(flyoutKey==='layout-preview'){
      positionFlyout(target,'bottom');
      menu=$('flyout').getBoundingClientRect();
      card.style.maxWidth=(menu.left-edge-gap)+'px';
    }
    const {width,height}=card.getBoundingClientRect();
    Object.assign(card.style,cardPosition(target.getBoundingClientRect(),width,height,menu));
  }
  function cardPosition(box,w,h,menu){
    const clamp=(x,max)=>Math.max(edge,Math.min(x,max-edge));
    const pad=4;
    let x=box.right-w,y=box.bottom+edge;
    if(ring){
      Object.assign(ring.style,{left:box.left-pad+'px',top:box.top-pad+'px',
        width:box.width+pad*2+'px',height:box.height+pad*2+'px'});
      x=(box.left+box.right-w)/2;y=box.bottom+gap;
      if(menu){
        x=menu.left-gap-w;
        y=menu.top+(menu.height-h)/2;
      }else if(y+h>innerHeight-edge&&box.top-h-gap>=edge)y=box.top-h-gap;
      else if(y+h>innerHeight-edge||box.left<60&&box.top>90){
        x=box.right+gap+w<=innerWidth-edge?box.right+gap:box.left-gap-w;
        y=(box.top+box.bottom-h)/2;
      }
    }
    return {left:clamp(x,innerWidth-w)+'px',top:clamp(y,innerHeight-h)+'px'};
  }
  function newRelease(version,last){
    if(typeof last!=='string'||!version||last===version)return false;
    if(!last)return true;
    const parts=v=>v.split('-')[0].split('.').map(Number);
    const a=parts(version),b=parts(last);
    for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];
    return false;
  }
  function offer(){
    if(offered||!ready||!state?.version||typeof state.lastVersion!=='string'||document.hidden)return;
    const first=!state.guideShown;
    if(!first&&!newRelease(state.version,state.lastVersion)){offered=true;return;}
    if(panel.open||waiting||layer||document.querySelector('dialog[open]'))return;
    if(first){
      if(!visible({target:'#guide-help'}))return;
      welcome();
    }else news(true);
    // Either choice consumes this release. The tutorial can always be replayed from Help.
    offered=true;
    nativeWorkspace({action:first?'guide_seen':'release_seen'}).catch(()=>{});
  }
  help.onclick=helpMenu;
  window.addEventListener('resize',()=>{place();offer();});
  document.addEventListener('scroll',e=>{if(ring&&!card.contains(e.target))place();},true);
  document.addEventListener('visibilitychange',offer);
  document.addEventListener('close',()=>queueMicrotask(offer),true);
  document.addEventListener('focusin',e=>{
    if(layer&&!ring&&!card.contains(e.target)&&!help.contains(e.target))close(false);
  });
  document.addEventListener('pointerdown',e=>{
    if(layer&&!ring&&!layer.contains(e.target)&&!help.contains(e.target))close(false);
  },true);
  window.addEventListener('keydown',e=>{
    if(!layer||isIMEEvent(e))return;
    if(e.metaKey||e.altKey||e.ctrlKey){
      if(!['Control','Meta','Alt'].includes(e.key))close(false);
      return;
    }
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return;}
    if(!ring){
      if(!card.contains(e.target))close(false);
      return;
    }
    e.stopImmediatePropagation();
    if(e.key==='Tab'){
      e.preventDefault();
      const list=[...card.querySelectorAll('button')];
      list[(list.indexOf(document.activeElement)+(e.shiftKey?-1:1)+list.length)%list.length].focus();
    }else if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault();
      if(!e.repeat)stepAt(Math.max(0,index+(e.key==='ArrowRight'?1:-1)));
    }
  },true);
  window.klyncGuide={
    ready(){ready=true;offer();},
    update(value){
      // Local Windows installers have distinct versions but share the same dev application version.
      state=value.packageVersion?{...value,version:value.packageVersion}:value;
      offer();
    },
    news:()=>news()
  };
})();
