import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoachCommandEntries,rankCoachCommandEntries,rankCoachClientDocuments,
  createCoachProductivityController,coachProductivityStorageKey,
  __coachProductivityInternals as internals,
} from '../src/m26/productivity/coach-productivity.js';
import {bindCoachCommandPaletteSupport} from '../src/m26/rc39/shell-enhancer.js';

const key='prepare-session';
const sampleMap=rows=>({[key]:rows});
const malformed=[null,undefined,false,true,'',' ', '120',[],{},NaN,Infinity,-1,3_600_001];

test('WC01A rejects coerced or impossible timing values but preserves observed numeric zero',()=>{
  assert.deepEqual(internals.normalizeTaskMetrics(sampleMap([...malformed,0,120,350,3_600_000]))[key],[0,120,350,3_600_000]);
  assert.equal(internals.median(malformed),null);
  assert.equal(internals.median([null,false,0,100,200]),100);
  assert.equal(internals.median([10,30]),20);
});

test('WC01A keeps the latest thirty valid durations without mutating the original array',()=>{
  const rows=Array.from({length:40},(_,i)=>i);
  const snapshot=rows.slice();
  assert.deepEqual(internals.normalizeTaskMetrics(sampleMap([...rows,null]))[key],rows.slice(-30));
  assert.deepEqual(rows,snapshot);
});

test('WC01A single-letter command search ranks authorized name prefixes and handles accents',()=>{
  const entries=buildCoachCommandEntries({areas:[{area:'agenda',label:'Agenda'}],clients:[{id:'B',name:'Bruno'},{id:'A',name:'Ángela'},{id:'N',name:'Nicolás'}],role:'coach'});
  const found=rankCoachCommandEntries(entries,' Á ',{limit:2});
  assert.equal(found.length,2);
  assert.equal(found[0].id,'area:agenda');
  assert.equal(found[1].target,'A');
  assert.equal(rankCoachCommandEntries(entries,'z').length,0);
  assert.ok(found.every(row=>entries.includes(row)));
  assert.ok(Object.isFrozen(found));
  assert.deepEqual(rankCoachCommandEntries(entries,'',{limit:2}),entries.slice(0,2));
  assert.equal(rankCoachCommandEntries(entries,'a',{limit:1.9}).length,1);
  assert.ok(rankCoachCommandEntries(entries,'a',{limit:Infinity}).length<=12);
});

test('WC01A client ranking preserves one-letter relevance and does not turn unknown priority into zero',()=>{
  const docs=[{id:'unknown',name:'Ana',priority:null},{id:'high',name:'Álvaro',priority:0},{id:'middle',name:'Bea',priority:2},{id:'normal',name:'Alma',priority:'3'},{id:'text',name:'Bruno',text:'fuerza',priority:1}];
  assert.deepEqual(rankCoachClientDocuments(docs,{query:'a'}).map(row=>row.id),['high','normal','unknown','middle','text']);
  assert.equal(internals.safePriority(null),99);
  assert.equal(internals.safePriority(false),99);
  assert.equal(internals.safePriority(' '),99);
  assert.equal(internals.safePriority('2'),2);
  assert.equal(internals.safePriority(0),0);
});

function harness({initial={},role='coach',clock=()=>100,withDocument=false,failStorage=false}={}){
  let state=role;const storageRows=new Map();const ownerId='coach-test';const storageKey=coachProductivityStorageKey(ownerId);
  if(Object.keys(initial).length)storageRows.set(storageKey,JSON.stringify(initial));
  const storage={getItem:k=>storageRows.get(k)||null,setItem(k,v){if(failStorage)throw Error('quota');storageRows.set(k,v);},removeItem:k=>storageRows.delete(k)};
  const listeners=new Map(),documentListeners=new Map();
  const palette={hidden:true,setAttribute(){},removeAttribute(){}};
  const input={value:'',focus(){}};
  const host={innerHTML:''};const result={innerHTML:''};const status={textContent:''};const launcher={setAttribute(){}};
  const nodes={'[data-coach-command-palette]':palette,'[data-coach-command-search]':input,'[data-coach-command-insights]':host,'[data-coach-command-results]':result,'[data-coach-command-status]':status,'[data-coach-command-open]':launcher};
  const add=(map,name,fn)=>{const list=map.get(name)||new Set();list.add(fn);map.set(name,list);};
  const remove=(map,name,fn)=>map.get(name)?.delete(fn);
  const emit=(map,name,event)=>{for(const fn of map.get(name)||[])fn(event);};
  const doc=withDocument?{visibilityState:'visible',querySelector:s=>nodes[s]||null,querySelectorAll:()=>[],addEventListener:(n,f)=>add(documentListeners,n,f),removeEventListener:(n,f)=>remove(documentListeners,n,f)}:undefined;
  const root={ownerDocument:doc,querySelector:s=>nodes[s]||null,querySelectorAll:()=>[],addEventListener:(n,f)=>add(listeners,n,f),removeEventListener:(n,f)=>remove(listeners,n,f)};
  const store={getState:()=>({identity:{role:state},collections:{clients:[]}}),subscribe:()=>()=>{}};
  if(doc)bindCoachCommandPaletteSupport(doc,{needsRoleChoice:false});
  const controller=createCoachProductivityController({root,store,ownerId,storage,now:clock});
  controller.mount();
  const selection={getAttribute:k=>k==='data-coach-task-key'?key:''};
  return {controller,storageRows,storageKey,host,palette,doc,documentListeners,
    role:r=>{state=r;},
    selection(){const e={target:{closest:s=>s==='[data-coach-command-result]'?selection:null}};emit(listeners,'click',e);if(doc)emit(documentListeners,'click',e);},
    hidden(){doc.visibilityState='hidden';emit(documentListeners,'visibilitychange',{});},
    visible(){doc.visibilityState='visible';emit(documentListeners,'visibilitychange',{});},
    samples(){return JSON.parse(storageRows.get(storageKey)||'{}').taskMetrics?.[key]||[];},
  };
}

test('WC01A persistent insights reject malformed samples, preserve views and count local observations',()=>{
  const h=harness({initial:{savedViews:[{id:'v1',name:'Activos'}],recents:['C1'],taskMetrics:sampleMap([null,false,0,400])}});
  try{
    assert.deepEqual(h.controller.renderTaskInsights().map(x=>[x.samples,x.medianMs]),[[2,200]]);
    for(const value of malformed)assert.equal(h.controller.recordTaskSample(key,value),false);
    assert.equal(h.controller.recordTaskSample('unknown',5),false);
    assert.equal(h.controller.recordTaskSample(key,600),true);
    assert.deepEqual(h.samples(),[0,400,600]);
    assert.match(h.host.innerHTML,/Tiempo para elegir un atajo/);
    assert.match(h.host.innerHTML,/3 muestras/);
    const saved=JSON.parse(h.storageRows.get(h.storageKey));
    assert.equal(saved.savedViews[0].id,'v1');assert.deepEqual(saved.recents,['C1']);
  }finally{h.controller.destroy();}
});

test('WC01A tiny observed duration is not inflated to a fabricated tenth of a second',()=>{
  const h=harness();try{assert.equal(h.controller.recordTaskSample(key,0),true);assert.match(h.host.innerHTML,/&lt; 0,1 s/);assert.match(h.host.innerHTML,/1 muestra/);}finally{h.controller.destroy();}
});

test('WC01A fallback palette measures one selection per open, not duplicate clicks or cancelled tasks',()=>{
  let time=100;const h=harness({clock:()=>time});
  try{assert.equal(h.controller.openPalette(),true);time=250;assert.equal(h.controller.openPalette(),true);time=450;h.selection();h.selection();assert.deepEqual(h.samples(),[350]);time=700;h.controller.openPalette();h.controller.closePalette();h.selection();assert.deepEqual(h.samples(),[350]);}finally{h.controller.destroy();}
});

test('WC01A backward, malformed and throwing clocks do not record zero or break navigation',()=>{
  for(const [start,end] of [[100,99],[null,100],[100,NaN],[100,'100'],[100,new Error('clock')]]){
    let clock=start;const h=harness({clock:()=>{if(clock instanceof Error)throw clock;return clock;}});
    try{assert.equal(h.controller.openPalette(),true);clock=end;h.selection();assert.deepEqual(h.samples(),[]);assert.equal(h.palette.hidden,true);}finally{h.controller.destroy();}
  }
});

test('WC01A backgrounding invalidates measurement; subsequent visible opening is measured',()=>{
  let time=100;const h=harness({withDocument:true,clock:()=>time});
  try{assert.equal(h.controller.openPalette(),true);h.hidden();time=900;h.visible();h.selection();assert.deepEqual(h.samples(),[]);time=1000;assert.equal(h.controller.openPalette(),true);time=1300;h.selection();assert.deepEqual(h.samples(),[300]);}finally{h.controller.destroy();}
  assert.equal(h.documentListeners.get('visibilitychange')?.size,0);
});

test('WC01A role change and unavailable local storage do not create a successful measurement',()=>{
  const h=harness();try{h.role('client');assert.equal(h.controller.recordTaskSample(key,300),false);assert.deepEqual(h.samples(),[]);}finally{h.controller.destroy();}
  const denied=harness({failStorage:true});try{assert.equal(denied.controller.recordTaskSample(key,300),false);assert.deepEqual(denied.samples(),[]);}finally{denied.controller.destroy();}
});
