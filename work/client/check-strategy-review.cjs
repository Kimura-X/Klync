// Offline studio regressions for #24, #28 and #29. Requires only Node.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, 'ui/features.js'), 'utf8');

function element(tag, textContent='', className='') {
  return {
    tag, textContent, className, children:[], isConnected:true,
    setAttribute(k,v){this[k]=v;},
    append(...nodes){this.children.push(...nodes);},
    replaceChildren(...nodes){
      this.children.forEach(n=>n.disconnect());
      this.children=nodes;
    },
    disconnect(){this.isConnected=false;this.children.forEach(n=>n.disconnect());},
    querySelector(selector){
      for(const c of this.children){
        if(selector==='.'+c.className || selector===c.tag)return c;
        const nested=c.querySelector(selector);
        if(nested)return nested;
      }
      return null;
    }
  };
}
const root=element('div');
const get=selector=>root.querySelector(selector);
const rows=[
  {id:'one',name:'EMA',code:'plot(close)',lang:'pine'},
  {id:'two',name:'SMA',code:'plot(ta.sma(close, 2))',lang:'pine'}
];
const snapshot={overlay:true,barTimestamps:[1,2,3,4,5],plots:[],
  backtest:{totalReturnPct:29.9,winRatePct:100,tradeCount:1,winCount:1,lossCount:0,maxDrawdownPct:0,profitFactor:99}};
let respond=async()=>snapshot;
const state={
  element,$:()=>root,openPanel(){root.replaceChildren();return root;},
  button:(text,click,cls)=>({...element('button',text,cls),click}),
  workspace:{activeScripts:['one']},period:'1d',view:{symbol:'600519',source:'ashare'},
  chart:{removeIndicator(){},createIndicator(){}},klinecharts:{registerIndicator(){}},
  renderIndicatorBar(){},syncToolBadges(){},notify(){},saveWorkspace(){},resolvePricePrecision(){return 2;},
  async backendCall(request){
    if(request.op==='run_script')return respond(request);
    if(request.op==='save_script'){
      const i=rows.findIndex(r=>r.id===request.id);
      rows[i<0?rows.length:i]={...request};
    }else assert.equal(request.op,'list_scripts');
    return {items:structuredClone(rows)};
  }
};
vm.createContext(state);
vm.runInContext(source.slice(source.indexOf('let scriptCatalogCache='),source.indexOf('function showIndicators()')),state);
const select=i=>get('.studio-list').children[i].click();

(async()=>{
  await state.refreshActiveCustomScripts();
  await state.openScriptStudio();
  assert.match(get('.bt-head').children[0].textContent,/600519.*1d/);
  assert.match(get('.studio-results').children[0].textContent,/快照计算于.*重新运行/);
  const originalView=state.view;
  state.view={source:'ashare',symbol:'000001'};
  state.period='1m';
  respond=async()=>{throw new Error('行情请求失败');};
  await state.refreshActiveCustomScripts();
  await state.openScriptStudio();
  assert.equal(get('.bt-box'),null);
  assert.match(get('.studio-err').textContent,/行情请求失败/);
  assert.equal(get('.studio-err').hidden,false);

  // Late completions must not replace newer chart data or revive an unloaded script.
  let finish;
  respond=()=>new Promise(resolve=>{finish=resolve;});
  const pending=state.refreshActiveCustomScripts();
  state.view=originalView;
  state.period='1d';
  respond=async()=>snapshot;
  await state.refreshActiveCustomScripts();
  finish({...snapshot,backtest:{...snapshot.backtest,totalReturnPct:88}});
  await pending;
  assert.equal(state.currentScriptRun('one').result.backtest.totalReturnPct,29.9);
  state.view.source='newSource';
  assert.equal(state.currentScriptRun('one'),null);
  state.view.source='ashare';

  get('.studio-editor').value='draft';
  get('input').value='draft name';
  select(1);select(0);
  assert.equal(get('.studio-editor').value,'draft');
  assert.equal(get('input').value,'draft name');
  assert.equal(get('.bt-box'),null);
  await state.openScriptStudio();
  assert.equal(get('.studio-editor').value,'draft');
  get('.studio-new-row').children[0].click();
  get('.studio-editor').value='new script';
  select(0);
  await get('.studio-toolbar').children.find(b=>b.textContent==='仅保存').click();
  assert.equal(state.currentScriptRun('one'),null);
  assert.equal(get('.bt-box'),null);
  select(2);
  assert.equal(get('.studio-editor').value,'new script');
  select(0);
  await get('.primary').click();
  assert.ok(get('.bt-box'));
  respond=()=>new Promise(resolve=>{finish=resolve;});
  const unloading=state.refreshActiveCustomScripts();
  state.unloadCustomScript('one');
  finish(snapshot);
  await unloading;
  assert.equal(state.currentScriptRun('one'),null);
  assert.equal(get('.bt-box'),null);
  console.log('PASS: strategy snapshot, refresh errors, stale requests, source/version changes, drafts, rerun and unload');
})().catch(error=>{console.error(error);process.exitCode=1;});
