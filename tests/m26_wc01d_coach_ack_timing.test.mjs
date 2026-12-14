import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoachAckTiming} from '../src/m26/workflows/session-controller.js';
import {createQualityRuntimeObservability,readLocalSystemHealth} from '../src/m26/quality/runtime-observability.js';
const receipt=(kind='ack',extra={})=>({outcome:{ok:true,value:{ok:true,kind,...extra}},dispatchKind:'command'});
function harness({role='coach',draft=false}={}){
  let time=100,visible=true;
  const calls=[],subject={id:'private-session',clientId:'private-client',syncStatus:'synced'};
  const context={actor:{role,userId:'private-user',clientId:null},commandBus:{},[draft?'draft':'execution']:subject};
  let latest=context;
  const timing=createCoachAckTiming({now:()=>time,foreground:()=>visible,readContext:()=>latest,record:(...args)=>{calls.push(args);return true;}});
  return {timing,context,subject,calls,setTime:v=>time=v,setVisible:v=>visible=v,setLatest:v=>latest=v};
}
for(const [action,operation] of [['start','training_start'],['publish','session_publish'],['finish','training_finish'],['complete-set','set_complete'],['repeat-previous-set','set_complete']]){
 test(`${action}: one fresh canonical ACK, one elapsed sample`,()=>{
  const h=harness({draft:action==='publish'}),end=h.timing.begin(action,h.context);h.setTime(353.125);
  assert.equal(end(receipt()),true);assert.equal(end(receipt()),false);assert.deepEqual(h.calls,[[operation,253.125]]);
 });
}
test('duplicate, replayed ACK, failed, pending, locally queued and timed out never count',()=>{
 for(const result of [receipt('duplicate'),receipt('ack',{alreadyConfirmed:true}),{outcome:{ok:false,value:{ok:true,kind:'ack'}},dispatchKind:'command'},{outcome:{ok:true,value:{ok:false,kind:'ack'}},dispatchKind:'command'},{...receipt(),dispatchKind:'queued'},{...receipt(),dispatchKind:'draft'},{...receipt(),outcome:{...receipt().outcome,error:{code:'M26_SESSION_ACTION_TIMEOUT'}}}]){
  const h=harness(),end=h.timing.begin('complete-set',h.context);assert.equal(end(result),false);assert.deepEqual(h.calls,[]);
 }
 const h=harness(),end=h.timing.begin('finish',h.context);h.subject.syncStatus='pending';assert.equal(end(receipt()),false);
});
test('only a real Coach operation with an authenticated bus, visible workspace and identity can start',()=>{
 for(const role of ['client','admin','',null]){const h=harness({role});assert.equal(h.timing.begin('start',h.context)(receipt()),false);}
 for(const field of ['commandBus','actor']){const h=harness();delete h.context[field];assert.equal(h.timing.begin('start',h.context)(receipt()),false);}
 const h=harness();assert.equal(h.timing.begin('preview',h.context)(receipt()),false);h.setVisible(false);const end=h.timing.begin('start',h.context);h.setVisible(true);assert.equal(end(receipt()),false);
});
test('hidden then visible, destroy/remount lease, and hidden at completion discard samples',()=>{
 const h=harness(),end=h.timing.begin('start',h.context);h.setVisible(false);h.timing.invalidate();h.setVisible(true);assert.equal(end(receipt()),false);
 const next=h.timing.begin('start',h.context);h.setVisible(false);assert.equal(next(receipt()),false);h.setVisible(true);const fresh=h.timing.begin('start',h.context);assert.equal(fresh(receipt()),true);
 assert.deepEqual(h.calls,[['training_start',0]]);
});
test('switching owner, role, bus, execution object, draft or client invalidates a pending ACK sample',()=>{
 for(const mutate of [h=>h.setLatest({...h.context,actor:{...h.context.actor,userId:'other'}}),h=>h.setLatest({...h.context,actor:{...h.context.actor,role:'client'}}),h=>h.setLatest({...h.context,commandBus:{}}),h=>h.setLatest({...h.context,execution:{...h.subject}}),h=>{h.subject.clientId='other';},h=>{h.subject.id='other';},h=>{h.context.actor.clientId='other';},h=>{h.context.commandBus={};}]){
  const h=harness(),end=h.timing.begin('finish',h.context);mutate(h);assert.equal(end(receipt()),false);assert.deepEqual(h.calls,[]);
 }
 const h=harness({draft:true}),end=h.timing.begin('publish',h.context);h.setLatest({...h.context,draft:{...h.subject}});assert.equal(end(receipt()),false);
});
test('bad monotonic clock and excessively long samples do not fabricate timings',()=>{
 for(const time of [-1,NaN,Infinity,'100',null]){const h=harness();h.setTime(time);const end=h.timing.begin('start',h.context);h.setTime(500);assert.equal(end(receipt()),false);}
 for(const time of [99,Infinity,'200',null,3_600_101]){const h=harness(),end=h.timing.begin('start',h.context);h.setTime(time);assert.equal(end(receipt()),false);}
});
test('throwing instrumentation cannot change the operation outcome',()=>{
 const h=harness();const bad=createCoachAckTiming({now:()=>100,foreground:()=>true,readContext:()=>h.context,record:()=>{throw Error('storage or observer failure');}});assert.equal(bad.begin('start',h.context)(receipt()),false);
 const noObserver=createCoachAckTiming({now:()=>100,foreground:()=>true,readContext:()=>h.context,record:()=>undefined});assert.equal(noObserver.begin('start',h.context)(receipt()),false);
});
test('observer uses bounded memory-only medians and independent per-operation counts',()=>{
 const c=createQualityRuntimeObservability({scope:{},limit:3}).start();
 for(const ms of [100,200,300,400])assert.equal(c.recordCoachOperationTiming('set_complete',ms),true);
 c.recordCoachOperationTiming('training_start',0);c.recordCoachOperationTiming('training_start',5);
 const s=c.snapshot(),m=s.coachAckTiming;
 assert.deepEqual(m.operations.set_complete,{samples:3,medianMs:300});assert.deepEqual(m.operations.training_start,{samples:2,medianMs:2.5});assert.deepEqual(m.operations.session_publish,{samples:0,medianMs:null});
 assert.equal(m.storage,'memory-only');assert.equal(m.transport,'none');assert.equal(m.includesLocalDurability,false);assert.equal(m.includesVisualReadiness,false);assert.equal(s.identityIncluded,false);assert.ok(Object.isFrozen(m.operations.set_complete));
});
test('observer rejects arbitrary operation labels and malformed durations',()=>{
 const c=createQualityRuntimeObservability({scope:{}}).start();
 for(const op of ['private-client','__proto__','constructor','toString',{},null])assert.equal(c.recordCoachOperationTiming(op,5),false);
 for(const ms of [true,null,undefined,'0',NaN,Infinity,-1,3_600_001,{}])assert.equal(c.recordCoachOperationTiming('training_finish',ms),false);
 assert.equal(c.snapshot().coachAckTiming.operations.training_finish.samples,0);assert.doesNotMatch(JSON.stringify(c.snapshot().coachAckTiming),/private-client/);
});
test('observer accepts only active measurements and clears new timings on destruction',()=>{
 const c=createQualityRuntimeObservability({scope:{}});assert.equal(c.recordCoachOperationTiming('session_publish',1),false);c.start();assert.equal(c.recordCoachOperationTiming('session_publish',1),true);c.destroy();assert.equal(c.recordCoachOperationTiming('session_publish',2),false);c.start();assert.deepEqual(c.snapshot().coachAckTiming.operations.session_publish,{samples:0,medianMs:null});
});
test('new local aggregate leaves existing health, diagnostics and network boundary intact',()=>{
 const listeners=new Map(),scope={navigator:{onLine:true},addEventListener:(t,f)=>listeners.set(t,f),removeEventListener:t=>listeners.delete(t),fetch(){throw Error('must not use network');}};
 const c=createQualityRuntimeObservability({scope}).start();scope.__IBERFIT_M26_QUALITY_OBSERVABILITY__=c;
 const before=readLocalSystemHealth(scope);c.recordCoachOperationTiming('training_start',123);assert.deepEqual(readLocalSystemHealth(scope),before);
 listeners.get('m26:diagnostic')({detail:{stage:'runtime',code:'M26_TEST_ERROR'}});assert.equal(readLocalSystemHealth(scope).state,'attention');assert.equal(c.snapshot().transport,'none');c.destroy();
});
