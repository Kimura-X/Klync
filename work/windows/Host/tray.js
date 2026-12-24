// This view has no workspace or market IPC. The host accepts a closed set of actions.
(() => {
  'use strict';
  if (window !== window.top || location.href !== 'https://tray.klync.example/menubar.html') return;
  const view = window.chrome.webview;
  let pending=null, serial=0;
  function copySnapshot(request){
    if(pending)return pending.result;
    if(!['copy_ai_snapshot','copy_symbol_snapshot'].includes(request?.action))return Promise.resolve(false);
    const reqId=Date.now().toString(36)+'-'+(++serial);
    let finish;
    const result=new Promise(resolve=>{
      const timer=setTimeout(()=>finish(null),request.action==='copy_symbol_snapshot'?20000:10000);
      finish=ok=>{
        clearTimeout(timer);
        pending=null;
        resolve(ok);
      };
    });
    pending={reqId,result,finish};
    try{view.postMessage({...request,reqId});}
    catch{finish(false);}
    return result;
  }
  Object.defineProperty(window, 'klyncTray', {
    value: Object.freeze({copySnapshot,post: message => view.postMessage(message)})
  });
  view.addEventListener('message', ({data}) => {
    if (data?.action==='menubar_copy_result' && pending && data.payload?.reqId===pending.reqId)
      pending.finish(data.payload.ok===true);
    else if (data?.action === 'update_status') window.klyncUpdateState?.(data.payload);
    else if (data?.action === 'menubar_sync') window.renderMenuBar?.(data.payload);
    else if (data?.action === 'menubar_chart_data') window.onMenuBarChartData?.(data.payload);
  });
})();
