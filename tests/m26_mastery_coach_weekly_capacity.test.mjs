import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCoachWeeklyCapacity,coachCapacityWeek,coachAvailabilityMinute,coachAvailabilityClock} from '../src/m26/admin/coach-capacity.js';
const now=new Date('2026-12-07T18:00:00Z');
const slot=(id,weekday,start_minute,end_minute,coach_user_id='c')=>({id,weekday,start_minute,end_minute,coach_user_id,mode:'presencial',active:true,revision:0});
const ap=(id,startAt,endAt,status='confirmada',coachUserId='c')=>({id,startAt,endAt,status,coachUserId});
const build=(availability,appointments=[])=>buildCoachWeeklyCapacity({coachId:'c',availability,appointments,now});
test('MASTERY capacity uses Santiago civil Monday and excludes next Monday',()=>{
 const w=coachCapacityWeek(now);
 assert.equal(w.from,'2026-12-07');assert.equal(w.through,'2026-12-13');
 assert.equal(new Date(w.start).toISOString(),'2026-12-07T03:00:00.000Z');
 assert.equal(new Date(w.end).toISOString(),'2026-12-14T03:00:00.000Z');
});
test('MASTERY nominal capacity unions shifts without doubling modalities and excludes other owners',()=>{
 const m=build([slot('a',1,540,720),slot('b',1,660,780),slot('c',1,840,960),slot('foreign',1,0,1440,'other')]);
 assert.equal(m.capacityMinutes,360);assert.equal(m.days[0].weekday,1);assert.equal(m.days[0].minutes,360);
 assert.equal(build([]).capacityMinutes,null);
 assert.equal(build([slot('bad',1,900,800)]).validSlots,false);
});
test('MASTERY occupancy is distinct agenda time, separates completed and proposed, ignores cancelled and other Coaches',()=>{
 const m=build([slot('a',1,540,1020)],[
 ap('a','2026-12-07T12:00:00Z','2026-12-07T14:00:00Z'),
 ap('b','2026-12-07T13:00:00Z','2026-12-07T15:00:00Z','completada'),
 ap('c','2026-12-07T15:00:00Z','2026-12-07T16:00:00Z','propuesta'),
 ap('d','2026-12-07T16:00:00Z','2026-12-07T17:00:00Z','cancelada'),
 ap('e','2026-12-07T16:00:00Z','2026-12-07T17:00:00Z','confirmada','other'),
 ap('f','2026-12-14T03:00:00Z','2026-12-14T04:00:00Z')]);
 assert.equal(m.capacityMinutes,480);assert.equal(m.occupiedMinutes,180);assert.equal(m.completedMinutes,120);
 assert.equal(m.proposedMinutes,60);assert.equal(m.identifiedPercent,38);
});
test('MASTERY unknown owner and malformed timestamps never become assigned hours; cross-week bookings are clipped',()=>{
 const m=build([slot('a',1,540,600)],[
 ap('a','2026-12-07T02:30:00Z','2026-12-07T04:30:00Z'),
 ap('b','2026-12-07T12:00:00Z','2026-12-07T13:00:00Z','confirmada',null),
 {...ap('c','2026-12-07T12:00:00Z','2026-12-07T13:00:00Z'),coach_id:'other'},
 ap('d','2026-02-30T12:00:00Z','2026-12-07T13:00:00Z')]);
 assert.equal(m.occupiedMinutes,90);assert.equal(m.identifiedPercent,150);
 assert.equal(m.unattributed,2);assert.equal(m.uncertain,1);
 assert.equal(m.coverage,'visible-agenda-only');
});
test('MASTERY availability validates time values including midnight end',()=>{
 assert.equal(coachAvailabilityMinute('09:30'),570);assert.equal(coachAvailabilityMinute('24:00'),null);
 assert.equal(coachAvailabilityMinute('24:00',{end:true}),1440);assert.equal(coachAvailabilityMinute('12:60'),null);
 assert.equal(coachAvailabilityClock(1440),'24:00');
});
