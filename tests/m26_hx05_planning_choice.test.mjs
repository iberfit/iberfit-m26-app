import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clientPlanningFocusModel} from '../src/m26/rc39/route-render.js';
const owner='client-a';
function item(id,appointmentId=null){
  return {id,clientId:owner,appointmentId,title:'Entrenamiento '+id,visible:true,visibility:'full',
    canClientExecute:true,canClientStart:true,ownership:'client_autonomous',modality:'guiada_en_app',
    session:{id,clientId:owner,status:'disponible',deliveryOwnership:'client_autonomous',deliveryModality:'guiada_en_app',clientVisibilityLevel:'full',body:{blocks:[{id:'block-'+id,type:'exercise',exerciseId:'exercise-a',sets:1}]}}};
}
test('HX05 one exact available workout has one choice; repeated projection is not an additional choice',()=>{
  const row=item('s1','a');
  const result=clientPlanningFocusModel([row,{...row}]);
  assert.equal(result.kind,'ready');assert.equal(result.choiceCount,1);
});
test('HX05 separate appointments of one prescription are separate choices',()=>{
  const result=clientPlanningFocusModel([item('s1','a'),item('s1','b'),item('s2')]);
  assert.equal(result.kind,'ready');assert.equal(result.choiceCount,3);
});
test('HX05 paused service does not advertise choices',()=>{
  const result=clientPlanningFocusModel([item('s1'),item('s2')],{serviceActive:false});
  assert.equal(result.kind,'paused');assert.equal(result.choiceCount,0);
});
test('HX05 multiple choices lead to the existing sessions route, not an unselected start',()=>{
  const source=readFileSync(new URL('../src/m26/rc39/route-render.js',import.meta.url),'utf8');
  const start=source.indexOf(":focusModel.kind==='ready'&&focusModel.choiceCount>1");
  const end=source.indexOf(":focusModel.kind==='ready'",start+1);
  assert.ok(start>0&&end>start);
  const choice=source.slice(start,end);
  assert.match(choice,/data-signature-planning-focus="choose"/u);
  assert.match(choice,/data-m26-area="sesion">Elegir entrenamiento/u);
  assert.doesNotMatch(choice,/data-workflow-action|data-session-action/u);
});
