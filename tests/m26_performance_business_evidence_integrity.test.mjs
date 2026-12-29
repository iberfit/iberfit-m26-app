import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmedAdherenceEvidence} from '../src/m26/engagement/confirmed-adherence.js';
import {reconcileSessionExecutionsForClient} from '../src/m26/domain/session-execution-truth.js';
import {computeProgressSummary} from '../src/m26/engagement/progress-engine.js';
import {adherenceDecisionContext} from '../src/m26/engagement/progress-continuity.js';
import {deriveAdherenceAlerts,deriveAdherenceTrajectory,buildCoachFollowUpPlan} from '../src/m26/engagement/adherence-engine.js';
import {buildIberfitDecisionBrief} from '../src/m26/intelligence/decision-brief.js';
import {buildProgressHub} from '../src/m26/engagement/progress-hub.js';
import {__retentionHealthInternals} from '../src/m26/engagement/retention-health.js';
import {buildLongitudinalAggregation} from '../src/m26/intelligence/longitudinal-aggregation.js';
import {__longitudinalUiInternals} from '../src/m26/data-experience/longitudinal-ui.js';
import {normalizeActionOutcomeEntity} from '../src/m26/intelligence/action-outcome.js';
import {buildTraining360DecisionPack} from '../src/m26/intelligence/training360-decision-pack.js';
import {trainingServiceEvidence,trainingServiceStatusFrom} from '../src/m26/domain/training-service.js';
import {buildBusinessReport,buildBusinessReportHtml} from '../src/m26/admin/business-report.js';
import {projectAdminSnapshot} from '../src/m26/admin/admin-state.js';

const now=new Date('2026-12-28T18:00:00Z');
const owner='10000000-0000-4000-8000-000000000101';
const other='10000000-0000-4000-8000-000000000102';
const sid='10000000-0000-4000-8000-000000000103';
const aid='10000000-0000-4000-8000-000000000104';
const oid='10000000-0000-4000-8000-000000000105';
const eid='10000000-0000-4000-8000-000000000106';
const date=offset=>new Date(now.getTime()-offset*86400000).toISOString();
const appointment=(id=aid,status='confirmada',offset=2)=>({id,clientId:owner,sessionId:sid,startAt:date(offset),status,revision:1});
const execution=(patch={})=>({id:eid,clientId:owner,sessionId:sid,appointmentId:aid,status:'completed',syncStatus:'clean',completedAt:date(2),revision:1,...patch});
const state=(appointments=[],sessionExecutions=[])=>({collections:{appointments,sessionExecutions,checkins:[],iriAssessments:[],wearableDailySummaries:[],sessions:[],trainingCycles:[]},pendingOperations:[],conflicts:[],rejectedOperations:[]});

test('scoped attendance rejects foreign, ownerless and contradictory aliases without granting credit',()=>{
  for(const bad of [
    execution({clientId:other}),execution({client_id:other}),
    execution({body:{clientId:other}}),execution({body:{cliente_id:other}}),
    execution({clientId:undefined}),
  ]){
    const result=confirmedAdherenceEvidence({appointments:[appointment()],executions:[bad],clientId:owner});
    assert.equal(result.completedSessions,0);
    assert.equal(result.scheduledCompleted,0);
    assert.equal(reconcileSessionExecutionsForClient(state([], [bad]),owner).records.length,0);
  }
  for(const bad of [{...appointment(),client_id:other},{...appointment(),body:{cliente_id:other}}]){
    assert.equal(confirmedAdherenceEvidence({appointments:[bad],clientId:owner}).plannedSessions,0);
  }
  const valid=execution({client_id:owner,body:{clienteId:owner}});
  assert.equal(confirmedAdherenceEvidence({appointments:[appointment()],executions:[valid],clientId:owner}).scheduledCompleted,1);
  assert.equal(reconcileSessionExecutionsForClient(state([], [valid]),owner).records.length,1);
});

test('legacy pre-scoped ownerless evidence still works; explicit contradictory claims never do',()=>{
  const {clientId:_,...a}=appointment();
  const {clientId:__,...e}=execution();
  assert.equal(confirmedAdherenceEvidence({appointments:[a],executions:[e]}).scheduledCompleted,1);
  assert.equal(confirmedAdherenceEvidence({appointments:[a],executions:[execution({client_id:other})]}).scheduledCompleted,0);
});

test('unclosed bookings and coach absences preserve observed counts without client risk verdict',()=>{
  for(const status of ['confirmada','ausencia_coach']){
    const s=state([appointment(aid,status),appointment('a2',status,3),appointment('a3',status,4)]);
    const summary=computeProgressSummary(s,owner,{now});
    assert.equal(summary.adherence,0);
    assert.equal(adherenceDecisionContext(summary).ready,false);
    assert.equal(deriveAdherenceTrajectory(s,owner,{now}).status,'insufficient');
    const alerts=deriveAdherenceAlerts(s,owner,{now});
    assert.equal(alerts.find(a=>a.id==='no-completions').severity,'warning');
    assert.equal(alerts.find(a=>a.id==='adherence-low').source,'data-quality');
    assert.equal(buildCoachFollowUpPlan(alerts).actionTitle,'Verificar registros de agenda');
    assert.equal(__retentionHealthInternals.adherenceFactor(summary).status,'yellow');
    const brief=buildIberfitDecisionBrief({summary,now});
    assert.equal(brief.primaryEvidenceCount,0);
    assert.match(brief.limitations.join(' '),/no se concluye una tendencia/);
    const hub=buildProgressHub(s,owner,{now});
    assert.equal(hub.pillars.find(p=>p.id==='consistency').status,'insufficient');
    assert.equal(hub.pillars.find(p=>p.id==='consistency').value,0);
  }
});

test('resolved actual client absences still trigger an actionable critical continuity review',()=>{
  const s=state([appointment(aid,'ausencia_cliente'),appointment('a2','ausencia_cliente',3),appointment('a3','ausencia_cliente',4)]);
  const summary=computeProgressSummary(s,owner,{now});
  assert.equal(adherenceDecisionContext(summary).ready,true);
  assert.equal(__retentionHealthInternals.adherenceFactor(summary).status,'red');
  assert.equal(deriveAdherenceAlerts(s,owner,{now}).find(a=>a.id==='no-completions').severity,'critical');
});

test('malformed closure evidence cannot manufacture decision readiness',()=>{
  const summary={plannedSessions:3,scheduledCompletedSessions:1,adherence:0.333};
  for(const adherenceEvidence of ['invalid',[],{unresolvedAppointments:true},{unresolvedAppointments:3},{missedAppointments:1}]){
    assert.equal(adherenceDecisionContext({...summary,adherenceEvidence}).ready,false);
  }
  assert.equal(adherenceDecisionContext({...summary,adherenceEvidence:{missedAppointments:2}}).ready,true);
});

test('longitudinal comparison retains percentages but suppresses change when either period is unresolved',()=>{
  const s=state([appointment('a1','realizada',2),appointment('a2','confirmada',8),appointment('a3','realizada',35)]);
  const aggregate=buildLongitudinalAggregation(s,owner,{now});
  assert.equal(aggregate.adherence.d28,0.5);
  assert.equal(aggregate.adherence.baseline28,1);
  assert.equal(aggregate.adherence.change28VsPrevious28,null);
  for(const role of ['client','coach']){
    const html=__longitudinalUiInternals.adherencePanel(aggregate,role);
    assert.match(html,/pendientes de verificar/iu);
    assert.doesNotMatch(html,/cambio -50 pp/u);
  }
});

test('action review and training occurrence reject conflicting aliases on either layer',()=>{
  const action={entityType:'action_outcome',id:'action-a',clientId:owner,status:'abierto',revision:1};
  assert.equal(normalizeActionOutcomeEntity(action).clientId,owner);
  assert.equal(normalizeActionOutcomeEntity({...action,client_id:other}),null);
  assert.equal(normalizeActionOutcomeEntity({...action,body:{cliente_id:other}}),null);
  const session={id:sid,clientId:owner,status:'disponible',visibleToClient:true,clientVisibilityLevel:'full',deliveryModality:'guiada_en_app',deliveryOwnership:'guided_in_app'};
  const occurrence={id:oid,clientId:owner,sessionId:sid,localDate:'2026-12-29',timeZone:'America/Santiago',status:'confirmada',revision:1};
  const base={role:'client',clientId:owner,sessions:[session],occurrences:[occurrence],now};
  assert.equal(buildTraining360DecisionPack(base).summary.scheduledDates,1);
  assert.equal(buildTraining360DecisionPack({...base,sessions:[{...session,client_id:other}]}).summary.scheduledDates,0);
  assert.equal(buildTraining360DecisionPack({...base,occurrences:[{...occurrence,body:{clienteId:other}}]}).summary.scheduledDates,0);
});

test('business aggregates distinguish known service and unverified state without changing access defaults',()=>{
  for(const bad of [{},{trainingServiceStatus:'invalid'},{trainingServiceStatus:'active',service_status:'paused'},{status:'unknown'}]){
    assert.equal(trainingServiceEvidence(bad),null);
  }
  assert.equal(trainingServiceStatusFrom({}),'active');
  assert.equal(trainingServiceEvidence({status:'activo'}),'active');
  const admin=projectAdminSnapshot({ok:true,permissions:['analytics.read','client.lifecycle.read','assignment.read'],organization:{id:'org'},serverTime:now.toISOString(),analytics:{activeClients:1},data:{}},{role:'admin'});
  const report=buildBusinessReport({identity:{role:'admin'},admin},[
    {id:'visible-private-1',trainingServiceStatus:'active'},
    {id:'visible-private-2',trainingServiceStatus:'active',service_status:'paused'},
    {id:'visible-private-3'},
    {id:'visible-private-4',trainingServiceStatus:'none',experience:{readiness:{iriConfirmed:true}}},
  ]);
  const vals=Object.fromEntries(report.groups.flatMap(g=>g.rows.map(r=>[r.label,r.value])));
  assert.equal(vals['En entrenamiento activo'],1);
  assert.equal(vals['Estado de servicio sin verificar'],2);
  assert.equal(vals['Activos con asignación sin verificar'],1);
  assert.equal(vals['Evaluados sin entrenamiento activo'],1);
  assert.doesNotMatch(buildBusinessReportHtml(report),/visible-private/);
});

test('unverified adherence cannot combine with a yellow cancellation signal to manufacture red retention',()=>{
  const summary={plannedSessions:4,scheduledCompletedSessions:1,adherence:0.25,adherenceEvidence:{unresolvedAppointments:3}};
  const {adherenceFactor,bandFor,actionFor}=__retentionHealthInternals;
  const pending=adherenceFactor(summary);
  assert.equal(pending.requiresVerification,true);
  assert.equal(bandFor([pending,{id:'cancellations',status:'yellow'}]),'yellow');
  assert.equal(actionFor('yellow',[pending]).title,'Verificar registros de agenda');
  assert.equal(bandFor([pending,{id:'cancellations',status:'red'}]),'red');
});

test('explicit foreign owner cannot fulfill a booked appointment even in legacy pre-scoped mode',()=>{
  const result=confirmedAdherenceEvidence({appointments:[appointment()],executions:[execution({clientId:other})]});
  assert.equal(result.scheduledCompleted,0);
  assert.equal(result.contradictoryAppointmentLinks,1);
});
