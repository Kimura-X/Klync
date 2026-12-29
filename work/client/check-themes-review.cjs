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
const entries=T.catalog(packaged);
const featured=['aero-deck','apricot','carbon-signal','day-press','dusk-grid','field-notes'];
assert.deepEqual(entries.map(e=>e.id),[...featured,'glacier','glacier-glass','ink-gold','mist','mist-cards',
  'night-blue','night-terminal','nord-blue','nord-glass','reading','white-cards']);
const layouts=new Set();
for(const id of featured){
  const {theme}=entries.find(entry=>entry.id===id);
  assert.equal(theme.schemaVersion,2);
  const design=T.resolve(theme);
  assert.deepEqual(design.warnings,[],id);
  for(const fg of ['text','muted','accent','rise','fall','ma']){
    for(const bg of ['background','panel'])assert(T.contrast(design.colors[fg],design.colors[bg])>=4.5,id+' '+fg+' on '+bg);
  }
  const style=T.part(theme,'style');
  assert.deepEqual(T.combine(T.part(theme,'palette'),style),theme);
  const {watchlist,popover,toolbar}=T.resolve(T.combine(T.builtin('black'),style)).components;
  layouts.add([watchlist,popover,toolbar].join('/'));
}
assert.equal(layouts.size,featured.length,'each design has a distinct layout with the same palette');
{
  const press=entries.find(e=>e.id==='day-press').theme;
  const green=entries.find(e=>e.id==='carbon-signal').theme;
  for(const look of [T.builtin('black','minimal'),press,T.combine(green,press)]){
    assert.equal(T.resolve(look).components.dividers,'subtle');
    assert.equal(T.resolve(look).components.borders,'subtle');
    assert(!Object.hasOwn(look.components||{},'dividers'),'inherited dividers stay out of stored files');
  }
  for(const dividers of ['none','subtle','regular','strong']){
    const file={...press,components:{...press.components,dividers}};
    const style=T.parse(T.exportText(T.part(file,'style')));
    const active=T.chooseStyle(T.install(T.restore(null,'black'),style,'s-lines'),'s-lines');
    const restored=T.restore(JSON.parse(JSON.stringify(active)),'black');
    assert.equal(T.resolve(restored.active.look).components.dividers,dividers);
    assert.equal(T.resolve(restored.active.look).components.borders,dividers,'old combined setting');
    assert.equal(T.resolve(T.combine(green,style)).components.dividers,dividers);
    assert.deepEqual(T.parse(T.exportText(file)),file);
    assert.deepEqual(T.part(file,'palette'),T.part(press,'palette'));
  }
  for(const dividers of [null,0,'solid','var(--bg)',{},['none']]){
    assert.throws(()=>T.validate({...press,components:{dividers}}),/components.dividers/);
  }
  const components={borders:'strong',borderColor:'#3c71ff',borderOpacity:0,dividers:'subtle',dividerColor:'#fe9800',dividerOpacity:100};
  const look=T.validate({...press,components});
  assert.equal(look.components.borderColor,'#3C71FF');
  const style=T.parse(T.exportText(T.part(look,'style')));
  assert.deepEqual(T.combine(green,style).components,look.components);
  assert.deepEqual(T.part(look,'palette'),T.part(press,'palette'));
  const saved=T.chooseStyle(T.install(T.restore(null,'light'),style,'s-test'),'s-test');
  assert.deepEqual(T.restore(JSON.parse(JSON.stringify(saved)),'light').active.look.components,look.components);
  assert.equal(T.resolve({...ink,components:{borders:'auto',dividers:'none'}}).components.borders,undefined);
  const independent=T.resolve({...press,components:{borderOpacity:68,dividers:'none'}});
  assert.equal(independent.strokes.borders.opacity,68);
  assert.equal(independent.strokes.dividers.opacity,0);
  assert.equal(T.resolve({...ink,components:{dividers:'strong',dividerColor:'#AACCEE'}}).components.borders,undefined);
  assert.equal(T.resolve({...press,components:{borders:'none'}}).components.dividers,'subtle');
  for(const key of ['borderColor','dividerColor','borderOpacity','dividerOpacity','borders']){
    const bad=key.endsWith('Opacity')?[-1,101,1.1,'12',null,false,{}]:['#123','#AABBCC00','url(x)','var(--ink)',{},null,3];
    for(const value of bad)assert.throws(()=>T.validateFile({...style,components:{[key]:value}}),new RegExp('components.'+key));
  }
}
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
assert.equal(removed.active.look.style,'terminal');
for(const [key,base,style] of [['night-terminal','black','minimal'],['nord-glass','black','minimal'],['white-cards','light','classic']]){
  const demo=entries.find(e=>e.id===key).theme;
  const installed=T.install(empty,demo,id,false,'gallery');
  const deleted=T.remove(T.apply(installed,id,true),id);
  assert.deepEqual(deleted.active.look,T.builtin(base,style));
  assert.deepEqual(T.restore(deleted,base),deleted);
  assert.throws(()=>T.remove(deleted,base));
}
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
for(const background of ['#FFAA00','#080A14','#777777'])for(const panel of ['#FEFCDD','#142038','#757575']){
  const draft={...T.builtin('black'),colors:{background,panel}};
  const design=T.resolve(draft);
  assert.equal(design.colors.background,background);
  assert.equal(design.colors.panel,panel);
  assert.deepEqual(draft.colors,{background,panel});
  for(const [fg,bg] of [[design.colors,background],[design.panelInk,panel]]){
    assert(T.contrast(fg.text,bg)>=4.5);
    assert(T.contrast(fg.muted,bg)>=3);
    assert(T.contrast(fg.accent,bg)>=3);
  }
  assert.deepEqual(design.panelInk,T.resolve({...draft,colors:{panel}}).panelInk);
  const canvas=T.resolve({...draft,colors:{background}}).colors;
  for(const key of T.colorKeys)if(key!=='panel')assert.equal(design.colors[key],canvas[key]);
}
console.log('PASS theme v1/v2, limits, fields, safe contrast, appearance merge, undo, restart and recovery');

// Standalone designs share the v2 value allowlists but none of each other's fields.
const {mist,reading}=Object.fromEntries(T.catalog(packaged).map(x=>[x.id,x.theme]));
assert.equal(reading.kind,'style');
assert.equal(mist.kind,'palette');
for(const file of [mist,reading])assert.deepEqual(T.parse(T.exportText(file)),file);
for(const bad of [
  {...reading,colors:{}},{...reading,base:'light'},{...reading,style:'third-party'},
  {...reading,appearance:{radius:17}},{...reading,animation:{transition:'url()'}},
  {...reading,components:{panel:'<script>'}},{...reading,kind:'theme'},{...reading,schemaVersion:2},
  {...mist,style:'classic'},{...mist,appearance:{}},{...mist,components:{}},{...mist,animation:{}},
  {...mist,colors:{axis:'url()'}},{...mist,workspace:{}},{...mist,kind:'style'}
]){
  assert.throws(()=>T.parse(JSON.stringify(bad)));
  assert.throws(()=>T.exportText(bad));
}
assert.throws(()=>T.parse(T.exportText(mist).replace('"kind"', '"k\\u0069nd":"style","kind"')));
const combo=T.combine(mist,reading);
assert.deepEqual(T.part(combo,'palette'),mist);
assert.deepEqual(T.part(combo,'style'),{...reading,name:mist.name});
assert.deepEqual(T.combine(T.part(ink,'palette'),T.part(ink,'style')),ink);
assert.throws(()=>T.part(ice,'style'));
const sid='s-reading',pid='t-mist';
const library=T.install(T.install(twice,reading,sid),mist,pid);
assert.throws(()=>T.install(library,reading,id,true));
assert.throws(()=>T.install(library,mist,id,true));
assert.throws(()=>T.apply(library,pid,true));
assert.throws(()=>T.chooseStyle(library,pid));
const paired=T.chooseStyle(T.apply(library,pid),sid);
assert.deepEqual(paired.active.look,combo);
assert.deepEqual(T.apply(T.chooseStyle(library,sid),pid).active,paired.active);
assert.deepEqual(T.restore(JSON.parse(JSON.stringify(paired)),'light'),paired);
// The local preference follows the saved colors, never a shared file or a style.
{
  const colors=Object.fromEntries(T.colorKeys.map(k=>[k,'#777777']));
  const file={...combo,colors};
  assert.throws(()=>T.validateFile({...file,autoContrast:false}));
  const original=T.resolve(file,{autoContrast:false});
  assert.deepEqual(original.colors,colors);
  assert.equal(original.panelInk.text,colors.text);
  assert.equal(original.panelInk.muted,colors.muted);
  assert.equal(original.panelInk.accent,colors.accent);
  assert(original.warnings.some(s=>s.includes('对比度不足')&&s.includes('text')));
  assert(!original.warnings.some(s=>s.includes('已提高')));
  for(const option of [undefined,true,'false',null,0]){
    assert.notEqual(T.resolve(file,{autoContrast:option}).colors.text,colors.text);
  }
  const off=T.install(paired,file,'t-exact',false,'local',false);
  for(const full of [false,true]){
    const selected=T.apply(off,'t-exact',full);
    assert.equal(selected.active.autoContrast,false);
    const marked=T.markSubmitted(selected,'t-exact',true);
    assert.deepEqual(T.restore(JSON.parse(JSON.stringify(marked)),'light'),marked);
    assert.equal(marked.items.at(-1).autoContrast,false);
    const edited=T.install(marked,file,'t-exact',true,'local',true);
    assert.equal(T.appliedKey(edited,'palette'),'snapshot');
    assert.equal(T.chooseStyle(edited,'terminal').active.autoContrast,false);
    const enabled=T.apply(edited,'t-exact',full);
    assert.notEqual(enabled.active.autoContrast,false);
    assert.deepEqual(T.undo(enabled).active,selected.active);
    assert.notEqual(T.remove(selected,'t-exact').active.autoContrast,false);
  }
}
for(const key of Object.keys(T.styles)){
  const mixed=T.chooseStyle(paired,key);
  assert.equal(mixed.active.styleId,null);
  assert.deepEqual(mixed.active.look.colors,mist.colors);
  assert.deepEqual(T.undo(mixed).active,paired.active);
}
for(const base of Object.keys(T.bases)){
  const mixed=T.choosePalette(paired,null,T.builtin(base));
  assert.equal(mixed.active.styleId,sid);
  assert.deepEqual(mixed.active.look.components,reading.components);
  assert.deepEqual(T.undo(mixed).active,paired.active);
}
const edited=T.install(paired,{...reading,animation:{transition:'none'}},sid,true);
assert.equal(T.appliedKey(edited,'style'),'snapshot');
assert.equal(T.appliedKey(T.chooseStyle(edited,sid),'style'),sid);
assert.equal(T.appliedKey(T.install(paired,{...mist,base:'black'},pid,true),'palette'),'snapshot');
const withoutStyle=T.remove(paired,sid),withoutPalette=T.remove(paired,pid);
assert.equal(withoutStyle.active.look.style,'classic');
assert.equal(withoutStyle.active.id,pid);
assert.deepEqual(withoutStyle.active.look.colors,mist.colors);
assert.equal(withoutPalette.active.styleId,sid);
assert.deepEqual(withoutPalette.active.look.components,reading.components);
assert.equal(withoutPalette.active.look.base,'light');
assert.equal(withoutPalette.previous,null);
assert.deepEqual(T.restore({...paired,styleItems:[{id:sid,theme:{...reading,colors:{}}}]},'light').active,withoutStyle.active);
assert.deepEqual(T.restore({...paired,items:[{id:pid,theme:{...mist,style:'glass'}}]},'light').active,withoutPalette.active);
const legacy=T.restore({items:saved.items,active:{id,look:ink}},'black');
assert.deepEqual(legacy.active.look,ink);
assert.equal(legacy.styleItems.length,0);
assert.throws(()=>T.chooseStyle(legacy,'invalid'));
console.log('PASS standalone styles, palettes, strict separation, combinations, undo, removal, migration and recovery');

const brief=T.designBrief();
assert.equal(brief,require('node:fs').readFileSync(__dirname+'/../../docs/themes/klync-theme-designer/SKILL.md','utf8'));
assert.equal(T.parse(brief.split('```json\n')[1].split('\n```')[0]).style,'minimal');
const origin=T.install(empty,reading,sid,false,'gallery');
assert.deepEqual(T.restore(JSON.parse(JSON.stringify(origin)),'nord'),origin);
assert.throws(()=>T.markSubmitted(origin,sid,true));
const flagged=T.markSubmitted(library,sid,true);
assert.deepEqual(T.restore(JSON.parse(JSON.stringify(flagged)),'nord'),flagged);
assert.equal(T.install(flagged,{...reading,name:'新设计'},sid,true).styleItems[0].submitted,undefined);
assert.equal(T.exportText(flagged.styleItems[0].theme),T.exportText(reading));
for(const file of [ice,ink,mist,reading,{...ink,name:'草稿 @example &labels=测试 #1'}]){
  const url=new URL(T.submissionURL(file));
  assert.equal(url.origin+url.pathname,'https://github.com/Kimura-X/Klync/issues/new');
  assert.deepEqual([...url.searchParams.keys()],['title','body']);
  assert.equal(url.hash,'');
  assert(!url.searchParams.get('title').includes('@'));
  assert.equal(url.searchParams.get('body'),'```json\n'+JSON.stringify(T.validateFile(file))+'\n```');
}
assert.throws(()=>T.submissionURL({...reading,workspace:{}}));
console.log('PASS portable design Skill, submission URL isolation, provenance and manual flags');
