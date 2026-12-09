import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {datedPlateToolScope,renderDatedPlateTool,captureDatedUnsubmittedFields} from '../src/m26/workflows/occurrence-qa-ui.js';
import {capturePlateToolState,restorePlateToolState,calculatePlateTool} from '../src/m26/workflows/strength-load-ui.js';
const ready={phase:'active',executionStatus:'active',busy:false,hasUncertain:false,unsavedWork:false,error:null,
 clientId:'c',occurrenceId:'o',sessionId:'s',occurrenceRevision:1,executionRevision:2,
 currentStep:{blockId:'b',exerciseId:'e',setNumber:1,roundNumber:1,prescription:{measurementProfile:'strength'}}};
const bar={id:'e',equipment:'barra',name_es:'Sentadilla con barra'};
test('dated calculator only in settled active strength series, both roles, never in ambiguous recovery',()=>{
 for(const role of ['client','coach']){
  assert.ok(datedPlateToolScope(ready,role));
  const html=renderDatedPlateTool(ready,role,bar);
  assert.equal(html.split('data-strength-plate-tool').length-1,1);
  assert.doesNotMatch(html,/name="u60|data-iberdates-action|data-set-field|<form/u);
  assert.equal(renderDatedPlateTool(ready,role,{...bar,equipment:'barra anclada'}),'');
  assert.equal(renderDatedPlateTool({...ready,currentStep:{...ready.currentStep,prescription:{measurementProfile:'endurance'}}},role,bar),'');
 }
 for(const invalid of [{phase:'ready'},{phase:'completed'},{phase:'pending-recovery'},{executionStatus:'paused'},
 {executionStatus:'awaiting_feedback'},{busy:true},{hasUncertain:true},{unsavedWork:true},{error:'error'},
 {occurrenceRevision:null},{executionRevision:'2'},{clientId:''},{sessionId:null},{currentStep:null}]){
  assert.equal(datedPlateToolScope({...ready,...invalid},'client'),null,JSON.stringify(invalid));
  assert.equal(renderDatedPlateTool({...ready,...invalid},'client',bar),'');
 }
 assert.equal(datedPlateToolScope(ready,'admin'),null);
});
test('dated calculator identity is distinct for each role, client, date, session, revision, exercise, round and set',()=>{
 const key=datedPlateToolScope(ready,'client');
 assert.notEqual(key,datedPlateToolScope(ready,'coach'));
 for(const [field,value] of Object.entries({clientId:'c2',occurrenceId:'o2',sessionId:'s2',occurrenceRevision:3,executionRevision:3})){
  assert.notEqual(key,datedPlateToolScope({...ready,[field]:value},'client'),field);
 }
 for(const [field,value] of Object.entries({blockId:'b2',exerciseId:'e2',setNumber:2,roundNumber:2})){
  assert.notEqual(key,datedPlateToolScope({...ready,currentStep:{...ready.currentStep,[field]:value}},'client'),field);
 }
 assert.equal(key,datedPlateToolScope(structuredClone(ready),'client'));
});
function fixture(values={},open=false,extraOpen=false){
 const extra={open:extraOpen},result={hidden:true,textContent:''};
 const controls=Object.entries(values).map(([key,value])=>({value,getAttribute:()=>key}));
 const panel={open,ownerDocument:{activeElement:null},querySelector(s){if(s==='details')return extra;if(s==='[data-plate-result]')return result;return controls.find(x=>s===`[data-plate-field="${x.getAttribute()}"]`);},querySelectorAll(){return controls;}};
 return {panel,root:{querySelector:()=>panel},extra,result,controls};
}
test('same-step local restore includes inventory, result and optional disclosure without touching workout draft',()=>{
 const values={unit:'kg',target:'80',bar:'20','mass-1':'20','pairs-1':'1','mass-2':'10','pairs-2':'1'};
 const first=fixture(values,true,true);calculatePlateTool(first.panel);
 const snap=capturePlateToolState(first.root);
 const second=fixture(Object.fromEntries(Object.keys(values).map(k=>[k,''])));
 assert.equal(restorePlateToolState(second.root,snap),true);
 assert.equal(second.panel.open,true);assert.equal(second.extra.open,true);
 assert.deepEqual(second.controls.map(x=>x.value),Object.values(values));
 assert.equal(second.result.textContent,first.result.textContent);
 assert.equal(second.result.hidden,false);
 assert.deepEqual(Object.keys(captureDatedUnsubmittedFields({querySelector:()=>null})),[]);
});
test('dated controller owns its calculator events, fences render recovery and keeps original command path',()=>{
 const dated=readFileSync(new URL('../src/m26/workflows/occurrence-qa-ui.js',import.meta.url),'utf8');
 const legacy=readFileSync(new URL('../src/m26/workflows/session-controller.js',import.meta.url),'utf8');
 assert.match(dated,/recordForm\+\s*\(plateKey\?renderDatedPlateTool/u);
 assert.match(dated,/if\(!current\|\|current\.key!==plateSelection\?\.key\)/u);
 assert.match(dated,/if\(!plateKey\|\|plateSelection\?\.key!==plateKey\)/u);
 assert.match(dated,/if\(event\?\.type==='m26:shell-rendered'\)restoreDatedPlateSelection\(\)/u);
 assert.match(dated,/calculatePlateTool\(current\.panel\);rememberPlate\(current\)/u);
 assert.match(dated,/await runtime\.workout\.recordAndAdvance\(payload\.result\)/u);
 assert.match(legacy,/if\(plateButton\.closest\?\.\('\[data-u60-workout\]'\)\)return/u);
 assert.match(legacy,/if\(plateField\.closest\?\.\('\[data-u60-workout\]'\)\)return/u);
});
