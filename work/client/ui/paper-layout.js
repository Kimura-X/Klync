'use strict';
// The workbench remains the only owner of quotes, matching, timers and confirmations.
// Adopt the live desk into an empty document rather than running a second workbench.
function createPaperLayout(dock,toggle,resize){
  const plot=dock.parentElement,grid=plot.parentElement,list=document.getElementById('list-toggle');
  const initialTitle=toggle.title,tree=document.getElementById('object-tree');
  const narrow=window.matchMedia?.('(max-width:920px)');
  const choices={
    bottom:['底部面板','图表下方，买卖并排','M3 13h18'],
    left:['左侧停靠','图表左侧，宽屏保留自选','M10 4v16'],
    right:['右侧交易','临时替换自选列表','M14 4v16']
  };
  let mode='bottom',embedded='bottom',child=null,menu=null,launcher=null,observe=null,watchdog=0;
  let pending=null,timeout=0,popout=null,mainTask='';
  const replacesList=()=>!dock.hidden&&(mode==='right'||(mode==='left'&&!!narrow?.matches));
  narrow?.addEventListener?.('change',()=>{if(!dock.hidden)reflect();});
  function glyph(key){
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',choices[key]?
      'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Z'+choices[key][2]:
      'M9 4H5q-2 0-2 2v12q0 2 2 2h14q2 0 2-2v-4'+(key==='window'?'M10 14 20 4M13 4h7v7':'M20 4 10 14M10 7v7h7'));
    svg.append(path);return svg;
  }
  function reflect(){
    const open=!dock.hidden,beside=open&&mode==='right';
    grid.classList.toggle('paper-right',beside);
    grid.classList.toggle('paper-left',open&&mode==='left');
    plot.classList.toggle('has-paper',open&&mode==='bottom');
    list.setAttribute('aria-pressed',String(!replacesList()&&!!workspace.sidebar));
    toggle.classList.toggle('pd-away',!!child);
    toggle.title=child?'显示独立交易窗口':initialTitle;
    syncControls();
  }
  function syncControls(){
    if(!launcher)return;
    launcher.hidden=!!child;
    if(!child){
      launcher.replaceChildren(glyph(mode));
      launcher.title='切换布局 · '+choices[mode][0];
    }
    popout.replaceChildren(glyph(child?'return':'window'));
    popout.title=child?'返回主窗口 · '+choices[embedded][0]:'在独立窗口中打开';
    popout.setAttribute('aria-label',popout.title);
  }
  function escape(e){
    if(!menu)return;
    const items=[...menu.children];
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();hide();launcher?.focus({preventScroll:true});}
    else if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){
      e.preventDefault();e.stopPropagation();
      const i=items.indexOf(e.target);
      items[e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length].focus();
    }
  }
  function outside(e){if(menu&&!menu.contains(e.target)&&!launcher.contains(e.target))hide();}
  function hide(){
    if(!menu)return;
    const doc=menu.ownerDocument;
    doc.removeEventListener('pointerdown',outside,true);
    doc.removeEventListener('focusin',outside,true);
    doc.removeEventListener('keydown',escape,true);
    doc.defaultView?.removeEventListener('resize',hide);
    doc.defaultView?.removeEventListener('blur',hide);
    menu.remove();menu=null;launcher.setAttribute('aria-expanded','false');
  }
  function show(e){
    if(menu){hide();return;}
    const doc=dock.ownerDocument,win=doc.defaultView;
    menu=element('div',undefined,'pd-layout-menu');
    menu.setAttribute('role','menu');menu.setAttribute('aria-label','模拟交易布局');
    for(const [key,[label,hint]] of Object.entries(choices)){
      const b=button('',()=>move(key));
      b.id='paper-layout-'+key;b.setAttribute('role','menuitemradio');
      b.setAttribute('aria-checked',String(key===mode));
      const text=element('span');
      text.append(element('strong',label),element('small',hint));
      b.append(glyph(key),text,element('span',key===mode?'✓':''));
      menu.append(b);
    }
    doc.body.append(menu);launcher.setAttribute('aria-expanded','true');
    const r=launcher.getBoundingClientRect(),x=Math.min(win.innerWidth-8,r.right)-menu.offsetWidth;
    const y=r.bottom+5+menu.offsetHeight<=win.innerHeight-8?r.bottom+5:r.top-5-menu.offsetHeight;
    menu.style.left=Math.max(8,x)+'px';menu.style.top=Math.max(8,y)+'px';
    doc.addEventListener('pointerdown',outside,true);
    doc.addEventListener('focusin',outside,true);
    doc.addEventListener('keydown',escape,true);
    win.addEventListener('resize',hide);win.addEventListener('blur',hide);
    if(!e.detail)menu.querySelector('[aria-checked=true]').focus({preventScroll:true});
  }
  function control(){
    hide();
    launcher=button('',show,'pd-layout');
    launcher.id='paper-layout';
    launcher.setAttribute('aria-label','切换模拟交易布局');
    launcher.setAttribute('aria-haspopup','menu');launcher.setAttribute('aria-expanded','false');
    popout=button('',()=>child?rejoin():requestWindow(),'pd-popout');
    popout.id='paper-layout-window';
    syncControls();
    return [launcher,popout];
  }
  function dispose(win){
    mainTask='';
    clearInterval(watchdog);
    observe?.disconnect();observe=null;child=null;
    if(win&&!win.closed)try{win.close();}catch{}
  }
  function cancelPending(){
    if(!pending)return;
    const win=pending;
    pending=null;clearTimeout(timeout);
    if(!win.closed)try{win.close();}catch{}
  }
  function requestWindow(){
    hide();
    if(pending)return;
    try{pending=window.open('','KlyncPaper','popup=yes,width=396,height=748');}catch{}
    if(!pending||pending.closed){
      pending=null;notify('无法打开独立窗口，已保留当前布局');return;
    }
    // WebView2 returns a WindowProxy while WPF is still creating the view. Do not
    // move the active form until the host has finished its NewWindow deferral.
    if(window.klyncDesktop){
      timeout=setTimeout(()=>{cancelPending();notify('交易窗口未能启动，已保留当前布局');},8000);
    }else windowReady();
  }
  function windowReady(){
    if(!pending||dock.hidden)return false;
    const win=pending;
    pending=null;clearTimeout(timeout);
    move('window',{win});
    return child===win;
  }
  function detach(win){
    try{
      if(win.closed||!win.document?.body||win===window)throw Error();
      const doc=win.document;
      doc.documentElement.lang='zh-CN';
      doc.title='模拟交易 · Klync';
      doc.body.className='pd-window';
      for(const link of document.querySelectorAll('link[rel=stylesheet]')){
        if(!/(^|\/)(style|paper|windows|themes)\.css$/.test(link.href))continue;
        // Reuse loaded local rules without asking about:blank to read file URLs.
        // A WebKit file-origin policy can prevent CSSOM access, so keep the link fallback.
        try{
          const style=doc.createElement('style');
          style.textContent=Array.from(link.sheet.cssRules,rule=>rule.cssText).join('\n');
          if(style.textContent){doc.head.append(style);continue;}
        }catch{}
        const copy=doc.createElement('link');
        copy.rel='stylesheet';copy.href=link.href;
        copy.onerror=()=>{if(child===win){rejoin();notify('交易窗口样式未能载入，已收回主窗口');}};
        doc.head.append(copy);
      }
      function syncTheme(){
        const src=document.documentElement;
        for(const name of ['data-theme','data-color-mode','data-design','style']){
          if(src.hasAttribute(name))doc.documentElement.setAttribute(name,src.getAttribute(name));
          else doc.documentElement.removeAttribute(name);
        }
      }
      syncTheme();
      observe=new MutationObserver(syncTheme);
      observe.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-color-mode','data-design','style']});
      const closed=()=>{if(child===win)move(embedded,{closeChild:false});};
      win.addEventListener('pagehide',closed,{once:true});
      doc.addEventListener('contextmenu',e=>{if(!e.target.closest('input,textarea'))e.preventDefault();});
      doc.body.append(dock);
      child=win;
      watchdog=setInterval(()=>{if(win.closed)closed();},350);
      return true;
    }catch{
      dispose(win);
      notify('无法打开独立窗口，已保留当前布局');
      return false;
    }
  }
  function savePlacement(){
    if(dock.hidden)return;
    const pref=workspace.appearance;
    if((pref.paperLayout||'bottom')===embedded&&!!pref.paperDetached===!!child)return;
    pref.paperLayout=embedded;pref.paperDetached=!!child;saveWorkspace();
  }
  function move(key,{closeChild=true,win,remember=true}={}){
    hide();cancelPending();
    if(key===mode){if(remember)savePlacement();return;}
    if(key==='window'){
      if(!detach(win))return;
    }else{
      if(key==='left')grid.insertBefore(dock,tree||plot);
      else if(key==='right')plot.after(dock);
      else plot.append(dock);
      dispose(closeChild?child:null);
      embedded=key;
    }
    mode=key;
    dock.dataset.layout=key;
    dock.classList.toggle('pd-portrait',key!=='bottom');
    dock.classList.remove('pd-tight');dock.style.removeProperty('height');
    reflect();
    resize();
    // A temporary guide, collapse or blocked popup must not change the preferred surface.
    if(remember)savePlacement();
  }
  function rejoin(remember=true){cancelPending();if(child)move(embedded,{remember});}
  function open(inline){
    const {paperLayout,paperDetached}=workspace.appearance;
    move(['right','left'].includes(paperLayout)?paperLayout:'bottom',{remember:false});
    if(!inline&&paperDetached===true)requestWindow();
    reflect();
  }
  function close(){
    move('bottom',{remember:false});reflect();launcher=popout=null;
  }
  // Only the trusted workbench can ask the host to move focus. Keep the same
  // companion document (and the selected layout) throughout the main-window task.
  function focusMain(task){
    if(!child||mainTask===task)return;
    mainTask=task;
    nativeWorkspace({action:'paper_focus_main'}).then(ok=>{
      if(!ok&&mainTask===task)window.focus();
    }).catch(()=>{if(mainTask===task)window.focus();});
  }
  function resume(task){
    if(!child||mainTask!==task)return;
    mainTask='';
    nativeWorkspace({action:'paper_resume'}).catch(()=>{if(child&&!mainTask)rejoin(false);});
  }
  // The window manager may close the companion before releasing its web view.
  window.addEventListener('pagehide',()=>{hide();cancelPending();dispose(child);});
  return {open,close,hide,control,rejoin,windowReady,focusMain,resume,focus:()=>{if(!mainTask)child?.focus();},detached:()=>!!child,
    bottom:()=>mode==='bottom',replacesList,
    revealList:()=>{if(replacesList())move('bottom');}};
}
