// Set KLYNC_TEST_BROWSER to Chrome or Edge, and optionally KLYNC_TEST_SHOTS to a scratch directory.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const browserTest=require('./browser.cjs');

browserTest(async ({open,delay})=>{
  const main=await open();
  const input=await require('./gestures.cjs')(main);
  const out=process.env.KLYNC_TEST_SHOTS;
  const warnings=[];
  if(out)fs.mkdirSync(out,{recursive:true});
  async function inspect(name,page,selectors) {
    await delay(280);
    const data=await page.run(`(()=>{
      const visible=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0;};
      const boxes=Object.fromEntries(${JSON.stringify(selectors)}.map(sel=>{
        const el=document.querySelector(sel);
        if(!el||!visible(el))return [sel,null];
        const {x,y,width,height}=el.getBoundingClientRect();
        return [sel,[x,y,width,height].map(Math.round)];
      }));
      const clipped=[...document.querySelectorAll('.pane-head .pane-per,.pane-head .pane-sym,.pd-action,.backup-actions button')]
       .filter(el=>visible(el)&& el.checkVisibility({visibilityProperty:true}))
       .filter(el=>{const r=el.getBoundingClientRect();return !el.contains(document.elementFromPoint(r.right-3,r.bottom-3))})
       .map(el=>el.className);
      const overflow=[...document.querySelectorAll('button,kbd,dialog[open],.tabbar-right,.hc-grid,.studio,.topbar,.footer,#panel-body,#paper-head,#paper-main,.app,body')]
       .filter(el=>visible(el)&&el.scrollWidth>el.clientWidth+2 && !['auto','scroll'].includes(getComputedStyle(el).overflowX))
       .filter(el=>!(el.matches('.pane-sym')&&getComputedStyle(el).textOverflow==='ellipsis'&&el.title.includes(el.textContent)))
       .map(el=>[el.id||el.className||el.outerHTML.slice(0,80),el.scrollWidth-el.clientWidth]);
      return {width:innerWidth,height:innerHeight,boxes,overflow,clipped};
    })()`);
    for(const [key,box] of Object.entries(data.boxes)){
      if(!box){warnings.push([name,key,'missing']);continue;}
      const [x,y,w,h]=box;
      if(x< -1||y< -1||x+w>data.width+1||y+h>data.height+1)warnings.push([name,key,box]);
    }
    if(data.overflow.length||data.clipped.length)warnings.push([name,data.overflow,data.clipped]);
    console.log(name,JSON.stringify(data));
    if(out){
      const shot=await page.cmd('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'));
    }
  }
  const {run,size,until}=main;
  const shared=['#settings','#ai-btn','#chart','#paper-btn','#copy-quote'];
  if(out)await until("$('notice').hidden",'Studio feedback closed');
  await inspect('main',main,shared);
  const update={version:'1.1.2',lastVersion:'1.1.1',guideShown:true,enabled:true,automatic:true,checked:100,available:'1.1.3'};
  await main.deliver({update});
  await until("document.querySelector('.guide-news')");
  assert(!await run("$('guide-update-now') || document.querySelector('.guide-news').textContent.includes('手动安装')"));
  await input.click('#guide-ok');
  await until("$('guide-update-now')");
  await inspect('update-notice',main,['#guide-update-now','#guide-update-skip','#guide-close','#settings.update-dot']);
  await size(602,390,2);
  await inspect('compact-notice',main,['#guide-update-now','#guide-update-skip','#guide-close']);
  await input.click('#guide-close');
  await main.deliver({update});
  assert(await run("!$('guide-update-now') && $('settings').classList.contains('update-dot')"));
  await main.deliver({update:{...update,lastVersion:update.version,available:''}});
  await size(1392,864,1);
  console.log('PASS Windows announcement before available update, compact card and badge after closing');
  await run("document.querySelector('#export').click()");
  await until("document.querySelector('#notice').textContent.includes('图表快照已导出')",'native chart PNG');
  console.log('PASS chart canvas PNG from Chromium accepted by the native snapshot reader');
  if(out)await until("$('notice').hidden",'snapshot feedback closed');
  await run("document.querySelector('#paper-btn').click()");
  await until("document.querySelector('#paper-buy-qty')");
  await inspect('paper',main,['#paper-desk','#paper-buy-qty','#paper-btn']);
  const placePaper=mode=>run("$('paper-layout').click();$('paper-layout-"+mode+"').click();void 0");
  const portrait=['#paper-layout','#paper-layout-window','#paper-practice','#paper-stats','#paper-buy-qty','#paper-side-buy','#paper-side-sell','.pd-tape','#chart'];
  const chartHeight=await run("$('chart').clientHeight");
  await placePaper('right');
  await inspect('paper-right',main,portrait);
  assert(await run("!$('paper-switch').getClientRects().length"));
  assert(await run("getComputedStyle($('watch')).display==='none' && $('chart').clientHeight>"+chartHeight));
  await placePaper('left');
  await inspect('paper-left',main,[...portrait,'#watch']);
  assert(await run("$('paper-desk').getBoundingClientRect().right<=$('chart').getBoundingClientRect().left"));
  await run("$('paper-archive').click();void 0");
  await inspect('paper-records',main,['#paper-history','#paper-trades','#paper-archive-back','.pd-archive-heading']);
  assert(await run("document.querySelector('.pd-archive-heading').textContent==='交易记录' && ['trade','archive','symbol','live','currency','switch','layout','layout-window','close'].every(key=>!$('paper-'+key)?.getClientRects().length)"));
  await run("$('paper-archive-back').click();void 0");
  await placePaper('bottom');
  await size(960,660,1.25);
  await inspect('compact-paper',main,['#paper-desk','#paper-btn']);
  await run("document.querySelector('#paper-btn').click();settingsPanel('backup');void 0");
  const backup=['#panel','#panel-body','.backup-actions .primary','.backup-actions button:not([class])','.backup-folder'];
  await inspect('backup',main,backup);
  await run("openAlertsPanel(95);void 0");
  await inspect('alert-create',main,['#panel','.alerts-browser','#alert-symbol','#alert-target','#alert-note','.alert-editor .primary']);
  await run("$('alert-symbol').click();void 0");
  await inspect('alert-picker',main,['#panel','#alert-picker input','#alert-picker .search-tabs','#alert-picker .search-row']);
  await run("document.querySelector('.alerts-browser [data-id=active]').click();void 0");
  await inspect('alert-active',main,['#panel','#active-alerts']);
  await run("document.querySelector('.alerts-browser [data-id=history]').click();void 0");
  await inspect('alert-history',main,['#panel','#alert-receipts']);
  await size(1152,900,1);
  await run("openAlertsPanel();void 0");
  await inspect('alert-move',main,['#alert-move','#alert-symbol','#alert-disclose','.alert-editor .primary']);
  await input.click('#alert-disclose');
  await inspect('alert-conditions',main,['#alert-length','#alert-percent','#alert-vol','#alert-repeat','.alert-editor .primary']);
  await input.click('#alert-disclose');
  assert(await run("$('alert-options').hidden"));
  await size(960,660,1.25);
  await run("settingsPanel('updates');void 0");
  await inspect('update-settings',main,['#panel','#update-check','#update-automatic']);
  await run("closePanel();document.getElementById('scripts-btn').click()");
  await until("document.querySelector('.studio-editor')");
  await inspect('studio',main,['#panel','.studio-editor']);
  await run("closePanel();document.getElementById('ai-btn').click()");
  await until("!!document.querySelector('.ai-setup-gate')");
  await inspect('research',main,['#ai-btn','.ai-setup-gate']);
  await run("closeAIDrawer();openMarketHub();void 0");
  await until("hubBoards.has('cn')&&!hubBusy");
  await inspect('overview',main,['#market-hub','.hub-title']);
  await run("closeMarketHub();void 0");
  await size(620,405,1.5);
  await inspect('narrow',main,shared);
  if(out)await until("$('notice').hidden",'snapshot feedback closed');
  await run("document.querySelector('#paper-btn').click()");
  await until("document.querySelector('#paper-buy-qty')");
  await inspect('narrow-paper',main,['#paper-desk','#paper-btn','#paper-buy-qty','.pd-switch','.pd-action']);
  await run("document.querySelector('#paper-btn').click();document.querySelector('#ai-btn').click()");
  await until("document.querySelector('.ai-setup-gate')");
  await inspect('narrow-research',main,['#ai-btn','.ai-setup-gate']);
  await run("closeAIDrawer();settingsPanel('chart');void 0");
  await inspect('narrow-settings',main,['#panel','#panel-body']);
  await run("settingsPanel('backup');void 0");
  await inspect('narrow-backup',main,backup);
  await size(602,390,2);
  await inspect('smallest-backup',main,backup);
  await run("openAlertsPanel();void 0");
  await inspect('smallest-alert',main,['#panel','#alert-symbol','#alert-disclose','.alerts-browser [data-id=active]','.alert-editor .primary']);
  await run("closePanel();$('copy-quote').click()");
  await until("$('quote-copy-confirm')?.disabled===false",'single quote preview');
  await inspect('smallest-quote',main,['#quote-copy-period','#quote-copy-count','#quote-copy-indicators','#quote-copy-preview','#quote-copy-confirm']);
  await size(620,405,1.5);
  await run("closePanel();document.getElementById('scripts-btn').click()");
  await until("document.querySelector('.studio-editor')");
  await inspect('narrow-studio',main,['#panel','.studio-editor']);
  await run("closePanel();workspace.appearance.theme='dark';applyAppearance();setTabLayout('4');void 0");
  await size(602,390,2);
  await inspect('narrow-grid',main,['.pane-per','.pane-sym','#multi-grid','#settings','#sync-zoom-btn','#paper-btn']);
  await size(1280,760,1);
  await until("multiGridInstances.length===4&&multiGridInstances.every(p=>p.chart.getDataList().length)");
  await inspect('grid',main,['#multi-grid','#settings','#sync-zoom-btn']);
  await require('./browser-backup.cjs')(main,input);
  const tray=await open(true);
  await run("syncMenuBarNow()");
  await tray.until("state.items?.length>0");
  await inspect('tray',tray,['.app','#mb-list','#mb-open-main']);
  await tray.run("document.querySelector('#mb-copy-ai').click()");
  await tray.until("$('mb-time').textContent.includes('已复制') && !$('mb-copy-ai').disabled",'clipboard receipt');
  console.log('PASS tray clipboard request acknowledged through the host without returning contents');
  await tray.run("document.querySelector('#mb-list .item').click()");
  await tray.until('miniChart&&detail.bars.length');
  await inspect('tray-detail',tray,['#mb-chart','#mb-open-main','#mb-back']);
  const [x,y]=await tray.run(`(()=>{
    miniChart.setBarSpace(4);
    const box=$('mb-chart').getBoundingClientRect();
    return [box.left+32,box.top+80];
  })()`);
  const mouse=(type,dx,buttons)=>tray.cmd('Input.dispatchMouseEvent',
    {type,x:x+dx,y,button:'left',buttons,clickCount:1});
  await mouse('mousePressed',0,1);
  for(let dx=10;dx<=220;dx+=10)await mouse('mouseMoved',dx,1);
  await mouse('mouseReleased',220,0);
  await tray.until('miniChart.getDataList().length===130','drag to earlier tray candles');
  assert.equal(await tray.run('miniChart.getDataList()[0].timestamp'),1750000000000);
  console.log('PASS real tray drag loads history past the first 96 bars');
  assert.deepEqual(warnings,[]);
  console.log("PASS actual Chromium rendering with offline IPC, desktop, narrow, scaled and tray views");
}).catch(e=>{console.error(e);process.exitCode=1;});
