import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCollectionsForRole} from '../src/m26/security/role-projection.js';
import {initialIriCompletionReceipt,isInitialIriAssessment,selectInitialIriBaseline,selectInitialIriRecord} from '../src/m26/workflows/iri-2-longitudinal.js';
import {latestIriForClient} from '../src/m26/modules/domain-selectors.js';
import {computeProgressSummary,buildProgressTimeline} from '../src/m26/engagement/progress-engine.js';
import {createWorkflowController} from '../src/m26/app/workflow-controller.js';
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

test('highest revision wins before confirmation, publication and classification across all read models',()=>{
  const original=record();
  for(const replacement of [
    record({},{revision:2,status:'revoked'}),
    record({assessment_kind:'evolution-followup'},{revision:2}),
    record({},{revision:2,visibleToClient:false}),
    record({visible_to_client:false},{revision:2,visibleToClient:true}),
    record({revision:3},{revision:2}),
    record({client_id:other},{revision:2}),
    record({push_ups:22}),
  ]){
    const source=[original,replacement];
    const projected=project(source);
    assert.ok(projected.every(row=>!compactIri(row).confirmed));
    assert.equal(selectInitialIriRecord(source,clientId,{confirmedOnly:true})===null,replacement.visibleToClient==null);
    const state={identity,collections:{iriAssessments:projected}};
    assert.equal(latestIriForClient(state,clientId)&&compactIri(latestIriForClient(state,clientId)).confirmed||false,false);
    assert.equal(computeProgressSummary(state,clientId,{now}).iriAssessmentCount,0);
    assert.equal(buildProgressTimeline(state,clientId,{now,days:90,confirmedIriOnly:true}).some(row=>row.kind==='iri'),false);
    assert.throws(()=>resolveIriExternalReportIntent(state,{status:'valid',assessmentId:id}),/NOT_FOUND/);
  }
  const revision2=record({push_ups:12},{revision:2});
  assert.equal(project([original,revision2]).length,1);
  assert.equal(project([revision2,original])[0].revision,2);
  assert.equal(project([revision2,revision2]).length,1);
});

test('all surfaces agree on the confirmed starting point while the Coach retains provisional trace',()=>{
  const draft=record({first_session_completed_at:null,assessment_date:'2025-08-31'},{id:other,status:'draft'});
  const confirmed=record();
  const raw={identity,collections:{iriAssessments:[draft,confirmed]}};
  const projected={identity,collections:{iriAssessments:project(raw.collections.iriAssessments)}};
  for(const state of [raw,projected]){
    assert.equal(selectInitialIriRecord(state.collections.iriAssessments,clientId).id,id);
    assert.equal(latestIriForClient(state,clientId).id,id);
    const summary=computeProgressSummary(state,clientId,{now});
    assert.equal(summary.iriBaseline.baselineAssessmentId,id);
    assert.equal(summary.iriBaseline.available,false);
    assert.equal(summary.iriAssessmentCount,1);
    assert.equal(summary.iriPrevious,null);
    assert.equal(summary.iriDelta,null);
  }
  const onlyDraft={collections:{iriAssessments:[draft]}};
  assert.equal(computeProgressSummary(onlyDraft,clientId,{now}).iriAssessmentCount,0);
  assert.ok(buildProgressTimeline(onlyDraft,clientId,{now,days:90}).some(row=>row.kind==='iri'));
  assert.equal(buildProgressTimeline(onlyDraft,clientId,{now,days:90,confirmedIriOnly:true}).some(row=>row.kind==='iri'),false);
});

test('untyped historical IRI preserves recorded coverage without asserting a confirmed diagnosis',()=>{
  const historical={id,clientId,assessmentDate:'2025-09-01',score:75};
  const summary=rows=>computeProgressSummary({collections:{iriAssessments:rows}},clientId,{now});
  const recorded=summary([historical]);
  assert.equal(recorded.iriCurrent,0);
  assert.equal(recorded.iriAssessmentCount,1);
  assert.equal(recorded.iriConfirmedCount,0);
  assert.equal(recorded.iriBaseline,null);
  for(const patch of [
    {status:'draft'}, {serverConfirmed:false}, {syncStatus:'pending'},
    {assessmentType:'reevaluacion'}, {firstSessionCompletedAt:'invalid'},
    {assessmentDate:'2030-01-01'}, {clientId:other},
  ]){
    const excluded=summary([{...historical,...patch}]);
    assert.equal(excluded.iriAssessmentCount,0);
    assert.equal(excluded.iriCurrent,null);
  }
  assert.equal(summary([historical,{...historical,revision:1,status:'revoked'}]).iriAssessmentCount,0);
  assert.equal(summary([historical,{...historical,score:70}]).iriAssessmentCount,0);
});

function workflowHistoryHarness(initial,handler){
  let state=initial;
  const listeners={},host={innerHTML:'INITIAL'};
  const root={addEventListener(type,fn,capture){if(!capture)listeners[type]=fn;},removeEventListener(){},querySelectorAll(){return [];},querySelector(selector){return selector==='[data-iri-issued-history]'?host:null;},dispatchEvent(){return true;}};
  const controller=createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async()=>({ok:true})},catalog:{list:()=>[],count:367},getIriReportHistory:handler});
  controller.mount();
  const click=assessmentId=>{
    const button={dataset:{assessmentId},disabled:false,type:'button',closest(selector){return selector==='[data-workflow-action]'?this:null;},getAttribute(key){return key==='data-workflow-action'?'refresh-issued-iri-history':null;},setAttribute(){},removeAttribute(){}};
    return listeners.click({target:button,preventDefault(){}});
  };
  return {host,click,setState:next=>{state=next;},destroy:()=>controller.destroy()};
}
const historyState=(rows,selected=null)=>({identity,activeArea:'informes',selectedIriAssessmentId:selected,collections:{clients:[{id:clientId}],iriAssessments:rows}});
test('actual workflow queries the selected document, not an unrelated latest assessment',async()=>{
  const requested=record(),later=record({assessment_date:'2025-09-02'},{id:other});
  const called=[];
  const harness=workflowHistoryHarness(historyState([requested,later],other),async key=>{called.push(key);return {items:[]};});
  try{
    await harness.click(id);
    assert.deepEqual(called,[id]);
    assert.match(harness.host.innerHTML,/Sin documentos emitidos/);
    await harness.click('stale-id');
    assert.deepEqual(called,[id]);
  }finally{harness.destroy();}
});
test('delayed private history cannot populate a different identity, selection or revised assessment',async()=>{
  for(const change of [
    initial=>({...initial,identity:{...identity,id:'another-user'}}),
    initial=>({...initial,selectedIriAssessmentId:other}),
    initial=>({...initial,collections:{...initial.collections,iriAssessments:[record({},{revision:2,status:'revoked'})]}}),
  ]){
    const initial=historyState([record()]);
    let resolve;
    const pending=new Promise(done=>{resolve=done;});
    const harness=workflowHistoryHarness(initial,()=>pending);
    try{
      const work=harness.click(id);
      harness.setState(change(initial));
      resolve({items:[{issuanceId:'private-doc',audience:'cliente',version:1}]});
      await work;
      assert.equal(harness.host.innerHTML,'INITIAL');
    }finally{harness.destroy();}
  }
});
