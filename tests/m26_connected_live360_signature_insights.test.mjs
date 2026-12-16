import test from 'node:test';
import assert from 'node:assert/strict';
import {signatureActivityWindow as window,signatureActivityPace as pace} from '../src/m26/activities/signature-sport-insights.js';
import {composeUniversalActivityPreview} from '../src/m26/activities/universal-activity-preview.js';
import {createFreeActivity} from '../src/m26/activities/free-activity.js';
import {freeActivitySportMetrics} from '../src/m26/activities/free-activity-panel.js';
const now=Date.parse('2026-12-15T01:00:00Z'),at=s=>Date.parse(s),row=(start='2026-12-14T12:00:00Z',opts={})=>({start:at(start),end:at(start)+3600000,activeSeconds:1800,distanceMeters:5000,sport:'running',origin:'own',provider:'iberfit',...opts});
const w=(rows,opts={})=>window(rows,{now,...opts});
test('Santiago date not UTC; seven calendar buckets and 28-day windows',()=>{const r=w([row()],{days:7});assert.equal(r.endDay,'2026-12-14');assert.equal(r.startDay,'2026-12-08');assert.equal(r.buckets.length,7);assert.equal(r.buckets[6].activeSeconds,1800);assert.equal(w([]).buckets.length,4);});
test('day boundary uses actual Santiago date and start day attribution',()=>{const r=w([row('2026-12-08T02:59:00Z'),row('2026-12-08T03:00:00Z')],{days:7});assert.equal(r.rows.length,1);assert.equal(r.excludedOverlaps,1);assert.equal(r.sessions,0);});
test('DST spring calendar stays seven days even on short day',()=>{const r=window([row('2026-09-06T04:05:00Z')],{now:at('2026-09-12T20:00:00Z'),days:7});assert.equal(r.startDay,'2026-09-06');assert.equal(r.sessions,1);assert.equal(r.buckets.length,7);});
test('external overlap does not add to or suppress own total',()=>{const a=row(),r=w([a,{...a,origin:'file',provider:'strava'},{...a,origin:'authorized-view',provider:'apple_health'}]);assert.equal(r.sessions,1);assert.equal(r.activeSeconds,1800);assert.equal(r.externalRecords,2);assert.equal(r.rows.length,3);});
test('own overlap excludes both even when a discipline filter hides the conflict',()=>{const a=row(),r=w([a,{...a,sport:'cycling'}],{sport:'running'});assert.equal(r.rows.length,1);assert.equal(r.excludedOverlaps,1);assert.equal(r.sessions,0);assert.equal(r.activeSeconds,null);});
test('adjacent sessions counted, days with records not days trained',()=>{const r=w([row(),row('2026-12-14T13:00:00Z')]);assert.equal(r.sessions,2);assert.equal(r.activeSeconds,3600);assert.equal(r.daysWithRecords,1);assert.equal(r.bySport[0].distanceMeters,10000);});
test('no activity is not zero measured time; true zero remains zero',()=>{assert.equal(w([]).activeSeconds,null);assert.equal(w([row(undefined,{activeSeconds:null})]).activeSeconds,null);assert.equal(w([row(undefined,{activeSeconds:0})]).activeSeconds,0);});
test('partial and absent GPS excluded, distances separated by sport',()=>{const r=w([row(),row('2026-12-13T12:00:00Z',{gpsPartial:true}),row('2026-12-12T12:00:00Z',{distanceMeters:null}),row('2026-12-11T12:00:00Z',{sport:'cycling',distanceMeters:20000}),row('2026-12-10T12:00:00Z',{sport:'strength',distanceMeters:999})]);assert.equal(r.distanceEligible,4);assert.equal(r.distanceKnown,2);assert.equal(r.partialDistance,1);assert.equal(r.bySport.find(s=>s.sport==='running').distanceMeters,5000);assert.equal(r.bySport.find(s=>s.sport==='cycling').distanceMeters,20000);assert.equal(r.bySport.find(s=>s.sport==='strength').distanceMeters,null);});
test('future and malformed rows do not enter totals; invalid config fails',()=>{assert.equal(w([row('2026-12-15T02:00:00Z'),row(undefined,{sport:'unknown'})]).sessions,0);assert.throws(()=>w([],{days:30}));assert.throws(()=>w([],{sport:'fake'}));});
test('speed and pace use actual active duration; swimming per 100 m',()=>{assert.deepEqual(pace(row()),{kind:'pace',value:360,unit:'min/km'});assert.equal(pace(row(undefined,{sport:'cycling'})).value,10);assert.equal(pace(row(undefined,{sport:'swimming',distanceMeters:1000})).value,180);});
test('partial, unknown, too short and non-distance sports never produce pace',()=>{for(const x of [{gpsPartial:true},{distanceMeters:null},{distanceMeters:99},{activeSeconds:null},{activeSeconds:0},{sport:'strength'}])assert.equal(pace(row(undefined,x)),null);assert.equal(freeActivitySportMetrics({sport:'running',distanceMeters:5000,activeMs:1800000,gpsClosureIncomplete:true}).speed,'—');});
test('owner strength metrics preserve missing loads and do not expose identifiers; file remains separate',()=>{const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,identity={role:'client',ownerId:id(1),clientId:id(2)};let t=0;const a=createFreeActivity({id:id(3),sport:'strength',identity,getIdentity:()=>identity,clock:()=>t,wallClock:()=>at('2026-12-14T12:00:00Z')+t});a.start();t=1000;a.addStrengthSet({exerciseId:'squat',reps:8,loadKg:20});a.addStrengthSet({exerciseId:'squat',reps:10,loadKg:null});t=1800000;a.finish();const r=composeUniversalActivityPreview({identity,checkpoints:[a.checkpoint()],now});assert.equal(r.rows[0].strength.recordedVolumeKg,160);assert.equal(r.rows[0].strength.loadedSetCount,1);assert.equal(r.rows[0].heartRate,null);assert.ok(!JSON.stringify(r).includes(id(1)));assert.ok(!JSON.stringify(r).includes('squat'));});

import {signatureArchivedActivityWindow,signatureArchivedActivityComparison} from '../src/m26/activities/signature-sport-insights.js';
const aid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor={role:'client',ownerId:aid(1),clientId:aid(2)};
function archived(id,day,minutes=30,owner=actor,sport='running'){
  let t=0;const start=at(day);const a=createFreeActivity({id:aid(id),sport,identity:owner,getIdentity:()=>owner,clock:()=>t,wallClock:()=>start+t});a.start();t=minutes*60000;a.finish();return a.checkpoint();
}
test('archive evolution uses all authorized rows, independent of visible page and period',()=>{const records=Array.from({length:14},(_,i)=>archived(10+i,`2026-12-${String(i+1).padStart(2,'0')}T12:00:00Z`));const a=signatureArchivedActivityWindow(records,{identity:actor,now,days:28}),b=signatureArchivedActivityWindow(records,{identity:actor,now,days:7});assert.equal(a.sessions,14);assert.equal(a.activeSeconds,25200);assert.equal(b.sessions,7);assert.equal(b.activeSeconds,12600);assert.equal(a.omitted,0);});
test('archive evolution rejects foreign owner, duplicates, active and oversized inputs',()=>{const record=archived(10,'2026-12-14T12:00:00Z');for(const list of [[{...record,ownerId:aid(5)}],[record,record],[{...record,phase:'paused',endedAt:null}],Array(501).fill(record)])assert.throws(()=>signatureArchivedActivityWindow(list,{identity:actor,now}));});
test('archive evolution excludes inconsistent wall time, future sessions and internal overlaps',()=>{const a=archived(10,'2026-12-14T12:00:00Z'),b=archived(11,'2026-12-14T12:15:00Z'),c=archived(12,'2026-12-15T12:00:00Z'),d={...archived(13,'2026-12-13T12:00:00Z'),activeMs:3600000};const r=signatureArchivedActivityWindow([a,b,c,d],{identity:actor,now});assert.equal(r.sessions,0);assert.equal(r.omitted,2);assert.equal(r.excludedOverlaps,2);assert.equal(r.activeSeconds,null);});

test('adjacent archive comparisons use the same civil snapshot with no double-counting',()=>{
 const records=Array.from({length:14},(_,i)=>archived(10+i,`2026-12-${String(i+1).padStart(2,'0')}T12:00:00Z`,i<7?20:30));
 const r=signatureArchivedActivityComparison(records,{identity:actor,now,days:7});
 assert.equal(r.current.startDay,'2026-12-08');assert.equal(r.current.endDay,'2026-12-14');assert.equal(r.previous.startDay,'2026-12-01');assert.equal(r.previous.endDay,'2026-12-07');
 assert.equal(r.current.sessions,7);assert.equal(r.previous.sessions,7);assert.equal(r.current.activeSeconds,12600);assert.equal(r.previous.activeSeconds,8400);assert.equal(r.coverage,'visible-records-only');assert.equal(r.currentDayIncomplete,true);
});
test('overlap across comparison boundary excludes both own sessions',()=>{
 const a=archived(10,'2026-12-08T02:50:00Z',30),b=archived(11,'2026-12-08T03:05:00Z',30);
 const r=signatureArchivedActivityComparison([a,b],{identity:actor,now,days:7});
 for(const p of [r.current,r.previous]){assert.equal(p.sessions,0);assert.equal(p.excludedOverlaps,1);assert.equal(p.activeSeconds,null);}
});
test('missing previous observations remain unknown time, not zero measured time',()=>{
 const r=signatureArchivedActivityComparison([archived(10,'2026-12-14T12:00:00Z')],{identity:actor,now,days:28});
 assert.equal(r.current.sessions,1);assert.equal(r.previous.sessions,0);assert.equal(r.previous.activeSeconds,null);assert.equal(r.previous.startDay,'2026-10-20');assert.equal(r.previous.endDay,'2026-11-16');
});
test('comparison uses calendar dates across Santiago DST and rejects unsupported offsets',()=>{
 const r=signatureArchivedActivityComparison([],{identity:actor,now:at('2026-09-12T20:00:00Z'),days:7});
 assert.equal(r.current.startDay,'2026-09-06');assert.equal(r.previous.startDay,'2026-08-30');assert.equal(r.previous.endDay,'2026-09-05');
 assert.throws(()=>w([],{offsetDays:2}));assert.throws(()=>signatureArchivedActivityComparison([],{identity:actor,now,days:14}));
});
test('comparison preserves owner, duplicate and future-session safety',()=>{
 const record=archived(10,'2026-12-14T12:00:00Z');
 for(const records of [[{...record,ownerId:aid(5)}],[record,record]])assert.throws(()=>signatureArchivedActivityComparison(records,{identity:actor,now}));
 const r=signatureArchivedActivityComparison([archived(11,'2026-12-15T12:00:00Z')],{identity:actor,now,days:7});
 assert.equal(r.current.omitted,1);assert.equal(r.current.sessions+r.previous.sessions,0);
});

test('ordered overlap sweep matches pairwise oracle for nested, equal, adjacent and shuffled intervals',()=>{
 const start=at('2026-12-10T00:00:00Z');let seed=127;const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
 for(let k=0;k<16;k++){
  const records=Array.from({length:80},(_,i)=>{const a=start+random(200)*60000,b=a+(1+random(40))*60000;return row(undefined,{start:a,end:b,activeSeconds:60,sport:i%3?'running':'cycling',origin:i%7?'own':'file',provider:i%7?'iberfit':'strava'});});
  const own=records.filter(x=>x.origin==='own'&&x.provider==='iberfit');
  const ambiguous=own.filter((a,i)=>own.some((b,j)=>i!==j&&a.start<b.end&&b.start<a.end));
  for(const sport of ['','running','cycling']){
   const eligible=own.filter(x=>!sport||x.sport===sport),expected=eligible.filter(x=>!ambiguous.includes(x));
   const result=w(records,{sport});assert.equal(result.sessions,expected.length);assert.equal(result.excludedOverlaps,eligible.length-expected.length);assert.equal(result.activeSeconds,expected.length?expected.length*60:null);
   assert.equal(w([...records].reverse(),{sport}).sessions,result.sessions);
  }
 }
});
test('overlap sweep preserves isolated sessions, nested conflicts, adjacent endpoints and original order',()=>{
 const start=at('2026-12-10T00:00:00Z');const interval=(a,b)=>row(undefined,{start:start+a*60000,end:start+b*60000,activeSeconds:60});
 const records=[interval(40,50),interval(2,3),interval(0,20),interval(20,30),interval(3,4),interval(10,12),interval(30,40)];
 const result=w(records);assert.equal(result.excludedOverlaps,4);assert.equal(result.sessions,3);assert.equal(result.activeSeconds,180);assert.deepEqual(result.rows,records);
});
test('shared period preparation preserves individual current-window outputs for both durations',()=>{
 const records=Array.from({length:28},(_,i)=>archived(10+i,new Date(at('2026-12-14T12:00:00Z')-i*86400000).toISOString()));
 for(const days of [7,28])assert.deepEqual(signatureArchivedActivityComparison(records,{identity:actor,now,days}).current,signatureArchivedActivityWindow(records,{identity:actor,now,days}));
});
