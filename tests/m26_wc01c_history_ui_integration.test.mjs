import test from 'node:test';
import assert from 'node:assert/strict';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise,addTrainingGroup,closeTrainingGroup} from '../src/m26/workflows/session-builder.js';
import {renderSessionBuilder} from '../src/m26/workflows/session-ui.js';
import {createSessionController} from '../src/m26/workflows/session-controller.js';
const catalog=createExerciseCatalog([{id:'a',name_es:'Sentadilla',measurementProfile:'strength'},{id:'b',name_es:'Remo',measurementProfile:'strength'}]);
const memory={latest:{setCount:3,sets:[]}};
function draft(group=false){const d=createSessionDraft({clientId:'c1'});if(group)addTrainingGroup(d,'biserie');addCatalogExercise(d,'a',catalog);if(group){addCatalogExercise(d,'b',catalog);closeTrainingGroup(d);}return d;}
test('WC01C actual builder hides only the inapplicable group history action',()=>{
 const opts={catalog,role:'coach',exerciseMemoryFor:()=>memory};
 const solo=renderSessionBuilder({...opts,draft:draft()});const grouped=renderSessionBuilder({...opts,draft:draft(true)});
 assert.match(solo,/data-session-action="reuse-exercise-memory"/);assert.doesNotMatch(grouped,/data-session-action="reuse-exercise-memory"/);assert.match(grouped,/data-exercise-memory="builder"/);
 const withReps=renderSessionBuilder({...opts,draft:draft(true),exerciseMemoryFor:()=>({latest:{setCount:3,sets:[{reps:8}]}})});assert.match(withReps,/data-session-action="reuse-exercise-memory"/);
});
function harness(){
 const listeners=[],errors=[];const d=draft();const b=d.blocks[0];const builder={getAttribute:k=>({'data-preparation-draft-id':d.id,'data-preparation-client-id':d.clientId})[k]??null};
 const attrs=new Map(Object.entries({'data-session-action':'reuse-exercise-memory','data-block-id':b.id,'data-exercise-id':'a','data-reference-sets':'4','data-reference-reps':'10','data-reference-load':'30 kg'}));
 const button={disabled:false,getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),closest:s=>s==='[data-session-builder-workbench-v2]'?builder:null};
 const root={dataset:{},addEventListener:(type,fn,capture=false)=>listeners.push({type,fn,capture}),removeEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],contains:()=>true};
 const ctx={draft:d,catalog,actor:{userId:'owner',role:'coach'},role:'coach',actionState:{status:'idle'},clearTemplateUndo(){}};
 const controller=createSessionController({root,getContext:()=>({...ctx}),render:()=>{},onError:e=>errors.push(e),liveTelemetryController:{start:async()=>{},pause:async()=>{},resume:async()=>{},stop:async()=>{}},lifecycleTarget:{addEventListener(){},removeEventListener(){}},visibilityTarget:{visibilityState:'visible',addEventListener(){},removeEventListener(){}}});controller.mount();
 const click=()=>listeners.find(x=>x.type==='click'&&!x.capture).fn({target:{closest:s=>s==='[data-session-action]'?button:null},preventDefault(){}});
 return {d,b,ctx,attrs,errors,controller,click};
}
test('WC01C real delegated history action uses original reference, not changed DOM attributes',async()=>{const h=harness();try{const pending=h.click();h.attrs.set('data-reference-reps','99');await pending;assert.equal(h.b.reps,'10');assert.equal(h.b.sets,4);assert.equal(h.b.plannedLoad,'30 kg');}finally{h.controller.destroy();}});
test('WC01C real delegated history action refuses a changed block during async flush',async()=>{const h=harness();try{const pending=h.click();h.b.reps='15';await pending;assert.equal(h.b.reps,'15');assert.notEqual(h.b.plannedLoad,'30 kg');assert.ok(h.errors.some(e=>e.message==='M26_SESSION_ACTION_OWNER_CHANGED'));}finally{h.controller.destroy();}});
