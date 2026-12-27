'use strict';
// One instrument, one run. Only the current bar crosses this boundary. The practice
// book has no wall clock, native bridge, live quotes, credentials or durable orders.
function createPaperPractice(asset,ccy,first){
  const scale=100000000n,priceScale=1000000000000n;
  const units=(s,n=8)=>{
    const [whole,frac='']=String(s).split('.');
    if(!/^\d{1,12}(?:\.\d+)?$/.test(s)||frac.length>n)throw Error('数量或价格格式无效');
    const raw=BigInt(whole+frac.padEnd(n,'0'));
    if(!raw)throw Error('数量与价格必须为正数');
    return raw;
  };
  function format(raw,n=8){
    const str=String(raw<0n?-raw:raw).padStart(n+1,'0');
    return (raw<0n?'-':'')+str.slice(0,-n)+('.'+str.slice(-n)).replace(/\.?0+$/,'');
  }
  const volume=(size,price)=>(size*price+priceScale/2n)/priceScale;
  const feeFor=amount=>(amount+500n)/1000n;
  const day=t=>Math.floor((t+8*3600000)/86400000);
  const cn=asset.source==='ashare',stock=cn||['alpaca','hkstock'].includes(asset.source);
  const start=100000n*scale,pending=[],history=[],trades=[],exits=[];
  let cash=start,basis=0n,held=0n,locked=0n,fees=0n,realized=0n;
  let revision=0,serial=0,at=0,current=0n;
  const cashFree=()=>cash-pending.reduce((n,o)=>n+o.frozen,0n);
  const free=()=>held-locked-pending.reduce((n,o)=>o.side==='sell'?n+o.size:n,0n);
  function orderView(o){
    return {...asset,ccy,id:o.id,qty:format(o.size),side:o.side,kind:o.kind,created:o.created,
      limitPrice:o.limit?format(o.limit,12):null};
  }
  function snapshot(offset=0){
    const pageSize=20;
    return {ccy,revision,start:format(start),cash:format(cash),realized:format(realized),fees:format(fees),
      available:format(cashFree()),frozen:format(cash-cashFree()),feeRate:'0.001',
      positions:held?[{...asset,qty:format(held),basis:format(basis),locked:format(locked),available:format(free())}]:[],
      pending:pending.map(orderView),offset,pageSize,more:trades.length>offset+pageSize,moreHistory:history.length>offset+pageSize,
      trades:trades.slice(offset,offset+pageSize),history:history.slice(offset,offset+pageSize)};
  }
  function fill(order,price){
    const {side,size}=order,buy=side==='buy';
    const amount=volume(size,price),fee=feeFor(amount);
    const delta=buy?-amount-fee:amount-fee;
    const removed=buy?0n:(basis*size+held/2n)/held;
    const pnl=buy?0n:delta-removed;
    if(!buy)exits.push(pnl);
    cash+=delta;fees+=fee;realized+=pnl;
    held+=buy?size:-size;
    basis+=buy?-delta:-removed;
    if(cn&&buy)locked+=size;
    const entry=orderView(order);
    history.unshift({...entry,status:'filled',fillPrice:format(price,12)});
    trades.unshift({...entry,at,price:format(price,12),fee:format(fee),delta:format(delta),pnl:format(pnl),cash:format(cash)});
  }
  function crossed(o,price){return o.side==='buy'?price<=o.limit:price>=o.limit;}
  function advance(bar){
    if(!Number.isSafeInteger(bar.timestamp)||bar.timestamp<=at)throw Error('回放时间无效');
    const [open,low,high,close]=[bar.open,bar.low,bar.high,bar.close].map(p=>{
      if(!Number.isFinite(p)||p<=0)throw Error('回放价格无效');
      return units(/[eE]/.test(String(p))||String(p).split('.')[1]?.length>12?p.toFixed(12):String(p),12);
    });
    if(low>open||low>close||high<open||high<close)throw Error('回放价格范围无效');
    if(day(bar.timestamp)!==day(at))locked=0n;
    at=bar.timestamp;current=close;revision++;
    let matched=0;
    // Gap through the limit gets the opening price. Otherwise fill at the limit on touch.
    for(let i=0;i<pending.length;){
      const o=pending[i];
      if(!crossed(o,o.side==='buy'?low:high)){i++;continue;}
      const price=crossed(o,open)?open:o.limit;
      if(!volume(o.size,price)){i++;continue;}
      pending.splice(i,1);fill(o,price);matched++;
    }
    return matched;
  }
  function execute(req){
    if(req.ccy!==ccy||req.revision!==revision)throw Error('回放已变化，请重新预览');
    if(req.op==='paper_cancel'){
      const i=pending.findIndex(o=>o.id===req.orderId);
      if(i<0)throw Error('该委托已成交或已撤销');
      history.unshift({...orderView(pending.splice(i,1)[0]),status:'cancelled'});
      revision++;return snapshot();
    }
    if(!['paper_preview','paper_confirm'].includes(req.op)||req.source!==asset.source||req.symbol!==asset.symbol||
       !['buy','sell'].includes(req.side)||!['market','limit'].includes(req.kind))throw Error('练习委托无效');
    const buy=req.side==='buy',size=units(req.qty);
    const limit=req.kind==='limit'?units(req.limitPrice,12):null;
    const amount=volume(size,limit||current),fee=feeFor(amount);
    if(!amount)throw Error('委托金额过小');
    if(stock&&size%scale)throw Error('股票仅支持整数股');
    if(cn){
      const min=asset.symbol.startsWith('688')?size<200n*scale:size%(100n*scale)!==0n;
      if(min&&(buy||size!==free()))throw Error('请按整手或最低申报股数练习');
      if(limit&&limit%10000000000n)throw Error('限价最小单位为 0.01 元');
    }
    if(buy&&amount+fee>cashFree())throw Error('可用余额不足，需预留手续费');
    if(!buy&&size>free())throw Error('可卖数量不足');
    if(req.op==='paper_preview')return {fee:format(fee),delta:format(buy?-amount-fee:amount-fee)};
    const order={side:req.side,kind:req.kind,size,limit,id:++serial,created:at,frozen:buy?amount+fee:0n};
    const immediate=!limit||crossed(order,current);
    if(immediate)fill(order,current);
    else pending.push(order);
    revision++;
    return {...snapshot(),outcome:immediate?'filled':'open'};
  }
  function statistics(){
    let wins=0,losses=0,gain=0n,loss=0n,best=null,worst=null,net=0n;
    const curve=['0'],interval=Math.max(1,Math.ceil(exits.length/96));
    exits.forEach((n,i)=>{
      if(n>0n){wins++;gain+=n;}
      if(n<0n){losses++;loss+=n;}
      if(best===null||best<n)best=n;
      if(worst===null||worst>n)worst=n;
      net+=n;
      if((i+1)%interval===0||i===exits.length-1)curve.push(format(net));
    });
    return {...asset,ccy,from:first.timestamp,to:at,fills:trades.length,sells:exits.length,wins,losses,
      best:best===null?null:format(best),worst:worst===null?null:format(worst),gain:format(gain),loss:format(loss),
      realized:format(realized),floating:format(volume(held,current)-basis),fees:format(fees),curve};
  }
  advance(first);
  return {asset,ccy,snapshot,advance,execute,statistics,quote:()=>({at,price:Number(format(current,12))})};
}

// Keep the chart clock when a run is reviewed in another time zone.
function practiceStamp(timestamp,zone){
  const options={timeZone:zone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false};
  try{return new Date(timestamp).toLocaleString('zh-CN',options);}
  catch{return new Date(timestamp).toLocaleString('zh-CN',{...options,timeZone:'UTC'});}
}

// A report never combines different currencies, books or replay sessions.
function showPaperReport(ccy,practice,margin,sessionId=null){
  const owner=workspace,body=openPanel('模拟交易统计');
  const block=(name,text,tag='div')=>element(tag,text,'report-'+name);
  const sheet=element('section',undefined,'paper-report');sheet.id='paper-report';
  const tabs=element('nav',undefined,'panel-segments'),top=block('toolbar');
  tabs.setAttribute('aria-label','统计范围');
  const content=block('body'),caption=block('caption');
  top.append(tabs,caption);sheet.append(top,content);body.append(sheet);
  const current=()=>sheet.isConnected&&$('panel').open&&workspace===owner&&!owner.appearance.privacyMode;
  const modeName=r=>r.mode==='contract'?'合约':r.mode==='margin'?'杠杆':'现货';
  const number=x=>x!=null&&Number.isFinite(Number(x))?Number(x).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:8}):'—';
  const signed=x=>(Number(x)>0?'+':'')+number(x);
  const sign=x=>Number(x)>0?'up':Number(x)<0?'down':'flat';
  // Other books in today's running replay are still live and will be saved again.
  const live=new Set(sessionId==null?[]:[sessionId,sessionId+'-margin',sessionId+'-contract']);
  const history=()=>(Array.isArray(owner.practiceHistory)?owner.practiceHistory:[]).filter(r=>
    r&&!live.has(r.id)&&(!practice||r.id!==practice.id)&&typeof r.symbol==='string'&&typeof r.ccy==='string'&&
    Number.isFinite(r.from)&&Number.isFinite(r.to)&&Array.isArray(r.curve)).slice(0,20);
  let round=0,selected=null,saving=false;
  const range=r=>practiceStamp(r.from,r.zone)+' – '+practiceStamp(r.to,r.zone)+' · '+(r.zone||'UTC');
  const instrument=r=>[r.symbol,modeName(r),venueShort[r.source]||r.source,r.period].filter(Boolean).join(' · ');
  function message(target,title,hint,icon='statistics'){
    const note=block('empty');
    note.setAttribute('role','status');note.append(panelIcon(icon),element('strong',title));
    if(hint)note.append(element('span',hint));
    target.replaceChildren(note);
  }
  function metric(target,name,value,tone){
    const cell=block('metric'),amount=element('strong',value);
    if(tone)amount.dataset.sign=tone;
    cell.append(element('span',name),amount);target.append(cell);
    return cell;
  }
  function curve(r){
    const chart=block('chart'),label=block('label'),readout=element('span','按成交顺序 · '+r.ccy);
    label.append(element('b','累计已实现盈亏'),readout);chart.append(label);
    const values=r.curve.slice(0,97).map(Number);
    if(!r.sells||values.length<2||!values.every(Number.isFinite)){
      chart.append(element('p',r.sells?'暂无有效曲线数据。':'首次'+(r.mode?'平仓':'卖出')+'后显示盈亏曲线。'));
      return chart;
    }
    const max=Math.max(0,...values),min=Math.min(0,...values),last=values.length-1;
    const y=n=>max===min?50:100*(max-n)/(max-min);
    const plot=block('plot'),axis=block('axis'),graph=block('graph'),dot=block('dot'),guide=block('guide');
    chart.dataset.sign=sign(r.realized);
    axis.append(element('span',signed(max)),element('span',min===max?'':signed(min)));
    const shape=(tag,attrs)=>{
      const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [key,value] of Object.entries(attrs))n.setAttribute(key,value);
      return n;
    };
    const svg=shape('svg',{viewBox:'0 0 500 100',preserveAspectRatio:'none','aria-hidden':true});
    const gradient=shape('linearGradient',{id:'paper-fill',x1:0,x2:0,y1:0,y2:1});
    for(const [offset,alpha] of [[0,.2],[1,.015]])
      gradient.append(shape('stop',{offset,'stop-color':'currentColor','stop-opacity':alpha}));
    const line='M'+values.map((v,i)=>(500*i/last)+' '+y(v)).join(' L');
    svg.append(gradient,shape('path',{d:line+' V100 H0 Z',fill:'url(#paper-fill)'}),
      shape('path',{class:'report-zero',d:'M0 '+y(0)+' H500'}),shape('path',{class:'report-curve',d:line}));
    graph.append(svg,guide,dot);plot.append(axis,graph);chart.append(plot);
    // Some books sample the curve. A point index isn't a trade number.
    graph.tabIndex=0;
    for(const [k,v] of Object.entries({role:'slider','aria-label':'查看累计已实现盈亏','aria-valuemin':0,'aria-valuemax':last}))
      graph.setAttribute(k,v);
    let index=last;
    function inspect(i,active=true){
      index=Math.max(0,Math.min(last,i));
      graph.style.setProperty('--x',(index/last*100)+'%');
      dot.style.top=y(values[index])+'%';guide.hidden=!active;
      const text=signed(values[index])+' '+r.ccy;
      graph.setAttribute('aria-valuenow',String(index));
      graph.setAttribute('aria-valuetext',text);
      readout.textContent=active?text:'按成交顺序 · '+r.ccy;
    }
    graph.onpointermove=e=>{
      const rect=graph.getBoundingClientRect();
      if(rect.width)inspect(Math.round((e.clientX-rect.left)/rect.width*last));
    };
    graph.onpointerleave=graph.onblur=()=>inspect(last,false);
    graph.onfocus=()=>inspect(index);
    graph.onkeydown=e=>{
      const keys={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:last};
      if(Object.hasOwn(keys,e.key)){e.preventDefault();e.stopPropagation();inspect(keys[e.key]);}
    };
    inspect(last,false);
    return chart;
  }
  function details(target,r,exercise){
    if(!r.fills){
      const empty=block('blank');
      message(empty,exercise?'这次练习还没有成交':'当前账户还没有模拟成交',
        '完成第一笔模拟交易后可查看统计，'+(r.mode?'平仓':'卖出')+'后会生成盈亏曲线。');
      target.append(empty);return;
    }
    const hero=block('hero'),totals=block('metrics');
    const rate=r.sells?Number((100*r.wins/r.sells).toFixed(1))+'%':'—';
    const exit=r.mode?'平仓':'卖出';
    metric(hero,'已实现盈亏 · '+r.ccy,signed(r.realized),sign(r.realized));
    const wins=metric(hero,exit+'胜率',rate);
    if(r.sells){
      const bar=block('bar');bar.setAttribute('aria-hidden','true');
      for(const [tone,count] of [['up',r.wins],['flat',r.sells-r.wins-r.losses],['down',r.losses]]){
        const part=element('i');part.dataset.sign=tone;part.style.flex=String(Math.max(0,count));bar.append(part);
      }
      wins.append(bar);
    }
    metric(hero,'成交笔数',String(r.fills)).append(element('small',exit+' '+r.sells+' 笔'));
    target.append(hero,curve(r));
    metric(totals,'盈利 / 持平 / 亏损',r.wins+' / '+(r.sells-r.wins-r.losses)+' / '+r.losses);
    metric(totals,'最大单笔盈利',r.wins?signed(r.best):'—',r.wins?'up':'flat');
    metric(totals,'最大单笔亏损',r.losses?signed(r.worst):'—',r.losses?'down':'flat');
    metric(totals,'累计手续费',number(r.fees));
    metric(totals,'平均每笔'+exit,r.sells?signed(r.realized/r.sells):'—');
    if(exercise)metric(totals,exercise==='now'?'当前浮动盈亏':'期末浮动盈亏',signed(r.floating));
    else metric(totals,'平均盈亏比',r.wins&&r.losses?(r.gain/r.wins/(-r.loss/r.losses)).toFixed(2):'—');
    const hint=(r.mode?'按平仓逐笔统计，含部分平仓和强平。':'按卖出逐笔统计，分批卖出分别计数。')+
      '已扣除手续费，不含浮动盈亏。'+(exercise?'':'统计自开户或上次重置以来的成交。');
    target.append(totals,element('p',hint,'hint'));
  }
  function deleteControl(record,header){
    const remove=button('',ask,'report-trash');
    remove.id='paper-delete-run';remove.title='删除这条练习记录';
    remove.setAttribute('aria-label',remove.title);remove.append(panelIcon('trash'));header.append(remove);
    function ask(){
      if(saving||selected!==record||!current())return;
      const confirm=block('confirm'),no=button('取消',cancel),yes=button('删除',erase,'danger');
      no.id='paper-delete-no';yes.id='paper-delete-yes';
      confirm.append(element('span','删除这条练习记录？'),no,yes);
      confirm.onkeydown=e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}
      };
      remove.hidden=true;header.after(confirm);no.focus({preventScroll:true});
      function cancel(){
        if(saving)return;
        confirm.remove();remove.hidden=false;remove.focus({preventScroll:true});
      }
      async function erase(){
        if(saving||!current()||!confirm.isConnected||selected!==record)return;
        const records=owner.practiceHistory,visibleIndex=history().indexOf(record);
        if(visibleIndex<0){select(true);return;}
        const index=records.indexOf(record);
        const next=records.slice();next.splice(index,1);
        saving=true;sheet.inert=true;
        owner.practiceHistory=next;
        let ok=false;
        try{ok=await saveWorkspace();}catch{ /* restore below */ }
        finally{saving=false;sheet.inert=false;}
        if(!ok){
          if(owner.practiceHistory===next)owner.practiceHistory=records;
          if(current()){
            cancel();
            const error=block('error','删除失败，记录已保留。请检查本地存储后重试。');
            error.setAttribute('role','alert');header.after(error);
          }
          return;
        }
        if(!current())return;
        const remaining=history();
        selected=remaining[Math.min(visibleIndex,remaining.length-1)]||null;
        select(true);
        const picker=$('paper-report-selector');
        const active=picker?.offsetWidth?picker:content.querySelector('.report-run[aria-pressed=true]');
        active?.scrollIntoView?.({block:'nearest'});
        (active||$('paper-report-past')).focus({preventScroll:true});
      }
      header.parentElement.querySelector('.report-error')?.remove();
    }
  }
  function show(r,exercise){
    if(!r||!current())return;
    const detail=block('detail');
    if(exercise){
      const header=block('period'),info=element('div');
      info.append(element('strong',instrument(r)),element('span',range(r)));
      header.append(info);detail.append(header);
      if(exercise==='past')deleteControl(r,header);
    }
    details(detail,r,exercise);
    content.querySelector('.report-detail')?.remove();
    content.append(detail);
  }
  function browse(records){
    if(!records.length){
      message(content,'暂无已结束的回放练习','完成一次有成交的练习，退出回放后就能在这里复盘。','practice');
      return;
    }
    content.classList.add('report-split');
    const list=block('history',undefined,'nav');
    list.setAttribute('aria-label','已结束的回放练习');
    const selector=dropdown(Object.fromEntries(records.map((r,i)=>[i,
      instrument(r)+' · '+practiceStamp(r.from,r.zone)+' · '+signed(r.realized)+' '+r.ccy])),'0',v=>choose(Number(v)));
    selector.setAttribute('aria-label','选择回放练习');
    selector.id='paper-report-selector';
    records.forEach((r,i)=>{
      const entry=button('',()=>choose(i),'report-run');
      const amount=element('b',signed(r.realized));
      amount.dataset.sign=sign(r.realized);
      entry.title=instrument(r)+' · '+range(r)+' · '+signed(r.realized)+' '+r.ccy;
      entry.append(element('strong',r.symbol),amount,element('span',
        [practiceStamp(r.from,r.zone),r.period,modeName(r)].filter(Boolean).join(' · ')));
      list.append(entry);
    });
    content.append(list,selector);
    function choose(i){
      if(saving||!records[i])return;
      selected=records[i];selector.value=String(i);
      Array.from(list.children).forEach((btn,j)=>btn.setAttribute('aria-pressed',String(i===j)));
      show(selected,'past');
    }
    choose(Math.max(0,records.indexOf(selected)));
  }
  async function select(past){
    if(saving||!current())return;
    const ticket=++round,records=history();
    for(const btn of tabs.children)btn.setAttribute('aria-pressed',String((btn.id==='paper-report-past')===past));
    caption.textContent=past?(records.length===20?'最近 20 条':'共 '+records.length+' 条'):practice?'回放练习 · '+ccy:modeName(margin||{})+' · '+ccy;
    content.replaceChildren();content.classList.remove('report-split');
    if(past){browse(records);return;}
    if(practice){show(practice,'now');return;}
    if(margin){show(margin,false);return;}
    message(content,'正在汇总本机模拟成交…');
    try{
      const result=await backendCall({op:'paper_snapshot',ccy,statistics:true});
      if(round!==ticket||!current())return;
      if(!result.statistics)throw Error();
      content.replaceChildren();show(result.statistics,false);
    }catch{if(round===ticket&&current())message(content,'无法读取模拟交易统计','请稍后重试。');}
  }
  for(const [id,title,icon] of [['current',practice?'本次练习':'日常模拟','statistics'],['past','回放记录','history']]){
    const btn=button('',()=>select(id==='past'));
    btn.append(panelIcon(icon),element('span',title));btn.id='paper-report-'+id;tabs.append(btn);
  }
  select(false);
}
