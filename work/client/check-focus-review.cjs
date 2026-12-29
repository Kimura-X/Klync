// Keep navigation cues independent of native WebView focus restoration.
'use strict';
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const read=file=>require('node:fs').readFileSync(__dirname+'/ui/'+file,'utf8');
for(const page of ['index.html','menubar.html']){
  const {window:w}=new JSDOM(read(page),{runScripts:'outside-only',pretendToBeVisual:true});
  const d=w.document,root=d.documentElement;
  assert.equal(d.querySelectorAll('script[src="focus.js"]').length,1,page);
  w.eval(read('focus.js'));
  const button=d.querySelector('button:not([disabled])');
  const keyboard=()=>root.classList.contains('keyboard-nav');
  const key=(key,isComposing=false)=>button.dispatchEvent(new w.KeyboardEvent('keydown',{key,isComposing,bubbles:true}));
  button.focus();
  assert(!keyboard());
  for(const k of ['Shift','Meta','Control','Escape','a'])key(k);
  key('Enter',true);
  assert(!keyboard(),'modifiers, dismissal and IME do not request a ring');
  for(const k of ['Tab','ArrowRight','Enter',' ']){
    key(k);
    button.dispatchEvent(new w.MouseEvent('mousemove',{bubbles:true}));
    assert(keyboard(),'moving the mouse does not hide keyboard navigation');
    button.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      assert(!keyboard(),'clear before a button can open a new panel');
    },{once:true});
    button.dispatchEvent(new w.MouseEvent('pointerdown',{bubbles:true}));
    assert(!keyboard());
    assert.equal(d.activeElement,button);
  }
  key('Tab');
  w.dispatchEvent(new w.Event('blur'));
  assert(!keyboard(),'a reopened window starts without a stale ring');
  key('Tab');
  button.dispatchEvent(new w.MouseEvent('mousedown',{bubbles:true}));
  assert(!keyboard());
  w.close();
}
console.log('PASS pointer, initial focus, keyboard navigation, IME and window re-entry on both pages');
