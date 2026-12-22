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
  const choices={all:'全部',...watchGroupChoices(),loose:'未分组'};
  const pills=element('div',undefined,'group-pills');
  pills.setAttribute('role','tablist');
  pills.setAttribute('aria-label','筛选自选分组');
  for(const [id,label] of Object.entries(choices)){
    const count=groupMemberCount(id);
    if(id==='loose' && count===0 && workspace.activeGroup!=='loose')continue;
    const btn=button(label+(count?' '+count:''),()=>{
      workspace.activeGroup=id;saveWorkspace();renderWatch();
    },'group-pill');
    btn.dataset.groupId=id;
    btn.setAttribute('aria-haspopup','menu');
    btn.setAttribute('aria-pressed',String(workspace.activeGroup===id));
    pills.append(btn);
  }
  const picker=dropdown({all:'全部自选',...watchGroupChoices(),loose:'未分组'},workspace.activeGroup,id=>{
    workspace.activeGroup=id;saveWorkspace();renderWatch();
  });
  picker.className='sr-select';
  picker.setAttribute('aria-label','筛选自选分组');
  $('watch-filter').replaceChildren(pills,picker);
}

function openWatchGroupContextMenu(e,id){
  const {menu,addItem}=prepareWatchMenu(e);
  const group=id && id!=='all' && id!=='loose' ? findWatchGroup(id) : null;
  if(group)menu.append(element('div',group.name,'ctx-head watch-group-name'));
  addItem('管理分组…',()=>groupEditor(group?.id));
  if(group)addItem('删除分组…',()=>confirmWatchGroupRemoval(group),true);
  showWatchMenu(menu,e);
}

function confirmWatchGroupRemoval(group){
  const body=openPanel('删除分组');
  body.append(
    element('strong','确定删除「'+group.name+'」？','watch-group-name'),
    element('p','只删除分组，组内标的仍保留在全部自选中。','hint')
  );
  actions(body,button('取消',closePanel),button('确认删除',()=>{
    closePanel();
    removeWatchGroup(group);
  },'danger'));
}

function removeWatchGroup(group){
  const index=workspace.watchGroups.indexOf(group);
  if(index<0 || group.id==='all' || group.id==='loose')return;
  const snapshot=structuredClone(group);
  const wasActive=workspace.activeGroup===group.id;
  const collapsed=workspace.collapsedGroups[group.id];
  workspace.watchGroups.splice(index,1);
  delete workspace.collapsedGroups[group.id];
  if(wasActive)workspace.activeGroup='all';
  saveWorkspace();renderWatch();scheduleMenuBarSync(true);
  notify('已删除分组「'+snapshot.name+'」',()=>{
    if(!findWatchGroup(snapshot.id)){
      const watched=new Set(workspace.watch.map(assetKey));
      snapshot.members=snapshot.members.filter(key=>watched.has(key));
      workspace.watchGroups.splice(index,0,snapshot);
      if(collapsed!==undefined)workspace.collapsedGroups[snapshot.id]=collapsed;
    }
    if(wasActive && workspace.activeGroup==='all')workspace.activeGroup=snapshot.id;
    saveWorkspace();renderWatch();scheduleMenuBarSync(true);
    if($('panel').open && $('panel-title').textContent==='管理自选分组')groupEditor(snapshot.id);
  });
}

function groupEditor(initialId){
  const body=openPanel('管理自选分组');
  const group=findWatchGroup(initialId)||workspace.watchGroups[0];

  sectionTitle(body,'新建分组');
  const nameField=element('input');
  nameField.maxLength=40;nameField.placeholder='例如：重点观察';
  const validation=element('p','','hint');validation.setAttribute('role','status');
  function readName(field,except){
    const name=field.value.trim();
    if(!name){validation.textContent='请输入分组名称。';field.focus();return;}
    const reserved=['全部自选','未分组'];
    if(reserved.includes(name)||workspace.watchGroups.some(g=>g!==except&&g.name===name)){
      validation.textContent='这个名称已在使用。';field.focus();return;
    }
    return name;
  }
  const create=button('新建分组',()=>{
    const name=readName(nameField);if(!name)return;
    const id=crypto.randomUUID();
    workspace.watchGroups.push({id,name,members:[]});
    workspace.activeGroup=id;saveWorkspace();renderWatch();groupEditor(id);
  },'primary');
  row(body,'新分组名称',nameField);
  actions(body,create);
  body.append(validation);
  nameField.onkeydown=e=>{if(e.key==='Enter'&&!window.isIMEEvent?.(e)&&!e.isComposing&&e.keyCode!==229){e.preventDefault();create.click();}};
  if(!group)return;

  const memberCount=workspace.watch.filter(a=>group.members.includes(assetKey(a))).length;
  const memberHeader=sectionTitle(body,'编辑分组与成员','已选 '+memberCount+' / '+workspace.watch.length);
  const select=dropdown(watchGroupChoices(),group.id,id=>groupEditor(id));
  row(body,'编辑分组',select);
  const rename=element('input');rename.maxLength=40;rename.value=group.name;
  row(body,'分组名称',rename);

  const remove=button('删除分组',()=>{
    removeWatchGroup(group);
    groupEditor();
  },'danger');

  const saveName=button('保存名称',()=>{
    const name=readName(rename,group);if(!name)return;
    group.name=name;saveWorkspace();renderWatch();groupEditor(group.id);
  });
  rename.onkeydown=e=>{if(e.key==='Enter'&&!window.isIMEEvent?.(e)&&!e.isComposing&&e.keyCode!==229){e.preventDefault();saveName.click();}};
  actions(body,saveName,remove);
  body.append(element('p','勾选本组标的，支持跨组归类。删除分组后标的仍保留在全部自选中。','hint'));

  for(const asset of workspace.watch){
    const key=assetKey(asset);
    const member=checkbox(group.members.includes(key),checked=>{
      group.members=group.members.filter(k=>k!==key);
      if(checked)group.members.push(key);
      const count=workspace.watch.filter(a=>group.members.includes(assetKey(a))).length;
      if(memberHeader.lastChild)memberHeader.lastChild.textContent='已选 '+count+' / '+workspace.watch.length;
      saveWorkspace();renderWatch();
    });
    row(body,asset.symbol+' · '+(venueNames[asset.source]||asset.source),member);
  }
}
