import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sessionTemplateSnapshot, createReusableSessionDraft, createDraftFromSessionTemplate,
  createSessionTemplateRepository, normalizeSessionTemplateWorkspace, mergeSessionTemplateWorkspaces,
  resolveSessionTemplateSelection, appendSessionTemplateBlocks,
} from '../src/m26/productivity/session-reuse.js';

const stamp='2026-12-14T12:00:00.000Z';
const exercise=(id,kind='strength',extra={})=>({id:`block-${id}`,type:'exercise',exerciseId:id,name:id,measurementProfile:kind,
  sets:3,reps:'8',restSeconds:60,targetRpe:7,targetRir:3,tempo:'controlado',...extra});
const draft=(blocks=[],extra={})=>({id:'draft',clientId:'client',title:'Sesión de referencia',durationMinutes:50,
  deliveryModality:'presencial',status:'draft',revision:2,previewAccepted:true,blocks,...extra});
const catalog=new Map([['hold','isometric'],['mobility','mobility'],['run','endurance'],['row','strength'],['press','strength']]
  .map(([id,measurementProfile])=>[id,{id,name_es:id,measurementProfile}]));
function memoryStorage(){const map=new Map();let writes=0;return {getItem:key=>map.get(key)??null,setItem(key,value){writes++;map.set(key,value);},removeItem:key=>map.delete(key),writes:()=>writes};}
const version=(v,title,createdAt=stamp)=>({version:v,createdAt,snapshot:sessionTemplateSnapshot(draft([exercise('row')],{title}))});
const workspace=(versions,latestVersion,extra={})=>({remoteRevision:3,templates:[{id:'tpl',name:'Base',latestVersion,updatedAt:versions.at(-1).createdAt,versions,...extra}]});

for(const kind of ['isometric','mobility'])test(`WC01B preserves duration-only ${kind} in snapshot, copy and restored template`,()=>{
  const id=kind==='isometric'?'hold':'mobility';
  const d=draft([exercise(id,kind,{reps:'',plannedDurationMinutes:'2,5',restSeconds:0})]);
  const snapshot=sessionTemplateSnapshot(d);
  assert.equal(snapshot.blocks[0].reps,'');
  for(const result of [createReusableSessionDraft(d,{clientId:'target',catalog}),createDraftFromSessionTemplate({snapshot},{clientId:'target',catalog})]){
    assert.equal(result.blocks[0].reps,'');assert.equal(result.blocks[0].plannedDurationMinutes,'2,5');
    assert.equal(result.blocks[0].restSeconds,0);assert.equal(result.previewAccepted,false);assert.equal(result.clientId,'target');
  }
});
test('WC01B grouped duration goals, exercise order and intentional repetition targets survive',()=>{
  const group={id:'g',type:'biserie',rounds:2,exerciseIds:['hold','row'],prescriptions:{hold:{measurementProfile:'isometric',reps:'',plannedDurationMinutes:'1',restSeconds:0,targetRpe:6,targetRir:3},row:{measurementProfile:'strength',reps:'12',restSeconds:10,targetRpe:7,targetRir:3}}};
  const snap=sessionTemplateSnapshot(draft([group]));
  assert.deepEqual(snap.blocks[0].exerciseIds,['hold','row']);assert.equal(snap.blocks[0].prescriptions.hold.reps,'');
  assert.equal(snap.blocks[0].prescriptions.row.reps,'12');assert.equal(snap.blocks[0].rounds,2);
});
test('WC01B preserves explicit reps, endurance without reps, and the legacy strength fallback',()=>{
  const d=draft([exercise('hold','isometric',{reps:'30 s',plannedDurationMinutes:'1'}),exercise('run','endurance',{reps:'',plannedDistanceKm:'5'}),exercise('row','strength',{reps:undefined})]);
  assert.deepEqual(sessionTemplateSnapshot(d).blocks.map(b=>b.reps),['30 s','','8–12']);
});
test('WC01B rejects invalid time-based metric at the existing validation gate',()=>{
  const d=draft([exercise('hold','isometric',{reps:'',plannedDurationMinutes:'-1'})]);
  assert.throws(()=>createReusableSessionDraft(d,{clientId:'target',catalog}),/M26_SESSION_REUSE_INVALID/);
});
test('WC01B long copy retains its suffix and does not leave a broken UTF-16 character',()=>{
  const suffix='copia';const d=draft([exercise('row')],{title:'A'.repeat(111)+'🏋️'+'X'.repeat(10)});
  const copied=createReusableSessionDraft(d,{clientId:'target',catalog,titleSuffix:suffix});
  assert.ok(copied.title.length<=120);assert.ok(copied.title.endsWith(' · copia'));
  assert.ok(!/[\uD800-\uDBFF] ·/u.test(copied.title));
  assert.equal(createReusableSessionDraft(d,{clientId:'target',catalog,titleSuffix:''}).title,d.title.slice(0,120));
});
test('WC01B reads clock once and preserves exact observed timestamp and version selection',()=>{
  let calls=0;const storage=memoryStorage();const repo=createSessionTemplateRepository({ownerId:'coach',storage,idFactory:()=> 'tpl',now:()=>new Date(Date.parse(stamp)+calls++*1000)});
  const saved=repo.save('Base',draft([exercise('row')]));assert.equal(calls,1);assert.equal(saved.updatedAt,stamp);
  const chosen=resolveSessionTemplateSelection(repo,{id:'tpl',version:1,createdAt:stamp});assert.equal(chosen.snapshot.title,'Sesión de referencia');
});
test('WC01B invalid clock produces no write and retains the previous workspace',()=>{
  for(const invalid of [null,undefined,false,{},NaN,Infinity,'invalid',new Date(NaN)]){
    const storage=memoryStorage();let now=stamp;const repo=createSessionTemplateRepository({ownerId:'coach',storage,idFactory:()=> 'tpl',now:()=>now});
    repo.save('Base',draft([exercise('row')]));const before=storage.getItem(repo.key);now=invalid;
    assert.throws(()=>repo.save('Base',draft([exercise('press')])),/M26_SESSION_TEMPLATE_CLOCK_INVALID/);
    assert.equal(storage.getItem(repo.key),before);assert.equal(storage.writes(),1);
  }
});
test('WC01B malformed version tips cannot generate fractional or unselectable identities',()=>{
  for(const bad of [2.5,'3.25',true,Infinity,NaN,'x']){
    const result=normalizeSessionTemplateWorkspace(workspace([version(2,'Prior')],bad));const t=result.templates[0];
    assert.equal(t.latestVersion,2);assert.equal(t.versions[0].version,2);
  }
});
test('WC01B divergent high-version merge retains both contents within the existing upper bound',()=>{
  const left=workspace([version(1_000_000,'Local')],1_000_000),right=workspace([version(1_000_000,'Remoto','2026-12-14T12:01:00.000Z')],1_000_000);
  const merged=mergeSessionTemplateWorkspaces(left,right),t=merged.templates[0];assert.equal(t.latestVersion,1_000_000);
  assert.deepEqual(t.versions.map(v=>v.version),[999_999,1_000_000]);assert.deepEqual(t.versions.map(v=>v.snapshot.title),['Local','Remoto']);
  const storage=memoryStorage(),repo=createSessionTemplateRepository({ownerId:'coach',storage,now:()=>stamp});repo.replaceWorkspace(merged);
  for(const v of repo.list()[0].versions)assert.equal(resolveSessionTemplateSelection(repo,{id:'tpl',...v}).version,v.version);
  const before=storage.getItem(repo.key);assert.throws(()=>repo.save('Base',draft([exercise('press')])),/VERSION_LIMIT/);assert.equal(storage.getItem(repo.key),before);
});
test('WC01B append uses independent IDs, preserves source order and does not mutate either input',()=>{
  const d=draft([exercise('row')],{extra:{nested:[1,2]}});const source={snapshot:sessionTemplateSnapshot(draft([exercise('press'),{id:'g',type:'biserie',rounds:2,exerciseIds:['hold','row'],prescriptions:{hold:{measurementProfile:'isometric',reps:'',plannedDurationMinutes:'1',targetRpe:6,targetRir:3,restSeconds:0},row:{measurementProfile:'strength',reps:'12',targetRpe:7,targetRir:3,restSeconds:30}}}]))};
  const before=structuredClone(d),original=structuredClone(source);const next=appendSessionTemplateBlocks(d,source,[1,0],catalog);
  assert.deepEqual(d,before);assert.deepEqual(source,original);assert.equal(next.id,d.id);assert.equal(next.clientId,d.clientId);assert.equal(next.revision,d.revision);assert.equal(next.previewAccepted,false);
  assert.equal(next.blocks[1].exerciseId,'press');assert.deepEqual(next.blocks[2].exerciseIds,['hold','row']);assert.equal(next.blocks[2].prescriptions.hold.reps,'');
  assert.equal(new Set(next.blocks.map(b=>b.id)).size,3);
  next.blocks[0].reps='20';next.blocks[2].prescriptions.row.reps='30';next.extra.nested.push(3);assert.deepEqual(d,before);assert.deepEqual(source,original);
});
test('WC01B identical repeated import remains rejected; intentional source repetition remains possible',()=>{
  const item=exercise('press'),source={snapshot:sessionTemplateSnapshot(draft([item,{...item,id:'block-other'}]))};
  const first=appendSessionTemplateBlocks(draft(),source,[0,1],catalog);assert.equal(first.blocks.length,2);
  assert.throws(()=>appendSessionTemplateBlocks(first,source,[0],catalog),/APPEND_DUPLICATE/);
});
test('WC01B invalid catalog reference rejects append without changing the destination',()=>{
  const d=draft([exercise('row')]),source={snapshot:sessionTemplateSnapshot(draft([exercise('press','strength',{alternativeId:'unavailable'})]))},before=structuredClone(d);
  assert.throws(()=>appendSessionTemplateBlocks(d,source,[0],catalog),/APPEND_INVALID/);assert.deepEqual(d,before);
});
