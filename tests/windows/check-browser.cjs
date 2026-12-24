// Protocol-level tests without a browser, renderer or network.
'use strict';
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {PassThrough} = require('node:stream');
const child = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const spawn = child.spawn;
let browser, transport;
function fakeProcess() {
  const proc = new EventEmitter();
  proc.stdio = Array.from({length:5},()=>new PassThrough());
  [proc.stdin,proc.stdout,proc.stderr] = proc.stdio;
  proc.exitCode = null;
  proc.kill = (code=0)=>{
    if(proc.exitCode!==null)return;
    proc.exitCode=code;
    proc.emit('exit',code);
    proc.emit('close',code);
  };
  return proc;
}
child.spawn = (exe,args,options)=>{
  const proc = fakeProcess();
  if(args.includes('--remote-debugging-pipe')){
    if(process.platform==='win32'){
      const {env}=options;
      for(const [key,leaf] of [['LOCALAPPDATA','Local'],['APPDATA','Roaming']]){
        const dir=path.join(env.USERPROFILE,'AppData',leaf);
        assert.equal(env[key]===dir,true,key+' must belong to the disposable Windows profile');
        assert.ok(fs.statSync(dir).isDirectory());
      }
      assert.notEqual(env.__COMPAT_LAYER,'DetectorsAppHealth');
      assert.ok(args.includes('--user-data-dir='+path.join(env.USERPROFILE,'profile')));
      assert.ok(!args.some(a=>a==='--no-sandbox'||a.startsWith('--remote-debugging-port')));
    }
    browser=proc;
    const [input,output]=process.platform==='win32'&&args.includes('-I')?proc.stdio:proc.stdio.slice(3);
    input.on('data',data=>process.nextTick(()=>transport(proc,input,output,JSON.parse(data.toString().slice(0,-1)))));
  }else proc.stdin.once('finish',()=>proc.kill());
  return proc;
};
const browserTest=require('./browser.cjs');
child.spawn=spawn;
process.env.KLYNC_TEST_BROWSER=process.execPath;

(async()=>{
  for(const fault of ['exit','end','error','invalid']){
    transport=(proc,input,output)=>{
      if(fault==='exit')return proc.kill(17);
      if(fault==='end')output.end();
      if(fault==='error')input.emit('error',Object.assign(Error('write'),{code:'EPIPE'}));
      if(fault==='invalid')output.write('invalid\0');
      setImmediate(()=>proc.kill(17));
    };
    await assert.rejects(browserTest(()=>assert.fail('suite started before handshake')),
      fault==='exit'?/exited.*17/:fault==='end'?/pipe.*closed/i:fault==='error'?/EPIPE/:/invalid.*frame/i);
    assert.equal(browser.exitCode,17);
  }
  let ran=0;
  transport=(proc,input,output,request)=>{
    const frame=Buffer.from(JSON.stringify({id:request.id,result:{product:'合成'}})+'\0');
    const split=frame.indexOf('合')+1;
    output.write(frame.subarray(0,split));
    output.write(frame.subarray(split));
    if(request.method==='Browser.close')setImmediate(()=>proc.kill());
  };
  await browserTest(()=>{ran++});
  assert.equal(ran,1);
  console.log('PASS browser exit, closed pipe, write error, invalid frame and split UTF-8 handshake');
})().catch(e=>{console.error(e);process.exitCode=1});
