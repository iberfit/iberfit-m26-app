import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExercisePerformanceMemory} from '../src/m26/engagement/exercise-performance-engine-core.js';
import {coachStrengthRangeProposal} from '../src/m26/workflows/coach-progression-review.js';
const exercise={id:'sq',name_es:'Sentadilla',measurementProfile:'strength'};
const context={variantId:'standard',equipmentId:'barra-a',loadBasis:'total',side:'bilateral',loadUnit:'kg'};
const plan={sets:2,reps:'8–15',plannedLoad:'20 kg',targetRpe:8,targetRir:2};
const state=()=>({identity:{id:'coach-1',role:'coach'},collections:{clients:[{id:'c'}],sessionExecutions:[8,10,12].map((reps,i)=>({id:'ex-'+i,clientId:'c',status:'completed',syncStatus:'clean',completedAt:new Date(Date.UTC(2026,10,i+1)).toISOString(),results:[1,2].map(setNumber=>({exerciseId:'sq',setNumber,reps,load:'20 kg',rpe:8-i*.5,rir:3,...context}))}))}});
const memory=s=>buildExercisePerformanceMemory(s,'c','sq',{now:new Date('2026-12-08T00:00:00Z')});
test('EX09 numerical proposal refuses unfinished or conflicting evidence excluded from memory',()=>{
 const m=memory(state());assert.ok(coachStrengthRangeProposal(m,exercise,plan));
 for(const field of ['excludedUnconfirmedExposures','excludedConflictingExposures'])assert.equal(coachStrengthRangeProposal({...m,[field]:1},exercise,plan),null);
});
test('EX09 numerical proposal refuses historical work that also records duration or distance',()=>{
 for(const patch of [{seconds:60},{distanceM:10}]){const s=state();Object.assign(s.collections.sessionExecutions[0].results[0],patch);assert.equal(coachStrengthRangeProposal(memory(s),exercise,plan),null);}
});
test('EX09 numerical proposal refuses contradictory explicit resistance unit',()=>{
 const s=state();for(const execution of s.collections.sessionExecutions)for(const row of execution.results)row.loadUnit='lb';
 assert.equal(coachStrengthRangeProposal(memory(s),exercise,plan),null);
});
test('EX09 numerical proposal refuses repeated or discontinuous set numbers',()=>{
 for(const setNumber of [1,3]){const s=state();for(const execution of s.collections.sessionExecutions)execution.results[1].setNumber=setNumber;assert.equal(coachStrengthRangeProposal(memory(s),exercise,plan),null);}
});

import {coachStrengthDraftDecision} from '../src/m26/workflows/coach-progression-review.js';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise,acceptSessionPreview,buildPublishSessionCommand} from '../src/m26/workflows/session-builder.js';
import {renderSessionBuilder} from '../src/m26/workflows/session-ui.js';
import {createSessionController} from '../src/m26/workflows/session-controller.js';
const catalog=createExerciseCatalog([{...exercise,pattern:'sentadilla',equipment:'barra',difficulty:'inicial',intent:'fuerza'}]);
function fixture(){
 const s=state(),draft=createSessionDraft({clientId:'c'});
 addCatalogExercise(draft,'sq',catalog,plan);const block=draft.blocks[0];
 const decision=coachStrengthDraftDecision(memory(s),{...catalog.get('sq'),measurementProfile:block.measurementProfile},block);
 return {s,draft,block,decision};
}
test('EX09 review renders exact scoped facts and does not apply without explicit action',()=>{
 const f=fixture(),before=structuredClone(f.draft);assert.ok(f.decision);
 const html=renderSessionBuilder({draft:f.draft,catalog,role:'coach',exerciseMemoryFor:()=>memory(f.s)});
 assert.match(html,/data-progression-choice="apply"/);assert.match(html,/data-progression-choice="keep"/);assert.match(html,/barra-a/);assert.match(html,/data-progression-context-confirm/);
 assert.doesNotMatch(renderSessionBuilder({draft:f.draft,catalog,role:'client',exerciseMemoryFor:()=>memory(f.s)}),/data-progression-choice/);
 assert.deepEqual(f.draft,before);
});
test('EX09 exact review evidence changes on updated history or prescription, not historical private notes',()=>{
 const f=fixture(),m=memory(f.s),current=()=>coachStrengthDraftDecision(memory(f.s),exercise,f.block);
 const key=f.decision.key;assert.equal(current().key,key);
 f.s.collections.sessionExecutions[0].results[0].notes='private note';assert.equal(current().key,key);assert.doesNotMatch(key,/private note/);
 f.s.collections.sessionExecutions[0].results[0].rir=4;assert.notEqual(current().key,key);
 assert.notEqual(coachStrengthDraftDecision(m,exercise,{...f.block,restSeconds:90}).key,key);
 assert.equal(coachStrengthDraftDecision(m,{...exercise,id:'other'},f.block),null);
});
function mountFixture(f){
 const {s,draft,block,decision}=f,listeners=[],saved=[],status={textContent:''},checkbox={checked:false};
 const field={value:block.reps,getAttribute:key=>key==='data-block-id'?block.id:null};
 const builder={getAttribute:key=>key==='data-preparation-draft-id'?draft.id:key==='data-preparation-client-id'?draft.clientId:null};
 const blockElement={getAttribute:key=>key==='data-block-id'?block.id:null,querySelector:()=>field};
 let key=decision.key,choice='apply';
 const button={getAttribute:()=>choice,closest:()=>panel},keep={},panel={
   getAttribute:k=>k==='data-progression-exercise'?'sq':k==='data-progression-evidence'?key:null,
   closest:k=>k==='[data-session-builder-workbench-v2]'?builder:blockElement,
   querySelector:k=>k==='[data-progression-status]'?status:checkbox,
   querySelectorAll:()=>[button,keep,checkbox],
 };
 const root={addEventListener(type,fn,capture){listeners.push({type,fn,capture});},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];},contains:n=>n===panel};
 const inert={addEventListener(){},removeEventListener(){}};
 const context={draft,catalog,actor:{role:'coach',userId:'coach-1'},autosaveDraft:d=>saved.push(structuredClone(d))};
 const controller=createSessionController({root,getContext:()=>context,getSessionEntryState:()=>s,render:()=>{},lifecycleTarget:inert,visibilityTarget:inert,liveTelemetryController:{stop:async()=>{}},autosaveDelayMs:25});controller.mount();
 const click=listeners.find(l=>l.type==='click'&&!l.capture).fn;
 return {context,controller,status,checkbox,field,button,keep,saved,setKey:k=>{key=k},click:(kind='apply')=>{choice=kind;return click({target:{closest:k=>k==='[data-progression-choice]'?button:null},preventDefault(){}})}};
}
test('EX09 controller confirms explicit decision, revalidates current scoped history, changes only reps and persists through existing draft autosave',async()=>{
 const f=fixture(),x=mountFixture(f),original=structuredClone(f.block);
 try{
  await x.click();assert.match(x.status.textContent,/Confirma el contexto/);assert.deepEqual(f.block,original);
  x.checkbox.checked=true;x.context.actor.role='client';await x.click();assert.deepEqual(f.block,original);
  x.context.actor.role='coach';f.s.identity.id='another';await x.click();assert.deepEqual(f.block,original);
  f.s.identity.id='coach-1';f.s.selectedClientId='foreign';await x.click();assert.deepEqual(f.block,original);
  delete f.s.selectedClientId;x.field.value='9';await x.click();assert.deepEqual(f.block,original);
  x.field.value=original.reps;x.setKey('stale');await x.click();assert.match(x.status.textContent,/ya no coincide/);assert.deepEqual(f.block,original);
  x.setKey(f.decision.key);f.s.collections.sessionExecutions[0].results[0].rir=4;await x.click();assert.deepEqual(f.block,original);
  f.s.collections.sessionExecutions[0].results[0].rir=3;await x.click();assert.equal(f.block.reps,'13');assert.deepEqual(f.block,{...original,reps:'13'});assert.equal(x.field.value,'13');assert.equal(x.button.disabled,true);
  await x.controller.flushAutosave();assert.equal(x.saved.length,1);assert.deepEqual(x.saved[0].blocks[0],f.block);
  acceptSessionPreview(f.draft,catalog);assert.match(JSON.stringify(buildPublishSessionCommand(f.draft,catalog)),/"reps":"13"/);
 }finally{x.controller.destroy();}
});
test('EX09 keeping range is not a prescription write and does not require acceptance',async()=>{
 const f=fixture(),x=mountFixture(f),before=structuredClone(f.draft);try{await x.click('keep');assert.deepEqual(f.draft,before);assert.match(x.status.textContent,/Se mantiene/);assert.equal(x.button.disabled,true);await x.controller.flushAutosave();assert.equal(x.saved.length,0);}finally{x.controller.destroy();}
});
