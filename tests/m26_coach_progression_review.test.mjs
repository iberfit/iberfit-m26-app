import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExercisePerformanceMemory} from '../src/m26/engagement/exercise-performance-engine-core.js';
import {coachProgressionReview,bestComparableStrengthExposure,coachStrengthRangeProposal} from '../src/m26/workflows/coach-progression-review.js';

function memory(records){
 return buildExercisePerformanceMemory({collections:{sessionExecutions:records.map((row,i)=>({
  id:'ex-'+i,clientId:'c',status:'completed',syncStatus:'clean',
  completedAt:new Date(Date.UTC(2026,10,i+1)).toISOString(),
  results:[1,2].map(setNumber=>({exerciseId:'squat',setNumber,reps:row.reps,load:row.load??'20 kg',rpe:row.rpe,...row.extra}))
 }))}},'c','squat');
}
const strength={name_es:'Sentadilla',measurementProfile:'strength'};
test('strength decision support recognizes stable and worsening effort without changing prescription',()=>{
 const stable=memory([{reps:10,rpe:7},{reps:10,rpe:7}]);
 assert.equal(coachProgressionReview(stable,strength)?.kind,'maintain-review');
 const worse=memory([{reps:10,rpe:7},{reps:10,rpe:9}]);
 assert.equal(coachProgressionReview(worse,strength)?.kind,'recovery-review');
 assert.equal(worse.latest.sets[0].load.raw,'20 kg');
});
test('progress requires three comparable exposures and real effort',()=>{
 const two=memory([{reps:8,rpe:8},{reps:10,rpe:7}]);
 assert.equal(coachProgressionReview(two,strength),null);
 const three=memory([{reps:8,rpe:8},{reps:10,rpe:7.5},{reps:12,rpe:7}]);
 assert.equal(coachProgressionReview(three,strength)?.kind,'progress-review');
 assert.equal(coachProgressionReview(three,{name_es:'Running',measurementProfile:'endurance'}),null);
 const missing=memory([{reps:10,rpe:7},{reps:10,rpe:null}]);
 assert.equal(coachProgressionReview(missing,strength),null);
 const changed=memory([{reps:10,rpe:7},{reps:10,rpe:7,load:'25 kg'}]);
 assert.equal(coachProgressionReview(changed,strength),null);
 const changedUnits=memory([{reps:10,rpe:7},{reps:10,rpe:7,load:'20 lb'}]);
 assert.equal(coachProgressionReview(changedUnits,strength),null);
 const noLoad=memory([{reps:10,rpe:7,load:''},{reps:10,rpe:7,load:''}]);
 assert.equal(coachProgressionReview(noLoad,strength),null);
});

test('Coach review exposes measured evidence without inventing missing context',()=>{
 const m=memory([{reps:8,rpe:8},{reps:10,rpe:7.5},{reps:12,rpe:7}]);
 const review=coachProgressionReview(m,strength);
 assert.equal(review.kind,'progress-review');
 assert.deepEqual(review.facts,{sets:2,load:20,unit:'kg',previous:{totalReps:20,averageRpe:7.5},latest:{totalReps:24,averageRpe:7},explicitContext:false,pointsUsed:3});
 assert.ok(Object.isFrozen(review.facts.latest));
});
test('Coach review rejects different recorded equipment or side despite equivalent numeric load',()=>{
 const m=memory([{reps:10,rpe:7,extra:{equipmentId:'machine-a',side:'left'}},{reps:10,rpe:7,extra:{equipmentId:'machine-b',side:'right'}}]);
 assert.equal(coachProgressionReview(m,strength),null);
});
test('Coach progression never treats a mismatched older context as corroboration',()=>{
 const m=memory([{reps:8,rpe:8,extra:{equipmentId:'machine-a'}},{reps:10,rpe:7.5,extra:{equipmentId:'machine-b'}},{reps:12,rpe:7,extra:{equipmentId:'machine-b'}}]);
 assert.notEqual(coachProgressionReview(m,strength)?.kind,'progress-review');
});

const context={variantId:'standard',equipmentId:'machine-a',loadBasis:'total',side:'bilateral',loadUnit:'kg'};
test('MASTERY best reference measures reps at the same observed load and context',()=>{
 const m=memory([{reps:13,rpe:8,extra:context},{reps:8,rpe:7,extra:context},{reps:10,rpe:7,extra:context}]);
 const best=bestComparableStrengthExposure(m,strength);
 assert.equal(best.totalReps,26);assert.equal(best.load,20);
 assert.equal(best.sets,2);assert.equal(best.unit,'kg');assert.equal(best.pointsUsed,3);
 assert.equal(best.completedAt,m.history[2].completedAt);
 assert.equal(best.averageRpe,8);assert.ok(Object.isFrozen(best));
});
test('MASTERY reference excludes incompatible loads, equipment, owner and insufficient context',()=>{
 const m=memory([{reps:99,rpe:8,extra:{...context,equipmentId:'other'}},
 {reps:50,rpe:8,load:'25 kg',extra:context},{reps:12,rpe:7,extra:context},{reps:10,rpe:7,extra:context}]);
 assert.equal(bestComparableStrengthExposure(m,strength)?.totalReps,24);
 const foreign={...m.history[1],clientId:'foreign'};
 assert.equal(bestComparableStrengthExposure({...m,history:[m.latest,foreign]},strength),null);
 assert.equal(bestComparableStrengthExposure(memory([{reps:10,rpe:7},{reps:12,rpe:7}]),strength),null);
 assert.equal(bestComparableStrengthExposure(m,{measurementProfile:'endurance'}),null);
});

const rangePlan={sets:2,reps:'8–15',plannedLoad:'20 kg',targetRpe:8,targetRir:2};
const progressionMemory=()=>memory([{reps:8,rpe:8,extra:{...context,rir:2}},
 {reps:10,rpe:7.5,extra:{...context,rir:3}},{reps:12,rpe:7,extra:{...context,rir:3}}]);
test('MASTERY progression proposal stays inside the Coach range without increasing load',()=>{
 const m=progressionMemory(),before=structuredClone(rangePlan);
 const p=coachStrengthRangeProposal(m,strength,rangePlan);
 assert.deepEqual(p,{sets:2,reps:13,load:20,unit:'kg',priorReps:12,minRir:3,targetRir:2,pointsUsed:3,range:{low:8,high:15}});
 assert.deepEqual(rangePlan,before);assert.ok(Object.isFrozen(p));
 assert.equal(m.latest.sets[0].reps,12);
});
test('MASTERY no numerical proposal for incompatible or exhausted prescription',()=>{
 const m=progressionMemory();
 for(const patch of [{reps:'8–12'},{reps:'12'},{reps:'30 s'},{sets:3},{plannedLoad:'20 lb'},{plannedLoad:'22.5 kg'},
 {plannedLoad:'20'},{targetRir:3},{targetRpe:6},{targetRir:null},{alternativeId:'another'}]){
  assert.equal(coachStrengthRangeProposal(m,strength,{...rangePlan,...patch}),null,JSON.stringify(patch));
 }
 assert.equal(coachStrengthRangeProposal(m,{measurementProfile:'endurance'},rangePlan),null);
});
test('MASTERY proposal requires scoped longitudinal evidence and observed RIR on every latest set',()=>{
 const m=progressionMemory();
 const absent=memory([{reps:8,rpe:8,extra:context},{reps:10,rpe:7.5,extra:context},{reps:12,rpe:7,extra:context}]);
 assert.equal(coachStrengthRangeProposal(absent,strength,rangePlan),null);
 assert.equal(coachStrengthRangeProposal({...m,history:[m.latest,m.previous,{...m.history[2],clientId:'foreign'}]},strength,rangePlan),null);
 assert.equal(coachStrengthRangeProposal({...m,history:[m.latest,m.previous,m.previous]},strength,rangePlan),null);
});
