'use strict';
const assert = require('node:assert/strict');

module.exports = async function verifyOverview({run,w}, waitFor) {
  const root = w.document.getElementById('market-hub');
  const byId = id => root.querySelector('[data-id="'+id+'"]');
  const toggle = () => run("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'0',code:'Digit0',ctrlKey:true,bubbles:true,cancelable:true}))");
  toggle();
  assert.equal(run('isMarketHubOpen()'),true);
  await waitFor(()=>run("hubBoards.has('cn') && hubData.calendar?.checkedAt && !hubBusy && !refreshingWatch") &&
    byId('chart').querySelector('.mh-plot'),'market hub data');
  assert.equal(run('Object.keys(hubModules).length'),10);
  const quoteLabels = run(`(() => {
    const a={source:'alpaca',symbol:'MSFT'}, key=assetKey(a), prior=quoteBook.get(key);
    const cfg=hubConfig('quotes'), original=cfg.assets;
    const prices=document.createElement('div'), tag=element('span','','market-tag'), row=document.createElement('div');
    row.append(tag,prices);
    try{
      cfg.assets=[a];
      return ['新浪美股','Alpaca SIP',''].map(provider=>{
        applyLiveTick(key,a,100,99,1,false,'',{provider},Date.now(),false);
        paintQuote(prices,a);
        const tile=marketQuotes('quotes').querySelector('.mh-tile');
        const rebuilt=buildWatchRow(a,'all',false);
        return [hubRow(a).querySelector('.mh-name').title,tag.textContent,prices.title,
          tile.title,tile.querySelector('small').textContent,rebuilt.querySelector('.market-tag').textContent,
          rebuilt.querySelector('.watch-select').getAttribute('aria-label')];
      });
    }finally{cfg.assets=original;if(prior)quoteBook.set(key,prior);else quoteBook.delete(key);}
  })()`);
  for(const text of quoteLabels[0])assert.match(text,/新浪美股/);
  for(const text of quoteLabels[1])assert.match(text,/Alpaca SIP/);
  for(const text of quoteLabels[2])assert.doesNotMatch(text,/新浪美股|Alpaca SIP/);
  assert.match(byId('ranks').textContent,/沪深样例/);
  assert.match(byId('ranks').textContent,/备用/);
  assert.match(byId('fed').textContent,/美联储/);
  assert.ok(byId('yieldCurve').querySelector('svg'));
  assert.match(byId('fx').textContent,/USD/);
  assert.ok(run("hubFailed.has('fx') && hubData.fx.date"), 'failed refresh keeps dated snapshot');
  for (const scope of ['us','crypto']) {
    await run("fetchBoard('"+scope+"',true)");
    assert.equal(run("hubBoards.get('"+scope+"')?.market"),scope);
  }
  for (const [i,style] of ['candle','line','area'].entries()) {
    const days = 30*(i+1);
    byId('chart').querySelector('[data-mode="'+style+'"]').click();
    const period = byId('chart').querySelector('.hc-period');
    period.value=String(days);
    period.dispatchEvent(new w.Event('change'));
    const data=byId('chart').querySelector('.mh-plot').hubData;
    assert.equal(data.style,style);
    assert.equal(data.bars.length,days);
  }
  const past = [...byId('calendar').querySelectorAll('button')].find(b=>b.textContent==='历史数据');
  past.click();
  assert.equal(byId('calendar').querySelector('.mh-calendar').dataset.mode,'past');
  run("releaseDetail(hubData.calendar.items.find(e=>e.results?.length))");
  assert.match(run("$('panel-body').textContent"),/北京时间/);
  assert.ok(run("$('panel-body').querySelectorAll('.hc-release-links a').length===2"));
  assert.match(run("$('panel-body').querySelector('.hc-release-links a').href"),/^https:\/\/www\.(bls|bea)\.gov\//);
  run("closePanel()");
  const original = run("JSON.stringify(hubLayout)");
  root.querySelector('.hc-edit').click();
  byId('chart').querySelector('.hc-copy').click();
  assert.ok(byId('chart:2'));
  assert.ok(run("finishHubEdit(false)"));
  assert.equal(run("JSON.stringify(hubLayout)"),original);
  root.querySelector('.hc-edit').click();
  run("for(const kind of ['watchRanks','positions','watch'])addHubCard(kind);");
  byId('watch').querySelector('.hc-prev').click();
  byId('ranks').querySelector('.hc-copy').click();
  const width=byId('ranks:2').querySelector('.hc-width');
  width.value='3';
  width.dispatchEvent(new w.Event('change'));
  run("setHubChoice('ranks:2',{scope:'us',side:'up',limit:3});finishHubEdit(true)");
  assert.equal(run('workspace.hubLayout.order.length'),11);
  assert.equal(byId('ranks:2').dataset.size,'3');
  assert.match(byId('ranks:2').textContent,/AAPL/);
  assert.doesNotMatch(byId('ranks').textContent,/AAPL/);
  run(`workspace.positions['binance:ETH/USDT']={qty:3,cost:99};
       quoteBook.set('binance:ETH/USDT',{price:102,change:2.5,prev:99,liveAt:Date.now()});
       renderMarketHub()`);
  assert.match(byId('watchRanks').textContent,/仅统计自选/);
  assert.doesNotMatch(byId('watchRanks').textContent,/沪深样例/);
  assert.match(byId('positions').querySelector('.mh-measure').textContent,/••••/);
  [...byId('positions').querySelectorAll('button')].find(b=>b.textContent==='显示金额').click();
  assert.doesNotMatch(byId('positions').querySelector('.mh-measure').textContent,/••••/);
  run('workspace.appearance.privacyMode=true;renderMarketHub()');
  assert.match(byId('positions').querySelector('.mh-measure').textContent,/••••/);
  run("workspace.appearance.privacyMode=false;delete workspace.positions['binance:ETH/USDT'];saveWorkspace()");
  toggle();
  assert.equal(run('isMarketHubOpen()'),false);
  console.log('PASS Windows hub all 10 card types, independent boards, cancel, reorder, copy, resize, 30/60/90-day charts, privacy and calendar');
};
