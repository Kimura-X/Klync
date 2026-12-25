// Exercise the native click, click, dblclick sequence with the bundled engine.
'use strict';
const assert=require('node:assert/strict');
const {read,w,d,$,evaluate:run,errors}=require('./review-test-dom.cjs');
run(read('../market/vendor/klinecharts.min.js'));
for(const file of ['watch-groups','features','app'])run(read('ui/'+file+'.js').replace(/\bstartWorkspace\(\);\s*$/,''));
run(`workspace=structuredClone(defaults);loadWatchGroups();ensureTabs();
  view={source:'okx',symbol:'ETH/USDT',zone:'UTC'};
  chart=klinecharts.init($('chart'),{locale:'zh-CN',timezone:'UTC'});
  installControls();toolsReady=true;syncSingleChartTools();syncDrawingButtons();`);

const menu=$('flyout');
const mouse=(btn,type,detail,button=0)=>btn.dispatchEvent(new w.MouseEvent(type,{detail,button,bubbles:true,cancelable:true}));
const secondClick=btn=>{
  mouse(btn,'click',2);
  mouse(btn,'dblclick',2);
};
const groupItems=()=>[...menu.querySelectorAll('[role=menuitemradio]')];
const groups=[...d.querySelectorAll('.rail-group')];
assert.equal(groups.length,4);
$('objects').click();
for(const group of groups){
  const btn=group.querySelector('.rail-btn'),arrow=group.querySelector('.rail-expand');
  const key=group.dataset.group;
  const names=Array.from(run('drawGroups.'+key+'.items'));
  mouse(btn,'click',1);
  assert.equal(run('drawing.name'),names[0],'single click selects immediately');
  assert(menu.hidden);
  const id=run('drawing.id');
  secondClick(btn);
  assert(!menu.hidden&&run('flyoutKey')==='rail:'+key,'double click must open '+key);
  assert.equal(run('drawing.id'),id,'second click must not restart the drawing');
  assert.equal(groupItems().length,names.length);
  assert.equal(arrow.getAttribute('aria-expanded'),'true');
  assert.match(btn.title,/双击/);
  const i=key==='annotate'?0:1;
  groupItems()[i].click();
  assert(menu.hidden&&!$('object-tree').hidden);
  assert.equal(run('drawing.name'),names[i]);
  $('pointer').click();
  btn.click();
  assert.equal(run('drawing.name'),names[i],'keyboard activation uses remembered tool');
  $('pointer').click();
  arrow.click();assert.equal(groupItems().length,names.length);
  arrow.click();assert(menu.hidden);
  mouse(btn,'dblclick',2);
  assert.equal(groupItems().length,names.length,'standalone dblclick also expands');
  d.body.click();
  mouse(btn,'contextmenu',1,2);
  assert(!menu.hidden&&!run('drawing'));
  d.body.click();assert(menu.hidden);
}

// Remembered labels must leave the icon available for the second physical click.
const labels=$('rail-annotate');
for(const name of ['simpleAnnotation','simpleTag']){
  mouse(labels,'dblclick',2);
  groupItems()[run("drawGroups.annotate.items.indexOf('"+name+"')")].click();
  assert($('panel').open,'explicit menu selection opens the normal text editor');
  $('close-panel').click();
  mouse(labels,'click',1);
  assert(!$('panel').open&&menu.querySelector('input'),'label entry must not block the rail');
  secondClick(labels);
  assert.equal(groupItems().length,3);
  assert.equal(menu.getAttribute('role'),'menu');
  d.body.click();
  labels.click();
  menu.querySelector('input').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert(menu.hidden&&d.activeElement===labels&&!$('object-tree').hidden);
  mouse(labels,'click',1);
  const input=menu.querySelector('input');
  input.value='测试';
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));
  assert(!menu.hidden&&!run('drawing'),'IME confirmation must not place a label');
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  assert(menu.hidden&&run('drawing.name')===name);
  $('pointer').click();
}
run('resetTools()');
mouse($('trend'),'dblclick',2);
assert(menu.hidden&&!run('drawing'),'disabled tools remain inactive');
assert.equal(run('drawingList().length'),0);
assert.deepEqual(errors,[]);
w.close();
console.log('PASS drawing rail single click, double click, all four groups, arrows, right click, labels and disabled state');
