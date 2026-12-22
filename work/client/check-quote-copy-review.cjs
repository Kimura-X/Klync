// Real chart calculations, simulated public quotes and an in-memory pasteboard.
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:e,pause,errors}=require('./review-test-dom.cjs');
const ticker={source:'ashare',symbol:'600123',name:'测试股份'};
const candles=Array.from({length:150},(_,i)=>({
  timestamp:1704067200000+i*86400000,open:20+i,close:21+i,high:22+i,low:19+i,volume:100+i
}));
let defer, writes=[], clipboardOK=true, requests=[], quotes=true;
w.webkit={messageHandlers:{
  workspace:{postMessage:async r=>{
    if(r.action==='copy_text'){writes.push(r.text);return clipboardOK;}
    if(r.action!=='backend')throw Error('unexpected write '+r.action);
    requests.push(r.payload);
    if(r.payload.op==='batch_quotes')return {quotes:quotes?{'ashare:600123':{price:173.56,pct:2.1}}:{}};
    return {};
  }},
  marketBars:{postMessage:async r=>{
    if(r.symbol==='AAPL')return new Promise(resolve=>{defer=resolve;});
    if(r.symbol==='NVDA')return {error:'行情不可用'};
    if(r.symbol==='MSFT'){
      if(!r.before)return {bars:candles.slice(-30),more:true};
      return {bars:candles.slice(0,-29),more:false};
    }
    return {bars:structuredClone(candles),more:false};
  }}
}};
const change=(id,value)=>{const n=$(id);n.value=value;n.dispatchEvent(new w.Event('change'));};
const until=async fn=>{for(let n=0;n<100;n++){if(fn())return;await pause(10);}throw Error('timeout '+fn);};
const preview=()=>$('quote-copy-preview').textContent;
const ready=()=>until(()=>$('quote-copy-confirm')&&!$('quote-copy-confirm').disabled);
(async()=>{
  // Use the actual defer order. App globals such as $ do not exist before app.js.
  for(const script of d.scripts){
    const file=script.getAttribute('src');
    e(read(file==='chart.js'?'../market/vendor/klinecharts.min.js':'ui/'+file).replace(/startWorkspace\(\);\s*$/,''));
  }
  e(`workspace=structuredClone(defaults);
     workspace.watch=[{source:'ashare',symbol:'600123',name:'测试股份'},{source:'alpaca',symbol:'SECRET'}];
     workspace.positions={'ashare:600123':{qty:12345,cost:98765}};
     workspace.indicators={MA:{params:[3,8]},BOLL:{visible:false},AVP:{}};
     view={source:'binance',symbol:'ETH/USDT',period:'1h',abort:new AbortController()};
     quoteBook.set('binance:ETH/USDT',{price:999999,liveAt:Date.now()});`);
  assert.ok($('copy-quote'),'single quote toolbar entry');
  w.openQuoteCopy(ticker);
  await ready();
  let output=preview();
  assert.match(output,/测试股份.*600123/);
  assert.match(output,/173\.56/);
  assert.match(output,/MA3.*169\b/);
  assert.match(output,/MACD/);
  assert.match(output,/RSI/);
  assert.match(output,/AVP.*—/);
  assert.doesNotMatch(output,/SECRET|ETH\/USDT|999999|12345|98765|持仓|BOLL|NaN|undefined|Infinity/);
  assert.equal(output.split('\n').filter(s=>/^20\d\d-/.test(s)).length,60);
  assert.deepEqual(requests.map(r=>r.op),['batch_quotes']);
  assert.equal(requests[0].items.length,1);
  assert.equal(requests[0].items[0].symbol,ticker.symbol);
  change('quote-copy-count','20');
  change('quote-copy-indicators','chart');
  await ready();
  output=preview();
  assert.equal(output.split('\n').filter(s=>/^20\d\d-/.test(s)).length,20);
  assert.doesNotMatch(output,/MACD|RSI/);
  assert.match(output,/MA8/);
  assert.equal(writes.length,0);
  $('quote-copy-confirm').click();
  await until(()=>!$('panel').open);
  assert.equal(writes[0],output);
  assert.equal(e('view.symbol'),'ETH/USDT');
  assert.equal(e('workspace.watch.length'),2);
  assert.equal(e("workspace.indicators.MA.params.join()"),'3,8');
  w.openQuoteCopy({source:'alpaca',symbol:'AAPL'});
  await until(()=>defer);
  w.openQuoteCopy(ticker);
  await ready();
  defer({bars:[{...candles[0],close:888888}]});
  await pause(25);
  assert.doesNotMatch(preview(),/888888|AAPL/);
  change('quote-copy-period','1w');
  await ready();
  assert.match(preview(),/周线/);
  clipboardOK=false;
  $('quote-copy-confirm').click();
  await until(()=>$('quote-copy-status').textContent.includes('失败'));
  assert.ok($('panel').open);
  clipboardOK=true;
  quotes=false;
  w.openQuoteCopy({source:'alpaca',symbol:'NVDA'});
  await until(()=>$('quote-copy-status').textContent.includes('不可用'));
  assert.ok($('quote-copy-confirm').disabled);
  assert.equal(preview(),'');
  assert.equal(writes.length,2);
  assert.equal(await w.copyQuoteFromMenuBar({source:'alpaca',symbol:'NVDA',period:'1d'}),false);
  assert.equal(writes.length,2);
  assert.equal(await w.copyQuoteFromMenuBar({...ticker,period:'ts'}),true);
  assert.match(writes.at(-1),/日线/);
  assert.match(writes.at(-1),/收盘/);
  assert.doesNotMatch(writes.at(-1),/SECRET|ETH\/USDT|持仓/);
  // The popover never switches or changes the main chart, even on list copy.
  const notice=$('notice').textContent;
  e("workspace.positions['alpaca:MSFT']={qty:50,cost:65432}");
  assert.equal(await w.copyAISnapshot({fromMenuBar:true}),true);
  assert.match(writes.at(-1),/600123.*SECRET.*MSFT.*12345.*65432/s);
  assert.doesNotMatch(writes.at(-1),/当前图表|ETH\/USDT|999999/);
  assert.equal($('notice').textContent,notice);
  e('workspace.appearance.privacyMode=true');
  assert.equal(await w.copyAISnapshot({fromMenuBar:true}),true);
  assert.doesNotMatch(writes.at(-1),/12345|98765|65432|均价|数量/);
  assert.match(writes.at(-1),/隐私遮蔽/);
  assert.equal(typeof w.pickQuoteFromMenuBar,'undefined');
  assert.equal(e('view.symbol'),'ETH/USDT');
  assert.equal(await w.copyAISnapshot(),true);
  assert.match(writes.at(-1),/当前图表：ETH\/USDT/);
  e('workspace.appearance.privacyMode=false');
  $('copy-quote').click();
  await ready();
  assert.equal($('quote-copy-period').value,'1h');
  d.querySelector('.quote-copy-header button').click();
  assert.equal($('panel-title').textContent,'选择要复制的标的');
  const row=[...d.querySelectorAll('.search-row')].find(x=>x.textContent.includes('600123'));
  row.click();
  await ready();
  assert.match(preview(),/测试股份/);
  assert.equal(e('view.symbol'),'ETH/USDT');
  w.openQuoteCopy({source:'alpaca',symbol:'MSFT'});
  await ready();
  const dates=preview().split('\n').filter(s=>/^20\d\d-/.test(s)).map(s=>s.split('\t')[0]);
  assert.equal(dates.length,60);
  assert.deepEqual([...new Set(dates)].sort(),dates);
  assert.match(preview(),/MA3=169/);
  change('quote-copy-count','500');
  await ready();
  assert.match(preview(),/历史 K 线 · 150 根/);
  change('quote-copy-indicators','none');
  await ready();
  assert.doesNotMatch(preview(),/MA3|最新指标/);
  e("workspace.indicators=Object.fromEntries(Object.keys(indicatorNames).map(k=>[k,{}]))");
  change('quote-copy-indicators','chart');
  await ready();
  for(const name of e("Object.keys(indicatorNames)"))assert.ok(preview().includes('\n'+name),name);
  assert.doesNotMatch(preview(),/undefined|NaN|Infinity/);
  assert.equal(d.querySelectorAll('.quote-calc').length,0);
  assert.deepEqual(errors,[]);
  console.log('PASS single-symbol prices, OHLCV, indicators, filtering, clipboard failures and late replies');
})().catch(err=>{console.error(err.stack.slice(0,1400));process.exitCode=1;}).finally(()=>w.close());
