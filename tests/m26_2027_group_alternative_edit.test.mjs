import test from 'node:test';
import assert from 'node:assert/strict';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addTrainingGroup,addCatalogExercise,closeTrainingGroup,updateSessionBlock,acceptSessionPreview,buildPublishSessionCommand} from '../src/m26/workflows/session-builder.js';
import {dispatchSessionAction} from '../src/m26/workflows/session-controller.js';
import {renderSessionBuilder} from '../src/m26/workflows/session-ui.js';
import {createReusableSessionDraft,sessionTemplateSnapshot} from '../src/m26/productivity/session-reuse.js';

const catalog=createExerciseCatalog(['a','b','c','alt','other'].map(id=>({id,name_es:`Ejercicio ${id}`,pattern:'empuje',equipment:'barra',difficulty:'inicial',intent:'fuerza',measurementProfile:'strength'})));
function fixture(type='circuito'){
  const draft=createSessionDraft({clientId:'client-a'});
  addTrainingGroup(draft,type);
  for(const id of ['a','b','c'].slice(0,type==='biserie'?2:3))addCatalogExercise(draft,id,catalog,{reps:'10',plannedLoad:'25 kg',restSeconds:80,targetRir:2,prescriptionNotes:'Control técnico',alternativeId:'alt'});
  closeTrainingGroup(draft);
  return {draft,group:draft.blocks[0]};
}
function edit(draft,group,value,exerciseId='a',field='alternativeId'){
  return dispatchSessionAction({action:'update-block',draft,catalog,payload:{blockId:group.id,exerciseId,field,value}});
}
for(const type of ['biserie','triserie','circuito','amrap','tabata'])test(`EX22 ${type}: clear explicit alternative only for the selected exercise`,()=>{
  const {draft,group}=fixture(type);
  acceptSessionPreview(draft,catalog);
  const before=structuredClone(group);
  edit(draft,group,'');
  assert.deepEqual(group,{...before,prescriptions:{...before.prescriptions,a:{...before.prescriptions.a,alternativeId:null}}});
  assert.equal(draft.previewAccepted,false);
  assert.throws(()=>buildPublishSessionCommand(draft,catalog),/PREVIEW_REQUIRED/);
  acceptSessionPreview(draft,catalog);
  const published=buildPublishSessionCommand(draft,catalog).payload.patch;
  assert.equal(published.blocks[0].prescriptions.a.alternativeId,null);
  assert.equal(published.blocks[0].prescriptions.b.alternativeId,'alt');
});
test('EX22 null clears an alternative and unrelated edits preserve other alternatives',()=>{
  const {draft,group}=fixture();
  edit(draft,group,'12','a','reps');
  assert.equal(group.prescriptions.a.alternativeId,'alt');
  edit(draft,group,'other');
  assert.equal(group.prescriptions.a.alternativeId,'other');
  edit(draft,group,null);
  assert.equal(group.prescriptions.a.alternativeId,null);
  edit(draft,group,90,'a','restSeconds');
  assert.equal(group.prescriptions.a.alternativeId,null);
  assert.equal(group.prescriptions.b.alternativeId,'alt');
});
test('EX22 unknown alternative or group exercise is rejected without mutation',()=>{
  const {draft,group}=fixture();const before=structuredClone(draft);
  assert.throws(()=>edit(draft,group,'missing'),/ALTERNATIVE_NOT_IN_CATALOG/);
  assert.throws(()=>edit(draft,group,'','missing'),/GROUP_EXERCISE_MISSING/);
  assert.deepEqual(draft,before);
});
test('EX22 cleared alternative survives rendering and template reuse without affecting siblings',()=>{
  const {draft,group}=fixture();edit(draft,group,'');
  const html=renderSessionBuilder({draft,catalog,role:'coach'});
  const options=id=>html.match(new RegExp(`data-session-block-field="alternativeId" data-block-id="${group.id}" data-exercise-id="${id}">([\\s\\S]*?)</select>`))?.[1];
  assert.match(options('a'),/^<option value="" selected>/);
  assert.match(options('b'),/<option value="alt" selected>/);
  const copied=createReusableSessionDraft(sessionTemplateSnapshot(draft),{clientId:draft.clientId,catalog});
  assert.equal(copied.blocks[0].prescriptions.a.alternativeId,null);
  assert.equal(copied.blocks[0].prescriptions.b.alternativeId,'alt');
});
test('EX22 individual alternative clearing remains unchanged',()=>{
  const draft=createSessionDraft({clientId:'client-a'});addCatalogExercise(draft,'a',catalog,{alternativeId:'alt'});
  const block=draft.blocks[0];updateSessionBlock(draft,{blockId:block.id,field:'alternativeId',value:'',catalog});assert.equal(block.alternativeId,null);
});
