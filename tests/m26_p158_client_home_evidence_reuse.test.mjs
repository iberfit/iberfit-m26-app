import test from 'node:test';
import assert from 'node:assert/strict';
import {buildClientHomeSnapshot} from '../src/m26/ui/progress-continuity.js';
import {buildAdherenceWindows} from '../src/m26/engagement/progress-continuity.js';
import {computeProgressSummary} from '../src/m26/engagement/progress-engine.js';
import {deriveAdherenceAlerts,adherenceSignal} from '../src/m26/engagement/adherence-engine.js';
import {buildAdaptiveSessionContext} from '../src/m26/intelligence/adaptive-context.js';
import {buildSessionEntryDecision} from '../src/m26/intelligence/session-entry-policy.js';
import {confirmedAdherenceEvidence} from '../src/m26/engagement/confirmed-adherence.js';

const clientId='client-a',now=new Date('2026-12-30T12:00:00Z');
const execution=(id,extra={})=>({id,clientId,status:'completed',syncStatus:'clean',revision:1,completedAt:'2026-12-28T12:00:00Z',results:[{exerciseId:'squat',setNumber:1,reps:8,loadKg:20}],...extra});
const state=(executions=[],appointments=[])=>({identity:{role:'client',clientId},collections:{appointments,sessionExecutions:executions,checkins:[],sessions:[],iriAssessments:[],wearableDailySummaries:[],trainingCycles:[]},pendingOperations:[],conflicts:[],rejectedOperations:[]});
const today={id:'today',clientId,sessionId:'session-a',status:'confirmada',startAt:'2026-12-30T17:00:00Z'};
const attended={id:'past',clientId,status:'realizada',startAt:'2026-12-28T11:00:00Z'};

test('P158: Hoy preserves independent 28-day evidence, alert choice and explicit session-entry decision',()=>{
  const input=state([execution('one',{appointmentId:'past',feedback:{pain:true}}),execution('other',{clientId:'client-b'}),execution('conflict'),execution('conflict',{results:[{exerciseId:'squat',setNumber:1,reps:99}]})],[today,attended]);
  const home=buildClientHomeSnapshot(input,clientId,{now});
  const summary=computeProgressSummary(input,clientId,{now,days:28});
  const alerts=deriveAdherenceAlerts(input,clientId,{now});
  assert.deepEqual(home.constancy,buildAdherenceWindows(input,clientId,{now}).find(item=>item.days===28));
  assert.equal(home.dataQuality,summary.dataQuality);
  assert.equal(home.attention.level,adherenceSignal(alerts).level);
  assert.equal(home.attention.title,alerts[0].title);
  assert.equal(home.todayTraining?.sessionId,'session-a');
  assert.deepEqual(home.todayTraining.entry,buildSessionEntryDecision(buildAdaptiveSessionContext(input,clientId,{now})));
});

test('P158: empty and autonomous-only histories retain no booked adherence and never reuse another owner or stale state',()=>{
  const input=state([execution('one')]);
  const first=buildClientHomeSnapshot(input,clientId,{now});
  assert.equal(first.constancy.adherence,null);
  assert.equal(first.constancy.activityCompletedSessions,1);
  assert.equal(buildClientHomeSnapshot(input,'client-b',{now}).constancy.activityCompletedSessions,0);
  input.collections.sessionExecutions.push(execution('two'));
  assert.equal(buildClientHomeSnapshot(input,clientId,{now}).constancy.activityCompletedSessions,2);
  assert.equal(buildClientHomeSnapshot(input,clientId,{now:new Date('2027-03-01T12:00:00Z')}).constancy.activityCompletedSessions,0);
});

test('P158: same revision equal evidence deduplicates, conflicting results quarantine, higher revisions restore truth in either order',()=>{
  const a=execution('one'),copy=structuredClone(a),conflict=execution('one',{results:[{exerciseId:'squat',setNumber:1,reps:9,loadKg:20}]}),newer=execution('one',{revision:2});
  const read=executions=>confirmedAdherenceEvidence({executions,clientId});
  assert.equal(read([a,copy]).confirmedWorkouts,1);
  for(const records of [[a,copy,conflict],[conflict,a,copy]]){
    assert.equal(read(records).conflictingExecutions,1);
    assert.equal(read(records).confirmedWorkouts,0);
    assert.equal(read([...records,newer]).confirmedWorkouts,1);
    assert.equal(read([newer,...records]).confirmedWorkouts,1);
  }
  assert.equal(read([a,execution('one',{clientId:'client-b'})]).confirmedWorkouts,1);
});
