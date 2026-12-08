const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const names=['binance','okx','kraken','alpaca','ashare'];
const {window:w}=new JSDOM(fs.readFileSync('work/market/index.html','utf8'),{runScripts:'outside-only',pretendToBeVisual:true,url:'http://127.0.0.1:18772/'});
const assert=require('node:assert/strict');
const rows=Array.from({length:80},(_,i)=>({timestamp:1700000000000+i*60000,open:100,high:110,low:90,close:104,volume:130}));
const fakeContext=canvas=>new Proxy({canvas,measureText:t=>({width:String(t).length*7}),createLinearGradient:()=>({addColorStop(){}}),getLineDash:()=>[],getImageData:()=>({data:[]})},{get:(o,k)=>k in o?o[k]:(()=>{})});
w.HTMLCanvasElement.prototype.getContext=function(){return this.ctx??=fakeContext(this);};
Object.defineProperty(w.HTMLElement.prototype,'clientWidth',{get(){return 960;}});
Object.defineProperty(w.HTMLElement.prototype,'clientHeight',{get(){return 420;}});
w.ResizeObserver=class{observe(){} disconnect(){} unobserve(){}};
w.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
let last, sockets=[];
w.fetch=async url=>{last=new URL(url,w.location).searchParams;return {ok:true,json:async()=>({bars:structuredClone(rows),more:false,label:last.get('source')})}};
w.WebSocket=class{constructor(url){this.url=url;sockets.push(this);} close(){} send(){}};
w.eval(fs.readFileSync('work/market/vendor/klinecharts.min.js','utf8'));
w.eval(fs.readFileSync('work/market/app.js','utf8'));
(async()=>{
 for(const name of names){
  const field=w.document.getElementById('source');field.value=name;field.onchange();await new Promise(r=>setTimeout(r,50));
  assert.equal(last.get('source'),name);assert.equal(w.document.getElementById('price').textContent,'104');
  assert(w.document.querySelectorAll('#chart canvas').length>0);
  if(name==='binance'){sockets.at(-1).onmessage({data:JSON.stringify({k:{t:rows.at(-1).timestamp,o:'100',h:'110',l:'90',c:'105',v:'130'}})});assert.equal(w.document.getElementById('price').textContent,'105');}
  
  if(name==='okx'){sockets.at(-1).onmessage({data:JSON.stringify({data:[[String(rows.at(-1).timestamp),'100','110','90','106','140','0','0','0']]})});assert.equal(w.document.getElementById('price').textContent,'106');}
  if(name==='kraken'){sockets.at(-1).onmessage({data:JSON.stringify({channel:'ohlc',data:[{interval_begin:new Date(rows.at(-1).timestamp).toISOString(),open:100,high:110,low:90,close:107,volume:150}]})});assert.equal(w.document.getElementById('price').textContent,'107');}
  console.log(name,'✓ real chart init, switch and update');
 }
 w.close();
})().catch(e=>{console.error(e.message,e.stack.split('\n').slice(1,3).join('\n'));process.exit(1);});
