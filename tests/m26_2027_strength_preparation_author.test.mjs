import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise,addTrainingGroup,updateSessionBlock,acceptSessionPreview,buildPublishSessionCommand} from '../src/m26/workflows/session-builder.js';
import {prepareStrengthNote,renderStrengthPreparationAuthoring} from '../src/m26/workflows/strength-load-ui.js';
import {renderSessionBuilder} from '../src/m26/workflows/session-ui.js';
import {createExecution} from '../src/m26/workflows/session-execution.js';
const catalog=createExerciseCatalog(JSON.parse(readFileSync(new URL('../baseline_m25_2/exercise-catalog-m25.json',import.meta.url))));
const bar=catalog.list().find(x=>x.equipment==='barra');
const other=catalog.list().find(x=>x.id!==bar.id&&x.equipment==='barra');
function fixture(group=false){
 const draft=createSessionDraft({clientId:'c1'});if(group)addTrainingGroup(draft,'biserie');
 addCatalogExercise(draft,bar.id,catalog,{reps:'10',sets:3,plannedLoad:'40 kg',plannedWarmupMinutes:'5',prescriptionNotes:'Mantener técnica'});
 if(group)addCatalogExercise(draft,other.id,catalog,{reps:'10',plannedWarmupMinutes:'6',prescriptionNotes:'Otra indicación'});
 const block=draft.blocks[0];return {draft,catalog,blockId:block.id,exerciseId:bar.id,existingNotes:'Mantener técnica',rows:[{reps:'10',load:'barra vacía'},{reps:'6',load:'30 kg'}]};
}
test('structured authoring preserves existing notes and does not mutate the draft until explicit application',()=>{
 const x=fixture(),before=JSON.stringify(x.draft),result=prepareStrengthNote(x);
 assert.deepEqual(result,{ok:true,value:'Mantener técnica\nSeries de aproximación: 10 × barra vacía; 6 × 30 kg.'});
 assert.equal(JSON.stringify(x.draft),before);
 updateSessionBlock(x.draft,{...x,field:'prescriptionNotes',value:result.value});
 acceptSessionPreview(x.draft,catalog);assert.match(JSON.stringify(buildPublishSessionCommand(x.draft,catalog)),/Series de aproximación: 10 × barra vacía; 6 × 30 kg/u);
 const execution=createExecution({session:x.draft,clientId:'c1'});assert.equal(execution.queue[0].sets,3);assert.equal(execution.queue[0].prescription.plannedLoad,'40 kg');assert.deepEqual(execution.results,{});
});
test('grouped authoring is scoped to the exact exercise and never edits sibling notes',()=>{
 const x=fixture(true),result=prepareStrengthNote(x);assert.equal(result.ok,true);
 updateSessionBlock(x.draft,{...x,field:'prescriptionNotes',value:result.value});
 assert.equal(x.draft.blocks[0].prescriptions[other.id].prescriptionNotes,'Otra indicación');
 assert.equal(prepareStrengthNote({...x,exerciseId:other.id}).reason,'scope');
 assert.equal(prepareStrengthNote({...x,exerciseId:'unknown'}).reason,'scope');
 assert.equal(prepareStrengthNote({...x,existingNotes:result.value}).reason,'duplicate');
});
test('invalid rows, duplicate instructions, missing duration and note capacity fail closed',()=>{
 const x=fixture();for(const rows of [[],[{reps:'0',load:'20 kg'}],[{reps:'1.5',load:'20 kg'}],[{reps:'10',load:''}],[{reps:'',load:'20 kg'}],[{reps:'10',load:'<script>'}],[{reps:'10',load:'20\nkg'}],Array.from({length:5},()=>({reps:'5',load:'20 kg'}))])assert.equal(prepareStrengthNote({...x,rows}).reason,'rows');
 assert.equal(prepareStrengthNote({...x,existingNotes:'stale'}).reason,'scope');
 x.draft.blocks[0].plannedWarmupMinutes='';assert.equal(prepareStrengthNote(x).reason,'duration');
 x.draft.blocks[0].plannedWarmupMinutes='5';x.draft.blocks[0].prescriptionNotes='x'.repeat(990);assert.equal(prepareStrengthNote({...x,existingNotes:'x'.repeat(990)}).reason,'capacity');
 x.draft.previewAccepted=true;assert.equal(prepareStrengthNote(x).reason,'scope');
});
test('authoring is rendered only for coach strength and has no execution or persistence controls',()=>{
 const x=fixture();const html=renderSessionBuilder({draft:x.draft,catalog,role:'coach'});
 assert.match(html,/data-preparation-author/u);assert.equal((html.match(/data-preparation-reps/g)||[]).length,4);
 assert.doesNotMatch(renderSessionBuilder({draft:x.draft,catalog,role:'client'}),/data-preparation-author/u);
 const panel=renderStrengthPreparationAuthoring({blockId:'b',exerciseId:'e',exercise:bar,prescription:{measurementProfile:'strength'},role:'coach'});
 assert.doesNotMatch(panel,/data-set-field|data-session-block-field|data-session-action/u);
 assert.equal(renderStrengthPreparationAuthoring({role:'coach',blockId:'b',exerciseId:'e',exercise:{measurementProfile:'endurance'}}),'');
});

test('delegated controller uses only the current coach draft and normal autosave path',async()=>{
 const {createSessionController}=await import('../src/m26/workflows/session-controller.js');
 const x=fixture(),status={textContent:''},saved=[],listeners=[];
 const note={value:x.existingNotes,getAttribute(key){return key==='data-block-id'?x.blockId:null;}};
 const reps={value:'10'},load={value:'20 kg'};
 const row={querySelector(s){return s==='[data-preparation-reps]'?reps:load;}};
 const builder={getAttribute(s){return s==='data-preparation-draft-id'?x.draft.id:s==='data-preparation-client-id'?x.draft.clientId:null;}};
 const panel={getAttribute(s){return s==='data-preparation-block-id'?x.blockId:s==='data-preparation-exercise-id'?x.exerciseId:null;},closest:()=>builder,parentElement:{querySelector:()=>note},querySelector:s=>s==='[data-preparation-append]'?button:status,querySelectorAll(s){return s==='.m26-preparation-author-row'?[row]:[reps,load];}};
 const attrs=new Map();const button={closest:()=>panel,getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v)};
 const root={addEventListener(type,fn,capture){listeners.push({type,fn,capture});},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];},contains:n=>n===panel};
 const inert={addEventListener(){},removeEventListener(){}};
 const context={draft:x.draft,catalog,actor:{role:'client',userId:'coach-1'},autosaveDraft:d=>saved.push(structuredClone(d))};
 const c=createSessionController({root,getContext:()=>context,render:()=>{},lifecycleTarget:inert,visibilityTarget:inert,liveTelemetryController:{stop:async()=>{}},autosaveDelayMs:25});
 c.mount();const click=listeners.find(l=>l.type==='click'&&!l.capture).fn;
 const event={target:{closest:s=>s==='[data-preparation-append]'?button:null},preventDefault(){}};
 await click(event);assert.equal(x.draft.blocks[0].prescriptionNotes,x.existingNotes);assert.equal(saved.length,0);
 context.actor.role='coach';context.actor.userId='';await click(event);assert.equal(saved.length,0);
 context.actor.userId='coach-1';note.value='stale';await click(event);assert.match(status.textContent,/borrador actual/u);assert.equal(x.draft.blocks[0].prescriptionNotes,x.existingNotes);
 note.value=x.existingNotes;await click(event);assert.match(note.value,/10 × 20 kg/u);assert.equal(x.draft.blocks[0].prescriptionNotes,note.value);assert.equal(x.draft.blocks[0].plannedLoad,'40 kg');assert.equal(reps.value,'10');assert.equal(load.value,'20 kg');assert.match(button.textContent,/Actualizar/u);
 reps.value='8';load.value='25 kg';await click(event);assert.match(note.value,/8 × 25 kg/u);assert.doesNotMatch(note.value,/10 × 20 kg/u);assert.match(status.textContent,/actualizadas/u);
 await c.flushAutosave();assert.equal(saved.length,1);assert.equal(saved[0].blocks[0].prescriptionNotes,note.value);c.destroy();
});
test('uncommitted open panel fields restore only for identical draft and unchanged notes/duration',async()=>{
 const {capturePreparationAuthoring,restorePreparationAuthoring}=await import('../src/m26/workflows/strength-load-ui.js');
 const x=fixture();const note={value:x.existingNotes},duration={value:'5'};
 function view(values){
  const inputs=Array.from({length:8},(_,i)=>({value:values[i]||'',focus(){this.focused=true;}}));
  const panel={open:true,getAttribute:key=>key==='data-preparation-block-id'?x.blockId:x.exerciseId,parentElement:{querySelector:s=>s.includes('prescriptionNotes')?note:duration},querySelectorAll:()=>inputs,ownerDocument:{activeElement:inputs[1]}};
  const builder={getAttribute:key=>key==='data-preparation-draft-id'?x.draft.id:x.draft.clientId,querySelectorAll:()=>[panel]};
  return {root:{querySelector:()=>builder},panel,inputs};
 }
 const a=view(['10','20 kg']),snap=capturePreparationAuthoring(a.root,x.draft),b=view([]);
 b.panel.open=false;assert.equal(restorePreparationAuthoring(b.root,x.draft,snap),1);assert.equal(b.inputs[1].value,'20 kg');assert.equal(b.inputs[1].focused,true);assert.equal(b.panel.open,true);
 duration.value='6';const c=view([]);assert.equal(restorePreparationAuthoring(c.root,x.draft,snap),0);assert.equal(c.inputs[0].value,'');
 duration.value='5';assert.equal(restorePreparationAuthoring(c.root,{...x.draft,id:'different'},snap),0);
});

test('explicit replacement edits only the matching structured preparation line, never professional prose or main work',()=>{
 const x=fixture(),first=prepareStrengthNote(x);
 updateSessionBlock(x.draft,{...x,field:'prescriptionNotes',value:first.value});
 const line=first.value.split('\n').at(-1),rows=[{reps:'8',load:'25 kg'},{reps:'4',load:'35 kg'}];
 const result=prepareStrengthNote({...x,existingNotes:first.value,rows,replaceLine:line});
 assert.deepEqual(result,{ok:true,value:'Mantener técnica\nSeries de aproximación: 8 × 25 kg; 4 × 35 kg.'});
 assert.equal(x.draft.blocks[0].prescriptionNotes,first.value);
 assert.equal(prepareStrengthNote({...x,existingNotes:first.value,rows,replaceLine:'stale'}).reason,'scope');
 assert.equal(prepareStrengthNote({...x,existingNotes:first.value,rows}).reason,'duplicate');
 assert.equal(x.draft.blocks[0].sets,3);assert.equal(x.draft.blocks[0].plannedLoad,'40 kg');
});
test('recognizable saved series are prefilled only for one unambiguous final line; legacy instructions remain intact',()=>{
 const x=fixture(),first=prepareStrengthNote(x);updateSessionBlock(x.draft,{...x,field:'prescriptionNotes',value:first.value});
 const html=renderSessionBuilder({draft:x.draft,catalog,role:'coach'});
 assert.match(html,/data-preparation-replace-line="Series de aproximación: 10 × barra vacía; 6 × 30 kg\."/u);
 assert.match(html,/value="barra vacía" data-preparation-load/u);assert.match(html,/Actualizar series de aproximación/u);
 for(const notes of ['Series de aproximación: según tolerancia','Series de aproximación: 5 × 20 kg.\nNo aumentar','Series de aproximación: 5 × 20 kg.\nWarm-up sets: 6 × 30 kg.']){
  updateSessionBlock(x.draft,{...x,field:'prescriptionNotes',value:notes});
  assert.doesNotMatch(renderSessionBuilder({draft:x.draft,catalog,role:'coach'}),/data-preparation-replace-line=/u);
  assert.equal(prepareStrengthNote({...x,existingNotes:notes,replaceLine:notes.split('\n').at(-1)}).reason,'scope');
 }
});
test('new preparation loads cannot inject another serialized row or control characters',()=>{
 const x=fixture();
 assert.equal(prepareStrengthNote({...x,rows:[{reps:'10',load:'20 kg; 6 × 30 kg'}]}).reason,'rows');
 assert.equal(prepareStrengthNote({...x,rows:[{reps:'10',load:'2 × 10 kg'}]}).ok,true);
 assert.equal(prepareStrengthNote({...x,rows:[{reps:'10',load:'20\u2028kg'}]}).reason,'rows');
});

test('grouped replacement preserves sibling prescriptions and retains the original language of the saved line',()=>{
 const x=fixture(true),notes='Mantener técnica\nWarm-up sets: 10 × empty bar.';
 updateSessionBlock(x.draft,{...x,field:'prescriptionNotes',value:notes});
 const result=prepareStrengthNote({...x,existingNotes:notes,replaceLine:'Warm-up sets: 10 × empty bar.',rows:[{reps:'5',load:'30 kg'}]});
 assert.deepEqual(result,{ok:true,value:'Mantener técnica\nWarm-up sets: 5 × 30 kg.'});
 updateSessionBlock(x.draft,{...x,field:'prescriptionNotes',value:result.value});
 assert.equal(x.draft.blocks[0].prescriptions[other.id].prescriptionNotes,'Otra indicación');
 assert.equal(prepareStrengthNote({...x,existingNotes:result.value,replaceLine:'Warm-up sets: 10 × empty bar.'}).reason,'scope');
});
