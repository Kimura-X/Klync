'use strict';
// The chart supplies market data. All balances, reservations and fills stay in the paper ledger.
window.paperDesk=(()=>{
  const dock=document.getElementById('paper-desk');
  const el=id=>dock.ownerDocument.getElementById(id)||document.getElementById(id);
  const head=el('paper-head'),main=el('paper-main'),grip=el('paper-grip'),toggle=el('paper-btn');
  const placement=createPaperLayout(dock,toggle,()=>{resize();syncJump();paint();});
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
  // The timer also checks quote expiry. Don't dirty either WebView on an unchanged tick.
  const write=(target,key,value)=>{if(target[key]!==value)target[key]=value;};
  const fmt=(x,d=8,min=0)=>Number(x).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:min});
  const money=x=>fmt(x,8,2);
  // Display only. Orders and preview values keep the original decimal strings.
  const quoteText=x=>fmt(x,Math.abs(x)>=100?4:Math.abs(x)>=1?6:12);
  const totalText=x=>fmt(x,Math.abs(x)>=100?2:Math.abs(x)>=1?4:8,2);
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
  function tradeBlock(q,kind){
    if(practice)return '';
    const s=stockStatus();
    if(!s)return stock(asset)?'正在核对交易时段':'';
    if(Date.now()>=s.nextAt)return '正在切换交易时段';
    if(!s.canLimit)return s.label;
    if(kind==='market'&&!s.canMarket)return '集合竞价仅限价';
    if(!q || !q.exchangeAt || q.exchangeAt<s.start || q.exchangeAt>Date.now() || q.at<s.start || Date.now()-q.exchangeAt>90000 ||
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
      state=marginBook()?.snapshot(0,data.session)||data;dismiss();
      if(stockStatus()&&!state.session.canMarket)tickets();
      ledger();paint();
    }catch{retryAt=Date.now()+5000;flash('时段更新失败，稍后重试',true);}
    finally{checking=false;}
  }
  let expiryTimer;
  function scheduleExpiry(){
    clearTimeout(expiryTimer);
    if(replayState?.active)return;
    const pending=[...books.values(),...[...daily.values()].map(book=>book.data().pending)].flat();
    const next=Math.min(...pending.filter(o=>o.expiresAt).map(o=>o.expiresAt));
    if(!Number.isFinite(next))return;
    expiryTimer=setTimeout(async()=>{
      try{
        if(replayState?.active)return;
        expireMargin();
        // An inactive book may expire with its pane closed and no more quotes arriving.
        for(const [unit,orders] of books){
          if(replayState?.active)return;
          if(!orders.some(o=>o.expiresAt<=Date.now()))continue;
          const data=await backendCall({op:'paper_snapshot',ccy:unit});
          if(remember(data)&&!replayState?.active&&visible()&&state&&mode==='spot'&&ccy===unit&&version(state)<version(data)){
            state=data;dismiss();ledger();paint();
          }
        }
      }catch{expiryTimer=setTimeout(scheduleExpiry,5000);return;}
      scheduleExpiry();
    },Math.max(250,next-Date.now()+30));
  }
  function remember(data){
    if(!data?.ccy || version(data)<(versions.get(data.ccy)??-1n))return false;
    if(data.ccy==='USD'&&data.session)usSession=data.session;
    versions.set(data.ccy,version(data));
    books.set(data.ccy,data.pending||[]);scheduleExpiry();
    return true;
  }
  // Spot stays on its original ledger. Leveraged books are partitioned by
  // product and settlement currency; only the daily books persist locally.
  const daily=new Map(),trainingBooks=new Map(),invalidBooks=new Set();
  const modeName={spot:'现货',margin:'杠杆',contract:'合约'};
  let mode='spot',leverage=2,dailyMode='spot',usSession=null,requesting=false;
  const supported=id=>id==='spot'||(currency(asset)===ccy&&paperMargin.levels(id,asset?.source).length>0);
  const currentPosition=()=>state?.positions.find(p=>assetKey(p)===assetKey(asset));
  const currentOrder=()=>state?.pending.find(p=>assetKey(p)===assetKey(asset));
  function marginBook(){
    if(mode==='spot')return null;
    const pool=practice?trainingBooks:daily,id=mode+'-'+ccy;
    if(!pool.has(id))pool.set(id,paperMargin.create(mode,ccy,null,!!practice));
    return pool.get(id);
  }
  function persist(book){
    const data=book.data();
    workspace.paperMargin={...workspace.paperMargin,[data.mode+'-'+data.ccy]:data};
    saveWorkspace();scheduleExpiry();
  }
  function restoreMargin(){
    daily.clear();invalidBooks.clear();
    for(const m of ['margin','contract'])for(const c of ['USD','USDT','USDC']){
      const id=m+'-'+c,record=workspace?.paperMargin?.[id];
      if(!record)continue;
      try{daily.set(id,paperMargin.create(m,c,record));}
      catch{invalidBooks.add(id);notify(c+' '+modeName[m]+'模拟账本异常，已保留原记录并暂停交易');}
    }
    expireMargin();
  }
  function updateMargin(book){
    persist(book);
    if(practice||!state||!valid()||replayState?.active||marginBook()!==book)return;
    dismiss();state=book.snapshot(0,state.session);tickets(true);settled(state);
  }
  function expireMargin(){
    for(const book of daily.values())if(book.expire(Date.now()))updateMargin(book);
  }
  function marginTick(k,price,at,details){
    if(!daily.size||price>=1e12||Number(decimal(price,12))<=0)return;
    const now=Date.now();
    for(const book of daily.values()){
      const data=book.data();
      if(!data.pending.some(o=>assetKey(o)===k)&&!data.positions.some(p=>assetKey(p)===k))continue;
      if(book.expire(now))updateMargin(book);
      if(k.startsWith('alpaca:')){
        if(!usSession||now>=usSession.nextAt){
          if(!requesting){
            requesting=true;
            backendCall({op:'paper_snapshot',ccy:'USD'}).then(data=>{
              if(!replayState?.active)remember(data);
            }).catch(()=>{}).finally(()=>{requesting=false;});
          }
          continue;
        }
        if(!paperMargin.regular(usSession,{at,...details},now))continue;
      }
      if(book.advance(k,{timestamp:at,close:price}))updateMargin(book);
    }
  }
  function floating(p,price){
    const value=Number(p.qty)*price;
    return (value-Number(p.basis))*(p.direction==='short'?-1:1)-Number(p.entryFee||0);
  }
  function settled(data,open=false,submitted=false){
    const last=data.history[0],trade=data.trades[0];
    const failed=['expired','rejected'].includes(last?.status);
    tab=open||failed?'orders':'positions';
    showBook=true;ledger(!open&&!failed?trade:null);layout();
    if(open)flash('限价单已挂出，等待行情触价');
    else if(failed)flash(last.status==='expired'?'委托已过期，冻结已解除':'触价时余额不足或金额过小，已撤单',true);
    else if(trade){
      const action=trade.action||sideText(trade.side);
      const realized=(trade.closing??(trade.side==='sell'))?' · 盈亏 '+money(trade.pnl):'';
      flash((practice?'练习':'模拟')+action+'成交 · '+fmt(trade.qty)+' '+unit(trade)+' @ '+quoteText(trade.price)+realized,action==='强平');
    }
    // Include the new status height, even when the chart window is in the background.
    if(!placement.bottom()&&(submitted||!dock.ownerDocument.activeElement?.matches('#paper-trade input'))){
      paint();revealLedger();
    }
  }

  function symbols(){
    const assets=new Map();
    const add=a=>assets.set(assetKey(a),{source:a.source,symbol:a.symbol});
    for(const orders of books.values())orders.forEach(add);
    if(!replayState?.active)for(const book of daily.values()){
      book.data().positions.forEach(add);book.data().pending.forEach(add);
    }
    if(!dock.hidden && !replayState?.active && !workspace?.appearance.privacyMode)state?.positions.forEach(add);
    return [...assets.values()];
  }
  async function restore(){
    restoreMargin();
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
    if(!dock.hidden&&asset&&key===assetKey(asset)&&valid()&&meta?.printType!=='indicative')recordQuote(price,at,key);
    if(meta?.printType==='openPrint' && meta.printPrice>0)price=meta.printPrice;
    if(quotes.size>2048)quotes.delete(quotes.keys().next().value);
    if(meta?.printType==='indicative')return;
    marginTick(key,price,at,details);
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
      if(!remember(data)||mode!=='spot'||replayState?.active||!valid()||ccy!==o.ccy||!state||version(data)<=version(state))return;
      state=data;
      dismiss();
      if(data.matched)settled(state);else ledger();
      paint();
    }catch{if(visible())flash('模拟撮合失败，将等待下一笔报价',true);}
    finally{ids.forEach(id=>matching.delete(id));}
  }

  // The practice book outlives the dock, but never a replay. Only compact reports
  // belong to the workspace. A saved report cannot be used to resume an order.
  let practice=null,sessionId=0,sessionPeriod='',sessionWorkspace=null;
  function practiceSummary(book){
    const shared={id:sessionId,period:sessionPeriod,zone:view?.zone||'UTC'};
    const spot=practice.statistics();
    if(!book)return {...spot,...shared};
    const stats=book.statistics(),p=book.data().positions[0];
    return {...spot,...shared,...stats,id:sessionId+'-'+stats.mode,
      floating:p?String(floating(p,practice.quote().price)):'0'};
  }
  function saveReport(){
    if(!practice||workspace!==sessionWorkspace)return;
    const records=[null,...trainingBooks.values()].map(practiceSummary).filter(r=>r.fills);
    if(!records.length)return;
    const past=Array.isArray(workspace.practiceHistory)?workspace.practiceHistory:[];
    workspace.practiceHistory=[...records,...past.filter(r=>r&&!records.some(v=>r.id===v.id))].slice(0,20);
    saveWorkspace();
  }
  function beginPractice(bar){
    clearTimeout(expiryTimer);
    dailyMode=mode;trainingBooks.clear();practice=null;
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
    let matched=false,changed=false;
    try{
      changed=!!practice.advance(bar);
      matched=changed&&mode==='spot';
      for(const book of trainingBooks.values()){
        if(book.advance(assetKey(practice.asset),bar)){
          changed=true;
          if(book===marginBook())matched=true;
        }
      }
    }
    catch{
      saveReport();practice=null;signature='';sync();
      notify('历史价格或时间异常，练习已结束');return;
    }
    if(changed)saveReport();
    if(!state||!valid())return;
    dismiss();
    const q=practice.quote();
    recordQuote(q.price,q.at,assetKey(practice.asset));
    state=(marginBook()||practice).snapshot(matched?0:state.offset);
    if(matched){
      if(mode!=='spot')tickets(true);
      settled(state);
    }
    paint();
  }
  function endPractice(){
    saveReport();
    practice=null;sessionWorkspace=null;trainingBooks.clear();mode=dailyMode;
    expireMargin();scheduleExpiry();sync();
  }
  function pausePractice(){
    if(practice&&replayState?.playing)toggleReplayPlay();
  }
  function showStatistics(){
    if(!valid()||replayState?.picking||(replayState?.active&&!practice))return;
    pausePractice();
    const book=marginBook();
    showPaperReport(ccy,practice?practiceSummary(book):null,book?.statistics(),practice?sessionId:null);
    if(placement.detached()){
      placement.focusMain('report');
      el('panel').addEventListener('close',()=>placement.resume('report'),{once:true});
    }
  }

  // The dock participates in the plot's flex layout. Its separator never overlays the chart.
  let height=0,drag=null,timer,epoch=0,signature='',asset=null,ccy='USDT',state=null;
  let tab='positions',showBook=false,forms=[],review=null,busy=false,paintBook=empty,flashUntil=0;
  let archiveFrom='positions',archiveScroll=0;
  const visible=()=>!dock.hidden && !workspace?.appearance.privacyMode;
  const context=()=>[view && assetKey(view),view?.unavailable,!!view?.needsKey,!!workspace?.appearance.privacyMode,!!replayState?.active,!!replayState?.picking].join('|');
  const valid=()=>visible() && signature===context();
  function resize(){
    if(dock.hidden||!placement.bottom())return;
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
      else if(review)dismiss();
      else if(!placement.bottom()&&dock.classList.contains('pd-archive-view'))el('paper-archive-back').click();
      else close();
    }else if(!e.metaKey&&!e.ctrlKey&&!e.altKey)e.stopPropagation();
  });
  function close(){
    epoch++;signature='';state=null;review=null;forms=[];paintBook=empty;busy=false;main.inert=false;
    clearInterval(timer);jumpObserver.disconnect();
    dock.hidden=true;placement.close();clearPrints();
    head.replaceChildren();main.replaceChildren();
    toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-pressed','false');
  }
  function open({inline=false}={}){
    if(!workspace)return;
    if(!dock.hidden){showBook=false;layout();placement.focus();return;}
    height=Number(workspace.appearance.paperHeight)||0;
    dock.hidden=false;placement.open(inline);
    toggle.setAttribute('aria-expanded','true');toggle.setAttribute('aria-pressed','true');
    showBook=false;resize();sync();
    timer=setInterval(()=>{if(signature!==context())sync();else if(visible()){refreshSession();paint();}},400);
  }
  toggle.onclick=()=>dock.hidden?open():placement.detached()?placement.focus():close();
  function sync(){
    if(!replayState?.picking)placement.resume('replay');
    if(replayState?.active)quotes.clear();
    if(workspace?.appearance.privacyMode&&el('paper-report')&&el('panel').open)closePanel();
    if(dock.hidden || !workspace || signature===context())return;
    signature=context();clearPrints();setSide('buy');
    asset=view&&!view.unavailable?{source:view.source,symbol:view.symbol}:null;
    ccy=currency(asset)||stocks[asset?.source]?.[0]||ccy;
    if(!supported(mode)||(!practice&&invalidBooks.has(mode+'-'+ccy)))mode='spot';
    showBook=false;tab='positions';
    mount();
  }
  function layout(){
    dock.classList.toggle('pd-show-book',showBook);
    syncJump();
    resize();
  }
  // Side docks scroll naturally. Only a short companion window needs a jump shortcut.
  function syncJump(){
    const b=el('paper-switch');
    if(!b)return;
    const portrait=!placement.bottom();
    const jump=placement.detached()&&!['history','trades'].includes(tab)&&main.scrollHeight>main.clientHeight+32;
    b.classList.toggle('pd-jump',jump);
    const label=portrait?(main.scrollTop>16?'↑ 返回下单':'持仓与委托 ↓'):(showBook?'返回下单':'持仓与委托');
    if(b.textContent!==label)b.textContent=label;
  }
  const jumpObserver=new ResizeObserver(()=>requestAnimationFrame(syncJump));
  main.addEventListener('scroll',()=>{if(placement.detached())syncJump();},{passive:true});
  function revealLedger(){
    if(placement.bottom())return;
    const book=el('paper-ledger');
    if(!book)return;
    const top=book.getBoundingClientRect().top-main.getBoundingClientRect().top;
    // Reveal the tabs and first result on shorter displays without jumping on tall ones.
    const entry=book.querySelector('.pd-position,.pd-record,.pd-confirm');
    const first=entry?entry.getBoundingClientRect().bottom-book.getBoundingClientRect().top+8:210;
    const needed=Math.min(book.offsetHeight,first,main.clientHeight);
    main.scrollTop+=top<0?top:Math.max(0,top+needed-main.clientHeight);
  }
  function flash(text,error=false){
    const target=el('paper-message');
    if(!target||!visible())return;
    target.title=text;target.textContent=text;target.classList.toggle('pd-warn',error);
    flashUntil=Date.now()+4500;
  }
  function mount(){
    placement.hide();jumpObserver.disconnect();
    dock.classList.remove('pd-archive-view');
    archiveFrom='positions';archiveScroll=0;
    const token=++epoch;
    review=null;state=null;busy=false;main.inert=false;forms=[];paintBook=empty;flashUntil=0;
    const collapse=button('⌄',close,'pd-close');collapse.id='paper-close';collapse.title='收起模拟交易';
    collapse.setAttribute('aria-label',collapse.title);
    const badge=node('badge',practice?'回放练习':'模拟交易');
    dock.classList.toggle('pd-practice',!!practice);
    const message=node('message');message.id='paper-message';message.setAttribute('role','status');
    const title=node('title',asset?assetLabel(asset)+' · '+venue(asset):'未选择标的','strong');title.id='paper-symbol';
    const live=node('live');live.id='paper-live';
    const swap=button('',()=>{
      if(placement.bottom()){showBook=!showBook;layout();return;}
      const book=el('paper-ledger');
      if(main.scrollTop>16||!book)main.scrollTop=0;
      else main.scrollTop+=book.getBoundingClientRect().top-main.getBoundingClientRect().top;
    },'pd-switch');swap.id='paper-switch';
    const account=dropdown(labels,ccy,v=>{
      mode='spot';ccy=v;tab='account';showBook=true;mount();
    });
    account.id='paper-currency';account.setAttribute('aria-label','模拟账户币种');
    const ending=replayState?.active||replayState?.picking;
    const training=button('',()=>{
      if(replayState?.active||replayState?.picking){toggleReplayMode();return;}
      if(!toolsReady||document.querySelector('.plot.is-multigrid')){notify('请在已加载的单图中开始回放');return;}
      if(!currency(asset)){notify('请先切换到支持模拟交易的个股或现货交易对');return;}
      toggleReplayMode();
      if(replayState?.picking&&placement.detached()){
        placement.focusMain('replay');
        const chart=document.getElementById('chart');
        chart.tabIndex=-1;
        chart.focus({preventScroll:true});
      }
    },'pd-shortcut');
    training.id='paper-practice';
    const label=replayState?.active?'退出回放':replayState?.picking?'取消选点':'回放练习';
    training.title=ending?label:'回放练习 · 双击主图上的 K 线选择起点，用虚拟资金练习';
    training.setAttribute('aria-label',label);
    training.append(panelIcon(ending?'close':'practice'),node('shortcut-label',label,'span'));
    training.classList.toggle('pd-ending',!!ending);
    const stats=button('',showStatistics,'pd-shortcut');
    stats.id='paper-stats';
    stats.title='交易统计 · 查看盈亏、胜率和回放记录';
    stats.setAttribute('aria-label','交易统计');
    stats.append(panelIcon('statistics'),node('shortcut-label','交易统计','span'));
    head.replaceChildren(badge,title,live,message);
    if(!replayState?.active&&mode==='spot')head.append(account);
    const controls=placement.control();
    head.append(training,stats,swap,...controls,collapse);
    if(!visible()){
      head.replaceChildren(badge,node('muted','隐私模式已开启'),...controls,collapse);
      main.replaceChildren(node('empty','模拟账户已隐藏。关闭隐私模式后可继续练习。'));
      resize();return;
    }
    const unavailable=replayState?.active&&(!practice||!asset||assetKey(asset)!==assetKey(practice.asset));
    if(replayState?.picking||unavailable){
      head.replaceChildren(badge,title,training,...controls,collapse);
      main.replaceChildren(node('empty',replayState?.picking?
        '按住左键拖动查看历史，双击主图上的 K 线选择起点。按 Esc 取消选点，返回日常模拟。':
        '该标的或历史价格暂不支持回放练习，日常模拟账户暂停下单和撮合。'));
      resize();return;
    }
    const heading=node('archive-heading');
    const back=button('',()=>el('paper-archive')?.click(),'pd-record-back');
    back.id='paper-archive-back';back.title='返回模拟交易';back.setAttribute('aria-label',back.title);
    back.append(panelIcon('back'));
    heading.append(back,node('archive-title','交易记录','strong'));
    head.append(heading);
    main.replaceChildren(node('empty','正在读取模拟账本…'));
    layout();
    function render(data){
      state=data;
      const trade=node('trade'),book=node('book');
      trade.id='paper-trade';book.id='paper-ledger';
      main.replaceChildren(trade,book);
      for(const section of [main,trade,book])jumpObserver.observe(section);
      tickets();ledger();paint();layout();
      if(showBook)revealLedger();
    }
    if(practice){render((marginBook()||practice).snapshot());return;}
    backendCall({op:'paper_snapshot',ccy}).then(data=>{
      if(token!==epoch||!valid())return;
      if(data?.ccy!==ccy)throw Error('模拟账户数据不完整');
      if(!remember(data)){mount();return;}
      render(marginBook()?.snapshot(0,data.session)||data);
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
    const beside=!placement.bottom()&&forms.length&&!review&&!['history','trades'].includes(tab);
    write(live,'textContent',practice?(beside?'回放':quoteText(q.price))+' · '+stamp(q.at):isIndex(asset)?'指数 · 仅看盘':
      view?.needsKey?'待配置行情密钥':!currency(asset)?'仅看盘':
      sessionText+(q?(beside?'报价时间 ':quoteText(q.price)+' · ')+clock(q.at):'等待新报价'));
    write(live,'title',practice?'回放时间与收盘价，独立虚拟资金，不影响日常模拟账户。':sessionText+'报价接收时间，数据可能延迟。仅模拟交易，不发送真实订单。');
    if(flashUntil && Date.now()>flashUntil){
      el('paper-message').title=el('paper-message').textContent='';flashUntil=0;
      dock.querySelector('.pd-filled')?.classList.remove('pd-filled');
    }
    forms.forEach(f=>f.update());paintBook();paintPrints(q);
    if(review?.expires){
      const left=Math.ceil((review.expires-Date.now())/1000);
      write(review.go,'disabled',left<=0||busy);
      write(review.go,'textContent',left>0?review.label+' ('+left+'s)':'报价已失效，请返回');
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
    if(box.closest('#paper-ledger'))revealLedger();
    else if(!placement.bottom())main.scrollTop=0;
  }
  async function run(req,done){
    if(busy||!valid())return;
    const token=epoch;
    busy=true;main.inert=true;
    try{
      const book=practice;
      if(replayState?.picking||(replayState?.active&&!book))return;
      const margin=marginBook(),local=margin||book;
      const result=local?(req.op==='paper_snapshot'?local.snapshot(req.offset,state.session):
        local.execute(req,practice?practice.quote().at:Date.now(),state.session)):await backendCall(req);
      if(margin&&!book&&req.op!=='paper_snapshot'&&req.op!=='paper_preview')persist(margin);
      if(book&&result.outcome==='filled')saveReport();
      if(!local&&result.ccy&&!remember(result))return;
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
  // Public snapshots supply prices, not depth. Display only received samples for this
  // chart (or revealed replay closes), never extrapolated bids, asks or future bars.
  let prints=[],printKey='',side='buy',paintPrints=empty;
  function clearPrints(){prints=[];printKey='';paintPrints=empty;}
  function recordQuote(price,at,key){
    if(printKey!==key){printKey=key;prints=[];}
    if(prints[0]?.at===at)prints.shift();
    prints.unshift({price,at});prints.length=Math.min(prints.length,6);
  }
  function setSide(next){
    side=next;dock.dataset.side=next;
    for(const b of dock.querySelectorAll('.pd-direction button'))b.setAttribute('aria-pressed',String(b.dataset.side===next));
  }
  function addPortraitControls(pair){
    const direction=node('direction');
    for(const f of forms){
      const b=button(f.action,()=>{
        if(busy||side===f.side)return;
        dismiss();setSide(f.side);
      },'pd-'+f.side);
      b.id='paper-side-'+f.side;b.dataset.side=f.side;direction.append(b);
    }
    pair.prepend(direction);
    setSide(side);
    const tape=node('tape'),last=node('last-price','—','strong'),list=node('prints');
    tape.append(node('muted',practice?'回放收盘价':'最新价'),last,node('muted',ccy),list);
    pair.append(tape);
    const rows=new Map();
    let painted;
    // Keep the pressed price stable until release, even with fast tick updates.
    const held=new Set();
    list.onpointerdown=e=>{
      if(e.button===0&&e.target.closest('.pd-print'))held.add(e.pointerId);
    };
    list.onpointerup=list.onpointercancel=list.onpointerleave=e=>held.delete(e.pointerId);
    paintPrints=q=>{
      if(placement.bottom())return;
      if(q&&!prints.length)recordQuote(q.price,q.at,assetKey(asset));
      write(last,'textContent',q?quoteText(q.price):'—');
      write(last.dataset,'sign',!q||!prints[1]||q.price===prints[1].price?'flat':q.price>prints[1].price?'up':'down');
      if(painted===prints[0]||(prints.length&&(held.size||list.querySelector(':focus-visible'))))return;
      painted=prints[0];
      if(!prints.length){list.replaceChildren();rows.clear();return;}
      if(!list.firstChild)list.append(node('muted',practice?'已回放 · 点选限价':'最近报价 · 点选限价'));
      // Quotes enter at the front and expire at the tail. Retain each button and
      // its captured limit price for as long as the corresponding sample is visible.
      for(const [sample,b] of rows){
        if(!prints.includes(sample)){b.remove();rows.delete(sample);}
      }
      for(let i=prints.length-1;i>=0;i--){
        const sample=prints[i],{price,at}=sample,older=prints[i+1]?.price;
        let b=rows.get(sample);
        if(!b){
          b=button('',()=>{
            if(busy||review||!valid())return;
            forms[side==='buy'?0:1].setLimit(price);
          },'pd-print');
          b.title='填入限价 '+decimal(price,12)+' '+ccy;
          b.append(node('value',quoteText(price),'b'),node('muted',practice?stamp(at):clock(at),'small'));
          rows.set(sample,b);list.firstChild.after(b);
        }
        write(b.dataset,'sign',price>older?'up':price<older?'down':'flat');
      }
    };
  }
  function tickets(preserveKinds=false){
    paintPrints=empty;
    const kinds=preserveKinds?forms.map(f=>f.kind()):[];
    const section=el('paper-trade'),nav=node('nav'),pair=node('pair');
    section.replaceChildren(nav,pair);forms=[];
    const leveraged=mode!=='spot';
    for(const [id,label] of Object.entries(modeName)){
      if(!supported(id))continue;
      const b=button(id==='spot'&&stock(asset)?'股票':label,()=>{
        if(mode===id||busy)return;
        mode=id;leverage=2;tab='positions';setSide('buy');showBook=false;mount();
      },'pd-tab');
      b.id='paper-'+id;b.setAttribute('aria-pressed',String(mode===id));nav.append(b);
      if(!practice&&invalidBooks.has(id+'-'+ccy)){
        b.disabled=true;b.title='账本异常，原记录已保留';
      }
    }
    const cn=asset?.source==='ashare',star=cn&&asset.symbol.startsWith('688');
    if(leveraged){
      const lock=currentPosition()||currentOrder(),levels=paperMargin.levels(mode,asset.source);
      leverage=lock?.leverage||(levels.includes(leverage)?leverage:2);
      const multiplier=dropdown(Object.fromEntries(levels.map(n=>[n,'逐仓 '+n+'×'])),String(leverage),v=>{
        dismiss();leverage=Number(v);paint();
      });
      multiplier.id='paper-leverage';multiplier.disabled=!!lock;
      multiplier.setAttribute('aria-label','逐仓杠杆倍数');
      multiplier.title=lock?'撤单并平仓后可调整倍数':'仅影响本次模拟下单的保证金';
      nav.append(multiplier);
    }
    const description=mode==='contract'?'线性合约 · 现货参考价':mode==='margin'?(stock(asset)?'模拟融资融券':'模拟借币'):'';
    const rate=node('rate',(description?description+' · ':cn&&currency(asset)?(star?'200 股起':'100 股一手')+' · T+1 · ':'')+'费率 '+Number(state.feeRate)*100+'%');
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
      const form=makeForm(side,kinds[forms.length]);forms.push(form);pair.append(form.shell);
    }
    addPortraitControls(pair);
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
  function makeForm(side,previousKind){
    const leveraged=mode!=='spot';
    const pos=currentPosition(),closing=leveraged&&!!pos&&((side==='buy')===(pos.direction==='short'));
    const funded=leveraged?!closing:side==='buy';
    const action=leveraged?paperMargin.action(side,closing):sideText(side);
    const buy=side==='buy',skin='pd-'+side,id='paper-'+side;
    const shell=node('side '+skin),form=node('form');shell.append(form);
    const avail=node('line'),balance=node('value','','b');
    avail.append(node('muted',funded?'可用':closing?'可平':'可卖','span'),balance);form.append(avail);
    const field=(key,label,suffix)=>{
      const row=node('field',undefined,key==='price'?'div':'label'),input=element('input');
      input.type='text';input.inputMode='decimal';input.autocomplete='off';input.maxLength=25;
      input.id=id+'-'+key;input.placeholder='0';input.setAttribute('aria-label',sideText(side)+label);
      row.append(node('muted',label,'span'),input,node('unit',suffix,'span'));form.append(row);
      return input;
    };
    const price=field('price','价格',ccy);
    let kind='limit',priceDirty=false,limitDraft='';
    const latest=button('最新',()=>{const q=fresh(asset);if(q){price.value=decimal(q.price,12);priceDirty=true;update();}},'pd-latest');
    latest.id=id+'-last';latest.title='填入最新报价';price.parentNode.append(latest);
    const selector=dropdown({limit:'限价',market:'市价'},kind,v=>{
      if(kind===v)return;
      if(review)dismiss();
      if(kind==='limit')limitDraft=price.value;
      kind=v;price.readOnly=v==='market';price.tabIndex=price.readOnly?-1:0;
      latest.hidden=price.readOnly;
      price.placeholder=price.readOnly?'等待报价':'0';
      price.value=price.readOnly?'':limitDraft;
      update();
    });
    selector.id=id+'-kind';selector.className='pd-kind';
    selector.setAttribute('aria-label',action+'价格类型');
    price.parentNode.firstChild.replaceWith(selector);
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
    const note=node('line pd-note'),submit=button('模拟'+action+' '+(stock(asset)?assetLabel(asset):base(asset)),prepare,'pd-action');
    submit.title=submit.textContent;
    submit.id=id;form.append(note,submit);
    let driver='qty',selection=0,why='';
    const available=()=>funded?state.available:(state.positions.find(p=>assetKey(p)===assetKey(asset))?.available||'0');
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
      write(selector.options[1],'disabled',!!stockStatus()&&!stockStatus().canMarket);
      if(kind==='market')write(price,'value',q?decimal(q.price,12):'');
      const pr=kind==='market'?(q?decimal(q.price,12):''):price.value.trim();
      const p=validNumber(pr,12)?fixed(pr,12):0n;
      const free=fixed(available()),rate=fixed(state.feeRate);
      write(balance,'textContent',fmt(available())+' '+(funded?ccy:unit(asset)));
      const factor=BigInt(leveraged?leverage:1);
      const collateral=n=>(n+factor-1n)/factor;
      const required=n=>collateral(n)+feeFor(n);
      let max=funded?(p?roundQty(free*scale*factor*pxScale/(p*(scale+rate*factor))):0n):free;
      if(funded&&max&&required(mul(max,p))>free){
        // Collateral rounds up. Even a one-unit difference can cover several low-priced tokens.
        let lo=0n,hi=max;
        while(lo<hi){
          const mid=(lo+hi+1n)/2n;
          if(required(mul(mid,p))>free)hi=mid-1n;else lo=mid;
        }
        max=roundQty(lo);
      }
      write(slider,'disabled',!max||!q);
      if(driver==='percent'){
        write(qty,'value',selection&&p?plain(roundQty(max*BigInt(selection)/100n)):'');
      }else if(driver==='amount'){
        write(qty,'value',validNumber(amount.value.trim(),8)&&p?plain(roundQty(fixed(amount.value.trim())*pxScale/p)):'');
      }
      const raw=qty.value.trim(),size=validNumber(raw,8)?fixed(raw):0n;
      const volume=mul(size,p),fee=feeFor(volume);
      if(driver!=='amount')write(amount,'value',volume?plain(volume):'');
      if(driver!=='percent')selection=max?Math.min(100,Number(size*100n/max)):0;
      write(slider,'value',String(selection));
      if(slider.style.getPropertyValue('--level')!==selection+'%')slider.style.setProperty('--level',selection+'%');
      for(const b of steps.children){
        write(b,'disabled',slider.disabled);
        b.classList.toggle('pd-chosen',selection>0 && b.textContent===selection+'%');
      }
      const locked=state.positions.find(o=>assetKey(o)===assetKey(asset))?.locked;
      const block=tradeBlock(q,kind);
      const odd=cn && (star?(size<200n*scale&&(buy||size!==free)):(size%(100n*scale)!==0n&&(buy||size%(100n*scale)!==free%(100n*scale))));
      const step=star?'科创板至少 200 股':'按 100 股整手申报';
      why=leveraged&&currentOrder()?'已有挂单，请先撤单':block?block:!q?'等待有效报价':!p?'请输入有效限价':
        cn&&(!practice||kind==='limit')&&p%10000000000n?'限价最小单位为 0.01 元':
        cn&&kind==='limit'&&q.lower&&q.upper&&(Number(pr)<Number(q.lower)||Number(pr)>Number(q.upper))?'限价范围 '+q.lower+'–'+q.upper+' 元':
        !leveraged&&!buy&&!free&&Number(locked)?'T+1 · 今日买入 '+fmt(locked)+' 股':
        !free?(funded?'无可用余额':'暂无可卖持仓'):
        cn&&buy&&p&&!max?'可用余额不足最低申报股数':
        !size?(cn&&(driver==='percent'&&selection||driver==='amount'&&amount.value)?step:raw||amount.value?'请输入有效数量':''):
        stock(asset)&&size%scale?'股票仅支持整数股':odd?step:!volume?'金额太小':
        funded&&required(volume)>free?(leveraged?'保证金不足，需含手续费':'可用余额不足，需含手续费'):
        !funded&&size>free?(closing?'超过可平数量':'超过可卖数量'):'';
      note.classList.toggle('pd-warn',!!why && !!(raw||amount.value));
      const hint=why||(leveraged&&funded?'保证金 '+fmt(plain(collateral(volume)))+' '+ccy:'预估手续费　'+fmt(plain(fee))+' '+ccy);
      const ratio=!why&&selection?selection+'%':'';
      if(note.textContent!==hint+ratio){
        note.textContent=hint;
        if(ratio)note.append(node('ratio',ratio,'span'));
      }
      write(submit,'disabled',!!why||!size||!q||!!review);
    }
    price.oninput=()=>{priceDirty=true;update();};
    qty.oninput=()=>{driver='qty';update();};
    amount.oninput=()=>{driver='amount';update();};
    slider.oninput=()=>{selection=Number(slider.value);driver='percent';update();};
    function prepare(){
      if(!valid()||busy||review)return;
      setSide(side);pausePractice();update();
      const q=fresh(asset);
      if(submit.disabled||!q)return;
      const ticket={ccy,...asset,side,kind,qty:qty.value.trim(),revision:state.revision};
      if(leveraged)ticket.leverage=leverage;
      function useQuote(quote){
        const {price,at,...details}=quote;
        for(const k of ['exchangeAt','printType','lower','upper'])delete ticket[k];
        Object.assign(ticket,details,{price:decimal(price,12),quoteAt:at});
      }
      useQuote(q);
      if(kind==='limit')ticket.limitPrice=price.value.trim();
      run({...ticket,op:'paper_preview'},p=>{
        const label=kindText(kind)+action+(leveraged?' · '+modeName[mode]+' '+leverage+'×':'');
        const costLabel=kind==='limit'?(buy?'最多支出':'最少收入'):(buy?'预计支出':'预计收入');
        const rows=[[kind==='limit'?'委托价格':'预览锁定价',(ticket.limitPrice||ticket.price)+' '+ccy],['数量',ticket.qty+' '+unit(asset)],
          ['预估手续费',fmt(p.fee)+' '+ccy],leveraged?[closing?'释放保证金':'占用保证金',money(p.margin)+' '+ccy]:[costLabel,money(Math.abs(p.delta))+' '+ccy]];
        if(kind==='limit')rows.push(['撮合方式',stockStatus()?.canMarket===false?'等待竞价结果':buy?'最新价 ≤ 限价':'最新价 ≥ 限价']);
        if(practice){
          if(kind==='limit')rows.at(-1)[1]='收盘价可成交则立即成交，否则等后续 K 线触价';
          else rows[0][0]='回放收盘价';
        }
        confirmInline(form,(practice?'回放 · ':'')+label+' · '+assetLabel(asset),rows,'确认模拟'+action,skin,()=>{
          const quote=fresh(asset);
          if(!quote || (p.expires&&Date.now()>=p.expires)){dismiss();flash('报价已失效，请重新确认',true);return;}
          if(kind==='limit')useQuote(quote);
          run({...ticket,op:'paper_confirm'},data=>{
            state=data;dismiss();
            driver='qty';qty.value='';amount.value='';selection=0;
            if(leveraged)tickets(true);
            settled(data,data.outcome==='open',true);
          });
        },p.expires);
      });
    }
    function setLimit(value){
      selector.value='limit';selector.onchange();
      price.value=decimal(value,12);price.oninput();
    }
    function prepareExit(){
      setSide(side);main.scrollTop=0;
      selector.value='market';selector.onchange();
      if(selector.options[1].disabled){selector.value='limit';selector.onchange();}
      qty.value=available();driver='qty';update();
      qty.focus();qty.select();
    }
    if(previousKind==='market'&&stockStatus()?.canMarket!==false){selector.value='market';selector.onchange();}
    return {shell,side,action,update,prepareExit,setLimit,kind:()=>kind};
  }

  function ledger(fill=null){
    const book=el('paper-ledger');
    if(!book||!state)return;
    paintBook=empty;
    const nav=node('nav'),body=node('records');
    book.replaceChildren(nav,body);
    const pages={positions:'持仓'+(state.positions.length?' ('+state.positions.length+')':''),
      orders:'当前委托'+(state.pending.length?' ('+state.pending.length+')':''),account:'资产',
      history:'历史委托',trades:'成交记录'};
    const archive=['history','trades'].includes(tab);
    const leaving=dock.classList.contains('pd-archive-view')&&!archive;
    dock.classList.toggle('pd-archive-view',archive);
    function select(id){
      if(id===tab)return;
      if(review?.surface===body)dismiss();
      if(!archive&&id==='history'){
        archiveFrom=tab;archiveScroll=main.scrollTop;
      }
      tab=id;
      if(state.offset>0)page(0);else ledger();
    }
    for(const id of archive?['history','trades']:['positions','orders','account']){
      const b=button(pages[id],()=>select(id),'pd-tab');
      b.id='paper-'+id;b.setAttribute('aria-pressed',String(tab===id));nav.append(b);
    }
    const log=button('',()=>select(archive?archiveFrom:'history'),'pd-archive');
    log.id='paper-archive';log.title=archive?'返回'+pages[archiveFrom]:'历史委托与成交记录';
    log.setAttribute('aria-label',log.title);log.setAttribute('aria-expanded',String(archive));
    log.append(panelIcon(archive?'close':'history'));nav.append(log);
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
      const floatingMetric=metric('浮动盈亏','—');
      metric('已实现盈亏',money(state.realized));metric('累计手续费',money(state.fees));
      if(mode!=='spot')metric('占用保证金',money(state.used));
      const scope=ccy+(mode==='spot'?'':' '+modeName[mode]);
      const reset=button('重置 '+scope+' 账户',()=>{
        confirmInline(body,'重置 '+scope+' 模拟账户？',[
          ['将清除','该账户全部模拟委托、成交和持仓'],['恢复余额',money(state.start)+' '+ccy]],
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
      if(mode!=='spot'){
        const rules=mode==='contract'?'线性合约以现货价模拟，不计资金费。':'借款和借券仅作模拟，不核验券源，不计利息。';
        body.append(summary,node('explain',rules+' 每种模式和币种独立记账，初始 100,000 '+ccy+'。单向逐仓，每个标的限一笔挂单。权益不足名义价值的 0.5% 时模拟强平，单仓损失以保证金和开仓费为限。仅保留最近 250 条明细。'+
          (practice?'回放按 K 线撮合，同根先看开盘，已有仓位优先检查强平。退出仅保留统计。':'仅按收到的有效报价撮合，回放和离线期间暂停。美股限常规时段，当日有效。')));
        if(!practice)body.append(reset);
      }else if(practice){
        body.append(summary,node('explain','每次以 100,000 '+ccy+' 开始。市价按当前收盘价成交，限价未成交时等后续 K 线触价，跳空按更优开盘价。仅按 K 线模拟，挂单保留至撤销或本次回放结束。退出后仅保留练习统计。'));
      }else body.append(summary,node('explain',note),reset);
      paintBook=()=>{
        let value=0,profit=0;
        for(const p of state.positions){
          const price=mark(p);
          value+=p.direction?floating(p,price)+Number(p.entryFee):price*Number(p.qty);
          profit+=floating(p,price);
        }
        write(equity,'textContent',Number.isFinite(value)?money(value+Number(state.cash)):'—');
        write(floatingMetric,'textContent',Number.isFinite(profit)?money(profit):'—');
      };
    }else if(tab==='positions'){
      const current=p=>asset&&assetKey(p)===assetKey(asset);
      const filled=p=>fill&&assetKey(fill)===assetKey(p);
      const priority=p=>filled(p)?2:current(p)?1:0;
      const items=[...state.positions].sort((a,b)=>priority(b)-priority(a));
      for(const p of items){
        const card=node('position'),top=node('position-top'),grid=node('position-grid');
        if(filled(p))card.classList.add('pd-filled');
        const short=p.direction==='short';
        const tag=node('tag',p.direction?modeName[mode]+' · '+(short?'空头':'多头')+' '+p.leverage+'×':stock(p)?'股票':'现货','span');
        if(p.direction)tag.classList.add(short?'pd-short':'pd-long');
        const instrument=link(p);
        top.append(instrument,tag,node('muted',venue(p),'span'));
        const exit=button(p.direction?'平仓':'卖出',()=>{
          if(!current(p)||!forms.length||busy)return;
          dismiss();showBook=false;layout();forms[short?0:1].prepareExit();
        },'pd-exit');
        exit.disabled=Number(p.available)<=0||!!currentOrder()&&!!p.direction;
        exit.title=exit.disabled?'暂无可用数量，请查看冻结或锁定情况':'填入可用数量，预览后再确认';
        if(current(p)&&forms.length)top.append(exit);
        const perf=node('performance'),pnl=node('pnl','—','strong'),pct=node('pct','','span');
        perf.append(node('muted','浮动盈亏 · '+ccy,'span'),pnl,pct);
        function metric(label,text){
          const part=node('metric'),number=node('value',text,'b');
          part.append(node('muted',label,'span'),number);grid.append(part);return number;
        }
        metric('持仓量 · '+unit(p),fmt(p.qty));
        const avg=p.entry||Number(p.basis)/Number(p.qty);
        metric('持仓均价',quoteText(avg)).title=fmt(avg,12);
        const last=metric('最新价','—');
        metric(p.direction?'可平':'可卖',fmt(p.available));
        const value=metric(p.direction?'逐仓保证金':'持仓市值',p.direction?totalText(p.margin):'—');
        if(p.direction)metric('预估强平价',Number(p.liquidation)>0?quoteText(p.liquidation):'—');
        else metric(Number(p.locked)?'锁定':'委托冻结',fmt(Number(p.locked)||Math.max(0,Number(p.qty)-Number(p.available))));
        card.append(top,perf,grid);
        if(mode==='margin'){
          const loan=short?fmt(p.qty)+' '+unit(p):totalText(Number(p.basis)-Number(p.margin))+' '+ccy;
          card.append(node('muted',(stock(p)?short?'模拟融券 ':'模拟融资 ':short?'模拟借入 ':'模拟借款 ')+loan,'small'));
        }
        body.append(card);
        marked.push(()=>{
          const price=mark(p),delta=floating(p,price);
          const signed=v=>(v>0?'+':'')+totalText(v);
          write(last,'textContent',price?quoteText(price):'—');
          write(last,'title',price?fmt(price,12):'');
          write(pnl,'title',Number.isFinite(delta)?money(delta)+' '+ccy:'');
          if(!p.direction)write(value,'textContent',price?totalText(price*Number(p.qty)):'—');
          write(pnl,'textContent',Number.isFinite(delta)?signed(delta):'—');
          const ratio=delta/Number(p.margin||p.basis)*100;
          write(pct,'textContent',Number.isFinite(ratio)?'('+(ratio>0?'+':'')+fmt(ratio,2,2)+'%)':'');
          write(pct,'title',p.direction?'浮动盈亏 ÷ 逐仓保证金':'浮动盈亏 ÷ 持仓成本');
          write(perf.dataset,'sign',delta>0?'up':delta<0?'down':'flat');
        });
      }
      paintBook=()=>marked.forEach(refresh=>refresh());
    }else if(tab==='orders'){
      for(const o of [...state.pending].reverse()){
        const cancel=button('撤单',()=>{
          if(review)dismiss();
          run({op:'paper_cancel',ccy,orderId:o.id,revision:state.revision},data=>{
            state=data;if(mode!=='spot')tickets(true);ledger();flash(assetLabel(o)+' 已撤单，可用额度已恢复');
          });
        },'pd-cancel');
        cancel.dataset.order=o.id;
        if(!practice&&stock(o)&&!state.session?.canCancel){cancel.disabled=true;cancel.title=state.session?.label||'当前不可撤单';cancel.textContent='不可撤';}
        row([link(o),venue(o)],[(o.action||sideText(o.side))+' '+fmt(o.limitPrice,12),stamp(o.created)],
          [fmt(o.qty)+' '+unit(o),'限价委托'],[cancel]);
      }
    }else if(tab==='history'){
      for(const o of state.history){
        row([link(o),venue(o)],[kindText(o.kind)+(o.action||sideText(o.side)),stamp(o.created)],
          [o.limitPrice?fmt(o.limitPrice,12):'市价',fmt(o.qty)+' '+unit(o)],
          [o.status==='filled'?'已成交':o.status==='expired'?'已过期':o.status==='rejected'?'未成交':'已撤销',o.fillPrice?fmt(o.fillPrice,12):'—']);
      }
    }else{
      for(const t of state.trades){
        const r=row([link(t),venue(t)],[(t.action||sideText(t.side))+' '+fmt(t.price,12),stamp(t.at)],
          [fmt(t.qty)+' '+unit(t),'费 '+fmt(t.fee)],
          [money(t.delta),(t.closing??(t.side==='sell'))?'盈亏 '+money(t.pnl):'资金变动']);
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
    if(!placement.bottom()&&archive)main.scrollTop=0;
    if(!placement.bottom()&&leaving)main.scrollTop=archiveScroll;
    syncJump();paintBook();
  }
  return {open,close,tick,restore,sync,symbols,beginPractice,advancePractice,endPractice,
    rejoin:placement.rejoin,windowReady:placement.windowReady,replacesList:placement.replacesList,revealList:placement.revealList,
    clearQuotes:()=>{quotes.clear();prints=[];paintPrints(null);}};
})();
