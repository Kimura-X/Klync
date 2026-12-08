'use strict';
const $=id=>document.getElementById(id);
const post=msg=>{try{window.webkit?.messageHandlers?.menubar?.postMessage(msg);}catch{}};
let state={theme:'black',iconMode:'dark',colorMode:'green-up',pricePrecision:'2',groups:[],items:[],updatedAt:'',pinned:false,locked:false,showPrice:false,tickerMode:'off',privacyMode:false};
let selectedGroup='all', query='', statusFlashTimer=null, swipedKey=null, mbDrag=null, sparkSeq=0, lastTabSig='', lastListSig='';
let detail=null, posView=null, miniChart=null, reqSeq=0;

const periodLabels={'1m':'1m','5m':'5m','15m':'15m','30m':'30m','1h':'1h','4h':'4h','1d':'日','1w':'周','1M':'月'};

function isLightTheme(t){return t==='light';}
function paintBrandLogo(){
  const mode=state.iconMode||(isLightTheme(state.theme)?'light':'dark');
  const isLight=String(mode).startsWith('light');
  const bg=isLight?'#FFFFFF':'#11141C';
  const rim=isLight?'#CBD5E1':'#334155';
  const kfg=isLight?'#111318':'#F8FAFC';
  const cfg=String(mode).endsWith('-green')?(isLight?'#059669':'#10D98E')
    :String(mode).endsWith('-red')?(isLight?'#DC2626':'#F23645'):kfg;
  $('mb-logo').innerHTML='<svg viewBox="0 0 256 256" width="20" height="20"><defs><clipPath id="mbl"><rect x="10" y="10" width="236" height="236" rx="52"/></clipPath></defs><rect x="10" y="10" width="236" height="236" rx="52" fill="'+bg+'"/><g clip-path="url(#mbl)"><rect x="74" y="10" width="12" height="236" fill="'+cfg+'"/><rect x="62" y="72" width="36" height="112" rx="6" fill="'+cfg+'"/><path fill="'+kfg+'" d="M110 128 L166 72 H198 L142 128 L198 184 H166 Z"/></g><rect x="12" y="12" width="232" height="232" rx="50" fill="none" stroke="'+rim+'" stroke-width="8"/></svg>';
}
function paintLockIcon(){
  const locked=!!state.locked;
  $('mb-lock').setAttribute('aria-pressed',String(locked));
  $('mb-lock').title=locked?'已锁定拖拽（点击解锁即可拖动排序/分组）':'未锁定（点击锁定以防误触拖动）';
  $('mb-lock-ic').innerHTML=locked
    ? '<rect x="4" y="8" width="10" height="7" rx="1.8"/><path d="M6.3 8V6a2.7 2.7 0 0 1 5.4 0v2"/>'
    : '<rect x="4" y="8" width="10" height="7" rx="1.8"/><path d="M6.3 8V5.8a2.7 2.7 0 0 1 5.1-1.1"/>';
}
function eyeSvg(visible){
  return visible
    ? '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"><path d="M1.6 8s2.3-4.2 6.4-4.2S14.4 8 14.4 8s-2.3 4.2-6.4 4.2S1.6 8 1.6 8Z"/><circle cx="8" cy="8" r="1.8"/></svg>'
    : '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 2.2l11.6 11.6M6.5 4.1A6.5 6.5 0 0 1 8 3.8c4.1 0 6.4 4.2 6.4 4.2a11.3 11.3 0 0 1-2.1 2.6M4.2 5.3A11.4 11.4 0 0 0 1.6 8s2.3 4.2 6.4 4.2c1 0 1.9-.2 2.7-.6"/></svg>';
}
function resolveMiniPrecision(v, item){
  const pref=String(state.pricePrecision??'2');
  const kind=item?.sourceKind||item?.marketKind||item?.source||'';
  const sym=String(item?.symbol||'').toUpperCase();
  if(kind==='crypto_index'||kind==='index')return 2;
  const a=Number.isFinite(v)?Math.abs(v):NaN;
  if(pref==='2'||pref==='auto'){
    if(kind==='forex')return Number.isFinite(a)&&a>0&&a<0.1?5:4;
    if(Number.isFinite(a)&&a>0&&a<1)return a<0.1?5:4;
  }
  if(/^[0-6]$/.test(pref))return Number(pref);
  if(!Number.isFinite(a))return 2;
  return a>=10?2:a>=1?4:a>=0.01?5:6;
}
function fmtPrice(v, item){
  if(!Number.isFinite(v))return '—';
  const kind=item?.sourceKind||item?.marketKind||item?.source||'';
  const sym=String(item?.symbol||'').toUpperCase();
  if(kind==='crypto_index'||kind==='index'){
    if(sym.endsWith('.D'))return v.toFixed(2)+'%';
    if(Math.abs(v)>=1000)return (v/1000).toFixed(2)+'T';
    return v.toFixed(2)+'B';
  }
  const d=resolveMiniPrecision(v,item);
  return v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
}
function fmtPct(v){
  if(!Number.isFinite(v))return '—';
  return (v>=0?'+':'')+v.toFixed(2)+'%';
}
function fmtMoney(v){
  if(!Number.isFinite(v))return '—';
  return (v>=0?'+':'')+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}

function sparkSvg(points, dirClass){
  if(!Array.isArray(points)||points.length<2){
    return '<svg viewBox="0 0 82 28"><line x1="2" y1="14" x2="80" y2="14" stroke="currentColor" stroke-opacity=".22" stroke-dasharray="2 2" stroke-width="1"/></svg>';
  }
  const nums=points.filter(Number.isFinite);
  if(nums.length<2)return '';
  const min=Math.min(...nums), max=Math.max(...nums), span=max-min||Math.abs(max)*0.01||1;
  const w=74, h=20, ox=2, oy=4;
  const coords=nums.map((v,i)=>[
    Number((ox+(i/(nums.length-1))*w).toFixed(1)),
    Number((oy+(1-(v-min)/span)*h).toFixed(1))
  ]);
  const d='M'+coords.map(c=>c[0]+' '+c[1]).join(' L');
  const first=coords[0], last=coords[coords.length-1];
  const area=d+' L'+last[0]+' 26 L'+first[0]+' 26 Z';
  const color=dirClass==='up'?'var(--up)':dirClass==='down'?'var(--down)':'var(--muted)';
  const gid='spg_'+(++sparkSeq);
  return '<svg viewBox="0 0 82 28">'
    +'<defs><linearGradient id="'+gid+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="'+color+'" stop-opacity=".22"/><stop offset="100%" stop-color="'+color+'" stop-opacity="0"/></linearGradient></defs>'
    +'<line x1="2" y1="'+first[1]+'" x2="76" y2="'+first[1]+'" stroke="'+color+'" stroke-opacity=".18" stroke-dasharray="2 2" stroke-width="1"/>'
    +'<path d="'+area+'" fill="url(#'+gid+')"/>'
    +'<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>'
    +'<circle cx="'+last[0]+'" cy="'+last[1]+'" r="4.2" fill="'+color+'" fill-opacity=".22"/>'
    +'<circle cx="'+last[0]+'" cy="'+last[1]+'" r="2.1" fill="'+color+'"/>'
    +'</svg>';
}

function itemsForGroup(gid){
  const list=Array.isArray(state.items)?state.items:[];
  return gid==='all'?list:list.filter(it=>Array.isArray(it.groups)&&it.groups.includes(gid));
}
function visibleItems(){
  const q=query.trim().toLowerCase();
  return itemsForGroup(selectedGroup).filter(it=>{
    if(!q)return true;
    return (it.symbol+' '+(it.name||'')+' '+it.venue+' '+it.groupTag+' '+it.source).toLowerCase().includes(q);
  });
}
function setSwipedKey(nextKey){
  swipedKey=nextKey;
  for(const el of $('mb-list').querySelectorAll('.item-swipe')){
    el.classList.toggle('is-swiped', Boolean(swipedKey && el.dataset.key===swipedKey));
  }
}
function clearDropMarks(){
  for(const el of document.querySelectorAll('.drop-before,.drop-after,.drop-left,.drop-right,.drop-into,.is-dragging')){
    el.classList.remove('drop-before','drop-after','drop-left','drop-right','drop-into','is-dragging');
  }
}

/* ============ 悬浮窗内嵌持仓录入与批量管理（不弹主窗口） ============ */
function openPosView(targetKey=null, returnToDetail=false){
  setSwipedKey(null);
  const items=Array.isArray(state.items)?state.items:[];
  const fallbackKey=items[0]?.key||'';
  const initKey=(targetKey && items.some(x=>x.key===targetKey))?targetKey:fallbackKey;
  posView={key:initKey, returnToDetail:Boolean(returnToDetail && detail)};
  $('mb-list-view').hidden=true;
  $('mb-detail-view').hidden=true;
  $('mb-pos-view').hidden=false;
  renderPosView(true);
  setTimeout(()=>$('mp-qty').focus(),30);
}
function closePosView(){
  const backDetail=Boolean(posView?.returnToDetail && detail);
  posView=null;
  $('mb-pos-view').hidden=true;
  if(backDetail){
    $('mb-detail-view').hidden=false;
    renderDetailHeader();
  }else{
    $('mb-list-view').hidden=false;
    render();
  }
}
function updatePosCalc(){
  if(!posView)return;
  const it=(state.items||[]).find(x=>x.key===posView.key);
  const qty=Number($('mp-qty').value), cost=Number($('mp-cost').value);
  const calc=$('mp-calc');
  calc.className='pos-calc';
  if(!it||!Number.isFinite(it.price)){calc.textContent='仅存本机工作区，主图自动绘制紫色成本线。';return;}
  if(!(qty>0)){calc.textContent='输入数量与买入均价后，主图与浮窗实时算盈亏。';return;}
  const val=qty*it.price;
  const tot=cost>0?(it.price-cost)*qty:null;
  const pct=cost>0?((it.price/cost-1)*100):null;
  if(tot!==null){
    const cls=tot>=0?(it.redUp?'down':'up'):(it.redUp?'up':'down');
    calc.classList.add(cls);
  }
  calc.textContent='市值 '+fmtPrice(val)+(tot!==null?' · 浮盈 '+fmtMoney(tot)+' ('+fmtPct(pct)+')':'');
}
function fillPosInputs(key){
  if(!posView)return;
  posView.key=key;
  const it=(state.items||[]).find(x=>x.key===key);
  $('mp-cur-price').textContent='现价 '+(it&&Number.isFinite(it.price)?fmtPrice(it.price,it):'—');
  $('mp-qty').value=it?.pos?.qty>0?String(it.pos.qty):'';
  $('mp-cost').value=it?.pos?.cost>0?String(it.pos.cost):'';
  $('mp-clear').disabled=!(it?.pos?.qty>0);
  updatePosCalc();
}
function renderPosView(resetInputs=false){
  if(!posView)return;
  const items=Array.isArray(state.items)?state.items:[];
  const priv=!!state.privacyMode;
  $('mp-eye').innerHTML=eyeSvg(!priv);
  $('mp-eye').title=priv?'显示盈亏金额':'隐私模式（遮蔽金额）';

  const sel=$('mp-sym');
  sel.replaceChildren();
  for(const it of items){
    const o=document.createElement('option');
    o.value=it.key;
    o.textContent=it.symbol+' · '+(it.venue||it.source)+(it.pos?.qty>0?' [已持]':'');
    sel.append(o);
  }
  if(!items.some(x=>x.key===posView.key))posView.key=items[0]?.key||'';
  if(posView.key)sel.value=posView.key;
  if(resetInputs)fillPosInputs(posView.key);
  else{
    const it=items.find(x=>x.key===posView.key);
    $('mp-cur-price').textContent='现价 '+(it&&Number.isFinite(it.price)?fmtPrice(it.price,it):'—');
    $('mp-clear').disabled=!(it?.pos?.qty>0);
    updatePosCalc();
  }

  const held=items.filter(x=>x.pos&&x.pos.qty>0);
  $('mp-count').textContent=held.length+' 项';
  const list=$('mp-list');
  list.replaceChildren();
  if(!held.length){
    const em=document.createElement('div');em.className='empty';em.style.padding='18px 8px';
    em.textContent='暂无持仓，在上方输入数量与均价点击保存即可';
    list.append(em);
    return;
  }
  for(const it of held){
    const row=document.createElement('div');
    row.className='pos-row'+(it.key===posView.key?' is-active':'');
    row.onclick=()=>{fillPosInputs(it.key);sel.value=it.key;$('mp-qty').focus();renderPosView(false);};

    const l=document.createElement('div');l.className='pos-row-l';
    const sym=document.createElement('div');sym.className='pos-row-sym';
    sym.textContent=it.symbol;
    const meta=document.createElement('div');meta.className='pos-row-meta';
    meta.textContent='量 '+(priv?'••':it.pos.qty)+' · 均价 '+(priv?'••••':fmtPrice(it.pos.cost));
    l.append(sym,meta);

    const r=document.createElement('div');r.className='pos-row-r';
    const pnl=document.createElement('span');
    const pCls=Number.isFinite(it.pos.totalPnl)?(it.pos.totalPnl>=0?(it.redUp?'down':'up'):(it.redUp?'up':'down')):'';
    pnl.className='pos-row-pnl'+(priv||!pCls?'':(' '+pCls));
    pnl.textContent=priv?'••••':fmtMoney(it.pos.totalPnl);
    const del=document.createElement('button');del.type='button';del.className='pos-row-del';
    del.textContent='×';del.title='删除 '+it.symbol+' 持仓';
    del.onclick=e=>{
      e.stopPropagation();
      it.pos=null;
      post({action:'save_position',key:it.key,qty:0,cost:0});
      if(posView.key===it.key)fillPosInputs(it.key);
      renderPosView(false);
      flashStatus('已删除 '+it.symbol);
    };
    r.append(pnl,del);
    row.append(l,r);
    list.append(row);
  }
}

/* ============ 悬浮窗内嵌迷你 K 线图 ============ */
function applyMiniChartStyles(redUp){
  if(!miniChart)return;
  const t=state.theme||'black';
  const isDark=!isLightTheme(t);
  miniChart.setStyles(isDark?'dark':'light');
  const pal={
    light:{g:'#059669',r:'#e11d48',txt:'#64748b'},
    dark: {g:'#10d98e',r:'#ff4d6a',txt:'#8b95a7'},
    black:{g:'#089981',r:'#f23645',txt:'#8b95a7'},
    nord: {g:'#34d399',r:'#fb7185',txt:'#8899b4'}
  }[t]||{g:'#089981',r:'#f23645',txt:'#8b95a7'};
  const up=redUp?pal.r:pal.g, down=redUp?pal.g:pal.r;
  const grid=isDark?'rgba(255,255,255,0.05)':'rgba(15,23,42,0.06)';
  const axis=isDark?'rgba(255,255,255,0.12)':'rgba(15,23,42,0.12)';
  const txt=pal.txt;
  miniChart.setStyles({
    grid:{show:true,horizontal:{color:grid,style:'dashed',dashedValue:[2,2]},vertical:{show:false}},
    xAxis:{axisLine:{color:axis},tickLine:{color:axis},tickText:{color:txt,size:10}},
    yAxis:{axisLine:{color:axis},tickLine:{color:axis},tickText:{color:txt,size:10}},
    crosshair:{show:true,horizontal:{text:{size:10}},vertical:{text:{size:10}}},
    candle:{
      type:'candle_solid',
      bar:{upColor:up,downColor:down,upBorderColor:up,downBorderColor:down,upWickColor:up,downWickColor:down},
      priceMark:{last:{show:true,upColor:up,downColor:down,noChangeColor:'#64748b'}},
      tooltip:{showRule:'follow_cross',text:{size:10,color:txt}}
    }
  });
}
function disposeMiniChart(){
  if(miniChart && window.klinecharts){
    try{window.klinecharts.dispose($('mb-chart'));}catch{}
  }
  miniChart=null;
}
function openDetailView(item){
  swipedKey=null;
  const supported=Array.isArray(item.periods)&&item.periods.length?item.periods:['1d'];
  const defaultPer=supported.includes('1h')?'1h':(supported.includes('1d')?'1d':supported[0]);
  detail={key:item.key, source:item.source, symbol:item.symbol, period:defaultPer, periods:supported, bars:[], reqId:''};
  $('mb-list-view').hidden=true;
  $('mb-detail-view').hidden=false;
  renderDetailHeader();
  requestDetailBars(defaultPer);
}
function closeDetailView(){
  detail=null;
  disposeMiniChart();
  $('mb-detail-view').hidden=true;
  $('mb-list-view').hidden=false;
  render();
}
function renderDetailHeader(){
  if(!detail)return;
  const item=(state.items||[]).find(x=>x.key===detail.key)||{
    key:detail.key,source:detail.source,symbol:detail.symbol,venue:detail.source,price:null,pct:null,redUp:false,pos:null,periods:detail.periods
  };
  const isCNHdr=(item.source==='ashare'||item.marketKind==='cn')&&Boolean(item.name);
  $('md-sym').textContent=isCNHdr?(item.name+' '+item.symbol):(item.symbol+(item.name?(' '+item.name):''));
  $('md-venue').textContent=(item.venue||item.source)+(item.session?(' · '+item.session):'');
  const hasPos=item.pos&&item.pos.qty>0;
  const pBtn=$('md-pos-btn');
  pBtn.className=hasPos?'pos-badge':'pos-add';
  pBtn.style.opacity='1';
  pBtn.textContent=hasPos?'持':'＋持';
  pBtn.onclick=()=>openPosView(item.key,true);
  const aiBtn=$('md-ai-btn');
  if(aiBtn){
    aiBtn.hidden=!state.aiConfigured;
    aiBtn.onclick=()=>post({action:'open_asset',source:item.source,symbol:item.symbol,askAI:true});
  }
  $('md-open-big').onclick=()=>post({action:'open_asset',source:item.source,symbol:item.symbol});

  const dir=!Number.isFinite(item.pct)?'flat':(item.pct>=0?(item.redUp?'down':'up'):(item.redUp?'up':'down'));
  $('md-price').textContent=fmtPrice(item.price,item);
  $('md-pct').className='pct-pill'+(dir!=='flat'?' '+dir:'');
  $('md-pct').textContent=fmtPct(item.pct);

  const lastBar=detail.bars?.at(-1);
  const ohlc=$('md-ohlc');
  ohlc.replaceChildren();
  if(lastBar){
    for(const [k,v] of [['高',fmtPrice(lastBar.high,item)],['低',fmtPrice(lastBar.low,item)]]){
      const s=document.createElement('span');s.textContent=k+' '+v;ohlc.append(s);
    }
  }

  const posBar=$('md-pos-bar');
  if(hasPos){
    const priv=!!state.privacyMode;
    posBar.hidden=false;
    posBar.replaceChildren();
    const l=document.createElement('span');
    l.textContent='持仓成本 '+fmtPrice(item.pos.cost)+' ×'+(priv?'••':item.pos.qty);
    const r=document.createElement('span');
    r.textContent=priv?'盈亏 ••••':(fmtMoney(item.pos.totalPnl)+(Number.isFinite(item.pos.totalPct)?(' ('+fmtPct(item.pos.totalPct)+')'):''));
    posBar.append(l,r);
    posBar.onclick=()=>openPosView(item.key,true);
  }else{
    posBar.hidden=true;
  }

  const perEl=$('md-periods');
  perEl.replaceChildren();
  const list=detail.periods||item.periods||['1d'];
  for(const p of list){
    if(!periodLabels[p])continue;
    const b=document.createElement('button');
    b.type='button';b.className='per-btn';
    b.textContent=periodLabels[p];
    b.setAttribute('aria-pressed',String(detail.period===p));
    b.onclick=()=>{if(detail.period!==p)requestDetailBars(p);};
    perEl.append(b);
  }
}
function requestDetailBars(per){
  if(!detail)return;
  detail.period=per;
  detail.reqId='mb_'+(++reqSeq);
  renderDetailHeader();
  $('md-overlay').textContent='正在加载 K 线…';
  $('md-overlay').hidden=false;
  post({action:'load_chart',reqId:detail.reqId,source:detail.source,symbol:detail.symbol,period:per});
}
window.onMenuBarChartData=payload=>{
  if(!detail||!payload||payload.reqId!==detail.reqId)return;
  if(Array.isArray(payload.periods)&&payload.periods.length)detail.periods=payload.periods;
  detail.period=payload.period||detail.period;
  detail.bars=Array.isArray(payload.bars)?payload.bars:[];
  renderDetailHeader();
  if(payload.error || !detail.bars.length){
    $('md-overlay').textContent=payload.error||'暂无 K 线数据';
    $('md-overlay').hidden=false;
    return;
  }
  $('md-overlay').hidden=true;
  if(!window.klinecharts)return;
  const item=(state.items||[]).find(x=>x.key===detail.key);
  disposeMiniChart();
  miniChart=window.klinecharts.init($('mb-chart'),{locale:'zh-CN',timezone:payload.zone||'UTC'});
  applyMiniChartStyles(!!item?.redUp);
  miniChart.setBarSpace(7);
  miniChart.setOffsetRightDistance(12);
  const bars=[...detail.bars];
  miniChart.setSymbol({ticker:detail.symbol,pricePrecision:resolveMiniPrecision(bars.at(-1)?.close,item),volumePrecision:2});
  const pMap={'1m':{span:1,type:'minute'},'5m':{span:5,type:'minute'},'15m':{span:15,type:'minute'},'30m':{span:30,type:'minute'},'1h':{span:1,type:'hour'},'4h':{span:4,type:'hour'},'1d':{span:1,type:'day'},'1w':{span:1,type:'week'},'1M':{span:1,type:'month'}};
  miniChart.setPeriod(pMap[detail.period]||{span:1,type:'day'});
  miniChart.setDataLoader({getBars:({callback})=>callback(bars,false)});
};

/* ============ 列表渲染（支持锁定开关、右键左滑删、行/标签拖拽排序与跨组归类） ============ */
function render(){
  document.documentElement.dataset.theme=state.theme||'black';
  paintBrandLogo();
  paintLockIcon();
  $('mb-pin').setAttribute('aria-pressed',String(!!state.pinned));
  const tMode=state.tickerMode||(state.showPrice?'pin':'off');
  for(const b of document.querySelectorAll('.seg-btn')){
    b.setAttribute('aria-pressed',String(b.dataset.ticker===tMode));
  }
  if(!statusFlashTimer){
    $('mb-time').textContent=state.updatedAt?state.updatedAt.slice(0,8):'LIVE';
  }
  if(mbDrag)return;
  if(posView){
    renderPosView(false);
    return;
  }
  if(detail){
    renderDetailHeader();
    const item=(state.items||[]).find(x=>x.key===detail.key);
    if(miniChart && item){
      applyMiniChartStyles(!!item.redUp);
      const lastBar=detail.bars?.at(-1);
      if(lastBar && Number.isFinite(item.price) && item.price!==lastBar.close){
        const patched={...lastBar,close:item.price,high:Math.max(lastBar.high,item.price),low:Math.min(lastBar.low,item.price)};
        detail.bars[detail.bars.length-1]=patched;
        try{miniChart.updateData(patched);}catch{}
      }
    }
    return;
  }

  const locked=!!state.locked;
  const allGroups=[{id:'all',name:'全部'},...(state.groups||[])];
  if(!allGroups.some(g=>g.id===selectedGroup))selectedGroup='all';
  const tabSig=selectedGroup+'|'+locked+'|'+allGroups.map(g=>g.id+':'+g.name+':'+itemsForGroup(g.id).length).join(',');
  if(tabSig!==lastTabSig){
    lastTabSig=tabSig;
    const tabsEl=$('mb-tabs');
    tabsEl.replaceChildren();
    for(const g of allGroups){
      const cnt=itemsForGroup(g.id).length;
      const b=document.createElement('button');
      b.type='button';b.className='tab';
      b.setAttribute('aria-selected',String(selectedGroup===g.id));
      b.append(document.createTextNode(g.name));
      const sp=document.createElement('span');sp.className='tab-cnt';sp.textContent=String(cnt);
      b.append(sp);
      b.onclick=()=>{swipedKey=null;selectedGroup=g.id;render();};

      if(!locked && g.id!=='all'){
        b.draggable=true;
        b.ondragstart=e=>{
          mbDrag={type:'group',id:g.id};
          b.classList.add('is-dragging');
          e.dataTransfer.effectAllowed='move';
          e.dataTransfer.setData('text/plain','group:'+g.id);
        };
        b.ondragend=()=>{mbDrag=null;clearDropMarks();};
        b.ondragover=e=>{
          if(!mbDrag)return;
          if(mbDrag.type==='group' && mbDrag.id!==g.id){
            e.preventDefault();clearDropMarks();
            const r=b.getBoundingClientRect();
            b.classList.add(e.clientX>r.left+r.width/2?'drop-right':'drop-left');
          }else if(mbDrag.type==='asset'){
            e.preventDefault();clearDropMarks();
            b.classList.add('drop-into');
          }
        };
        b.ondrop=e=>{
          if(!mbDrag)return;
          e.preventDefault();
          if(mbDrag.type==='group' && mbDrag.id!==g.id){
            const r=b.getBoundingClientRect();
            const placeAfter=e.clientX>r.left+r.width/2;
            post({action:'reorder_group',fromId:mbDrag.id,toId:g.id,placeAfter});
          }else if(mbDrag.type==='asset'){
            post({action:'assign_group',key:mbDrag.key,targetGroupId:g.id,fromGroupId:selectedGroup});
            flashStatus('已移至「'+g.name+'」');
          }
          mbDrag=null;clearDropMarks();
        };
      }
      tabsEl.append(b);
    }
  }

  const items=visibleItems();
  const held=items.filter(x=>x.pos&&x.pos.qty>0);
  const upCount=items.filter(x=>Number.isFinite(x.pct)&&x.pct>0).length;
  const downCount=items.filter(x=>Number.isFinite(x.pct)&&x.pct<0).length;
  const totalBreadth=upCount+downCount;
  const upPct=totalBreadth?Math.round((upCount/totalBreadth)*100):50;
  const priv=!!state.privacyMode;
  const redPref=state.colorMode==='red';
  const pnlClass=v=>!Number.isFinite(v)?'':(v>=0?(redPref?'down':'up'):(redPref?'up':'down'));

  const bento=$('mb-summary');
  bento.replaceChildren();
  const k1=document.createElement('div');k1.className='kpi';
  const k2=document.createElement('div');k2.className='kpi clickable';
  k2.title='点击在浮窗内管理本地持仓与成本';
  k2.onclick=()=>openPosView(held[0]?.key||items[0]?.key||null,false);
  const activeGrpLabel=(allGroups.find(g=>g.id===selectedGroup)||allGroups[0]).name;

  if(held.length){
    const todaySum=held.reduce((s,x)=>s+(Number.isFinite(x.pos.todayPnl)?x.pos.todayPnl:0),0);
    const totalSum=held.reduce((s,x)=>s+(Number.isFinite(x.pos.totalPnl)?x.pos.totalPnl:0),0);
    if(!priv){
      const c1=pnlClass(todaySum), c2=pnlClass(totalSum);
      if(c1)k1.classList.add('glow-'+c1);
      if(c2)k2.classList.add('glow-'+c2);
    }

    const t1=document.createElement('div');t1.className='kpi-top';
    const eye=document.createElement('button');eye.type='button';eye.className='kpi-eye';
    eye.title=priv?'显示盈亏金额':'隐私模式（遮蔽金额）';
    eye.innerHTML=eyeSvg(!priv);
    eye.onclick=e=>{e.stopPropagation();state.privacyMode=!state.privacyMode;render();post({action:'toggle_privacy'});};
    const l1=document.createElement('span');l1.textContent='今日盈亏 · '+activeGrpLabel;
    t1.append(l1,eye);
    const v1=document.createElement('div');v1.className='kpi-val'+(priv?'':(' '+pnlClass(todaySum)));
    v1.textContent=priv?'••••':fmtMoney(todaySum);
    const f1=document.createElement('div');f1.className='kpi-foot';
    const bar=document.createElement('span');bar.className='breadth-bar';
    const bup=document.createElement('span');bup.className='breadth-up';bup.style.width=upPct+'%';
    bar.append(bup);
    const bt=document.createElement('span');bt.textContent='↑'+upCount+' ↓'+downCount;
    f1.append(bar,bt);
    k1.append(t1,v1,f1);

    const t2=document.createElement('div');t2.className='kpi-top';
    const l2=document.createElement('span');l2.textContent='累计盈亏';
    const chip=document.createElement('span');chip.className='kpi-chip';chip.textContent=held.length+' 仓';
    t2.append(l2,chip);
    const v2=document.createElement('div');v2.className='kpi-val'+(priv?'':(' '+pnlClass(totalSum)));
    v2.textContent=priv?'••••':fmtMoney(totalSum);
    const f2=document.createElement('div');f2.className='kpi-foot';
    const lk=document.createElement('span');lk.className='kpi-link';lk.textContent='管理持仓 ›';
    f2.append(document.createTextNode('本机计算'),lk);
    k2.append(t2,v2,f2);
  }else{
    const t1=document.createElement('div');t1.className='kpi-top';
    const s1a=document.createElement('span');s1a.textContent='盘面强弱';
    const s1b=document.createElement('span');s1b.textContent=items.length+' 标的';
    t1.append(s1a,s1b);
    const v1=document.createElement('div');v1.className='kpi-val';
    v1.textContent=upCount+' 涨 · '+downCount+' 跌';
    const f1=document.createElement('div');f1.className='kpi-foot';
    const bar=document.createElement('span');bar.className='breadth-bar';
    const bup=document.createElement('span');bup.className='breadth-up';bup.style.width=upPct+'%';
    bar.append(bup);
    f1.append(bar);
    k1.append(t1,v1,f1);

    const t2=document.createElement('div');t2.className='kpi-top';
    const l2=document.createElement('span');l2.textContent='本地持仓';
    const chip=document.createElement('span');chip.className='kpi-chip';chip.textContent='本机隐私';
    t2.append(l2,chip);
    const v2=document.createElement('div');v2.className='kpi-val';v2.style.fontSize='14px';
    v2.textContent='点任意标的 ＋持';
    const f2=document.createElement('div');f2.className='kpi-foot';
    const lk=document.createElement('span');lk.className='kpi-link';lk.textContent='全部持仓 ›';
    f2.append(document.createTextNode('支持所有自选'),lk);
    k2.append(t2,v2,f2);
  }
  bento.append(k1,k2);

  const listEl=$('mb-list');
  const listSig=selectedGroup+'|'+locked+'|'+query.trim()+'|'+items.map(it=>it.key+':'+(it.pos?.qty>0?1:0)+':'+(it.name||'')).join(',');
  if(listSig===lastListSig && items.length && listEl.children.length===items.length){
    // 每秒行情推送原地更新价格、涨跌与走势，不销毁 DOM，零闪烁且不断左滑/滚动状态
    for(let i=0;i<items.length;i++){
      const it=items[i], wrap=listEl.children[i];
      if(!wrap || wrap.dataset.key!==it.key){lastListSig='';break;}
      const dir=!Number.isFinite(it.pct)?'flat':(it.pct>=0?(it.redUp?'down':'up'):(it.redUp?'up':'down'));
      const card=wrap.querySelector('.item');
      if(card)card.className='item'+(dir==='up'?' is-up':dir==='down'?' is-down':'');
      const pr=wrap.querySelector('.price');
      if(pr){const txt=fmtPrice(it.price,it);if(pr.textContent!==txt)pr.textContent=txt;}
      const pc=wrap.querySelector('.pct-pill');
      if(pc){
        const cls='pct-pill'+(dir!=='flat'?' '+dir:''), txt=fmtPct(it.pct);
        if(pc.className!==cls)pc.className=cls;
        if(pc.textContent!==txt)pc.textContent=txt;
      }
      const sub=wrap.querySelector('.sub-line');
      if(sub){
        const isCN=(it.source==='ashare'||it.marketKind==='cn')&&Boolean(it.name);
        const mainTxt=isCN?it.name:it.symbol, auxTxt=isCN?it.symbol:it.name, shortMain=(mainTxt||'').length<=6;
        const vTxt=it.venue||it.source, gTxt=it.groupTag||'自选';
        const baseSub=(auxTxt && (isCN || !shortMain))?(auxTxt+' · '+vTxt):(vTxt.replace(/\s+/g,'')===gTxt.replace(/\s+/g,'')?vTxt:(vTxt+' · '+gTxt));
        const subTxt=it.session?(baseSub+' · '+it.session):baseSub;
        if(sub.textContent!==subTxt)sub.textContent=subTxt;
      }
      const sp=wrap.querySelector('.spark');
      const spSig=dir+':'+(it.spark?.length||0)+':'+(it.spark?.at(-1)??'');
      if(sp && sp.dataset.spSig!==spSig){sp.dataset.spSig=spSig;sp.innerHTML=sparkSvg(it.spark,dir);}
    }
    if(lastListSig===listSig)return;
  }
  lastListSig=listSig;
  listEl.replaceChildren();
  if(!items.length){
    const empty=document.createElement('div');
    empty.className='empty';
    empty.textContent=query?'未找到匹配的自选标的':'当前分组暂无自选标的';
    listEl.append(empty);
    return;
  }

  for(const it of items){
    const dir=!Number.isFinite(it.pct)?'flat':(it.pct>=0?(it.redUp?'down':'up'):(it.redUp?'up':'down'));
    const wrap=document.createElement('div');
    wrap.className='item-swipe'+(swipedKey===it.key?' is-swiped':'');
    wrap.dataset.key=it.key;

    const delBtn=document.createElement('button');
    delBtn.type='button';delBtn.className='swipe-del';
    delBtn.textContent='删除';
    delBtn.title='从自选列表移出 '+it.symbol;
    delBtn.onclick=e=>{
      e.stopPropagation();
      setSwipedKey(null);
      post({action:'remove_watch',source:it.source,symbol:it.symbol});
      flashStatus('已移出 '+it.symbol);
    };

    const card=document.createElement('div');
    card.setAttribute('role','button');card.tabIndex=0;
    card.className='item'+(dir==='up'?' is-up':dir==='down'?' is-down':'');
    card.title='点击在浮窗查看 '+it.symbol+' K 线（右键左滑删除）';
    card.onclick=()=>{
      if(swipedKey){setSwipedKey(null);return;}
      openDetailView((state.items||[]).find(x=>x.key===it.key)||it);
    };
    card.oncontextmenu=e=>{
      e.preventDefault();e.stopPropagation();
      setSwipedKey(swipedKey===it.key?null:it.key);
    };

    if(!locked && !query.trim()){
      wrap.draggable=true;
      wrap.ondragstart=e=>{
        swipedKey=null;
        mbDrag={type:'asset',key:it.key};
        wrap.classList.add('is-dragging');
        e.dataTransfer.effectAllowed='move';
        e.dataTransfer.setData('text/plain','asset:'+it.key);
      };
      wrap.ondragend=()=>{mbDrag=null;clearDropMarks();};
      wrap.ondragover=e=>{
        if(!mbDrag||mbDrag.type!=='asset'||mbDrag.key===it.key)return;
        e.preventDefault();clearDropMarks();
        const r=wrap.getBoundingClientRect();
        wrap.classList.add(e.clientY>r.top+r.height/2?'drop-after':'drop-before');
      };
      wrap.ondrop=e=>{
        if(!mbDrag||mbDrag.type!=='asset'||mbDrag.key===it.key)return;
        e.preventDefault();
        const r=wrap.getBoundingClientRect();
        const placeAfter=e.clientY>r.top+r.height/2;
        post({action:'reorder_watch',fromKey:mbDrag.key,toKey:it.key,placeAfter,groupId:selectedGroup});
        mbDrag=null;clearDropMarks();
      };
    }

    const left=document.createElement('div');left.className='col-l';
    const symLine=document.createElement('div');symLine.className='sym-line';
    const isCN=(it.source==='ashare'||it.marketKind==='cn')&&Boolean(it.name);
    const mainTxt=isCN?it.name:it.symbol;
    const auxTxt=isCN?it.symbol:it.name;
    const sym=document.createElement('span');sym.className='sym';sym.textContent=mainTxt;
    symLine.append(sym);
    const shortMain=(mainTxt||'').length<=6;
    if(auxTxt && !isCN && shortMain){
      const cn=document.createElement('span');cn.className='cn-name';cn.textContent=auxTxt;
      symLine.append(cn);
    }
    const hasPos=it.pos&&it.pos.qty>0;
    const pBtn=document.createElement('button');
    pBtn.type='button';
    pBtn.className=hasPos?'pos-badge':'pos-add';
    pBtn.textContent=hasPos?'持':'＋持';
    pBtn.title=hasPos?('编辑 '+mainTxt+' 持仓与成本'):('为 '+mainTxt+' 记录持仓与成本');
    pBtn.onclick=e=>{e.stopPropagation();openPosView(it.key,false);};
    symLine.append(pBtn);

    const sub=document.createElement('div');sub.className='sub-line';
    const vTxt=it.venue||it.source, gTxt=it.groupTag||'自选';
    const baseSub=(auxTxt && (isCN || !shortMain))?(auxTxt+' · '+vTxt):(vTxt.replace(/\s+/g,'')===gTxt.replace(/\s+/g,'')?vTxt:(vTxt+' · '+gTxt));
    sub.textContent=it.session?(baseSub+' · '+it.session):baseSub;
    left.append(symLine,sub);

    const sp=document.createElement('div');sp.className='spark';
    sp.dataset.spSig=dir+':'+(it.spark?.length||0)+':'+(it.spark?.at(-1)??'');
    sp.innerHTML=sparkSvg(it.spark,dir);

    const right=document.createElement('div');right.className='col-r';
    const pr=document.createElement('div');pr.className='price';pr.textContent=fmtPrice(it.price,it);
    const pc=document.createElement('div');pc.className='pct-pill'+(dir!=='flat'?' '+dir:'');pc.textContent=fmtPct(it.pct);
    right.append(pr,pc);

    card.append(left,sp,right);
    wrap.append(delBtn,card);
    listEl.append(wrap);
  }
}

window.renderMenuBar=payload=>{
  if(!payload||typeof payload!=='object')return;
  state={...state,...payload};
  $('mb-refresh').classList.remove('spinning');
  render();
};

function flashStatus(msg){
  clearTimeout(statusFlashTimer);
  $('mb-time').textContent=msg;
  statusFlashTimer=setTimeout(()=>{statusFlashTimer=null;render();},1800);
}

$('mb-back').onclick=closeDetailView;
$('mp-back').onclick=closePosView;
$('mp-eye').onclick=()=>{state.privacyMode=!state.privacyMode;renderPosView(false);post({action:'toggle_privacy'});};
$('mp-sym').onchange=e=>{fillPosInputs(e.target.value);renderPosView(false);};
$('mp-qty').oninput=updatePosCalc;
$('mp-cost').oninput=updatePosCalc;
$('mp-fill-price').onclick=()=>{
  const it=(state.items||[]).find(x=>x.key===posView?.key);
  if(it&&Number.isFinite(it.price)){$('mp-cost').value=String(it.price);updatePosCalc();$('mp-cost').focus();}
};
const saveInlinePos=()=>{
  if(!posView?.key)return;
  const qty=Number($('mp-qty').value), cost=Number($('mp-cost').value)||0;
  const it=(state.items||[]).find(x=>x.key===posView.key);
  if(it){
    if(qty>0){
      const val=Number.isFinite(it.price)?it.price*qty:null;
      const tot=(Number.isFinite(it.price)&&cost>0)?(it.price-cost)*qty:null;
      const pct=(Number.isFinite(it.price)&&cost>0)?((it.price/cost-1)*100):null;
      it.pos={qty,cost,value:val,todayPnl:it.pos?.todayPnl??0,totalPnl:tot,totalPct:pct};
    }else{
      it.pos=null;
    }
  }
  post({action:'save_position',key:posView.key,qty,cost});
  renderPosView(false);
  flashStatus(qty>0?('已保存 '+(it?.symbol||'')+' ✓'):('已清除 '+(it?.symbol||'')));
};
$('mp-save').onclick=saveInlinePos;
$('mp-clear').onclick=()=>{
  if(!posView?.key)return;
  const it=(state.items||[]).find(x=>x.key===posView.key);
  if(it)it.pos=null;
  post({action:'save_position',key:posView.key,qty:0,cost:0});
  fillPosInputs(posView.key);renderPosView(false);
  flashStatus('已清除 '+(it?.symbol||''));
};
$('mp-qty').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();saveInlinePos();}};
$('mp-cost').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();saveInlinePos();}};

$('mb-pin').onclick=()=>{
  state.pinned=!state.pinned;
  $('mb-pin').setAttribute('aria-pressed',String(state.pinned));
  post({action:'pin',pinned:state.pinned});
};
$('mb-lock').onclick=()=>{
  state.locked=!state.locked;
  render();
  post({action:'toggle_lock'});
  flashStatus(state.locked?'已锁定排序':'已解锁排序');
};
$('mb-search-btn').onclick=()=>{
  if(posView)closePosView();
  if(detail)closeDetailView();
  const wrap=$('mb-search-wrap');
  wrap.hidden=!wrap.hidden;
  $('mb-search-btn').setAttribute('aria-pressed',String(!wrap.hidden));
  if(!wrap.hidden){$('mb-search').focus();}else{query='';$('mb-search').value='';render();}
};
$('mb-search').oninput=e=>{query=e.target.value;render();};
$('mb-copy-ai').onclick=()=>{post({action:'copy_ai_snapshot'});flashStatus('已复制 ✓');};
$('mb-open-main').onclick=()=>{
  if(detail)post({action:'open_asset',source:detail.source,symbol:detail.symbol});
  else post({action:'open_main'});
};
$('mb-refresh').onclick=()=>{
  $('mb-refresh').classList.add('spinning');
  if(detail)requestDetailBars(detail.period);
  post({action:'refresh'});
  setTimeout(()=>$('mb-refresh').classList.remove('spinning'),1800);
};
for(const b of document.querySelectorAll('.seg-btn')){
  b.onclick=()=>{
    state.tickerMode=b.dataset.ticker;
    render();
    post({action:'set_ticker_mode',mode:b.dataset.ticker});
  };
}
$('mb-more-btn').onclick=e=>{
  e.stopPropagation();
  $('mb-more-menu').hidden=!$('mb-more-menu').hidden;
};
document.addEventListener('click',e=>{
  if(!$('mb-more-menu').hidden && !e.target?.closest?.('#mb-more-menu,#mb-more-btn'))$('mb-more-menu').hidden=true;
  if(swipedKey && !e.target?.closest?.('.item-swipe.is-swiped')){setSwipedKey(null);}
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(!$('mb-more-menu').hidden){$('mb-more-menu').hidden=true;return;}
  if(swipedKey){setSwipedKey(null);return;}
  if(posView){closePosView();return;}
  if(detail){closeDetailView();return;}
  if(!$('mb-search-wrap').hidden){$('mb-search-btn').click();}
});
$('m-open-main').onclick=()=>{$('mb-more-menu').hidden=true;post({action:'open_main'});};
$('m-portfolio').onclick=()=>{$('mb-more-menu').hidden=true;openPosView(detail?.key||null,Boolean(detail));};
$('m-settings').onclick=()=>{$('mb-more-menu').hidden=true;post({action:'open_settings'});};
$('m-quit').onclick=()=>post({action:'quit'});

render();
post({action:'ready'});
