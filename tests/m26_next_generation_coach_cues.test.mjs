import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCoachSessionReviewCues} from '../src/m26/intelligence/session-adjustment-cues.js';

const NOW='2026-12-12T14:00:00Z';
const trend=(key='energy',patch={})=>({key,direction:'lower',recent:3,previous:6,delta:-3,...patch});
const context=(patch={})=>({kind:'next-session-preparation',generatedAt:NOW,
  safety:{coachConfirmationRequired:true},progress:{latestCheckinAt:'2026-12-12T12:00:00Z',latestCheckin:{pain:2}},...patch});
const kinds=p=>buildCoachSessionReviewCues(p).items.map(x=>x.kind);
const at=(date,checkin={pain:2})=>context({progress:{latestCheckinAt:date,latestCheckin:checkin}});
const comparison=(signals,patch={})=>context({progress:{latestCheckinAt:'2026-12-12T12:00:00Z',latestCheckin:{}},wellbeingShift:{available:true,checkins:4,compared:5,signals,...patch}});

test('NG04A accepts exact UTC and explicit-offset timestamps, including 72h boundary',()=>{
  for(const value of ['2026-12-12T12:00:00Z','2026-12-12T09:00:00-03:00','2026-12-09T14:00:00Z','2026-12-12T12:00:00.123456+00:00'])assert.deepEqual(kinds(at(value)),['pain'],value);
});
test('NG04A date-only or zone-less check-in never claims precisely recent conditions',()=>{
  for(const value of ['2026-12-12','2026-12-12T10:00:00','12/12/2026','2026-12-12 10:00:00'])assert.deepEqual(kinds(at(value)),[],value);
});
test('NG04A rejects normalized impossible calendar dates',()=>{
  const p=at('2026-02-30T12:00:00Z');p.generatedAt='2026-03-02T14:00:00Z';assert.deepEqual(kinds(p),[]);
  const leap=at('2028-02-29T12:00:00Z');leap.generatedAt='2028-03-01T14:00:00Z';assert.deepEqual(kinds(leap),['pain']);
});
test('NG04A rejects future and expired measurements without hiding valid pain',()=>{
  assert.deepEqual(kinds(at('2026-12-12T14:00:00.001Z')),[]);
  assert.deepEqual(kinds(at('2026-12-09T13:59:59.999Z')),[]);
  assert.deepEqual(kinds(at('2026-12-12T14:00:00Z')),['pain']);
});
test('NG04A rejects ambiguous preparation clock even if wearable is marked recent',()=>{
  for(const generatedAt of ['2026-12-12','2026-12-12T14:00:00','2026-02-30T14:00:00Z'])assert.deepEqual(kinds(context({generatedAt,deviceContext:{status:'recent',metrics:{sleepMinutes:400}}})),[],generatedAt);
});
test('NG04A comparable canonical four-check-in trend stays advisory and immutable',()=>{
  const p=comparison([trend(),trend('sleep',{recent:2,previous:5})]);const before=structuredClone(p);const result=buildCoachSessionReviewCues(p);
  assert.deepEqual(result.items.map(x=>x.kind),['trend']);assert.match(result.items[0].source,/energy, sleep/);assert.equal(result.automaticChange,false);assert.equal(result.coachReviewRequired,true);assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.items));assert.deepEqual(p,before);
});
test('NG04A does not claim four observations when provenance is incomplete or contradictory',()=>{
  for(const patch of [{checkins:3},{checkins:undefined},{compared:0},{compared:6},{compared:1}])assert.deepEqual(kinds(comparison([trend(),trend('sleep')],patch)),[],JSON.stringify(patch));
});
test('NG04A conflicting repeated metric is excluded without suppressing unrelated valid metric',()=>{
  const result=buildCoachSessionReviewCues(comparison([trend(),trend('energy',{recent:8,previous:5,delta:3}),trend('sleep')]));
  assert.deepEqual(result.items.map(x=>x.kind),['trend']);assert.match(result.items[0].source,/sleep/);assert.doesNotMatch(result.items[0].source,/energy/);
});
test('NG04A duplicate valid metric does not manufacture additional evidence',()=>{
  assert.deepEqual(kinds(comparison([trend(),trend()])),[]);
});
test('NG04A preserves pain priority, rejects invalid score and retains authorized wearable fallback',()=>{
  assert.deepEqual(kinds(context({progress:{latestCheckinAt:'2026-12-12T12:00:00Z',latestCheckin:{pain:2,energy:2}}})),['pain','wellbeing']);
  assert.deepEqual(kinds(at('2026-12-12T12:00:00Z',{pain:11,energy:null})),[]);
  assert.deepEqual(kinds(context({progress:{},deviceContext:{status:'recent',metrics:{sleepMinutes:400}}})),['wearable']);
});
