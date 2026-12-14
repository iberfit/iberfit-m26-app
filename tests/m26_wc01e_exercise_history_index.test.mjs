import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExercisePerformanceMemory,createExercisePerformanceMemoryReader,listExercisePerformanceMemories} from '../src/m26/engagement/exercise-performance-engine.js';

const now=new Date('2026-12-14T12:00:00Z');
const row=(exerciseId,reps=8,extra={})=>({exerciseId,setNumber:1,reps,loadKg:20,rpe:7,...extra});
const execution=(id,day,results,extra={})=>({id,clientId:'a',status:'completed',completedAt:`2026-12-${String(day).padStart(2,'0')}T10:00:00Z`,results,...extra});
const state=records=>({collections:{sessionExecutions:records},pendingOperations:[],conflicts:[],rejectedOperations:[]});
function fixture(){return state([
  execution('early',1,[row('squat',10),row('row',12)]),
  execution('middle',5,[row('squat',8),row('squat',7,{setNumber:2}),row('press',9)]),
  execution('recent',9,[row('row',11),row('press',10),row('skipped-only',99,{skipped:true})]),
  execution('pending',10,[row('squat',99),row('pending-only')],{syncStatus:'pending'}),
  execution('conflict',11,[row('row',1)]),execution('conflict',11,[row('row',99)]),
  execution('other-client',12,[row('squat',99),row('other-only')],{clientId:'b'}),
  execution('future',15,[row('press',99)]),
]);}
const queries=['squat','row','press','skipped-only','pending-only','other-only','missing'];
function assertParity(s,client,ids,options={now,limit:20}){
  const read=createExercisePerformanceMemoryReader(s,client,options);
  for(const id of ids)assert.deepEqual(read(id),buildExercisePerformanceMemory(s,client,id,options),id);
  return read;
}

test('multi-exercise reader preserves full canonical evidence after second lookup',()=>{
  const read=assertParity(fixture(),'a',queries);
  assert.equal(read('squat').exposureCount,2);
  assert.equal(read('squat').excludedUnconfirmedExposures,1);
  assert.equal(read('row').excludedConflictingExposures,1);
  assert.equal(read('skipped-only').exposureCount,0);
  assert.equal(read('pending-only').exposureCount,0);
  assert.equal(read('other-only').exposureCount,0);
  assert.deepEqual(read('squat').latest.sets.map(s=>s.reps),[8,7]);
});
test('different query ordering and repeated reads retain canonical identity',()=>{
  const read=assertParity(fixture(),'a',[...queries].reverse());
  const first=read('squat');assert.equal(read('squat'),first);
  assert.ok(Object.isFrozen(first));
});
test('bounded history and all-time records stay equivalent',()=>{
  const read=assertParity(fixture(),'a',queries,{now,limit:1});
  assert.equal(read('squat').history.length,1);
  assert.equal(read('squat').exposureCount,2);
});
test('independent readers do not share client, date window or hydration data',()=>{
  const s=fixture(),a=assertParity(s,'a',queries),b=assertParity(s,'b',queries);
  assert.equal(b('squat').latest.totalReps,99);
  assert.notEqual(a('squat').latest.totalReps,b('squat').latest.totalReps);
  assertParity(s,'a',queries,{now,from:new Date('2026-12-06T00:00:00Z'),limit:20});
  const fresh=assertParity(state([execution('fresh',13,[row('squat',17)])]),'a',queries);
  assert.equal(fresh('squat').latest.totalReps,17);
  assert.equal(a('squat').exposureCount,2);
});
test('preferred history list keeps order and exact evidence',()=>{
  const s=fixture(),list=listExercisePerformanceMemories(s,'a',{now,limit:3,historyLimit:1,preferredExerciseIds:['squat','press']});
  assert.ok(list.length>0);assert.equal(new Set(list.map(m=>m.exerciseId)).size,list.length);
  for(const m of list)assert.deepEqual(m,buildExercisePerformanceMemory(s,'a',m.exerciseId,{now,limit:1}));
});
test('large sparse archive preserves every exercise projection',()=>{
  const s=state(Array.from({length:240},(_,i)=>execution(`hist-${i}`,1+i%13,[row(`ex-${i%24}`,8+i%7),row(`ex-${(i+3)%24}`,10)])));
  const before=JSON.stringify(s);
  assertParity(s,'a',Array.from({length:25},(_,i)=>`ex-${i}`),{now,limit:3});
  assert.equal(JSON.stringify(s),before);
});
