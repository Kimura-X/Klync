// Offline DOM and canvas for the bundled chart engine. No system bridge or sockets.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const {JSDOM}=require('jsdom');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const dom=new JSDOM(read('ui/index.html'),{runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window, d=w.document, $=id=>d.getElementById(id);
const evaluate=code=>vm.runInContext(code,dom.getInternalVMContext());
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const errors=[];
const bars=Array.from({length:180},(_,i)=>({timestamp:1750000000000+i*3600000,open:98,low:96,high:105,close:100,volume:80}));
w.structuredClone=structuredClone;
w.addEventListener('error',event=>errors.push(event.message));
w.HTMLCanvasElement.prototype.getContext=function(){
  return this.ctx??=new Proxy({canvas:this,measureText:t=>({width:String(t).length*7}),createLinearGradient:()=>({addColorStop(){}}),getLineDash:()=>[],getImageData:()=>({data:[]})},{get:(o,k)=>k in o?o[k]:(()=>{})});
};
Object.defineProperty(w.HTMLElement.prototype,'clientWidth',{get(){return 800;}});
Object.defineProperty(w.HTMLElement.prototype,'clientHeight',{get(){return 420;}});
w.ResizeObserver=class{observe(){}disconnect(){}unobserve(){}};
w.matchMedia=()=>({matches:false,addListener(){},removeListener(){}});
w.WebSocket=class{close(){}send(){}};
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
w.HTMLDialogElement.prototype.close=function(){this.open=false;};
module.exports={read,w,d,$,evaluate,pause,errors,bars};
