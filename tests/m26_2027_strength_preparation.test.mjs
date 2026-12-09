import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise,updateSessionBlock,addTrainingGroup,validateSessionDraft,acceptSessionPreview,buildPublishSessionCommand} from '../src/m26/workflows/session-builder.js';
import {createExecution,startExecution,recordSet,advanceExecution,substituteExercise} from '../src/m26/workflows/session-execution.js';
import {renderSessionBuilder,renderGuidedExecution,renderReadyWorkoutRoadmap} from '../src/m26/workflows/session-ui.js';
import {strengthWarmupMinutes,metricPrescriptionSummary} from '../src/m26/exercises/measurement-profiles.js';
import {sessionTemplateSnapshot,createDraftFromSessionTemplate} from '../src/m26/productivity/session-reuse.js';
import {renderStrengthPreparation} from '../src/m26/workflows/strength-load-ui.js';
const catalog=createExerciseCatalog(JSON.parse(readFileSync(new URL('../baseline_m25_2/exercise-catalog-m25.json',import.meta.url))));
const bar=catalog.list().find(x=>x.equipment==='barra');
const strength={kind:'strength'};
function fixture(minutes='5',notes='10 repeticiones con barra vacía\n6 repeticiones con 30 kg'){
 const session=createSessionDraft({clientId:'c1'});addCatalogExercise(session,bar.id,catalog,{sets:2,reps:'10',plannedLoad:'40 kg',restSeconds:0,plannedWarmupMinutes:minutes,prescriptionNotes:notes});
 const execution=createExecution({session,clientId:'c1'});return {session,execution,catalog};
}
test('explicit strength warm-up only: no fabricated duration, invalid or different profile',()=>{
 for(const v of [undefined,null,'',0,'0',-1,'241',NaN,Infinity,true,{},'abc'])assert.equal(strengthWarmupMinutes({plannedWarmupMinutes:v},strength),null);
 assert.equal(strengthWarmupMinutes({plannedWarmupMinutes:'2,5'},strength),2.5);
 assert.equal(strengthWarmupMinutes({plannedWarmupMinutes:'240'},strength),240);
 assert.equal(strengthWarmupMinutes({plannedWarmupMinutes:'5'},{kind:'endurance'}),null);
 assert.equal(metricPrescriptionSummary({reps:'10',plannedWarmupMinutes:'5'},{measurementProfile:'strength'}),'10 · 5 min calentamiento');
 assert.equal(metricPrescriptionSummary({reps:'10'},{measurementProfile:'strength'}),'10');
});
test('existing draft field, validation, publication and execution retain professional preparation without adding sets',()=>{
 const {session}=fixture();const b=session.blocks[0];
 assert.match(renderSessionBuilder({draft:session,catalog}),/data-session-block-field="plannedWarmupMinutes"/u);
 updateSessionBlock(session,{blockId:b.id,field:'plannedWarmupMinutes',value:'241',catalog});assert.equal(validateSessionDraft(session,catalog).ok,false);
 updateSessionBlock(session,{blockId:b.id,field:'plannedWarmupMinutes',value:'6',catalog});assert.equal(validateSessionDraft(session,catalog).ok,true);
 acceptSessionPreview(session,catalog);const cmd=buildPublishSessionCommand(session,catalog);assert.match(JSON.stringify(cmd),/"plannedWarmupMinutes":"6"/u);
 const execution=createExecution({session,clientId:'c1'});assert.equal(execution.queue.length,1);assert.equal(execution.queue[0].sets,2);assert.equal(execution.queue[0].prescription.plannedWarmupMinutes,'6');assert.deepEqual(execution.results,{});
 assert.match(renderReadyWorkoutRoadmap({session,execution,catalog}),/6 min calentamiento/u);
});
test('actual active renderer places guidance before first work set, then retains notes without duplicating them',()=>{
 for(const role of ['coach','client']){
  const f=fixture();startExecution(f.execution);const before=JSON.stringify(f.execution);
  let html=renderGuidedExecution({...f,role});const prep=html.indexOf('data-session-strength-preparation');
  assert.ok(prep>=0&&prep<html.indexOf('data-session-action="complete-set"'));assert.match(html,/Calentamiento planificado/u);assert.equal(html.split('6 repeticiones con 30 kg').length-1,1);assert.equal(JSON.stringify(f.execution),before);
  recordSet(f.execution,f.session,{reps:10,rpe:7});html=renderGuidedExecution({...f,role});assert.doesNotMatch(html,/data-session-strength-preparation/u);assert.equal(Object.keys(f.execution.results).length,1);
  advanceExecution(f.execution);html=renderGuidedExecution({...f,role});assert.doesNotMatch(html,/data-session-strength-preparation/u);assert.match(html,/6 repeticiones con 30 kg/u);
 }
});
test('escape trainer notes and suppress absent or invalid preparation without hiding notes',()=>{
 const f=fixture('5','<img src=x onerror=alert(1)>');startExecution(f.execution);const html=renderGuidedExecution(f);
 assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/u);assert.doesNotMatch(html,/<img src=x onerror/u);
 for(const v of ['',0,'241']){const x=fixture(v,'Mantén técnica');startExecution(x.execution);const h=renderGuidedExecution(x);assert.doesNotMatch(h,/data-session-strength-preparation/u);assert.match(h,/Mantén técnica/u);}
});

test('group preparation survives template reuse and stays attached to the correct exercise',()=>{
 const other=catalog.list().find(x=>x.id!==bar.id&&x.equipment==='barra');
 const session=createSessionDraft({clientId:'c1'});addTrainingGroup(session,'biserie');
 addCatalogExercise(session,bar.id,catalog,{reps:'10',plannedWarmupMinutes:'4',prescriptionNotes:'Preparación A'});
 addCatalogExercise(session,other.id,catalog,{reps:'10',plannedWarmupMinutes:'3',prescriptionNotes:'Preparación B'});
 const draft=createDraftFromSessionTemplate({snapshot:sessionTemplateSnapshot(session)},{clientId:'c2',catalog});
 assert.equal(draft.blocks[0].prescriptions[bar.id].plannedWarmupMinutes,'4');assert.equal(draft.blocks[0].prescriptions[other.id].plannedWarmupMinutes,'3');
 const execution=createExecution({session:draft,clientId:'c2'});startExecution(execution);
 const h=renderGuidedExecution({execution,session:draft,catalog});const prep=h.match(/<section class="m26-session-strength-preparation"[^>]*>[\s\S]*?<\/section>/u)?.[0];
 assert.match(prep,/4 min.*Preparación A/su);assert.doesNotMatch(prep,/Preparación B/u);
});
test('substituted exercise cannot inherit the original preparation as an approved instruction',()=>{
 const f=fixture();startExecution(f.execution);const other=catalog.list().find(x=>x.id!==bar.id&&x.equipment==='barra');
 substituteExercise(f.execution,f.session,{fromExerciseId:bar.id,toExerciseId:other.id,catalog,reason:'Cambio de material'});
 assert.doesNotMatch(renderGuidedExecution(f),/data-session-strength-preparation/u);
});
test('dated and standard share one pure preparation renderer; only first set and valid scope',()=>{
 const step={setNumber:1,prescription:{plannedWarmupMinutes:'4',prescriptionNotes:'Barra vacía'}};
 assert.match(renderStrengthPreparation(step,strength),/4 min.*Barra vacía/su);
 assert.equal(renderStrengthPreparation({...step,setNumber:2},strength),'');
 assert.equal(renderStrengthPreparation({...step,substitutedFromExerciseId:'other'},strength),'');
 assert.equal(renderStrengthPreparation(step,strength,{originalExercise:false}),'');
 const dated=readFileSync(new URL('../src/m26/workflows/occurrence-qa-ui.js',import.meta.url),'utf8');
 assert.match(dated,/const preparation=step&&\['ready','active'\]\.includes\(phase\)\?renderStrengthPreparation\(/u);
 assert.match(dated,/\(preparation\|\| \(coachingNote\?/u);
});
