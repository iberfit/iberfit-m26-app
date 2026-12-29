import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildAdaptiveSessionContext,extractSessionHistory} from '../src/m26/intelligence/adaptive-context.js';
import {generateSessionProposal} from '../src/m26/intelligence/session-engine.js';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {buildSessionEntryDecision} from '../src/m26/intelligence/session-entry-policy.js';
import {deriveAdaptiveExperience} from '../src/m26/experience/adaptive-experience.js';
import {adherenceDecisionContext} from '../src/m26/engagement/progress-continuity.js';

const now=new Date('2026-12-28T18:00:00Z'),owner='client-a';
const day=n=>new Date(now.getTime()-n*86400000).toISOString();
const appointment=(i,status)=>({id:'a'+i,clientId:owner,startAt:day(i),status,revision:1});
const state=(appointments=[],checkins=[],extra={})=>({identity:{role:'coach',id:'coach-a'},collections:{clients:[{id:owner}],appointments,checkins,sessionExecutions:[],sessions:[],clientProfiles:[],iriAssessments:[],...extra},pendingOperations:[],conflicts:[],rejectedOperations:[]});
const run=s=>buildAdaptiveSessionContext(s,owner,{now});
const checkin=(offset,patch)=>({id:'checkin',clientId:owner,createdAt:day(offset),status:'confirmado',syncStatus:'clean',...patch});
test('unresolved and Coach absences do not simplify a Client session; real absences do',()=>{
 for(const status of ['confirmada','ausencia_coach']){
  const context=run(state([1,2,3].map(i=>appointment(i,status))));
  assert.equal(context.decision.level,'normal');assert.equal(context.decision.reason,'adherence_evidence_pending');
  assert.equal(context.decision.progressionAllowed,false);assert.equal(context.decision.reviewRequired,true);
 }
 assert.equal(run(state([1,2,3].map(i=>appointment(i,'ausencia_cliente')))).decision.level,'simplified');
 assert.equal(adherenceDecisionContext({plannedSessions:0,adherence:null,adherenceEvidence:{conflictingAppointments:2}}).uncertain,true);
});
test('fresh recovery affects prescription; historical recovery requires confirmation without changing volume',()=>{
 const fresh=run(state([],[checkin(1,{sleep:3,energy:3,pain:1})]));
 assert.equal(fresh.decision.level,'reduced');assert.equal(fresh.evidence.checkinFreshness,'recent');
 const old=run(state([],[checkin(5,{sleep:3,energy:3,pain:1})]));
 assert.equal(old.decision.level,'normal');assert.equal(old.decision.reason,'historical_recovery_review');assert.equal(old.decision.progressionAllowed,false);assert.equal(old.decision.reviewRequired,true);
 for(const n of [1,5])assert.equal(run(state([],[checkin(n,{pain:8})])).decision.level,'hold');
});
test('contradictory Client profile and IRI envelopes cannot supply another Client context',()=>{
 const context=run(state([],[],{clientProfiles:[{clientId:owner,body:{clientId:'other',equipment:['private']}}],iriAssessments:[{clientId:owner,body:{clientId:'other',status:'done'}}]}));
 assert.deepEqual(context.profile.equipment,[]);assert.equal(context.evidence.iriAvailable,false);
});
const catalog=createExerciseCatalog(JSON.parse(readFileSync(new URL('../baseline_m25_2/exercise-catalog-m25.json',import.meta.url))));
const exercise=catalog.list().find(x=>x.pattern==='sentadilla'&&x.equipment==='mancuerna');
const row=(patch={})=>({exerciseId:exercise.id,setNumber:1,reps:8,rpe:7,rir:3,loadKg:20,loadUnit:'kg',loadBasis:'total',side:'bilateral',variantId:'variant-a',equipmentId:'equipment-a',completedAt:day(1),...patch});
const execution=(offset,rows)=>({id:'e'+offset,clientId:owner,status:'completed',syncStatus:'clean',completedAt:day(offset),results:rows});
const history=(a,b)=>extractSessionHistory([execution(1,a),execution(4,b)]);
const proposal=(h,patch={})=>generateSessionProposal({clientId:owner,goal:'fuerza',durationMinutes:60,experience:'intermedio',modality:'online',equipment:['mancuernas'],patterns:['sentadilla'],preferredExerciseIds:[exercise.id],...h,adaptiveContext:{clientId:owner,generatedAt:now.toISOString(),decision:{level:'normal',progressionAllowed:true,...patch}}},catalog);
test('numerical range is only a conditional Coach suggestion from comparable recent exposures',()=>{
 const h=history([row()],[row()]);
 assert.ok(h.performanceHistory[exercise.id][0].comparisonContext);
 const p=proposal(h);assert.match(p.exercises.find(x=>x.exerciseId===exercise.id).loadInstruction,/Valorar.*confirmar misma variante/);
 assert.equal(p.qualityChecks.automaticProgression,false);assert.equal(p.requiresCoachApproval,true);
 for(const bad of [{variantId:'other'},{equipmentId:'other'},{side:'left'},{loadBasis:'per-dumbbell'},{loadBasis:undefined},{rpe:undefined},{RPE:9},{reps:9},{durationSeconds:30},{seconds:30},{distanceKm:2},{intervalsCompleted:1}]){
  const next=proposal(history([row()],[row(bad)]));
  assert.doesNotMatch(next.exercises.find(x=>x.exerciseId===exercise.id).loadInstruction,/Valorar/,JSON.stringify(bad));
 }
 const mixed=history([row(),row({setNumber:2,loadKg:25})],[row(),row({setNumber:2,loadKg:25})]);
 assert.equal(mixed.performanceHistory[exercise.id][0].comparisonContext,undefined);
 const duplicate=history([row(),row()],[row(),row()]);assert.equal(duplicate.performanceHistory[exercise.id][0].comparisonContext,undefined);
 const old=extractSessionHistory([execution(31,[row()]),execution(34,[row()])]);
 assert.doesNotMatch(proposal(old).exercises.find(x=>x.exerciseId===exercise.id).loadInstruction,/Valorar/);
 assert.equal(proposal(h,{reviewRequired:true,progressionAllowed:false}).requiresManualReview,true);
});

test('neutral review reaches real entry policy and all role surfaces without changing the plan',()=>{
 for(const reason of ['adherence_evidence_pending','historical_recovery_review']){
  const adaptiveContext={decision:{level:'normal',reason,reviewRequired:true,progressionAllowed:false}};
  const entry=buildSessionEntryDecision(adaptiveContext);
  assert.equal(entry.directStartAllowed,false);assert.equal(entry.reviewRequired,true);assert.equal(entry.actionLabel,'Revisar antes de entrenar');
  const baseAction={key:'current_training',area:'sesion',label:'Entrenar'};
  for(const role of ['coach','client','admin']){
   const view=deriveAdaptiveExperience({experience:{stage:'active'},baseAction,adaptiveContext,role});
   assert.equal(view.kind,'warning');assert.equal(view.coachReviewRequired,true);assert.equal(view.level,'normal');
   assert.equal(view.reviewReason,reason==='adherence_evidence_pending'?'adherence_evidence_pending':'wellbeing_review_pending');
   if(role==='client')assert.equal(view.action.key,baseAction.key);
   if(role==='admin')assert.doesNotMatch(view.reason,/agenda|bienestar/);
   const paused=deriveAdaptiveExperience({experience:{stage:'paused'},baseAction,adaptiveContext,role});
   assert.equal(paused.level,'structural');assert.deepEqual(paused.action,baseAction);
  }
 }
 assert.equal(buildSessionEntryDecision({decision:{level:'normal'}}).directStartAllowed,true);
 assert.equal(buildSessionEntryDecision({decision:{level:'hold'}}).directStartAllowed,false);
});
test('contradictory review and progression flags cannot authorize a numerical increase',()=>{
 const h=history([row()],[row()]);const p=proposal(h,{reviewRequired:true,progressionAllowed:true});
 assert.doesNotMatch(p.exercises.find(x=>x.exerciseId===exercise.id).loadInstruction,/Valorar/);
 assert.equal(p.requiresManualReview,true);
});
