import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionTemplateRepository,compareSessionTemplateSnapshots,sessionTemplateSnapshot,resolveSessionTemplateSelection} from '../src/m26/productivity/session-reuse.js';
import {renderTemplateVersionComparisons,renderSessionBuilder} from '../src/m26/workflows/session-ui.js';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise} from '../src/m26/workflows/session-builder.js';
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
const ex=(id,extra={})=>({type:'exercise',exerciseId:id,name:id,sets:3,reps:'10',restSeconds:60,...extra});
const draft=(blocks=[ex('a'),ex('b')],extra={})=>({title:'Fuerza',durationMinutes:45,deliveryModality:'presencial',blocks,...extra});
const compare=(a,b)=>compareSessionTemplateSnapshots(sessionTemplateSnapshot(a),sessionTemplateSnapshot(b));
test('comparison identifies position changes and duration without exposing note content',()=>{
 const a=draft(),b=draft([ex('a',{prescriptionNotes:'PRIVATE NOTE',restSeconds:90}),ex('b')],{durationMinutes:60});
 const result=compare(a,b);
 assert.deepEqual(result,{previousDuration:45,currentDuration:60,previousBlockCount:2,currentBlockCount:2,titleChanged:false,modalityChanged:false,structureChanged:false,changedPositions:[1]});
 assert.ok(Object.isFrozen(result.changedPositions));assert.ok(!JSON.stringify(result).includes('PRIVATE'));
});
test('reordered, substituted and resized structures never invent prescription matches',()=>{
 for(const blocks of [[ex('b'),ex('a')],[ex('a'),ex('c')],[ex('a')]]){
  const r=compare(draft(),draft(blocks));assert.equal(r.structureChanged,true);assert.equal(r.changedPositions,null);
 }
});
test('group order is structural while rounds or member prescription are content changes',()=>{
 const group={type:'biserie',exerciseIds:['a','b'],rounds:3,prescriptions:{a:{reps:'10'},b:{reps:'12'}}};
 assert.deepEqual(compare(draft([group]),draft([{...group,rounds:4}])).changedPositions,[1]);
 assert.equal(compare(draft([group]),draft([{...group,exerciseIds:['b','a']}])).structureChanged,true);
});
test('new draft IDs are irrelevant; title and modality changes remain separate',()=>{
 const a=draft([ex('a',{id:'old'})]),b=draft([ex('a',{id:'new'})],{title:'Otro',deliveryModality:'guiada_en_app'});
 const r=compare(a,b);assert.deepEqual(r.changedPositions,[]);assert.equal(r.titleChanged,true);assert.equal(r.modalityChanged,true);
});
test('retained versions compare to latest in owner repository without writing or exposing snapshots',()=>{
 const st=storage();let t=0;const repo=createSessionTemplateRepository({ownerId:'one',storage:st,now:()=>new Date(Date.UTC(2026,11,1,0,0,t++)),idFactory:()=> 'template'});
 for(let n=1;n<=7;n++)repo.save('Base',draft([ex('a',{sets:n,prescriptionNotes:'private'})],{durationMinutes:40+n}));
 const before=st.getItem(repo.key);const item=repo.list()[0];assert.deepEqual(item.versions.map(v=>v.version),[7,6,5,4,3]);assert.equal(item.versions[0].comparisonToLatest,null);
 for(const v of item.versions.slice(1)){assert.equal(v.comparisonToLatest.currentDuration,47);assert.deepEqual(v.comparisonToLatest.changedPositions,[1]);}
 assert.equal(st.getItem(repo.key),before);assert.ok(!JSON.stringify(item).includes('private'));assert.equal(resolveSessionTemplateSelection(repo,{id:item.id,...item.versions[4]}).version,3);
 assert.deepEqual(createSessionTemplateRepository({ownerId:'other',storage:st}).list(),[]);
});
test('renderer is read-only, escapes names, limits position listing and excludes client role',()=>{
 const comparison=compare(draft(Array.from({length:15},(_,i)=>ex(String(i)))),draft(Array.from({length:15},(_,i)=>ex(String(i),{sets:4}))));
 const templates=[{name:'<script>x</script>',version:2,versions:[{version:1,comparisonToLatest:comparison}]}];
 const html=renderTemplateVersionComparisons(templates,'coach');assert.match(html,/v1 → v2/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>|data-session-action|<button/);assert.match(html,/\+3/);assert.equal(renderTemplateVersionComparisons(templates,'client'),'');assert.equal(renderTemplateVersionComparisons([{versions:[]}],'coach'),'');
});
test('real builder preserves template actions and includes read-only comparison only in professional drawer',()=>{
 const catalog=createExerciseCatalog([{id:'a',name_es:'Sentadilla',measurementProfile:'strength'}]);const d=createSessionDraft({clientId:'demo'});addCatalogExercise(d,'a',catalog,{sets:3,reps:'10'});
 const c=compare(draft(),draft([ex('a')]));const templates=[{id:'t',name:'Base',version:2,blockCount:1,versions:[{version:2,createdAt:'2026-12-02T00:00:00Z',blockCount:1},{version:1,createdAt:'2026-12-01T00:00:00Z',blockCount:2,comparisonToLatest:c}]}];
 const html=renderSessionBuilder({draft:d,catalog,templates,role:'coach'});assert.match(html,/data-session-template-comparisons/);assert.match(html,/data-session-action="load-template"/);assert.match(html,/data-session-action="save-template"/);assert.match(html,/data-template-version="1"/);assert.match(html,/No se comparan prescripciones/);assert.doesNotMatch(renderSessionBuilder({draft:d,catalog,templates,role:'client'}),/data-session-template-comparisons/);
});
