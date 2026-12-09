import test from 'node:test';
import assert from 'node:assert/strict';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise} from '../src/m26/workflows/session-builder.js';
import {renderSessionBuilder,renderTemplateIndividualReview} from '../src/m26/workflows/session-ui.js';
import {buildExercisePerformanceMemory} from '../src/m26/engagement/exercise-performance-engine-core.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const catalog=createExerciseCatalog([{id:'a',name_es:'Sentadilla',measurementProfile:'strength'},{id:'b',name_es:'Remo',measurementProfile:'strength'}]);
function fixture(){const draft=createSessionDraft({clientId:'c'});addCatalogExercise(draft,'a',catalog,{sets:3,reps:'10',plannedLoad:'30 kg'});addCatalogExercise(draft,'b',catalog,{sets:2,reps:'8',plannedLoad:'20 kg'});return draft;}
function memory(id='a',clientId='c'){
 const state={identity:{id:'coach',role:'coach'},collections:{clients:[{id:clientId}],sessionExecutions:[{id:'e1',clientId,status:'completed',syncStatus:'clean',completedAt:'2026-12-01T12:00:00Z',results:[{exerciseId:id,setNumber:1,reps:8,load:'22 kg',notes:'PRIVATE NOTE',rpe:7},{exerciseId:id,setNumber:2,reps:9,load:'24 kg',rir:3,notes:'PRIVATE NOTE'}]}]}};
 return buildExercisePerformanceMemory(state,clientId,id,{now:new Date('2026-12-08T12:00:00Z')});
}
const review=(draft,reader,role='coach')=>renderTemplateIndividualReview({draft,catalog,exerciseMemoryFor:reader,role});
test('EX16 renders a distinct current plan and last confirmed set, with no changes or private notes',()=>{
 const draft=fixture(),before=structuredClone(draft);const html=review(draft,id=>id==='a'?memory():null);
 assert.match(html,/Prescripción actual/);assert.match(html,/10 · 30 kg/);assert.match(html,/24 kg · 9 reps · RIR 3/);assert.match(html,/Sin referencia confirmada utilizable/);assert.doesNotMatch(html,/PRIVATE NOTE|22 kg|data-session-action/);assert.deepEqual(draft,before);
 assert.match(html,new RegExp(`data-session-review-block="${draft.blocks[0].id}"`));
});
test('EX16 refuses foreign, legacy, invalid date, wrong set and excluded evidence',()=>{
 const d=fixture(),m=memory();for(const bad of [memory('a','other'),memory('b'),{latest:m.latest},{...m,latest:{...m.latest,completedAt:'bad'}},{...m,latest:{...m.latest,sets:[{...m.latest.sets.at(-1),exerciseId:'b'}]}},{...m,excludedConflictingExposures:1},{...m,excludedUnconfirmedExposures:1}]){
  const html=review(d,id=>id==='a'?bad:null);assert.doesNotMatch(html,/24 kg/);assert.match(html,/Sin referencia confirmada utilizable|Historial pendiente de aclaración/);
 }
});
test('EX16 shows grouped exercise prescriptions and links to the actual group without copying',()=>{
 const d=fixture();d.blocks=[{id:'group',type:'biserie',exerciseIds:['a','b'],rounds:3,prescriptions:{a:{reps:'11',plannedLoad:'12 kg'},b:{reps:'9',plannedLoad:'14 kg'}}}];const before=structuredClone(d);const html=review(d,id=>memory(id));
 assert.match(html,/11 · 12 kg/);assert.match(html,/9 · 14 kg/);assert.equal((html.match(/Rondas del grupo/g)||[]).length,2);assert.equal((html.match(/data-session-review-block="group"/g)||[]).length,2);assert.deepEqual(d,before);
});
test('EX16 review limited to coach, editable draft and loaded template',()=>{
 const d=fixture();for(const role of ['client','admin',undefined])assert.equal(renderTemplateIndividualReview({draft:d,catalog,role,exerciseMemoryFor:()=>memory()}),'');
 assert.doesNotMatch(renderSessionBuilder({draft:d,catalog,role:'coach'}),/data-template-individual-review/);
 const options={draft:d,catalog,role:'coach',templateAdaptation:{templateName:'Base'},exerciseMemoryFor:id=>memory(id)};
 assert.match(renderSessionBuilder(options),/data-template-individual-review/);d.previewAccepted=true;assert.doesNotMatch(renderSessionBuilder(options),/data-template-individual-review/);
});
test('EX16 builder reuses one history read per distinct exercise even when template review is rendered',()=>{
 const d=fixture(),calls=[];renderSessionBuilder({draft:d,catalog,role:'coach',templateAdaptation:{templateName:'Base'},exerciseMemoryFor:id=>{calls.push(id);return memory(id);}});assert.deepEqual(calls.sort(),['a','b']);
});
test('EX16 escapes historical and planned data, translations remain available',()=>{
 const d=fixture();d.blocks[0].plannedLoad='<img src=x onerror=alert(1)>';const m=memory();const bad={...m,latest:{...m.latest,sets:[{...m.latest.sets.at(-1),load:{raw:'<script>test</script>'}}]}};const html=review(d,id=>id==='a'?bad:null);assert.doesNotMatch(html,/<img|<script>/);assert.match(html,/&lt;script&gt;/);
 for(const language of ['en','fr','pt'])for(const text of ['Revisar prescripción por ejercicio','Historial pendiente de aclaración','Sin referencia confirmada utilizable','Prescripción actual','Rondas del grupo'])assert.notEqual(iberfitSurfaceTranslate(text,{language}),text);
});
