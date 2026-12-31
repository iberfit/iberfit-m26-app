import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createExecution,startExecution,recordSet,beginRest,advanceExecution,executionResultForStep,currentStep,setRestRemaining} from '../src/m26/workflows/session-execution.js';
import {restCountdownEvidence,restCountdownProgress,restRemainingSeconds,restPresetScope,REST_REMAINING_PRESETS,recoverExecutionTimers} from '../src/m26/workflows/session-timer.js';
import {dispatchSessionAction,assertSessionExecutionActionBoundary} from '../src/m26/workflows/session-controller.js';
import {renderGuidedExecution} from '../src/m26/workflows/session-ui.js';
const actor={role:'coach',userId:'coach-a'};
const exercise={id:'squat',name_es:'Sentadilla',pattern:'squat',cues:[]};
const catalog={get:id=>id===exercise.id?exercise:null,has:id=>id===exercise.id,search:()=>[exercise]};
const session={id:'session-a',clientId:'client-a',status:'published',title:'Fuerza',blocks:[{type:'exercise',id:'b1',exerciseId:'squat',sets:3,reps:'10',restSeconds:60,targetRpe:7,targetRir:3}]};
function setup({recorded=true}={}){
 const execution=createExecution({session,clientId:session.clientId,executionId:'exec-a'});
 startExecution(execution,{actor});
 if(recorded)recordSet(execution,session,{reps:10,load:'40 kg',rpe:7,rir:3,actor});
 beginRest(execution,60,{actor});
 return execution;
}
const preset=(execution,seconds=90,extra={})=>dispatchSessionAction({action:'rest-target',execution,session,catalog,actor,payload:{seconds,restScope:restPresetScope(execution)},...extra});
test('exact remaining time uses one canonical deadline and preserves observed set and queue',()=>{
 const execution=setup(),before=structuredClone(execution.results),queue=structuredClone(execution.queue);
 for(const target of REST_REMAINING_PRESETS){
  const started=Date.now(),old=Date.parse(execution.restUntil),scope=restPresetScope(execution);
  assert.equal(preset(execution,target).kind,'execution');
  const end=Date.parse(execution.restUntil),event=execution.events.at(-1);
  assert.ok(end>=started+target*1000&&end<=Date.now()+target*1000);
  assert.equal(event.type,'REST_ADJUSTED');
  assert.equal(event.payload.deltaSeconds,(end-old)/1000);
  assert.equal(event.actor.userId,actor.userId);
  if(scope!==restPresetScope(execution))assert.throws(()=>setRestRemaining(execution,session,target,{actor,scope}),/PRESET_STALE/);
 }
 assert.deepEqual(execution.results,before);assert.deepEqual(execution.queue,queue);
 assert.equal(execution.setIndex,0);assert.equal(execution.status,'active');
 assert.equal(executionResultForStep(execution,currentStep(execution,session)).rpe,7);
});
test('preset does not accept unknown, coerced, negative or nonfinite values',()=>{
 const execution=setup();const before=structuredClone(execution);
 for(const bad of [0,-30,31,Number.NaN,Infinity,'60',true,{},null])assert.throws(()=>preset(execution,bad),/PRESET_INVALID/);
 assert.deepEqual(execution,before);
});
test('reject stale deadline, other owner, changed position, different session, history and conflicted execution',()=>{
 const execution=setup(),scope=restPresetScope(execution);
 for(const edits of [{clientId:'other'},{id:'elsewhere'},{index:1},{setIndex:1},{restUntil:new Date(Date.now()+120000).toISOString()},{reviewingHistory:true},{status:'paused'},{syncStatus:'conflict'},{syncStatus:'rejected'}]){
  const changed={...structuredClone(execution),...edits};const before=structuredClone(changed);
  assert.throws(()=>setRestRemaining(changed,session,30,{actor,scope}),/PRESET_STALE/);
  assert.deepEqual(changed,before);
 }
 assert.throws(()=>setRestRemaining(execution,{...session,id:'other'},30,{actor,scope}),/SCOPE_CONFLICT/);
 const unrecorded=setup({recorded:false});
 assert.throws(()=>preset(unrecorded),/SET_NOT_RECORDED/);
 assert.throws(()=>preset(execution,30,{actor:{role:'admin',userId:'admin'}}),/ADMIN_SESSION_EXECUTION_FORBIDDEN/);
 assert.throws(()=>preset(execution,30,{actor:{role:'client',clientId:'other',userId:'other'}}),/CLIENT_ACTION_FORBIDDEN|SCOPE_CONFLICT/);
 advanceExecution(execution,{actor});
 assert.equal(restPresetScope(execution),null);
});
test('uses existing online and offline progress command paths and carries canonical event exactly once',async()=>{
 const execution=setup(),commands=[];
 const commandBus={async execute(command){commands.push(structuredClone(command));return {ok:true,kind:'applied',command,response:{remoteRevision:4}};}};
 const result=preset(execution,90,{commandBus});
 assert.equal(result.kind,'command');await result.value;
 assert.equal(execution.revision,4);assert.equal(commands.length,1);
 assert.equal(commands[0].type,'EJECUCION_GUARDAR_PROGRESO');
 assert.equal(commands[0].payload.progressSnapshot.restUntil,execution.restUntil);
 assert.equal(commands[0].payload.progressSnapshot.events.at(-1).type,'REST_ADJUSTED');
 const queued=[];const offlineBus={async enqueue(command){queued.push(structuredClone(command));return {command};}};
 const local=preset(execution,30,{commandBus:offlineBus,online:false});
 assert.equal(local.kind,'queued');await local.value;
 assert.equal(queued.length,1);assert.equal(queued[0].type,commands[0].type);
 assert.equal(execution.syncStatus,'pending');
 assert.ok(execution.pendingOperationIds.length);
 assert.equal(queued[0].payload.progressSnapshot.restUntil,execution.restUntil);
});
test('rest evidence distinguishes initial duration, elapsed, adjusted duration and remaining independently',()=>{
 const start=Date.parse('2026-12-30T12:00:00Z'),stamp=n=>new Date(start+n*1000).toISOString();
 const execution={status:'active',restUntil:stamp(60),events:[{type:'REST_STARTED',at:stamp(0),payload:{seconds:60}}]};
 assert.deepEqual(restCountdownEvidence(execution,start+20000),{initialSeconds:60,elapsedSeconds:20,totalSeconds:60,remainingSeconds:40,progress:67});
 execution.events.push({type:'REST_ADJUSTED',at:stamp(20),payload:{deltaSeconds:50}});
 execution.restUntil=stamp(110);
 assert.deepEqual(restCountdownEvidence(execution,start+40000),{initialSeconds:60,elapsedSeconds:40,totalSeconds:110,remainingSeconds:70,progress:64});
 assert.equal(restCountdownEvidence(execution,start+120000).elapsedSeconds,110);
 assert.equal(restCountdownProgress(execution,start+120000),0);
 const before=execution.restUntil;recoverExecutionTimers(execution,start+120000);assert.equal(execution.restUntil,before);
});
test('missing contradictory or recovered incomplete evidence never invents elapsed time',()=>{
 const execution=setup(),now=Date.now();execution.events=[];
 assert.equal(restCountdownEvidence(execution,now),null);
 assert.ok(restRemainingSeconds(execution,now)>0);
 execution.events.push({type:'REST_STARTED',at:new Date(now-5000).toISOString(),payload:{seconds:10}});
 assert.equal(restCountdownEvidence(execution,now),null);
 const rendered=renderGuidedExecution({execution,session,catalog,role:'coach'});
 assert.match(rendered,/data-session-rest-evidence hidden/);
 assert.match(rendered,/data-session-rest-countdown-value/);
});
test('render uses identical four accessible presets within current rest and preserves prior controls',()=>{
 const execution=setup();
 for(const role of ['coach','client']){
  const html=renderGuidedExecution({execution,session,catalog,role});
  assert.match(html,/data-session-rest-evidence/);
  assert.match(html,/data-session-rest-initial/);
  assert.match(html,/data-session-rest-elapsed/);
  assert.match(html,/data-session-rest-total/);
  assert.equal((html.match(/data-session-action="rest-target"/g)||[]).length,4);
  assert.deepEqual([...html.matchAll(/data-rest-target-seconds="(\d+)"/g)].map(m=>+m[1]),REST_REMAINING_PRESETS);
  assert.match(html,/data-session-action="rest-minus"/);assert.match(html,/data-session-action="rest-plus"/);
  assert.match(html,/data-session-action="next"/);assert.match(html,/data-session-rest-correction/);
 }
 execution.syncStatus='conflict';
 assert.doesNotMatch(renderGuidedExecution({execution,session,catalog,role:'coach'}),/data-session-action="rest-target"/);
 const active=setup({recorded:false});
 assert.doesNotMatch(renderGuidedExecution({execution:active,session,catalog,role:'coach'}),/data-session-action="rest-target"/);
});
test('preset participates in ACK, deferred Next, owner and canonical dispatch guards; no new timer',()=>{
 const source=readFileSync(new URL('../src/m26/workflows/session-controller.js',import.meta.url),'utf8');
 assert.match(source,/querySelectorAll\?\.\('\[data-session-action="rest-target"\]'\)/);
 assert.match(source,/restTargetScope!==restPresetScope\(context\?\.execution\)/);
 assert.match(source,/payload\.restScope=restTargetScope/);
 assert.match(source,/\['complete-set','correct-set','rest-minus','rest-plus','rest-target'\]\.includes\(pendingSessionAction\)/);
 assert.match(source,/setRestRemaining\(execution,session,payload\.seconds/);
 assert.match(source,/restCountdownEvidence\(execution,now\)/);
 const css=readFileSync(new URL('../src/m26/design/role-surfaces.css',import.meta.url),'utf8');
 assert.match(css,/m26-session-rest-preset-buttons>button\{min-block-size:44px/);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.m26-session-rest-preset-buttons/);
});
test('evidence never crosses a step change even if a recovered deadline coincides',()=>{
 const execution=setup(),at=Date.now();
 assert.ok(restCountdownEvidence(execution,at));
 for(const type of ['STEP_ADVANCED','STEP_REWOUND','REST_COMPLETED_AUTO_ADVANCE','SESSION_PAUSED','SET_COMPLETED']){
   const copy=structuredClone(execution);copy.events.push({type,at:new Date(at).toISOString(),payload:{}});
   assert.equal(restCountdownEvidence(copy,at),null);
 }
});
