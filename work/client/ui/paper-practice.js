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

// Read-only performance view. Never aggregate unlike currencies or mix exercise and daily fills.
function showPaperReport(ccy,practice,margin){
  const body=openPanel('模拟交易统计');
  const sheet=element('section',undefined,'paper-report');sheet.id='paper-report';
  const tabs=element('nav',undefined,'panel-segments');
  tabs.setAttribute('aria-label','统计范围');
  const content=element('div',undefined,'report-body');
  sheet.append(tabs,content);body.append(sheet);
  const number=x=>Number(x).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:8});
  const signed=x=>x==null?'—':(Number(x)>0?'+':'')+number(x);
  const history=(Array.isArray(workspace.practiceHistory)?workspace.practiceHistory:[]).filter(r=>
    r&&(!practice||r.id!==practice.id)&&typeof r.symbol==='string'&&typeof r.ccy==='string'&&
    Number.isFinite(r.from)&&Number.isFinite(r.to)&&Array.isArray(r.curve)).slice(0,20);
  let round=0;
  function describe(r){
    const range=practiceStamp(r.from,r.zone)+' – '+practiceStamp(r.to,r.zone);
    return [r.symbol,r.mode==='margin'?'杠杆':r.mode==='contract'?'合约':'',venueShort[r.source]||r.source,r.period,range,r.zone||'UTC'].filter(Boolean).join(' · ');
  }
  function message(text){
    const note=element('div',text,'report-empty');note.setAttribute('role','status');
    content.replaceChildren(note);
  }
  function show(r,exercise){
    if(!r||!content.isConnected||workspace.appearance.privacyMode)return;
    content.replaceChildren();
    if(exercise==='now')content.append(element('strong',describe(r),'report-period'));
    else if(exercise){
      const select=dropdown(Object.fromEntries(history.map((v,i)=>[String(i),describe(v)])),String(history.indexOf(r)),id=>show(history[Number(id)],true));
      select.setAttribute('aria-label','选择回放练习');
      content.append(select);
    }
    const hero=element('div',undefined,'report-hero');
    const totals=element('div',undefined,'report-metrics');
    const rate=r.sells?Number((100*r.wins/r.sells).toFixed(1))+'%':'—';
    const metric=(target,name,value)=>{
      const cell=element('div');
      cell.append(element('span',name),element('strong',value));
      target.append(cell);
    };
    metric(hero,'已实现盈亏 · '+r.ccy,signed(r.realized));
    metric(hero,r.mode?'平仓胜率':'卖出胜率',rate);
    metric(hero,'成交笔数',String(r.fills));
    content.append(hero);
    const chart=element('div',undefined,'report-chart');
    const label=element('div',undefined,'report-label');
    label.append(element('b','累计已实现盈亏'),element('span','按成交顺序 · '+r.ccy));
    chart.append(label);
    const values=r.curve.slice(0,97).map(Number);
    if(r.sells&&values.length>1&&values.every(Number.isFinite)){
      const max=Math.max(0,...values),min=Math.min(0,...values);
      const y=n=>max===min?47:8+(max-n)/(max-min)*78;
      const points=values.map((v,i)=>[6+i*508/(values.length-1),y(v)]);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 520 94');
      svg.setAttribute('preserveAspectRatio','none');
      svg.setAttribute('role','img');
      svg.setAttribute('aria-label','累计盈亏从零到 '+signed(r.realized)+'，最高 '+signed(max)+'，最低 '+signed(min));
      const path=(d,name)=>{
        const p=document.createElementNS(svg.namespaceURI,'path');
        p.setAttribute('d',d);p.setAttribute('class',name);svg.append(p);
      };
      path('M6 '+y(0)+' H514','report-zero');
      path('M'+points.map(p=>p.join(' ')).join(' L'),'report-curve');
      chart.append(svg);
    }else chart.append(element('p',r.fills?'首次'+(r.mode?'平仓':'卖出')+'后显示已实现盈亏曲线。':'该账户还没有成交记录。完成模拟买卖后即可查看统计。'));
    content.append(chart);
    metric(totals,'盈利 / 持平 / 亏损',r.wins+' / '+(r.sells-r.wins-r.losses)+' / '+r.losses);
    metric(totals,'最大单笔盈利',r.wins?signed(r.best):'—');
    metric(totals,'最大单笔亏损',r.losses?signed(r.worst):'—');
    metric(totals,'累计手续费',number(r.fees));
    metric(totals,r.mode?'平均每笔平仓':'平均每笔卖出',r.sells?signed(r.realized/r.sells):'—');
    if(exercise)metric(totals,'期末浮动盈亏',signed(r.floating));
    else metric(totals,'盈亏比（平均）',r.wins&&r.losses?(r.gain/r.wins/(-r.loss/r.losses)).toFixed(2):'—');
    content.append(totals,element('p',(r.mode?'按平仓成交逐笔统计，含部分平仓和强平。':'按卖出成交逐笔统计，分批卖出分别计数。')+'已实现盈亏已扣买卖手续费，不含浮动盈亏。'+
      (exercise?'每次练习独立记账，仅保留最近 20 次有成交的练习摘要。':'仅统计该币种自开户或最近一次重置后的模拟成交。'),'hint'));
  }
  async function select(past){
    const current=++round;
    for(const btn of tabs.children)btn.setAttribute('aria-pressed',String((btn.id==='paper-report-past')===past));
    if(past){
      if(history.length)show(history[0],true);
      else message('暂无已结束的练习。选择「回放练习」并完成一笔模拟成交，退出回放后即可在这里复盘。');
      return;
    }
    if(practice){show(practice,'now');return;}
    if(margin){show(margin,false);return;}
    message('正在汇总本机模拟成交…');
    try{
      const result=await backendCall({op:'paper_snapshot',ccy,statistics:true});
      if(round!==current||!sheet.isConnected)return;
      if(!result.statistics)throw Error();
      show(result.statistics,false);
    }catch{if(round===current)message('无法读取模拟交易统计，请稍后重试。');}
  }
  for(const [id,title] of [['current',practice?'本次练习':(margin?(margin.mode==='contract'?'合约':'杠杆'):'日常模拟')+' · '+ccy],['past',practice?'历次练习':'回放练习']]){
    const btn=button(title,()=>select(id==='past'));
    btn.id='paper-report-'+id;tabs.append(btn);
  }
  select(false);
}
