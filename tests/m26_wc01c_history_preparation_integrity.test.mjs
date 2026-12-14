import test from 'node:test';
import assert from 'node:assert/strict';
import * as builder from '../src/m26/workflows/session-builder.js';
import * as controller from '../src/m26/workflows/session-controller.js';
import {metricPrescriptionSummary} from '../src/m26/exercises/measurement-profiles.js';

const {exerciseMemoryDraftSuggestion:suggest,applyExerciseMemorySuggestion:apply}=builder;
const {captureExerciseMemoryReuseIntent:capture,exerciseMemoryReuseIntentMatches:matches}=controller;
const memory=(sets,extra={})=>({latest:{sets,setCount:sets.length,...extra}});
const individual=()=>({id:'draft-1',clientId:'client-1',status:'draft',previewAccepted:true,blocks:[{id:'block-1',type:'exercise',exerciseId:'ex-1',sets:3,reps:'8–12',plannedLoad:'20 kg',restSeconds:90,targetRpe:7,targetRir:3}]});
const group=()=>({...individual(),blocks:[{id:'block-1',type:'circuito',exerciseIds:['ex-1','ex-2'],rounds:4,prescriptions:{'ex-1':{measurementProfile:'strength',reps:'8',plannedLoad:'20 kg',restSeconds:45,targetRpe:7,targetRir:3},'ex-2':{reps:'12'}}}]});
const action=(d,reference)=>apply(d,{blockId:'block-1',exerciseId:'ex-1',...reference});
const unchanged=(d,callback,code)=>{const before=structuredClone(d);assert.throws(callback,code);assert.deepEqual(d,before);};

test('WC01C selects only observed rows and does not claim an uncertain count',()=>{
  const m=memory([{reps:8,load:{raw:'20 kg'}},{reps:10,load:{raw:'25 kg'},skipped:true},{seconds:90,serverConfirmed:false},{reps:30,status:'pending'}]);
  const before=structuredClone(m);
  assert.deepEqual(suggest(m),{sets:null,reps:'8',plannedLoad:'20 kg'});
  assert.deepEqual(m,before);
});
test('WC01C pending exposure and entirely skipped rows cannot seed a draft',()=>{
  assert.equal(suggest(memory([{reps:9}],{status:'pending'})),null);
  assert.equal(suggest(memory([{reps:8,completed:false},{seconds:20,status:'omitida'}])),null);
});
test('WC01C no fabricated numeric work or object load',()=>{
  const m=memory([{reps:'0x10',seconds:false,load:{raw:{value:20}}}],{setCount:null});
  assert.equal(suggest(m),null);
  assert.deepEqual(suggest(memory([{reps:0,load:{raw:'0 kg'}}])),{sets:1,reps:'0',plannedLoad:'0 kg'});
});
test('WC01C last observed set never combines with a different historical load',()=>{
  assert.deepEqual(suggest(memory([{reps:8,load:{raw:'40 kg'}},{reps:10}])),{sets:2,reps:'10',plannedLoad:''});
  assert.deepEqual(suggest(memory([{seconds:35}])),{sets:1,reps:'35 s',plannedLoad:''});
});
test('WC01C ownerless legacy load-only reference is preserved',()=>{
  assert.deepEqual(suggest({latest:{lastLoad:{raw:'15 kg'}}}),{sets:null,reps:'',plannedLoad:'15 kg'});
  const d=individual();action(d,{memory:{latest:{lastLoad:{raw:'15 kg'}}}});assert.equal(d.blocks[0].plannedLoad,'15 kg');assert.equal(d.previewAccepted,false);
});
test('WC01C invalid direct payload is atomic and never changes a reviewed draft',()=>{
  for(const suggestion of [{sets:101,reps:'8'},{sets:true,reps:'8'},{sets:2.5},{sets:'0x10'},{reps:12},{plannedLoad:{}},{reps:'x'.repeat(41)},{plannedLoad:'x'.repeat(81)},{reps:'8\n9'},{sets:null,reps:'',plannedLoad:''}]){
    const d=individual();unchanged(d,()=>action(d,{suggestion}),/M26_SESSION_MEMORY_REFERENCE_UNAVAILABLE/);
  }
});
test('WC01C canonical exposure conflicts fail without editing the draft',()=>{
  const canonical={source:'sessionExecutions.results',clientId:'client-1',exerciseId:'ex-1',latest:{clientId:'client-1',exerciseId:'ex-1',sets:[{reps:10}],setCount:1}};
  for(const m of [{...canonical,clientId:'wrong'},{...canonical,latest:{...canonical.latest,clientId:'wrong'}},{...canonical,latest:{...canonical.latest,exerciseId:'wrong'}},{...canonical,latest:{...canonical.latest,clientId:null}}]){
    const d=individual();unchanged(d,()=>action(d,{memory:m}),/M26_SESSION_MEMORY_REFERENCE_MISMATCH/);
  }
  const d=individual();action(d,{memory:canonical});assert.equal(d.blocks[0].reps,'10');assert.equal(d.blocks[0].restSeconds,90);
});
test('WC01C set-count-only reference cannot give a false circuit success',()=>{
  const d=group();unchanged(d,()=>action(d,{suggestion:{sets:3,reps:'',plannedLoad:''}}),/M26_SESSION_MEMORY_REFERENCE_UNAVAILABLE/);
});
test('WC01C valid history edits only intended fields, preserves effort and invalidates preview',()=>{
  const d=individual();action(d,{suggestion:{sets:'4',reps:'10',plannedLoad:'30 kg'}});
  assert.equal(d.blocks[0].sets,4);assert.equal(d.blocks[0].reps,'10');assert.equal(d.blocks[0].plannedLoad,'30 kg');assert.equal(d.blocks[0].restSeconds,90);assert.equal(d.blocks[0].targetRpe,7);assert.equal(d.blocks[0].targetRir,3);assert.equal(d.previewAccepted,false);
  const g=group();action(g,{suggestion:{sets:8,reps:'12',plannedLoad:'22 kg'}});assert.equal(g.blocks[0].rounds,4);assert.equal(g.blocks[0].prescriptions['ex-1'].reps,'12');assert.equal(g.blocks[0].prescriptions['ex-1'].restSeconds,45);assert.equal(g.blocks[0].prescriptions['ex-2'].reps,'12');assert.equal(g.previewAccepted,false);
});
function fixture({d=individual(),role='coach'}={}){
  const context={draft:d,actor:{userId:'coach-1',role},commandBus:{}};
  const attrs={'data-block-id':'block-1','data-exercise-id':'ex-1','data-reference-sets':'4','data-reference-reps':'10','data-reference-load':'30 kg'};
  const scope={'data-preparation-draft-id':d.id,'data-preparation-client-id':d.clientId};
  const button={getAttribute:k=>attrs[k]??null,closest:s=>s==='[data-session-builder-workbench-v2]'?{getAttribute:k=>scope[k]??null}:null};
  return {context,attrs,scope,button};
}
test('WC01C immutable intent captures the rendered reference before async persistence',()=>{
  const h=fixture(),intent=capture(h.context,h.button);assert.ok(intent);assert.ok(Object.isFrozen(intent.suggestion));
  h.attrs['data-reference-reps']='99';assert.equal(intent.suggestion.reps,'10');assert.equal(matches(intent,h.context),true);
});
test('WC01C stale client/draft DOM, missing block and unsupported role rejected',()=>{
  for(const key of ['data-preparation-draft-id','data-preparation-client-id']){const h=fixture();h.scope[key]='other';assert.equal(capture(h.context,h.button),null);}
  const h=fixture();h.attrs['data-exercise-id']='other';assert.equal(capture(h.context,h.button),null);
  const c=fixture({role:'client'});assert.equal(capture(c.context,c.button),null);
  const a=fixture({role:'admin'});assert.ok(capture(a.context,a.button));
});
test('WC01C rejects owner, client, role, command bus and object changes after await',()=>{
  for(const alter of [c=>{c.actor.userId='other';},c=>{c.actor.role='client';},c=>{c.actor.clientId='other';},c=>{c.draft.clientId='other';},c=>{c.draft.id='other';},c=>{c.draft=structuredClone(c.draft);},c=>{c.commandBus={};},c=>{c.execution={};},c=>{c.draft.blocks[0].reps='15';},c=>{c.draft.status='published';}]){
    const h=fixture(),intent=capture(h.context,h.button);alter(h.context);assert.equal(matches(intent,h.context),false);
  }
});
test('WC01C harmless revision and unrelated block updates do not invalidate intended reference',()=>{
  const h=fixture(),intent=capture(h.context,h.button);h.context.draft.revision=2;h.context.draft.blocks.push({id:'other'});assert.equal(matches(intent,h.context),true);
});
test('WC01C nested group prescription edits invalidate the captured reference',()=>{
  const h=fixture({d:group()}),intent=capture(h.context,h.button);assert.ok(intent);h.context.draft.blocks[0].prescriptions['ex-1'].reps='20';assert.equal(matches(intent,h.context),false);
});
test('WC01C valid duration-only mobility and isometric summaries are explicit',()=>{
  for(const kind of ['mobility','isometric']){
    const exercise={measurementProfile:kind};assert.equal(metricPrescriptionSummary({reps:'',plannedDurationMinutes:'2,5'},exercise),'2,5 min');assert.equal(metricPrescriptionSummary({reps:'30 s',plannedDurationMinutes:3},exercise),'30 s · 3 min');
  }
});
test('WC01C duration summary does not invent invalid, zero or unrelated work',()=>{
  for(const invalid of [null,undefined,'',false,0,-1,'0x10','bad',1441])assert.equal(metricPrescriptionSummary({plannedDurationMinutes:invalid},{measurementProfile:'mobility'}),'Objetivo por concretar');
  assert.equal(metricPrescriptionSummary({reps:'8',plannedDurationMinutes:5},{measurementProfile:'strength'}),'8');
  assert.equal(metricPrescriptionSummary({plannedDurationMinutes:'5'},{measurementProfile:'endurance'}),'5 min');
});
