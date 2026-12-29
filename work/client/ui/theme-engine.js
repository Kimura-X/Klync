// Pure theme protocol and state operations shared by both desktops. No workspace or host access.
'use strict';
globalThis.KlyncThemes=(()=>{
  const bases={
    light:['#FFFFFF','#F8FAFD','#0F172A','#64748B','#2563EB','#EEF2F7','#059669','#E11D48','#DDE5EF','#2563EB','#0F172A','#FF9600'],
    black:['#0D1016','#000000','#EBEFF5','#9DA4B2','#F1F5F9','#181C26','#089981','#F23645','#1E222C','#D1D4DC','#262A34','#FF9600'],
    dark:['#0B0F17','#0E131E','#EDF2F7','#9AA7BD','#38BDF8','#182030','#10D98E','#FF4D6A','#1E293B','#38BDF8','#1A2334','#FF9600'],
    nord:['#1B2230','#151B26','#ECEFF4','#AEB9CD','#7DD3FC','#242E40','#34D399','#FB7185','#2D394F','#7DD3FC','#253145','#FF9600']
  };
  const colorKeys=['background','panel','text','muted','accent','grid','rise','fall','axis','crosshair','crosshairLabel','ma'];
  const fields={
    appearance:{radius:null,density:['compact','regular','relaxed'],shadow:['none','soft','raised'],numbers:['tabular','monospace'],textSize:['small','regular','large'],weight:['regular','medium'],
      watchDensity:['compact','regular','relaxed'],dialogRadius:null,dialogSpacing:['compact','regular','relaxed'],
      dialogShadow:['none','soft','raised'],dialogBlur:['none','soft','strong']},
    components:{watchlist:['table','list','cards'],popover:['compact','standard','pro','cards'],panel:['flat','card','translucent','glass'],button:['filled','outline','ghost'],buttonShape:['square','rounded','pill'],toolbar:['icons','labeled','compact'],icons:['outline','solid'],priceLabel:['solid','outline'],changeBadge:['pill','plain','outline']},
    animation:{transition:['none','fade','slide','zoom'],speed:['normal','fast']}
  };
  const groups=Object.keys(fields);
  function preset(title,appearance,components,animation){
    const pairs=(group,values)=>Object.fromEntries(values.map((value,i)=>[Object.keys(fields[group])[i],value]));
    return {title,appearance:pairs('appearance',appearance),components:pairs('components',components),animation:pairs('animation',animation)};
  }
  const styles={
    classic:preset('经典',[7,'regular','soft','tabular','regular','regular'],['list','standard','flat','filled','rounded','icons','outline','solid'],['fade','normal']),
    minimal:preset('极简',[6,'relaxed','none','tabular','regular','regular'],['list','compact','flat','ghost','rounded','icons','outline','outline'],['fade','fast']),
    terminal:preset('专业终端',[2,'compact','none','monospace','small','medium'],['table','pro','flat','outline','square','icons','outline','solid'],['none','fast']),
    glass:preset('玻璃',[12,'regular','raised','tabular','regular','regular'],['list','standard','glass','ghost','pill','icons','outline','outline'],['zoom','normal']),
    card:preset('卡片',[12,'relaxed','soft','tabular','regular','medium'],['cards','standard','card','filled','rounded','labeled','solid','solid'],['slide','normal'])
  };
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const validBase=v=>typeof v==='string'&&own(bases,v);
  const defaultBase=base=>base==='light'?'light':'black';
  const bytes=s=>new Blob([s]).size;
  const maxBytes=16*1024;
  function fail(field,why){
    const e=new Error(field+' · '+why);e.field=field;throw e;
  }
  function object(value,keys,path){
    if(!value||typeof value!=='object'||Array.isArray(value))fail(path,'需要 JSON 对象');
    for(const k of Object.keys(value))if(!keys.includes(k))fail(path+'.'+k.slice(0,48),'不支持这个字段');
  }
  function checkName(name){
    if(typeof name!=='string'||name.length>maxBytes||bytes(name)>maxBytes||!name.trim()||[...name.trim()].length>32)fail('name','请输入 1–32 个字符');
    if(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(name)||/^\.+$/.test(name.trim()))
      fail('name','请去掉路径、控制字符或特殊符号');
    return name.trim();
  }
  function validate(raw){
    const v=raw?.schemaVersion;
    if(v!==1&&v!==2)fail('schemaVersion','仅支持版本 1 或 2');
    object(raw,['schemaVersion','name','base','colors',...(v===2?['style',...groups]:[])],'主题');
    const name=checkName(raw.name);
    if(raw.name.length>64&&bytes(JSON.stringify(raw))>maxBytes)fail('文件','主题文件最多 16 KiB');
    if(!validBase(raw.base))fail('base','请选择 light、black、dark 或 nord');
    const out={schemaVersion:v,name,base:raw.base,colors:{}};
    object(raw.colors,v===1?colorKeys.slice(0,8):colorKeys,'colors');
    for(const [k,value] of Object.entries(raw.colors)){
      if(typeof value!=='string'||!/^#[\da-f]{6}$/i.test(value))fail('colors.'+k,'颜色必须为 #RRGGBB');
      out.colors[k]=value.toUpperCase();
    }
    if(v===2){
      if(typeof raw.style!=='string'||!own(styles,raw.style))fail('style','请选择内置界面风格');
      out.style=raw.style;
      for(const group of groups){
        if(!own(raw,group))continue;
        object(raw[group],Object.keys(fields[group]),group);
        out[group]={};
        for(const [k,val] of Object.entries(raw[group])){
          const choices=fields[group][k];
          if(choices===null){
            if(!Number.isInteger(val)||val<0||val>16)fail(group+'.'+k,'圆角须为 0–16 的整数');
          }else if(!choices.includes(val))fail(group+'.'+k,'可选 '+choices.join(' / '));
          out[group][k]=val;
        }
      }
    }
    return out;
  }
  function parse(text){
    if(typeof text!=='string'||text.length>maxBytes||bytes(text)>maxBytes)fail('文件','主题文件最多 16 KiB');
    text=text.replace(/^\uFEFF/,'');
    let raw;
    try{raw=JSON.parse(text);}catch{fail('JSON','格式无效，请检查引号、逗号和括号');}
    // JSON.parse accepts duplicate properties. Check their decoded names before using its result.
    const stack=[];
    for(const [token] of text.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}[\]]/g)){
      if(token==='{'||token==='['){
        if(stack.length>=2)fail('JSON','嵌套层级超出限制');
        stack.push(new Set());
      }else if(token==='}'||token===']')stack.pop();
      else if(token.endsWith(':')){
        const key=JSON.parse(token.slice(0,-1)),seen=stack.at(-1);
        if(seen.has(key))fail(key.slice(0,48),'字段重复');
        seen.add(key);
      }
    }
    return validate(raw);
  }
  // Catalog entries retain the original bytes as strings. Every file still passes parse(),
  // including duplicate-key and size checks. IDs are never paths or URLs.
  function catalog(text){
    if(typeof text!=='string'||text.length>524288||bytes(text)>524288)fail('目录','主题目录过大');
    let rows;
    try{rows=JSON.parse(text);}catch{fail('目录','无法读取主题目录');}
    if(!Array.isArray(rows)||rows.length>64)fail('目录','最多 64 个主题');
    const seen=new Set();
    return rows.map(row=>{
      if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||
          !/^[a-z0-9][a-z0-9-]{0,47}$/.test(row[0])||seen.has(row[0]))fail('目录','无效或重复的作品编号');
      seen.add(row[0]);
      return {id:row[0],theme:parse(row[1])};
    });
  }
  function exportText(theme){return JSON.stringify(validate(theme),null,2)+'\n';}
  const builtin=(base,style='classic')=>validate({schemaVersion:2,name:'内置',base,style,colors:{}});
  const fallback=base=>({id:null,look:builtin(base)});
  const validId=id=>typeof id==='string'&&/^t-[a-z0-9-]{1,64}$/.test(id);
  function restore(raw,base){
    if(!validBase(base))base='nord';
    const items=[],ids=new Set();
    if(Array.isArray(raw?.items)){
      for(const entry of raw.items){
        if(!validId(entry?.id)||ids.has(entry.id))continue;
        try{
          const theme=validate(entry.theme);
          items.push({id:entry.id,theme});ids.add(entry.id);
        }catch{} // A broken entry cannot prevent the rest of the workspace from opening.
      }
    }
    const read=selection=>{
      if(selection&&(selection.id===null||ids.has(selection.id))){
        try{
          const look=validate(selection.look);
          if(look.schemaVersion===2)return {id:selection.id,look};
        }catch{}
      }
      return null;
    };
    const active=read(raw?.active)||fallback(raw?.active?defaultBase(base):base);
    return {items,active,previous:read(raw?.previous)};
  }
  function install(state,theme,id,replace=false){
    if(!validId(id))fail('id','无效主题编号');
    const clean=validate(theme),found=state.items.find(x=>x.id===id);
    if(!!found!==replace)fail('id','主题库已变化，请重新选择');
    if(found&&found.theme.schemaVersion===1&&clean.schemaVersion===2)fail('style','请将完整外观另存为新版');
    const item={id,theme:clean};
    return {...state,items:found?state.items.map(x=>x===found?item:x):[...state.items,item]};
  }
  function palette(look,theme){
    const {base,colors,name}=validate(theme);
    return validate({...look,base,colors,name});
  }
  function select(state,id,look){
    return {...state,active:{id,look:validate(look)},previous:state.active};
  }
  function apply(state,id,full=false){
    const theme=state.items.find(x=>x.id===id)?.theme;
    if(!theme)fail('id','主题已不存在');
    if(full&&theme.schemaVersion!==2)fail('style','此主题只含配色');
    return select(state,id,full?theme:palette(state.active.look,theme));
  }
  function remove(state,id){
    if(!state.items.some(item=>item.id===id))fail('id','只能删除我的主题');
    const active=state.active.id===id?fallback(defaultBase(state.active.look.base)):state.active;
    return {items:state.items.filter(x=>x.id!==id),active,previous:state.previous?.id===id?null:state.previous};
  }
  function undo(state){
    return state.previous?{...state,active:state.previous,previous:null}:state;
  }
  function restyle(look,style){
    const {name,base,colors}=look;
    return validate({schemaVersion:2,name,base,colors,style});
  }
  function rgb(hex){return hex.slice(1).match(/../g).map(x=>parseInt(x,16));}
  function lightness(hex){
    const a=rgb(hex).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return .2126*a[0]+.7152*a[1]+.0722*a[2];
  }
  function contrast(a,b){
    const x=lightness(a),y=lightness(b);
    return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
  }
  const inkOn=bg=>contrast(bg,'#FFFFFF')>contrast(bg,'#000000')?'#FFFFFF':'#000000';
  function blend(a,b,t){
    const to=rgb(b);
    return '#'+rgb(a).map((v,i)=>Math.round(v+(to[i]-v)*t).toString(16).padStart(2,'0')).join('');
  }
  function resolve(raw){
    const theme=validate(raw),style=theme.style||'classic',chosen=styles[style];
    const result={style,base:theme.base,warnings:[]};
    for(const group of groups)result[group]={...chosen[group],...theme[group]};
    const a=result.appearance,b=result.components;
    a.watchDensity??=a.density;
    a.dialogRadius??=a.radius;
    a.dialogSpacing??=a.density;
    a.dialogShadow??=a.shadow;
    a.dialogBlur??=b.panel==='glass'?'strong':'soft';
    b.changeBadge??=style==='minimal'||b.watchlist==='table'?'plain':'pill';
    const c=result.colors=Object.fromEntries(colorKeys.map((k,i)=>[k,theme.colors[k]||bases[theme.base][i]]));
    const warn=(k,b)=>result.warnings.push('colors.'+k+' 与 '+b+' 对比度低，已使用安全显示色');
    const {background:bg}=c;
    if(contrast(c.text,bg)<4.5){warn('text','background');c.text=inkOn(bg);}
    if(contrast(c.text,c.panel)<4.5){warn('panel','text');c.panel=bg;}
    for(const key of ['muted','accent','rise','fall','crosshair','ma']){
      const min=key==='crosshair'?1.6:3;
      for(const field of ['background','panel']){
        if(contrast(c[key],c[field])>=min)continue;
        if(theme.colors[key]||theme.colors[field])warn(key,field);
        for(let i=1;i<=10;i++){
          const next=blend(c[key],c.text,i/10);
          if(contrast(next,c[field])>=min){c[key]=next;break;}
        }
      }
    }
    if((theme.colors.rise||theme.colors.fall)&&contrast(c.rise,c.fall)<1.1&&
        rgb(c.rise).every((x,i)=>Math.abs(x-rgb(c.fall)[i])<35)){
      result.warnings.push('colors.rise 和 colors.fall 难以区分，请调整涨跌色');
    }
    return result;
  }
  return {bases,colorKeys,fields,styles,groups,validBase,defaultBase,parse,validate,checkName,catalog,exportText,builtin,restore,install,
    palette,select,apply,remove,undo,restyle,resolve,blend,inkOn,contrast};
})();

// Only validated presets, lengths and generated colors reach the shared surfaces.
(()=>{
  const T=globalThis.KlyncThemes,painted=new WeakMap();
  T.priceText=design=>design?.components.priceLabel==='outline'
    ?{color:design.colors.text,backgroundColor:design.colors.background,borderSize:1,borderColor:design.colors.accent}
    :{color:'#fff',backgroundColor:null,borderSize:0,borderColor:'transparent'};
  T.paint=(root,look,preview=false)=>{
    const key=JSON.stringify(look),old=painted.get(root);
    if(old?.key===key)return old.value;
    const value=T.resolve(look),{colors:c,appearance:a,components:b,animation:m}=value;
    const vars={},tokens=[];
    if(preview||Object.keys(look.colors).length){
      const mix=(color,amount)=>T.blend(c.panel,color,amount);
      const surface=mix(c.text,.045),hover=mix(c.text,.09),tint=mix(c.accent,.13);
      Object.assign(vars,{
        bg:c.background,panel:c.panel,ink:c.text,muted:c.muted,accent:c.accent,'accent-2':c.accent,
        'accent-hover':mix(c.accent,.86),'ink-secondary':mix(c.text,.78),'ink-2':mix(c.text,.78),border:mix(c.text,.14),'tw-grid':c.grid,
        hair:mix(c.text,.08),surface,'surface-hover':hover,elevated:c.panel,'surface-hi':hover,
        gutter:mix(c.text,.12),tint,'accent-soft':tint,'tw-on-accent':T.inkOn(c.accent),
        'card-bg':surface,'card-hover':hover,'menu-bg':c.panel,'seg-bg':surface,'seg-on':hover,
        'border-hi':mix(c.text,.25),hover,info:c.accent
      });
      tokens.push('palette');
      // Use the base's semantic red/green, never repurpose candle directions for actions.
      for(const [k,i] of [['up',6],['down',7],['warn',11]]){
        const original=T.bases[look.base][i];
        let color=original;
        for(let n=1;n<=10&&Math.min(T.contrast(color,c.panel),T.contrast(color,c.background))<3;n++)
          color=T.blend(original,c.text,n/10);
        if(k!=='warn')vars[k==='up'?'tw-on-buy':'tw-on-sell']=T.inkOn(color);
        vars[k]=color;vars[k+'-bg']=vars[k+'-soft']=mix(color,.12);
      }
    }
    if(preview||value.style!=='classic'||T.groups.some(k=>Object.keys(look[k]||{}).length)){
      tokens.push('designed','style-'+value.style);
      for(const group of T.groups)for(const [k,v] of Object.entries(value[group]))tokens.push(k+'-'+v);
      vars['tw-radius']=a.radius+'px';
      vars['tw-btn']=b.buttonShape==='pill'?'99px':b.buttonShape==='square'?'2px':a.radius+'px';
      const padding={compact:'4px',regular:'8px',relaxed:'12px'};
      vars['tw-pad']=padding[a.density];
      vars['tw-watch-pad']=padding[a.watchDensity];
      vars['tw-dialog-pad']=padding[a.dialogSpacing];
      vars['tw-dialog-radius']=a.dialogRadius+'px';
      vars['tw-dialog-blur']=({none:'0px',soft:'4px',strong:'10px'})[a.dialogBlur];
      vars['tw-size']=({small:12,regular:13,large:14})[a.textSize]+'px';
      vars['tw-weight']=a.weight==='medium'?'550':'400';
      vars['tw-speed']=m.speed==='fast'?'105ms':'175ms';
      const shadows={none:'none',soft:'0 3px 14px #00000016',raised:'0 12px 32px #00000030, inset 0 1px 0 #ffffff1a'};
      vars['tw-shadow']=shadows[a.shadow];
      vars['tw-dialog-shadow']=shadows[a.dialogShadow];
    }
    for(const name of old?.names||[])if(!(name in vars))root.style.removeProperty('--'+name);
    for(const [name,val] of Object.entries(vars))root.style.setProperty('--'+name,val);
    if(tokens.length)root.dataset.design=tokens.join(' ');
    else root.removeAttribute('data-design');
    painted.set(root,{key,names:Object.keys(vars),value});
    return value;
  };
})();
