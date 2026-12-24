// Use the compiled bridge and the real C# workspace store. No browser state or filesystem arguments.
'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const {createInterface}=require('node:readline');
const resources=path.resolve(__dirname,'../../work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources');
const child=spawn('dotnet',[path.resolve(__dirname,'bin/Release/net10.0/Klync.Smoke.dll'),resources,'--ui'],
  {stdio:['pipe','pipe','inherit']});
const finished=once(child,'exit');
const counts={}, flushes=[];
let onMessage, inspect, biggest=0;
const webview={
  addEventListener(_,callback){onMessage=callback;},
  postMessage(msg){
    const text=JSON.stringify(msg);
    if(msg.body.action==='flush_complete')flushes.push({body:msg.body,writes:counts.save_part||0});
    counts[msg.body.action]=(counts[msg.body.action]||0)+1;
    biggest=Math.max(biggest,Buffer.byteLength(text));
    child.stdin.write(text+'\n');
  }
};
createInterface({input:child.stdout}).on('line',text=>{
  if(inspect&&JSON.parse(text).id===901){const receive=inspect;inspect=null;receive(text);return;}
  biggest=Math.max(biggest,Buffer.byteLength(text));
  onMessage({data:JSON.parse(text)});
});
const window={chrome:{webview},location:{href:'https://klync.example/index.html'},addEventListener(){}};
window.top=window;
vm.runInNewContext(fs.readFileSync(path.join(resources,'web/bridge.js'),'utf8'),{window,setTimeout,clearTimeout});
const workspace=body=>window.klyncDesktop.send('workspace',body);
async function waitForFlush(ticket){
  for(let i=0;i<80;++i){
    const item=flushes.find(f=>f.body.ticket===ticket);
    if(item)return item;
    await new Promise(resolve=>setTimeout(resolve,15));
  }
  throw new Error('save queue did not acknowledge shutdown');
}
async function verify(){
  await workspace({action:'load'});
  // Emulate an imported v1 extension. It contains two numbers that round to the
  // same JS value, a numeric-looking string and unrelated strings of digits.
  const original='{"watch":[],"future":{"values":[9007199254740992,9007199254740993,"9007199254740993"],"负数":-9223372036854775808,"safe":42}}';
  await workspace({action:'save_part',token:128,offset:0,total:original.length,text:original,last:true});
  for(const extra of [0,600000]){
    const update=await workspace({action:'load'});
    assert.equal(update.future.values[1],'9007199254740993');
    assert.equal(update.future.safe,42);
    // Shared UI deep-copies the loaded object before saving.
    const copy=JSON.parse(JSON.stringify(update));
    copy.label='新名称'+extra;
    copy.x='z'.repeat(extra);
    await workspace({action:'save',value:copy});
    // Inspect the unparsed native response: the numbers on disk must still
    // be integers and the numeric-looking string must remain a string.
    const receipt=new Promise(resolve=>{inspect=resolve;});
    child.stdin.write(JSON.stringify({id:901,channel:'workspace',body:{action:'load'}})+'\n');
    const disk=await receipt;
    assert.match(disk.slice(0,400),/\[9007199254740992,9007199254740993,"9007199254740993"\]/);
    assert.ok(disk.slice(0,400).includes(':-9223372036854775808'));
    assert.equal(JSON.parse(disk).result.label,copy.label);
  }
  console.log('PASS v1 opaque 64-bit numbers and strings survive page edits in single and segmented saves');
  // Place a UTF-16 pair across the first packet boundary.
  const prefix=JSON.stringify({watch:[],x:''}).indexOf('""')+1;
  const text='a'.repeat(524288-prefix-1)+'𠮷📈中文'.repeat(1240000);
  assert.ok(Buffer.byteLength(text)>16*1024*1024);
  const first={watch:[],x:text,version:1};
  const pending=workspace({action:'save',value:first});
  onMessage({data:{lifecycle:'flush',ticket:15}});
  assert.equal(await pending,true);
  const written=await waitForFlush(15);
  assert.equal(written.body.ok,true);
  assert.equal(written.writes,counts.save_part);
  const loaded=await workspace({action:'load'});
  assert.equal(loaded.x?.length,text.length);
  assert.ok(loaded.x===text);
  assert.ok(counts.save_part>1&&counts.load_part>1);
  assert.ok(biggest<4*1024*1024,'large object leaked into an IPC envelope');
  // Queued saves must not pass a partially uploaded earlier version.
  await Promise.all([workspace({action:'save',value:{watch:[],x:text.slice(0,800000),version:2}}),
                     workspace({action:'save',value:{watch:[],version:3}})]);
  assert.equal((await workspace({action:'load'})).version,3);
  await assert.rejects(workspace({action:'save',value:{watch:[null]}}));
  onMessage({data:{lifecycle:'flush',ticket:16}});
  assert.equal((await waitForFlush(16)).body.ok,false);
  for(const action of ['import_backup','export_backup']){
    await assert.rejects(workspace({action}),/尚未保存/);
    assert.equal(counts[action],undefined,'must not transfer stale workspace');
  }
  await workspace({action:'save',value:{watch:[],version:3}});
  onMessage({data:{lifecycle:'flush',ticket:17}});
  assert.equal((await waitForFlush(17)).body.ok,true);
  console.log('PASS flush waits for every part, reports a failed save and recovers after retry');
  const partial={action:'save_part',token:300,offset:0,total:12,text:'{"watch":[',last:false};
  await workspace(partial);
  await assert.rejects(workspace({...partial,offset:2,text:']}',last:true}));
  await assert.rejects(workspace({...partial,offset:10,text:']}',last:true}));
  for(const text of ['{"watch":[],"watch":[]}', '{"watch":[],"tabs":[{}]}'])
    await assert.rejects(workspace({...partial,text,total:text.length,last:true}));
  await assert.rejects(workspace({...partial,total:99,text:'{"watch":[]}',last:true}));
  await workspace(partial);
  await assert.rejects(workspace(partial));
  assert.equal((await workspace({action:'load'})).version,3);
  console.log('PASS large UTF-8 workspace, split surrogate boundary, ordered, incomplete and duplicate packet handling');
}
verify().catch(e=>{console.error(e.message?.slice(0,256));process.exitCode=1;}).finally(async()=>{
  child.stdin.end();
  assert.equal((await finished)[0],0);
});
