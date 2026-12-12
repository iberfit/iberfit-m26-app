import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clientPlanningCalendarModel} from '../src/m26/rc39/route-render.js';
const item=(id,startAt,appointmentId)=>({id,startAt,appointmentId});
const now=new Date('2026-12-11T15:00:00Z');
const sample=[item('past-old','2026-12-01'),item('future-later','2026-12-18'),item('past-recent','2026-12-10'),item('unscheduled',null),item('today','2026-12-11'),item('future-first','2026-12-12')];
test('HX05 keeps chronological data but places today and upcoming dates first in reading order',()=>{
  const m=clientPlanningCalendarModel(sample,now);
  assert.deepEqual(m.calendarDays,['2026-12-01','2026-12-10','2026-12-11','2026-12-12','2026-12-18']);
  assert.deepEqual(m.navigationDays,['2026-12-11','2026-12-12','2026-12-18','unscheduled','2026-12-10','2026-12-01']);
  assert.equal(m.primaryDay,'2026-12-11');assert.equal(m.useCalendar,true);
});
test('HX05 keeps every row exactly once, does not mutate source, and leaves repeated prescriptions distinct',()=>{
  const rows=Object.freeze([item('same','2026-12-12','a'),item('same','2026-12-13','b'),item('x',null)].map(Object.freeze));
  const m=clientPlanningCalendarModel(rows,now);assert.equal(m.useCalendar,true);
  assert.deepEqual(m.navigationDays.flatMap(k=>m.dates.get(k)),rows);
  assert.equal(m.dates.get('2026-12-12')[0].appointmentId,'a');assert.equal(m.dates.get('2026-12-13')[0].appointmentId,'b');
});
test('HX05 if today is absent the next scheduled day opens before historical dates',()=>{
  const m=clientPlanningCalendarModel(sample.filter(x=>x.id!=='today'),now);
  assert.equal(m.primaryDay,'2026-12-12');assert.equal(m.navigationDays[0],m.primaryDay);
});
test('HX05 unscheduled work comes before past dates, without inventing dates',()=>{
  const m=clientPlanningCalendarModel([item('old','2026-12-01'),item('recent','2026-12-10'),item('missing','not-a-date')],now);
  assert.deepEqual(m.navigationDays,['unscheduled','2026-12-10','2026-12-01']);assert.equal(m.primaryDay,'unscheduled');
  assert.equal(m.dates.get('unscheduled')[0].id,'missing');
});
test('HX05 only past dates: latest visible date is first, not described as a completion',()=>{
  const m=clientPlanningCalendarModel([item('old','2026-12-01'),item('recent','2026-12-10')],now);
  assert.deepEqual(m.navigationDays,['2026-12-10','2026-12-01']);assert.equal(m.primaryDay,'2026-12-10');
});
test('HX05 Santiago civil dates and real instants preserve the intended day near UTC midnight',()=>{
  const rows=[item('a','2026-12-11'),item('b','2026-12-12T01:30:00Z')];
  for(const clock of ['2026-12-11','2026-12-12T01:30:00Z',new Date('2026-12-12T01:30:00Z')]){
    const m=clientPlanningCalendarModel(rows,clock);assert.equal(m.today,'2026-12-11');assert.equal(m.dates.get('2026-12-11').length,2);assert.equal(m.primaryDay,'2026-12-11');
  }
});
test('HX05 empty data and invalid clocks do not fabricate today or an active date',()=>{
  const m=clientPlanningCalendarModel([],now);assert.deepEqual(m.navigationDays,[]);assert.equal(m.primaryDay,null);assert.equal(m.useCalendar,false);
  const unknown=clientPlanningCalendarModel(sample,'not-a-date');assert.equal(unknown.today,null);assert.equal(unknown.navigationDays.length,6);
  // An unknown clock must not assign a historical or future date as today.
  assert.equal(unknown.calendarDays.length,5);
  assert.equal(unknown.navigationDays[0],unknown.primaryDay);
  const onlyDated=clientPlanningCalendarModel(sample.filter(x=>x.startAt),null);
  assert.equal(onlyDated.today,null);assert.equal(onlyDated.navigationDays[0],onlyDated.primaryDay);
});
test('HX05 real renderer uses the same sequence for links and groups, preserving explicit start restrictions',()=>{
  const s=readFileSync(new URL('../src/m26/rc39/route-render.js',import.meta.url),'utf8');
  assert.match(s,/navigationDays\.map\(\(key\)=>\{/u);
  assert.match(s,/const groups=navigationDays\.map\(key=>\{\s*const dayItems=dates\.get\(key\)\|\|\[\];/u);
  assert.match(s,/renderClientSessionsProgressive\(dayItems,options\.contractModality,\{serviceActive:options\.serviceActive,\.\.\.options\.assets\}\)/u);
  assert.match(s,/const expand=options\.expandAll===true\|\|isPrimary;/u);
});
