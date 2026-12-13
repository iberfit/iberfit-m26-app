import test from 'node:test';
import assert from 'node:assert/strict';
import {renderGuidedExecution,renderCoachCompletionEvidence,completedSessionConfirmed} from '../src/m26/workflows/session-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
import {sessionCompletionPlanEvidence} from '../src/m26/domain/session-execution-truth.js';

const clientId='synthetic-recap-client';
const queue=[
 {blockId:'first-block',exerciseId:'squat',sets:2,prescription:{reps:'8-12',plannedLoad:'10 kg',targetRpe:7,targetRir:2}},
 {blockId:'second-block',exerciseId:'squat',sets:1,prescription:{reps:'6',plannedLoad:'20 kg',targetRpe:8,targetRir:1}},
 {blockId:'group-1',exerciseId:'row',sets:2,groupType:'biserie',prescription:{reps:'10',targetRpe:null,targetRir:null}},
];
const session={id:'session-recap',clientId,title:'Entreno real',blocks:[
 {id:'first-block',type:'exercise',exerciseId:'squat',name:'Sentadilla A'},
 {id:'second-block',type:'exercise',exerciseId:'squat',name:'Sentadilla B'},
 {id:'group-1',type:'biserie',exerciseIds:['row']},
]};
const catalog={get:(id)=>id==='row'?{name_es:'Remo'}:null};
function fixture(overrides={}){return {id:'execution-recap',clientId,sessionId:session.id,status:'completed',syncStatus:'clean',
 queue,results:{
  'first-block:squat:1':{setNumber:1,reps:10,load:'10 kg',rpe:7,rir:2,notes:'Rodilla <avisar>'},
  'first-block:squat:2':{setNumber:2,reps:11,load:'11 kg',rpe:7,rir:1},
  'second-block:squat:1':{setNumber:1,reps:6,load:'20 kg',rpe:8,rir:1},
  'group-1:row:1':{setNumber:1,reps:10,load:'5 kg',rpe:8,rir:2},
 },events:[],feedback:{sessionRpe:7,comment:'Confirmado',pain:false},
 planSnapshot:{sessionId:session.id,blocks:session.blocks,queue},...overrides};}

test('records are matched by block occurrence even when an exercise repeats',()=>{
 const html=renderCoachCompletionEvidence(fixture(),session,catalog);
 assert.match(html,/data-completion-evidence-block="first-block"[\s\S]*?2 de 2 series registradas/u);
 assert.match(html,/data-completion-evidence-block="second-block"[\s\S]*?1 de 1 series registradas/u);
 assert.match(html,/Sentadilla A/u);assert.match(html,/Sentadilla B/u);
 assert.match(html,/Remo/u);
 assert.match(html,/Carga 10 kg/u);
});
test('missing sets stay unrecorded and missing effort is not inferred',()=>{
 const html=renderCoachCompletionEvidence(fixture(),session,catalog);
 assert.match(html,/1 de 2 series registradas/u);
 assert.match(html,/1 serie sin registro; no se considera realizada ni omitida/u);
 const row=html.match(/data-completion-evidence-block="group-1"[\s\S]*?<\/li>/u)?.[0];
 assert.ok(row);assert.doesNotMatch(row,/RPE 0|RIR 0/u);
});
test('recorded notes are escaped and original data is unchanged',()=>{
 const execution=fixture(),before=structuredClone(execution);
 const html=renderCoachCompletionEvidence(execution,session,catalog);
 assert.match(html,/Rodilla &lt;avisar&gt;/u);
 assert.doesNotMatch(html,/<avisar>/u);
 assert.deepEqual(execution,before);
});
test('client does not receive Coach-only plan versus recorded detail',()=>{
 const ex=fixture();
 const coach=renderGuidedExecution({execution:ex,session,catalog,role:'coach'});
 const client=renderGuidedExecution({execution:ex,session,catalog,role:'client'});
 assert.match(coach,/data-coach-completion-evidence/u);
 assert.doesNotMatch(client,/data-coach-completion-evidence/u);
});
test('historical plan snapshot wins over later modifications to the live session',()=>{
 const ex=fixture();
 const changed={...session,blocks:[{id:'first-block',type:'exercise',exerciseId:'squat',name:'Renombrado hoy'}]};
 const html=renderCoachCompletionEvidence(ex,changed,catalog);
 assert.match(html,/Sentadilla A/u);assert.doesNotMatch(html,/Renombrado hoy/u);
});
test('empty or malformed queue renders no invented evidence',()=>{
 assert.equal(renderCoachCompletionEvidence({queue:[]},session,catalog),'');
 assert.equal(renderCoachCompletionEvidence({queue:null},session,catalog),'');
});

test('the original prescription survives substitution, partial work and additional sets',()=>{
 const ex=fixture();
 ex.queue=structuredClone(queue);
 ex.queue[0].sets=1;
 ex.queue.splice(1,0,{...structuredClone(queue[0]),exerciseId:'lunge',sets:2,substitutedFromExerciseId:'squat'});
 ex.results={
  'first-block:squat:1':{setNumber:1,reps:8,rpe:7},
  'first-block:lunge:1':{setNumber:1,reps:6,rpe:8},
 };
 const extendedCatalog={get:(id)=>id==='lunge'?{name_es:'Zancadas'}:catalog.get(id)};
 const html=renderCoachCompletionEvidence(ex,session,extendedCatalog);
 const slot=html.match(/data-completion-evidence-block="first-block"[\s\S]*?(?=<\/li>\s*<li class="m26-session-completion-evidence-item")/u)?.[0];
 assert.ok(slot);
 assert.match(slot,/2 de 3 series registradas/u);
 assert.match(slot,/Previsto:[\s\S]*?2 series/u);
 assert.match(slot,/Sustitución registrada: Sentadilla A → Sentadilla A \/ Zancadas/u);
 assert.match(slot,/1 serie adicional respecto del plan original/u);
 assert.equal((html.match(/data-completion-evidence-block="first-block"/gu)||[]).length,1);
});
test('explicit omissions are distinguished from empty or unrecorded work',()=>{
 const ex=fixture();
 ex.results=structuredClone(ex.results);
 delete ex.results['second-block:squat:1'];
 ex.results['first-block:squat:2']={};
 ex.skippedSets={'second-block:squat:1':{reason:'Fatiga confirmada'}};
 const html=renderCoachCompletionEvidence(ex,session,catalog);
 assert.match(html,/Omitida explícitamente/u);
 assert.match(html,/Fatiga confirmada/u);
 assert.match(html,/1 serie omitida expresamente/u);
 assert.match(html,/1 de 2 series registradas/u);
 assert.match(html,/1 serie sin registro; no se considera realizada ni omitida/u);
 assert.doesNotMatch(html,/Serie registrada<\/strong>/u);
});

test('closure evidence remains understandable in EN, FR and PT without misclassifying missing sets',()=>{
 const samples=[
   ['1 serie sin registro; no se considera realizada ni omitida.',
      '1 set without a record; neither completed nor skipped.',
      '1 série non enregistrée ; ni terminée ni omise.',
      '1 série sem registo; nem concluída nem omitida.'],
   ['2 series omitidas expresamente.',
      '2 explicitly skipped sets.',
      '2 séries explicitement omises.',
      '2 séries expressamente omitidas.'],
   ['3 de 4 series registradas','3 of 4 recorded sets','3 séries enregistrées sur 4','3 de 4 séries registadas'],
 ];
 for(const [original,en,fr,pt] of samples){
   assert.equal(iberfitSurfaceTranslate(original,{language:'en'}),en);
   assert.equal(iberfitSurfaceTranslate(original,{language:'fr'}),fr);
   assert.equal(iberfitSurfaceTranslate(original,{language:'pt'}),pt);
 }
 assert.equal(iberfitSurfaceTranslate('Omitida explícitamente',{language:'en'}),'Explicitly skipped');
 assert.equal(iberfitSurfaceTranslate('Sustitución registrada: A → B',{language:'en'}),'Recorded substitution: A → B');
 assert.equal(iberfitSurfaceTranslate('2 series adicionales respecto del plan original.',{language:'en'}),'2 extra sets compared with the original plan.');
});

function canonicalRecap(){
 const plan={sessionId:session.id,clientId,blocks:[
  {id:'first-block',type:'exercise',exerciseId:'squat',sets:3}
 ],queue:[{blockId:'first-block',exerciseId:'squat',sets:3,prescription:{reps:'8-12'}}]};
 return fixture({planSnapshot:plan,queue:[{...plan.queue[0],sets:4}],results:{
  'first-block:squat:1':{exerciseId:'squat',blockId:'first-block',setNumber:1,reps:10},
  'first-block:squat:4':{exerciseId:'squat',blockId:'first-block',setNumber:4,reps:8}
 },skippedSets:{'first-block:squat:2':{exerciseId:'squat',blockId:'first-block',setNumber:2,reason:'Fatiga'}}});
}
test('MASTERY closing overview separates original matched, skipped, unresolved and unlinked work',()=>{
 const ex=canonicalRecap(),before=structuredClone(ex);
 const model=sessionCompletionPlanEvidence(ex);
 assert.equal(model.kind,'verified');
 assert.equal(model.coverage.plannedSets,3);
 assert.equal(model.coverage.matchedRecordedSets,1);
 assert.equal(model.coverage.matchedSkippedSets,1);
 assert.equal(model.coverage.unresolvedPlannedSets,1);
 assert.equal(model.coverage.unlinkedRecordedSets,1);
 const html=renderCoachCompletionEvidence(ex,session,catalog);
 assert.match(html,/data-coach-plan-coverage="verified"/);
 assert.match(html,/Series previstas registradas<\/span><strong>1<\/strong>/);
 assert.match(html,/Otros registros de series<\/span><strong>1<\/strong>/);
 assert.deepEqual(ex,before);
});
test('MASTERY closing overview does not certify pending or invalid historical evidence',()=>{
 const ex=canonicalRecap();
 for(const patch of [{syncStatus:'pending'},{pendingOperationIds:['write']},{serverConfirmed:false},{status:'active'}]){
  assert.equal(sessionCompletionPlanEvidence({...ex,...patch}).kind,'pending');
 }
 const invalid={...ex,planSnapshot:{...ex.planSnapshot,clientId:'other'}};
 assert.equal(sessionCompletionPlanEvidence(invalid).kind,'invalid');
 assert.match(renderCoachCompletionEvidence(invalid,session,catalog),/data-coach-plan-coverage="invalid"/);
 assert.equal(sessionCompletionPlanEvidence({...ex,planSnapshot:null}).kind,'absent');
});
test('MASTERY conflicting records are not counted as verified or omitted',()=>{
 const ex=canonicalRecap();
 ex.skippedSets['first-block:squat:1']={exerciseId:'squat',blockId:'first-block',setNumber:1};
 assert.equal(sessionCompletionPlanEvidence(ex).kind,'unverified');
 const html=renderCoachCompletionEvidence(ex,session,catalog);
 assert.match(html,/data-coach-plan-coverage="unverified"/);
 assert.match(html,/registros y omisiones contradictorios/);
 assert.doesNotMatch(html,/data-coach-plan-coverage="verified"/);
});
test('MASTERY legacy grouped items without order never collapse different exercises',()=>{
 const ex=canonicalRecap();
 const items=['row','squat'].map(exerciseId=>({blockId:'g',exerciseId,sets:1,groupType:'biserie',prescription:{reps:'10'}}));
 ex.planSnapshot={sessionId:session.id,blocks:[{id:'g',type:'biserie',exerciseIds:['row','squat'],rounds:1}],queue:items};
 ex.queue=[items[1]];
 ex.results={'g:squat:1':{exerciseId:'squat',setNumber:1,reps:10}};
 ex.skippedSets={};
 const html=renderCoachCompletionEvidence(ex,session,catalog);
 assert.match(html,/Remo[\s\S]*?Sin correspondencia en la secuencia ejecutada/u);
 assert.match(html,/Ejercicio sin nombre en catálogo[\s\S]*?1 de 1 series registradas/u);
});

test('UX06D completion and plan review share the server confirmation fence',()=>{
 assert.equal(completedSessionConfirmed(fixture()),true);
 for(const invalid of [
   {pendingOperationIds:['pending-finish']},{serverConfirmed:false},
   {syncStatus:'pending'},{syncStatus:'conflict'},{syncStatus:'rejected'},
   {executionStatus:'cerrada_confirmada'},{executionStatus:'active'},{status:'active'}
 ]){
   const execution=fixture(invalid);
   assert.equal(completedSessionConfirmed(execution),false);
   if(execution.status==='completed'){
     const html=renderGuidedExecution({execution,session,catalog,role:'coach'});
     assert.doesNotMatch(html,/data-session-completion-actions|data-m26-target-focus="next-session-preparation"/u);
     assert.match(html,/Volver a sesiones/u);
     assert.doesNotMatch(html,/Los resultados y el feedback registrado quedaron confirmados/u);
   }
 }
});
test('UX06D confirmed Coach closure retains follow-up and prepares the next session for the same client only',()=>{
 const execution=fixture();
 const html=renderGuidedExecution({execution,session,catalog,role:'coach'});
 assert.match(html,/data-m26-client-id="synthetic-recap-client" data-m26-target-area="expediente" data-m26-target-focus="action-outcome"/u);
 assert.match(html,/data-m26-client-id="synthetic-recap-client" data-m26-target-area="sesion" data-m26-target-focus="next-session-preparation"/u);
 assert.doesNotMatch(html,/data-workflow-action="start-published-session"/u);
 const mismatched=renderGuidedExecution({execution,session:{...session,clientId:'other'},catalog,role:'coach'});
 assert.doesNotMatch(mismatched,/data-m26-target-focus="(?:action-outcome|next-session-preparation)"/u);
 const client=renderGuidedExecution({execution,session,catalog,role:'client'});
 assert.match(client,/Ver mi progreso/u);
 assert.doesNotMatch(client,/data-m26-target-focus="next-session-preparation"/u);
});

test('NG15: the same explicit completion state drives both roles, independent of follow-up buttons',()=>{
 for(const role of ['client','coach'])for(const [overrides,status] of [[{},'confirmed'],[{syncStatus:'pending'},'pending'],[{pendingOperationIds:['op']},'pending'],[{syncStatus:'rejected'},'unconfirmed'],[{syncStatus:'conflict'},'unconfirmed'],[{serverConfirmed:false},'unconfirmed']]){
  const html=renderGuidedExecution({execution:fixture(overrides),session,catalog,role});
  assert.match(html,new RegExp(`data-session-completion-state="${status}"`));
  if(status==='unconfirmed')assert.match(html,/requiere revisión de sincronización/i);
 }
});
