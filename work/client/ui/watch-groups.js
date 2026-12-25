'use strict';
const marketGroups = {binance:'crypto',okx:'crypto',kraken:'crypto',coinbase:'crypto',alpaca:'us',ashare:'cn',hkstock:'hk',forex:'forex',metal:'metal',crypto_index:'index'};
const groupTitles = {crypto:'加密货币',us:'美股',cn:'A 股',hk:'港股',forex:'外汇',metal:'贵金属',index:'市占率'};
const defaultGroupIds = ['crypto','us','cn'];

function loadWatchGroups(){
  if(!Array.isArray(workspace.watchGroups)){
    workspace.watchGroups=defaultGroupIds.map(id=>({
      id,name:groupTitles[id],members:workspace.watch.filter(asset=>marketGroups[asset.source]===id).map(assetKey)
    }));
  }
  if(!['all','loose'].includes(workspace.activeGroup) && !findWatchGroup(workspace.activeGroup)){
    workspace.activeGroup='all';
  }
}
function findWatchGroup(id){return workspace.watchGroups.find(group=>group.id===id);}
function visibleAssets(active=workspace.activeGroup){
  if(active==='all')return workspace.watch;
  if(active==='loose')return workspace.watch.filter(asset=>!workspace.watchGroups.some(group=>group.members.includes(assetKey(asset))));
  const group=findWatchGroup(active);
  return workspace.watch.filter(asset=>group?.members.includes(assetKey(asset)));
}
function assignNewFavorite(asset, groupId){
  const id=groupId==='all'?marketGroups[asset.source]:groupId;
  let group=findWatchGroup(id);
  if(!group && id && groupTitles[id]){
    group={id,name:groupTitles[id],members:[]};
    workspace.watchGroups.push(group);
  }
  if(group && !group.members.includes(assetKey(asset)))group.members.push(assetKey(asset));
}
function removeFavoriteMemberships(asset){
  for(const group of workspace.watchGroups)group.members=group.members.filter(key=>key!==assetKey(asset));
}
function watchGroupChoices(){
  return Object.fromEntries(workspace.watchGroups.map(group=>[group.id,group.name]));
}
function groupMemberCount(id){
  if(id==='all')return workspace.watch.length;
  if(id==='loose')return workspace.watch.filter(a=>!workspace.watchGroups.some(g=>g.members.includes(assetKey(a)))).length;
  const g=findWatchGroup(id);
  return g?workspace.watch.filter(a=>g.members.includes(assetKey(a))).length:0;
}

// 凹槽胶囊分组快切 + 同步无障碍 <select>（保持完整兼容）
function renderGroupPicker(){
  const filter=$('watch-filter');
  const prior=filter.querySelector('.group-pills');
  const priorChoice=prior?.querySelector('[aria-pressed=true]');
  const priorOffset=prior?.scrollLeft||0;
  const keepOffset=prior?.dataset.open==='true' && priorChoice?.dataset.groupId===workspace.activeGroup;
  const choices={all:'全部',...watchGroupChoices(),loose:'未分组'};
  const pills=element('div',undefined,'group-pills');
  pills.dataset.open=String(!!workspace.sidebar);
  pills.setAttribute('role','tablist');
  pills.setAttribute('aria-label','筛选自选分组');
  for(const [id,label] of Object.entries(choices)){
    const count=groupMemberCount(id);
    if(id==='loose' && count===0 && workspace.activeGroup!=='loose')continue;
    const btn=button(label+(count?' '+count:''),()=>{
      workspace.activeGroup=id;saveWorkspace();renderWatch();
    },'group-pill');
    btn.dataset.groupId=id;
    btn.title=label+' · 右键管理分组';
    btn.setAttribute('aria-haspopup','menu');
    btn.setAttribute('aria-pressed',String(workspace.activeGroup===id));
    pills.append(btn);
  }
  const picker=dropdown({all:'全部自选',...watchGroupChoices(),loose:'未分组'},workspace.activeGroup,id=>{
    workspace.activeGroup=id;saveWorkspace();renderWatch();
  });
  picker.className='sr-select';
  picker.setAttribute('aria-label','筛选自选分组');
  filter.replaceChildren(pills,picker);
  if(!workspace.sidebar)return;
  pills.scrollLeft=priorOffset;
  // Quote redraws should not undo a manual scroll. A new selection (or a
  // reopened sidebar) needs to reveal its tab without scrolling the page.
  const selected=pills.querySelector('[aria-pressed=true]');
  if(selected && !keepOffset){
    const box=selected.getBoundingClientRect(), strip=pills.getBoundingClientRect();
    if(box.left<strip.left || box.width>=strip.width)pills.scrollLeft+=box.left-strip.left-2;
    else if(box.right>strip.right)pills.scrollLeft+=box.right-strip.right+2;
  }
}

function openWatchGroupContextMenu(e,id,back){
  const {menu,addItem}=prepareWatchMenu(e);
  const group=id && id!=='all' && id!=='loose' ? findWatchGroup(id) : null;
  if(group)menu.append(element('div',group.name,'ctx-head watch-group-name'));
  if(!back)addItem('管理分组…',()=>groupEditor(group?.id)).dataset.press='';
  if(group){
    addItem('重命名分组',()=>groupNamePanel(group,back)).dataset.press='';
    addItem('删除分组',()=>confirmWatchGroupRemoval(group,back),true);
  }else addItem('新建分组',e.target.closest('#watch')?openInlineWatchGroup:()=>groupNamePanel(null)).dataset.press='';
  showWatchMenu(menu,e);
}

function confirmWatchGroupRemoval(group,onCancel=closePanel){
  const body=openPanel('删除分组');
  const members=new Set(group.members);
  const assets=workspace.watch.filter(a=>members.has(assetKey(a)));
  const selected=new Set(assets.map(assetKey));
  function impact(){
    const result=new Map();
    for(const other of workspace.watchGroups){
      if(other===group)continue;
      for(const key of new Set(other.members)){
        if(!members.has(key))continue;
        if(!result.has(key))result.set(key,[]);
        result.get(key).push([other.id,other.name]);
      }
    }
    return result;
  }
  let shared=impact();
  const labels=new Map();
  function showImpact(){
    for(const [key,{label,market}] of labels){
      const names=shared.get(key)?.map(([,name])=>name);
      label.textContent=market+(names?' · 也在「'+names.join('」「')+'」':'');
    }
  }
  body.append(element('strong','确定删除「'+group.name+'」？','watch-group-name'));
  const message=element('p','','hint');message.setAttribute('role','status');
  const option=element('label',undefined,'remove-members');
  const check=checkbox(false,update),count=element('small');
  check.className='panel-check';
  option.append(check,element('span','同时从自选移除组内标的'),count);
  const preview=element('div',undefined,'remove-preview');
  const cancel=button('取消',onCancel);
  cancel.dataset.initialFocus='';
  const confirm=button('确认删除',()=>{
    if(!workspace.watchGroups.includes(group)){closePanel();return;}
    if(check.checked && (new Set(group.members).size!==members.size || group.members.some(k=>!members.has(k)))){
      confirmWatchGroupRemoval(group,onCancel);
      body.prepend(element('p','分组成员有变化，请重新确认。','hint form-error'));
      return;
    }
    if(check.checked){
      const current=impact();
      if([...selected].some(k=>JSON.stringify(current.get(k))!==JSON.stringify(shared.get(k)))){
        shared=current;
        showImpact();
        update();
        message.textContent='所选标的的其他分组有变化，请重新确认。'+message.textContent;
        cancel.focus();
        return;
      }
    }
    closePanel();
    removeWatchGroup(group,check.checked?selected:new Set());
  },'danger confirm-remove');
  function update(){
    preview.hidden=!check.checked;
    confirm.disabled=check.checked&&!selected.size;
    count.textContent=check.checked?'已选 '+selected.size+' / '+assets.length:assets.length+' 个';
    message.classList.toggle('remove-warning',check.checked);
    if(!check.checked){
      message.textContent=assets.length?'仅删除分组，组内标的仍保留在自选和其他分组中。':'这是一个空分组。';
      return;
    }
    const n=[...selected].filter(k=>shared.has(k)).length;
    message.textContent=confirm.disabled?'请选择要移除的标的，或取消勾选上方选项。':
      (n?'其中 '+n+' 个也会从其他分组移除。':'')+'持仓、提醒和画线仍会保留。';
  }
  if(assets.length){
    for(const asset of assets){
      const key=assetKey(asset);
      const row=element('label',undefined,'remove-asset');
      row.dataset.removeKey=key;
      const item=checkbox(true,checked=>{if(checked)selected.add(key);else selected.delete(key);update();});
      item.className='panel-check';
      const market=venueShort[asset.source]||asset.source;
      const label=element('small');
      labels.set(key,{label,market});
      row.append(item,element('span',watchAssetTitle(asset)),label);
      preview.append(row);
    }
    body.append(option);
  }
  showImpact();update();body.append(message,preview);
  actions(body,cancel,confirm);
}

// 只保存这次移除的条目及原位置，撤销时保留后续新增的自选和分组。
function removeWatchGroup(group,keys){
  const index=workspace.watchGroups.indexOf(group);
  if(index<0 || group.id==='all' || group.id==='loose')return;
  const snapshot=structuredClone(group);
  const wasActive=workspace.activeGroup===group.id;
  const collapsed=workspace.collapsedGroups[group.id];
  const removed=[];
  function take(getList,keyOf=key=>key){
    const list=getList();
    if(!Array.isArray(list))return;
    const taken=[];
    list.forEach((item,i)=>{if(keys.has(keyOf(item)))taken.push([i,item]);});
    if(taken.length)removed.push({getList,keyOf,taken});
    for(let i=taken.length-1;i>=0;i--)list.splice(taken[i][0],1);
  }
  workspace.watchGroups.splice(index,1);
  delete workspace.collapsedGroups[group.id];
  if(wasActive)workspace.activeGroup='all';
  if(keys.size){
    take(()=>workspace.watch,assetKey);
    take(()=>workspace.hubPins);
    for(const {id} of workspace.watchGroups)take(()=>findWatchGroup(id)?.members);
  }
  function sync(){
    saveWorkspace();renderWatch();scheduleMenuBarSync(true);
    if(keys.size)refreshWatchQuotes();
  }
  sync();
  notify('已删除分组「'+snapshot.name+'」'+(keys.size?'，已移除 '+keys.size+' 个自选':''),()=>{
    for(const {getList,keyOf,taken} of removed){
      const list=getList();
      if(!Array.isArray(list))continue;
      const present=new Set(list.map(keyOf));
      for(const [i,item] of taken)if(!present.has(keyOf(item)))list.splice(i,0,item);
    }
    if(!findWatchGroup(snapshot.id)){
      const watched=new Set(workspace.watch.map(assetKey));
      snapshot.members=snapshot.members.filter(key=>watched.has(key));
      workspace.watchGroups.splice(index,0,snapshot);
      if(collapsed!==undefined)workspace.collapsedGroups[snapshot.id]=collapsed;
    }
    if(wasActive && workspace.activeGroup==='all')workspace.activeGroup=snapshot.id;
    sync();
    if($('panel').open && $('panel-title').textContent==='管理自选分组')groupEditor(snapshot.id);
  });
}

function watchAssetTitle(asset){
  const name=assetDisplayName(asset);
  if(!name)return asset.symbol;
  return nameFirstMarket(asset.source)?name+' · '+asset.symbol:asset.symbol+' · '+name;
}

// The arrow is passive until a group is picked. Membership edits never
// toggle an existing favorite, including when the last group is unchecked.
function openFavoriteGroups(anchor,asset,onChange=()=>{}){
  if(watchMenuAnchor===anchor){closeContextMenu();return;}
  closeFlyout();closeContextMenu();
  const menu=$('ctx-menu'),key=assetKey(asset);
  watchMenuAnchor=anchor;
  anchor.setAttribute('aria-expanded','true');
  menu.classList.add('favorite-menu');
  const head=element('div',watchAssetTitle(asset),'ctx-head watch-group-name');
  const list=element('div',undefined,'favorite-group-list');
  const footer=element('div',undefined,'favorite-group-footer');
  menu.append(head,list,footer);
  const labels=new Map();
  function update(){
    for(const [g,b] of labels)b.setAttribute('aria-checked',String(g.members.includes(key)));
    onChange();
  }
  function toggle(group){
    if(!workspace.watchGroups.includes(group)){closeContextMenu();return;}
    if(!isFavorite(asset))changeFavorite(asset,group.id);
    else{
      if(group.members.includes(key))group.members=group.members.filter(k=>k!==key);
      else group.members.push(key);
      saveWorkspace();renderWatch();scheduleMenuBarSync(true);
    }
    update();
  }
  for(const g of workspace.watchGroups){
    const b=button('',()=>toggle(g),'ctx-item favorite-group');
    b.setAttribute('role','menuitemcheckbox');b.dataset.groupId=g.id;
    b.setAttribute('aria-checked',String(g.members.includes(key)));
    b.append(element('span',g.name),panelIcon('enabled'));
    b.title=g.name;list.append(b);labels.set(g,b);
  }
  if(!labels.size)list.append(element('p','还没有自选分组','ctx-head'));
  function place(){
    const rect=anchor.getBoundingClientRect(),gap=5;
    showWatchMenu(menu,{clientX:rect.right,clientY:rect.bottom+gap});
    const width=menu.offsetWidth,height=menu.offsetHeight;
    menu.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.right-width))+'px';
    menu.style.top=Math.max(8,Math.min(innerHeight-height-8,rect.bottom+height+gap<=innerHeight-8?
      rect.bottom+gap:rect.top-height-gap))+'px';
  }
  const create=button('新建分组',()=>{
    const {form,field}=groupNameForm(null,group=>{
      toggle(group);closeContextMenu();anchor.focus({preventScroll:true});
    },()=>{footer.replaceChildren(create);place();create.focus({preventScroll:true});});
    footer.replaceChildren(form);place();field.focus({preventScroll:true});
  },'ctx-item favorite-create');
  create.prepend(panelIcon('add'));
  footer.append(create);place();
  // A pointer opener should not make the first group look selected.
  const keyboard=document.activeElement===anchor && anchor.matches(':focus-visible');
  (keyboard?(list.querySelector('button')||create):menu).focus({preventScroll:true});
}
function groupNameEditor(group,onSave,onCancel){
  const form=element('form',undefined,'group-name-form');
  const field=element('input');
  field.value=group?.name||'';field.placeholder='输入分组名称';field.maxLength=40;
  field.autocomplete='off';
  const validation=element('p','','hint form-error');validation.setAttribute('role','status');
  field.oninput=()=>{field.removeAttribute('aria-invalid');validation.textContent='';};
  function submit(){
    if(!form.isConnected)return;
    const name=field.value.trim();
    if(!name || ['全部','全部自选','未分组'].includes(name)||workspace.watchGroups.some(g=>g!==group&&g.name===name)){
      field.setAttribute('aria-invalid','true');
      validation.textContent=name?'这个名称已在使用。':'请输入分组名称。';field.focus();return;
    }
    if(group && !workspace.watchGroups.includes(group)){onCancel();return;}
    const result=group||{id:crypto.randomUUID(),members:[]};
    result.name=name;
    if(!group)workspace.watchGroups.push(result);
    onSave(result);
  }
  form.onsubmit=e=>{e.preventDefault();};
  field.onkeydown=e=>{if(e.key==='Enter'&&!e.repeat&&!isIMEEvent(e)){e.preventDefault();submit();}};
  return {form,field,validation,submit};
}
function groupNameForm(group,onSave,onCancel){
  const {form,field,validation,submit}=groupNameEditor(group,onSave,onCancel);
  row(form,group?'分组名称':'新分组名称',field);
  form.append(validation);
  actions(form,button('取消',onCancel),button(group?'保存名称':'创建',submit,'primary'));
  return {form,field};
}
function openInlineWatchGroup(){
  const plus=$('watch-new-group'),filter=$('watch-filter'),strip=plus.parentElement;
  const existing=strip.querySelector('.group-name-form input');
  if(existing){existing.focus({preventScroll:true});return;}
  function close(){
    form.remove();
    filter.removeAttribute('inert');plus.removeAttribute('inert');
  }
  function cancel(){
    close();plus.focus({preventScroll:true});
  }
  const {form,field,validation,submit}=groupNameEditor(null,group=>{
    close();
    workspace.activeGroup=group.id;
    saveWorkspace();renderWatch();scheduleMenuBarSync(true);
    filter.querySelector('.group-pill[aria-pressed=true]')?.focus({preventScroll:true});
  },cancel);
  function control(label,icon,action,cls){
    const btn=button('',action,cls);
    btn.title=label;btn.setAttribute('aria-label',label);
    btn.append(panelIcon(icon));return btn;
  }
  field.setAttribute('aria-label','新分组名称');
  validation.id='watch-group-error';field.setAttribute('aria-describedby',validation.id);
  form.append(field,control('创建分组','check',submit,'primary'),control('取消','close',cancel,'icon-btn'),validation);
  form.onkeydown=e=>{
    if(e.key==='Escape'&&!isIMEEvent(e)){e.preventDefault();e.stopPropagation();cancel();}
  };
  // Keep the editor outside the quote-driven picker redraw and preserve the strip's scroll geometry.
  filter.setAttribute('inert','');plus.setAttribute('inert','');
  strip.append(form);field.focus({preventScroll:true});
}
function groupNamePanel(group,back=closePanel){
  const body=openPanel(group?'重命名分组':'新建分组');
  const {form,field}=groupNameForm(group,result=>{
    if(!group)workspace.activeGroup=result.id;
    saveWorkspace();renderWatch();scheduleMenuBarSync(true);
    if(group||back===closePanel)back();else groupEditor(result.id);
  },back);
  body.append(form);
  if(group)field.select();
}

function groupEditor(initialId,state={}){
  const {nav,page,link,reveal}=panelBrowser('管理自选分组','group-browser');
  const group=findWatchGroup(initialId)||workspace.watchGroups[0];
  nav.prepend(element('div','自选分组','panel-caption'));
  const counts=new Map();
  const watched=new Set(workspace.watch.map(assetKey));
  for(const g of workspace.watchGroups){
    const count=g.members.filter(key=>watched.has(key)).length;
    const btn=link(g.id,g.name,'folder',g===group,()=>groupEditor(g.id),count);
    btn.setAttribute('aria-haspopup','menu');
    btn.title=g.name+' · 右键重命名或删除';
    btn.oncontextmenu=e=>openWatchGroupContextMenu(e,g.id,returnToGroup());
    counts.set(g.id,btn.querySelector('small'));
  }
  const create=button('新建分组',()=>groupNamePanel(null,returnToGroup()),'panel-create');
  create.prepend(panelIcon('add'));nav.append(create);
  if(!group){
    page.append(element('p','还没有分组，点击「新建分组」开始整理自选。','empty'));
    create.dataset.initialFocus='';return;
  }
  const head=element('div',undefined,'panel-page-head');
  const name=element('h3',group.name);name.title=group.name;
  head.append(name,element('small','右键分组可重命名或删除','group-menu-hint'));
  const {box,input}=panelSearch('搜索名称、代码或市场',()=>{list.scrollTop=0;draw();});
  input.value=state.query||'';
  let scope=state.scope||'all';
  const tabs=element('div',undefined,'panel-segments');
  const labels={all:'全部自选',in:'已加入',out:'未加入'};
  for(const [id,label] of Object.entries(labels)){
    const tab=button(label,()=>{scope=id;list.scrollTop=0;draw();});
    tab.dataset.scope=id;tabs.append(tab);
  }
  const bar=element('div',undefined,'member-tools');
  const all=checkbox(false,checked=>update(visible,checked));
  all.className='panel-check member-all';
  const selectLabel=element('label'),caption=element('span');
  selectLabel.append(all,caption);
  bar.append(tabs,selectLabel);
  const list=element('div',undefined,'panel-results');
  const footer=element('div',undefined,'panel-summary');
  const tally=element('span');tally.setAttribute('role','status');
  footer.append(tally,element('span','勾选即保存，可加入多个分组'));
  page.append(head,box,bar,list,footer);
  function returnToGroup(){
    if(!group)return ()=>groupEditor();
    const previous={query:input.value,scope,top:list.scrollTop};
    return ()=>groupEditor(group.id,previous);
  }
  const members=new Set(group.members);
  const assets=workspace.watch.map(asset=>{
    const title=watchAssetTitle(asset), key=assetKey(asset);
    const venue=venueNames[asset.source]||asset.source;
    return {key,title,venue,search:[title,venue,searchAliases[asset.symbol]||''].join(' ').toLowerCase()};
  });
  // 一次编辑期间维持顺序，勾选不会把当前行挪到另一处。
  assets.sort((a,b)=>Number(members.has(b.key))-Number(members.has(a.key)));
  let visible=[];
  function update(rows,checked){
    for(const {key} of rows){if(checked)members.add(key);else members.delete(key);}
    group.members=Array.from(members);
    saveWorkspace();renderWatch();scheduleMenuBarSync(true);draw();
  }
  function draw(){
    const query=input.value.trim().toLowerCase();
    const count=assets.filter(a=>members.has(a.key)).length;
    counts.get(group.id).textContent=count;
    tally.textContent='组内 '+count+' / '+assets.length;
    for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(scope===tab.dataset.scope));
    visible=assets.filter(a=>(scope==='all'||(scope==='in')===members.has(a.key))&&a.search.includes(query));
    const chosen=visible.filter(a=>members.has(a.key)).length;
    all.checked=!!visible.length&&chosen===visible.length;
    all.indeterminate=chosen>0&&!all.checked;all.disabled=!visible.length;
    caption.textContent=(all.checked?'取消全选':'全选当前')+' '+visible.length+' 项';
    const fragment=document.createDocumentFragment();
    for(const asset of visible){
      const label=element('label',undefined,'member-row');
      label.dataset.member=asset.key;
      const check=checkbox(members.has(asset.key),checked=>update([asset],checked));
      check.className='panel-check';
      const text=element('span',asset.title);text.title=asset.title;
      label.append(check,text,element('small',asset.venue));fragment.append(label);
    }
    if(!visible.length)fragment.append(element('p',query?'未找到匹配的自选标的':!assets.length?'请先添加自选标的':scope==='in'?'分组为空，可在「全部自选」中勾选标的':'所有自选都已加入此组','empty'));
    const top=list.scrollTop, focused=document.activeElement?.closest?.('[data-member]')?.dataset.member;
    list.replaceChildren(fragment);list.scrollTop=top;
    if(focused){
      const idx=visible.findIndex(a=>a.key===focused);
      (list.children[idx]?.querySelector('input')||input).focus({preventScroll:true});
    }
  }
  draw();list.scrollTop=state.top||0;reveal();
}
