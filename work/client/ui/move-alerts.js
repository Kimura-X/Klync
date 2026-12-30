'use strict';

// Store only rules and receipts in the workspace. Samples belong to the running
// rule object, never to a symbol shared by different venues or different rules.
window.moveAlerts=(()=>{
  const defaults={direction:'both',length:5,unit:'min',percent:3,vol:0,repeat:'always'};
  const period=r=>r.length+(r.unit==='min'?' 分钟':' 秒');
  const windowMs=r=>r.length*(r.unit==='min'?60000:1000);
  const direction=r=>({both:'涨跌',up:'上涨',down:'下跌'})[r.direction];
  const repeat=r=>r.repeat==='once'?'仅提醒一次':'持续提醒';
  const filter=r=>r.vol?' · 成交额 ≥ 平时的 '+r.vol+' 倍':'';
  const describe=r=>period(r)+'内'+direction(r)+'达到 '+r.percent+'%'+filter(r)+' · '+repeat(r);
  const valid=r=>['min','sec'].includes(r.unit)&&Number.isInteger(r.length)&&r.length>=1&&windowMs(r)<=3600000&&
    Number.isFinite(r.percent)&&r.percent>=0.01&&r.percent<=1000&&['up','down','both'].includes(r.direction)&&
    [0,2,3,5].includes(r.vol)&&['always','once'].includes(r.repeat);
  const sourceKind=a=>markets[a?.source]?.kind||a?.source;
  const dailyStream=a=>['binance','okx','kraken'].includes(sourceKind(a));
  const supportsAmount=a=>dailyStream(a)||['ashare','sina','tencent','hkstock'].includes(sourceKind(a));
  const streams=new Map();
  const baselineMs=300000, warmupMs=30000;
  let states=new WeakMap();

  // Monotone queues give the low/high inside the moving window in amortized O(1).
  // The front cursor avoids shifting an hour of ticks on each price change.
  function queue(){
    let items=[],head=0;
    return {
      first:()=>items[head],
      trim(since){
        while(head<items.length&&items[head].at<since)head++;
        if(head>128&&head*2>=items.length){items=items.slice(head);head=0;}
      },
      add(tick,order=0){
        while(order&&items.length>head&&(items.at(-1).price-tick.price)*order>=0)items.pop();
        items.push(tick);
      }
    };
  }
  // Measure "usual" turnover on a clock that skips confirmed moves. Keep raw
  // time and turnover intact for price windows and the next move's numerator.
  function turnoverBaseline(span){
    let samples=[],keep=0,first=0;
    return (tick,from)=>{
      if(from){
        // Replace the entire move with one point at its starting totals.
        // Use identity because multiple quotes can have the same timestamp.
        samples.length=samples.lastIndexOf(from);
        tick.normalMs=from.normalMs;
        tick.normalAmount=from.normalAmount;
        first=Math.min(first,samples.length);
      }else{
        const last=samples.at(-1);
        tick.normalMs=last?last.normalMs+(tick.at-last.at):0;
        tick.normalAmount=last?last.normalAmount+(tick.amount-last.amount):0;
      }
      const since=tick.normalMs-baselineMs;
      while(first>keep&&samples[first-1].normalMs>=since)first--;
      while(first<samples.length&&samples[first].normalMs<since)first++;
      const start=samples[first];
      if(start&&tick.normalMs-start.normalMs>=warmupMs&&tick.normalAmount>start.normalAmount)
        tick.rate=(tick.normalAmount-start.normalAmount)/(tick.normalMs-start.normalMs);
      samples.push(tick);
      // An eligible price extreme can still rewind the baseline by up to span.
      while(samples[keep].normalMs<since-span)keep++;
      if(keep>128&&keep*2>=samples.length){
        samples=samples.slice(keep);first-=keep;keep=0;
      }
    };
  }
  function status(rule){
    if(!valid(rule))return '条件无效，请编辑';
    if(!rule.vol)return states.has(rule)?'':'等待实时报价';
    if(!supportsAmount(rule))return '此行情源不支持成交额';
    const state=states.get(rule);
    return !state?.flow?'等待成交额数据':!state.ready?'积累成交额基准':'';
  }
  function reset(rule){states.delete(rule);}
  function step(rule,price,{at,amount,day,stream=false}){
    if(!valid(rule)||rule.paused||!(price>0)||!Number.isFinite(price)||!Number.isFinite(at))return;
    // Price-only alerts use the normal live quote stream. Filtered crypto rules
    // have a separate feed carrying price and cumulative quote turnover together.
    if(stream!==Boolean(rule.vol&&dailyStream(rule)))return;
    let state=states.get(rule);
    if(state&&at<state.at)return;
    if(rule.vol){
      if(!supportsAmount(rule)||!Number.isFinite(amount)||amount<0||!day){reset(rule);return;}
      if(state&&(day!==state.day||amount<state.amount||at-state.at>windowMs(rule)+baselineMs))state=null;
    }
    if(!state){
      state={low:queue(),high:queue(),flow:rule.vol?turnoverBaseline(windowMs(rule)):null,day};
      states.set(rule,state);
    }
    if(at===state.at&&price===state.price&&amount===state.amount)return;
    Object.assign(state,{at,price,amount});
    const tick={at,price,amount};
    const {low,high,flow}=state;
    const since=at-windowMs(rule);
    low.trim(since);high.trim(since);
    const candidates=[];
    let anchor,move;
    if(rule.direction!=='down')candidates.push([low.first(),1]);
    if(rule.direction!=='up')candidates.push([high.first(),-1]);
    for(const [from,sign] of candidates){
      if(!from)continue;
      const change=(price/from.price-1)*100,elapsed=at-from.at;
      if(change*sign+1e-9<rule.percent)continue;
      const multiple=flow&&from.rate&&elapsed>0?(amount-from.amount)/elapsed/from.rate:null;
      if(flow&&(!Number.isFinite(multiple)||multiple+1e-9<rule.vol))continue;
      // Consume the entire excursion, including any overshoot. Keep the actual
      // print as the only new anchor for either direction. No time lockout.
      anchor=from;
      move={from:from.price,elapsed,change,multiple};
      state.low=queue();state.high=queue();
      break;
    }
    if(flow){flow(tick,anchor);state.ready=!!tick.rate;}
    if(!flow||tick.rate){state.low.add(tick,1);state.high.add(tick,-1);}
    return move;
  }

  function reconnect(){
    for(const sub of streams.values())sub.close();
    streams.clear();
  }
  function stop(){
    states=new WeakMap();
    reconnect();
  }
  function sync(){
    const wanted=new Map();
    for(const rule of workspace.alerts||[]){
      if(rule.type==='move'&&rule.vol&&valid(rule)&&!rule.paused&&!rule.triggered&&markets[rule.source]&&dailyStream(rule))
        wanted.set(assetKey(rule),rule);
    }
    for(const [key,sub] of streams)if(!wanted.has(key)){sub.close();streams.delete(key);}
    if(quotesSleeping||typeof WebSocket!=='function')return;
    for(const [key,asset] of wanted){
      if(streams.has(key))continue;
      const config=streamConfig({...asset,period:'1d'});
      if(!config)continue;
      const active=()=>streams.has(key)&&!quotesSleeping;
      // Use the same UTC daily candles as the chart. A rolling 24h ticker
      // cannot be differenced to obtain a short-interval traded amount.
      streams.set(key,null);
      const sub=candleStream(config,active,bar=>{
        const at=Date.now();
        if(bar.timestamp>at||at-bar.timestamp>=86400000)return;
        checkPriceAlerts(asset,bar.close,null,{at,amount:bar.turnover,day:bar.timestamp,stream:true});
      },()=>{
        for(const rule of workspace.alerts)if(rule.type==='move'&&rule.vol&&assetKey(rule)===key)reset(rule);
        renderActiveAlerts();
      });
      streams.set(key,sub);
    }
  }
  function hitLabel(move){
    const time=move.elapsed>=60000&&move.elapsed%60000===0?move.elapsed/60000+' 分钟':
      move.elapsed<1000?'1 秒内':+(move.elapsed/1000).toFixed(1)+' 秒';
    return time+' '+(move.change>0?'快速拉升 +':'快速下跌 ')+move.change.toFixed(2)+'%';
  }
  function amountText(move){
    return move.multiple==null?'':' · 成交额 '+move.multiple.toFixed(2)+' 倍';
  }
  return {defaults,period,windowMs,direction,repeat,filter,describe,valid,supportsAmount,
    reset,stop,reconnect,sync,step,status,hitLabel,amountText};
})();

// Make the rule summary the single disclosure control. The input nodes stay
// alive while the user switches instrument, tab, or alert type.
function movementFields(rule,err){
  const root=element('div',undefined,'alert-rule');
  const summary=element('span'),toggle=element('span',undefined,'alert-toggle');
  const options=element('div',undefined,'alert-options');
  const disclose=button('',()=>expand(options.hidden));
  summary.id='alert-summary';disclose.id='alert-disclose';options.id='alert-options';
  disclose.setAttribute('aria-controls',options.id);disclose.append(summary,toggle);
  function expand(value){
    options.hidden=!value;
    disclose.setAttribute('aria-expanded',String(value));
    toggle.textContent=value?'收起条件':'自定义条件';
  }
  expand(false);
  root.append(disclose,options);
  let direction,repeat,available=true;
  function segments(id,title,items,change){
    const group=element('div',undefined,'panel-segments alert-conditions');
    group.id=id;group.setAttribute('role','group');group.setAttribute('aria-label',title);
    for(const [key,label] of Object.entries(items)){
      const b=button(label,()=>{change(key);refresh();});
      b.dataset.value=key;
      group.append(b);
    }
    const line=element('div',undefined,'row');line.append(element('span',title),group);options.append(line);
    return value=>{for(const b of group.children)b.setAttribute('aria-pressed',String(b.dataset.value===value));};
  }
  function number(id,min,max,step,mode){
    const node=element('input');
    Object.assign(node,{id,type:'number',min,max,step,inputMode:mode,required:true,oninput:refresh});
    return node;
  }
  const setDirection=segments('alert-direction','监控方向',{both:'双向',up:'仅上涨',down:'仅下跌'},v=>direction=v);
  const length=number('alert-length',1,60,1,'numeric');
  const unit=dropdown({min:'分钟',sec:'秒'},'min',refresh);
  unit.id='alert-unit';unit.setAttribute('aria-label','时间单位');
  const duration=element('div',undefined,'alert-input-pair');
  duration.append(length,unit);
  const range=element('div',undefined,'row'),label=element('label','时间范围');
  label.htmlFor=length.id;range.append(label,duration);options.append(range);
  const percent=number('alert-percent',0.01,1000,'any','decimal');
  const gain=element('span',undefined,'alert-input-pair');gain.append(percent,element('span','%'));
  row(options,'涨跌幅',gain);
  const volume=dropdown({0:'不限成交额',2:'至少为平时的 2 倍',3:'至少为平时的 3 倍',5:'至少为平时的 5 倍'},0,refresh);
  volume.id='alert-vol';row(options,'成交额过滤',volume);
  const explain=element('p','','hint');options.append(explain);
  const setRepeat=segments('alert-repeat','提醒次数',{always:'持续提醒',once:'仅提醒一次'},v=>repeat=v);
  const reset=button('恢复默认条件',()=>fill(moveAlerts.defaults),'panel-text');
  reset.id='alert-defaults';options.append(reset);
  function read(){
    return {type:'move',direction,unit:unit.value,length:length.valueAsNumber,percent:percent.valueAsNumber,
      vol:Number(volume.value),repeat};
  }
  function refresh(){
    err.textContent='';
    length.max=unit.value==='min'?'60':'3600';
    setDirection(direction);setRepeat(repeat);
    const r=read();
    if(moveAlerts.valid(r)){
      summary.replaceChildren(element('strong',moveAlerts.period(r)),'内'+moveAlerts.direction(r)+'达到 ',
        element('strong',r.percent+'%'),moveAlerts.filter(r)+' · '+moveAlerts.repeat(r));
    }else summary.textContent='请检查自定义条件';
    reset.hidden=Object.entries(moveAlerts.defaults).every(([key,value])=>r[key]===value);
    volume.disabled=!available&&!r.vol;
    for(const opt of volume.options)opt.disabled=!available&&opt.value!=='0';
    explain.hidden=available&&!r.vol;
    explain.textContent=available?'按异动前 30 秒至 5 分钟的有效数据计算每秒平均成交额，跳过已提醒的异动时段。':
      r.vol?'此行情源不支持成交额，请选「不限成交额」或切换标的。':'此行情源不提供可用的累计成交额。';
  }
  function fill(r){
    direction=r.direction;repeat=r.repeat;unit.value=r.unit;length.value=r.length;
    percent.value=r.percent;volume.value=r.vol;refresh();
  }
  function validate(){
    let issue;
    if(!length.validity.valid)issue=[length,'请输入 1 到 '+length.max+' 的整数。'];
    else if(!percent.validity.valid)issue=[percent,'涨跌幅应在 0.01% 到 1000% 之间。'];
    else if(!available&&Number(volume.value))issue=[volume,explain.textContent];
    else if(!moveAlerts.valid(read()))issue=[reset,'条件无效，请恢复默认条件。'];
    if(!issue)return true;
    expand(true);err.textContent=issue[1];issue[0].focus();return false;
  }
  fill(rule?.type==='move'?rule:moveAlerts.defaults);
  return {root,options,reset,validate,read,select(asset){available=moveAlerts.supportsAmount(asset);refresh();}};
}
