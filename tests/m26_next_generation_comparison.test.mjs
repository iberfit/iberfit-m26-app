import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExercisePerformanceMemory,buildExercisePerformanceTrend} from '../src/m26/engagement/exercise-performance-engine.js';
import {buildExerciseLongitudinalProgress,computeProgressSummary} from '../src/m26/engagement/progress-engine.js';
import {__client360Internals} from '../src/m26/ui/client-360.js';
const now=new Date('2026-12-12T12:00:00Z'),client='c1';
const row={exerciseId:'sq',setNumber:1,reps:8,loadKg:20,rpe:7,rir:0,variantId:'v1',equipmentId:'bar',side:'bilateral',loadBasis:'total',loadUnit:'kg'};
const execution=(id,day,rows)=>({id,sessionId:'s1',clientId:client,status:'completed',syncStatus:'clean',completedAt:`2026-12-${day}T10:00:00Z`,results:rows});
const state=(a,b,sessions=[])=>({collections:{sessionExecutions:[execution('a','01',a),execution('b','08',b)],sessions}});
const memory=s=>buildExercisePerformanceMemory(s,client,'sq',{now});
const history=s=>buildExerciseLongitudinalProgress(s,client,{now}).exercises[0];
const summary=s=>computeProgressSummary(s,client,{now});
const proof=s=>__client360Internals.proofMetric(history(s));
test('matching explicit snake_case and camelCase context is equivalent',()=>{
 const {variantId,equipmentId,side,loadBasis,loadUnit,...base}=row;
 const s=state([row],[{...base,loadKg:25,variant_id:variantId,equipment_id:equipmentId,laterality:side,load_basis:loadBasis,load_unit:loadUnit}]);
 assert.equal(buildExercisePerformanceTrend(memory(s)).metrics.load.comparable,true);
 assert.equal(summary(s).volumeDelta,25);assert.equal(proof(s).trend.delta,5);
});
test('different aliases or contradictory observed context cannot authorize comparisons',()=>{
 for(const patch of [{variant_id:'v2'},{equipment_id:'other'},{laterality:'left'},{load_mode:'per-hand'},{load_unit:'lb'}]){
  const s=state([row],[{...row,...patch,loadKg:25}]);
  assert.equal(buildExercisePerformanceTrend(memory(s)).metrics.load.comparable,false,JSON.stringify(patch));
  assert.equal(summary(s).volumeDelta,null);assert.equal(proof(s),null);
 }
});
test('numeric aliases cannot manufacture a repetition or effort measurement',()=>{
 const s=state([row],[{...row,reps:10,actual_reps:12,rpe:8,actualRpe:9,rir:0,actual_rir:2}]);
 assert.equal(memory(s).latest.totalReps,null);assert.equal(memory(s).latest.averageRpe,null);assert.equal(memory(s).latest.averageRir,null);
 assert.equal(history(s).latest.bestReps,null);assert.equal(summary(s).volumeDelta,null);
});
test('partial volume remains descriptive, not a complete exposure trend',()=>{
 const s=state([row,{...row,setNumber:2}],[row,{...row,setNumber:2,loadKg:undefined}]);
 assert.equal(history(s).latest.volumeKgReps,160);
 assert.equal(history(s).volumeTrend.direction,'indeterminate');
 assert.equal(history(s).latest.volumeCoverage.complete,false);
});
test('old incompatible references are not joined in proof chart',()=>{
 const s=state([{...row,variantId:'old'}],[row]);
 s.collections.sessionExecutions.push(execution('c','10',[{...row,loadKg:25}]));
 const metric=proof(s);assert.equal(metric.points.length,2);assert.equal(metric.points[0].value,20);assert.equal(metric.points[1].value,25);
});
test('cross-owner session metadata cannot label confirmed history',()=>{
 const s=state([row],[row],[{id:'s1',clientId:'other',blocks:[{exerciseId:'sq',exerciseName:'PRIVATE NAME'}]}]);
 assert.notEqual(history(s).exerciseName,'PRIVATE NAME');
});
test('same instant does not imply an earlier exposure',()=>{
 const s=state([row],[{...row,loadKg:25}]);s.collections.sessionExecutions[1].completedAt=s.collections.sessionExecutions[0].completedAt;
 assert.equal(history(s).loadTrend.direction,'indeterminate');assert.equal(proof(s),null);
});

test('legacy and incomplete context preserves history but cannot prove progress',()=>{
 for(const patch of [{variantId:undefined},{side:'unknown'},{loadBasis:undefined}]){
  const s=state([{...row,...patch}],[{...row,...patch,loadKg:25}]);
  assert.equal(history(s).history.length,2);assert.equal(proof(s),null);
 }
});
test('partial peak load and partial reps cannot prove a comparison',()=>{
 const s=state([row,{...row,setNumber:2}],[{...row,loadKg:25},{...row,setNumber:2,reps:undefined,loadKg:undefined}]);
 assert.equal(history(s).latest.maxLoadKg,25);assert.equal(history(s).latest.measuredRepsSets,1);assert.equal(proof(s),null);
});
test('confirmed zero RIR is preserved and numeric aliases agree across engines',()=>{
 const s=state([row],[{...row,rir:'0',actual_rir:0,reps:'8',actual_reps:8,rpe:'7,0',actualRpe:7}]);
 assert.equal(history(s).latest.averageRir,0);assert.equal(memory(s).latest.averageRir,0);assert.equal(summary(s).volumeDelta,0);
});
