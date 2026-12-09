import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise} from '../src/m26/workflows/session-builder.js';
import {createExecution,startExecution,recordSet} from '../src/m26/workflows/session-execution.js';
import {renderGuidedExecution} from '../src/m26/workflows/session-ui.js';
import {supportsSymmetricPlateTool,renderStrengthPlateTool,calculatePlateTool,clearPlateToolResult,resetPlateToolWeights} from '../src/m26/workflows/strength-load-ui.js';
const catalog=createExerciseCatalog(JSON.parse(readFileSync(new URL('../baseline_m25_2/exercise-catalog-m25.json',import.meta.url))));
const bar=catalog.list().find(x=>x.equipment==='barra');
const other=catalog.list().find(x=>x.equipment==='barra anclada');
const profile={kind:'strength'};
function fixture(exercise){const session=createSessionDraft({clientId:'c1'});addCatalogExercise(session,exercise.id,catalog,{sets:2,reps:'10'});const execution=createExecution({session,clientId:'c1'});startExecution(execution);return {session,execution,catalog};}
function panel(values={}){
 const result={hidden:true,textContent:''},fields=Object.entries(values).map(([key,value])=>({key,value,getAttribute:()=>key}));
 return {result,fields,querySelector(s){if(s==='[data-plate-result]')return result;const key=s.match(/data-plate-field="([^"]+)"/)?.[1];return fields.find(x=>x.key===key);},querySelectorAll(){return fields;}};
}
test('free bar only, no guided, fixed, anchored bars or cardio',()=>{
 for(const equipment of ['barra','barra EZ','barra hexagonal'])assert.equal(supportsSymmetricPlateTool({equipment},profile),true);
 for(const equipment of ['barra anclada','barra fija','multipower','mancuernas','barra/máquina',''])assert.equal(supportsSymmetricPlateTool({equipment},profile),false);
 assert.equal(supportsSymmetricPlateTool({equipment:'barra'},{kind:'endurance'}),false);
 assert.equal(renderStrengthPlateTool({},profile),'');
});
test('actual active set exposes one optional calculator after complete action for both roles',()=>{
 for(const role of ['coach','client']){
  const f=fixture(bar),before=JSON.stringify(f.execution);
  const html=renderGuidedExecution({...f,role});
  assert.equal(html.split('data-strength-plate-tool').length-1,1);
  assert.ok(html.indexOf('data-session-action="complete-set"')<html.indexOf('data-strength-plate-tool'));
  const tool=renderStrengthPlateTool(bar,profile);
  assert.doesNotMatch(tool,/data-set-field|data-session-action|onclick=|<form/u);
  assert.equal(JSON.stringify(f.execution),before);
  assert.doesNotMatch(renderGuidedExecution({...fixture(other),role}),/data-strength-plate-tool/u);
  recordSet(f.execution,f.session,{reps:10,rpe:7});
  assert.doesNotMatch(renderGuidedExecution({...f,role}),/data-strength-plate-tool/u);
 }
});
test('calculate actual available symmetric pairs and clear stale results, never alter entries',()=>{
 const p=panel({unit:'kg',target:'80',bar:'20','mass-1':'20','pairs-1':'1','mass-2':'10','pairs-2':'1'});
 const before=p.fields.map(x=>x.value);const r=calculatePlateTool(p);
 assert.equal(r.matchesTarget,true);assert.match(p.result.textContent,/80 kg.*1 × 20 kg \+ 1 × 10 kg/u);
 assert.deepEqual(p.fields.map(x=>x.value),before);
 clearPlateToolResult(p);assert.equal(p.result.hidden,true);assert.equal(p.result.textContent,'');
});
test('incomplete inventory and below-target are distinguished; unit changes clear all quantities',()=>{
 const p=panel({unit:'lb',target:'100',bar:'45','mass-1':'25','pairs-1':'1'});
 assert.equal(calculatePlateTool(p).status,'below-target');assert.match(p.result.textContent,/No se alcanza el peso objetivo.*95 lb.*Faltan: 5 lb/u);
 p.fields.find(x=>x.key==='pairs-1').value='';assert.equal(calculatePlateTool(p).status,'invalid');
 resetPlateToolWeights(p);assert.equal(p.fields[0].value,'lb');assert.ok(p.fields.slice(1).every(x=>x.value===''));assert.equal(p.result.hidden,true);
});
test('controller isolates calculator input and retains state only on the exact set identity fence',()=>{
 const src=readFileSync(new URL('../src/m26/workflows/session-controller.js',import.meta.url),'utf8');
 assert.match(src,/const plateScope=alternativeScope\(before\)/u);
 assert.match(src,/plateState&&plateScope===alternativeScope\(after\)/u);
 assert.match(src,/if\(plateButton\)\{[\s\S]*?calculatePlateTool\(panel\);\s*return;/u);
 assert.match(src,/if\(plateField\)\{[\s\S]*?clearPlateToolResult\(panel\);\s*return;/u);
});
