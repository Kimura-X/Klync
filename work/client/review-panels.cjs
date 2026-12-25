'use strict';
const assert=require('node:assert/strict');

module.exports=function verifyPanels({w,run}){
  const body=w.document.getElementById('panel-body');
  const one=s=>body.querySelector(s);
  const click=text=>{
    let root=body;
    if(text==='删除分组'||text==='重命名分组'){
      one('.group-browser .panel-link[aria-pressed=true]').dispatchEvent(new w.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
      root=w.document.querySelector('#panel #ctx-menu');
    }
    const control=Array.from(root.querySelectorAll('button')).find(b=>b.textContent===text);
    assert.ok(control,'missing button '+text);control.click();
  };
  const search=query=>{
    const field=one('input[type=search]');
    field.value=query;field.dispatchEvent(new w.Event('input',{bubbles:true}));
  };
  const state=()=>run('JSON.stringify([workspace.watch,workspace.watchGroups,workspace.activeGroup,workspace.positions,workspace.hubPins,workspace.alerts,workspace.drawings])');
  const original=state(), oldPins=run('workspace.hubPins'), oldPositions=run('workspace.positions');
  run(`workspace.watchGroups.splice(1,0,{id:'study',name:'复盘',members:['alpaca:AAPL','binance:ETH/USDT']});
       workspace.positions={...workspace.positions,'alpaca:AAPL':{qty:5,cost:15}};
       workspace.hubPins=['alpaca:AAPL','binance:BTC/USDT'];workspace.activeGroup='study';
       renderWatch();groupEditor('study')`);
  const before=state();
  search('btc');
  assert.equal(body.querySelectorAll('[data-member]').length,1);
  one('.member-all').click();
  assert.ok(run("findWatchGroup('study').members.includes('binance:BTC/USDT')"));
  one('.member-all').click();
  assert.equal(state(),before,'select all is scoped to the search results');
  search('未匹配');assert.ok(one('.member-all').disabled);
  click('删除分组');
  const check=one('input[type=checkbox]');
  assert.equal(check.checked,false);
  check.click();
  assert.match(body.textContent,/其他分组/);
  assert.match(body.textContent,/持仓/);
  click('取消');
  assert.equal(state(),before);
  assert.equal(one('input[type=search]').value,'未匹配');
  click('删除分组');
  assert.equal(one('input[type=checkbox]').checked,false);
  one('input[type=checkbox]').click();click('确认删除');
  assert.equal(run("findWatchGroup('study')"),undefined);
  assert.equal(run('workspace.activeGroup'),'all');
  assert.ok(run(`!workspace.watch.some(a=>['alpaca:AAPL','binance:ETH/USDT'].includes(assetKey(a))) &&
    !workspace.watchGroups.some(g=>g.members.some(key=>['alpaca:AAPL','binance:ETH/USDT'].includes(key)))`));
  assert.equal(run('workspace.positions["alpaca:AAPL"].qty'),5);
  assert.equal(run('workspace.hubPins.join()'),'binance:BTC/USDT');
  w.document.querySelector('#notice button').click();
  assert.equal(state(),before,'undo restores exact order, memberships and pins');
  run("groupEditor('study')");click('删除分组');
  one('.remove-members input').click();
  const keep=one('[data-remove-key="alpaca:AAPL"] input');
  assert.ok(keep?.checked,'allow keeping specific members');
  keep.click();
  one('[data-remove-key="binance:ETH/USDT"] input').click();
  assert.ok(one('.confirm-remove').disabled);
  one('[data-remove-key="binance:ETH/USDT"] input').click();click('确认删除');
  assert.ok(run(`workspace.watch.some(a=>assetKey(a)==='alpaca:AAPL') &&
    findWatchGroup('us').members.includes('alpaca:AAPL') &&
    !workspace.watch.some(a=>assetKey(a)==='binance:ETH/USDT')`));
  w.document.querySelector('#notice button').click();
  assert.equal(state(),before,'undo selective removal');

  run("workspace.watchGroups.push({id:'tray',name:'浮窗测试',members:[]});confirmWatchGroupRemoval(findWatchGroup('study'))");
  one('.remove-members input').click();
  run("assignGroupFromMenuBar({key:'alpaca:AAPL',fromGroupId:'all',targetGroupId:'tray'})");
  const fromTray=state();
  click('确认删除');
  assert.equal(state(),fromTray,'first confirmation must keep a new tray membership');
  assert.match(one('[role=status]').textContent,/重新确认/);
  assert.match(one('[data-remove-key="alpaca:AAPL"]').textContent,/浮窗测试/);
  click('取消');
  assert.equal(state(),fromTray,'cancelling preserves the new tray membership');
  run('workspace.watchGroups.pop()');

  run(`workspace.watchGroups.push({id:'other1',name:'甲组',members:['binance:ETH/USDT']},
      {id:'other2',name:'乙组',members:[]});confirmWatchGroupRemoval(findWatchGroup('study'))`);
  one('.remove-members input').click();
  const changeScope=()=>{
    const current=state();
    click('确认删除');
    assert.equal(state(),current,'cross-group changes require a second confirmation');
    assert.match(one('[role=status]').textContent,/重新确认/);
    assert.ok(one('.remove-members input').checked);
  };
  run("findWatchGroup('other1').members=['alpaca:AAPL']");
  changeScope(); // Same count, different member
  assert.match(one('[data-remove-key="alpaca:AAPL"]').textContent,/甲组/);
  run("findWatchGroup('other1').members=[];findWatchGroup('other2').members=['alpaca:AAPL']");
  changeScope(); // Same count and member, different group
  assert.match(one('[data-remove-key="alpaca:AAPL"]').textContent,/乙组/);
  one('[data-remove-key="binance:ETH/USDT"] input').click();
  run("findWatchGroup('other2').members.push('binance:ETH/USDT')");
  const changed=state();
  click('确认删除');
  assert.ok(!run("findWatchGroup('study')"),'unselected member changes do not broaden removal');
  assert.equal(run("findWatchGroup('other2').members.join()"),'binance:ETH/USDT');
  run("workspace.watch.push({source:'binance',symbol:'LATER/USDT'})");
  w.document.querySelector('#notice button').click();
  assert.equal(run("workspace.watch.pop().symbol"),'LATER/USDT');
  assert.equal(state(),changed,'undo retains the latest cross-group order and later additions');
  run('workspace.watchGroups.splice(-2)');
  assert.equal(state(),before);
  run("workspace.watchGroups.splice(1,1);workspace.activeGroup='all';renderWatch()");
  const workspace=run('workspace');
  workspace.positions=oldPositions;
  if(oldPins===undefined)delete workspace.hubPins;else workspace.hubPins=oldPins;
  assert.equal(state(),original);
  const groups=workspace.watchGroups;
  workspace.watchGroups=[];
  run('groupEditor()');click('新建分组');click('取消');
  assert.ok(one('.panel-create'),'cancel the very first group without losing the browser');
  workspace.watchGroups=[{id:'empty',name:'空组',members:[]}];
  run("groupEditor('empty')");click('删除分组');
  assert.equal(one('input[type=checkbox]'),null,'nothing to remove in an empty group');
  click('取消');click('重命名分组');
  one('input').value='未分组';click('保存名称');
  assert.equal(workspace.watchGroups[0].name,'空组');
  assert.ok(one('[role=status]').textContent);
  workspace.watchGroups=groups;
  run('saveWorkspace();renderWatch();scheduleMenuBarSync(true)');

  run('showIndicators()');
  assert.equal(body.querySelectorAll('.ind-row').length,run('klinecharts.getSupportedIndicators().length'));
  assert.ok(one('.ind-row input').checked,'show existing indicators first when opening the browser');
  one('.panel-nav [data-id="enabled"]').click();
  const name=run('Object.keys(workspace.indicators)[0]');
  search(name);
  const active=()=>one('[data-indicator="'+name+'"]');
  assert.ok(active());
  const prior=run('JSON.stringify(workspace.indicators)');
  active().querySelector('.ind-edit').click();
  one('input[type=checkbox]').click();click('取消');
  assert.equal(run('JSON.stringify(workspace.indicators)'),prior,'editing visibility must not leak on cancel');
  assert.equal(one('input[type=search]').value,name);
  assert.equal(one('.panel-nav [aria-pressed=true]').dataset.id,'enabled');
  active().querySelector('.ind-edit').click();
  one('input[type=checkbox]').click();
  const params=one('input:not([type=checkbox])');
  params.value='0, -1';click('应用');
  assert.ok(one('[role=alert]').textContent);
  assert.equal(run('JSON.stringify(workspace.indicators)'),prior,'invalid parameters do not change the chart');
  click('恢复默认参数');click('取消');
  assert.equal(run('JSON.stringify(workspace.indicators)'),prior,'reset can also be cancelled');
  search('没有这样的指标');
  assert.ok(one('.empty'));
  run('closePanel();layers()');
  const tree=w.document.getElementById('object-tree');
  const filter=tree.querySelector('input[type=search]');
  filter.value=name;filter.dispatchEvent(new w.Event('input',{bubbles:true}));
  tree.querySelector('.ind-layer-param').click();click('取消');
  assert(!tree.hidden&&!w.document.getElementById('panel').open);
  assert.equal(tree.querySelector('input[type=search]').value,name,'keep the object filter after editing parameters');
  run('closeObjectTree()');
  run('openWatchSearch()');search('AAPL');
  assert.equal(one('.search-row .search-item-sym').textContent,'AAPL');
  assert(one('.search-row .search-item-star.is-fav'));
  run('settingsPanel()');
  assert.ok(one('.panel-nav [data-id=chart][aria-pressed=true]'));
  run('openShortcutsPanel()');search('价格刻度');
  assert.equal(body.querySelectorAll('.kbd-row:not([hidden])').length,1);
  run('closePanel()');
  console.log('PASS group bulk selection, cross-group removal and undo, indicator drafts, settings and shortcut search');
};
