'use strict';
// The chart supplies market data. All balances, reservations and fills stay in the paper ledger.
window.paperDesk=(()=>{
  const el=id=>document.getElementById(id);
  const dock=el('paper-desk'),head=el('paper-head'),main=el('paper-main'),grip=el('paper-grip'),toggle=el('paper-btn');
  const quotes=new Map(),books=new Map(),versions=new Map(),matching=new Set();
  // Revisions above Number.MAX_SAFE_INTEGER arrive as exact decimal strings.
  const version=data=>BigInt(data.revision);
  const stocks={ashare:['CNY',/^(?:60[0135]|688|00[0-3]|30[01])[0-9]{3}$/],hkstock:['HKD',/^\d{5}$/],alpaca:['USD',/^[A-Z][A-Z0-9.-]{0,11}$/]};
  const units=['USDT','USD','CNY','HKD','USDC'];
  const labels={USDT:'USDT · 现货',USD:'USD · 美股 / 现货',CNY:'CNY · 沪深 A 股',HKD:'HKD · 港股',USDC:'USDC · 现货'};
  const empty=()=>{};
  const isIndex=a=>a && ((a.source==='ashare' && /^(SH000|SZ399|399)/.test(a.symbol)) ||
    (a.source==='hkstock' && ['HSI','HSCEI','HSTECH'].includes(a.symbol)));
  const node=(cls,text,tag='div')=>element(tag,text,'pd-'+cls);
  const fmt=(x,d=8,min=0)=>Number(x).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:min});
  const money=x=>fmt(x,8,2);
  const clock=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
  const stamp=t=>practice?practiceStamp(t,view.zone):new Date(t).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})+' '+clock(t);
  const venue=a=>venueShort[a.source]||a.source;
  const base=a=>a?.symbol?.split('/')[0]||'';
  const assetLabel=a=>formatAssetLabel(a.source,a.symbol);
  const stock=a=>!!a && Object.hasOwn(stocks,a.source);
  const unit=a=>stock(a)?'股':base(a);
  const sideText=side=>side==='buy'?'买入':'卖出';
  const kindText=kind=>kind==='limit'?'限价':'市价';
  // Keep the shortest quoted decimal. Forcing toFixed(12) on e.g. 60000.12 adds a synthetic tail.
  function decimal(n,places){
    const s=String(n);
    if(!/[eE]/.test(s) && (s.split('.')[1]?.length||0)<=places)return s;
    return Number(n).toFixed(places).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
  }
  function currency(a){
    if(!a)return '';
    if(stock(a))return stocks[a.source][1].test(a.symbol)?stocks[a.source][0]:'';
    if(['binance','okx','kraken'].includes(a.source))return a.symbol.match(/^[A-Z0-9]{1,20}\/(USDT|USDC|USD)$/)?.[1]||'';
    return '';
  }
  const fresh=a=>{
    if(practice)return a&&assetKey(a)===assetKey(practice.asset)?practice.quote():null;
    if(!a||!markets[a.source]||replayState?.active)return null;
    const q=quotes.get(assetKey(a)),age=Date.now()-q?.at;
    return age>=0 && age<=15000?q:null;
  };
  function stockStatus(){
    if(!stock(asset)||!currency(asset)||currency(asset)!==ccy)return null;
    return state?.session;
  }
  function tradeBlock(q){
    if(practice)return '';
    const s=stockStatus();
    if(!s)return stock(asset)?'正在核对交易时段':'';
    if(Date.now()>=s.nextAt)return '正在切换交易时段';
    if(!s.canLimit)return s.label;
    if(kind==='market'&&!s.canMarket)return '集合竞价仅限价';
    if(!q || !q.exchangeAt || q.exchangeAt<s.start || Date.now()-q.exchangeAt>90000 ||
       (s.phase==='regular' && q.printType!=='trade'))return '等待当前时段成交行情';
    return '';
  }
  // Update session controls at the next exchange boundary, even without a live quote.
  let checking=false,retryAt=0;
  async function refreshSession(){
    if(replayState?.active||checking||busy||Date.now()<retryAt||!state?.session||Date.now()<state.session.nextAt)return;
    const token=epoch;
    checking=true;
    try{
      const data=await backendCall({op:'paper_snapshot',ccy});
      if(token!==epoch||!valid()||!remember(data))return;
      state=data;dismiss();
      if(stockStatus()&&!state.session.canMarket && kind==='market'){kind='limit';tickets();}
      ledger();paint();
    }catch{retryAt=Date.now()+5000;flash('时段更新失败，稍后重试',true);}
    finally{checking=false;}
  }
  let expiryTimer;
  function scheduleExpiry(){
    clearTimeout(expiryTimer);
    if(replayState?.active)return;
    const next=Math.min(...[...books.values()].flat().filter(o=>o.expiresAt).map(o=>o.expiresAt));
    if(!Number.isFinite(next))return;
    expiryTimer=setTimeout(async()=>{
      try{
        // An inactive book may expire with its pane closed and no more quotes arriving.
        for(const [unit,orders] of books){
          if(replayState?.active)return;
          if(!orders.some(o=>o.expiresAt<=Date.now()))continue;
          const data=await backendCall({op:'paper_snapshot',ccy:unit});
          if(remember(data)&&!replayState?.active&&visible()&&state&&ccy===unit&&version(state)<version(data)){
            state=data;dismiss();ledger();paint();
          }
        }
      }catch{expiryTimer=setTimeout(scheduleExpiry,5000);return;}
      scheduleExpiry();
    },Math.max(250,next-Date.now()+30));
  }
  function remember(data){
    if(!data?.ccy || version(data)<(versions.get(data.ccy)??-1n))return false;
    versions.set(data.ccy,version(data));
    books.set(data.ccy,data.pending||[]);scheduleExpiry();
    return true;
  }
  function symbols(){
    const assets=new Map();
    const add=a=>assets.set(assetKey(a),{source:a.source,symbol:a.symbol});
    for(const orders of books.values())orders.forEach(add);
    if(!dock.hidden && !replayState?.active && !workspace?.appearance.privacyMode)state?.positions.forEach(add);
    return [...assets.values()];
  }
  async function restore(){
    try{
      const {pending}=await backendCall({op:'paper_pending'});
      for(const c of units)if(!versions.has(c))books.set(c,(pending||[]).filter(o=>o.ccy===c));
      scheduleExpiry();
    }catch{notify('模拟挂单读取失败，请打开模拟交易刷新');}
  }
  function tick(key,price,at,meta){
    const age=Date.now()-at;
    if(!Number.isSafeInteger(at)||age<0||age>15000||!Number.isFinite(price)||price<=0 ||
       replayState?.active || at<(quotes.get(key)?.at||0))return;
    const details={};
    for(const k of ['exchangeAt','printType','lower','upper'])if(meta?.[k]!=null)details[k]=meta[k];
    quotes.set(key,{price,at,...details});
    if(meta?.printType==='openPrint' && meta.printPrice>0)price=meta.printPrice;
    if(quotes.size>2048)quotes.delete(quotes.keys().next().value);
    if(meta?.printType==='indicative')return;
    for(const orders of books.values()){
      const crossed=orders.filter(x=>assetKey(x)===key && at>=x.created &&
        (!stock(x) || (details.exchangeAt && details.printType)) &&
        (details.printType==='closePrint'|| (x.side==='buy'?price<=Number(x.limitPrice):price>=Number(x.limitPrice))));
      if(!crossed.length)continue;
      // A second tick can cross a deeper limit while the first one is in flight.
      const ids=crossed.map(o=>o.id).filter(id=>!matching.has(id));
      if(ids.length)match(ids,crossed[0],price,at,details);
      break;
    }
  }
  async function match(ids,o,price,at,details){
    ids.forEach(id=>matching.add(id));
    try{
      const data=await backendCall({op:'paper_match',ccy:o.ccy,source:o.source,symbol:o.symbol,price:decimal(price,12),quoteAt:at,...details});
      if(!remember(data)||replayState?.active||!visible()||ccy!==o.ccy||!state||version(data)<=version(state))return;
      state=data;
      dismiss();
      ledger();
      paint();
      if(data.matched)flash(assetLabel(o)+' · '+data.matched+' 笔模拟限价单已成交');
    }catch{if(visible())flash('模拟撮合失败，将等待下一笔报价',true);}
    finally{ids.forEach(id=>matching.delete(id));}
  }

  // The practice book outlives the dock, but never a replay. Only compact reports
  // belong to the workspace. A saved report cannot be used to resume an order.
  let practice=null,sessionId=0,sessionPeriod='',sessionWorkspace=null;
  function practiceSummary(){
    return {...practice.statistics(),id:sessionId,period:sessionPeriod,zone:view?.zone||'UTC'};
  }
  function saveReport(){
    if(!practice||workspace!==sessionWorkspace)return;
    const record=practiceSummary();
    if(!record.fills)return;
    const past=Array.isArray(workspace.practiceHistory)?workspace.practiceHistory:[];
    workspace.practiceHistory=[record,...past.filter(r=>r&&r.id!==sessionId)].slice(0,20);
    saveWorkspace();
  }
  function beginPractice(bar){
    clearTimeout(expiryTimer);
    practice=null;
    const current=view&&!view.unavailable?{source:view.source,symbol:view.symbol}:null;
    const unit=currency(current);
    if(unit){
      try{
        practice=createPaperPractice(current,unit,bar);
        sessionId=Date.now();sessionPeriod=view.period;sessionWorkspace=workspace;
      }catch{notify('回放起点缺少有效价格，本次仅供看盘');}
    }
    signature='';sync();
  }
  function advancePractice(bar){
    if(!practice)return;
    let matched;
    try{matched=practice.advance(bar);}
    catch{
      saveReport();practice=null;signature='';sync();
      notify('历史价格或时间异常，练习已结束');return;
    }
    if(matched)saveReport();
    if(!state||!valid())return;
    dismiss();
    state=practice.snapshot(matched?0:state.offset);
    if(matched||tab==='positions')ledger();
    if(matched)flash(matched+' 笔练习限价单已成交');
    paint();
  }
  function endPractice(){
    saveReport();
    practice=null;sessionWorkspace=null;
    scheduleExpiry();sync();
  }
  function pausePractice(){
    if(practice&&replayState?.playing)toggleReplayPlay();
  }
  function showStatistics(){
    if(!valid()||replayState?.picking||(replayState?.active&&!practice))return;
    pausePractice();
    showPaperReport(ccy,practice?practiceSummary():null);
  }

  // The dock participates in the plot's flex layout. Its separator never overlays the chart.
  let height=0,drag=null,timer,epoch=0,signature='',asset=null,ccy='USDT',state=null;
  let kind='limit',tab='orders',showBook=false,forms=[],review=null,busy=false,paintBook=empty,flashUntil=0;
  const visible=()=>!dock.hidden && !workspace?.appearance.privacyMode;
  const context=()=>[view && assetKey(view),view?.unavailable,!!view?.needsKey,!!workspace?.appearance.privacyMode,!!replayState?.active,!!replayState?.picking].join('|');
  const valid=()=>visible() && signature===context();
  function resize(){
    if(dock.hidden)return;
    const plot=dock.parentElement;
    const spare=plot.clientHeight-[...plot.children].filter(n=>n!==dock&&!n.classList.contains('chart-stage')).reduce((v,n)=>v+n.offsetHeight,0);
    const max=Math.max(128,spare-Math.min(232,Math.max(108,Math.floor(spare*.415))));
    const min=Math.min(172,max);
    const value=Math.round(Math.max(min,Math.min(height||300,max)));
    dock.style.height=value+'px';
    dock.classList.toggle('pd-tight',value<299);
    grip.setAttribute('aria-valuenow',value);grip.setAttribute('aria-valuemin',min);grip.setAttribute('aria-valuemax',max);
  }
  function storeHeight(){
    height=Number(grip.getAttribute('aria-valuenow'));
    workspace.appearance.paperHeight=height;saveWorkspace();
  }
  grip.onpointerdown=e=>{
    if(e.button!==0)return;
    drag={id:e.pointerId,y:e.clientY,h:dock.offsetHeight};
    grip.setPointerCapture?.(e.pointerId);e.preventDefault();
  };
  grip.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    height=drag.h+drag.y-e.clientY;resize();
  };
  grip.onpointerup=grip.onpointercancel=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    drag=null;storeHeight();
  };
  grip.ondblclick=()=>{height=0;delete workspace.appearance.paperHeight;resize();saveWorkspace();};
  grip.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    e.stopPropagation();e.preventDefault();
    height=e.key==='Home'?1:e.key==='End'?9999:dock.offsetHeight+(e.key==='ArrowUp'?20:-20);
    resize();storeHeight();
  };
  new ResizeObserver(resize).observe(dock.parentElement);
  window.addEventListener('resize',resize);
  dock.addEventListener('keydown',e=>{
    if(window.isIMEEvent?.(e))return;
    if(e.key==='Escape'){
      e.stopPropagation();e.preventDefault();
      if(replayState?.picking)stopReplay(true);
      else if(review)dismiss();else close();
    }else if(!e.metaKey&&!e.ctrlKey&&!e.altKey)e.stopPropagation();
  });
  function close(){
    epoch++;signature='';state=null;review=null;forms=[];paintBook=empty;busy=false;main.inert=false;
    clearInterval(timer);
    dock.hidden=true;dock.parentElement.classList.remove('has-paper');
    head.replaceChildren();main.replaceChildren();
    toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-pressed','false');
  }
  function open(){
    if(!workspace)return;
    if(!dock.hidden){showBook=false;layout();return;}
    height=Number(workspace.appearance.paperHeight)||0;
    dock.hidden=false;dock.parentElement.classList.add('has-paper');
    toggle.setAttribute('aria-expanded','true');toggle.setAttribute('aria-pressed','true');
    showBook=false;resize();sync();
    timer=setInterval(()=>{if(signature!==context())sync();else if(visible()){refreshSession();paint();}},400);
  }
  toggle.onclick=()=>dock.hidden?open():close();
  function sync(){
    if(replayState?.active)quotes.clear();
    if(workspace?.appearance.privacyMode&&el('paper-report')&&el('panel').open)closePanel();
    if(dock.hidden || !workspace || signature===context())return;
    signature=context();
    asset=view&&!view.unavailable?{source:view.source,symbol:view.symbol}:null;
    ccy=currency(asset)||stocks[asset?.source]?.[0]||ccy;
    showBook=false;
    mount();
  }
  function layout(){
    dock.classList.toggle('pd-show-book',showBook);
    const b=el('paper-switch');
    if(b)b.textContent=showBook?'返回下单':'委托与资产';
    resize();
  }
  function flash(text,error=false){
    const target=el('paper-message');
    if(!target||!visible())return;
    target.title=text;target.textContent=text;target.classList.toggle('pd-warn',error);
    flashUntil=Date.now()+4500;
  }
  function mount(){
    const token=++epoch;
    review=null;state=null;busy=false;main.inert=false;forms=[];paintBook=empty;flashUntil=0;
    const collapse=button('⌄',close,'pd-close');collapse.id='paper-close';collapse.title='收起模拟交易';
    collapse.setAttribute('aria-label',collapse.title);
    const badge=node('badge',practice?'回放练习':'模拟交易');
    dock.classList.toggle('pd-practice',!!practice);
    const message=node('message');message.id='paper-message';message.setAttribute('role','status');
    const title=node('title',asset?assetLabel(asset)+' · '+venue(asset):'未选择标的','strong');title.id='paper-symbol';
    const live=node('live');live.id='paper-live';
    const swap=button('',()=>{showBook=!showBook;layout();},'pd-switch');swap.id='paper-switch';
    const account=dropdown(labels,ccy,v=>{
      ccy=v;tab='account';showBook=currency(asset)===ccy;mount();
    });
    account.id='paper-currency';account.setAttribute('aria-label','模拟账户币种');
    const training=button(replayState?.active?'退出回放':replayState?.picking?'取消选点':'回放练习',()=>{
      if(replayState?.active||replayState?.picking){toggleReplayMode();return;}
      if(!toolsReady||document.querySelector('.plot.is-multigrid')){notify('请在已加载的单图中开始回放');return;}
      if(!currency(asset)){notify('请先切换到支持模拟交易的个股或现货交易对');return;}
      toggleReplayMode();
    },'pd-shortcut');
    training.id='paper-practice';
    const stats=button('交易统计',showStatistics,'pd-shortcut');
    stats.id='paper-stats';
    head.replaceChildren(badge,title,live,message);
    if(!replayState?.active)head.append(account);
    head.append(training,stats,swap,collapse);
    if(!visible()){
      head.replaceChildren(badge,node('muted','隐私模式已开启'),collapse);
      main.replaceChildren(node('empty','模拟账户已隐藏。关闭隐私模式后可继续练习。'));
      resize();return;
    }
    const unavailable=replayState?.active&&(!practice||!asset||assetKey(asset)!==assetKey(practice.asset));
    if(replayState?.picking||unavailable){
      head.replaceChildren(badge,title,training,collapse);
      main.replaceChildren(node('empty',replayState?.picking?
        '在图表上选择一根历史 K 线作为起点。按 Esc 取消选点，返回日常模拟。':
        '该标的或历史价格暂不支持回放练习，日常模拟账户暂停下单和撮合。'));
      resize();return;
    }
    main.replaceChildren(node('empty','正在读取模拟账本…'));
    layout();
    function render(data){
      state=data;
      const trade=node('trade'),book=node('book');
      trade.id='paper-trade';book.id='paper-ledger';
      main.replaceChildren(trade,book);
      tickets();ledger();paint();layout();
    }
    if(practice){render(practice.snapshot());return;}
    backendCall({op:'paper_snapshot',ccy}).then(data=>{
      if(token!==epoch||!valid())return;
      if(data?.ccy!==ccy)throw Error('模拟账户数据不完整');
      if(!remember(data)){mount();return;}
      render(data);
    }).catch(e=>{
      if(token!==epoch||!visible())return;
      const err=node('empty',e.message||'无法读取模拟账户');
      err.append(button('重试',mount));main.replaceChildren(err);
    });
  }
  function paint(){
    if(!state||!valid())return;
    const q=fresh(asset);
    if(asset){
      const label=assetLabel(asset)+' · '+venue(asset);
      if(el('paper-symbol').textContent!==label)el('paper-symbol').textContent=label;
    }
    const live=el('paper-live');
    const s=stockStatus();
    const sessionText=s?s.label+(s.known?'':' · 未收录假期')+' · ':'';
    live.textContent=practice?fmt(q.price,12)+' · '+stamp(q.at):isIndex(asset)?'指数 · 仅看盘':
      view?.needsKey?'待配置行情密钥':!currency(asset)?'仅看盘':
      sessionText+(q?fmt(q.price,12)+' · '+clock(q.at):'等待新报价');
    live.title=practice?'回放时间与收盘价，独立虚拟资金，不影响日常模拟账户。':sessionText+'报价接收时间，数据可能延迟。仅模拟交易，不发送真实订单。';
    const market=el('paper-market');
    if(market)market.disabled=!!s&&!s.canMarket;
    if(flashUntil && Date.now()>flashUntil){el('paper-message').title=el('paper-message').textContent='';flashUntil=0;}
    forms.forEach(f=>f.update());paintBook();
    if(review?.expires){
      const left=Math.ceil((review.expires-Date.now())/1000);
      review.go.disabled=left<=0||busy;
      review.go.textContent=left>0?review.label+' ('+left+'s)':'报价已失效，请返回';
    }
  }
  function dismiss(){
    if(!review)return;
    const {surface,box}=review;
    surface.hidden=false;box.remove();review=null;
    if(valid())forms.forEach(f=>f.update());
  }
  function confirmInline(surface,title,rows,label,cls,submit,expires){
    dismiss();
    const box=node('confirm');box.append(node('confirm-title',title,'strong'));
    for(const [a,b] of rows){
      const r=node('line');r.append(node('muted',a,'span'),node('value',b,'b'));box.append(r);
    }
    const controls=node('actions'),back=button('返回',dismiss,'pd-back');
    const go=button(label,()=>{if(review?.go===go&&valid()&&!busy)submit();},'pd-action '+cls);
    go.id='paper-confirm';back.id='paper-cancel';
    controls.append(back,go);box.append(controls);surface.hidden=true;surface.after(box);
    review={surface,box,go,expires,label};paint();
    const scroller=box.closest('.pd-pair');
    if(scroller)scroller.scrollTop=0;
    back.focus({preventScroll:true});
  }
  async function run(req,done){
    if(busy||!valid())return;
    const token=epoch;
    busy=true;main.inert=true;
    try{
      const book=practice;
      if(replayState?.picking||(replayState?.active&&!book))return;
      const result=book?(req.op==='paper_snapshot'?book.snapshot(req.offset):book.execute(req)):await backendCall(req);
      if(book&&result.outcome==='filled')saveReport();
      if(!book&&result.ccy&&!remember(result))return;
      if(token!==epoch||!valid())return;
      if(req.op==='paper_preview'&&req.revision!==state.revision){flash('账户已变化，请重新确认',true);return;}
      done(result);
    }catch(e){
      if(token!==epoch||!valid())return;
      dismiss();flash(e.message||'模拟账本更新失败',true);
      if(e.message?.includes('账户已变化'))mount();
    }finally{
      if(token===epoch){busy=false;main.inert=false;paint();}
    }
  }
  function tickets(){
    if(stockStatus()&&!state.session.canMarket)kind='limit';
    const section=el('paper-trade'),nav=node('nav'),pair=node('pair');
    section.replaceChildren(nav,pair);forms=[];
    for(const [id,label] of [['limit','限价委托'],['market','市价委托']]){
      const b=button(label,()=>{if(kind===id)return;dismiss();kind=id;tickets();paint();},'pd-tab');
      b.id='paper-'+id;b.setAttribute('aria-pressed',String(kind===id));nav.append(b);
    }
    const cn=asset?.source==='ashare';
    const star=cn && asset.symbol.startsWith('688');
    const rate=node('rate',(cn&&currency(asset)?(star?'200 股起':'100 股一手')+' · T+1 · ':'')+'模拟费率 '+Number(state.feeRate)*100+'%');
    nav.append(rate);
    if(!asset||currency(asset)!==ccy||(!practice&&view?.needsKey)){
      nav.replaceChildren(node('value',view?.needsKey&&ccy==='USD'?'行情配置':'模拟下单','strong'));
      const info=node('empty pd-guide');
      function action(text,fn,id){
        const b=button(text,fn,'pd-go');b.id=id;info.append(b);
      }
      if(view?.needsKey && ccy==='USD'){
        info.append(node('value','Alpaca 的 K 线需要行情密钥','strong'),node('muted','最新价来自独立快照，配置后将重新加载图表。'));
        action('配置 Alpaca 密钥',openAlpacaKey,'paper-configure');
      }else{
        const sameMarket=stocks[asset?.source]?.[0]===ccy;
        const isCnIndex=cn&&isIndex(asset)&&sameMarket;
        const title=isIndex(asset)&&sameMarket?(asset.symbol==='SH000001'?'上证指数':'当前指数')+'仅供看盘':
          currency(asset)?'当前图表使用 '+currency(asset)+' 计价':'当前标的仅供看盘';
        info.append(node('value',title,'strong'));
        if(currency(asset))action('切回 '+currency(asset)+' 账户',()=>{ccy=currency(asset);mount();},'paper-return');
        const target={CNY:'ashare',HKD:'hkstock',USD:'alpaca',USDT:'binance',USDC:'binance'}[ccy];
        const desc={CNY:'沪深 A 股',HKD:'港股',USD:'美股',USDT:'现货交易对',USDC:'现货交易对'}[ccy];
        info.append(node('muted',isCnIndex?'指数不能直接买卖。可按名称或六位代码选择沪深个股。':'请切换到与当前账户匹配的标的。'));
        if(markets[target])action('选择'+desc,()=>{
          const filter=stock({source:target})?item=>currency(item)===ccy:null;
          openSymbolSearch(target,filter);
        },'paper-select');
        else action('打开数据源设置',()=>settingsPanel('sources'),'paper-sources');
      }
      pair.replaceWith(info);return;
    }
    for(const side of ['buy','sell']){
      const form=makeForm(side);forms.push(form);pair.append(form.shell);
    }
  }

  // Convert money and size using fixed point integers, so a 100% order never rounds above available funds.
  const scale=10n**8n,pxScale=10n**12n;
  function fixed(text,n=8){
    const [a,b='']=String(text).split('.');
    return BigInt((a||'0')+b.padEnd(n,'0').slice(0,n));
  }
  function plain(v){
    const raw=String(v).padStart(9,'0');
    return (raw.slice(0,-8)+'.'+raw.slice(-8)).replace(/\.?0+$/,'');
  }
  const validNumber=(s,n)=>new RegExp('^\\d{1,12}(?:\\.\\d{1,'+n+'})?$').test(s)&&Number(s)>0;
  const mul=(qty,p)=>(qty*p+pxScale/2n)/pxScale;
  function makeForm(side){
    const buy=side==='buy',skin='pd-'+side,id='paper-'+side;
    const shell=node('side '+skin),form=node('form');shell.append(form);
    const avail=node('line'),balance=node('value','','b');
    avail.append(node('muted',buy?'可用':'可卖','span'),balance);form.append(avail);
    const field=(key,label,suffix)=>{
      const row=node('field',undefined,'label'),input=element('input');
      input.type='text';input.inputMode='decimal';input.autocomplete='off';input.maxLength=25;
      input.id=id+'-'+key;input.placeholder='0';input.setAttribute('aria-label',sideText(side)+label);
      row.append(node('muted',label,'span'),input,node('unit',suffix,'span'));form.append(row);
      return input;
    };
    const price=field('price','价格',ccy);
    let priceDirty=false;
    if(kind==='market'){price.readOnly=true;price.placeholder='按市价成交';price.tabIndex=-1;}
    else{
      const latest=button('最新',()=>{const q=fresh(asset);if(q){price.value=decimal(q.price,12);priceDirty=true;update();}},'pd-latest');
      latest.id=id+'-last';latest.title='填入最新报价';price.parentNode.append(latest);
    }
    const qty=field('qty','数量',unit(asset));
    const scaleRow=node('scale'),slider=element('input'),steps=node('steps');
    slider.type='range';slider.min=0;slider.max=100;slider.step=1;slider.value=0;slider.id=id+'-slider';
    slider.setAttribute('aria-label',sideText(side)+'比例');
    for(const n of [0,25,50,75,100]){
      const b=button(n+'%',()=>{slider.value=n;slider.oninput();},'pd-step');
      b.id=id+'-pct-'+n;steps.append(b);
    }
    scaleRow.append(slider,steps);form.append(scaleRow);
    const amount=field('amount','金额',ccy);
    const note=node('line pd-note'),submit=button('模拟'+sideText(side)+' '+(stock(asset)?assetLabel(asset):base(asset)),prepare,'pd-action');
    submit.title=submit.textContent;
    submit.id=id;form.append(note,submit);
    let driver='qty',selection=0,why='';
    const available=()=>buy?state.available:(state.positions.find(p=>assetKey(p)===assetKey(asset))?.available||'0');
    const cn=asset.source==='ashare',star=cn&&asset.symbol.startsWith('688');
    const roundQty=x=>{
      if(!stock(asset))return x;
      let size=x/scale*scale;
      if(!cn)return size;
      if(!buy && size===fixed(available()))return size;
      return star?(size<200n*scale?0n:size):size/(100n*scale)*(100n*scale);
    };
    const feeFor=x=>(x*fixed(state.feeRate)+scale/2n)/scale;
    function update(){
      if(review?.surface===form)return;
      const q=fresh(asset);
      if(kind==='limit'&&!priceDirty&&!price.value&&q)price.value=decimal(q.price,12);
      if(practice&&kind==='market'&&q)price.value=decimal(q.price,12);
      const pr=kind==='market'?(q?decimal(q.price,12):''):price.value.trim();
      const p=validNumber(pr,12)?fixed(pr,12):0n;
      const free=fixed(available()),rate=fixed(state.feeRate);
      balance.textContent=fmt(available())+' '+(buy?ccy:unit(asset));
      let max=buy?(p?roundQty(free*scale*pxScale/(p*(scale+rate))):0n):free;
      if(buy && max>0n && mul(max,p)+feeFor(mul(max,p))>free)max=roundQty(max-1n);
      slider.disabled=!max||!q;
      if(driver==='percent'){
        qty.value=selection&&p?plain(roundQty(max*BigInt(selection)/100n)):'';
      }else if(driver==='amount'){
        qty.value=validNumber(amount.value.trim(),8)&&p?plain(roundQty(fixed(amount.value.trim())*pxScale/p)):'';
      }
      const raw=qty.value.trim(),size=validNumber(raw,8)?fixed(raw):0n;
      const volume=mul(size,p),fee=feeFor(volume);
      if(driver!=='amount')amount.value=volume?plain(volume):'';
      if(driver!=='percent')selection=max?Math.min(100,Number(size*100n/max)):0;
      slider.value=selection;
      slider.style.setProperty('--level',selection+'%');
      for(const b of steps.children){
        b.disabled=slider.disabled;
        b.classList.toggle('pd-chosen',selection>0 && b.textContent===selection+'%');
      }
      const locked=state.positions.find(o=>assetKey(o)===assetKey(asset))?.locked;
      const block=tradeBlock(q);
      const odd=cn && (star?(size<200n*scale&&(buy||size!==free)):(size%(100n*scale)!==0n&&(buy||size%(100n*scale)!==free%(100n*scale))));
      const step=star?'科创板至少 200 股':'按 100 股整手申报';
      why=block?block:!q?'等待有效报价':!p?'请输入有效限价':
        cn&&(!practice||kind==='limit')&&p%10000000000n?'限价最小单位为 0.01 元':
        cn&&kind==='limit'&&q.lower&&q.upper&&(Number(pr)<Number(q.lower)||Number(pr)>Number(q.upper))?'限价范围 '+q.lower+'–'+q.upper+' 元':
        !buy&&!free&&Number(locked)?'T+1 · 今日买入 '+fmt(locked)+' 股':
        !free?(buy?'无可用余额':'暂无可卖持仓'):
        cn&&buy&&p&&!max?'可用余额不足最低申报股数':
        !size?(cn&&(driver==='percent'&&selection||driver==='amount'&&amount.value)?step:raw||amount.value?'请输入有效数量':''):
        stock(asset)&&size%scale?'股票仅支持整数股':odd?step:!volume?'金额太小':
        buy&&volume+fee>free?'可用余额不足，需含手续费':!buy&&size>free?'超过可卖数量':'';
      note.classList.toggle('pd-warn',!!why && !!(raw||amount.value));
      note.textContent=why||('预估手续费　'+fmt(plain(fee))+' '+ccy);
      if(!why&&selection)note.append(node('ratio',selection+'%','span'));
      submit.disabled=!!why||!size||!q||!!review;
    }
    price.oninput=()=>{priceDirty=true;update();};
    qty.oninput=()=>{driver='qty';update();};
    amount.oninput=()=>{driver='amount';update();};
    slider.oninput=()=>{selection=Number(slider.value);driver='percent';update();};
    function prepare(){
      if(!valid()||busy||review)return;
      pausePractice();update();
      const q=fresh(asset);
      if(submit.disabled||!q)return;
      const ticket={ccy,...asset,side,kind,qty:qty.value.trim(),revision:state.revision};
      function useQuote(quote){
        const {price,at,...details}=quote;
        for(const k of ['exchangeAt','printType','lower','upper'])delete ticket[k];
        Object.assign(ticket,details,{price:decimal(price,12),quoteAt:at});
      }
      useQuote(q);
      if(kind==='limit')ticket.limitPrice=price.value.trim();
      run({...ticket,op:'paper_preview'},p=>{
        const label=kindText(kind)+sideText(side);
        const costLabel=kind==='limit'?(buy?'最多支出':'最少收入'):(buy?'预计支出':'预计收入');
        const rows=[[kind==='limit'?'委托价格':'预览锁定价',(ticket.limitPrice||ticket.price)+' '+ccy],['数量',ticket.qty+' '+unit(asset)],
          ['预估手续费',fmt(p.fee)+' '+ccy],[costLabel,money(Math.abs(p.delta))+' '+ccy]];
        if(kind==='limit')rows.push(['撮合方式',stockStatus()?.canMarket===false?'等待竞价结果':buy?'最新价 ≤ 限价':'最新价 ≥ 限价']);
        if(practice){
          if(kind==='limit')rows.at(-1)[1]='收盘价可成交则立即成交，否则等后续 K 线触价';
          else rows[0][0]='回放收盘价';
        }
        confirmInline(form,(practice?'回放 · ':'')+label+' · '+assetLabel(asset),rows,'确认模拟'+sideText(side),skin,()=>{
          const quote=fresh(asset);
          if(!quote || (p.expires&&Date.now()>=p.expires)){dismiss();flash('报价已失效，请重新确认',true);return;}
          if(kind==='limit')useQuote(quote);
          run({...ticket,op:'paper_confirm'},data=>{
            state=data;dismiss();
            driver='qty';qty.value='';amount.value='';selection=0;
            tab=data.outcome==='open'?'orders':'trades';ledger();
            flash(data.outcome==='open'?'限价单已挂出，等待行情触价':'模拟'+sideText(side)+'成交 · '+fmt(data.trades[0].price,12)+' '+ccy);
          });
        },p.expires);
      });
    }
    return {shell,update};
  }

  function ledger(){
    const book=el('paper-ledger');
    if(!book||!state)return;
    paintBook=empty;
    const nav=node('nav'),body=node('records');
    book.replaceChildren(nav,body);
    const pages={orders:'当前委托'+(state.pending.length?' ('+state.pending.length+')':''),
      positions:'持仓',history:'历史委托',trades:'成交记录',account:'资产'};
    for(const [id,title] of Object.entries(pages)){
      const b=button(title,()=>{
        if(id===tab)return;
        if(review?.surface===body)dismiss();
        tab=id;
        if(state.offset>0)page(0);else ledger();
      },'pd-tab');
      b.id='paper-'+id;b.setAttribute('aria-pressed',String(tab===id));nav.append(b);
    }
    function page(offset){
      run({op:'paper_snapshot',ccy,offset},data=>{state=data;ledger();});
    }
    function row(...cells){
      const r=node('record');
      for(const [a,b] of cells){
        const cell=node('cell');
        cell.append(typeof a==='object'?a:node('value',a,'b'));
        if(b!==undefined)cell.append(node('muted',b,'small'));
        r.append(cell);
      }
      body.append(r);return r;
    }
    function link(o){
      const label=assetLabel(o);
      const b=button(label,()=>switchTo(o),'pd-link');
      b.disabled=!!practice||!markets[o.source];b.title='在图表中查看 '+label+' · '+venue(o);return b;
    }
    const mark=p=>fresh(p)?.price;
    const marked=[];
    if(tab==='account'){
      const summary=node('summary');
      function metric(label,value){
        const cell=node('metric'),v=node('value',value,'b');
        cell.append(node('muted',label,'span'),v);summary.append(cell);return v;
      }
      const equity=metric('模拟总资产 · '+ccy,'—');
      metric('可用',money(state.available));metric('委托冻结',money(state.frozen));
      const floating=metric('浮动盈亏','—');
      metric('已实现盈亏',money(state.realized));metric('累计手续费',money(state.fees));
      const reset=button('重置 '+ccy+' 账户',()=>{
        confirmInline(body,'重置 '+ccy+' 模拟账户？',[
          ['将清除','本币种全部模拟委托、成交和持仓'],['恢复余额',money(state.start)+' '+ccy]],
          '确认清空并重置','pd-sell',()=>{
            run({op:'paper_reset',ccy,resetCurrency:ccy,revision:state.revision},data=>{
              dismiss();state=data;tickets();ledger();flash(ccy+' 模拟账户已重置');
            });
          });
      },'pd-reset');
      reset.id='paper-reset';
      const rules={
        CNY:'沪深个股 · 北京时间 09:15–09:25、14:57–15:00 集合竞价，09:30–11:30、13:00–14:57 连续竞价。T+1 可卖，挂单当日有效。竞价以收到的开收盘结果近似撮合。',
        HKD:'港股 · 香港时间 09:30–12:00、13:00–16:00，半日市仅上午。按整数股练习，未模拟每手股数和竞价。',
        USD:'美股 · 美东时间 09:30–16:00，提前收市日截止 13:00。仅常规时段，整股练习。美元计价的加密现货不受股票时段限制。'
      };
      const note=(rules[ccy]||'加密现货 · 挂单持续有效，直至撤单或成交。')+' 仅本机模拟。收起后挂单仍有效，退出、回放或无报价时不补撮合。未模拟排队、税费和分笔成交。';
      if(practice){
        body.append(summary,node('explain','每次以 100,000 '+ccy+' 开始。市价按当前收盘价成交，限价未成交时等后续 K 线触价，跳空按更优开盘价。仅按 K 线模拟，挂单保留至撤销或本次回放结束。退出后仅保留练习统计。'));
      }else body.append(summary,node('explain',note),reset);
      paintBook=()=>{
        let value=0,cost=0;
        for(const p of state.positions){
          value+=mark(p)*Number(p.qty);cost+=Number(p.basis);
        }
        equity.textContent=Number.isFinite(value)?money(value+Number(state.cash)):'—';
        floating.textContent=Number.isFinite(value)?money(value-cost):'—';
      };
    }else if(tab==='positions'){
      for(const p of state.positions){
        const pnl=node('value','—','b');
        row([link(p),venue(p)],[fmt(p.qty),'可卖 '+fmt(p.available)+(Number(p.locked)?' · 锁定 '+fmt(p.locked):'')],
          [fmt(Number(p.basis)/Number(p.qty)),'持仓均价'],[pnl,'浮动盈亏']);
        marked.push([p,pnl]);
      }
      paintBook=()=>{for(const [p,n] of marked){
        const delta=mark(p)*Number(p.qty)-Number(p.basis);
        n.textContent=Number.isFinite(delta)?money(delta):'—';
      }};
    }else if(tab==='orders'){
      for(const o of [...state.pending].reverse()){
        const cancel=button('撤单',()=>{
          if(review)dismiss();
          run({op:'paper_cancel',ccy,orderId:o.id,revision:state.revision},data=>{
            state=data;ledger();flash(assetLabel(o)+' 已撤单，可用额度已恢复');
          });
        },'pd-cancel');
        cancel.dataset.order=o.id;
        if(!practice&&stock(o)&&!state.session?.canCancel){cancel.disabled=true;cancel.title=state.session?.label||'当前不可撤单';cancel.textContent='不可撤';}
        row([link(o),venue(o)],[sideText(o.side)+' '+fmt(o.limitPrice,12),stamp(o.created)],
          [fmt(o.qty)+' '+unit(o),'限价委托'],[cancel]);
      }
    }else if(tab==='history'){
      for(const o of state.history){
        row([link(o),venue(o)],[kindText(o.kind)+sideText(o.side),stamp(o.created)],
          [o.limitPrice?fmt(o.limitPrice,12):'市价',fmt(o.qty)+' '+unit(o)],
          [o.status==='filled'?'已成交':o.status==='expired'?'已过期':'已撤销',o.fillPrice?fmt(o.fillPrice,12):'—']);
      }
    }else{
      for(const t of state.trades){
        const r=row([link(t),venue(t)],[sideText(t.side)+' '+fmt(t.price,12),stamp(t.at)],
          [fmt(t.qty)+' '+unit(t),'费 '+fmt(t.fee)],
          [money(t.delta),t.side==='sell'?'盈亏 '+money(t.pnl):'资金变动']);
        r.title='成交后余额 '+money(t.cash)+' '+ccy;
      }
    }
    if(!body.childElementCount){
      const hint={orders:'限价单等待成交时会显示在这里',positions:'模拟成交后可查看数量、成本和盈亏',history:'已成交和已撤销的委托会保留在这里',trades:'当前账户还没有模拟成交'};
      const emptyRow=node('empty');
      const icon=node('empty-icon');
      icon.setAttribute('aria-hidden','true');
      emptyRow.append(icon,node('value','暂无'+pages[tab],'b'),node('muted',hint[tab],'span'));
      body.append(emptyRow);
    }
    const more=tab==='trades'?state.more:tab==='history'?state.moreHistory:false;
    if((tab==='trades'||tab==='history') && (more||state.offset)){
      const controls=node('pages'),prev=button('上一页',()=>page(state.offset-state.pageSize)),next=button('下一页',()=>page(state.offset+state.pageSize));
      prev.disabled=!state.offset;next.disabled=!more;controls.append(prev,next);body.append(controls);
    }
    paintBook();
  }
  return {open,close,tick,restore,sync,symbols,beginPractice,advancePractice,endPractice,clearQuotes:()=>quotes.clear()};
})();
