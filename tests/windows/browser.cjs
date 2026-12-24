// Optional real Chromium checks. Start a private test process, communicate only through
// inherited pipes, and fulfill every document request from the local compiled resource tree.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');

const resources = path.resolve(__dirname, '../../work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources');
const smoke = path.join(__dirname, 'bin/Release/net10.0/Klync.Smoke.dll');
const pages = new Map([['https://klync.example','web'],['https://tray.klync.example','tray']]);
const mime = {'.html':'text/html', '.css':'text/css', '.js':'application/javascript'};
const delay = ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function browserTest(suite) {
  const exe = process.env.KLYNC_TEST_BROWSER || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  assert.ok(path.isAbsolute(exe) && fs.existsSync(exe),'Set KLYNC_TEST_BROWSER to a local Chromium executable');
  assert.ok(fs.existsSync(smoke) && fs.existsSync(path.join(resources,'web/index.html')),'Run the Windows smoke build first');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'Klync-layout-'));
  const env = {...process.env, HOME:tmp, USERPROFILE:tmp, XDG_CONFIG_HOME:tmp, XDG_CACHE_HOME:tmp};
  for(const key of ['KLYNC_WINDOWS_ROOT','KLINE_ALPACA_FILE','APCA_API_KEY_ID','APCA_API_SECRET_KEY'])
    delete env[key];
  const args = ['--headless','--remote-debugging-pipe','--user-data-dir='+path.join(tmp,'profile'),
    '--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions',
    '--disable-component-update','--disable-sync','--disable-default-apps','--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows','--no-pings','--use-mock-keychain','--password-store=basic',
    '--host-resolver-rules=MAP * ~NOTFOUND','about:blank'];
  const win = process.platform==='win32';
  if(win){
    // Chromium checks the Windows known folders before accepting the private
    // user-data-dir. A bare USERPROFILE can make that check fail closed.
    env.LOCALAPPDATA=path.join(tmp,'AppData','Local');
    env.APPDATA=path.join(tmp,'AppData','Roaming');
    for(const dir of [env.LOCALAPPDATA,env.APPDATA,path.join(tmp,'AppData','LocalLow')])
      fs.mkdirSync(dir,{recursive:true});
    // Edge otherwise relaunches detached from the inherited CDP pipes when the
    // launcher inherited this app-compat detector. Keep all other flags intact.
    if(env.__COMPAT_LAYER==='DetectorsAppHealth')delete env.__COMPAT_LAYER;
  }
  // Avoid passing Node's overlapped handles as CRT descriptors to Windows Chromium.
  const chrome = win
    ? spawn(env.KLYNC_PYTHON||'python',['-I','-B',path.join(__dirname,'chromium-pipes.py'),exe,...args],
      {env,windowsHide:true,stdio:['pipe','pipe','pipe']})
    : spawn(exe,args,{env,stdio:['ignore','ignore','pipe','pipe','pipe']});
  const [input,output]=win?chrome.stdio:chrome.stdio.slice(3);
  const native = spawn('dotnet',[smoke,resources,'--ui'],{env,stdio:['pipe','pipe','inherit']});
  const stopped=once(native,'exit');
  const errors=[], sessions=new Map(), requests=new Map(), ipc=[];
  let seq=0, buffer='', failure, closing=false;
  // Never print raw diagnostics (they may contain the profile path).
  chrome.stderr.resume();
  function fail(reason){
    if(failure)return;
    failure=Error(reason);
    for(const reply of requests.values())reply({error:failure});
    requests.clear();
  }
  const done=new Promise(resolve=>{
    chrome.once('error',e=>{fail('Chromium launch failed '+e.code);resolve();});
    chrome.once('exit',(code,signal)=>{fail('Chromium exited '+(signal||code));resolve();});
  });
  for(const pipe of [input,output]){
    pipe.on('error',e=>fail('Chromium pipe error '+e.code));
    pipe.once('close',()=>fail('Chromium pipe closed'));
  }
  output.once('end',()=>fail('Chromium pipe closed'));
  function command(method,params={},sessionId) {
    return new Promise((resolve,reject)=>{
      if(failure)return reject(failure);
      const id=++seq;
      const timer=setTimeout(()=>fail('Timeout '+method),15000);
      requests.set(id,msg=>{
        clearTimeout(timer);
        if(msg.error)reject(Error(method+' '+msg.error.message));else resolve(msg.result);
      });
      input.write(JSON.stringify({method,params,sessionId,id})+'\0');
    });
  }
  async function onEvent({method,params,sessionId}) {
    if(closing)return;
    const page=sessions.get(sessionId);
    if(!page)return;
    if(method==='Fetch.requestPaused'){
      const {request,requestId}=params;
      const u=new URL(request.url);
      const file=u.pathname.slice(1);
      if(u.origin!==page.origin || !/^[A-Za-z0-9.-]+\.(js|html|css)$/.test(file)){
        if(file!=='favicon.ico')errors.push('Blocked request to '+u.origin);
        return page.cmd('Fetch.fulfillRequest',{requestId,responseCode:204});
      }
      if (!page.tray && params.resourceType==='Document' && file==='index.html') {
        // The native host advances its page generation only on document load.
        ++page.generation;
        page.retired=false;
        native.stdin.write('{"newDocument":true}\n');
      }
      const source=fs.readFileSync(path.join(resources,pages.get(u.origin),file));
      await page.cmd('Fetch.fulfillRequest',{requestId,responseCode:200,body:source.toString('base64'),
        responseHeaders:[{name:'Content-Type',value:mime[path.extname(file)]+'; charset=utf-8'}]});
    }else if(method==='Runtime.bindingCalled' && params.name==='sendLocal'){
      const data=JSON.parse(params.payload);
      if(page.retired)return;
      ipc.push({page,data,generation:page.generation});
      native.stdin.write(JSON.stringify(page.tray?{tray:data}:data)+'\n');
    }else if(method==='Runtime.exceptionThrown'){
      const detail=params.exceptionDetails;
      errors.push(detail.exception?.description||detail.text);
    }else if(method==='Log.entryAdded'&&params.entry.level==='error'){
      errors.push(params.entry.text);
    }
  }
  output.setEncoding('utf8');
  output.on('data',data=>{
    buffer+=data;
    for(let i;(i=buffer.indexOf('\0'))>=0;){
      let msg;
      try{msg=JSON.parse(buffer.slice(0,i));}catch{return fail('Invalid CDP frame');}
      if(!msg||typeof msg!=='object')return fail('Invalid CDP frame');
      buffer=buffer.slice(i+1);
      if(msg.id){requests.get(msg.id)?.(msg);requests.delete(msg.id);}
      else onEvent(msg).catch(e=>errors.push(e.message));
    }
  });
  createInterface({input:native.stdout}).on('line',line=>{
    const {page,data,generation}=ipc.shift();
    const reply=JSON.parse(line);
    if(page.generation!==generation)return;
    if(page.retired){
      assert.match(reply?.error,/导入后需要重新加载工作区/);
      return;
    }
    if(data.body?.action==='import_backup'&&reply?.result===true)page.retired=true;
    if(reply?.error)errors.push('Native '+data.body?.action+' '+reply.error);
    if(!page.tray && reply)page.deliver(reply);
    for(const p of sessions.values()){
      if(page.tray&&!p.tray&&reply?.tray)p.deliver(reply);
      if(!page.tray&&p.tray&&['menubar_sync','menubar_chart_data','menubar_copy_result'].includes(data.body?.action))p.deliver(data.body);
    }
  });
  async function open(tray=false){
    const origin=[...pages.keys()][Number(tray)];
    const {targetId}=await command('Target.createTarget',{url:'about:blank',background:false});
    const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true});
    const cmd=(method,params={})=>command(method,params,sessionId);
    const run=async expression=>{
      const res=await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(res.exceptionDetails)throw Error(res.exceptionDetails.exception?.description||res.exceptionDetails.text);
      return res.result?.value;
    };
    const size=(width,height,deviceScaleFactor=1)=>cmd('Emulation.setDeviceMetricsOverride',
      {width,height,deviceScaleFactor,mobile:false});
    const until=async (test,label=test)=>{
      for(let i=0;i<180;i++){
        assert.deepEqual(errors,[]);
        if(await run('(()=>{try{return !!('+test+')}catch{return false}})()'))return;
        await delay(45);
      }
      throw Error('Timed out waiting for '+label);
    };
    const deliver=data=>run('window.receiveLocal?.('+JSON.stringify(data)+')').catch(e=>errors.push(e.message));
    const page={cmd,run,size,until,deliver,tray,origin,generation:0,retired:false};
    sessions.set(sessionId,page);
    for(const domain of ['Page','Runtime','Log','Fetch'])await cmd(domain+'.enable');
    await cmd('Runtime.addBinding',{name:'sendLocal'});
    await cmd('Page.addScriptToEvaluateOnNewDocument',{source:[
      'window.chrome ??= {};',
      'chrome.webview={postMessage:d=>sendLocal(JSON.stringify(d)),addEventListener:(_,f)=>window.receiveLocal=d=>f({data:d})};',
      'window.WebSocket=class{close(){}send(){}};',
      'window.addEventListener("securitypolicyviolation",e=>console.error("CSP "+e.violatedDirective));'
    ].join('\n')});
    await size(...(tray?[360,520]:[1392,864]));
    await cmd('Page.navigate',{url:origin+(tray?'/menubar.html':'/index.html')});
    await until(tray?'window.renderMenuBar':'toolsReady&&chart?.getDataList().length','local scripts');
    return page;
  }
  let completed=false;
  try{
    const version=await command('Browser.getVersion');
    console.log('Engine',version.product);
    await suite({open,delay,errors});
    assert.deepEqual(errors,[]);
    if(failure)throw failure;
    completed=true;
  }finally{
    closing=true;
    sessions.clear();
    if(chrome.exitCode==null && !chrome.signalCode)await command('Browser.close').catch(()=>{});
    input.end();
    const kill=setTimeout(()=>chrome.kill(),5000);
    await done;
    clearTimeout(kill);
    if(chrome.signalCode||chrome.exitCode)console.error('Chromium exited',chrome.signalCode||chrome.exitCode);
    native.stdin.end();
    const [code]=await stopped;
    try{fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});}
    catch(e){
      // Preserve the original handshake error and never log a personal path.
      if(!completed)console.error('Chromium temporary profile cleanup failed',e.code);
      else throw Error('Chromium temporary profile cleanup failed '+e.code);
    }
    assert.equal(code,0);
  }
}
module.exports=browserTest;
