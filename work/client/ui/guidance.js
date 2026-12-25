'use strict';
// The workbench and its release highlights ship together. No network, web storage or imported flags.
(()=>{
  const $=id=>document.getElementById(id);
  const help=$('guide-help'), panel=$('panel');
  const windows=()=>!!window.klyncDesktop;
  const icons={
    guide:'M4 5l16 7-7 2-3 7z',
    news:'M5 4h14v16H5z M8 8h8m-8 4h8m-8 4h5',
    keys:'M2 5h20v14H2z M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M7 14h10',
    ball:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 14l3-4 2 3 3-4',
    next:'M9 5l7 7-7 7',close:'M6 6l12 12M18 6L6 18'
  };
  function icon(name){
    const node=element('span',undefined,'guide-icon');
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
    return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth;
  }
  function close(focus=true){
    if(!layer)return;
    layer.remove();
    layer=card=ring=null;
    help.setAttribute('aria-expanded','false');
    if(focus)help.focus({preventScroll:true});
  }
  function shell(title,meta,mode){
    close(false);
    layer=element('div',undefined,'guide-layer guide-'+mode);
    card=element('section',undefined,'guide-card');
    card.setAttribute('role','dialog');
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
    layer.append(card);
    document.body.append(layer);
    help.setAttribute('aria-expanded','true');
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
    row.append(...buttons);card.append(row);
  }
  function helpMenu(){
    if(layer){close();return;}
    shell('使用指南','','menu');
    entry('guide','新手引导','在当前界面跟着高亮逐步操作',start,'start');
    entry('news','更新公告','查看当前版本的变化',()=>news(),'news');
    entry('keys','快捷键速查','搜索常用操作和组合键',()=>{close();openShortcutsPanel();},'keys');
    place();
    // Keep pointer focus off individual actions. Keyboard activation starts on the first one.
    card.tabIndex=-1;
    const target=document.documentElement.classList.contains('pointer-input')?card:$('guide-start');
    target.focus({preventScroll:true});
  }
  function welcome(){
    // A native modal keeps the chart inert until the user picks a path.
    const dialog=element('dialog',undefined,'guide-layer guide-card guide-welcome');
    dialog.setAttribute('aria-labelledby','welcome-title');
    dialog.setAttribute('aria-describedby','welcome-detail welcome-hint');
    const art=element('div',undefined,'welcome-art');
    art.setAttribute('aria-hidden','true');
    art.innerHTML='<svg viewBox="0 0 412 100" fill="none" preserveAspectRatio="none">'
      +'<path d="M0 76L22 71 34 75 53 57 67 63 80 49 91 51 112 29 124 41 133 38 152 58 164 53 176 61 228 61 247 58 260 48 273 57 287 43 297 45 318 23 332 36 346 27 361 43 381 31 395 34 412 19" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'
      +'<circle cx="112" cy="29" r="6" fill="currentColor" opacity=".16"/><circle cx="112" cy="29" r="2.7" fill="currentColor"/>'
      +'<circle cx="318" cy="23" r="6" fill="currentColor" opacity=".16"/><circle cx="318" cy="23" r="2.7" fill="currentColor"/></svg>'
      +klyncIconSvg(resolveIconMode(workspace?.appearance),68);
    const title=element('h2','欢迎使用 Klync');title.id='welcome-title';
    const detail=element('p',window.isMarketHubOpen?.()?
      '一起看看市场总览，试试添加卡片和调整布局。':'一起试试搜索标的、添加自选和设置价格警报。');
    detail.id='welcome-detail';
    const hint=element('p','稍后也可以点右上角的问号打开引导。');hint.id='welcome-hint';
    function enter(){
      dialog.close();
      dialog.remove();
    }
    const choices=element('div',undefined,'guide-actions');
    const begin=action('begin','开始引导',()=>{enter();start();},'primary');
    begin.autofocus=true;
    choices.append(action('enter','直接进入',enter),begin);
    dialog.append(art,title,detail,choices,hint);
    dialog.oncancel=e=>{e.preventDefault();enter();};
    dialog.onkeydown=e=>{
      e.stopPropagation();
      if(e.key==='Escape'&&!isIMEEvent(e)){e.preventDefault();enter();}
    };
    document.body.append(dialog);
    dialog.showModal();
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
    actionsRow(ok);
    place();
    if(auto)card.setAttribute('aria-live','polite');
    else ok.focus({preventScroll:true});
  }

  // Only open read-only entry points on an explicit try. Advancing never operates a control.
  function start(){
    const tray=windows()?'开启系统托盘后，可以在「图表外观」打开桌面悬浮球。':'在「图表外观」打开顶部菜单栏，就能从菜单栏查看自选。';
    const chart=[
      ['#symbol-trigger','搜索标的','点这里或按 ⌘K，输入名称或代码即可跨市场搜索。','试试搜索'],
      ['.instrument .favorite-actions','自选与分组','点星星加入自选，点旁边的箭头选择一个或多个分组。取消最后一个分组仍会保留自选。'],
      ['#watch-new-group','新建分组','点加号，在分组栏输入名称后回车。右键分组可以改名、管理成员或删除。'],
      ['#periods','切换 K 线周期','选分钟、小时或日线查看不同跨度。展开更多周期，点星星就能把常用周期放到前面。'],
      ['#indicators','添加技术指标','搜索 MA 或 MACD，选择要显示的指标。回到图表后，可在指标栏调整参数。','查看指标'],
      ['#trend','选用画线工具','单击选用当前工具，双击查看同组工具。选择趋势线段后，在图上依次点起点和终点，按 Esc 退出。'],
      ['#objects','管理指标与画线','打开左侧对象树，按名称查找、隐藏或锁定画线。清空只影响当前标的的画线，清空后可以撤回。'],
      ['#alerts-btn','设置价格警报','选择标的、方向和目标价，点创建后生效。点击铃铛旁的数字查看已有警报。','查看表单'],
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
    shell(step.title,'新手引导  ·  '+(index+1)+' / '+steps.length,'tour');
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
    actionsRow(...options);
    place();
    $('guide-next')?.focus({preventScroll:true});
  }

  function place(){
    if(!card)return;
    const target=ring?anchor(steps[index]):help;
    if(ring&&!visible(steps[index])){stepAt(index+1);return;}
    const box=target.getBoundingClientRect();
    const {width:w,height:h}=card.getBoundingClientRect();
    const clamp=(x,max)=>Math.max(10,Math.min(x,max-10));
    const pad=4,gap=15;
    let x=box.right-w,y=box.bottom+10;
    if(ring){
      Object.assign(ring.style,{left:box.left-pad+'px',top:box.top-pad+'px',
        width:box.width+pad*2+'px',height:box.height+pad*2+'px'});
      x=(box.left+box.right-w)/2;y=box.bottom+gap;
      if(y+h>innerHeight-10&&box.top-h-gap>=10)y=box.top-h-gap;
      else if(y+h>innerHeight-10||box.left<60&&box.top>90){
        x=box.right+gap+w<=innerWidth-10?box.right+gap:box.left-gap-w;
        y=(box.top+box.bottom-h)/2;
      }
    }
    card.style.left=clamp(x,innerWidth-w)+'px';
    card.style.top=clamp(y,innerHeight-h)+'px';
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
