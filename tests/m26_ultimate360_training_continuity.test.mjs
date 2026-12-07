import test from 'node:test';
import assert from 'node:assert/strict';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise} from '../src/m26/workflows/session-builder.js';
import {createExecution,startExecution} from '../src/m26/workflows/session-execution.js';
import {historicalExerciseNotes,renderGuidedExecution,renderSessionBuilder,scopedSessionExerciseMemory} from '../src/m26/workflows/session-ui.js';
import {buildExercisePerformanceMemory} from '../src/m26/engagement/exercise-performance-engine-core.js';
const catalog=createExerciseCatalog([{id:'sq',name_es:'Sentadilla',pattern:'sentadilla',equipment:'mancuernas',difficulty:'inicial',intent:'fuerza'}]);
const context={clientId:'c',exerciseId:'sq'};
const row=(notes)=>({exerciseId:'sq',setNumber:1,reps:10,load:'20 kg',rpe:7,notes});
const entry=(id,clientId,day,notes,syncStatus='clean')=>({id,clientId,status:'completed',syncStatus,completedAt:'2026-11-'+day+'T10:00:00Z',results:[row(notes)]});
const state={collections:{sessionExecutions:[
 entry('older','c','01','Banco 4 <script>'),
 entry('newest','c','02',''),
 entry('pending','c','03','NO PENDING','pending'),
 entry('foreign','other','04','NO FOREIGN'),
]}};
const memory=()=>buildExercisePerformanceMemory(state,'c','sq',{now:new Date('2026-12-01T00:00:00Z')});
test('latest historical note retains original confirmed date and excludes pending and foreign records',()=>{
 const m=memory();
 const note=historicalExerciseNotes(m,context);
 assert.equal(note.completedAt,'2026-11-01T10:00:00Z');
 assert.deepEqual(note.notes,[{setNumber:1,text:'Banco 4 <script>'}]);
 assert.equal(historicalExerciseNotes(m,{clientId:'other',exerciseId:'sq'}),null);
 assert.equal(historicalExerciseNotes(m,{clientId:'c',exerciseId:'other'}),null);
 assert.equal(historicalExerciseNotes({...m,source:'unknown'},context),null);
});
test('Coach sees escaped historical notes in builder and live workout, never on Client surface',()=>{
 const draft=createSessionDraft({clientId:'c'});
 addCatalogExercise(draft,'sq',catalog,{sets:2,reps:'10'});
 const execution=createExecution({session:draft,clientId:'c',executionId:'live'});
 startExecution(execution,{actor:{role:'coach',id:'coach'}});
 const exerciseMemoryFor=()=>memory();
 const builder=renderSessionBuilder({draft,catalog,role:'coach',exerciseMemoryFor});
 const live=renderGuidedExecution({execution,session:draft,catalog,role:'coach',exerciseMemoryFor});
 const client=renderGuidedExecution({execution,session:draft,catalog,role:'client',exerciseMemoryFor});
 for(const html of [builder,live]){
   assert.match(html,/data-coach-historical-exercise-notes/);
   assert.match(html,/Banco 4 &lt;script&gt;/);
   assert.doesNotMatch(html,/NO PENDING|NO FOREIGN|Banco 4 <script>/);
 }
 assert.doesNotMatch(client,/data-coach-historical-exercise-notes|Banco 4/);
 assert.equal(execution.activeSetDraft,undefined);
});

test('MASTERY workout memory rejects foreign client or exercise before rendering reference actions',()=>{
 const m=memory();
 assert.equal(scopedSessionExerciseMemory(m,'c','sq'),m);
 assert.equal(scopedSessionExerciseMemory({...m,clientId:'foreign'},'c','sq'),null);
 assert.equal(scopedSessionExerciseMemory({...m,latest:{...m.latest,exerciseId:'foreign'}},'c','sq'),null);
 assert.equal(scopedSessionExerciseMemory({...m,history:[...m.history,{...m.latest,clientId:'foreign'}]},'c','sq'),null);
 const draft=createSessionDraft({clientId:'c'});
 addCatalogExercise(draft,'sq',catalog,{sets:2,reps:'10'});
 const execution=createExecution({session:draft,clientId:'c',executionId:'live'});
 startExecution(execution,{actor:{role:'coach',id:'coach'}});
 const exerciseMemoryFor=()=>({...m,clientId:'foreign'});
 for(const html of [
   renderSessionBuilder({draft,catalog,role:'coach',exerciseMemoryFor}),
   renderGuidedExecution({execution,session:draft,catalog,role:'coach',exerciseMemoryFor})
 ]){
   assert.doesNotMatch(html,/data-exercise-memory="(?:builder|session)"|data-coach-historical-exercise-notes|data-coach-best-comparable-strength|data-session-action="reuse-exercise-memory"/u);
 }
});
test('MASTERY legacy unscoped reference remains available, canonical ownership is required',()=>{
 const legacy={latest:{sets:[{reps:10}]}};
 assert.equal(scopedSessionExerciseMemory(legacy,'c','sq'),legacy);
 assert.equal(scopedSessionExerciseMemory({...legacy,source:'sessionExecutions.results'},'c','sq'),null);
});

test('MASTERY quantified progression stays in Coach planning and never mutates draft or live session',()=>{
 const exerciseContext={variantId:'standard',equipmentId:'machine-a',loadBasis:'total',side:'bilateral',loadUnit:'kg'};
 const entries=[8,10,12].map((reps,index)=>({id:'strength-'+index,clientId:'c',status:'completed',syncStatus:'clean',
  completedAt:new Date(Date.UTC(2026,10,index+1)).toISOString(),results:[1,2].map(setNumber=>({
   exerciseId:'sq',setNumber,reps,load:'20 kg',rpe:8-index*.5,rir:3,...exerciseContext
  }))}));
 const m=buildExercisePerformanceMemory({collections:{sessionExecutions:entries}},'c','sq',{now:new Date('2026-12-01T00:00:00Z')});
 const draft=createSessionDraft({clientId:'c'});
 addCatalogExercise(draft,'sq',catalog,{sets:2,reps:'8-15',plannedLoad:'20 kg',targetRpe:8,targetRir:2});
 const before=structuredClone(draft),exerciseMemoryFor=()=>m;
 const html=renderSessionBuilder({draft,catalog,role:'coach',exerciseMemoryFor});
 assert.match(html,/data-coach-strength-range-proposal/);
 assert.match(html,/2 × 13 reps · 20 kg/);
 assert.deepEqual(draft,before);
 const execution=createExecution({session:draft,clientId:'c',executionId:'live'});
 startExecution(execution,{actor:{role:'coach',id:'coach'}});
 assert.doesNotMatch(renderGuidedExecution({execution,session:draft,catalog,role:'coach',exerciseMemoryFor}),/data-coach-strength-range-proposal/);
});
