/* Run node check-ai-review.cjs. Exercise production handlers offline with an in-memory workspace. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync(__dirname + '/ui/' + name + '.js', 'utf8');
const noop = () => {};
const apple = {source: 'alpaca', symbol: 'AAPL'};
const msft = {source: 'alpaca', symbol: 'MSFT'};
const key = a => a.source + ':' + a.symbol;
const ws = {
  watch: [apple], watchGroups: [{id: 'us', name: '美股', members: [key(apple)]}],
  drawings: {[key(apple)]: [{id: 'ai_ov_saved', byAI: true}, {id: 'old'}]},
  appearance: {}, positions: {[key(apple)]: {qty: 10, cost: 65}, [key(msft)]: {qty: 3, cost: 45}},
  indicators: {}, indicatorPrefs: {},
};
const pending = {}, submissions = [], requests = [];
const view = {...apple, period: '1h'};
const quotes = new Map([[key(apple), {price: 100}], [key(msft), {price: 200}]]);
const env = vm.createContext({
  window: {getCachedBars: (src, sym, period) => {requests.push(period); return null;}},
  document: {readyState: 'loading', addEventListener: noop},
  structuredClone, crypto: require('node:crypto'), assetKey: key, assetDisplayName: a => a.symbol,
  workspace: ws, view, quoteBook: quotes, markets: {alpaca: {}}, toolsReady: false,
  notify: noop, saveWorkspace: noop, renderWatch: noop, refreshWatchQuotes: noop,
  scheduleMenuBarSync: noop, syncToolBadges: noop, currentKey: () => key(view),
  unavailableSourceMessage: asset => '已停用 ' + asset.source,
  calcPositionMetrics: asset => ({...ws.positions[key(asset)], totalPnl: null, totalPct: null}),
  backendCall: async payload => {
    if (payload.op === 'ai_pack_context') return new Promise(resolve => {
      pending[payload.symbol] = () => resolve({
        source: payload.source, symbol: payload.symbol, period: payload.period,
        price: payload.quote.price, packedAt: Date.now(), markdown: payload.symbol,
      });
    });
    if (payload.op === 'ai_start_task') {
      submissions.push(payload);
      return {taskId: 'fixture-' + submissions.length};
    }
    throw Error('Unexpected operation ' + payload.op);
  },
});
const run = script => vm.runInContext(script, env);
const features = read('features');
run(read('watch-groups'));
run(features.slice(features.indexOf('const aiActionUndoMap')));
run(read('ai-panel'));
run('aiOpen = true; renderAIDrawer = ensureAIPlugin = pollAITaskLoop = () => {};');

async function testContext() {
  const first = env.switchAIContextTarget(apple);
  const next = env.switchAIContextTarget(msft);
  pending.MSFT(); await next;
  pending.AAPL(); await first;
  assert.equal(run('aiPacked.symbol'), 'MSFT');
  assert.equal(run('aiContextTarget.symbol'), 'MSFT');
  const back = env.switchAIContextTarget(apple);
  pending.AAPL(); await back;
  view.period = '15m';
  quotes.set(key(apple), {price: 115});
  await env.sendAIQuestion('latest');
  assert.equal(submissions[0].context.period, '15m');
  assert.equal(submissions[0].context.quote.price, 115);
  assert.equal(submissions[0].packed, null);
  assert.equal(requests.at(-1), '15m');
  assert.equal(submissions[0].context.position, null);
  assert.equal(submissions[0].context.portfolio.length, 0);
  assert.equal(env.buildContextPayload(apple, 'current').position.qty, 10);
  run("aiActiveTaskId = null; aiPositionScope = 'all'");
  await env.sendAIQuestion('portfolio');
  assert.equal(submissions[1].context.portfolio.length, 2); // MSFT isn't a favorite
  assert.equal(run('aiPositionScope'), 'none');
  run("aiMessages.at(-1).status = 'done'; aiMessages.at(-1).text = 'cost example'; aiActiveTaskId = null");
  ws.appearance.privacyMode = true;
  assert.equal(env.buildContextPayload(apple, 'all').position, null);
  assert.equal(env.buildContextPayload(apple, 'all').portfolio.length, 0);
  await env.sendAIQuestion('latest');
  assert.ok(!submissions[2].history.some(m => m.content === 'cost example'));
  assert.equal(submissions[2].packed, null);
  run('aiActiveTaskId = null');
  delete env.markets.alpaca;
  await env.sendAIQuestion('inactive source');
  assert.equal(submissions.length, 3);
  env.markets.alpaca = {};
}

function testUndo() {
  const execute = env.window.executeKlyncAIAction;
  const undo = env.window.undoKlyncAIAction;
  const move = {type: 'manage_watchlist', op: 'move', items: [apple], group: '重点'};
  assert.ok(execute({...move, id: 'first'}).canUndo);
  ws.watch.push(msft); ws.watchGroups[0].members.push(key(msft));
  assert.equal(undo('first'), true);
  assert.equal(ws.watch.length, 2);
  assert.equal(ws.watchGroups.length, 1);
  assert.equal(ws.watchGroups[0].members.join(','), 'alpaca:AAPL,alpaca:MSFT');
  assert.ok(execute({...move, id: 'next'}).canUndo);
  ws.watchGroups[1].members.push(key(msft));
  assert.equal(undo('next'), true);
  assert.equal(ws.watchGroups[1].members.join(','), 'alpaca:MSFT');
  assert.ok(execute({...move, id: 'changed'}).canUndo);
  ws.watchGroups[0].members.push(key(apple));
  assert.equal(undo('changed'), false);
  assert.ok(ws.watchGroups[0].members.includes(key(apple)));
  assert.ok(execute({type: 'clear_ai_drawings', ...apple, id: 'clear'}).canUndo);
  ws.drawings[key(apple)].push({id: 'manual'});
  assert.equal(undo('clear'), true);
  assert.equal(ws.drawings[key(apple)].map(x => x.id).join(','), 'ai_ov_saved,old,manual');
  const removed = {source: 'unavailable', symbol: 'TEST'};
  for (const type of ['manage_watchlist', 'open_charts', 'create_alert', 'draw_overlay']) {
    const result = execute({type, ...removed, items: [apple, removed]});
    assert.equal(result.ok, false);
    assert.match(result.error, /已停用/);
  }
}

async function testConfigForm() {
  const presets = {
    deepseek: {protocol: 'openai_compat', requiresKey: true, baseUrl: 'https://old.invalid/v1', fastModel: 'old'},
    ollama: {protocol: 'openai_compat', requiresKey: false, baseUrl: 'http://127.0.0.1:11434/v1', fastModel: 'local'},
  };
  const calls = [], fields = {}, buttons = {};
  const element = () => ({isConnected: true, value: '', append: noop, replaceChildren: noop, setAttribute: noop});
  Object.assign(env, {URL, element, sectionTitle: noop, actions: noop, row: (_, label, node) => {fields[label] = node;},
    button: (label, fn) => {buttons[label] = fn; return element();},
    backendCall: async p => {calls.push(p); return {model: 'local', reply: 'OK'};},
    saved: {provider: 'deepseek', ...presets.deepseek, presets, hasApiKey: false},
  });
  run(features.slice(features.indexOf('function dropdown('), features.indexOf('function checkbox(')));
  run('aiOpen = false; aiPlugin = {config: saved}');
  await env.renderAIConfigTab(element());
  const provider = fields['服务商预设'], input = fields['API Key'];
  input.value = 'unsaved-placeholder';
  provider.value = 'ollama'; provider.onchange();
  assert.equal(input.value, '');
  assert.match(input.placeholder, /无需/);
  await buttons['测试连接']();
  assert.equal(calls[0].provider, 'ollama');
  assert.equal(calls[0].apiKey, '');
  assert.equal(calls[0].fastModel, 'local');
  input.value = 'temporary-placeholder';
  fields['Base URL'].value = 'https://another.invalid/v1';
  fields['Base URL'].oninput();
  assert.equal(input.value, '');
  assert.equal(calls.length, 1);
}

testContext().then(testUndo).then(testConfigForm).then(() => console.log('AI context, privacy, undo, source and config checks passed'))
  .catch(error => {console.error(error); process.exitCode = 1;});
