// Give jsdom a narrow strip with fixed-width pills. Rebuild the real picker.
const assert=require('node:assert/strict');
const {read,w,d,evaluate:run}=require('./review-test-dom.cjs');
try{
  for(const name of ['watch-groups','features','app'])
    run(read('ui/'+name+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
  run("workspace=structuredClone(defaults); workspace.sidebar=true; workspace.watch=[];"+
      "workspace.watchGroups=Array.from({length:9},(_,i)=>({id:'g'+i,name:'复查分组'+i,members:[]}));");
  const rect=w.HTMLElement.prototype.getBoundingClientRect;
  w.HTMLElement.prototype.getBoundingClientRect=function(){
    if(this.matches('.group-pills'))return {left:20,right:220,width:200};
    if(!this.matches('.group-pill'))return rect.call(this);
    const left=20+[...this.parentElement.children].indexOf(this)*80-this.parentElement.scrollLeft;
    return {left,right:left+80,width:80};
  };
  const strip=()=>d.querySelector('#watch-filter .group-pills');
  const visible=()=>{
    const box=strip().querySelector('[aria-pressed=true]').getBoundingClientRect();
    assert.ok(box.left>=20 && box.right<=220,'selected group should be visible without moving the rest of the page');
  };
  run("workspace.activeGroup='g8';renderGroupPicker()");
  visible();
  strip().scrollLeft=42;
  run('renderGroupPicker()');
  assert.equal(strip().scrollLeft,42,'redraw keeps manual position');
  run("workspace.activeGroup='all';renderGroupPicker()");
  visible();
  run("workspace.sidebar=false;workspace.activeGroup='g8';renderGroupPicker();workspace.sidebar=true;renderGroupPicker()");
  visible();
  console.log('PASS group selection, redraw, manual scrolling and re-opening');
}finally{w.close();}
