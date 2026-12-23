'use strict';
const assert=require('node:assert/strict');

module.exports=function verifyGroupMenu({w,run}){
  const doc=w.document, one=selector=>doc.querySelector(selector);
  const pill=label=>Array.from(doc.querySelectorAll('.group-pill')).find(b=>b.textContent.startsWith(label));
  const item=label=>Array.from(doc.querySelectorAll('#ctx-menu button,#panel-body button'))
    .find(b=>!b.closest('[hidden],dialog:not([open])') && b.textContent.startsWith(label));
  function rightClick(target){
    assert.ok(target,'group target rendered');
    const event=new w.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true,clientX:790,clientY:118});
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }
  function open(target){
    assert.ok(rightClick(target),'suppress native Reload / AutoFill on watch groups');
    assert.equal(one('#ctx-menu').hidden,false);
  }
  const state=()=>run('JSON.stringify([workspace.activeGroup,workspace.watchGroups,workspace.collapsedGroups,workspace.watch,workspace.positions])');
  assert.equal(run('workspace.activeGroup'),'all');
  const before=state();
  run(`workspace.watchGroups.splice(1,0,{id:'test-group',name:'今日二买',members:[assetKey(workspace.watch[0])]});
       workspace.collapsedGroups['test-group']=true;renderWatch()`);
  const withGroup=state();
  open(pill('今日二买'));
  item('删除分组').click();
  assert.match(one('#panel-body').textContent,/今日二买/);
  assert.match(one('#panel-body').textContent,/保留/);
  item('取消').click();
  assert.equal(state(),withGroup,'cancel leaves selection and membership untouched');

  open(pill('今日二买'));
  item('管理分组').click();
  assert.equal(one('#panel-body .panel-nav [aria-pressed=true]').dataset.id,'test-group');
  run('closePanel()');
  open(one('.watch-section-head[data-group-id="test-group"] .watch-sec-name'));
  item('删除分组').click();item('确认删除').click();
  assert.equal(state(),before,'remove only the clicked section and its collapse flag');
  one('#notice button').click();
  assert.equal(state(),withGroup,'undo restores members, order and collapsed state');

  pill('今日二买').click();
  const selected=state();
  open(pill('今日二买'));
  item('删除分组').click();item('确认删除').click();
  assert.equal(state(),before,'removing the selected group returns to all favorites');
  assert.equal(one('#panel').open,false);
  one('#notice button').click();
  assert.equal(state(),selected,'undo reselects the restored group');
  for(const target of [pill('全部'),pill('未分组'),one('.group-pills')]){
    open(target);
    assert.ok(item('管理分组'));
    assert.ok(!item('删除分组'),'virtual filters cannot be deleted');
  }
  assert.equal(state(),selected,'right-click does not select another group');
  open(one('.watch-select b'));
  assert.ok(item('移出自选列表') && !item('删除分组'),'keep asset actions separate');
  run('closeContextMenu()');
  assert.ok(!rightClick(one('#watch-search')),'keep native editing actions in the search field');
  pill('美股').click();
  open(pill('今日二买'));
  item('删除分组').click();item('确认删除').click();
  assert.equal(run('workspace.activeGroup'),'us','keep the selected group when deleting another');
  pill('全部').click();
  assert.equal(state(),before);
  console.log('PASS watch group menus, cancel, delete, undo and virtual filters');
};
