import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compileIntervalSchedule,intervalBlockShape,buildIntervalPrescription,validateIntervalPrescription,bindIntervalPrescription,projectIntervalSetEvidence} from '../src/m26/workflows/interval-prescription.js';
import {buildSessionTimeBudget} from '../src/m26/workflows/session-time-budget.js';
import {renderIntervalScheduleResult,renderIntervalPrescriptionPreview,renderSessionTimeBudget} from '../src/m26/workflows/session-time-review-ui.js';
import {createExecution,startExecution,recordSet,advanceExecution,skipExecutionSet} from '../src/m26/workflows/session-execution.js';
import {createSessionDraft,addCatalogExercise,addTrainingGroup,acceptSessionPreview,buildPublishSessionCommand} from '../src/m26/workflows/session-builder.js';
import {renderSessionBuilder} from '../src/m26/workflows/session-ui.js';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {SESSION_SURFACE_ROWS} from '../src/m26/ui/i18n-surface-session.js';
const group=()=>({id:'block-a',type:'biserie',rounds:4,exerciseIds:['a','b'],prescriptions:{a:{reps:'10',restSeconds:0,targetRpe:7,plannedLoad:'10'},b:{reps:'8',restSeconds:0,targetRpe:7}}});
const single=()=>({id:'block-b',type:'exercise',sets:3,exerciseId:'a',reps:'10',restSeconds:60});
const catalog=createExerciseCatalog([{id:'a',name_es:'Sentadilla',measurementProfile:'strength'},{id:'b',name_es:'Remo',measurementProfile:'strength'},{id:'run',name_es:'Carrera',measurementProfile:'endurance'},{id:'int',name_es:'Intervalos',measurementProfile:'intervals'},{id:'hold',name_es:'Plancha',measurementProfile:'isometric'}]);
const draft=()=>createSessionDraft({clientId:'synthetic',durationMinutes:30});
const makeExecution=(blocks=[group()])=>{const session={id:'session-a',clientId:'client-a',blocks};return {session,execution:createExecution({session,clientId:'client-a',executionId:'execution-a'})}};
const config={mode:'tabata'};
test('ordered Tabata windows follow actual grouped rounds, 8 x 20/10 seconds',()=>{
 const p=buildIntervalPrescription(group(),config);assert.ok(p.ok);const v=p.value;
 assert.equal(v.timing.totalSeconds,240);assert.equal(v.source.cycles,4);
 assert.deepEqual(v.windows.map(w=>[w.exerciseId,w.cycle,w.startSeconds,w.workEndSeconds,w.endSeconds]),[
 ['a',1,0,20,30],['b',1,30,50,60],['a',2,60,80,90],['b',2,90,110,120],['a',3,120,140,150],['b',3,150,170,180],['a',4,180,200,210],['b',4,210,230,240]]);
 assert.equal(new Set(v.windows.map(w=>w.key)).size,8);
});
test('EMOM represents open work windows; does not prescribe 60 seconds of effort',()=>{
 const v=compileIntervalSchedule(intervalBlockShape(single()),{mode:'emom'}).value;
 assert.equal(v.timing.totalSeconds,180);assert.equal(v.timing.workSeconds,null);assert.equal(v.timing.recoverySeconds,null);
 assert.deepEqual(v.windows.map(w=>w.workEndSeconds),[null,null,null]);
 assert.deepEqual(v.windows.map(w=>w.endSeconds),[60,120,180]);
});
test('invalid schedule is rejected without adjusting any prescription',()=>{
 const shape=intervalBlockShape(single());
 assert.equal(compileIntervalSchedule(shape,{mode:'tabata'}).code,'tabata-eight-windows');
 assert.equal(compileIntervalSchedule(shape,null).code,'invalid-timing');
 assert.equal(compileIntervalSchedule(shape,{mode:'custom',workSeconds:4,restSeconds:0}).ok,false);
 assert.equal(compileIntervalSchedule(shape,{mode:'custom',workSeconds:5,restSeconds:0}).value.timing.totalSeconds,15);
 assert.equal(compileIntervalSchedule(intervalBlockShape({...single(),sets:61}),{mode:'emom'}).code,'too-many-windows');
 assert.equal(compileIntervalSchedule(intervalBlockShape({...single(),sets:60}),{mode:'custom',workSeconds:600,restSeconds:600}).ok,false);
 assert.equal(intervalBlockShape({...group(),exerciseIds:['a','a']}),null);
 assert.equal(intervalBlockShape({...group(),exerciseIds:Array(2)}),null);
});
test('canonical signature is frozen, JSON roundtrips and rejects changes in targets or calculated coordinates',()=>{
 const b=group(),p=buildIntervalPrescription(b,config).value;
 assert.ok(Object.isFrozen(p.sourceBlock.prescriptions.a));assert.ok(Object.isFrozen(p.windows[0]));
 const clone=JSON.parse(JSON.stringify(p));assert.equal(validateIntervalPrescription(clone,b),true);
 const reordered=Object.fromEntries(Object.entries(b).reverse());assert.ok(validateIntervalPrescription(p,reordered));
 b.prescriptions.a.reps='20';assert.equal(validateIntervalPrescription(p,b),false);
 clone.windows[0].endSeconds=100;assert.equal(validateIntervalPrescription(clone,group()),false);
});
test('non-JSON, accessor, sparse and polluted source arrays fail without running accessors',()=>{
 const arrays=[Array(2),['a',undefined],Object.assign(['a','b'],{x:3})];
 for(const exerciseIds of arrays)assert.equal(buildIntervalPrescription({...group(),exerciseIds},config).ok,false);
 let read=0;const b=group();Object.defineProperty(b.prescriptions.a,'extra',{get(){read++;return 1},enumerable:true});
 assert.equal(buildIntervalPrescription(b,config).ok,false);assert.equal(read,0);
 assert.equal(buildIntervalPrescription({...group(),extra:JSON.parse('{"__proto__":1}')},config).ok,false);
});
test('binding matches frozen source and current execution coordinates; reordering and extra sets rejected',()=>{
 const {execution}=makeExecution();const p=buildIntervalPrescription(group(),config).value;
 assert.deepEqual(bindIntervalPrescription(p,execution).value.windows.map(w=>w.queueIndex),[0,1,0,1,0,1,0,1]);
 for(const mutate of [e=>e.queue.reverse(),e=>e.queue[0].sets++,e=>e.queue[0].exerciseId='c',e=>e.queue[0].prescription.reps='30',e=>e.queue.push({...e.queue[0]}),e=>delete e.planSnapshot,e=>e.planSnapshot.blocks[0].prescriptions.a.reps='999']){
  const e=structuredClone(execution);mutate(e);assert.equal(bindIntervalPrescription(p,e).ok,false);
 }
});
test('recorded results and omissions are kept separate from timing evidence and sync authority',()=>{
 const {session,execution}=makeExecution();const p=buildIntervalPrescription(group(),config).value;
 startExecution(execution);recordSet(execution,session,{reps:10,loadKg:10,rpe:7});advanceExecution(execution);
 skipExecutionSet(execution,session,{reason:'Omitida por decisión del entrenador'});
 const before=structuredClone(execution),r=projectIntervalSetEvidence(p,execution);
 assert.ok(r.ok);assert.equal(r.value.totals.recorded,1);assert.equal(r.value.totals.omitted,1);assert.equal(r.value.totals.unresolved,6);
 assert.equal(r.value.timingConfirmed,false);assert.ok(r.value.rows.every(w=>w.timingEvidence==='unavailable'));assert.deepEqual(execution,before);
 execution.syncStatus='pending';assert.equal(projectIntervalSetEvidence(p,execution).value.syncStatus,'pending');
});
test('same exercise in separate blocks never records the wrong occurrence',()=>{
 const {session,execution}=makeExecution([single(),{...single(),id:'block-c'}]);
 startExecution(execution);recordSet(execution,session,{reps:10,loadKg:10,rpe:7});
 const second=buildIntervalPrescription(session.blocks[1],{mode:'emom'}).value;
 assert.equal(projectIntervalSetEvidence(second,execution).value.totals.recorded,0);
});
test('time budget counts known explicit duration and only internal strength rests; no invented group or rep timing',()=>{
 const d=draft();addCatalogExercise(d,'run',catalog,{sets:1,plannedDurationMinutes:15});
 addCatalogExercise(d,'a',catalog,{sets:4,restSeconds:60});addTrainingGroup(d,'biserie',['a','b']);
 const before=structuredClone(d),v=buildSessionTimeBudget(d,catalog);
 assert.equal(v.knownSeconds,1080);assert.equal(v.allocatedSeconds,1800);assert.equal(v.differenceSeconds,720);assert.equal(v.unaccountedBlocks,2);
 assert.equal(v.rows[2].seconds,null);assert.deepEqual(d,before);
});
test('unknown multiset timed targets not multiplied, and contradictory interval durations are flagged without double counting',()=>{
 const d=draft();addCatalogExercise(d,'run',catalog,{sets:3,plannedDurationMinutes:20});
 addCatalogExercise(d,'int',catalog,{sets:1,plannedDurationMinutes:5,intervalRepetitions:8,intervalWorkSeconds:30,intervalRecoverySeconds:30});
 const v=buildSessionTimeBudget(d,catalog);assert.equal(v.rows[0].seconds,null);assert.equal(v.knownSeconds,300);assert.equal(v.issues[0].intervalSeconds,450);
 d.blocks[1].plannedDurationMinutes=null;assert.equal(buildSessionTimeBudget(d,catalog).knownSeconds,450);
 d.blocks[1].intervalRecoverySeconds=null;assert.equal(buildSessionTimeBudget(d,catalog).knownSeconds,240);
});
test('unavailable data does not display a fake zero; overbudget and equality are accurate',()=>{
 const d=draft();assert.equal(buildSessionTimeBudget(d,catalog),null);addTrainingGroup(d,'biserie',['a','b']);
 assert.match(renderSessionTimeBudget(d,catalog),/Sin componentes de tiempo contabilizables/);
 addCatalogExercise(d,'run',catalog,{sets:1,plannedDurationMinutes:30});assert.equal(buildSessionTimeBudget(d,catalog).overBudget,false);
 d.blocks[1].plannedDurationMinutes=31;assert.equal(buildSessionTimeBudget(d,catalog).overBudget,true);
 d.blocks[1].id=d.blocks[0].id;assert.equal(buildSessionTimeBudget(d,catalog),null);
});
test('accepted Coach preview contains rehearsal and canonical publish stays unmodified',()=>{
 const d=draft();addCatalogExercise(d,'a',catalog,{sets:8});assert.equal(renderIntervalPrescriptionPreview(d,catalog,'coach'),'');
 acceptSessionPreview(d,catalog);const before=structuredClone(d),cmd=buildPublishSessionCommand(d,catalog);
 const html=renderSessionBuilder({draft:d,catalog,role:'coach'});
 assert.match(html,/data-session-time-budget/);assert.match(html,/data-interval-plan-preview/);assert.match(html,/data-session-action="publish"/);
 assert.equal(renderIntervalPrescriptionPreview(d,catalog,'admin'),'');assert.equal(renderIntervalPrescriptionPreview(d,catalog,'client'),'');
 assert.deepEqual(d,before);const after=buildPublishSessionCommand(d,catalog);
 assert.ok(Number.isFinite(Date.parse(after.payload.patch.publishedAt)));
 const {publishedAt:time1,...patch1}=cmd.payload.patch,{publishedAt:time2,...patch2}=after.payload.patch;assert.deepEqual(patch2,patch1);
 assert.doesNotMatch(JSON.stringify(cmd.payload),/interval-prescription\.v1/);
});
test('preview escapes user labels, uses progressive disclosure and exposes invalid timing',()=>{
 const source={shape:intervalBlockShape(group()),names:['<script>alert(1)</script>','Remo']};
 const html=renderIntervalScheduleResult(source,config);
 assert.doesNotMatch(html,/<script>/);assert.match(html,/&lt;script&gt;/);
 assert.equal((html.match(/data-interval-plan-window=/g)||[]).length,8);assert.match(html,/Ver ventanas restantes/);
 assert.match(renderIntervalScheduleResult({...source,shape:intervalBlockShape(single())},config),/tabata-eight-windows/);
});
test('new labels are localized and every new module is offline eligible',()=>{
 for(const key of ['Distribución temporal del plan','Tiempo explícito contabilizado','Bloques sin duración global explícita','Ensayar intervalos del plan','Configurar ensayo','Fin del trabajo','Trabajo y descanso'])assert.ok(SESSION_SURFACE_ROWS.some(r=>r[0]===key&&r.length===4&&r.every(Boolean)),key);
 const sw=readFileSync('public/m26/sw.js','utf8');
 for(const name of ['interval-prescription','session-time-budget','session-time-review-ui'])assert.ok(sw.includes('/src/m26/workflows/'+name+'.js'));
});
