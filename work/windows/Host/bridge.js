// Runs before the shared scripts, only in the main, locally mapped workbench.
(() => {
  'use strict';
  if (window !== window.top || window.location.href !== 'https://klync.example/index.html') return;
  const webview = window.chrome.webview;
  const pending = new Map();
  let seq = 0;

  webview.addEventListener('message', ({data}) => {
    if (data?.update && !data.id) { window.klyncUpdateState?.(data.update); return; }
    if (data?.lifecycle && !data.id) {
      if(data.lifecycle==='flush')flush(data.ticket);
      else window.onKlyncDesktopEvent?.(data.lifecycle);
      return;
    }
    if (data?.tray && !data.id) {
      const cmd = data.tray;
      switch (cmd.action) {
        case 'open_asset': window.openAssetFromMenuBar?.(cmd); break;
        case 'refresh': window.refreshWatchQuotes?.(true); break;
        case 'toggle_show_price': window.toggleMenuBarPrice?.(); break;
        case 'set_ticker_mode': window.setMenuBarTickerMode?.(cmd.mode); break;
        case 'toggle_privacy': window.togglePrivacyMode?.(); break;
        case 'set_pnl_currency': window.setPnlCurrencyFromMenuBar?.(cmd.currency); break;
        case 'toggle_floating': window.toggleFloatingBall?.(); break;
        case 'toggle_lock': window.toggleMenuBarLock?.(); break;
        case 'remove_watch': window.removeWatchFromMenuBar?.(cmd); break;
        case 'reorder_watch': window.reorderWatchFromMenuBar?.(cmd); break;
        case 'reorder_group': window.reorderGroupFromMenuBar?.(cmd); break;
        case 'assign_group': window.assignGroupFromMenuBar?.(cmd); break;
        case 'load_chart': window.loadMenuBarChart?.(cmd); break;
        case 'save_position': window.savePositionFromMenuBar?.(cmd); break;
        case 'open_settings': window.openSettingsFromMenuBar?.(); break;
        case 'copy_ai_snapshot':
        case 'copy_symbol_snapshot': copyForTray(cmd); break;
      }
      return;
    }
    const job = pending.get(data?.id);
    if (!job) return;
    pending.delete(data.id);
    clearTimeout(job.timer);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.result);
  });

  async function copyForTray(cmd) {
    const {reqId}=cmd;
    let ok=false;
    try {
      const result=cmd.action==='copy_symbol_snapshot'
        ? await window.copyQuoteFromMenuBar(cmd)
        : await window.copyAISnapshot({fromMenuBar:true});
      ok=result===true;
    } catch { }
    // Only the result goes back to the separate tray origin.
    await post('workspace',{action:'menubar_copy_result',payload:{reqId,ok}}).catch(()=>{});
  }

  function post(channel, body) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      // A password or preview dialog can remain open indefinitely. Never report a
      // timeout while a restore may still commit. pagehide releases these promises.
      const op = body?.action === 'backend' && body.payload?.op;
      const nativeDialog = ['export_backup', 'import_backup', 'import_theme', 'export_theme', 'png', 'about'].includes(body?.action)
        || ['ai_plugin_update', 'ai_plugin_rollback'].includes(op);
      const timer = nativeDialog ? null : setTimeout(() => {
        pending.delete(id);
        reject(new Error('本机服务响应超时，请重试。'));
      }, op === 'ai_test_config' ? 150000 : 55000);
      pending.set(id, {resolve, reject, timer});
      try {
        webview.postMessage({id, channel, body});
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });
  }

  // Keep fallback-sized WebView2 messages even when a v1 archive contains many drawings.
  // Serialize local transfers so a later save or export cannot pass an unfinished upload.
  const partSize=512*1024;
  let queue=Promise.resolve(), transfer=0, closed=false, saveFailed=false;
  async function flush(ticket){
    if(!Number.isSafeInteger(ticket)||ticket<1)return;
    let last;
    // A save enqueued while awaiting a prior upload must be included as well.
    do { last=queue; await last; } while(!closed&&last!==queue);
    if(!closed)post('workspace',{action:'flush_complete',ticket,ok:!saveFailed}).catch(()=>{});
  }
  async function fileAction(body){
    if(closed)throw new Error('工作台已关闭。');
    if(saveFailed&&['import_backup','export_backup'].includes(body.action))
      throw new Error('当前工作区尚未保存。请先排除保存错误，再重试备份或恢复。');
    const token=++transfer;
    if(body.action==='load'){
      const parts=[];
      let offset=0;
      for(;;){
        const part=await post('workspace',{action:offset?'load_part':'load',token,offset});
        if(part?.token!==token||part.offset!==offset||typeof part.text!=='string'||!part.text.length
           ||part.text.length>partSize||offset+part.text.length>128*1024*1024)throw new Error('工作区数据不完整');
        parts.push(part.text);
        offset+=part.text.length;
        if(part.last)return JSON.parse(parts.join(''));
        if(closed)throw new Error('工作台已关闭。');
      }
    }
    if(body.action==='save'){
      const raw=JSON.stringify(body.value);
      if(raw.length>partSize){
        let offset=0;
        while(offset<raw.length){
          let end=Math.min(raw.length,offset+partSize);
          if(end<raw.length&&(raw.charCodeAt(end-1)&0xfc00)===0xd800)end--;
          if(closed)throw new Error('工作台已关闭。');
          await post('workspace',{action:'save_part',token,offset,total:raw.length,text:raw.slice(offset,end),last:end===raw.length});
          offset=end;
        }
        return true;
      }
    }
    return post('workspace',body);
  }
  function send(channel,body){
    if(channel!=='workspace'||!['save','load','export_backup','import_backup'].includes(body?.action))
      return post(channel,body);
    const next=queue.then(()=>fileAction(body));
    queue=next.then(()=>{
      if(body.action==='save')saveFailed=false;
    },()=>{
      if(body.action==='save')saveFailed=true;
    });
    return next;
  }
  window.addEventListener('pagehide', () => {
    closed=true;
    for (const {timer, reject} of pending.values()) {
      clearTimeout(timer);
      reject(new Error('工作台已关闭。'));
    }
    pending.clear();
  });
  Object.defineProperty(window, 'klyncDesktop', {
    value: Object.freeze({send, features: Object.freeze(['chart', 'sources', 'dingtalk', 'backup', 'paper', 'scripts', 'ai', 'icon', 'menuBar', 'notifications', 'floatingBall'])})
  });
})();
