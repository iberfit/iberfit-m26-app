import test from 'node:test';
import assert from 'node:assert/strict';
import {agendaVisibleHourWindow} from '../src/m26/agenda/fullcalendar-agenda.js';
import {coachAgendaSections} from '../src/m26/rc39/route-render.js';
import {deriveLiveSessionIntelligence} from '../src/m26/intelligence/live-session-intelligence.js';
const windowFor=(start,end)=>agendaVisibleHourWindow([{start,end}]);
const full={slotMinTime:'00:00:00',slotMaxTime:'24:00:00'};
test('cross-midnight and multi-day appointments expose both ends of the real time window',()=>{
 for(const end of ['2026-12-08T00:01:00-03:00','2026-12-08T08:30:00-03:00','2026-12-09T00:00:00-03:00'])assert.deepEqual(windowFor('2026-12-07T21:00:00-03:00',end),full);
 assert.deepEqual(windowFor('2026-12-07T21:00:00-03:00','2026-12-08T00:00:00-03:00'),{slotMinTime:'06:00:00',slotMaxTime:'24:00:00'});
});
test('an appointment already in progress across local midnight is in today, not future',()=>{
 const now=new Date('2026-12-08T00:15:00-03:00');
 const row={id:'night',status:'confirmada',startAt:'2026-12-07T23:30:00-03:00',endAt:'2026-12-08T00:30:00-03:00'};
 assert.equal(coachAgendaSections([row],now)[0].key,'today');
 assert.equal(coachAgendaSections([row],new Date('2026-12-08T00:31:00-03:00'))[0].key,'history');
});
const sample=(seconds,bpm,phase='rest',setNumber=1,code='valid')=>({schemaVersion:'iberfit.telemetry.v1',eventType:'heart_rate_sample',recordedAt:new Date(Date.UTC(2026,11,7,12,0,seconds)).toISOString(),raw:{heartRateBpm:bpm},quality:{grade:'alta',code},context:{phase,blockId:'b',exerciseId:'ex',setNumber}});
const derive=(events,extra={})=>deriveLiveSessionIntelligence({liveTelemetry:{status:'connected',timeline:{events}},...extra});
test('a phase boundary separates rests even when the intermediate work sample is rejected',()=>{
 for(const code of ['valid','poor_contact']){
 const r=derive([sample(0,150),sample(10,130),sample(15,170,'work',1,code),sample(25,140),sample(40,135)]);
 assert.equal(r.recoveryDuringRest.length,2);assert.equal(r.latestRecovery.dropBpm,5);assert.equal(r.latestRecovery.elapsedSeconds,15);
 }
});
test('invalid rest readings are not observations and unknown set is not set zero',()=>{
 const r=derive([sample(0,150,'rest',null),sample(5,null,'rest',null),sample(10,130,'rest',null)]);
 assert.equal(r.latestRecovery.setNumber,null);assert.equal(r.timeline.points[0].setNumber,null);assert.equal(r.latestRecovery.sampleCount,2);assert.equal(r.latestRecovery.dropBpm,20);
});
test('omitted, unconfirmed and contradictory set records cannot appear as recorded effort',()=>{
 const event=sample(1,140,'work');const row={exerciseId:'ex',setNumber:1,reps:10,rpe:7,rir:0,completedAt:sample(2,140).recordedAt};const queue=[{blockId:'b',exerciseId:'ex',sets:1}];
 for(const patch of [{skipped:true},{completed:false},{serverConfirmed:false},{status:'omitida'}])assert.equal(derive([event],{queue,results:{'ex:1':{...row,...patch}}}).setCorrelations.length,0);
 assert.equal(derive([event],{queue,results:{'ex:1':row},skippedSets:{'ex:1':{reason:'omitted'}}}).setCorrelations.length,0);
 assert.equal(derive([event],{queue,results:{'ex:1':row}}).latestSetCorrelation.rir,0);
});
test('rejected rest readings cannot bridge a long gap between observed readings',()=>{
 const r=derive([sample(0,150),sample(50,null),sample(100,null),sample(150,120)]);
 assert.equal(r.recoveryDuringRest.length,2);assert.equal(r.latestRecovery.available,false);
});
