'use strict';
const assert=require('node:assert/strict');
const read=name=>require('node:fs').readFileSync(__dirname+'/../../docs/themes/'+name+'.klync-theme.json','utf8');
require('./ui/theme-engine.js');
const T=globalThis.KlyncThemes;
const ink=T.parse(read('InkGold')),ice=T.parse(read('Glacier'));
for(const x of [ink,ice])assert.deepEqual(T.parse(T.exportText(x)),x);
for(const bad of [null,[],{},...[
  {name:' '},{name:'a'.repeat(33)},{name:'<svg>'},{name:'https://localhost'},{schemaVersion:3},
  {colors:{ma:'red'}},{colors:{axis:'#123'}},{colors:{a:'#777777'}},{base:'constructor'},{name:2},
  {appearance:{radius:-1}},{appearance:{radius:17}},{appearance:{radius:1.1}},{appearance:{density:[]}},
  {components:{icons:'url()'}},{animation:{transition:'script'}},{animation:null},{workspace:{}},{style:'__proto__'}
].map(x=>({...ink,...x})),{...ice,style:'classic'},{...ice,colors:{axis:'#239988'}}]){
  assert.throws(()=>T.parse(JSON.stringify(bad)));
}
for(const text of ['{"__proto__":{}}','{"constructor":{}}',read('Glacier').replace('"name"', '"name":"x","name"'),
                   ' '.repeat(16384)+read('Glacier'),'{','["x"]',read('Glacier').replace('"panel"', '"prototype"')])assert.throws(()=>T.parse(text));
const compile=require('../../scripts/build-theme-catalog.cjs');
const packaged=require('node:fs').readFileSync(__dirname+'/theme-catalog.json','utf8');
assert.equal(compile(__dirname+'/../../docs/themes'),packaged);
assert.deepEqual(T.catalog(packaged).map(e=>e.id),['glacier','ink-gold']);
const catalog=JSON.stringify([['glacier',read('Glacier')],['ink-gold',read('InkGold')]]);
assert.deepEqual(T.catalog(catalog).map(entry=>entry.theme),[ice,ink]);
for(const bad of ['{}','[null]',JSON.stringify(new Array(65).fill(['item',read('Glacier')])),
                   JSON.stringify([['../file',read('Glacier')]]),JSON.stringify([['x',read('Glacier'),'extra']]),
                   JSON.stringify([['x',read('Glacier')],['x',read('InkGold')]]),
                   JSON.stringify([['x',JSON.stringify({...ink,components:{toolbar:'<script>'}})]])]){
  assert.throws(()=>T.catalog(bad));
}
const custom=T.validate({...ink,components:{toolbar:'compact',popover:'cards',changeBadge:'outline'},
  appearance:{dialogRadius:15,dialogShadow:'raised',dialogSpacing:'compact',dialogBlur:'none',watchDensity:'relaxed'}});
assert.deepEqual(T.parse(T.exportText(custom)),custom);
for(const k of Object.keys(custom.appearance)){
  assert.throws(()=>T.validate({...ink,appearance:{[k]:'url(file://example)'}}));
}
assert.throws(()=>T.validate({...ink,appearance:{dialogRadius:17}}));
assert.throws(()=>T.validate({...ink,components:{changeBadge:{css:'display:none'}}}));
const empty=T.restore(undefined,'nord'), id='t-test', id2='t-test2';
const saved=T.install(empty,ink,id), twice=T.install(saved,ink,id2);
assert.equal(saved.items.length,1);assert.equal(twice.items.length,2);
assert.equal(saved.active.look.base,'nord');
const term=T.apply(saved,id,true),palette=T.apply(T.install(term,ice,id2),id2,false);
assert.equal(palette.active.look.style,'terminal');
assert.deepEqual(palette.active.look.components,ink.components);
assert.deepEqual(palette.active.look.colors,ice.colors);
assert.throws(()=>T.apply(palette,id2,true));
assert.equal(T.undo(palette).active.id,id);
assert.deepEqual(T.restore(JSON.parse(JSON.stringify(palette)),'nord'),palette);
const removed=T.remove(palette,id2);
assert.equal(removed.active.id,null);assert.equal(removed.active.look.base,'black');
const damaged=structuredClone(palette);
damaged.items[1].theme.schemaVersion=99;
assert.equal(T.restore({...damaged,items:[{id,theme:{...ink,name:' '.repeat(16384)+'name'}}]},'black').items.length,0);
const recovered=T.restore(damaged,'nord');
assert.equal(recovered.items.length,1);assert.equal(recovered.active.look.base,'black');
assert.equal(T.restore({items:42,active:{id:'t-missing'}},'light').active.look.base,'light');
assert.equal(T.restore(undefined,'oops').active.look.base,'nord');
assert.deepEqual(Object.keys(T.styles),['classic','minimal','terminal','glass','card']);
for(const style of Object.keys(T.styles))for(const base of ['light','black','dark','nord']){
 const theme=T.parse(JSON.stringify({...ink,style,base}));
 const result=T.resolve(theme);
 assert.equal(result.colors.background,ink.colors.background);
 assert.equal(result.appearance.radius,4);
 assert.equal(result.components.icons,T.styles[style].components.icons);
}
assert(T.resolve({...ink,colors:{text:'#111111',background:'#111111'}}).warnings.some(v=>v.includes('text')));
console.log('PASS theme v1/v2, limits, fields, safe contrast, appearance merge, undo, restart and recovery');
