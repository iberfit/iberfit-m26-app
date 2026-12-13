import test from 'node:test';
import assert from 'node:assert/strict';
import {extractSessionHistory,buildAdaptiveSessionContext} from '../src/m26/intelligence/adaptive-context.js';
import {observedSet,observedLoadKg} from '../src/m26/domain/evidence-signal.js';
const owner='owner-a';
const now=new Date('2026-12-12T15:00:00Z');
const set=(id,patch={})=>({exerciseId:id,setNumber:1,reps:8,rpe:7,rir:3,load:'20 kg',loadKg:20,loadUnit:'kg',completedAt:'2026-12-11T10:01:00Z',...patch});
const exec=(id,rows,day='2026-12-11T10:00:00Z')=>({id,clientId:owner,sessionId:'plan-a',status:'completed',syncStatus:'clean',completedAt:day,results:rows});
const loadless=id=>set(id,{load:undefined,loadKg:undefined,loadUnit:undefined});
function reference(executions){
 const byId=new Map(),loads=new Map();
 for(const e of executions){
  const groups=new Map();for(const r of e.results){if(!observedSet(r))continue;const id=r.exerciseId;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(r);}
  for(const [id,rows] of groups){
   const measured=rows.map(r=>observedLoadKg(r,{max:1500})).filter(n=>n!==null);
   const load=measured.length?Math.max(...measured):null;
   if(load!==null&&!loads.has(id))loads.set(id,load);
   if(!byId.has(id))byId.set(id,[]);
   if(byId.get(id).length<3)byId.get(id).push({exerciseId:id,loadKg:load,averageRpe:rows.reduce((a,r)=>a+r.rpe,0)/rows.length,averageRir:rows.reduce((a,r)=>a+r.rir,0)/rows.length,totalReps:rows.reduce((a,r)=>a+r.reps,0),completedAt:e.completedAt,setCount:rows.length});
  }
 }
 return {previousLoads:Object.fromEntries(loads),recentExerciseIds:[...byId.keys()],performanceHistory:Object.fromEntries(byId)};
}
test('NG04D reserved exercise IDs cannot collide with JavaScript object properties or block valid exercises',()=>{
 const ids=['__proto__','constructor','prototype','toString','hasOwnProperty'];
 const h=extractSessionHistory([exec('e',[...ids.map(id=>set(id)),set('valid')])]);
 for(const id of ids){assert.ok(!Object.hasOwn(h.performanceHistory,id),id);assert.ok(!Object.hasOwn(h.previousLoads,id));}
 assert.deepEqual(h.recentExerciseIds,['valid']);assert.equal(Object.getPrototypeOf(h.performanceHistory),Object.prototype);assert.equal(Object.getPrototypeOf(h.previousLoads),Object.prototype);
});
test('NG04D conflicting explicit exercise aliases do not attribute work to the wrong exercise',()=>{
 const h=extractSessionHistory([exec('e',[set('squat',{exercise_id:'press'}),set('valid',{exercise_id:'valid',exercise:{name:'metadata'}})])]);
 assert.deepEqual(h.recentExerciseIds,['valid']);assert.ok(!Object.hasOwn(h.previousLoads,'squat'));
});
test('NG04D numeric aliases normalize to one canonical string key',()=>{
 const h=extractSessionHistory([exec('e',[set(42,{exercise_id:'42'}),set('42',{setNumber:2})])]);assert.deepEqual(h.recentExerciseIds,['42']);assert.equal(h.performanceHistory['42'][0].setCount,2);
});
test('NG04D preserves legacy scalar exercise aliases and rejects malformed identity',()=>{
 const rows=[set(undefined,{exercise:'legacy'}),set({},{}),set(' '),set('a\u0000b'),set('x'.repeat(201))];
 assert.deepEqual(extractSessionHistory([exec('e',rows)]).recentExerciseIds,['legacy']);
});
test('NG04D ordinary exposures preserve reference arithmetic, stable order and three-exposure bound',()=>{
 let seed=42;const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
 for(let n=0;n<100;n++){
  const e=Array.from({length:8},(_,i)=>exec('e'+i,Array.from({length:8},(_,j)=>set('ex-'+rand(5),{setNumber:j+1,reps:1+rand(20),rpe:1+rand(10),rir:rand(10),load:(10+rand(4)*5)+' kg',loadKg:undefined})),`2026-12-${String(12-i).padStart(2,'0')}T10:00:00Z`));
  const before=structuredClone(e);assert.deepEqual(extractSessionHistory(e),reference(e));assert.deepEqual(e,before);
 }
});
test('NG04D previous known load remains available when latest three exposures have no load',()=>{
 const h=extractSessionHistory([exec('e1',[loadless('a')]),exec('e2',[loadless('a')]),exec('e3',[loadless('a')]),exec('e4',[set('a')])]);
 assert.equal(h.performanceHistory.a.length,3);assert.ok(h.performanceHistory.a.every(x=>x.loadKg===null));assert.equal(h.previousLoads.a,20);
});
test('NG04D missing history returns a frozen empty projection',()=>{
 for(const value of [null,undefined,{},[]]){const h=extractSessionHistory(value);assert.deepEqual(h,{previousLoads:{},recentExerciseIds:[],performanceHistory:{}});assert.ok(Object.isFrozen(h)&&Object.isFrozen(h.previousLoads)&&Object.isFrozen(h.recentExerciseIds)&&Object.isFrozen(h.performanceHistory));}
});
test('NG04D preserves genuine observed zero and never manufactures missing measurements',()=>{
 const h=extractSessionHistory([exec('e',[set('a',{reps:8,rpe:undefined,rir:0,loadKg:undefined,load:undefined,loadUnit:undefined})])]);const e=h.performanceHistory.a[0];assert.equal(e.averageRpe,null);assert.equal(e.averageRir,0);assert.equal(e.loadKg,null);assert.equal(e.totalReps,8);assert.ok(Object.isFrozen(e)&&Object.isFrozen(h.performanceHistory.a));
});
test('NG04D bounded latest sessions preserve sorted reference selection and stable ties',()=>{
 const times=['2026-12-09T10:00:00Z','2026-12-11T10:00:00Z','2026-12-10T10:00:00Z','2026-12-11T10:00:00Z','2026-12-01T10:00:00Z','2026-12-08T10:00:00Z','2026-12-07T10:00:00Z','2026-12-06T10:00:00Z','2026-12-05T10:00:00Z','2026-12-04T10:00:00Z','2026-12-03T10:00:00Z','2026-12-02T10:00:00Z'];
 const rows=times.map((time,i)=>exec('execution-'+i,[set('exercise-'+i)],time));
 const state={identity:{role:'coach',id:'coach-a'},collections:{clients:[{id:owner}],sessionExecutions:rows,checkins:[],appointments:[],sessions:[],clientProfiles:[],iriAssessments:[]},pendingOperations:[],conflicts:[],rejectedOperations:[]};
 const before=structuredClone(state);const projection=buildAdaptiveSessionContext(state,owner,{now});
 const expected=[...rows].sort((a,b)=>Date.parse(b.completedAt)-Date.parse(a.completedAt)).slice(0,8).map(x=>x.results[0].exerciseId);
 assert.deepEqual(projection.recentExerciseIds,expected);assert.deepEqual(state,before);
});
