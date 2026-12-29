// Shared by the workbench and the quote window. WebViews can keep
// :focus-visible through showModal(), focus() and dialog focus restoration.
// Track navigation separately from focus itself so Tab order is unchanged.
(()=>{
  const root=document.documentElement;
  const clear=()=>root.classList.toggle('keyboard-nav',false);
  const navigation=new Set(['Tab','ArrowUp','ArrowDown','ArrowLeft','ArrowRight',
    'Home','End','PageUp','PageDown','Enter',' ']);
  window.addEventListener('keydown',event=>{
    if(!event.isComposing&&event.keyCode!==229&&navigation.has(event.key))root.classList.toggle('keyboard-nav',true);
  },true);
  // Run before a press handler opens a new dialog or consumes the event.
  window.addEventListener('pointerdown',clear,true);
  window.addEventListener('mousedown',clear,true);
  window.addEventListener('blur',clear);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
})();
