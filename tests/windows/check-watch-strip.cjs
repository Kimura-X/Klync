// Real layout checks for the horizontally scrolling watch group selector.
'use strict';
const assert=require('node:assert/strict');
const browserTest=require('./browser.cjs');

browserTest(async ({open})=>{
  const {run}=await open();
  const result=await run(`(()=>{
    workspace.sidebar=true;
    workspace.watchGroups=Array.from({length:9},(_,i)=>({id:'group'+i,name:'复查分组'+i,members:[]}));
    workspace.activeGroup='group8';
    renderWatch();
    const strip=()=>document.querySelector('.group-pills');
    const selected=()=>strip().querySelector('[aria-pressed=true]');
    const visible=()=>{
      const box=selected().getBoundingClientRect(), viewport=strip().getBoundingClientRect();
      return box.width>0 && box.left>=viewport.left-1 && box.right<=viewport.right+1;
    };
    const first=visible();
    renderWatch();
    const rerender=visible();
    const available=strip().scrollWidth-strip().clientWidth;
    strip().scrollLeft=42;
    renderWatch();
    const preserved=strip().scrollLeft;
    workspace.activeGroup='all';
    renderWatch();
    const back=visible();
    workspace.activeGroup='group8';
    workspace.sidebar=false;
    renderWatch();
    workspace.sidebar=true;
    renderWatch();
    return {first,rerender,available,preserved,back,reopened:visible()};
  })()`);
  assert.ok(result.available>100,'test needs a real overflow');
  assert.deepEqual({...result,available:0},{first:true,rerender:true,available:0,preserved:42,back:true,reopened:true});
  console.log('PASS active watch group visible on select/reopen and manual scroll retained on redraw');
}).catch(e=>{console.error(e);process.exitCode=1;});
