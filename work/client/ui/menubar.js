'use strict';
const $=id=>document.getElementById(id);
// Leave text editing and the popover's own item menus intact.
document.addEventListener('contextmenu',e=>{
  if(!e.target.closest?.('input,textarea,[contenteditable]:not([contenteditable=false])'))e.preventDefault();
},true);
const post=msg=>{
  try{
    if(window.klyncTray)window.klyncTray.post(msg);
    else window.webkit?.messageHandlers?.menubar?.postMessage(msg);
  }catch{}
};
const hasHolding=it=>!!it?.pos&&(it.pos.masked||it.pos.qty>0);
let state={theme:'black',iconMode:'dark',colorMode:'green-up',pricePrecision:'2',pnlCurrency:'native',fxRates:{USD:1,CNY:7.20,HKD:7.78},groups:[],items:[],updatedAt:'',pinned:false,locked:false,showPrice:false,tickerMode:'off',privacyMode:false};
let selectedGroup='all', query='', statusFlashTimer=null, swipedKey=null, mbDrag=null, sparkSeq=0, lastTabSig='', lastListSig='', lastPosSelSig='', lastPosListSig='';
let detail=null, posView=null, miniChart=null, miniRefreshTimer=null, miniHistory=null, reqSeq=0;
const groupOffsets=new Map(), searchOffsets=new Map();
let renderedGroup='all', renderedFilter='';

const periodLabels={'ts':'分时','1m':'1m','5m':'5m','15m':'15m','30m':'30m','1h':'1h','4h':'4h','8h':'8h','1d':'日','1w':'周','1M':'月','12M':'年'};

function fmtAuctionSub(it, baseSub){
  if(!it.session)return baseSub;
  const a=it.auction;
  if(a && (it.session==='竞价'||it.session==='待开'||it.session==='尾盘竞价')){
    const extra=[];
    if(a.matchedVol>0)extra.push('匹'+a.matchedVol+'手');
    if(a.unmatchedBid>0)extra.push('买+'+a.unmatchedBid);
    else if(a.unmatchedAsk>0)extra.push('卖+'+a.unmatchedAsk);
    const shortBase=(it.source==='ashare'&&it.symbol)?it.symbol:baseSub;
    return shortBase+' · '+it.session+(extra.length?(' · '+extra.join(' ')):'');
  }
  return baseSub+' · '+it.session;
}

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
  if(kind==='cn'||item?.source==='ashare')return 2;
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
  if(v===0)return '0.00%';
  const value=Math.abs(v)<0.005?Number(v.toPrecision(2)):v.toFixed(2);
  return (v>0?'+':'')+value+'%';
}
// The tray CSS calls green "up" and red "down", regardless of market convention.
function directionColor(value,redUp){
  if(!Number.isFinite(value)||value===0)return '';
  return (value>0)!==!!redUp?'up':'down';
}
function sharedRedUp(items){
  if(state.colorMode!=='market')return state.colorMode==='red';
  const redUp=!!items[0]?.redUp;
  return items.every(it=>!!it.redUp===redUp)?redUp:null;
}
function quoteMove(it){
  let pct=it.pct;
  // Only A shares use yesterday's close here. Other markets may report a 24h return.
  if(it.source==='ashare'&&(!Number.isFinite(pct)||pct===0)&&
     Number.isFinite(it.price)&&it.price>0&&Number.isFinite(it.prev)&&it.prev>0){
    pct=(it.price-it.prev)/it.prev*100;
  }
  const kind=!Number.isFinite(pct)?'missing':pct>0?'up':pct<0?'down':'flat';
  // The CSS classes are colors. Reversing the palette must never reverse the counts.
  const dir=directionColor(pct,it.redUp)||'flat';
  return {kind,dir,text:fmtPct(pct)};
}
function updateSummaryValue(node,text,color,hint=''){
  node.parentElement.classList.toggle('glow-up',color==='up');
  node.parentElement.classList.toggle('glow-down',color==='down');
  node.className='kpi-val'+(color?' '+color:'');
  node.title=hint;
  node.textContent=text;
}
function breadthFooter(items,buckets,showCounts,summaryRedUp){
  const up=buckets.up.length,down=buckets.down.length,flat=buckets.flat.length,missing=buckets.missing.length;
  const foot=document.createElement('div');foot.className='kpi-foot';
  const line=(label,stocks)=>{
    const count=label+' '+stocks.length;
    if(!stocks.length||state.privacyMode)return count;
    const names=stocks.slice(0,5).map(it=>nameFirst(it)?it.name:it.symbol);
    return count+' · '+names.join('、')+(stocks.length>names.length?'…':'');
  };
  foot.title=[line('上涨',buckets.up),line('下跌',buckets.down),
    line('平盘',buckets.flat),line('暂无涨跌幅',buckets.missing)].join('\n');
  const bar=document.createElement('span');bar.className='breadth-bar';
  if(sharedRedUp(items)??summaryRedUp)bar.classList.add('red-up');
  for(const [kind,count] of [['up',up],['down',down]]){
    const part=document.createElement('span');part.className='breadth-'+kind;
    part.style.width=(items.length?count/items.length*100:0)+'%';
    bar.append(part);
  }
  foot.append(bar);
  const labels=showCounts?['↑'+up,'↓'+down]:[];
  if(flat)labels.push('平'+flat);
  if(missing)labels.push('缺'+missing);
  if(labels.length){
    const text=document.createElement('span');text.textContent=labels.join(' ');
    foot.append(text);
  }
  return foot;
}
const CCY_SYM={CNY:'¥',USD:'$',HKD:'HK$'};
const CCY_LABEL={native:'原',CNY:'¥',USD:'$'};
function itemCcy(it){
  if(it?.pos?.currency)return it.pos.currency;
  const s=String(it?.sourceKind||it?.source||'').toLowerCase(), sym=String(it?.symbol||'').toUpperCase();
  if(s==='hkstock'||s==='hk'||sym.endsWith('.HK')||sym.endsWith('/HKD'))return 'HKD';
  if(s==='ashare'||s==='sina'||s==='tencent'||sym.endsWith('.SS')||sym.endsWith('.SZ')||sym.endsWith('/CNY'))return 'CNY';
  return 'USD';
}
function convertCcy(v, fromCcy, toCcy){
  if(!Number.isFinite(v))return null;
  if(!toCcy||toCcy==='native'||fromCcy===toCcy)return v;
  const fx=state.fxRates||{USD:1,CNY:7.20,HKD:7.78};
  return v*((Number(fx[toCcy])||1)/(Number(fx[fromCcy])||1));
}
function dispCcyFor(it){
  const pref=state.pnlCurrency||'native';
  return pref==='native'?itemCcy(it):pref;
}
function fmtMoney(v, ccy='', signed=true){
  if(!Number.isFinite(v))return '—';
  const sym=CCY_SYM[ccy]||'';
  const abs=Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  if(!signed)return (v<0?'-':'')+sym+abs;
  return (v>=0?'+':'-')+sym+abs;
}
function updatePnlControls(currency,eye){
  // WebViews can cancel a pending click even when only the pressed text node is replaced.
  const label=CCY_LABEL[state.pnlCurrency]||'原';
  if(currency.firstChild.data!==label)currency.firstChild.data=label;
  const priv=!!state.privacyMode;
  if(eye.getAttribute('aria-pressed')!==String(priv)){
    eye.setAttribute('aria-pressed',String(priv));
    eye.title=priv?'显示盈亏金额':'隐私模式（遮蔽金额）';
    eye.innerHTML=eyeSvg(!priv);
  }
}
function cyclePnlCurrency(){
  const order=['native','CNY','USD'];
  const cur=state.pnlCurrency||'native';
  const next=order[(order.indexOf(cur)+1)%order.length];
  state.pnlCurrency=next;
  render();
  if(posView)renderPosView(false);
  if(detail)renderDetailHeader();
  post({action:'set_pnl_currency',currency:next});
  flashStatus('盈亏货币：'+({native:'原币种',CNY:'人民币 ¥',USD:'美元 $'}[next]));
}

function sparkSvg(points, dirClass, refVal=null){
  if(!Array.isArray(points)||points.length<2){
    return '<svg viewBox="0 0 82 28"><line x1="2" y1="14" x2="80" y2="14" stroke="currentColor" stroke-opacity=".22" stroke-dasharray="2 2" stroke-width="1"/></svg>';
  }
  const nums=points.filter(Number.isFinite);
  if(nums.length<2)return '';
  const hasRef=Number.isFinite(refVal)&&refVal>0;
  const min=hasRef?Math.min(...nums,refVal):Math.min(...nums);
  const max=hasRef?Math.max(...nums,refVal):Math.max(...nums);
  const span=max-min||Math.abs(max)*0.01||1;
  const w=74, h=20, ox=2, oy=4;
  const coords=nums.map((v,i)=>[
    Number((ox+(i/(nums.length-1))*w).toFixed(1)),
    Number((oy+(1-(v-min)/span)*h).toFixed(1))
  ]);
  const d='M'+coords.map(c=>c[0]+' '+c[1]).join(' L');
  const first=coords[0], last=coords[coords.length-1];
  const baseY=hasRef?Number((oy+(1-(refVal-min)/span)*h).toFixed(1)):first[1];
  const area=d+' L'+last[0]+' 26 L'+first[0]+' 26 Z';
  const color=dirClass==='up'?'var(--up)':dirClass==='down'?'var(--down)':'var(--muted)';
  const gid='spg_'+(++sparkSeq);
  return '<svg viewBox="0 0 82 28">'
    +'<defs><linearGradient id="'+gid+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="'+color+'" stop-opacity=".22"/><stop offset="100%" stop-color="'+color+'" stop-opacity="0"/></linearGradient></defs>'
    +'<line x1="2" y1="'+baseY+'" x2="76" y2="'+baseY+'" stroke="'+(hasRef?'rgba(148,163,184,0.42)':color)+'" stroke-opacity="'+(hasRef?'1':'.18')+'" stroke-dasharray="2 2" stroke-width="1"/>'
    +'<path d="'+area+'" fill="url(#'+gid+')"/>'
    +'<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>'
    +'<circle cx="'+last[0]+'" cy="'+last[1]+'" r="4.2" fill="'+color+'" fill-opacity=".22"/>'
    +'<circle cx="'+last[0]+'" cy="'+last[1]+'" r="2.1" fill="'+color+'"/>'
    +'</svg>';
}

function itemsForGroup(gid){
  const list=Array.isArray(state.items)?state.items.filter(it=>it.watched!==false):[];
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
  const target=state.items?.find(it=>it.key===targetKey);
  posView={key:target?.key||'',editing:hasHolding(target),returnToDetail:Boolean(returnToDetail && detail)};
  $('mb-list-view').hidden=true;
  $('mb-detail-view').hidden=true;
  $('mb-pos-view').hidden=false;
  renderPosView(true);
  $(posView.key?'mp-qty':'mp-sym').focus();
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
  if(state.privacyMode){calc.textContent='已隐藏持仓金额。点击右上角眼睛后可编辑。';return;}
  if(posView.error){calc.textContent=posView.error;return;}
  if(!it){
    calc.textContent=$('mp-sym').disabled?'请先添加新的自选标的。':'选择标的后填写数量，均价可选。';
    return;
  }
  if(!Number.isFinite(it.price)){calc.textContent='仅存本机工作区，主图自动绘制紫色成本线。';return;}
  if(!(qty>0)){calc.textContent='输入数量与买入均价后，主图与浮窗实时算盈亏。';return;}
  const fromC=itemCcy(it), toC=dispCcyFor(it);
  const val=convertCcy(qty*it.price,fromC,toC);
  const tot=cost>0?convertCcy((it.price-cost)*qty,fromC,toC):null;
  const pct=cost>0?((it.price/cost-1)*100):null;
  const cls=directionColor(tot,it.redUp);
  if(cls)calc.classList.add(cls);
  calc.textContent='市值 '+fmtMoney(val,toC,false)+(tot!==null?' · 浮盈 '+fmtMoney(tot,toC,true)+' ('+fmtPct(pct)+')':'');
}
function fillPosInputs(it){
  posView.error='';
  posView.masked=!!state.privacyMode;
  $('mp-title').textContent=posView.editing?'编辑持仓':'新增持仓';
  $('mp-save').textContent=posView.editing?'保存修改':'保存持仓';
  $('mp-new').hidden=$('mp-clear').hidden=!posView.editing;
  $('mp-qty').placeholder=posView.masked?'••••':'如 2.5 / 100';
  $('mp-cost').placeholder=posView.masked?'••••':'买入均价';
  const pos=posView.editing&&!posView.masked?it.pos:null;
  $('mp-qty').value=pos?.qty>0?String(pos.qty):'';
  $('mp-cost').value=pos?.cost>0?String(pos.cost):'';
  for(const id of ['mp-qty','mp-cost','mp-save','mp-fill-price'])$(id).disabled=posView.masked||!it;
  $('mp-clear').disabled=posView.masked||!posView.editing;
}
function bindFastAction(btn, handler){
  if(!btn)return;
  let firedAt=0;
  const run=e=>{
    if(btn.disabled)return;
    if(e.type==='pointerdown' && e.button!==0)return;
    if(Date.now()-firedAt<350)return;
    firedAt=Date.now();
    e.preventDefault();
    e.stopPropagation();
    handler(e);
  };
  btn.onpointerdown=run;
  btn.onclick=run;
}
function nameFirst(it){
  return Boolean(it.name)&&(['ashare','hkstock'].includes(it.source)||['cn','hk'].includes(it.marketKind));
}
function posItemLabel(it){
  if(!it)return '';
  return nameFirst(it)?(it.name+' '+it.symbol):it.symbol;
}
function confirmPosRemoval(key){
  const item=state.items.find(x=>x.key===key);
  if(!item?.pos||item.pos.masked)return;
  const {qty,cost}=item.pos;
  const dlg=$('mp-confirm');
  $('mp-confirm-label').textContent='确认删除 '+posItemLabel(item)+' · '+(item.venue||item.source)+' 的本地持仓？';
  $('mp-cancel').onclick=()=>dlg.close();
  $('mp-remove').onclick=()=>{
    dlg.close();
    const cur=state.items.find(x=>x.key===key);
    if(!cur?.pos||cur.pos.qty!==qty||cur.pos.cost!==cost){
      flashStatus('持仓已变更，请重新确认');return;
    }
    cur.pos=null;
    if(cur.watched===false)state.items=state.items.filter(x=>x.key!==key);
    post({action:'save_position',key,remove:true});
    renderPosView(posView?.key===key);
    flashStatus('已删除 '+posItemLabel(cur));
  };
  dlg.showModal();
  $('mp-cancel').focus();
}
function renderPosView(resetInputs=false){
  if(!posView)return;
  const items=Array.isArray(state.items)?state.items:[];
  const priv=!!state.privacyMode;
  updatePnlControls($('mp-ccy'),$('mp-eye'));

  const sel=$('mp-sym');
  let current=items.find(it=>it.key===posView.key);
  // A snapshot can remove a symbol or change its holding in the main window.
  // Never silently retarget a draft or turn an add into an edit.
  if(posView.key&&(!current||hasHolding(current)!==posView.editing||(!posView.editing&&current.watched===false))){
    posView.key='';posView.editing=false;current=null;resetInputs=true;
  }
  updateCopyButton();
  const choices=posView.editing?[current]:items.filter(it=>it.watched!==false&&!hasHolding(it));
  sel.disabled=posView.editing||!choices.length;
  const selSig=posView.editing+'|'+choices.map(it=>it.key+':'+posItemLabel(it)+':'+it.watched).join('|');
  if(selSig!==lastPosSelSig || !sel.options.length){
    lastPosSelSig=selSig;
    sel.replaceChildren();
    if(!posView.editing)sel.add(new Option(choices.length?'选择自选标的':'暂无可新增标的',''));
    for(const it of choices){
      const o=document.createElement('option');
      o.value=it.key;
      o.textContent=posItemLabel(it)+' · '+(it.venue||it.source)+(it.watched===false?' [未自选]':'');
      sel.append(o);
    }
  }
  if(sel.value!==posView.key)sel.value=posView.key;
  if(resetInputs||priv!==posView.masked)fillPosInputs(current);
  $('mp-cur-price').textContent='现价 '+(Number.isFinite(current?.price)?fmtPrice(current.price,current):'—');
  updatePosCalc();

  const held=items.filter(hasHolding);
  $('mp-count').textContent=held.length+' 项';
  const list=$('mp-list');
  // A quote between mouse-down and mouse-up must not replace the clicked row.
  const listSig=priv+'|'+state.pricePrecision+'|'+held.map(it=>it.key+':'+posItemLabel(it)+':'+it.pos.qty+':'+it.pos.cost).join(',');
  if(listSig!==lastPosListSig||!list.childElementCount){
    lastPosListSig=listSig;
    buildPositionRows(list,held,priv);
  }
  held.forEach((it,index)=>{
    const row=list.children[index],pnl=row.querySelector('.pos-row-pnl');
    row.classList.toggle('is-active',it.key===posView.key);
    const toC=dispCcyFor(it);
    const total=convertCcy(it.pos.totalPnl,itemCcy(it),toC);
    const color=priv?'':directionColor(total,it.redUp);
    const cls='pos-row-pnl'+(color?' '+color:'');
    const text=priv?'••••':fmtMoney(total,toC,true);
    if(pnl.className!==cls)pnl.className=cls;
    if(pnl.textContent!==text)pnl.textContent=text;
  });
}
function buildPositionRows(list,held,priv){
  list.replaceChildren();
  if(!held.length){
    const em=document.createElement('div');em.className='empty';em.style.padding='18px 8px';
    em.textContent='暂无持仓记录';
    list.append(em);
    return;
  }
  for(const it of held){
    const row=document.createElement('div');
    row.className='pos-row';
    row.onclick=()=>openPosView(it.key,posView.returnToDetail);

    const l=document.createElement('div');l.className='pos-row-l';
    const sym=document.createElement('div');sym.className='pos-row-sym';
    sym.textContent=posItemLabel(it);
    const meta=document.createElement('div');meta.className='pos-row-meta';
    meta.textContent='量 '+(priv?'••':it.pos.qty)+' · 均价 '+(priv?'••••':fmtPrice(it.pos.cost));
    l.append(sym,meta);

    const r=document.createElement('div');r.className='pos-row-r';
    const pnl=document.createElement('span');pnl.className='pos-row-pnl';
    const del=document.createElement('button');del.type='button';del.className='pos-row-del';
    del.textContent='×';del.title='删除 '+posItemLabel(it)+' 持仓';
    del.onclick=e=>{e.stopPropagation();confirmPosRemoval(it.key);};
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
  const {up,down}={...(redUp?{up:pal.r,down:pal.g}:{up:pal.g,down:pal.r}),...state.candleColors};
  const design=state.look&&window.KlyncThemes?.resolve(state.look,state);
  const colors=design&&Object.keys(state.look.colors).length?design.colors:null;
  const cross=colors?{line:{color:colors.crosshair},text:{size:10,backgroundColor:colors.crosshairLabel,color:KlyncThemes.inkOn(colors.crosshairLabel)}}:{text:{size:10}};
  const grid=colors?.grid||(isDark?'rgba(255,255,255,0.05)':'rgba(15,23,42,0.06)');
  const axis=colors?.axis||(isDark?'rgba(255,255,255,0.12)':'rgba(15,23,42,0.12)');
  const txt=colors?.muted||pal.txt;
  miniChart.setStyles({
    grid:{show:true,horizontal:{color:grid,style:'dashed',dashedValue:[2,2]},vertical:{show:false}},
    xAxis:{axisLine:{color:axis},tickLine:{color:axis},tickText:{color:txt,size:10}},
    yAxis:{axisLine:{color:axis},tickLine:{color:axis},tickText:{color:txt,size:10}},
    crosshair:{show:true,horizontal:cross,vertical:cross},
    candle:{
      type:'candle_solid',
      bar:{upColor:up,downColor:down,upBorderColor:up,downBorderColor:down,upWickColor:up,downWickColor:down},
      priceMark:{last:{show:true,upColor:up,downColor:down,noChangeColor:'#64748b',
        ...(design?{text:KlyncThemes.priceText(design)}:{})}},
      tooltip:{
        showRule:'follow_cross',
        offsetLeft:4,offsetTop:4,offsetRight:4,offsetBottom:4,
        title:{show:false},
        legend:{
          size:10,color:txt,marginLeft:4,marginTop:2,marginRight:6,marginBottom:2,
          template:({prev,current})=>{
            if(!current)return [];
            const ref=(prev && Number.isFinite(prev.close) && prev.close>0)?prev.close:current.open;
            const diff=Number.isFinite(ref)&&ref>0?(current.close-ref):0;
            const pct=Number.isFinite(ref)&&ref>0?(diff/ref)*100:0;
            const chgColor=diff>0?up:diff<0?down:'#64748b';
            const absD=Math.abs(diff);
            const dec=absD>=100?2:absD>=1?2:absD>=0.01?3:4;
            const sign=diff>0?'+':diff<0?'-':'';
            const chgText=sign+absD.toFixed(dec)+' ('+(pct>0?'+':'')+pct.toFixed(2)+'%)';
            return [
              {title:'open',value:'{open}'},
              {title:'high',value:'{high}'},
              {title:'low',value:'{low}'},
              {title:'close',value:'{close}'},
              {title:'涨跌：',value:{text:chgText,color:chgColor}},
              {title:'量：',value:'{volume}'}
            ];
          }
        }
      }
    }
  });
}
function disposeMiniChart(){
  clearInterval(miniRefreshTimer);miniRefreshTimer=null;
  clearTimeout(miniHistory?.timer);miniHistory=null;
  if(miniChart && window.klinecharts){
    try{window.klinecharts.dispose($('mb-chart'));}catch{}
  }
  miniChart=null;
}
function openDetailView(item){
  swipedKey=null;
  const isCN=item.source==='ashare';
  const basePer=Array.isArray(item.periods)&&item.periods.length?item.periods:['1d'];
  const supported=isCN?['ts',...basePer.filter(p=>p!=='ts')]:basePer;
  const defaultPer=isCN?'ts':(supported.includes('1h')?'1h':(supported.includes('1d')?'1d':supported[0]));
  detail={key:item.key, source:item.source, symbol:item.symbol, period:defaultPer, periods:supported, bars:[], timeshare:null, reqId:''};
  $('mb-list-view').hidden=true;
  $('mb-detail-view').hidden=false;
  renderDetailHeader();
  requestDetailBars(defaultPer);
}
function closeDetailView(){
  detail=null;
  disposeMiniChart();
  if($('mb-ts')){$('mb-ts').hidden=true;$('mb-ts').replaceChildren();}
  if($('mb-chart'))$('mb-chart').hidden=false;
  $('mb-detail-view').hidden=true;
  $('mb-list-view').hidden=false;
  render();
}
function renderDetailHeader(){
  if(!detail)return;
  updateCopyButton();
  const item=(state.items||[]).find(x=>x.key===detail.key)||{
    key:detail.key,source:detail.source,symbol:detail.symbol,venue:detail.source,price:null,pct:null,redUp:false,pos:null,periods:detail.periods
  };
  const isCNHdr=nameFirst(item);
  $('md-sym').textContent=isCNHdr?(item.name+' '+item.symbol):(item.symbol+(item.name?(' '+item.name):''));
  $('md-venue').textContent=(item.venue||item.source)+(item.session?(' · '+item.session):'');
  const hasPos=hasHolding(item);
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

  const {dir,text}=quoteMove(item);
  $('md-price').textContent=fmtPrice(item.price,item);
  $('md-pct').className='pct-pill'+(dir!=='flat'?' '+dir:'');
  $('md-pct').textContent=text;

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
    l.textContent=priv?'持仓成本 •••• ×••':('持仓成本 '+fmtPrice(item.pos.cost)+' ×'+item.pos.qty);
    const toC=dispCcyFor(item);
    const dispTot=convertCcy(item.pos.totalPnl,itemCcy(item),toC);
    const r=document.createElement('span');
    r.textContent=priv?'盈亏 ••••':(fmtMoney(dispTot,toC,true)+(Number.isFinite(item.pos.totalPct)?(' ('+fmtPct(item.pos.totalPct)+')'):''));
    posBar.append(l,r);
    posBar.onclick=()=>openPosView(item.key,true);
  }else{
    posBar.hidden=true;
  }

  const aucBar=$('md-auction');
  if(aucBar){
    const a=item.auction;
    if(a && (item.session==='竞价'||item.session==='待开'||item.session==='尾盘竞价')){
      aucBar.hidden=false;
      aucBar.replaceChildren();
      const r1=document.createElement('div');r1.className='auc-row';
      const bdg=document.createElement('span');bdg.className='auc-badge';
      bdg.textContent=item.session+(a.time?(' '+a.time):'');
      const mv=document.createElement('span');
      mv.textContent='匹配 '+(a.matchedVol||0)+' 手';
      r1.append(bdg,mv);
      const r2=document.createElement('div');r2.className='auc-row';
      const ub=Number(a.unmatchedBid)||0, ua=Number(a.unmatchedAsk)||0;
      const l2=document.createElement('span');l2.textContent='买未匹 '+ub+' 手';
      const rt2=document.createElement('span');rt2.textContent='卖未匹 '+ua+' 手';
      r2.append(l2,rt2);
      aucBar.append(r1,r2);
      if(ub>0||ua>0){
        const meter=document.createElement('div');meter.className='auc-meter';
        const buyPct=Math.round((ub/(ub+ua))*100);
        const mb=document.createElement('span');mb.className='auc-buy';mb.style.width=buyPct+'%';
        const ms=document.createElement('span');ms.className='auc-sell';ms.style.width=(100-buyPct)+'%';
        meter.append(mb,ms);
        aucBar.append(meter);
      }
    }else{
      aucBar.hidden=true;
    }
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
  disposeMiniChart();
  detail.bars=[];detail.timeshare=null;detail.push=null;detail.refreshAt=0;detail.historyRetryAt=0;
  detail.period=per;
  detail.reqId='mb_'+(++reqSeq);
  renderDetailHeader();
  $('md-overlay').textContent=per==='ts'?'正在加载分时…':'正在加载 K 线…';
  $('md-overlay').hidden=false;
  post({action:'load_chart',reqId:detail.reqId,source:detail.source,symbol:detail.symbol,period:per});
}
function renderTimeshareChart(ts, item){
  const wrap=$('mb-ts');
  if(!wrap)return;
  const rawPts=Array.isArray(ts?.points)?ts.points.map(p=>({...p})):[];
  const preClose=Number(item?.prev)||Number(ts?.preClose)||0;
  const isPreAuction=ts?.phase==='pre_auction' || item?.session==='待竞价';
  if(isPreAuction && !rawPts.length){
    wrap.hidden=true;
    if($('mb-chart'))$('mb-chart').hidden=true;
    disposeMiniChart();
    $('md-overlay').textContent='等待 09:15 集合竞价'+(preClose>0?(' · 昨收 '+fmtPrice(preClose,item)):'');
    $('md-overlay').hidden=false;
    return;
  }
  // 若实时竞价/盘中价格比最新分时点更新，自动同步到末端点位
  if(!isPreAuction && Number.isFinite(item?.price)&&item.price>0){
    const tNow=item.auction?.time?item.auction.time.slice(0,5):'实时';
    if(!rawPts.length){
      rawPts.push({time:tNow,price:item.price,avg:item.price,volume:0,isAuction:Boolean(item.session)});
    }else{
      const last=rawPts[rawPts.length-1];
      if(last.time===tNow || tNow==='实时') last.price=item.price;
      else rawPts.push({time:tNow,price:item.price,avg:last.avg||item.price,volume:0,isAuction:item.session==='竞价'});
    }
  }
  if(!rawPts.length){
    wrap.hidden=true;
    $('md-overlay').textContent='暂无今日分时数据';
    $('md-overlay').hidden=false;
    return;
  }
  $('md-overlay').hidden=true;
  if($('mb-chart'))$('mb-chart').hidden=true;
  disposeMiniChart();
  wrap.hidden=false;

  const isAuctionOnly=rawPts.every(p=>p.isAuction);
  const W=332, H=210, padL=6, padR=46, padT=22, padB=18;
  const plotW=W-padL-padR, plotH=H-padT-padB;

  const prices=rawPts.map(p=>p.price).concat(rawPts.map(p=>p.avg).filter(Number.isFinite));
  if(preClose>0)prices.push(preClose);
  const maxP=Math.max(...prices), minP=Math.min(...prices);
  const half=preClose>0?Math.max(Math.abs(maxP-preClose),Math.abs(minP-preClose),preClose*0.004):(Math.max(maxP-minP,maxP*0.005)/2);
  const hi=preClose>0?(preClose+half*1.12):(maxP+half*0.2);
  const lo=preClose>0?(preClose-half*1.12):(minP-half*0.2);
  const span=Math.max(hi-lo,1e-6);

  const timeSlot=hhmm=>{
    const m=String(hhmm||'').match(/^(\d{2}):(\d{2})$/);
    if(!m)return null;
    const mins=Number(m[1])*60+Number(m[2]);
    if(isAuctionOnly)return Math.max(0,Math.min(10,mins-(9*60+15)));
    if(mins<=9*60+25)return Math.max(0,mins-(9*60+15)); // 0..10 (竞价区)
    if(mins<9*60+30)return 10;
    if(mins<=11*60+30)return 11+(mins-(9*60+30));       // 11..131
    if(mins<13*60)return 131;
    return Math.min(251,131+(mins-13*60));              // 131..251
  };
  const totalSlots=isAuctionOnly?10:251;
  const xOf=(p,idx)=>{
    const sl=timeSlot(p.time);
    const ratio=sl!==null?(sl/totalSlots):(rawPts.length>1?idx/(rawPts.length-1):0.5);
    return padL+ratio*plotW;
  };
  const yOf=v=>padT+((hi-v)/span)*plotH;

  const lastPt=rawPts[rawPts.length-1];
  const redUp=!!item?.redUp;
  const lineCol=!(preClose>0)||lastPt.price===preClose?'var(--muted)':
    (lastPt.price>preClose)!==redUp?'#10d98e':'#f23645';
  const aucEndX=isAuctionOnly?(padL+plotW):(padL+(10/totalSlots)*plotW);

  const ptsXY=rawPts.map((p,i)=>({x:xOf(p,i),y:yOf(p.price),ay:yOf(p.avg||p.price),p}));
  const poly=ptsXY.map(o=>o.x.toFixed(1)+','+o.y.toFixed(1)).join(' ');
  const area=poly+' '+ptsXY[ptsXY.length-1].x.toFixed(1)+','+(padT+plotH).toFixed(1)+' '+ptsXY[0].x.toFixed(1)+','+(padT+plotH).toFixed(1);
  const avgPts=ptsXY.filter(o=>!o.p.isAuction);
  const avgPoly=avgPts.length>=2?avgPts.map(o=>o.x.toFixed(1)+','+o.ay.toFixed(1)).join(' '):'';
  const yPre=preClose>0?yOf(preClose):null;
  const gid='tsg_'+(++sparkSeq);

  const xLabels=isAuctionOnly
    ? [[padL,'09:15'],[padL+plotW*0.5,'09:20'],[padL+plotW,'09:25 竞价']]
    : [[padL,'09:15'],[padL+plotW*0.52,'11:30/13:00'],[padL+plotW,'15:00']];

  const hiPct=preClose>0?((hi/preClose-1)*100):null;
  const loPct=preClose>0?((lo/preClose-1)*100):null;
  const endPt=ptsXY[ptsXY.length-1];

  wrap.innerHTML=`
    <div class="ts-tip" id="ts-tip">
      <span>${isAuctionOnly?'集合竞价分时 (09:15-09:25)':'日内分时 (含竞价)'} · ${lastPt.time}</span>
      <strong>${fmtPrice(lastPt.price,item)}${preClose>0?' ('+fmtPct((lastPt.price/preClose-1)*100)+')':''}</strong>
    </div>
    <svg class="ts-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${lineCol}" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="${lineCol}" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      <rect x="${padL}" y="${padT}" width="${Math.max(4,aucEndX-padL).toFixed(1)}" height="${plotH}" fill="rgba(245,158,11,0.08)"/>
      ${!isAuctionOnly?`<line x1="${aucEndX.toFixed(1)}" y1="${padT}" x2="${aucEndX.toFixed(1)}" y2="${padT+plotH}" stroke="rgba(245,158,11,0.35)" stroke-dasharray="2 2" stroke-width="1"/>`:''}
      ${yPre!==null?`<line x1="${padL}" y1="${yPre.toFixed(1)}" x2="${padL+plotW}" y2="${yPre.toFixed(1)}" stroke="rgba(148,163,184,0.45)" stroke-dasharray="3 3" stroke-width="1"/>`:''}
      <polygon points="${area}" fill="url(#${gid})"/>
      <polyline points="${poly}" fill="none" stroke="${lineCol}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>
      ${avgPoly?`<polyline points="${avgPoly}" fill="none" stroke="#f59e0b" stroke-width="1.15" stroke-opacity="0.88"/>`:''}
      <circle cx="${endPt.x.toFixed(1)}" cy="${endPt.y.toFixed(1)}" r="2.8" fill="${lineCol}"/>
      <line id="ts-cx" x1="0" y1="${padT}" x2="0" y2="${padT+plotH}" stroke="rgba(148,163,184,0.45)" stroke-dasharray="2 2" stroke-width="1" visibility="hidden"/>
      <circle id="ts-dot" cx="0" cy="0" r="3" fill="${lineCol}" visibility="hidden"/>
      <text x="${W-4}" y="${padT+8}" text-anchor="end" font-size="9.5" fill="var(--muted)">${fmtPrice(hi,item)}</text>
      ${yPre!==null?`<text x="${W-4}" y="${(yPre+3).toFixed(1)}" text-anchor="end" font-size="9.5" fill="var(--muted)">${fmtPrice(preClose,item)}</text>`:''}
      <text x="${W-4}" y="${padT+plotH-2}" text-anchor="end" font-size="9.5" fill="var(--muted)">${fmtPrice(lo,item)}</text>
      ${hiPct!==null?`<text x="${padL+3}" y="${padT+9}" font-size="9" fill="var(--muted)">${fmtPct(hiPct)}</text>`:''}
      ${loPct!==null?`<text x="${padL+3}" y="${padT+plotH-3}" font-size="9" fill="var(--muted)">${fmtPct(loPct)}</text>`:''}
      ${xLabels.map(([lx,lt],idx)=>`<text x="${lx.toFixed(1)}" y="${H-4}" text-anchor="${idx===0?'start':idx===xLabels.length-1?'end':'middle'}" font-size="9.5" fill="var(--muted)">${lt}</text>`).join('')}
    </svg>`;

  const svg=wrap.querySelector('.ts-svg');
  const tip=wrap.querySelector('#ts-tip');
  const cx=wrap.querySelector('#ts-cx');
  const dot=wrap.querySelector('#ts-dot');
  svg.onmousemove=e=>{
    const r=svg.getBoundingClientRect();
    const mx=((e.clientX-r.left)/r.width)*W;
    let best=ptsXY[0], bestD=Infinity;
    for(const o of ptsXY){const d=Math.abs(o.x-mx);if(d<bestD){bestD=d;best=o;}}
    cx.setAttribute('x1',best.x.toFixed(1));cx.setAttribute('x2',best.x.toFixed(1));cx.setAttribute('visibility','visible');
    dot.setAttribute('cx',best.x.toFixed(1));dot.setAttribute('cy',best.y.toFixed(1));dot.setAttribute('visibility','visible');
    const pPct=preClose>0?(' ('+fmtPct((best.p.price/preClose-1)*100)+')'):'';
    tip.innerHTML=`<span>${best.p.isAuction?'竞价 ':'分时 '}${best.p.time}${!best.p.isAuction&&best.p.avg?' · 均 '+fmtPrice(best.p.avg,item):''}</span><strong>${fmtPrice(best.p.price,item)}${pPct}</strong>`;
  };
  svg.onmouseleave=()=>{
    cx.setAttribute('visibility','hidden');dot.setAttribute('visibility','hidden');
    tip.innerHTML=`<span>${isAuctionOnly?'集合竞价分时 (09:15-09:25)':'日内分时 (含竞价)'} · ${lastPt.time}</span><strong>${fmtPrice(lastPt.price,item)}${preClose>0?' ('+fmtPct((lastPt.price/preClose-1)*100)+')':''}</strong>`;
  };
}
function requestMiniHistory(before,callback){
  if(Date.now()<detail.historyRetryAt){
    callback([],{forward:true,backward:false});
    return;
  }
  // KLineChart serializes forward requests. Give each page its own ID so a late
  // page cannot be mistaken for initial data, a live refresh, or a retry.
  const reqId='mb_'+(++reqSeq);
  const timer=setTimeout(()=>finishMiniHistory({reqId,error:true}),20000);
  miniHistory={reqId,before,callback,timer};
  post({action:'load_chart',reqId,source:detail.source,symbol:detail.symbol,period:detail.period,before});
}
function finishMiniHistory(payload){
  if(!miniHistory||miniHistory.reqId!==payload.reqId)return;
  const {before,callback,timer}=miniHistory;
  clearTimeout(timer);miniHistory=null;
  if(payload.error||payload.before!==before||!Array.isArray(payload.bars)){
    detail.historyRetryAt=Date.now()+2000;
    flashStatus('历史加载失败');
    callback([],{forward:true,backward:false});
    return;
  }
  const bars=payload.bars.filter(b=>b.timestamp<before);
  detail.bars=bars.concat(detail.bars);
  detail.more=bars.length>0&&!!payload.more;
  callback(bars,{forward:detail.more,backward:false});
}
function refreshMiniBars(){
  if(!detail?.push||document.hidden||posView||detail.period==='ts')return;
  if(Date.now()-detail.refreshAt<15000)return;
  detail.refreshAt=Date.now();
  post({action:'load_chart',refresh:true,reqId:detail.reqId,source:detail.source,symbol:detail.symbol,period:detail.period});
}
function pushMiniBar(bar){
  const last=detail?.bars.at(-1);
  if(!detail?.push||!last||!Number.isFinite(bar?.timestamp)||bar.timestamp<last.timestamp)return;
  if(bar.timestamp===last.timestamp)detail.bars[detail.bars.length-1]=bar;
  else detail.bars.push(bar);
  detail.push(bar);
}
function syncMiniPrice(item){
  const last=detail?.bars.at(-1);
  if(!last||!item||item.session||item.displayOnly||!Number.isFinite(item.price)||item.price===last.close)return;
  // 到达下一个周期后等待行情源确认新柱。盘外报价只显示在标题。
  const span=Number.parseInt(detail.period,10)*({m:60000,h:3600000,d:86400000,w:604800000}[detail.period.at(-1)]||0);
  if(span && item.quoteAt>=last.timestamp+span){
    refreshMiniBars();return;
  }
  pushMiniBar({...last,close:item.price,high:Math.max(last.high,item.price),low:Math.min(last.low,item.price)});
}
window.onMenuBarChartData=payload=>{
  if(!detail||!payload)return;
  if(miniHistory&&payload.reqId===miniHistory.reqId)return finishMiniHistory(payload);
  if(payload.reqId!==detail.reqId)return;
  if(payload.refresh){
    if(!detail.push||detail.period!==payload.period)return;
    if(payload.error||!payload.bars?.length){
      $('md-ohlc').textContent='K 线刷新失败，将自动重试';return;
    }
    for(const bar of payload.bars)pushMiniBar(bar);
    renderDetailHeader();
    return;
  }
  if(Array.isArray(payload.periods)&&payload.periods.length)detail.periods=payload.periods;
  detail.period=payload.period||detail.period;
  if(detail.period==='ts' && payload.timeshare){
    detail.timeshare=payload.timeshare;
    detail.bars=[];
    renderDetailHeader();
    const item=(state.items||[]).find(x=>x.key===detail.key);
    renderTimeshareChart(detail.timeshare,item);
    return;
  }
  if($('mb-ts'))$('mb-ts').hidden=true;
  if($('mb-chart'))$('mb-chart').hidden=false;
  detail.bars=Array.isArray(payload.bars)?payload.bars:[];
  detail.more=!!payload.more;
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
  miniChart.setBarSpace(detail.period==='12M'?18:7);
  miniChart.setOffsetRightDistance(12);
  const current=detail;
  const bars=current.bars;
  miniChart.setSymbol({ticker:detail.symbol,pricePrecision:resolveMiniPrecision(bars.at(-1)?.close,item),volumePrecision:2});
  const units={m:'minute',h:'hour',d:'day',w:'week',M:'month'};
  const spec=/^(\d+)([mhdwM])$/.exec(detail.period);
  miniChart.setPeriod(spec?{span:Number(spec[1]),type:units[spec[2]]}:{span:1,type:'day'});
  miniChart.setDataLoader({
    getBars({type,timestamp,callback}){
      if(type==='init')callback([...current.bars],{forward:current.more,backward:false});
      else if(type==='forward'&&current.more)requestMiniHistory(timestamp,callback);
      else callback([],false);
    },
    subscribeBar({callback}){current.push=callback;},
    unsubscribeBar(){current.push=null;}
  });
  syncMiniPrice(item);
  renderDetailHeader();
  miniRefreshTimer=setInterval(refreshMiniBars,15000);
};

/* ============ 列表渲染（支持锁定开关、右键左滑删、行/标签拖拽排序与跨组归类） ============ */
function render(){
  if(window.KlyncThemes){
    const base=KlyncThemes.validBase(state.theme)?state.theme:'black';
    try{state.look=KlyncThemes.validate(state.look);}
    catch{state.look=KlyncThemes.builtin(base);}
    KlyncThemes.paint(document.documentElement,state.look,state);
  }
  document.documentElement.dataset.theme=state.theme||'black';
  paintBrandLogo();
  paintLockIcon();
  $('mb-pin').setAttribute('aria-pressed',String(!!state.pinned));
  const tMode=state.tickerMode||(state.showPrice?'pin':'off');
  for(const b of document.querySelectorAll('.seg-btn')){
    b.setAttribute('aria-pressed',String(b.dataset.ticker===tMode));
  }
  if(!statusFlashTimer){
    $('mb-time').textContent=copyPending?'复制中…':(state.updatedAt?state.updatedAt.slice(0,8):'LIVE');
  }
  if(mbDrag)return;
  if(posView){
    renderPosView(false);
    return;
  }
  if(detail){
    const item=(state.items||[]).find(x=>x.key===detail.key);
    if(miniChart && item){
      applyMiniChartStyles(!!item.redUp);
      syncMiniPrice(item);
    }
    renderDetailHeader();
    return;
  }

  updateCopyButton();
  const locked=!!state.locked;
  const allGroups=[{id:'all',name:'全部'},...(state.groups||[])];
  if(!allGroups.some(g=>g.id===selectedGroup))selectedGroup='all';
  const listEl=$('mb-list'), filter=query.trim();
  // 共用一个滚动容器。切换前记住原列表的位置，搜索结果只在同一次搜索内复用。
  const switching=renderedGroup!==selectedGroup || renderedFilter!==filter;
  if(switching){
    const outgoing=renderedFilter?searchOffsets:groupOffsets;
    outgoing.set(renderedGroup,Math.max(0,listEl.scrollTop));
    if(renderedFilter!==filter)searchOffsets.clear();
    renderedGroup=selectedGroup;
    renderedFilter=filter;
  }
  const tabSig=selectedGroup+'|'+locked+'|'+allGroups.map(g=>g.id+':'+g.name+':'+itemsForGroup(g.id).length).join(',');
  if(tabSig!==lastTabSig){
    lastTabSig=tabSig;
    const ids=new Set(allGroups.map(g=>g.id));
    for(const offsets of [groupOffsets,searchOffsets]){
      for(const id of offsets.keys())if(!ids.has(id))offsets.delete(id);
    }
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
  const holdingItems=selectedGroup==='all'&&!query.trim()?state.items:items;
  const held=holdingItems.filter(hasHolding);
  const moves=items.map(quoteMove);
  const buckets={up:[],down:[],flat:[],missing:[]};
  moves.forEach((move,i)=>buckets[move.kind].push(items[i]));
  const priv=!!state.privacyMode;

  // Keep the pressed button and its ancestors mounted across incoming quote updates.
  const k1=$('mb-today'),k2=$('mb-total'),v1=$('mb-today-value'),v2=$('mb-total-value');
  k2.onclick=()=>openPosView();
  $('mb-pnl-controls').hidden=!held.length;
  $('mb-count').hidden=!!held.length;
  $('mb-count').textContent=held.length?'':items.length+' 标的';
  $('mb-pos-note').textContent=held.length?'本机计算':'支持所有自选';
  $('mb-pos-link').textContent=held.length?'管理持仓 ›':'全部持仓 ›';
  v2.style.fontSize=held.length?'':'14px';
  const activeGrpLabel=(allGroups.find(g=>g.id===selectedGroup)||allGroups[0]).name;

  // Partial quotes can change the amounts, never the meaning of red and green.
  const common=sharedRedUp(held);
  const pnlRedUp=common??(state.mixedPnlRedUp!==false);
  if(held.length){
    const ccyPref=state.pnlCurrency||'native';
    const uniqC=new Set(held.map(x=>itemCcy(x)));
    const sumCcy=ccyPref==='native'?(uniqC.size===1?[...uniqC][0]:'CNY'):ccyPref;
    const sumFor=field=>{
      const ready=held.filter(x=>Number.isFinite(x.pos[field]));
      const sum=ready.length?ready.reduce((s,x)=>s+convertCcy(x.pos[field],itemCcy(x),sumCcy),0):null;
      const note=!priv&&ready.length<held.length?' ('+ready.length+'/'+held.length+')':'';
      return [sum,note,priv?'':directionColor(sum,pnlRedUp)];
    };
    const [todaySum,todayNote,todayColor]=sumFor('todayPnl');
    const [totalSum,totalNote,totalColor]=sumFor('totalPnl');
    updatePnlControls($('mb-ccy'),$('mb-eye'));
    $('mb-today-title').textContent='今日盈亏'+todayNote+' · '+activeGrpLabel;
    $('mb-total-title').textContent='累计盈亏'+totalNote;
    $('mb-total-chip').textContent=held.length+' 仓';
    const hint=common===null&&!priv?'混合持仓 · '+(pnlRedUp?'红盈绿亏':'绿盈红亏')+'，可在「图表外观」中更改':'';
    updateSummaryValue(v1,priv?'••••':fmtMoney(todaySum,sumCcy,true),todayColor,hint);
    updateSummaryValue(v2,priv?'••••':fmtMoney(totalSum,sumCcy,true),totalColor,hint);
  }else{
    const hasCnAuc=items.some(x=>x.session==='竞价'||x.session==='待开'||x.session==='尾盘竞价');
    $('mb-today-title').textContent=hasCnAuc?'盘面强弱 · 竞价中':'盘面强弱';
    $('mb-total-title').textContent='本地持仓';
    $('mb-total-chip').textContent='本机隐私';
    updateSummaryValue(v1,buckets.up.length+' 涨 · '+buckets.down.length+' 跌');
    updateSummaryValue(v2,'点任意标的 ＋持');
  }
  k1.querySelector('.kpi-foot').replaceWith(breadthFooter(items,buckets,held.length>0,!priv&&pnlRedUp));

  const listSig=selectedGroup+'|'+locked+'|'+filter+'|'+items.map(it=>it.key+':'+(hasHolding(it)?1:0)+':'+(it.name||'')).join(',');
  if(listSig===lastListSig && items.length && listEl.children.length===items.length){
    // 每秒行情推送原地更新价格、涨跌与走势，不销毁 DOM，零闪烁且不断左滑/滚动状态
    for(let i=0;i<items.length;i++){
      const it=items[i], wrap=listEl.children[i];
      if(!wrap || wrap.dataset.key!==it.key){lastListSig='';break;}
      const {dir,text}=moves[i];
      const card=wrap.querySelector('.item');
      if(card)card.className='item'+(dir==='up'?' is-up':dir==='down'?' is-down':'');
      const pr=wrap.querySelector('.price');
      if(pr){const txt=fmtPrice(it.price,it);if(pr.textContent!==txt)pr.textContent=txt;}
      const pc=wrap.querySelector('.pct-pill');
      if(pc){
        const cls='pct-pill'+(dir!=='flat'?' '+dir:'');
        if(pc.className!==cls)pc.className=cls;
        if(pc.textContent!==text)pc.textContent=text;
      }
      const sub=wrap.querySelector('.sub-line');
      if(sub){
        const isCN=nameFirst(it);
        const mainTxt=isCN?it.name:it.symbol, auxTxt=isCN?it.symbol:it.name, shortMain=(mainTxt||'').length<=6;
        const vTxt=it.venue||it.source, gTxt=it.groupTag||'自选';
        const baseSub=(auxTxt && (isCN || !shortMain))?(auxTxt+' · '+vTxt):(vTxt.replace(/\s+/g,'')===gTxt.replace(/\s+/g,'')?vTxt:(vTxt+' · '+gTxt));
        const subTxt=fmtAuctionSub(it,baseSub);
        if(sub.textContent!==subTxt)sub.textContent=subTxt;
      }
      const sp=wrap.querySelector('.spark');
      const spRef=it.source==='ashare'?it.prev:null;
      const spArr=it.spark||[];
      const spSig=dir+':'+spArr.length+':'+(spArr[0]??'')+':'+(spArr[spArr.length>>1]??'')+':'+(spArr.at(-1)??'')+':'+(spRef??'');
      if(sp && sp.dataset.spSig!==spSig){sp.dataset.spSig=spSig;sp.innerHTML=sparkSvg(spArr,dir,spRef);}
    }
    if(lastListSig===listSig)return;
  }
  lastListSig=listSig;
  const offsets=filter?searchOffsets:groupOffsets;
  const top=switching?(offsets.get(selectedGroup)??0):listEl.scrollTop;
  listEl.replaceChildren();
  if(!items.length){
    const empty=document.createElement('div');
    empty.className='empty';
    empty.textContent=query?'未找到匹配的自选标的':'当前分组暂无自选标的';
    listEl.append(empty);
    listEl.scrollTop=0;
    return;
  }

  for(const [i,it] of items.entries()){
    const {dir,text}=moves[i];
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
    const isCN=nameFirst(it);
    const mainTxt=isCN?it.name:it.symbol;
    const auxTxt=isCN?it.symbol:it.name;
    const sym=document.createElement('span');sym.className='sym';sym.textContent=mainTxt;
    symLine.append(sym);
    const shortMain=(mainTxt||'').length<=6;
    if(auxTxt && !isCN && shortMain){
      const cn=document.createElement('span');cn.className='cn-name';cn.textContent=auxTxt;
      symLine.append(cn);
    }
    const hasPos=hasHolding(it);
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
    sub.textContent=fmtAuctionSub(it,baseSub);
    left.append(symLine,sub);

    const sp=document.createElement('div');sp.className='spark';
    const spRef=it.source==='ashare'?it.prev:null;
    const spArr=it.spark||[];
    sp.dataset.spSig=dir+':'+spArr.length+':'+(spArr[0]??'')+':'+(spArr[spArr.length>>1]??'')+':'+(spArr.at(-1)??'')+':'+(spRef??'');
    sp.innerHTML=sparkSvg(spArr,dir,spRef);

    const right=document.createElement('div');right.className='col-r';
    const pr=document.createElement('div');pr.className='price';pr.textContent=fmtPrice(it.price,it);
    const pc=document.createElement('div');pc.className='pct-pill'+(dir!=='flat'?' '+dir:'');pc.textContent=text;
    right.append(pr,pc);

    card.append(left,sp,right);
    wrap.append(delBtn,card);
    listEl.append(wrap);
  }
  listEl.scrollTop=top;
}

window.renderMenuBar=payload=>{
  if(!payload||typeof payload!=='object')return;
  state={...state,...payload};
  $('mb-refresh').classList.remove('spinning');
  render();
  if(detail && detail.period==='ts' && detail.timeshare){
    const cur=(state.items||[]).find(x=>x.key===detail.key);
    if(cur){
      // 从「待竞价」跨入 09:15「竞价」或开盘时自动重拉分时
      if(detail.timeshare.phase==='pre_auction' && cur.session && cur.session!=='待竞价'){
        detail.timeshare.phase='';
        requestDetailBars('ts');
      }else{
        renderTimeshareChart(detail.timeshare,cur);
      }
    }
  }
};

function flashStatus(msg){
  clearTimeout(statusFlashTimer);
  $('mb-time').textContent=msg;
  statusFlashTimer=setTimeout(()=>{statusFlashTimer=null;render();},1800);
}

$('mb-back').onclick=closeDetailView;
$('mp-back').onclick=closePosView;
$('mb-ccy').onclick=$('mp-ccy').onclick=cyclePnlCurrency;
$('mb-eye').onclick=$('mp-eye').onclick=()=>{
  if(!window.klyncTray){state.privacyMode=!state.privacyMode;render();}
  post({action:'toggle_privacy'});
};
$('mp-new').onclick=()=>openPosView(null,posView.returnToDetail);
$('mp-sym').onchange=e=>{
  posView.key=e.target.value;
  renderPosView(true);
  if(posView.key)$('mp-qty').focus();
};
$('mp-qty').oninput=$('mp-cost').oninput=()=>{if(posView)posView.error='';updatePosCalc();};
bindFastAction($('mp-fill-price'),()=>{
  const it=(state.items||[]).find(x=>x.key===posView?.key);
  if(it&&Number.isFinite(it.price)){$('mp-cost').value=String(it.price);$('mp-cost').oninput();$('mp-cost').focus();}
});
const saveInlinePos=()=>{
  if(!posView?.key || state.privacyMode)return;
  const qty=Number($('mp-qty').value), cost=Number($('mp-cost').value);
  if(!Number.isFinite(qty)||qty<=0||$('mp-qty').validity.badInput){
    posView.error='持仓数量须为正数。';updatePosCalc();$('mp-qty').focus();return;
  }
  if(!Number.isFinite(cost)||cost<0||$('mp-cost').validity.badInput){
    posView.error='持仓均价须为非负数。';updatePosCalc();$('mp-cost').focus();return;
  }
  posView.error='';
  const it=(state.items||[]).find(x=>x.key===posView.key);
  if(!it)return;
  const val=Number.isFinite(it.price)?it.price*qty:null;
  const tot=(Number.isFinite(it.price)&&cost>0)?(it.price-cost)*qty:null;
  const pct=(Number.isFinite(it.price)&&cost>0)?((it.price/cost-1)*100):null;
  const today=Number.isFinite(it.price)&&Number.isFinite(it.prev)?(it.price-it.prev)*qty:null;
  it.pos={qty,cost,value:val,todayPnl:today,totalPnl:tot,totalPct:pct,currency:itemCcy(it)};
  post({action:'save_position',key:posView.key,qty,cost});
  lastPosSelSig='';lastPosListSig='';
  renderPosView(false);
  if(!posView.editing)$('mp-sym').focus();
  flashStatus('已保存 '+posItemLabel(it)+' ✓');
};
bindFastAction($('mp-save'),saveInlinePos);
$('mp-clear').onclick=()=>confirmPosRemoval(posView?.key);
$('mp-qty').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();saveInlinePos();}};
$('mp-cost').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();saveInlinePos();}};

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
let copyPending=false,copyTimer;
function copyRequest(){
  // Only the list may copy holdings. A missing selection must never broaden the scope.
  if(!posView && !detail)return state.items?.length?{action:'copy_ai_snapshot'}:null;
  const target=state.items?.find(it=>it.key===(posView||detail).key);
  if(!target)return null;
  const periods=target.periods||[];
  const period=detail?.key===target.key?detail.period:(periods.includes('1d')?'1d':periods[0]||'1d');
  return {action:'copy_symbol_snapshot',source:target.source,symbol:target.symbol,period};
}
function updateCopyButton(){
  const btn=$('mb-copy-ai'), req=copyRequest();
  let title='暂无可复制的行情';
  if(req?.action==='copy_ai_snapshot'){
    title='复制全部自选与持仓快照'+(state.privacyMode?'（已隐藏持仓金额）':'');
  }else if(req){
    const per=req.period==='ts'?'日线':(periodLabels[req.period]||req.period)+' K 线';
    title='复制 '+req.symbol+' 的最新价、近 60 根 '+per+' 和指标，不含持仓';
  }
  btn.title=title;
  btn.setAttribute('aria-label',title);
  btn.disabled=!req||copyPending;
}
$('mb-copy-ai').onclick=()=>{
  const req=copyRequest();
  if(!req||copyPending)return;
  copyPending=true;
  updateCopyButton();
  flashStatus('复制中…');
  if(window.klyncTray){
    // Windows resolves only the matching request ID, including on timeout.
    window.klyncTray.copySnapshot(req).then(window.onMenuCopyResult,()=>window.onMenuCopyResult(false));
  }else{
    copyTimer=setTimeout(()=>window.onMenuCopyResult(null),20000);
    post(req);
  }
};
window.onMenuCopyResult=ok=>{
  if(!copyPending)return;
  clearTimeout(copyTimer);
  copyPending=false;
  updateCopyButton();
  flashStatus(ok===true?'已复制 ✓':ok===null?'未收到复制结果':'复制失败');
};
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
  if($('mp-confirm').open)return;
  if(!$('mb-more-menu').hidden){$('mb-more-menu').hidden=true;return;}
  if(swipedKey){setSwipedKey(null);return;}
  if(posView){closePosView();return;}
  if(detail){closeDetailView();return;}
  if(!$('mb-search-wrap').hidden){$('mb-search-btn').click();}
});
$('m-open-main').onclick=()=>{$('mb-more-menu').hidden=true;post({action:'open_main'});};
$('m-portfolio').onclick=()=>{$('mb-more-menu').hidden=true;openPosView(null,Boolean(detail));};
window.klyncUpdateState=state=>{
  const version=state?.busy?'':state?.available||'';
  $('mb-more-btn').classList.toggle('update-dot',!!version);
  const entry=$('m-update');
  entry.disabled=state?.enabled===false||!!state?.busy;
  entry.firstElementChild.textContent=state?.busy?'正在更新…':version?'查看更新':'检查更新…';
  entry.lastElementChild.textContent=version;
};
$('m-update').onclick=()=>{$('mb-more-menu').hidden=true;post({action:'check_update'});};
$('m-settings').onclick=()=>{$('mb-more-menu').hidden=true;post({action:'open_settings'});};
$('m-quit').onclick=()=>post({action:'quit'});

render();
post({action:'ready'});
