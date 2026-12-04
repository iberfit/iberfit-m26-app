import test from 'node:test';
import assert from 'node:assert/strict';
import {clientIriAreaRatings} from '../src/m26/workflows/iri-client-area-ratings.js';

test('client IRI area ratings stay descriptive for field protocols',()=>{
  const draft={
    mobility:{
      ankle:{leftBest:8,rightBest:8,pain:'No'},
      posteriorChain:{leftBest:7,rightBest:8},
      assistedSquat:{depth:'Completa',knees:'Buena alineación',trunk:'Ligeramente curvado.'},
    },
    strength:{
      squat60:{repetitions:35},
      push:{variant:'knees',repetitions:8},
      trxRow:{repetitions:6,handleHeightCm:100},
      core:{frontPlankSeconds:34},
    },
    cardio:{
      protocol:'treadmill-3min-field',
      valid:true,
      durationSeconds:180,
      locomotionMode:'jog',hrMethod:'manual',
      finalHr:150,oneMinuteHr:110,twoMinuteHr:100,
      deltaOneMinute:40,
      deltaTwoMinute:50,
      rpe:5,
      speedKmh:8,
      inclinePercent:2,
      recoveryMode:'standing-passive',
    },
  };
  const ratings=clientIriAreaRatings(draft,{domainScores:{}});
  assert.equal(ratings.movement.score,9);
  assert.equal(ratings.strength.score,6);
  assert.equal(ratings.recovery.score,8.5);
  assert.equal(ratings.movement.basis,'valoracion-iberfit');
  assert.equal(ratings.strength.basis,'valoracion-iberfit');
  assert.equal(ratings.recovery.basis,'valoracion-iberfit');
});

test('compatible normalized scores take precedence over descriptive ratings',()=>{
  const ratings=clientIriAreaRatings({
    mobility:{ankle:{leftBest:8,rightBest:8,pain:'No'}},
  },{
    domainScores:{mobility:{score10:7.4}},
  });
  assert.equal(ratings.movement.score,7.5);
  assert.equal(ratings.movement.basis,'baremo-compatible');
});

test('missing or invalid domains do not manufacture ratings',()=>{
  const ratings=clientIriAreaRatings({
    mobility:{skipped:true},
    strength:{skipped:true},
    cardio:{valid:false,deltaOneMinute:50},
  },{domainScores:{}});
  assert.equal(ratings.movement,null);
  assert.equal(ratings.strength,null);
  assert.equal(ratings.recovery,null);
});


test('IRI orientative ratings exclude missing symptom and technique observations from coverage',()=>{
 const ankle={leftBest:8,rightBest:8};
 for(const pain of [undefined,'','Sin registro','No registrado',false])assert.equal(clientIriAreaRatings({mobility:{ankle:{...ankle,pain}}}).movement,null);
 assert.equal(clientIriAreaRatings({mobility:{ankle:{...ankle,pain:'No'}}}).movement.score,10);
 assert.equal(clientIriAreaRatings({mobility:{assistedSquat:{depth:'Completa'}}}).movement,null);
 assert.equal(clientIriAreaRatings({mobility:{ankle:{...ankle,skipped:true,pain:'No'}}}).movement,null);
});
test('IRI orientative ratings exclude explicitly invalid or omitted strength observations',()=>{
 const strength={lowerBody:{skipped:true},squat60:{repetitions:45},push:{repetitions:20,valid:false},trxRow:{repetitions:15,valid:true}};
 assert.equal(clientIriAreaRatings({strength}).strength,null);
 assert.equal(clientIriAreaRatings({strength:{...strength,core:{frontPlankSeconds:60}}}).strength.score,8);
 assert.equal(clientIriAreaRatings({strength:{push:{repetitions:false},trxRow:{repetitions:'0x10'},core:{frontPlankSeconds:60}}}).strength,null);
});
test('IRI rejects invalid normative values and skipped domains even when stale scores are present',()=>{
 const scoring={domainScores:{mobility:{score10:8},strength:{score10:9},cardio:{score10:7}}};
 assert.deepEqual(clientIriAreaRatings({mobility:{skipped:true},strength:{skipped:true},cardio:{skipped:true}},scoring),{movement:null,strength:null,recovery:null});
 assert.equal(clientIriAreaRatings({}, {domainScores:{mobility:{score10:11}}}).movement,null);
 assert.equal(clientIriAreaRatings({cardio:{valid:true,deltaOneMinute:false}}).recovery,null);
});


test('IRI field recovery rating requires configured protocol and corroborated readings',()=>{
 const cardio={protocol:'treadmill-3min-field',valid:true,durationSeconds:180,locomotionMode:'jog',hrMethod:'manual',recoveryMode:'standing-passive',speedKmh:8,inclinePercent:2,finalHr:150,oneMinuteHr:110,twoMinuteHr:100,deltaOneMinute:40,deltaTwoMinute:50,rpe:5};
 const score=overrides=>clientIriAreaRatings({cardio:{...cardio,...overrides}}).recovery;
 assert.equal(score({}).score,8.5);
 for(const override of [{protocol:'ymca-3min-standard'},{protocol:'unknown'},{durationSeconds:60},{hrMethod:''},{oneMinuteHr:null},{deltaOneMinute:41},{deltaTwoMinute:51},{valid:false}])assert.equal(score(override),null);
 assert.equal(score({deltaOneMinute:undefined}).score,8.5);
 assert.equal(score({twoMinuteHr:null}).score,7.5);
});
