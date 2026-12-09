import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {coachLoadDisplayEvidence,deriveAdminCommandCenter} from '../src/m26/admin/command-center.js';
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


test('PM09D weekly and legacy load evidence never substitute invalid schedules or imply free capacity',()=>{
 const old={capacityHours:20,assignedHours:18};
 assert.equal(coachLoadDisplayEvidence(old).basis,'legacy');
 assert.equal(coachLoadDisplayEvidence(old).percent,90);
 const invalid=coachLoadDisplayEvidence({...old,weeklyCapacity:build([slot('bad',1,900,800)])});
 assert.equal(invalid.basis,'invalid-weekly');assert.equal(invalid.percent,null);assert.equal(invalid.status,'unknown');
 const weekly=coachLoadDisplayEvidence({...old,weeklyCapacity:build([slot('a',1,540,1020)])});
 assert.equal(weekly.basis,'weekly');assert.equal(weekly.percent,0);assert.equal(weekly.status,'unknown');
 const borderline=coachLoadDisplayEvidence({...old,weeklyCapacity:{validSlots:true,capacityMinutes:1000,occupiedMinutes:849}});
 assert.equal(borderline.percent,85);assert.equal(borderline.status,'unknown');
});
test('PM09D Coach load sorting follows displayed weekly basis instead of legacy hours',()=>{
 const cc=deriveAdminCommandCenter({now,coaches:[
   {userId:'legacy',name:'Legacy',capacityHours:10,assignedHours:10},
   {userId:'c',name:'Actual',capacityHours:20,assignedHours:1},
   {userId:'other',name:'Otra',capacityHours:20,assignedHours:20}
 ],availability:[slot('a',1,540,660),slot('b',1,540,660,'other')],appointments:[
   ap('a','2026-12-07T12:00:00Z','2026-12-07T14:00:00Z')
 ]});
 assert.deepEqual(cc.coachLoad.map(row=>row.coachUserId),['c','other','legacy']);
 assert.deepEqual(cc.coachLoad.map(row=>row.display.basis),['weekly','weekly','legacy']);
 assert.equal(cc.coachLoad[0].display.percent,100);
 assert.equal(cc.coachLoad[1].display.percent,0);
 assert.equal(cc.summary.coachesNearCapacity,2);
});
test('PM09D both Admin views use the shared load evidence and disclose measurement basis',()=>{
 const renderer=readFileSync(new URL('../src/m26/admin/route-render.js',import.meta.url),'utf8');
 assert.ok(renderer.includes('const evidence=coachLoadDisplayEvidence(item)'));
 assert.ok(renderer.includes('const evidence=coachLoadDisplayEvidence(coach)'));
 assert.ok(renderer.includes('Horas asignadas (registro anterior)'));
 assert.ok(renderer.includes('Agenda visible'));
 assert.ok(renderer.includes('data-coach-load-basis'));
});

test('UX07B daily capacity splits across Santiago midnight, unions overlaps and never infers spare capacity',()=>{
 const m=build([slot('a',1,540,600),slot('b',2,540,660)],[
  ap('a','2026-12-08T02:00:00Z','2026-12-08T04:00:00Z'),
  ap('b','2026-12-08T03:30:00Z','2026-12-08T05:00:00Z','completada'),
  ap('c','2026-12-08T04:00:00Z','2026-12-08T05:00:00Z','propuesta'),
  ap('d','2026-12-08T04:00:00Z','2026-12-08T05:00:00Z','confirmada','other'),
  ap('e','2026-12-09T10:00:00Z','2026-12-09T11:00:00Z')]);
 assert.deepEqual(m.days.slice(0,3).map(d=>[d.date,d.minutes,d.occupiedMinutes,d.completedMinutes,d.proposedMinutes,d.nominalExcessMinutes]),[
  ['2026-12-07',60,60,0,0,0],['2026-12-08',120,120,90,60,0],['2026-12-09',0,60,0,0,null]]);
 for(const key of ['occupiedMinutes','completedMinutes','proposedMinutes'])assert.equal(m.days.reduce((sum,d)=>sum+d[key],0),m[key]);
 assert.equal(m.coverage,'visible-agenda-only');
 assert.equal(build([slot('bad',1,900,800)]).days[0].nominalExcessMinutes,null);
 const excess=build([slot('a',1,540,570)],[ap('a','2026-12-07T12:00:00Z','2026-12-07T13:00:00Z')]);
 assert.equal(excess.days[0].nominalExcessMinutes,30);
});
test('UX07B civil-day attribution respects both Chilean DST transitions and week clipping',()=>{
 const spring=buildCoachWeeklyCapacity({coachId:'c',availability:[slot('a',0,0,1440)],now:'2026-09-06T12:00:00Z',appointments:[ap('a','2026-09-05T23:00:00-04:00','2026-09-06T04:00:00-03:00')]});
 assert.equal(spring.days[5].occupiedMinutes,60);
 assert.equal(spring.days[6].occupiedMinutes,180);
 assert.equal(spring.occupiedMinutes,240);
 const autumn=buildCoachWeeklyCapacity({coachId:'c',availability:[slot('a',6,0,1440)],now:'2026-04-04T12:00:00Z',appointments:[ap('a','2026-04-04T23:00:00-03:00','2026-04-05T01:00:00-04:00')]});
 assert.equal(autumn.days[5].occupiedMinutes,120);
 assert.equal(autumn.days[6].occupiedMinutes,60);
 assert.equal(autumn.occupiedMinutes,180);
});
test('UX07B day breakdown discloses its evidence and keeps editing under the existing capability',()=>{
 const renderer=readFileSync(new URL('../src/m26/admin/route-render.js',import.meta.url),'utf8');
 assert.match(renderer,/Las completadas forman parte de las ocupadas; las propuestas se muestran aparte/u);
 assert.match(renderer,/Citas sin horario configurado/u);
 assert.match(renderer,/Supera la capacidad nominal diaria/u);
 assert.match(renderer,/canEdit&&model.validSlots/u);
 assert.match(renderer,/canManageAvailability&&coach.availabilityEditable===true/u);
});

test('Mastery weekly occupancy remains bounded across all seven civil days and clips both week edges',()=>{
 const m=build([slot('a',1,540,600)],[ap('long','2026-12-06T03:00:00Z','2026-12-15T03:00:00Z','completada')]);
 assert.equal(m.days.length,7);
 assert.deepEqual(m.days.map(d=>d.occupiedMinutes),Array(7).fill(1440));
 assert.deepEqual(m.days.map(d=>d.completedMinutes),Array(7).fill(1440));
 assert.equal(m.occupiedMinutes,10080);
 assert.equal(m.completedMinutes,10080);
 assert.equal(m.proposedMinutes,0);
});

test('EX23 daily capacity exceptions prompt team review despite low weekly occupancy',async()=>{
 const {adminPrimaryDecision}=await import('../src/m26/admin/command-center.js');
 const availability=[slot('a',1,540,600),slot('b',2,540,1020)];
 const cc=deriveAdminCommandCenter({now,coaches:[{userId:'c'}],availability,appointments:[
  ap('a','2026-12-07T12:00:00Z','2026-12-07T14:00:00Z')]});
 assert.equal(cc.coachLoad[0].weeklyCapacity.identifiedPercent,22);
 const action=adminPrimaryDecision(cc);
 assert.equal(action.kind,'capacity');assert.equal(action.area,'admin-equipo');
 assert.match(action.detail,/diaria/u);
 const unscheduled=deriveAdminCommandCenter({now,coaches:[{userId:'c'}],availability,appointments:[
  ap('b','2026-12-09T12:00:00Z','2026-12-09T13:00:00Z')]});
 assert.equal(adminPrimaryDecision(unscheduled).kind,'capacity');
 assert.equal(adminPrimaryDecision({...cc,summary:{unassignedClients:1}}).kind,'unassigned');
});

test('EX23 does not infer a daily exception from invalid or wholly unconfigured availability or proposals',async()=>{
 const {adminPrimaryDecision}=await import('../src/m26/admin/command-center.js');
 const decision=(availability,appointments)=>adminPrimaryDecision(deriveAdminCommandCenter({now,coaches:[{userId:'c'}],availability,appointments}));
 const booking=ap('a','2026-12-07T12:00:00Z','2026-12-07T14:00:00Z');
 assert.equal(decision([], [booking]).kind,'routine');
 assert.equal(decision([slot('bad',1,900,800)],[booking]).kind,'routine');
 assert.equal(decision([slot('a',1,540,600)],[{...booking,status:'propuesta'}]).kind,'routine');
});
