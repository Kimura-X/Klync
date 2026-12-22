'use strict';

// Copy public market data only. No portfolio, account, AI context or chart mutations.
(()=>{
  const initial={count:60, indicators:'common'};
  function resolveTarget(asset, preferred){
    const source=asset?.source, symbol=asset?.symbol;
    if(!source || !symbol || !Object.hasOwn(markets,source))return null;
    const current=view && assetKey(view)===assetKey(asset);
    const per=validPeriod(source,symbol,preferred||asset.period||(current?view.period:'1d'));
    const watch=workspace.watch.find(a=>assetKey(a)===assetKey(asset));
    const name=assetDisplayName(asset.name?asset:watch||asset);
    return {source,symbol,period:per,name,zone:markets[source].zone||'UTC'};
  }

  // Bound waits for the menu-bar button even when the market worker is stuck.
  async function timed(request){
    let timer;
    try{
      return await Promise.race([request,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('读取行情超时')),15000);
      })]);
    }finally{clearTimeout(timer);}
  }
  async function readQuote(target){
    const {source,symbol}=target, key=assetKey(target);
    if(barOnlyAsset(target))return null;
    const tick=quoteBook.get(key);
    if(Date.now()-wsLastTick.get(key)<4000 && Number.isFinite(tick?.price) && Number.isFinite(tick.liveAt) && !tick.error)return tick;
    try{
      const result=await timed(backendCall({op:'batch_quotes',items:[{source,symbol}],cryptoChangeMode:getCryptoChangeMode()}));
      const q=result.quotes?.[key];
      if(Number.isFinite(q?.price))return {price:q.price,change:q.pct,session:q.session,liveAt:Date.now()};
    }catch{}
    return null;
  }

  async function readBars(target,refresh){
    const {source,symbol,period:per}=target;
    const cached=getCachedBars(source,symbol,per);
    const current=view && currentKey()===assetKey(target) && view.period===per && !replayState?.active;
    const displayed=current && activeChart()?.getDataList?.();
    if(!refresh && displayed?.length && cached && Date.now()-cached.ts<30000){
      return {bars:displayed.slice(),stamp:cached.ts,more:cached.more};
    }
    try{
      const data=await timed(history({...target,abort:new AbortController()}));
      if(!data?.bars?.length)throw Error('此周期暂无 K 线');
      return {bars:data.bars,stamp:Date.now(),more:data.more};
    }catch(err){
      if(!cached?.bars?.length)throw err;
      return {bars:cached.bars.slice(),stamp:cached.ts,cached:true};
    }
  }

  const validBar=b=>Number.isFinite(b?.timestamp)&&[b.open,b.high,b.low,b.close].every(Number.isFinite);
  async function fillHistory(target,data,count,current=()=>true){
    // Some sources have shorter pages or repeat the boundary candle. Keep partial
    // results when a page is unavailable, and never claim the requested count.
    for(let page=0;data.more && data.bars.length<count && page<5;page++){
      const before=data.bars[0].timestamp;
      let next;
      try{
        next=await timed(history({...target,abort:new AbortController()},{before:String(before)}));
      }catch{return;}
      if(!current())return;
      const older=(next?.bars||[]).filter(b=>validBar(b)&&b.timestamp<before);
      data.more=next?.more && older.length>0;
      data.bars=older.concat(data.bars);
    }
  }

  // The chart library exposes the configured calculators on indicator instances.
  // A disposable chart lets us run the very same formulas for an unselected asset.
  async function calculate(bars,mode){
    if(mode==='none' || !bars.length)return [];
    const specs=workspace.indicators||{};
    const names=new Set(mode==='common'?['MA','MACD','RSI']:[]);
    for(const [key,spec] of Object.entries(specs)){
      if(spec?.visible!==false && Object.hasOwn(indicatorNames,key))names.add(key);
    }
    if(!names.size)return [];
    const host=element('div',undefined,'quote-calc');
    host.setAttribute('aria-hidden','true');
    document.body.append(host);
    const groups=[];
    try{
      const engine=klinecharts.init(host);
      for(const name of names){
        const spec=chartIndicatorConfig(name,{...specs[name],placement:'main'});
        engine.createIndicator(spec,true);
        const indicator=engine.getIndicators({id:spec.id})[0];
        const values=await indicator.calc(bars,indicator);
        const params=indicator.calcParams||[];
        const columns=indicator.figures.map(({key,title},index)=>{
          const label=(name==='RSI'||name==='WR') ? name+params[index] : (title||key).replace(/[:：\s]+$/,'');
          return {key,label};
        });
        groups.push({name,params,columns,values});
        engine.removeIndicator({id:spec.id});
      }
      return groups;
    }finally{
      klinecharts.dispose(host);
      host.remove();
    }
  }

  const value=n=>Number.isFinite(n)?String(n):'—';
  const metric=n=>Number.isFinite(n)?String(Number(n.toPrecision(10))):'—';
  const clean=s=>String(s).replace(/[\r\n\t]+/g,' ').trim();
  function formatSnapshot(target,data,count,groups){
    const {name,source,symbol,period:per,zone}=target;
    const {quote:q,bars,stamp,cached}=data;
    const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    const date=t=>clock.format(new Date(t));
    const last=bars.at(-1), rows=bars.slice(-count);
    const lines=[
      '# '+(name?clean(name)+' · ':'')+clean(symbol)+'  |  '+clean(markets[source].name)+' ('+source+')',
      (periodTitles[per]||per)+' · '+per+'  |  '+zone
    ];
    if(q){
      const change=Number.isFinite(q.change)?'  |  涨跌幅 '+(q.change>0?'+':'')+q.change.toFixed(2)+'%':'';
      lines.push('最新价 '+value(q.price)+(q.session?'（'+clean(q.session)+'）':'')+change+'  |  获取于 '+date(q.liveAt));
    }else lines.push('最新报价不可用，末根 K 线收盘价 '+value(last.close));
    if(!last)return lines.concat('此周期暂无可用 K 线和指标').join('\n');
    lines.push('末根 K 线 '+date(last.timestamp)+'  |  收盘 '+value(last.close)+' （可能尚未收盘）');
    if(cached)lines.push('行情源暂不可用，K 线来自 '+date(stamp)+' 的缓存');
    if(groups.length){
      lines.push('','## 最新指标');
      for(const {name,params,columns,values} of groups){
        const config=params.length?'('+params.join(',')+')':'';
        lines.push(name+config+'  '+columns.map(c=>c.label+'='+metric(values.at(-1)?.[c.key])).join('  '));
      }
    }
    const fields=['open','high','low','close','volume'];
    const titles=['时间','开盘','最高','最低','收盘','成交量'];
    if(rows.some(b=>Number.isFinite(b.turnover))){fields.push('turnover');titles.push('成交额');}
    const columns=groups.flatMap(g=>g.columns.filter(c=>!(g.name==='VOL'&&c.key==='volume'))
      .map(c=>({title:c.label.startsWith(g.name)?c.label:g.name+'.'+c.label,values:g.values,key:c.key})));
    lines.push('','## 历史 K 线 · '+rows.length+' 根 · 由早到晚（— 表示数据不足）',
      [...titles,...columns.map(c=>c.title)].join('\t'));
    rows.forEach((b,i)=>{
      const idx=bars.length-rows.length+i;
      lines.push([date(b.timestamp),...fields.map(k=>value(b[k])),...columns.map(c=>metric(c.values[idx]?.[c.key]))].join('\t'));
    });
    return lines.join('\n');
  }

  async function load(target,refresh=false){
    const [quote,historyResult]=await Promise.all([readQuote(target),readBars(target,refresh).catch(()=>null)]);
    const {bars=[],stamp,cached,more}=historyResult||{};
    const valid=bars.filter(validBar);
    if(!quote && !valid.length)throw Error('行情不可用，请检查网络和数据源后重试');
    return {quote,bars:valid,stamp,cached,more:valid.length>0 && more};
  }

  window.openQuoteCopy=function(asset=view,options=initial){
    const target=resolveTarget(asset,options.period);
    if(!target){notify('请先选择可用的行情源和标的');return;}
    const body=openPanel('复制行情');
    const root=element('div',undefined,'quote-copy');
    body.append(root);
    const header=element('div',undefined,'quote-copy-header');
    const identity=element('div');
    identity.append(element('strong',[target.name,target.symbol].filter(Boolean).join(' · ')),
      element('span',markets[target.source].name,'sub'));
    const pick=button('切换标的',()=>openSymbolSearch(null,null,a=>openQuoteCopy(a,{
      count:Number(count.value),indicators:indicators.value,period:per.value
    }),'选择要复制的标的'));
    header.append(identity,pick);
    root.append(header);
    const fields=element('div',undefined,'quote-copy-fields');
    const add=(key,title,choices,selected,update)=>{
      const input=dropdown(choices,String(selected),update);
      input.id='quote-copy-'+key;
      const label=element('label');
      label.append(element('span',title),input);
      fields.append(label);
      return input;
    };
    const allowed=periodsForAsset(target.source,target.symbol);
    const per=add('period','K 线周期',Object.fromEntries(allowed.map(p=>[p,periodTitles[p]||p])),target.period,()=>refresh());
    const count=add('count','历史范围',Object.fromEntries([20,60,120,250,500].map(n=>[n,'近 '+n+' 根'])),options.count,()=>render());
    const indicators=add('indicators','技术指标',{common:'常用 + 图表指标',chart:'仅图表指标',none:'不含指标'},options.indicators,()=>render());
    indicators.title='常用指标包括 MA、MACD、RSI。图表指标沿用已显示的内置指标及参数。';
    root.append(fields);
    const summary=element('div',undefined,'quote-copy-summary');
    const status=element('span','');
    status.id='quote-copy-status';
    status.setAttribute('role','status');
    const retry=button('刷新',()=>refresh(true));
    summary.append(status,retry);
    const preview=element('pre','','quote-copy-preview');
    preview.id='quote-copy-preview';
    preview.tabIndex=0;
    const footer=element('div',undefined,'quote-copy-footer');
    const confirm=button('复制到剪贴板',async()=>{
      const text=preview.textContent;
      if(!text || confirm.disabled)return;
      confirm.disabled=true;
      const ok=await nativeWorkspace({action:'copy_text',text}).catch(()=>false);
      if(!active())return;
      if(!ok){status.textContent='复制失败，请重试';confirm.disabled=false;return;}
      closePanel();
      notify('已复制 '+target.symbol+' 行情');
    },'primary');
    confirm.id='quote-copy-confirm';
    footer.append(element('span','仅复制此标的，不含持仓和其他自选','sub'),confirm);
    root.append(summary,preview,footer);
    let request=0,renderId=0,data;
    const active=()=>$('panel').open&&root.isConnected;
    function fail(err){
      status.textContent=err.message||'行情不可用，请重试';
      preview.textContent='';
      confirm.disabled=true;
    }
    async function render(){
      if(!data)return;
      const id=++renderId;
      confirm.disabled=true;
      preview.textContent='';
      try{
        const n=Number(count.value);
        status.textContent='正在整理行情…';
        await fillHistory({...target,period:per.value},data,n,()=>active()&&id===renderId);
        if(!active()||id!==renderId)return;
        const groups=await calculate(data.bars,indicators.value);
        if(!active()||id!==renderId)return;
        const actual=Math.min(n,data.bars.length);
        preview.textContent=formatSnapshot({...target,period:per.value},data,n,groups);
        preview.scrollTop=preview.scrollLeft=0;
        status.textContent='内容预览 · '+(actual?(actual<n?'已取得 ':'共 ')+actual+' 根 K 线':'仅最新报价')+(data.cached?' · 缓存':'');
        confirm.disabled=false;
      }catch{if(active()&&id===renderId)fail(Error('计算失败，请检查指标参数或选择不含指标'));}
    }
    async function refresh(force=false){
      const id=++request;
      ++renderId;
      data=null;
      preview.textContent='';
      confirm.disabled=retry.disabled=true;
      status.textContent='正在读取 '+target.symbol+' 行情…';
      try{
        const next=await load({...target,period:per.value},force);
        if(!active()||id!==request)return;
        data=next;
        await render();
      }catch(err){if(active()&&id===request)fail(err);}
      finally{if(active()&&id===request)retry.disabled=false;}
    }
    refresh();
  };

  window.pickQuoteFromMenuBar=req=>{
    const item=watchAndPositionAssets().find(a=>a.source===req.source&&a.symbol===req.symbol);
    if(item)window.openQuoteCopy(item,{...initial,period:req.period==='ts'?'1d':req.period});
    else openSymbolSearch(null,null,a=>window.openQuoteCopy(a),'选择要复制的标的');
  };
  async function quickSnapshot(target){
    const data=await load(target);
    await fillHistory(target,data,initial.count);
    const groups=await calculate(data.bars,initial.indicators);
    return formatSnapshot(target,data,initial.count,groups);
  }
  window.copyQuoteFromMenuBar=async req=>{
    const item=watchAndPositionAssets().find(a=>a.source===req.source&&a.symbol===req.symbol);
    if(!item)return false;
    const target=resolveTarget(item,req.period==='ts'?'1d':req.period);
    if(!target)return false;
    try{
      // A timeout may finish calculating later. Only a timely result can write.
      const text=await timed(quickSnapshot(target));
      return !!(await nativeWorkspace({action:'copy_text',text}));
    }catch{return false;}
  };
  document.getElementById('copy-quote').onclick=()=>window.openQuoteCopy();
})();
