// Local workshop. Only commit() changes a live workspace. Previews never attach a data source.
'use strict';
window.KlyncWorkshop=(()=>{
  const T=window.KlyncThemes;
  const box=(cls,...children)=>{const el=element('div',undefined,cls);el.append(...children);return el;};
  const title=text=>element('strong',text),note=text=>element('span',text,'tw-note');
  const id=(el,key)=>{el.id='tw-'+key;return el;};
  const action=(key,text,fn,cls)=>id(button(text,fn,cls),key);
  const main=(key,text,fn)=>action(key,text,fn,'primary');
  const state=()=>workspace.themeWorkshop;
  const byId=key=>state().items.find(x=>x.id===key)||state().styleItems.find(x=>x.id===key);
  const current=()=>state().active.look;
  const protection=(theme,key)=>(theme.kind==='style'?state().active:byId(key))?.autoContrast!==false;
  const styleNames=Object.fromEntries(Object.entries(T.styles).map(([k,p])=>[k,p.title]));
  const kinds={theme:'整套主题',palette:'配色',style:'界面风格'};
  const type=t=>t.kind||(t.schemaVersion===1?'palette':'theme');
  const collection=kind=>kind==='style'?state().styleItems:state().items.filter(x=>type(x.theme)===kind);
  const group=theme=>theme.base==='light'?'浅色':'深色';
  function subtitle(theme){
    if(type(theme)==='palette')return group(theme)+' · '+themeOptions[theme.base];
    const {watchlist,popover}=T.resolve(asLook(theme)).components;
    const layout='自选'+choices[watchlist]+' · '+(popover==='compact'?'迷你':choices[popover])+'浮窗';
    return theme.kind==='style'?layout:group(theme)+' · '+layout;
  }
  const makeId=kind=>(kind==='style'?'s-':'t-')+Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(36)).join('-');
  const asLook=(theme,other=current())=>theme.kind==='style'?T.combine(other,theme):
    theme.schemaVersion===2?theme:T.combine(theme,other);
  const customStyle=()=>T.groups.some(g=>Object.keys(current()[g]||{}).length);
  function activeName(kind){
    const key=T.appliedKey(state(),kind);
    if(key==='snapshot')return '修改前的'+kinds[kind];
    if(key)return byId(key).theme.name;
    if(kind==='palette')return themeOptions[current().base];
    return byId(state().active.bundleId)?.theme.name||(customStyle()?'自定义风格':styleNames[current().style]);
  }
  const styleKey=()=>T.appliedKey(state(),'style')||(customStyle()?'snapshot':current().style);
  function stylePicker(update){
    const selected=styleKey();
    const select=dropdown(styleNames,selected,update);
    if(state().styleItems.length){
      const group=element('optgroup');group.label='我的风格';
      for(const {id,theme} of state().styleItems)group.append(new Option(theme.name,id));
      select.append(group);
    }
    if(selected==='snapshot'){
      const option=new Option('当前 · '+activeName('style'),selected);
      option.disabled=true;select.prepend(option);
    }
    select.value=selected;
    return select;
  }
  let pending=null;
  function message(text,bad=true){
    const target=$('tw-status');
    if(!target||!$('panel').open){notify(text);return;}
    target.classList.toggle('tw-error',bad);
    target.textContent=text;
  }
  function commit(next,after,follow=workspace.appearance.followThemeCandles===true){
    if(pending)return pending;
    const look=next.active.look,change=state().active!==next.active||follow!==(workspace.appearance.followThemeCandles===true);
    const patch={theme:look.base,followThemeCandles:follow};
    const panel=$('panel'),pageAtStart=panel.open&&panel.querySelector('.tw-root');
    const fail=()=>{
      message('本地保存失败，原外观已保留。请检查文件权限和可用空间。');
      if(panel.open&&$('theme-choice'))settingsPanel('chart');
      const toggle=$('flyout').querySelector('.theme-mode');
      toggle?.setAttribute('aria-checked',String(current().base!=='light'));
      return false;
    };
    if(saveBlocked){fail();return Promise.resolve(false);}
    const value=JSON.parse(JSON.stringify({...workspace,themeWorkshop:next,appearance:{...workspace.appearance,...patch}}));
    panel.setAttribute('aria-busy','true');
    pending=(async()=>{
      let ok;
      try{ok=await nativeWorkspace({action:'save',value});}catch{return fail();}
      if(ok!==true)return fail();
      Object.assign(workspace.appearance,patch);
      workspace.themeWorkshop=next;
      if(change){
        applyAppearance(true);
        window.scheduleHubUpdate?.();
      }
      if(!pageAtStart||(pageAtStart.isConnected&&panel.open))after?.();
      return true;
    })().finally(()=>{pending=null;panel.removeAttribute('aria-busy');});
    return pending;
  }
  function choose(key,after){
    const next=T.validBase(key)?T.choosePalette(state(),null,T.builtin(key)):T.apply(state(),key);
    return commit(next,after);
  }
  // Only entry points choose the destination, so changing tabs or drilling down preserves it.
  let dismissWorkshop=closePanel;
  function enter(tab,opener){
    const trigger=opener?.id,scroll=opener?.closest('.panel-page').scrollTop;
    dismissWorkshop=trigger?()=>{
      settingsPanel('chart');
      const button=$(trigger);
      button.closest('.panel-page').scrollTop=scroll;
      queueMicrotask(()=>button.focus({preventScroll:true}));
    }:closePanel;
    library(tab);
  }
  function settings(body){
    const style=id(stylePicker(key=>{
      commit(T.chooseStyle(state(),key),()=>settingsPanel('chart'));
    }),'settings-style');
    row(body,'界面风格',style);
    const open=main('open',sectionNames.mine,e=>enter('mine',e.currentTarget));
    open.prepend(panelIcon('palette'));
    const shop=action('shop','',e=>enter('gallery',e.currentTarget));
    shop.title='主题工坊';
    shop.setAttribute('aria-label',shop.title);
    shop.append(panelIcon('store'));
    body.append(box('tw-tools',open,shop));
    row(body,'K 线跟随主题',id(checkbox(workspace.appearance.followThemeCandles===true,on=>{
      commit(state(),()=>settingsPanel('chart'),on);
    }),'follow'));
  }
  function page(heading,back){
    const body=openPanel('主题工坊',true,dismissWorkshop);
    const root=box('tw-root'),top=box('tw-top');
    if(back){
      const prev=action('back','‹  '+heading,back,'tw-back');
      prev.dataset.initialFocus='';
      top.append(prev);
    }
    const status=id(box('tw-status'),'status');
    status.setAttribute('role','status');
    root.append(top,status);body.append(root);
    return {root,top,status};
  }
  function presets(kind){
    if(kind==='style')return Object.entries(styleNames).map(([style,name])=>({schemaVersion:1,kind,style,name}));
    return Object.entries(defaultThemeOptions).map(([base,name])=>{
      const theme={...T.defaultLook(base),name};
      return kind==='palette'?T.part(theme,kind):theme;
    });
  }
  const sectionNames={mine:'我的主题',gallery:'创意工坊'};
  const filters={theme:'整套主题',palette:'只换颜色',style:'只换风格'};
  function sourceName(item){
    if(!item)return '内置';
    if(item.origin==='gallery')return '来自工坊';
    return item.origin==='import'?'本地导入':'本地创作';
  }
  function using(theme,key){
    const kind=type(theme);
    if(kind==='style')return styleKey()===(key||theme.style);
    if(key?T.appliedKey(state(),'palette')!==key:state().active.id||theme.base!==current().base)return false;
    if(kind==='palette')return true;
    const a=T.resolve(current()),b=T.resolve(theme);
    return a.style===b.style&&T.groups.every(g=>Object.keys(T.fields[g]).every(k=>a[g][k]===b[g][k]));
  }
  function applyDesign(theme,key,base=state(),full=type(theme)==='theme'){
    const style=type(theme)==='style';
    const next=style?T.chooseStyle(base,key||theme.style):
      full?(key?T.apply(base,key,true):T.select(base,null,theme)):T.choosePalette(base,key,theme);
    return commit(next,()=>{
      closePanel();
      notify('已应用'+(full?kinds.theme:style?'风格':'配色')+'「'+theme.name+'」',()=>{if(state()===next)commit(T.undo(next));});
    });
  }
  function swatchStrip(look,fields,autoContrast){
    const strip=box('tw-swatches'),colors=T.resolve(look,{autoContrast}).colors;
    for(const field of fields){
      const dot=element('i');dot.style.backgroundColor=colors[field];strip.append(dot);
    }
    return strip;
  }
  function tile(theme,key,source,tab,kind){
    const style=kind==='style',look=asLook(theme),item=byId(key);
    const active=source!=='gallery'&&using(theme,key);
    const card=box('tw-card'),open=()=>detail(theme,key,source,tab,kind);
    const tile=button('',open,'tw-tile');
    const feature=style&&source==='builtins'?{
      classic:'标准间距 · 列表',minimal:'留白 · 迷你浮窗',terminal:'紧凑表格 · 等宽数字',glass:'背景模糊 · 胶囊按钮',card:'独立卡片 · 图文工具栏'
    }[theme.style]:subtitle(theme);
    const caption=box('tw-caption',box('tw-stack',title(theme.name),note(feature)));
    const autoContrast=protection(theme,key);
    if(!style)caption.append(swatchStrip(look,['panel','accent','rise','fall'],autoContrast));
    const thumb=scene(look,style?'watch':'desk',{mini:true,autoContrast});
    thumb.setAttribute('aria-hidden','true');
    tile.append(thumb,caption);
    tile.title='预览与管理「'+theme.name+'」';
    const origin=source==='gallery'?'工坊精选':tab==='gallery'?'已添加':sourceName(item);
    const status=element('span',active?'✓ 使用中':origin,active?'tw-current':'tw-note');
    const quick=button(active?'查看详情':source==='gallery'?'添加并应用':'应用',()=>{
      if(active)return open();
      if(source!=='gallery')return applyDesign(theme,key);
      // A one-click addition never replaces an existing file with the same name.
      const file={...theme,name:unique(theme.name,kind)},id=makeId(kind);
      return applyDesign(file,id,T.install(state(),file,id,false,'gallery'));
    },'tw-quick');
    quick.setAttribute('aria-label',quick.textContent+'「'+theme.name+'」');
    card.dataset.source=source;
    if(active)card.classList.add('tw-selected');
    const meta=box('tw-meta',status);
    if(active)meta.append(note(origin));
    const buttons=box('tw-card-actions',quick);
    if(tab==='mine'&&item){
      const remove=button('',()=>confirmDelete(key,remove,card),'tw-remove');
      remove.append(panelIcon('trash'),element('span','删除'));
      remove.title='删除「'+theme.name+'」';
      remove.setAttribute('aria-label',remove.title);
      buttons.prepend(remove);
    }
    card.append(tile,box('tw-specs',meta,buttons));
    return card;
  }
  // Older bundles also provide individual parts. Prefer explicit entries over
  // identical derived parts so the catalog shows each design once.
  function works(entries,kind){
    if(kind==='theme')return entries.filter(t=>type(t)===kind);
    const list=entries.filter(t=>type(t)===kind).map(t=>T.part(t,kind));
    const same=(a,b)=>kind==='palette'?a.base===b.base&&T.colorKeys.every(k=>a.colors[k]===b.colors[k]):
      a.style===b.style&&T.groups.every(g=>Object.keys(T.fields[g]).every(k=>a[g]?.[k]===b[g]?.[k]));
    for(const theme of entries){
      if(type(theme)!=='theme')continue;
      const file=T.part(theme,kind);
      if(!list.some(x=>same(x,file)))list.push(file);
    }
    const defaults=presets(kind);
    return list.filter(file=>!defaults.some(x=>same(x,file)));
  }
  async function gallery(root,grid,kind){
    grid.setAttribute('aria-busy','true');
    try{
      const text=await nativeWorkspace({action:'theme_catalog'});
      if(!root.isConnected||!$('panel').open)return;
      const local=collection(kind);
      const installed=new Map(local.map(item=>[T.exportText(item.theme),item]));
      const content=file=>T.exportText({...file,name:'Klync'});
      const copies=new Map(local.filter(x=>x.origin==='gallery').map(x=>[content(x.theme),x]));
      for(const theme of works(T.catalog(text).map(entry=>entry.theme),kind)){
        const item=installed.get(T.exportText(theme))||copies.get(content(theme));
        grid.append(tile(item?.theme||theme,item?.id,item?'mine':'gallery','gallery',kind));
      }
      if(!grid.childElementCount)grid.append(box('tw-empty',title('暂无可用主题')));
    }catch{
      if(root.isConnected)grid.replaceChildren(box('tw-empty',title('主题目录暂不可用'),
        note('可以继续使用「我的主题」。'),button('重试',()=>library('gallery',kind))));
    }finally{grid.removeAttribute('aria-busy');}
  }
  async function importFile(root,tab,kind){
    try{
      const text=await nativeWorkspace({action:'import_theme'});
      if(text===false||!root.isConnected||!$('panel').open)return;
      detail(T.parse(text),null,'import',tab,kind);
    }catch(e){message(e.field?e.message:'请选择 Klync 风格、配色或主题文件（UTF-8，最多 16 KiB）');}
  }
  function library(tab='mine',kind='theme'){
    const {root,top}=page();
    root.classList.add('tw-library');
    root.dataset.kind=kind;
    const tabs=box('tw-tabs'),types=box('tw-seg tw-types');
    for(const [key,label] of Object.entries(sectionNames)){
      const b=action(key,label,()=>library(key,kind));
      if(key===tab)b.dataset.initialFocus='';
      b.setAttribute('aria-pressed',String(key===tab));tabs.append(b);
    }
    for(const [key,label] of Object.entries(filters)){
      const b=action('type-'+key,label,()=>library(tab,key));
      b.setAttribute('aria-pressed',String(key===kind));types.append(b);
    }
    top.append(tabs,box('tw-spacer'),main('new','＋ 创建',()=>create(tab,kind)),action('import','导入',()=>importFile(root,tab,kind)));
    const grid=box('tw-grid');
    const section=box('tw-section',types);
    if(tab==='mine'&&kind==='theme'){
      const history=box('tw-history');
      const refresh=()=>library('mine',kind);
      if(state().previous)history.append(action('undo','撤销外观',()=>commit(T.undo(state()),refresh)));
      history.append(action('reset','恢复默认',()=>commit(T.select(state(),null,T.defaultLook(current().base)),refresh)));
      section.append(history);
    }
    const results=box('tw-results',grid);
    root.append(section,results);
    if(tab==='gallery'){
      grid.classList.add('tw-gallery');
      gallery(root,grid,kind);
    }else{
      for(const {theme,id:key} of collection(kind))grid.append(tile(theme,key,'mine',tab,kind));
      for(const theme of presets(kind))grid.append(tile(theme,null,'builtins',tab,kind));
    }
  }
  function create(tab,kind){
    const {root}=page(sectionNames[tab],()=>library(tab,kind));
    const cards=box('tw-creations');
    root.append(box('tw-stack',element('h2','想做什么？'),note('从当前外观开始，保存后只在本地可见。')),cards);
    for(const [key,description] of Object.entries({
      theme:'一起调整颜色和布局，或保存当前搭配。',
      palette:'只调整背景、文字、图表和 K 线的颜色。',
      style:'调整布局、边框、按钮、字体和动效。'
    })){
      const file=key==='theme'?current():T.part(current(),key);
      const b=action('create-'+key,'',()=>edit({...file,name:unique('未命名'+kinds[key],key)},null,()=>create(tab,kind)),'tw-create');
      const sample=key==='palette'?swatchStrip(current(),['panel','text','muted','accent','rise','fall'],true):
        scene(current(),key==='style'?'watch':'desk',{mini:true,autoContrast:key!=='style'||state().active.autoContrast!==false});
      sample.setAttribute('aria-hidden','true');
      b.append(sample,title(kinds[key]+'  ›'),note(description));cards.append(b);
    }
    const ai=action('ai','用 AI 设计',()=>aiGuide(tab,kind));
    root.append(box('tw-sharing',panelIcon('palette'),box('tw-stack',title('让 AI 帮你设计'),note('描述想要的效果，生成文件后直接导入。')),ai));
  }
  function unique(name,kind){
    let value=name;
    for(let n=1;collection(kind).some(x=>x.theme.name===value);n++){
      const suffix=' 副本'+(n===1?'':' '+n);
      value=[...name].slice(0,32-suffix.length).join('')+suffix;
    }
    return value;
  }
  function save(theme,key,after,container,origin='local',autoContrast=true){
    const kind=type(theme),existing=byId(key);
    const duplicate=collection(kind).find(x=>x.id!==key&&x.theme.name===theme.name);
    const write=(t,k)=>{
      const savedId=k||makeId(kind);
      return commit(T.install(state(),t,savedId,!!k,origin,autoContrast),()=>after(t,savedId));
    };
    if(!duplicate||existing?.theme.name===theme.name)return write(theme,key);
    const copy={...theme,name:unique(theme.name,kind)};
    const controls=box('tw-controls',main('copy-save','另存副本',()=>write(copy,null)));
    if(duplicate.theme.kind===theme.kind&&duplicate.theme.schemaVersion===theme.schemaVersion){
      controls.prepend(action('replace','确认替换',()=>write(theme,duplicate.id),'danger'));
    }
    const prompt=box('tw-prompt',title('已有同名作品'),note('建议另存为「'+copy.name+'」。替换只更新作品库，当前工作台将保留原样。'),controls);
    controls.prepend(button('取消',()=>prompt.remove()));
    container.querySelector('.tw-prompt')?.remove();
    container.append(prompt);$('tw-copy-save').focus();
  }
  function installed(theme,key){
    detail(theme,key,'mine','mine');
    message('已保存到「我的主题」。应用后才会更新工作台。',false);
  }
  function confirmDelete(key,trigger,container){
    if(pending)return;
    $('tw-cancel-delete')?.click();
    const {theme,origin}=byId(key),kind=type(theme),{active}=state();
    let hint=origin==='gallery'?'仅从「我的主题」删除，之后可以从创意工坊重新添加。':'删除后无法撤销。';
    if(active.styleId===key)hint='正在使用此风格。删除后恢复经典风格，保留当前配色。';
    else if(active.id===key){
      const name=defaultThemeOptions[T.defaultBase(current().base)];
      hint=active.bundleId===key?'正在使用此主题。删除后切换到「'+name+'」。':
        '正在使用此配色。删除后切换到「'+name+'」，保留当前风格。';
    }else if(active.bundleId===key)hint='当前仍在使用这套主题的风格。删除后保留现有外观。';
    const card=container.classList.contains('tw-card');
    const cancel=action('cancel-delete','取消',()=>{
      if(pending)return;
      prompt.remove();
      if(card)for(const child of container.children)child.inert=false;
      trigger.focus();
    });
    const confirm=action('confirm-delete','确认删除',()=>commit(T.remove(state(),key),()=>{
      library('mine',kind);
      message('已删除「'+theme.name+'」。',false);
      $('tw-type-'+kind).focus();
    }),'danger');
    const prompt=box('tw-prompt tw-delete-prompt',id(title('删除「'+theme.name+'」？'),'delete-title'),
      id(note(hint),'delete-hint'),box('tw-controls',cancel,confirm));
    prompt.setAttribute('role','group');
    prompt.setAttribute('aria-labelledby','tw-delete-title');
    prompt.setAttribute('aria-describedby','tw-delete-hint');
    prompt.onkeydown=e=>{
      if(e.key==='Escape'&&!isIMEEvent(e)){e.preventDefault();e.stopPropagation();cancel.click();}
    };
    if(card)for(const child of container.children)child.inert=true;
    container.append(prompt);
    cancel.focus();
  }
  function detail(theme,key,source,tab,returnKind=type(theme)){
    const kind=type(theme),style=kind==='style',mine=source==='mine',fromGallery=source==='gallery';
    const {root,top}=page(sectionNames[tab],()=>library(tab,returnKind));
    const autoContrast=protection(theme,key);
    const panel=box('tw-inspector'),preview=viewer(autoContrast);
    root.append(box('tw-split',panel,preview.node));
    responsive(root,top);
    const label=theme.name;
    panel.append(box('tw-stack',note(kinds[kind]+(mine?' · '+sourceName(byId(key)):'')),element('h2',label),note(subtitle(theme))));
    const back=()=>detail(theme,key,source,tab,returnKind);
    const clone=file=>edit({...file,name:unique(file.name,type(file))},null,back,autoContrast);
    const manage=box('tw-controls');
    if(mine)manage.append(action('edit','编辑与改名',()=>edit(theme,key,back)));
    manage.append(action('duplicate',mine?'复制':'复制并编辑',()=>clone(theme)));
    manage.append(action('export','导出文件',async()=>{
      try{
        if(await nativeWorkspace({action:'export_theme',text:T.exportText(theme)}))message('已导出 .klync-'+(theme.kind||'theme')+'.json 文件。',false);
      }catch{message('导出失败，请确认后缀为 .klync-'+(theme.kind||'theme')+'.json 并检查写入权限。');}
    }));
    if(mine)manage.append(action('delete','删除',e=>confirmDelete(key,e.currentTarget,panel),'danger'));
    panel.append(manage);
    if(!theme.kind){
      const split=box('tw-controls',action('extract-palette','提取配色',()=>clone(T.part(theme,'palette'))));
      if(theme.style)split.append(action('extract-style','提取风格',()=>clone(T.part(theme,'style'))));
      panel.append(split);
    }
    const companion=style?'palette':'style';
    if(kind!=='theme')panel.append(box('tw-prompt',title('仅应用'+kinds[kind]),note('保留当前'+kinds[companion]+'「'+activeName(companion)+'」。')));
    if(source==='import'||fromGallery){
      panel.append(note('添加后可在「我的主题」中编辑或应用。当前外观会保留。'),
        main('save','添加到我的主题',()=>save(theme,null,installed,panel,source)));
      preview.update(asLook(theme));
      return;
    }
    let full=kind==='theme';
    const modes=box('tw-modes');
    const render=()=>{
      modes.replaceChildren();
      const option=(on,key,label,hint)=>{
        const opt=action(key,'',()=>{full=on;render();$(opt.id).focus();},'tw-mode');
        opt.setAttribute('aria-pressed',String(on===full));
        opt.append(title(label),note(hint));modes.append(opt);
      };
      if(kind==='theme'){
        option(true,'full','整套应用','同时更换配色、布局和控件样式。');
        option(false,'palette','只换颜色','保留当前「'+activeName('style')+'」的布局和控件。');
      }
      preview.update(style?asLook(theme):full?theme:T.palette(current(),theme));
    };
    if(kind==='theme')panel.append(modes);
    panel.append(main('apply','应用到工作台',()=>applyDesign(theme,key,state(),full)));
    render();
  }
  function aiGuide(tab,kind){
    const {root,top}=page('创建',()=>create(tab,kind));
    top.append(box('tw-spacer'),action('import','导入文件',()=>importFile(root,tab,kind)));
    const input=id(element('textarea'),'brief');
    const example='夜晚看盘用的深色主题，紧凑自选列表、等宽数字，按钮用细描边。';
    input.placeholder='例如，'+example;
    input.maxLength=1000;
    input.setAttribute('aria-label','设计需求');
    const skill=T.designBrief();
    const copy=main('copy-brief','复制给 AI',()=>copyText((input.value.trim()||example)+'\n\n'+skill,'已复制，请粘贴到你常用的 AI'));
    const advanced=element('details',undefined,'adv-details');
    const format=element('details',undefined,'tw-format');
    const text=id(element('textarea'),'ai-text');
    text.readOnly=true;text.setAttribute('aria-label','完整格式说明');text.value=skill;
    format.append(element('summary','查看完整格式说明'),text);
    const reuse=box('tw-stack',title('什么时候需要 Skill？'),
      note('如果你经常用同一个 AI 工具设计主题，且它支持 Skill，安装一次后就可以只描述想法。'),
      note('将复制的内容保存为 klync-theme-designer/SKILL.md，按工具的说明安装。'));
    advanced.append(element('summary','高级选项'),box('adv-body',
      box('tw-skill',reuse,action('copy-skill','复制 SKILL.md',()=>copyText(skill,'已复制 SKILL.md 内容'))),format));
    root.append(box('tw-stack',element('h2','用 AI 设计'),note('写下想法，复制后粘贴到你常用的 AI，再导入生成的主题文件。Klync 不会自动发送内容。')),
      input,box('tw-controls',copy),advanced);
  }
  function responsive(root,top){
    const swap=action('switch','查看预览',()=>{
      const showing=root.classList.toggle('tw-viewing');
      swap.textContent=showing?'返回设置':'查看预览';
    },'tw-swap');
    top.append(box('tw-spacer'),swap);
  }
  const labels={
    background:'画布背景',panel:'面板',text:'正文',muted:'辅助文字',accent:'强调色',grid:'网格',
    rise:'上涨 K 线',fall:'下跌 K 线',axis:'坐标轴',crosshair:'十字光标',crosshairLabel:'光标标签',ma:'首条均线',
    appearance:'排版与间距',components:'组件样式',animation:'切换动效',radius:'圆角',density:'间距',shadow:'阴影',
    numbers:'数字',textSize:'字号',weight:'字重',watchlist:'自选',popover:'浮窗',panelType:'面板与弹窗',
    borders:'面板边框',dividers:'列表分隔线',borderColor:'边框颜色',dividerColor:'分隔线颜色',borderOpacity:'不透明度',dividerOpacity:'不透明度',
    watchDensity:'自选行距',dialogRadius:'弹窗圆角',dialogSpacing:'弹窗间距',dialogShadow:'弹窗阴影',dialogBlur:'背景模糊',changeBadge:'涨跌幅样式',
    button:'按钮',buttonShape:'按钮形状',toolbar:'工具栏',icons:'图标',priceLabel:'最新价标签',transition:'过渡',speed:'速度'
  };
  const choices={
    compact:'紧凑',regular:'标准',relaxed:'宽松',none:'关闭',soft:'柔和',raised:'悬浮',tabular:'等宽数字',monospace:'等宽字体',
    small:'小',large:'大',medium:'中等',table:'表格',list:'列表',cards:'卡片',standard:'标准',pro:'专业',
    flat:'扁平',card:'卡片',translucent:'半透明',glass:'玻璃',filled:'填充',outline:'描边',ghost:'透明',
    square:'方形',rounded:'圆角',pill:'胶囊',icons:'图标',labeled:'图标和文字',solid:'实心',
    plain:'纯文字',strong:'加强',fade:'淡入',slide:'滑动',zoom:'缩放',normal:'正常',fast:'快速'
  };
  function edit(original,key,back,initialContrast=protection(original,key)){
    const initial=T.validateFile(original),kind=type(initial),style=kind==='style',palette=initial.kind==='palette';
    let other=current(),autoContrast=initialContrast;
    let draft=structuredClone(initial),valid=initial,json=false,source=T.exportText(initial),dirty=false;
    const expanded=new Set([style?'strokes':'colors']),strokeUpdates=[];
    const {root,top}=page('返回',()=>{
      if(!dirty)return back();
      const prompt=box('tw-prompt',title('要放弃未保存的改动吗？'),
        box('tw-controls',button('继续编辑',()=>prompt.remove()),button('放弃改动',back,'danger')));
      panel.querySelector('.tw-prompt')?.remove();panel.append(prompt);prompt.querySelector('button').focus();
    });
    const preview=viewer(),panel=box('tw-inspector tw-editor'),form=box('tw-form');
    if(initial.kind){
      const choices=style?[...presets('palette').map(t=>[t.base,t.name]),
        ...state().items.map(x=>[x.id,x.theme.name+(x.theme.kind?'':' · 主题')])]:
        [...Object.entries(styleNames),...state().styleItems.map(x=>[x.id,x.theme.name+' · 我的'])];
      const companion=style?'palette':'style';
      const select=id(dropdown(Object.fromEntries([['current','当前 · '+activeName(companion)],...choices]),'current',key=>{
        other=key==='current'?current():byId(key)?.theme||(style?T.builtin(key):T.restyle(current(),key));
        if(style)autoContrast=(key==='current'?state().active:byId(key))?.autoContrast!==false;
        check();
      }),'pair');
      const label=element('label','试搭'+kinds[companion]);
      label.htmlFor=select.id;
      preview.node.prepend(box('tw-pair',label,select,note('仅预览，不保存')));
      if(style)preview.show('watch');
    }
    const switchMode=on=>{
      if(on===json||!check())return;
      json=on;
      if(on)source=T.exportText(valid);
      render();
    };
    const visual=action('visual','可视化',()=>switchMode(false));
    const raw=action('json','JSON',()=>switchMode(true));
    const reset=action('restore','全部还原',()=>{
      if(!style)$('tw-auto-contrast').checked=autoContrast=initialContrast;
      draft=structuredClone(initial);source=T.exportText(initial);dirty=false;render();
    });
    top.append(title(kinds[kind]),box('tw-seg',visual,raw),reset);
    const submit=main('save','保存到我的主题',()=>{
      if(check())save(valid,upgrading()?null:key,installed,panel,'local',autoContrast);
    });
    panel.append(form);
    if(!style){
      const toggle=id(checkbox(autoContrast,on=>{
        autoContrast=on;
        dirty=true;
        panel.querySelector('.tw-prompt')?.remove();
        check();
      }),'auto-contrast');
      const label='自动对比度保护';
      const line=row(panel,label,toggle);
      line.classList.add('tw-contrast');
      const help=id(note('关闭后按原色显示，仅提示对比度不足。'),'contrast-help');
      toggle.setAttribute('aria-label',label);
      toggle.setAttribute('aria-describedby',help.id);
      line.firstChild.append(help);
    }
    panel.append(submit);
    root.append(box('tw-split',panel,preview.node));
    responsive(root,top);
    const upgrading=()=>!initial.kind&&initial.schemaVersion===1&&valid.schemaVersion===2;
    function check(strokeOnly=false){
      // Other edits may have accumulated while a field was invalid.
      const reuseScene=strokeOnly&&!submit.disabled;
      panel.querySelector('.tw-prompt')?.remove();
      for(const el of form.querySelectorAll('[aria-invalid]'))el.removeAttribute('aria-invalid');
      try{
        const next=json?T.parse(source):T.validateFile(draft);
        if(initial.kind!==next.kind)throw Error('请保留当前作品类型「'+kinds[kind]+'」');
        if(initial.schemaVersion===2&&next.schemaVersion===1)throw Error('请保留完整外观的版本 2');
        valid=next;
        if(json)draft=structuredClone(next);
        submit.disabled=false;
        submit.textContent=upgrading()?'另存为整套主题':key?'保存修改':'保存'+kinds[kind];
        if(!json&&(style||valid.schemaVersion===2)){
          // Show inherited values when a dependent control changes, without writing overrides.
          const resolved=T.resolve(asLook(valid,other),{autoContrast});
          const speed=$('tw-speed');
          if(speed)speed.disabled=resolved.animation.transition==='none';
          for(const update of strokeUpdates)update(resolved);
          for(const group of T.groups)for(const [k,value] of Object.entries(resolved[group])){
            if(T.strokeKeys.has(k)||valid[group]?.[k]!==undefined)continue;
            const el=$('tw-'+(k==='panel'?'panelType':k));
            if(el&&el!==document.activeElement)el.value=value;
          }
        }
        preview.update(asLook(valid,other),autoContrast,reuseScene);
        message('',false);
        return true;
      }catch(e){
        submit.disabled=true;
        const fieldName=e.field==='components.panel'?'panelType':e.field?.split('.').at(-1);
        const input=json?$('tw-source'):$('tw-'+fieldName);
        input?.setAttribute('aria-invalid','true');
        message(e.message);
        return false;
      }
    }
    function editStrokes(){
      const obj=draft.components??={};
      // Pin both sides before changing or resetting a legacy combined preset.
      obj.borders??=T.combinedPreset(obj)?obj.dividers:'auto';
      return obj;
    }
    function change(group,k,v){
      dirty=true;
      const stroke=T.strokeKeys.has(k);
      const obj=stroke?editStrokes():group?(draft[group]??={}):draft;
      if(k==='borders'&&v===undefined&&obj.dividers)v='auto';
      if(v===undefined)delete obj[k];else obj[k]=v;
      if(stroke&&obj.borders==='auto'&&!obj.dividers)delete obj.borders;
      check(stroke);
    }
    function section(key,text){
      const fold=element('details',undefined,'tw-fold');
      fold.open=expanded.has(key);
      fold.append(element('summary',text));
      fold.ontoggle=()=>{if(fold.isConnected)fold.open?expanded.add(key):expanded.delete(key);};
      form.append(fold);return fold;
    }
    function field(parent,k,el,group,extra,reset){
      const fieldName=group==='components'&&k==='panel'?'panelType':k;
      id(el,fieldName);
      const name=labels[fieldName]||k;
      const label=element('label',name);label.htmlFor=el.id;
      const undo=button('↺',()=>{if(reset)reset();else change(group,k,undefined);render();$(el.id).focus({preventScroll:true});},'tw-revert');
      undo.title='还原'+name;undo.setAttribute('aria-label',undo.title);
      const line=box('tw-field',label,...(extra?[extra]:[]),el,undo);
      parent.append(line);
      return line;
    }
    function colorField(parent,k,group,fallback){
      const hex=element('input'),picker=element('input');
      picker.type='color';picker.setAttribute('aria-label','选择'+labels[k]);
      hex.value=draft[group]?.[k]??fallback??'';
      hex.spellcheck=false;
      if(!fallback)hex.placeholder='跟随配色';
      picker.value=isHexColor(hex.value)?hex.value:fallback||'#000000';
      hex.oninput=()=>{
        if(isHexColor(hex.value))picker.value=hex.value;
        change(group,k,!fallback&&!hex.value?undefined:hex.value);
      };
      picker.oninput=picker.onchange=()=>{
        const value=picker.value.toUpperCase();
        if(!form.contains(picker)||hex.value.toUpperCase()===value)return;
        hex.value=value;
        change(group,k,value);
      };
      field(parent,k,hex,group,picker);
      return {hex,picker};
    }
    function strokeFields(parent,key){
      const {color,opacity,levels}=T.strokes[key],name=labels[key];
      const group=box('tw-stroke');
      group.setAttribute('role','group');group.setAttribute('aria-label',name);
      const options={'':'风格默认',none:'无',subtle:'淡',regular:'标准',strong:'加强',custom:'自定义'};
      const mode=dropdown(options,'',v=>{
        const obj=editStrokes();
        if(v==='custom'){
          if(obj[key]==='none')obj[key]='regular';
          change('components',opacity,obj[opacity]??(Number(percent.value)||levels.regular));
        }else{
          if(v!=='none')delete obj[opacity];
          if(!v)delete obj[color];
          change('components',key,v||undefined);
        }
      });
      field(group,key,mode,'components',null,()=>{
        const obj=editStrokes();
        delete obj[color];delete obj[opacity];
        change('components',key,undefined);
      });
      const {hex,picker}=colorField(group,color,'components');
      const range=id(element('input'),opacity+'Range'),percent=element('input');
      range.type='range';percent.type='number';
      for(const el of [range,percent]){
        el.min=0;el.max=100;el.step=1;el.setAttribute('aria-label',name+'不透明度（百分比）');
      }
      range.oninput=()=>{percent.value=range.value;change('components',opacity,Number(range.value));};
      percent.oninput=()=>change('components',opacity,percent.value===''?'':Number(percent.value));
      const line=field(group,opacity,percent,'components',range);
      line.classList.add('tw-opacity');
      percent.after(element('span','%'));
      const undo=line.lastChild;
      undo.title='还原'+name+'不透明度';undo.setAttribute('aria-label',undo.title);
      strokeUpdates.push(resolved=>{
        const s=resolved.strokes[key],off=s.mode==='none';
        mode.value=!off&&draft.components?.[opacity]!==undefined?'custom':s.mode||'';
        if(!s.color){hex.value='';picker.value=resolved.panelInk.text;}
        for(const el of [picker,hex,range,percent])el.disabled=off;
        range.style.setProperty('--tw-sample',s.color??resolved.panelInk.text);
        range.value=s.opacity??levels.regular;
        range.setAttribute('aria-valuetext',s.opacity===undefined?'风格默认':s.opacity+'%');
        percent.placeholder='自动';
        if(percent!==document.activeElement)percent.value=s.opacity??'';
      });
      parent.append(group);
    }
    function render(){
      visual.setAttribute('aria-pressed',String(!json));raw.setAttribute('aria-pressed',String(json));
      const scroll=form.scrollTop;
      strokeUpdates.length=0;
      form.replaceChildren();
      if(json){
        const text=id(element('textarea'),'source');
        text.spellcheck=false;text.setAttribute('aria-label','主题 JSON');text.value=source;
        text.oninput=()=>{dirty=true;source=text.value;check();};
        form.append(text);check();return;
      }
      const name=id(element('input'),'name');
      name.value=draft.name;
      name.oninput=()=>change(null,'name',name.value);
      row(form,(style?'风格':palette?'配色':'主题')+'名称',name);
      if(!style)row(form,'基础配色',id(dropdown(themeOptions,draft.base,v=>{change(null,'base',v);render();$('tw-base').focus();}),'base'));
      const v2=draft.schemaVersion===2;
      if(v2||style)row(form,'基础风格',id(dropdown(styleNames,draft.style,v=>{change(null,'style',v);render();$('tw-style').focus();}),'style'));
      else if(!palette)form.append(action('upgrade','＋ 加入界面风格，另存为整套主题',()=>{
        draft.schemaVersion=2;change(null,'style',current().style);render();
      }));
      const defaults=T.resolve(T.builtin(draft.base||current().base,draft.style),{autoContrast:false});
      let colors;
      if(!style)for(const [i,k] of T.colorKeys.entries()){
        if(!v2&&!palette&&i>=8)break;
        if(i===0)colors=section('colors','基础颜色');
        if(i===5){
          colors=section('chart','图表与 K 线');
          colors.querySelector('summary').addEventListener('click',()=>{
            if(!colors.open)preview.show('desk');
          });
        }
        colorField(colors,k,'colors',defaults.colors[k]);
      }
      if(v2||style)for(const [key,heading,fields,view] of [
        ['strokes','边框与分隔线',['borders','dividers'],'watch'],
        ['layout','自选与浮窗',['watchlist','watchDensity','changeBadge','popover'],'watch'],
        ['components','工具栏与按钮',['toolbar','icons','button','buttonShape','priceLabel'],'tools'],
        ['dialogs','面板与弹窗',['panel','radius','shadow','dialogRadius','dialogSpacing','dialogShadow','dialogBlur'],'tools'],
        ['appearance','字体与间距',['density','textSize','weight','numbers'],'desk'],
        ['animation','切换动效',['transition','speed'],'tools']
      ]){
        const fold=section(key,heading);
        fold.querySelector('summary').addEventListener('click',()=>{
          if(!fold.open)preview.show(view);
        });
        for(const k of fields){
          if(key==='strokes'){strokeFields(fold,k);continue;}
          const group=T.groups.find(g=>Object.hasOwn(T.fields[g],k)),options=T.fields[group][k];
          const value=draft[group]?.[k]??defaults[group][k];
          if(options===null){
            const input=element('input');input.type='number';input.min=0;input.max=16;input.value=value;
            input.oninput=()=>change(group,k,input.value===''?'':Number(input.value));
            field(fold,k,input,group);
          }else{
            const values=Object.fromEntries(options.map(x=>[x,choices[x]]));
            if(k==='toolbar')Object.assign(values,{icons:'纯图标',compact:'紧凑排列'});
            if(k==='popover')Object.assign(values,{compact:'迷你行情',cards:'卡片行情',pro:'专业行情'});
            field(fold,k,dropdown(values,value,v=>change(group,k,v)),group);
          }
        }
      }
      form.scrollTop=scroll;check();
    }
    render();
  }
  const samples=[
    ['ALFA','远星科技','183.62','+2.41%'],['NOVA','新澜能源','76.08','−0.86%'],
    ['VECT','向量工业','208.43','+1.16%'],['LUMA','极光光学','98.70','+0.57%'],
    ['COVE','云湾制造','42.15','−1.27%'],['ORBI','星轨电子','316.80','+3.06%'],
    ['ELIO','晨光设计','79.32','−0.49%'],['MONO','山岭材料','138.20','+1.53%']
  ];
  function sampleRows(count){
    const list=box('tw-quotes');
    for(const [ticker,name,price,pct] of samples.slice(0,count)){
      const left=box('watch-left',box('watch-sym-line',element('b',ticker),element('span',name,'watch-cn')),element('span','演示市场','market-tag'));
      const right=box('right',element('span',price,'watch-price'),element('span',pct,'watch-change '+(pct.startsWith('+')?'positive':'negative')));
      const select=box('watch-select',left,right);
      select.setAttribute('aria-current',String(!list.children.length));
      list.append(box('watch-row',select));
    }
    return list;
  }
  function candles(v,{up,down},mini){
    const canvas=element('canvas'),c=v.colors;
    canvas.width=880;canvas.height=mini?300:560;
    const ctx=canvas.getContext('2d');
    ctx.scale(2,2);
    const h=canvas.height/2;
    const line=(x,y,x2,y2,color,w=1)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();
    };
    const y=n=>h*(.75-.008*n-.035*Math.sin(n*2.7)-.08*Math.sin(n*.4)-.065*Math.cos(n*.16));
    for(let x=0;x<440;x+=80)line(x,0,x,h,c.grid);
    for(let i=1;i<6;i++)line(0,h*i/6,440,h*i/6,c.grid);
    for(let i=1;i<=56;i++){
      const start=y(i-1),end=y(i),x=i*7,color=start>end?up:down;
      line(x,Math.min(start,end)-3-i%9,x,Math.max(start,end)+5+i%6,color);
      line(x,start,x,end+.5,color,4.6);
      const avg=n=>Array.from({length:7},(_,j)=>y(n-j)).reduce((a,b)=>a+b)/7;
      if(i>7)line(x-7,avg(i-1),x,avg(i),c.ma,1.5);
      if(!mini)line(x,h-6,x,h-6-(i%5+3)*2-Math.abs(start-end)*.5,color+'66',4.5);
    }
    if(!mini){
      line(399,0,399,h,c.axis);
      ctx.font='11px sans-serif';ctx.fillStyle=c.muted;
      for(let i=1;i<6;i++)ctx.fillText(String(190-3*i)+'.00',404,h*i/6+4);
      ctx.setLineDash([3,4]);line(270,0,270,h,c.crosshair);line(0,y(38),440,y(38),c.crosshair);
      ctx.fillStyle=c.crosshairLabel;ctx.fillRect(241,h-22,58,20);
      ctx.fillStyle=T.inkOn(c.crosshairLabel);ctx.fillText('10:30',256,h-8);
      line(0,y(56),440,y(56),up);
      const outline=v.components.priceLabel==='outline';
      ctx.fillStyle=outline?c.background:up;ctx.fillRect(392,y(56)-10,48,20);
      ctx.strokeStyle=up;ctx.setLineDash([]);ctx.strokeRect(392,y(56)-10,48,20);
      ctx.fillStyle=outline?c.text:T.inkOn(up);ctx.fillText('183.62',398,y(56)+4);
    }
    return canvas;
  }
  function scene(theme,view,{mini=false,autoContrast=true,palette}={}){
    const root=box('tw-scene'+(mini?' tw-mini':''));
    const v=T.paint(root,theme,{preview:true,autoContrast});
    const heading=(name,aux)=>box('tw-scope',title(name),note(aux));
    const previewPrice=box('tw-total',title('183.62'),element('span','+2.41%','tw-rise'));
    if(view==='desk'){
      const tool=element('span',v.components.toolbar==='labeled'?'▥  指标':'▥','tw-demo-btn');
      const head=heading('ALFA','1H   ·   MA 7');
      head.append(box('tw-spacer'),tool);
      const chart=box('tw-chart',head,candles(v,palette||previewPalettes(theme,v.colors).themed,mini));
      root.append(chart,box('tw-side',heading('自选','最新价'),sampleRows(mini?3:6)));
    }else if(view==='tools'){
      const bar=box('tw-demo-bar');
      for(const [icon,text] of [['main','指标'],['alerts','警报'],['practice','回放'],['all','布局'],['palette','主题']]){
        bar.append(box('tw-demo-tool',panelIcon(icon),element('span',text)));
      }
      const fields=box('tw-demo-body',heading('价格警报','ALFA'),
        box('tw-demo-line',note('触发条件'),title('价格上穿')),
        box('tw-demo-line',note('目标价格'),title('186.00')),
        box('tw-demo-line',note('通知方式'),title('应用内提醒')),
        box('tw-orders',element('span','取消','tw-demo-cancel'),element('span','创建警报','tw-demo-btn')));
      root.classList.add('tw-tools-preview');
      root.append(bar,box('tw-dialog-stage',candles(v,palette,false),box('tw-demo-mask'),fields));
    }else if(view==='watch'){
      root.append(box('tw-side tw-watch',heading('自选列表','涨跌幅'),sampleRows(mini?3:7)));
      if(!mini)root.append(box('tw-pop',heading('行情浮窗','●  演示'),previewPrice,sampleRows(6)));
    }else{
      root.append(box('tw-paper',heading('模拟交易','空白账户'),box('tw-balance',note('可用资金'),title('0.00'),note('持仓数量'),title('0')),
        heading('ALFA','限价委托'),previewPrice,box('pd-record',note('价格'),title('183.62'),note('数量'),title('0')),
        box('tw-orders',element('span','买入 +','tw-demo-btn tw-rise'),element('span','卖出 −','tw-demo-btn tw-fall')),
        note('仅用于外观预览 · 无法下单')));
    }
    return root;
  }
  // Use the same market direction and personal overrides as the live chart.
  // A theme can supply just one of the two colors.
  function previewPalettes(look,colors){
    const personal=candlePalette(view?.source,look.base,customCandles());
    const themed={up:look.colors.rise?colors.rise:personal.up,down:look.colors.fall?colors.fall:personal.down};
    return {personal,themed};
  }
  function viewer(autoContrast=true){
    let look,view='desk',follow=true,slow=true;
    const tabs=box('tw-seg'),host=box('tw-stage'),warning=box('tw-warning');
    const hint=note('合成数据 · 仅预览'),foot=box('tw-foot',hint);
    const node=box('tw-preview',tabs,host,foot,warning);
    const motionName=note('');
    const slowBtn=action('slow','慢放演示',()=>{slow=true;draw();});
    slowBtn.title='放慢 5 倍，放大滑动和缩放幅度，连续演示两次';
    const actual=action('actual','实际效果',()=>{slow=false;draw();});
    const replay=action('replay','重播',()=>draw());
    replay.prepend(panelIcon('backup'));
    const motion=box('tw-preview-controls tw-motion',motionName,box('tw-seg',slowBtn,actual),replay);
    const reduced=note('系统已开启「减少动态效果」');
    reduced.classList.add('tw-motion-reduced');
    const playback=box('tw-preview-controls',motion,reduced),off=note('动效已关闭');
    const mine=action('personal','个人设置',()=>{follow=false;draw();});
    const theme=action('themed','主题配色',()=>{follow=true;draw();});
    const compare=box('tw-seg',mine,theme);
    compare.setAttribute('role','group');compare.setAttribute('aria-label','预览 K 线涨跌色');
    const same=note('沿用个人设置');
    const legend=box('tw-candle-key',note('K 线'),element('i'),note('上涨'),element('i'),note('下跌'));
    const candlesBar=box('tw-preview-controls',legend,same);
    candlesBar.title='仅影响预览。要在主图使用主题涨跌色，请在图表外观中开启「K 线跟随主题」。';
    function draw(play=true){
      if(!look)return;
      const v=T.resolve(look,{autoContrast}),{transition,speed}=v.animation;
      const {personal,themed}=previewPalettes(look,v.colors);
      const palette=follow?themed:personal;
      const frame=scene(look,view,{autoContrast,palette});
      let controls;
      if(view==='tools'){
        controls=transition==='none'?off:playback;
        motionName.textContent=choices[transition]+' · '+choices[speed];
        slowBtn.setAttribute('aria-pressed',String(slow));
        actual.setAttribute('aria-pressed',String(!slow));
        if(play&&transition!=='none')frame.dataset.play=slow?'slow':'actual';
      }else if(view==='desk'){
        controls=candlesBar;
        const differs=['up','down'].some(k=>personal[k].toUpperCase()!==themed[k].toUpperCase());
        const modes=differs?compare:same;
        if(candlesBar.lastChild!==modes)candlesBar.lastChild.replaceWith(modes);
        mine.setAttribute('aria-pressed',String(!follow));
        theme.setAttribute('aria-pressed',String(follow));
        legend.querySelectorAll('i').forEach((dot,i)=>{
          dot.title=i?palette.down:palette.up;
          dot.style.backgroundColor=dot.title;
        });
      }
      if(foot.children[1]!==controls)foot.replaceChildren(hint,...(controls?[controls]:[]));
      host.replaceChildren(frame);
      warning.textContent=v.warnings.join('。').replace(/colors\.(\w+)/g,(_,key)=>labels[key]);
      for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.view===view));
    }
    for(const [key,text] of [['desk','工作台'],['watch','自选与浮窗'],['tools','工具与弹窗'],['paper','模拟交易']]){
      const tab=button(text,()=>{view=key;draw();});tab.dataset.view=key;tabs.append(tab);
    }
    return {node,show(key){view=key;draw();},update(theme,protect=autoContrast,strokeOnly=false){
      // Resetting one field also rebuilds the form. Keep the first playback alive.
      if(protect===autoContrast&&JSON.stringify(theme)===JSON.stringify(look))return;
      const motionChanged=look&&['transition','speed'].some(k=>theme.animation?.[k]!==look.animation?.[k]);
      const candlesChanged=look&&['rise','fall'].some(k=>theme.colors[k]!==look.colors[k]);
      if(motionChanged)view='tools';
      else if(candlesChanged){view='desk';follow=true;}
      look=theme;autoContrast=protect;
      // Reuse the scene while dragging. Rebuilding it would restart the popover transition.
      if(strokeOnly&&host.firstElementChild)T.paint(host.firstElementChild,look,{preview:true,autoContrast});
      else draw(motionChanged);
    }};
  }
  return {settings,choose,open:()=>enter('gallery'),get pending(){return pending;}};
})();
