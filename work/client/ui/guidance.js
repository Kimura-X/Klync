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
    const b=button(text,()=>{if(b.isConnected)run();},cls);
    b.id='guide-'+id;
    return b;
  }
  let layer=null,card=null,ring=null,steps=[],index=0,waiting=false;
  let state=null,ready=false,welcomed=false,announced=false,offeredUpdate='';
  let sources=null,openedDesk=false;
  function restoreDesk(){
    if(openedDesk)window.paperDesk?.close();
    openedDesk=false;
  }
  const anchor=step=>document.querySelector(step.target);
  function visible(step){
    const node=anchor(step);
    if(!node||node.closest('[hidden]'))return false;
    if(step.source||step.paper)return true;
    const r=node.getBoundingClientRect();
    // In the narrow, stacked layout the footer can be below the fold. Pin it for this step.
    return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.left<innerWidth&&
      (r.top<innerHeight||step.target==='#paper-btn');
  }
  function close(focus=true,switching=false){
    if(!layer)return;
    if(flyoutKey==='layout-preview')closeFlyout();
    layer.remove();
    layer=card=ring=null;
    help.setAttribute('aria-expanded','false');
    if(switching)return;
    restoreDesk();
    if(sources){
      const {button,page,top}=sources;
      sources=null;
      page.scrollTop=top;
      button.setAttribute('aria-expanded','false');
      if(focus)button.focus({preventScroll:true});
    }else if(focus)help.focus({preventScroll:true});
    if((!announced&&newsDue())||updateDue())queueMicrotask(offer);
  }
  function openCard(mode,content=element('section',undefined,'guide-card')){
    close(false,true);
    layer=element('div',undefined,'guide-layer guide-'+mode);
    card=content;
    card.setAttribute('role','dialog');
    layer.append(card);
    if(sources){
      layer.id='source-guide';
      panel.append(layer);
    }else{
      document.body.append(layer);
      help.setAttribute('aria-expanded','true');
    }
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
  function entry(name,title,description,run,id,parent=card){
    const item=run?action(id,'',run,'guide-entry'):element('div',undefined,'guide-entry');
    const text=element('span');
    text.append(element('strong',title),element('small',description));
    item.append(icon(name),text);
    if(run)item.append(icon('next'));
    parent.append(item);
  }
  function actionsRow(...buttons){
    const row=element('div',undefined,'guide-actions');
    row.append(...buttons);
    return row;
  }
  function helpMenu(){
    if(layer&&!layer.matches('.guide-prompt,.guide-update')){close();return;}
    shell('使用指南','','menu');
    $('guide-close').before(action('replay','重播欢迎页',()=>{close(false);welcome();},'guide-replay'));
    entry('guide',tourTitle,'跟着高亮提示，熟悉常用操作',start,'start');
    entry('news','更新公告','逐版查看本次升级的变化',()=>news(),'news');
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
      else if((!announced&&newsDue())||updateDue())queueMicrotask(offer);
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
    shell('本次更新',state?.version?'Klync '+state.version:'Klync','news');
    const platform=windows()?'windows':'macos';
    const body=element('div',undefined,'guide-news-body');
    body.setAttribute('role','region');
    body.setAttribute('aria-label','更新内容');
    card.append(body);
    for(const item of releaseHighlights){
      if(!item.platform||item.platform===platform)entry(item.icon,item.title,item.detail,null,null,body);
    }
    const {version,lastVersion,upgradedFrom,releasePending}=state||{};
    // Once acknowledged, use the saved origin when the user reopens this announcement.
    // Empty origin means a legacy install with no version record. Null means a fresh install.
    const from=lastVersion===version?upgradedFrom:(lastVersion||(releasePending?'':null));
    if(typeof from==='string'){
      const history=releaseHistory[platform].filter(([v])=>newer(version,v)&&(!from||newer(v,from)));
      if(history.length&&!from)body.append(element('p','过往版本 · 旧版未记录升级起点','guide-legacy'));
      for(const [v,changes] of history){
        const section=element('section',undefined,'guide-version');
        const list=element('ul');
        for(const change of changes)list.append(element('li',change));
        section.append(element('h3','Klync '+v),list);
        body.append(section);
      }
    }
    const ok=action('ok','知道了',()=>close(),'primary');
    card.append(actionsRow(ok));
    place();
    if(body.scrollHeight>body.clientHeight)body.tabIndex=0;
    if(auto)card.setAttribute('aria-live','polite');
    else ok.focus({preventScroll:true});
    // Opening the same pending announcement from Help also counts as viewing it.
    if(!announced&&newsDue()){
      announced=true;
      nativeWorkspace({action:'release_seen'}).catch(()=>{});
    }
  }

  // Settings is a modal dialog. Its overlay must live inside the same top layer.
  function sourceTour(){
    if(layer||!panel.open)return;
    const button=$('source-help'),page=button?.closest('.panel-page');
    if(!page)return;
    sources={button,page,top:page.scrollTop};
    button.setAttribute('aria-expanded','true');
    const first=(selector,fallback)=>document.querySelector(selector)?selector:fallback;
    steps=[
      ['#source-add','新增数据源','选择行情模板，填写常用代码并保存。自定义接口要填写 HTTPS 地址、数据路径和字段映射。'],
      ['#source-restore','恢复内置源','误删内置源时，点这里恢复。仅停用的来源可以直接打开开关。'],
      [first('.src-card[data-kind=yahoo] input','.src-card input'),'启用行情','开关控制这个来源是否出现在搜索中。启用 Yahoo 后，选择「Yahoo」搜索 AAPL 等美股代码，无需密钥，行情可能延迟或限流。'],
      [first('.src-card[data-kind=alpaca] .src-edit','.src-edit'),'编辑连接','编辑常用代码和连接参数。Alpaca 可在 app.alpaca.markets 的 Paper 账户生成 API Key ID 和 API Secret，填入专用栏。免费实时行情选 IEX。'],
      [first('.src-card[data-kind=alpaca] .src-test','.src-test'),'测试连接','保存后点「测试」，用首个常用代码检查连接。结果显示在当前行下方，失败时检查代码、密钥权限和网络。']
    ].map(([target,title,detail])=>({target,title,detail,source:true})).filter(visible);
    stepAt(0);
  }
  panel.addEventListener('close',()=>{if(sources&&!panel.open)close(false);});
  // Demonstrate menus without selecting a layout or submitting an order.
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
      ['#alerts-btn','设置价格警报','选择异动通知或到价提醒，点创建后生效。点击铃铛旁的数字查看已有警报。','查看表单'],
      ['#copy-quote','复制行情','选好标的和周期，一键复制现价、历史 K 线和技术指标，再粘贴给 AI 分析。复制内容不含持仓。','预览行情'],
      ['#replay-btn','K 线回放',(document.querySelector('.plot.is-multigrid')?'先双击子图顶栏放大。':'')+'点「回放」，按住左键拖动查看历史，双击主图上的 K 线选定起点。按空格播放或暂停，按 → 单步前进。'],
      ['#paper-btn','模拟交易','用虚拟资金练习买卖。点右上角的布局按钮选择停靠位置，旁边的斜箭头可独立开窗。价格旁切换市价或限价，成交后看持仓，时钟查历史。杠杆和合约可练习做空，不会发送真实订单。'],
      ['#paper-practice','回放练习','点「回放练习」，双击主图上的历史 K 线选定起点。独立窗口会暂时让开，选好后自动回来。市价单按当前收盘价成交，未成交的限价单从下一根开始撮合。练习资金与日常模拟分开。'],
      ['#paper-stats','交易统计','查看已实现盈亏、胜率和成交笔数。卖出或平仓逐笔统计，盈亏已扣除手续费。在「回放记录」中可以查看或删除已结束的练习，不影响日常模拟。'],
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
    ].map(([target,title,detail,tryLabel])=>({target,title,detail,tryLabel,paper:target.startsWith('#paper-')}))
      .filter(step=>step.paper?!!window.paperDesk&&!workspace.appearance.privacyMode:visible(step));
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
    if(steps[i]?.paper)window.paperDesk.rejoin?.(false);
    if(steps[i]?.paper&&$('paper-desk').hidden){
      window.paperDesk.open({inline:true});
      openedDesk=true;
    }
    while(steps[i]&&!visible(steps[i]))i+=direction;
    if(!steps[i]?.paper)restoreDesk();
    const step=steps[i];
    if(!step){close();return;}
    index=i;
    shell(step.title,(sources?'数据源配置':tourTitle)+'  ·  '+(index+1)+' / '+steps.length,'tour');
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
    if(step.paper)layer.classList.add('guide-paper');
    if(step.source)anchor(step).scrollIntoView?.({block:'nearest',inline:'nearest'});
    if(step.target==='#layout-quick')openLayoutFlyout(anchor(step),true);
    place();
    $('guide-next')?.focus({preventScroll:true});
  }

  function place(){
    if(!card)return;
    const step=ring&&steps[index];
    const target=step?.target==='#paper-btn'?$('paper-desk'):step?anchor(step):help;
    if(ring&&!visible(steps[index])){stepAt(index+1);return;}
    let menu;
    if(flyoutKey==='layout-preview'){
      positionFlyout(target,'bottom');
      menu=$('flyout').getBoundingClientRect();
      card.style.maxWidth=(menu.left-edge-gap)+'px';
    }
    if(sources){
      const r=target.getBoundingClientRect(),p=sources.page.getBoundingClientRect();
      if(r.top<p.top||r.bottom>p.bottom)target.scrollIntoView?.({block:'nearest',inline:'nearest'});
    }
    const box=target.getBoundingClientRect();
    if(step?.paper||step?.source){
      const free=Math.max(box.top,innerHeight-box.bottom)-edge-gap;
      card.style.maxHeight=Math.max(140,free)+'px';
    }
    const {width,height}=card.getBoundingClientRect();
    Object.assign(card.style,cardPosition(box,width,height,menu));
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
  function newer(version,baseline){
    const parts=v=>typeof v==='string'&&/^(\d+)\.(\d+)\.(\d+)(?:-[\w.-]+)?$/.exec(v);
    const a=parts(version),b=parts(baseline);
    if(!a||!b)return false;
    for(let i=1;i<=3;i++)if(+a[i]!==+b[i])return +a[i]>+b[i];
    return false;
  }
  function newsDue(){
    const {version,lastVersion:last,releasePending}=state||{};
    if(typeof last!=='string'||!version)return false;
    return !last||last===version?!!releasePending:newer(version,last);
  }
  // Closing defers this check only. Skipping a version is persisted by the Windows host.
  function updateKey(){
    return windows()&&state?.enabled&&state.automatic&&!state.busy&&newer(state.available,state.version)
      ?state.available+'@'+state.checked:'';
  }
  function updateDue(){
    const key=updateKey();
    return key&&key!==offeredUpdate;
  }
  function updateNotice(){
    const {available,version,preview}=state;
    offeredUpdate=updateKey();
    shell('发现新版本 '+available,'Klync · Windows','update');
    card.setAttribute('aria-live','polite');
    const detail=element('p',preview?'本机签名测试，不会下载、安装或重启。':
      '当前版本 '+version+'。查看更新说明并确认安装后，将保存工作区并重启 Klync。');
    const skip=action('update-skip','跳过此版本',()=>request(true),'guide-skip');
    const now=action('update-now',preview?'查看预览':'立即更新',()=>request(false),'primary');
    async function request(skipping){
      if(now.disabled)return;
      now.disabled=skip.disabled=true;
      try{
        // Only the native review dialog can authorize a download and installation.
        const result=await nativeWorkspace(skipping?{action:'skip_update',version:available}:{action:'check_update'});
        if(!now.isConnected)return;
        if(skipping){
          if(!result?.version||result.available!=='')throw new Error();
          window.klyncUpdateState(result);
        }else{
          if(result!==true)throw new Error();
          close(false);
        }
      }catch{
        if(!now.isConnected)return;
        detail.textContent=skipping?'未能保存跳过设置，请重试。':'暂时无法检查更新，请重试。';
        now.disabled=skip.disabled=false;
        place();
      }
    }
    card.append(detail,actionsRow(skip,now));
    place();
  }
  function offer(){
    if(!ready||!state?.version||typeof state.lastVersion!=='string'||document.hidden)return;
    const first=!welcomed&&!state.guideShown;
    const showNews=!announced&&newsDue();
    if(!first&&!showNews&&!updateDue())return;
    if(panel.open||waiting||layer||document.querySelector('dialog[open]')||!visible({target:'#guide-help'}))return;
    if(first){
      welcomed=true;
      welcome();
      nativeWorkspace({action:'guide_seen'}).catch(()=>{});
    }else if(showNews)news(true);
    else updateNotice();
  }
  help.onclick=helpMenu;
  window.addEventListener('resize',()=>{place();offer();});
  document.addEventListener('scroll',e=>{if(ring&&!card.contains(e.target))place();},true);
  document.addEventListener('visibilitychange',offer);
  document.addEventListener('close',()=>queueMicrotask(offer),true);
  document.addEventListener('focusin',e=>{
    // The host may restore keyboard focus after startup, before the user can read the card.
    if(layer&&!ring&&!card.hasAttribute('aria-live')&&!card.contains(e.target)&&!help.contains(e.target))close(false);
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
      if(layer?.classList.contains('guide-update')&&updateKey()!==offeredUpdate)close(false);
      offer();
    },
    sources:sourceTour,
    news:()=>news()
  };
})();
