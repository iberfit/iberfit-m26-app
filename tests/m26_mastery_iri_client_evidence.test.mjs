import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCollectionsForRole} from '../src/m26/security/role-projection.js';
import {initialIriCompletionReceipt,isInitialIriAssessment,selectInitialIriBaseline} from '../src/m26/workflows/iri-2-longitudinal.js';
import {deriveClientExperience} from '../src/m26/experience/client-experience.js';
import {__routeViewModelInternals} from '../src/m26/modules/route-view-model.js';
import {renderReportsRoute} from '../src/m26/modules/route-render.js';
import {resolveIriExternalReportContext,resolveIriExternalReportIntent} from '../src/m26/workflows/iri-external-report-controller.js';

const clientId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const other='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const receipt='2025-09-01T12:00:00Z';
const now=new Date('2025-09-02T12:00:00Z');
const identity={id:'user-1',role:'client',clientId};
const record=(patch={},outer={})=>({id,clientId,revision:1,status:'confirmed',body:{client_id:clientId,assessment_kind:'iri-initial-diagnostic',assessment_date:'2025-09-01',first_session_completed_at:receipt,push_ups:10,privateNotes:'not for the client',interview:{privateNotes:'secret'},...patch},...outer});
const project=(rows)=>projectCollectionsForRole({iriAssessments:rows},identity).iriAssessments;
const {compactIri,compactIriDiagnosis}=__routeViewModelInternals;

test('client projection preserves the exact close receipt and initial classification without private draft',()=>{
  const [row]=project([record()]);
  assert.equal(row.firstSessionCompletedAt,receipt);
  assert.equal(row.assessmentType,'inicial');
  assert.equal(row.pushUps,10);
  assert.equal(Object.hasOwn(row,'body'),false);
  assert.doesNotMatch(JSON.stringify(row),/privateNotes|interview|secret/);
  assert.equal(compactIri(row).confirmed,true);
  assert.equal(deriveClientExperience({iri:row}).readiness.iriConfirmed,true);
  assert.equal(selectInitialIriBaseline([row],clientId,{now}),row);
});
test('follow-up and unknown type survive projection without masquerading as initial diagnosis',()=>{
  for(const kind of ['evolution-followup','reevaluación','new-unknown']){
    const [row]=project([record({assessment_kind:kind})]);
    assert.equal(isInitialIriAssessment(row),false,kind);
    assert.equal(compactIri(row).confirmed,false);
    assert.equal(selectInitialIriBaseline([row],clientId,{now}),null);
  }
  assert.equal(isInitialIriAssessment(record({assessment_kind:'evolution-followup'},{assessmentType:'inicial'})),false);
});
test('invalid and contradictory receipts, explicit denial and future dates cannot be confirmed',()=>{
  for(const row of [
    record({first_session_completed_at:'not a date'}),
    record({first_session_completed_at:'2025-02-30T12:00:00Z'}),
    record({firstSessionCompletedAt:'2025-09-01T13:00:00Z'}),
    record({first_session_completed_at:'9999-12-31T12:00:00Z'}),
    record({server_confirmed:false}),
    record({sync_status:'pending'}),
    record({status:'revoked'}),
  ]){
    assert.equal(initialIriCompletionReceipt(row,{now}),null);
    const [safe]=project([row]);
    assert.equal(safe.serverConfirmed,false);
    assert.equal(compactIri(safe).confirmed,false);
    assert.equal(selectInitialIriBaseline([safe],clientId,{now}),null);
  }
  assert.equal(initialIriCompletionReceipt(record({first_session_completed_at:'2025-09-02T13:00:00Z'}),{now}),null);
  assert.equal(initialIriCompletionReceipt(record({firstSessionCompletedAt:'2025-09-01T12:00:00+00:00'}),{now}),'2025-09-01T12:00:00+00:00');
});
test('projection rejects ambiguous identity, id or revision',()=>{
  assert.deepEqual(project([record({client_id:other}),record({id:other}),record({revision:2})]),[]);
});
test('confirmed Client diagnosis retains access to issued documents without broken private-draft preview',()=>{
  const [row]=project([record()]);
  const diagnosis=compactIriDiagnosis(row,{role:'client',clientId});
  assert.equal(diagnosis.confirmed,true);
  assert.equal(diagnosis.previewAvailable,false);
  const html=renderReportsRoute({role:'client',iriDiagnosis:diagnosis,reports:[]});
  assert.match(html,/data-iri-diagnosis/);
  assert.match(html,/refresh-issued-iri-history/);
  assert.doesNotMatch(html,/generate-client-iri-report/);
});
test('external document intent distinguishes legacy exact published state from negated labels and follow-ups',()=>{
  const state=rows=>({identity,collections:{iriAssessments:rows}});
  const intent={status:'valid',assessmentId:id};
  assert.equal(resolveIriExternalReportIntent(state([record()]),intent).assessmentId,id);
  assert.throws(()=>resolveIriExternalReportIntent(state([record({first_session_completed_at:null},{status:'no confirmado'})]),intent),/NOT_FOUND/);
  assert.throws(()=>resolveIriExternalReportIntent(state([record({assessment_kind:'seguimiento'})]),intent),/NOT_FOUND/);
  assert.throws(()=>resolveIriExternalReportIntent(state([record({client_id:other})]),intent),/NOT_FOUND/);
  assert.equal(resolveIriExternalReportIntent(state([record({first_session_completed_at:null},{status:'published'})]),intent).assessmentId,id);
  assert.equal(resolveIriExternalReportContext(state([record(),record({assessment_kind:'seguimiento',assessment_date:'2025-09-02'},{id:other})])).assessmentId,id);
});
