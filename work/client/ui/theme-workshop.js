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
  const byId=key=>state().items.find(x=>x.id===key);
  const current=()=>state().active.look;
  const styleNames=Object.fromEntries(Object.entries(T.styles).map(([k,p])=>[k,p.title]));
  const group=theme=>theme.base==='light'?'浅色':'深色';
  const subtitle=t=>group(t)+' · '+(t.style?styleNames[t.style]:'仅配色');
  const makeId=()=> 't-'+Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(36)).join('-');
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
    const next=T.validBase(key)?T.select(state(),null,T.palette(current(),T.builtin(key))):T.apply(state(),key);
    return commit(next,after);
  }
  function settings(body){
    const style=id(dropdown(styleNames,current().style,key=>{
      commit(T.select(state(),state().active.id,T.restyle(current(),key)),()=>settingsPanel('chart'));
    }),'settings-style');
    row(body,'界面风格',style);
    const tools=box('tw-tools',main('open','主题工坊',()=>library(state().active.id?'mine':'builtins')));
    if(state().previous)tools.append(action('undo','撤销外观',()=>commit(T.undo(state()),()=>settingsPanel('chart'))));
    tools.append(action('reset','恢复默认',()=>{
      const base=T.defaultBase(current().base);
      commit(T.select(state(),null,T.builtin(base)),()=>settingsPanel('chart'));
    }));
    body.append(tools);
    row(body,'K 线跟随主题',id(checkbox(workspace.appearance.followThemeCandles===true,on=>{
      commit(state(),()=>settingsPanel('chart'),on);
    }),'follow'));
  }
  function page(heading,back){
    const body=openPanel('界面主题',true);
    const root=box('tw-root'),top=box('tw-top');
    const prev=action('back','‹  '+heading,back,'tw-back');
    prev.dataset.initialFocus='';
    const status=id(box('tw-status'),'status');
    status.setAttribute('role','status');
    top.append(prev);
    root.append(top,status);body.append(root);
    return {root,top,status};
  }
  const presets=()=>Object.keys(themeOptions).map(base=>({...T.builtin(base),name:themeOptions[base]}));
  // A bounded, read-only snapshot. Browsing the catalog never installs anything.
  async function gallery(root){
    const grid=box('tw-grid tw-gallery');
    grid.setAttribute('aria-busy','true');
    const hint=box('tw-sharing',panelIcon('palette'),box('tw-stack',title('分享你的设计'),
      note('在「我的主题」中导出投稿文件。主题仓库开放后即可提交，文件只包含外观配置。')),
      button('我的主题',()=>library('mine')));
    root.append(grid,hint);
    try{
      const text=await nativeWorkspace({action:'theme_catalog'});
      if(!root.isConnected||!$('panel').open)return;
      const entries=T.catalog(text);
      const installed=new Map(state().items.map(item=>[T.exportText(item.theme),item.id]));
      for(const {theme} of entries){
        const key=installed.get(T.exportText(theme));
        const tile=button('',()=>detail(theme,key,key?'mine':'gallery','gallery'),'tw-tile');
        const swatches=box('tw-swatches');
        const colors=T.resolve(theme).colors;
        for(const field of ['background','panel','accent','rise','fall']){
          const dot=element('i');dot.style.backgroundColor=colors[field];swatches.append(dot);
        }
        const caption=box('tw-caption',box('tw-stack',title(theme.name),note(subtitle(theme))),swatches);
        const status=key?(key===state().active.id?'当前配色':'已安装'):'预览与安装';
        tile.append(scene(theme,'desk',false,true),caption,
          box('tw-specs',note(theme.schemaVersion===1?'配色主题':'完整外观'),element('span',status+'  ›','tw-tag')));
        grid.append(tile);
      }
      if(!entries.length)grid.append(box('tw-empty',title('暂无可用主题')));
    }catch{
      if(root.isConnected)grid.replaceChildren(box('tw-empty',title('主题目录暂不可用'),
        note('可以继续使用内置主题和已安装的作品。'),button('重试',()=>library('gallery'))));
    }finally{grid.removeAttribute('aria-busy');}
  }
  function library(tab='builtins'){
    const mine=tab==='mine';
    const {root,top}=page('图表外观',()=>settingsPanel('chart'));
    root.classList.add('tw-library');
    const tabs=box('tw-seg');
    for(const [key,label] of [['builtins','内置'],['mine','我的主题'],['gallery','主题工坊']]){
      const b=action(key,label,()=>library(key));b.setAttribute('aria-pressed',String(key===tab));tabs.append(b);
    }
    top.append(tabs,box('tw-spacer'),action('import','导入主题',async()=>{
      try{
        const text=await nativeWorkspace({action:'import_theme'});
        if(text===false||!root.isConnected||!$('panel').open)return;
        detail(T.parse(text),null,'import',tab);
      }catch(e){message(e.field?e.message:'请选择有效的 .klync-theme.json 文件（UTF-8，最多 16 KiB）');}
    }),main('new','＋ 新建主题',()=>edit({...current(),name:unique('未命名主题')},null,()=>library(tab))));
    if(tab==='gallery'){gallery(root);return;}
    const grid=box('tw-grid');
    root.append(grid);
    const list=mine?state().items:presets().map(theme=>({theme,id:null}));
    if(!list.length)grid.append(box('tw-empty',title('还没有保存的主题'),note('从内置配色开始创作，或导入本地主题文件。')));
    for(const {theme,id:key} of list){
      const active=key?state().active.id===key:!state().active.id&&theme.base===current().base;
      const card=button('',()=>detail(theme,key,mine?'mine':'builtins',tab),'tw-tile');
      const thumb=scene(theme,'desk',false,true);
      card.append(thumb,box('tw-caption',box('tw-stack',title(theme.name),note(subtitle(theme))),
        active?element('span','当前配色','tw-tag'):note('预览  ›')));
      grid.append(card);
    }
    if(!mine){
      const looks=box('tw-looks');
      root.append(box('tw-section',title('界面风格'),note('以当前配色预览')),looks);
      for(const [key,label] of Object.entries(styleNames)){
        const look=T.restyle(current(),key);
        const tile=button('',()=>detail(look,state().active.id,'style',tab),'tw-tile');
        tile.append(scene(look,'watch',false,true),box('tw-caption',title(label),key===current().style?element('span','使用中','tw-tag'):note('›')));
        looks.append(tile);
      }
    }
  }
  function unique(name){
    let value=name;
    for(let n=1;state().items.some(x=>x.theme.name===value);n++){
      const suffix=' 副本'+(n===1?'':' '+n);
      value=[...name].slice(0,32-suffix.length).join('')+suffix;
    }
    return value;
  }
  function save(theme,key,after,container){
    const existing=byId(key);
    const duplicate=state().items.find(x=>x.id!==key&&x.theme.name===theme.name);
    const write=(t,k)=>{
      const savedId=k||makeId();
      return commit(T.install(state(),t,savedId,!!k),()=>after(t,savedId));
    };
    if(!duplicate||existing?.theme.name===theme.name)return write(theme,key);
    const copy={...theme,name:unique(theme.name)};
    const controls=box('tw-controls',main('copy-save','另存副本',()=>write(copy,null)));
    if(!(duplicate.theme.schemaVersion===1&&theme.schemaVersion===2)){
      controls.prepend(action('replace','确认替换原主题',()=>write(theme,duplicate.id),'danger'));
    }
    const prompt=box('tw-prompt',title('已有同名主题'),note('建议另存为「'+copy.name+'」。替换只更新主题库，当前工作台将保留原样。'),controls);
    controls.prepend(button('取消',()=>prompt.remove()));
    container.querySelector('.tw-prompt')?.remove();
    container.append(prompt);$('tw-copy-save').focus();
  }
  function installed(theme,key){
    detail(theme,key,'mine','mine');
    message('已保存到我的主题。选择应用范围后，再更新工作台。',false);
  }
  function detail(theme,key,source,tab){
    const importing=source==='import',fromGallery=source==='gallery',mine=source==='mine',style=source==='style';
    const {root,top}=page(tab==='gallery'?'主题工坊':'主题库',()=>library(tab));
    const panel=box('tw-inspector'),preview=viewer();
    root.append(box('tw-split',panel,preview.node));
    responsive(root,top);
    const label=style?styleNames[theme.style]:theme.name;
    panel.append(box('tw-stack',element('h2',label),note(style?'沿用当前配色':subtitle(theme)+' · v'+theme.schemaVersion)));
    const back=()=>detail(theme,key,source,tab);
    const clone=()=>edit({...theme,name:unique(theme.name)},null,back);
    const manage=box('tw-controls');
    if(mine)manage.append(action('edit','编辑与改名',()=>edit(theme,key,back)));
    manage.append(action('duplicate',mine?'复制':'复制并编辑',clone));
    if(!style)manage.append(action('export',mine?'导出投稿文件':'导出',async()=>{
      try{
        if(await nativeWorkspace({action:'export_theme',text:T.exportText(theme)}))message('主题已导出',false);
      }catch{message('导出失败，请确认文件后缀为 .klync-theme.json 并检查写入权限。');}
    }));
    if(mine)manage.append(action('delete','删除',()=>{
      const active=state().active.id===key,base=T.defaultBase(current().base);
      const prompt=box('tw-prompt',title('删除「'+theme.name+'」？'),
        note(active?'正在使用此主题。删除后将恢复经典风格和'+themeOptions[base]+'。':'此操作无法撤销。'),
        box('tw-controls',button('取消',()=>prompt.remove()),action('confirm-delete','确认删除',()=>commit(T.remove(state(),key),()=>library('mine')),'danger')));
      panel.querySelector('.tw-prompt')?.remove();panel.append(prompt);prompt.querySelector('button').focus();
    },'danger'));
    panel.append(manage);
    if(importing||fromGallery){
      panel.append(note(fromGallery?'安装后可以在「我的主题」中编辑或应用。当前工作台的外观会保留。':'这是本地预览。保存不会更改工作台，之后可以选择应用范围。'),
        main('save',fromGallery?'安装到我的主题':'保存到我的主题',()=>save(theme,null,installed,panel)));
      preview.update(theme);
      return;
    }
    let full=style;
    const modes=box('tw-modes');
    const render=()=>{
      modes.replaceChildren();
      const option=(on,key,label,hint)=>{
        const opt=action(key,'',()=>{full=on;render();$(opt.id).focus();},'tw-mode');
        opt.setAttribute('aria-pressed',String(on===full));
        opt.append(title(label),note(hint));modes.append(opt);
      };
      if(!style)option(false,'palette','仅应用配色','保留当前「'+styleNames[current().style]+'」风格、排版、组件和动效。');
      if(theme.schemaVersion===2)option(true,'full',style?'应用界面风格':'应用完整外观',
        (style?'使用当前配色，':'同时更换配色，')+'采用「'+styleNames[theme.style]+'」风格的排版、组件和动效。');
      preview.update(full?theme:T.palette(current(),theme));
    };
    panel.append(modes,note('保留市场涨跌方向、持仓盈亏规则和个人指标设置。K 线是否跟随主题由图表外观设置决定。'),
      main('apply','应用到工作台',()=>{
        const next=T.select(state(),key,full?theme:T.palette(current(),theme));
        commit(next,()=>{
          closePanel();
          notify('已应用'+(style?'风格':'主题')+'「'+label+'」',()=>{if(state()===next)commit(T.undo(next));});
        });
      }));
    render();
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
  function edit(original,key,back){
    const initial=T.validate(original);
    let draft=structuredClone(initial),valid=initial,json=false,source=T.exportText(initial),dirty=false;
    const expanded=new Set(['colors']);
    const {root,top}=page('返回',()=>{
      if(!dirty)return back();
      const prompt=box('tw-prompt',title('要放弃未保存的改动吗？'),
        box('tw-controls',button('继续编辑',()=>prompt.remove()),button('放弃改动',back,'danger')));
      panel.querySelector('.tw-prompt')?.remove();panel.append(prompt);prompt.querySelector('button').focus();
    });
    const preview=viewer(),panel=box('tw-inspector tw-editor'),form=box('tw-form');
    const switchMode=on=>{
      if(on===json||!check())return;
      json=on;
      if(on)source=T.exportText(valid);
      render();
    };
    const visual=action('visual','可视化',()=>switchMode(false));
    const raw=action('json','JSON',()=>switchMode(true));
    const reset=action('restore','全部还原',()=>{
      draft=structuredClone(initial);source=T.exportText(initial);dirty=false;render();
    });
    top.append(box('tw-seg',visual,raw),reset);
    const submit=main('save','保存到我的主题',()=>{
      if(check())save(valid,upgrading()?null:key,installed,panel);
    });
    panel.append(form,submit);
    root.append(box('tw-split',panel,preview.node));
    responsive(root,top);
    const upgrading=()=>initial.schemaVersion===1&&valid.schemaVersion===2;
    function check(){
      panel.querySelector('.tw-prompt')?.remove();
      for(const el of form.querySelectorAll('[aria-invalid]'))el.removeAttribute('aria-invalid');
      try{
        const next=json?T.parse(source):T.validate(draft);
        if(initial.schemaVersion===2&&next.schemaVersion===1)throw Error('请保留完整外观的版本 2');
        valid=next;
        if(json)draft=structuredClone(next);
        submit.disabled=false;
        submit.textContent=upgrading()?'另存新版到我的主题':key?'保存修改':'保存到我的主题';
        if(!json&&valid.schemaVersion===2){
          // Show inherited values when a dependent control changes, without writing overrides.
          const resolved=T.resolve(valid);
          for(const group of T.groups)for(const [k,value] of Object.entries(resolved[group])){
            if(valid[group]?.[k]!==undefined)continue;
            const el=$('tw-'+(k==='panel'?'panelType':k));
            if(el&&el!==document.activeElement)el.value=value;
          }
        }
        preview.update(valid);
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
    function change(group,k,v){
      dirty=true;
      const obj=group?(draft[group]??={}):draft;
      if(v===undefined)delete obj[k];else obj[k]=v;
      check();
    }
    function section(key,text){
      const fold=element('details',undefined,'tw-fold');
      fold.open=expanded.has(key);
      fold.append(element('summary',text));
      fold.ontoggle=()=>{if(fold.isConnected)fold.open?expanded.add(key):expanded.delete(key);};
      form.append(fold);return fold;
    }
    function field(parent,k,el,group,extra){
      const fieldName=group==='components'&&k==='panel'?'panelType':k;
      id(el,fieldName);
      const name=labels[fieldName]||k;
      const label=element('label',name);label.htmlFor=el.id;
      const undo=button('↺',()=>{change(group,k,undefined);render();$(el.id).focus({preventScroll:true});},'tw-revert');
      undo.title='还原'+name;undo.setAttribute('aria-label',undo.title);
      parent.append(box('tw-field',label,...(extra?[extra]:[]),el,undo));
    }
    function render(){
      visual.setAttribute('aria-pressed',String(!json));raw.setAttribute('aria-pressed',String(json));
      const scroll=form.scrollTop;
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
      row(form,'主题名称',name);
      row(form,'基础配色',id(dropdown(themeOptions,draft.base,v=>{change(null,'base',v);render();$('tw-base').focus();}),'base'));
      const v2=draft.schemaVersion===2;
      if(v2)row(form,'界面风格',id(dropdown(styleNames,draft.style,v=>{change(null,'style',v);render();$('tw-style').focus();}),'style'));
      else form.append(action('upgrade','＋ 添加界面风格，另存为 v2',()=>{
        draft.schemaVersion=2;change(null,'style',current().style);render();
      }));
      const defaults=T.resolve(T.builtin(draft.base,draft.style));
      let colors=section('colors','基础颜色');
      for(const [i,k] of T.colorKeys.entries()){
        if(!v2&&i>=8)break;
        if(i===5)colors=section('chart','图表与 K 线');
        const hex=element('input'),picker=element('input');
        picker.type='color';picker.setAttribute('aria-label','选择'+labels[k]);
        hex.value=draft.colors[k]??defaults.colors[k];
        hex.spellcheck=false;
        picker.value=isHexColor(hex.value)?hex.value:defaults.colors[k];
        hex.oninput=()=>{if(isHexColor(hex.value))picker.value=hex.value;change('colors',k,hex.value);};
        picker.oninput=()=>{hex.value=picker.value.toUpperCase();hex.oninput();};
        field(colors,k,hex,'colors',picker);
      }
      if(v2)for(const [key,heading,fields,view] of [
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
  function candles(v,follow,mini){
    const canvas=element('canvas'),c=v.colors;
    canvas.width=880;canvas.height=mini?300:560;
    const ctx=canvas.getContext('2d');
    ctx.scale(2,2);
    const h=canvas.height/2;
    const line=(x,y,x2,y2,color,w=1)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();
    };
    const up=follow?c.rise:T.bases[v.base][6],down=follow?c.fall:T.bases[v.base][7];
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
  function scene(theme,view,follow,mini=false){
    const root=box('tw-scene'+(mini?' tw-mini':''));
    const v=T.paint(root,theme,true);
    const heading=(name,aux)=>box('tw-scope',title(name),note(aux));
    const previewPrice=box('tw-total',title('183.62'),element('span','+2.41%','tw-rise'));
    if(view==='desk'){
      const tool=element('span',v.components.toolbar==='labeled'?'▥  指标':'▥','tw-demo-btn');
      const head=heading('ALFA','1H   ·   MA 7');
      head.append(box('tw-spacer'),tool);
      const chart=box('tw-chart',head,candles(v,follow,mini));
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
      root.append(bar,box('tw-dialog-stage',candles(v,follow,false),box('tw-demo-mask'),fields));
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
  function viewer(){
    let look,view='desk',follow=false;
    const tabs=box('tw-seg'),host=box('tw-stage'),warning=box('tw-warning');
    const check=checkbox(false,on=>{follow=on;draw();});
    const label=element('label','演示主题 K 线');label.prepend(check);
    const node=box('tw-preview',tabs,host,box('tw-foot',note('合成数据 · 仅预览'),label),warning);
    function draw(){
      if(!look)return;
      host.replaceChildren(scene(look,view,follow));
      warning.textContent=T.resolve(look).warnings.join('。');
      for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.view===view));
    }
    for(const [key,text] of [['desk','工作台'],['watch','自选与浮窗'],['tools','工具与弹窗'],['paper','模拟交易']]){
      const tab=button(text,()=>{view=key;draw();});tab.dataset.view=key;tabs.append(tab);
    }
    return {node,show(key){view=key;draw();},update(theme){look=theme;draw();}};
  }
  return {settings,choose,open:()=>library('gallery'),get pending(){return pending;}};
})();
