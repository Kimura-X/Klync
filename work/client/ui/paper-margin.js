'use strict';
// Local linear, single-direction, isolated books. The host supplies a validated
// session/quote or a single completed replay bar. No broker or network interface.
window.paperMargin=(()=>{
  const scale=100000000n,px=1000000000000n,keep=250;
  const key=a=>a.source+':'+a.symbol;
  const crypto=source=>['okx','kraken','binance'].includes(source);
  const levels=(mode,source)=>crypto(source)?
    (mode==='contract'?[1,2,3,5,10]:mode==='margin'?[2,3]:[]):
    source==='alpaca'&&mode==='margin'?[1,2]:[];
  function units(text,n=8){
    const [a,b='']=String(text).split('.');
    if(!/^-?\d+(\.\d+)?$/.test(text)||b.length>n)throw Error('模拟账本数值无效');
    return BigInt(a+b.padEnd(n,'0'));
  }
  function positive(text,n=8){
    if(!/^\d{1,12}(\.\d+)?$/.test(text)||units(text,n)<=0n)throw Error('请输入有效数量或价格');
    return units(text,n);
  }
  function fmt(v,n=8){
    const s=String(v<0n?-v:v).padStart(n+1,'0');
    return (v<0n?'-':'')+s.slice(0,-n)+('.'+s.slice(-n)).replace(/\.?0+$/,'');
  }
  const value=(qty,price)=>(qty*price+px/2n)/px;
  const fee=amount=>(amount+500n)/1000n;
  const margin=(amount,leverage)=>(amount+BigInt(leverage)-1n)/BigInt(leverage);
  const share=(v,qty,total)=>(v*qty+total/2n)/total;
  const sign=p=>p.direction==='long'?1n:-1n;
  const gross=(p,amount)=>(amount-units(p.basis))*sign(p);
  const crosses=(o,price)=>o.side==='buy'?price<=units(o.limitPrice,12):price>=units(o.limitPrice,12);
  const push=(arr,item)=>{arr.unshift(item);if(arr.length>keep)arr.pop();};
  const action=(side,closing)=>side==='buy'?(closing?'买入平空':'买入开多'):(closing?'卖出平多':'卖出开空');
  const regular=(session,q,now)=>session?.phase==='regular'&&session.canMarket&&now<session.nextAt&&
    Number.isSafeInteger(q.exchangeAt)&&q.exchangeAt>=session.start&&q.exchangeAt<=now&&now-q.exchangeAt<=90000&&
    q.printType==='trade'&&q.at>=session.start&&q.at<=now&&now-q.at<=15000;
  // The trigger is 0.5% of marked notional. Losses on gaps cannot consume
  // another position's collateral. Opening fees are booked separately.
  function trigger(p){
    const s=sign(p),basis=units(p.basis),collateral=units(p.margin);
    return ((basis-s*collateral)*px*200n)/(units(p.qty)*(200n-s));
  }
  function create(mode,ccy,saved,replay=false){
    const accepts=a=>levels(mode,a.source).includes(a.leverage)&&a.ccy===ccy&&
      (crypto(a.source)?/^[A-Z0-9]{1,20}\/(USD|USDT|USDC)$/.test(a.symbol)&&a.symbol.endsWith('/'+ccy):
        ccy==='USD'&&/^[A-Z][A-Z0-9.-]{0,11}$/.test(a.symbol));
    const initial=()=>({mode,ccy,revision:0,start:'100000',cash:'100000',fees:'0',realized:'0',
      positions:[],pending:[],history:[],trades:[],
      stats:{fills:0,sells:0,wins:0,losses:0,gain:'0',loss:'0',best:null,worst:null,curve:['0'],stride:1}});
    let b=saved?structuredClone(saved):initial();
    if(b.mode!==mode||b.ccy!==ccy||!Number.isSafeInteger(b.revision)||!Array.isArray(b.history)||!Array.isArray(b.trades)||
       !b.positions.every(p=>accepts(p)&&positive(p.qty)&&units(p.basis)>0n&&units(p.margin)>0n&&
         units(p.entryFee)>=0n&&['long','short'].includes(p.direction))||
       !b.pending.every(o=>accepts(o)&&positive(o.qty)&&positive(o.limitPrice,12)&&units(o.frozen)>=0n)||
       !Array.isArray(b.stats?.curve))throw Error('模拟账本格式无效');
    const position=k=>b.positions.find(p=>key(p)===k);
    const pending=k=>b.pending.find(o=>key(o)===k);
    const used=()=>b.positions.reduce((sum,p)=>sum+units(p.margin),0n);
    const frozen=()=>b.pending.reduce((sum,o)=>sum+units(o.frozen),0n);
    const free=()=>units(b.cash)-used()-frozen();
    if(free()<0n)throw Error('模拟可用余额无效');
    function snapshot(offset=0,session=null){
      const pageSize=20;
      const positions=b.positions.map(p=>{
        const o=pending(key(p)),held=units(p.qty),locked=o?.closing?units(o.qty):0n;
        return {...p,available:fmt(held-locked),locked:fmt(locked),entry:fmt(units(p.basis)*px/held,12),
          liquidation:fmt(trigger(p),12)};
      });
      return {ccy,session,revision:b.revision,start:b.start,cash:b.cash,fees:b.fees,realized:b.realized,
        feeRate:'0.001',available:fmt(free()),used:fmt(used()),frozen:fmt(frozen()),pending:b.pending.slice(),positions,
        offset,pageSize,more:b.trades.length>offset+pageSize,moreHistory:b.history.length>offset+pageSize,
        history:b.history.slice(offset,offset+pageSize),trades:b.trades.slice(offset,offset+pageSize)};
    }
    function statistics(){
      const s=b.stats,curve=s.curve.slice();
      if(s.sells%s.stride)curve.push(b.realized);
      return {...s,curve,mode,ccy,realized:b.realized,fees:b.fees};
    }
    function exitStats(net){
      const s=b.stats;
      s.sells++;
      if(net>0n){s.wins++;s.gain=fmt(units(s.gain)+net);}
      if(net<0n){s.losses++;s.loss=fmt(units(s.loss)+net);}
      if(s.best===null||net>units(s.best))s.best=fmt(net);
      if(s.worst===null||net<units(s.worst))s.worst=fmt(net);
      if(s.sells%s.stride===0)s.curve.push(b.realized);
      if(s.curve.length>96){s.stride*=2;s.curve=s.curve.filter((_,i)=>i%2===0);}
    }
    function remove(o,status,price){
      b.pending=b.pending.filter(t=>t.id!==o.id);
      push(b.history,{...o,status,fillPrice:price});
    }
    function fill(o,price,at){
      const {source,symbol,leverage,direction}=o,p=position(key(o));
      const qty=units(o.qty),amount=value(qty,price),cost=fee(amount);
      let delta=-cost,pnl=0n;
      if(o.closing){
        const total=units(p.qty),basis=share(units(p.basis),qty,total);
        const released=share(units(p.margin),qty,total),entry=share(units(p.entryFee),qty,total);
        delta=(amount-basis)*sign(p)-cost;
        if(delta < -released)delta=-released;
        pnl=delta-entry;
        b.realized=fmt(units(b.realized)+pnl);exitStats(pnl);
        if(qty===total)b.positions=b.positions.filter(v=>v!==p);
        else Object.assign(p,{qty:fmt(total-qty),basis:fmt(units(p.basis)-basis),
          entryFee:fmt(units(p.entryFee)-entry),margin:fmt(units(p.margin)-released)});
      }else{
        const deposit=margin(amount,leverage);
        if(!amount||deposit+cost>free()+(b.pending.includes(o)?units(o.frozen):0n))throw Error('保证金不足，需预留手续费');
        const v=p||{source,symbol,ccy,direction,leverage,qty:'0',basis:'0',margin:'0',entryFee:'0'};
        Object.assign(v,{qty:fmt(units(v.qty)+qty),basis:fmt(units(v.basis)+amount),
          margin:fmt(units(v.margin)+deposit),entryFee:fmt(units(v.entryFee)+cost)});
        if(!p)b.positions.unshift(v);
      }
      b.cash=fmt(units(b.cash)+delta);b.fees=fmt(units(b.fees)+cost);
      remove(o,'filled',fmt(price,12));
      push(b.trades,{...o,at,price:fmt(price,12),fee:fmt(cost),delta:fmt(delta),pnl:fmt(pnl),cash:b.cash});
      b.stats.fills++;
    }
    function execute(req,now,session){
      if(req.ccy!==ccy||req.revision!==b.revision)throw Error('账户已变化，请重新预览');
      if(req.op==='paper_reset'&&req.resetCurrency===ccy&&!replay){
        const revision=b.revision+1;b=initial();b.revision=revision;return snapshot(0,session);
      }
      if(req.op==='paper_cancel'){
        const o=b.pending.find(o=>o.id===req.orderId);
        if(!o)throw Error('该委托已成交或撤销');
        if(!replay&&o.source==='alpaca'&&(!session?.canCancel||now>=session.nextAt))throw Error('当前不可撤单');
        remove(o,'cancelled');b.revision++;return snapshot(0,session);
      }
      const {source,symbol,kind,side,leverage,quoteAt}=req;
      if(!['paper_preview','paper_confirm'].includes(req.op)||!accepts(req)||
         !['market','limit'].includes(kind)||!['buy','sell'].includes(side))throw Error('不支持该模拟委托');
      if(!Number.isSafeInteger(quoteAt)||now<quoteAt||now-quoteAt>15000)throw Error('报价已失效');
      if(!replay&&source==='alpaca'&&!regular(session,{...req,at:quoteAt},now))throw Error('请等待美股常规时段有效成交价');
      const k=key(req),p=position(k),qty=positive(req.qty),price=positive(req.price,12);
      if(source==='alpaca'&&qty%scale)throw Error('美股仅支持整数股');
      if(pending(k))throw Error('请先撤销该标的的原委托');
      if(p&&p.leverage!==leverage)throw Error('有持仓时不可更改杠杆');
      const direction=p?.direction||(side==='buy'?'long':'short');
      const closing=(side==='buy')!==(direction==='long');
      if(closing&&qty>units(p.qty))throw Error('超过可平数量，请先平仓再反向开仓');
      const limit=kind==='limit'?positive(req.limitPrice,12):null;
      const immediate=!limit||(side==='buy'?price<=limit:price>=limit);
      const amount=value(qty,immediate?price:limit),cost=fee(amount);
      if(!amount)throw Error('委托金额过小');
      const deposit=closing?share(units(p.margin),qty,units(p.qty)):margin(amount,leverage);
      if(closing&&qty<units(p.qty)&&(!deposit||deposit>=units(p.margin)||share(units(p.basis),qty,units(p.qty))>=units(p.basis)))
        throw Error('剩余保证金过小，请调整数量或全部平仓');
      if(!closing&&deposit+cost>free())throw Error('保证金不足，需预留手续费');
      const label=action(side,closing);
      if(req.op==='paper_preview')return {fee:fmt(cost),margin:fmt(deposit),action:label,closing,
        expires:replay?null:Math.min(quoteAt+15000,source==='alpaca'?session.nextAt:Infinity)};
      const o={source,symbol,ccy,leverage,side,kind,qty:fmt(qty),direction,closing,action:label,
        created:now,id:b.revision+1,limitPrice:limit?fmt(limit,12):null,frozen:fmt(closing?0n:deposit+cost)};
      if(immediate)fill(o,price,now);
      else{
        if(!replay&&source==='alpaca')o.expiresAt=session.nextAt;
        b.pending.push(o);
      }
      b.revision++;
      return {...snapshot(0,session),outcome:immediate?'filled':'open'};
    }
    function expire(now){
      const due=b.pending.filter(o=>o.expiresAt<=now);
      if(!due.length)return false;
      for(const o of due)remove(o,'expired');
      b.revision++;return true;
    }
    function advance(k,bar){
      const at=bar.timestamp,p=position(k),o=pending(k);
      if((!p&&!o)||!Number.isSafeInteger(at))return false;
      const toPx=v=>positive(/[eE]/.test(String(v))||String(v).split('.')[1]?.length>12?v.toFixed(12):String(v),12);
      const open=toPx(bar.open??bar.close),low=toPx(bar.low??bar.close),high=toPx(bar.high??bar.close);
      let changed=false;
      function liquidate(v,price,gap){
        if(!v)return false;
        const amount=value(units(v.qty),price);
        if((units(v.margin)+gross(v,amount))*200n>amount)return false;
        const resting=pending(k);
        if(resting)remove(resting,'cancelled');
        const side=v.direction==='long'?'sell':'buy';
        fill({source:v.source,symbol:v.symbol,ccy,qty:v.qty,direction:v.direction,leverage:v.leverage,side,
          kind:'market',action:'强平',closing:true,id:b.revision+1,created:at},gap?price:trigger(v),at);
        b.revision++;return true;
      }
      // Gaps are processed at the open. For an ambiguous OHLC bar protect
      // existing collateral first, before assuming a favourable take-profit.
      if(liquidate(p,open,true))return true;
      const touched=o&&at>=o.created&&crosses(o,o.side==='buy'?low:high);
      const atOpen=touched&&crosses(o,open);
      if(p&&o?.closing&&!atOpen&&liquidate(p,p.direction==='long'?low:high,false))return true;
      if(touched){
        const price=atOpen?open:units(o.limitPrice,12);
        const amount=value(units(o.qty),price);
        if(!amount||(!o.closing&&margin(amount,o.leverage)+fee(amount)>free()+units(o.frozen)))remove(o,'rejected');
        else fill(o,price,at);
        b.revision++;changed=true;
      }
      const v=position(k);
      return liquidate(v,v?.direction==='long'?low:high,false)||changed;
    }
    return {snapshot,execute,statistics,advance,expire,data:()=>b};
  }
  return {levels,action,regular,create};
})();
