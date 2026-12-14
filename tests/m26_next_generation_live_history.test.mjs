import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecution,startExecution,recordSet,advanceExecution} from '../src/m26/workflows/session-execution.js';
import {renderGuidedExecution} from '../src/m26/workflows/session-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const exercise={id:'e',name_es:'Remo unilateral con control de tronco',pattern:'pull',cues:[]};
const catalog={get:id=>id==='e'?exercise:null,search:()=>[exercise]};
function fixture(n=8){
 const session={id:'s',clientId:'c',title:'Entrenamiento',durationMinutes:45,status:'published',blocks:[{type:'exercise',id:'b',exerciseId:'e',sets:12,reps:'10',restSeconds:60,targetRpe:7}]};
 const execution=createExecution({session,clientId:'c'});startExecution(execution);
 for(let i=1;i<=n;i++){recordSet(execution,session,{reps:i,load:`${20+i} kg`,rpe:7,rir:0,notes:'Private note '+i});advanceExecution(execution);}
 return {session,execution};
}
function history(html){return html.match(/<section[^>]*data-session-current-exercise-history[^>]*>[\s\S]*?<\/section>/u)?.[0]||'';}
function render(f,role='coach'){return renderGuidedExecution({...f,catalog,role});}
function series(html){return [...html.matchAll(/data-session-history-set="(\d+)"/gu)].map(x=>Number(x[1]));}
test('NG06C keeps three last numbered recorded sets visible, previous sets in native disclosure, no duplication',()=>{
 const f=fixture(),before=structuredClone(f.execution);const html=render(f),h=history(html);
 assert.ok(h);assert.ok(h.indexOf('data-session-history-recent')<h.indexOf('data-session-history-earlier'));
 assert.deepEqual(series(h.slice(0,h.indexOf('<details'))),[6,7,8]);
 assert.deepEqual(series(h.slice(h.indexOf('<details'))),[1,2,3,4,5]);
 assert.match(h,/<details[^>]*data-session-history-earlier[^>]*><summary>/u);assert.doesNotMatch(h,/<details[^>]*\bopen\b/u);
 assert.match(h,/Ver series anteriores/u);assert.doesNotMatch(h,/Private note|<button\b/u);assert.deepEqual(f.execution,before);
});
test('NG06C short histories stay fully visible without another interaction',()=>{
 for(const n of [1,2,3]){const h=history(render(fixture(n)));assert.deepEqual(series(h),Array.from({length:n},(_,i)=>i+1));assert.doesNotMatch(h,/data-session-history-earlier/u);}
 assert.equal(history(render(fixture(0))),'');
});
test('NG06C omitted and contradictory rows never appear as registered observations',()=>{
 const f=fixture();f.execution.skippedSets={'e:7':{reason:'omitted'}};const h=history(render(f));assert.deepEqual(series(h),[5,6,8,1,2,3,4]);assert.doesNotMatch(h,/data-session-history-set="7"/u);assert.match(h,/RIR 0/u);
});
test('NG06C preserves one history, role placement, original set action and sync status',()=>{
 const f=fixture();f.execution.syncStatus='pending';for(const role of ['coach','client']){const html=render(f,role);assert.equal((html.match(/data-session-current-exercise-history/g)||[]).length,1);assert.match(html,/data-session-action="complete-set"/u);assert.match(html,/pendiente de sincronización/u);assert.equal(html.indexOf('data-session-current-exercise-history')<html.indexOf('<aside class="m26-session-live-context'),role==='coach');assert.equal(series(history(html)).length,8);}
});
test('NG06C series labels follow the canonical occurrence slot, not inconsistent result metadata',()=>{
 const f=fixture();f.execution.results['e:8'].setNumber=99;const h=history(render(f));assert.deepEqual(series(h),[6,7,8,1,2,3,4,5]);assert.doesNotMatch(h,/Serie 99/u);
});
test('NG06C new disclosure translated in all supported languages',()=>{for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate('Ver series anteriores',{language}),'Ver series anteriores');});
