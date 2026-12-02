import test from 'node:test';
import assert from 'node:assert/strict';
import {createM26Transport,M26_QA_PROJECT_REF,M26_PRODUCTION_PROJECT_REF} from '../src/m26/supabase-transport.js';
import {reportCivilDate} from '../src/m26/domain/civil-date.js';
import {verifyConnected360AndroidCoachDetailRecipients,verifyConnected360AndroidCoachDetailConsentReceipt,verifyConnected360AppleCoachDetailRecipients,verifyConnected360AppleCoachDetailConsentReceipt,verifyConnected360AppleCoachExerciseDays,verifyConnected360AppleCoachRecipients,verifyConnected360AppleCoachConsentReceipt,verifyConnected360AppleCoachTrendConsentReceipt,verifyConnected360AppleCoachTrendRecipients,verifyConnected360AppleCoachTrends,verifyConnected360CoachExerciseDays,verifyConnected360CoachRecipients,connected360MultiProviderCoachActivityView} from '../src/m26/wearables/v49-coach-activity-contract.js';
import {connected360AppleCoachActivityPage,connected360AndroidCoachActivityPage} from '../src/m26/wearables/v46-production-summary.js';
const clientId='11111111-1111-4111-8111-111111111111',coachId='22222222-2222-4222-8222-222222222222',assignmentId='33333333-3333-4333-8333-333333333333';
const token='synthetic-test-jwt';
const now=new Date('2026-11-28T18:00:00Z');
function daysDto(provider,dates=[],clock=now){
 const end=reportCivilDate(clock),start=new Date(end+'T00:00:00Z');start.setUTCDate(start.getUTCDate()-6);
 return {ok:true,schema:provider==='apple_health'?'iberfit.connected360.apple-coach-exercise-days.v1':'iberfit.connected360.coach-exercise-days.v1',clientId,provider,coverage:'partial',periodStart:start.toISOString().slice(0,10),periodEnd:end,days:dates};
}
const recipients=()=>({ok:true,schema:'iberfit.connected360.apple-coach-recipients.v1',provider:'apple_health',clientId,purpose:'coaching-apple-exercise-days-v1',recipients:[{coachId,assignmentId,displayName:'Coach',eligible:true,recorded:false,effective:false,revision:0}]});
const trendPurpose='coaching-apple-trends-v1';
const trendRecipients=()=>({...recipients(),schema:'iberfit.connected360.apple-coach-trend-recipients.v1',purpose:trendPurpose});
function trendDto(days,clock=now){
 const end=reportCivilDate(clock),shift=n=>{const d=new Date(end+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 return {ok:true,schema:'iberfit.connected360.apple-coach-trends.v1',provider:'apple_health',clientId,purpose:trendPurpose,windowDays:days,coverage:'observed-only',
 periods:[0,1].map(index=>({kind:index?'previous':'recent',periodStart:shift(-(index+1)*days),periodEnd:shift(-1-index*days),observedDays:2,disciplines:[{sport:'running',observedDays:2}]}))};
}
const decision={coachId,assignmentId,expectedRevision:0,allow:true};
const qa={enabled:true,qaOnly:true,host:'m26-canary.iberfit.cl',canary:true,projectRef:M26_QA_PROJECT_REF,url:'https://'+M26_QA_PROJECT_REF+'.supabase.co',publishableKey:'sb_publishable_QA_test_not_a_real_key'};
const prod={enabled:true,qaOnly:false,host:'app.iberfit.cl',projectRef:M26_PRODUCTION_PROJECT_REF,url:'https://'+M26_PRODUCTION_PROJECT_REF+'.supabase.co',publishableKey:'sb_publishable_PROD_test_not_a_real_key'};
function fixture(runtime=qa,enabled=true,override=null,dual=false,android=false){
 const calls=[];
 const transport=createM26Transport(runtime,{connected360AppleCandidate:enabled,connected360DualCoachCandidate:dual,connected360AndroidDetailCandidate:android,fetchImpl:async(url,init)=>{
  const path=new URL(url).pathname,body=JSON.parse(init.body);
  calls.push({path,body,method:init.method,authorization:init.headers.authorization});
  let result=path.endsWith('my_android_coach_detail_recipients_v1')?{...detailRecipients(),provider:'health_connect',purpose:'coaching-health-connect-activity-detail-v1',schema:'iberfit.connected360.android-coach-detail-recipients.v1'}:path.endsWith('set_android_coach_detail_consent_v1')?{ok:true,provider:'health_connect',purpose:'coaching-health-connect-activity-detail-v1',shared:body.p_allow,revision:body.p_expected_revision+1}:path.endsWith('android_coach_activity_page_v1')?{...detailDto(new Date()),provider:'health_connect',purpose:'coaching-health-connect-activity-detail-v1',schema:'iberfit.connected360.android-coach-activity-page.v1'}:path.endsWith('my_apple_coach_detail_recipients_v1')?detailRecipients():path.endsWith('set_apple_coach_detail_consent_v1')?{ok:true,provider:'apple_health',purpose:detailPurpose,shared:body.p_allow,revision:body.p_expected_revision+1}:path.endsWith('apple_coach_activity_page_v1')?detailDto(new Date()):path.endsWith('my_apple_coach_trend_recipients_v1')?trendRecipients():path.endsWith('set_apple_coach_trend_consent_v1')?{ok:true,provider:'apple_health',purpose:trendPurpose,shared:body.p_allow,revision:body.p_expected_revision+1}:path.endsWith('apple_coach_trends_v1')?trendDto(body.p_days,new Date()):path.endsWith('my_apple_coach_recipients_v1')?recipients():path.endsWith('set_apple_coach_consent_v1')?{ok:true,provider:'apple_health',shared:body.p_allow,revision:body.p_expected_revision+1}:daysDto(path.endsWith('/m26_wearable_v49_coach_exercise_days_v1')?'health_connect':'apple_health',[],new Date());
  if(override)result=override(result);
  return {ok:true,status:200,headers:{get:k=>k==='content-type'?'application/json':null},json:async()=>result};
 }});
 return {transport,calls};
}
test('V56 exact provider DTOs cannot be interpreted as Health Connect or another client',()=>{
 const apple=daysDto('apple_health',[{date:'2026-11-28',sports:['running']}]);
 assert.equal(verifyConnected360AppleCoachExerciseDays(apple,{clientId,now}).provider,'apple_health');
 assert.throws(()=>verifyConnected360CoachExerciseDays(apple,{clientId,now}));
 assert.throws(()=>verifyConnected360AppleCoachExerciseDays({...apple,clientId:coachId},{clientId,now}));
 assert.throws(()=>verifyConnected360AppleCoachExerciseDays({...apple,days:[{...apple.days[0],distance:1000}]},{clientId,now}));
 assert.equal(verifyConnected360AppleCoachRecipients(recipients(),{clientId}).recipients.length,1);
 assert.throws(()=>verifyConnected360CoachRecipients(recipients(),{clientId}));
 assert.throws(()=>verifyConnected360AppleCoachRecipients({...recipients(),purpose:'coaching-exercise-days-v1'},{clientId}));
 assert.throws(()=>verifyConnected360AppleCoachConsentReceipt({ok:true,provider:'health_connect',shared:true,revision:1},{p_allow:true,p_expected_revision:0}));
});
test('V56 union retains provenance, deduplicates date/sport and keeps partial coverage',()=>{
 const apple=daysDto('apple_health',[{date:'2026-11-28',sports:['running']},{date:'2026-11-27',sports:['interval_running']},{date:'2026-11-26',sports:['running']}]);
 const hc=daysDto('health_connect',[{date:'2026-11-28',sports:['interval_running']},{date:'2026-11-25',sports:['running']},{date:'2026-11-24',sports:['running']}]);
 const view=connected360MultiProviderCoachActivityView([apple,hc],{clientId,now});
 assert.equal(view.days.length,5);assert.equal(view.days[0].sports.length,1);
 assert.deepEqual(view.days[0].sports[0].providers,['apple_health','health_connect']);
 assert.equal(view.cue.days,5);assert.equal(view.cue.discipline,'running');assert.equal(view.coverage,'partial');assert.equal(view.automaticPlanChange,false);
 assert.equal(connected360MultiProviderCoachActivityView([apple],{clientId,now}).cue,null);
 assert.throws(()=>connected360MultiProviderCoachActivityView([apple,apple],{clientId,now}));
 assert.throws(()=>connected360MultiProviderCoachActivityView([apple,{...hc,clientId:coachId}],{clientId,now}));
});
test('V56 exact QA RPCs, explicit confirmation, bearer and strict response shape',async()=>{
 const x=fixture();
 await assert.rejects(x.transport.setConnected360AppleCandidateCoachConsent(token,decision),/EXPLICIT_CONSENT_REQUIRED/u);
 assert.equal(x.calls.length,0);
 await x.transport.connected360AppleCandidateCoachRecipients(token,clientId);
 await x.transport.setConnected360AppleCandidateCoachConsent(token,decision,{confirmed:true});
 await x.transport.connected360AppleCandidateCoachExerciseDays(token,clientId);
 assert.deepEqual(x.calls.map(c=>c.path),['/rest/v1/rpc/m26_wearable_v56_my_apple_coach_recipients_v1','/rest/v1/rpc/m26_wearable_v56_set_apple_coach_consent_v1','/rest/v1/rpc/m26_wearable_v56_apple_coach_exercise_days_v1']);
 assert.deepEqual(x.calls.map(c=>c.body),[{}, {p_coach:coachId,p_assignment:assignmentId,p_expected_revision:0,p_allow:true},{p_client:clientId}]);
 assert.ok(x.calls.every(c=>c.method==='POST'&&c.authorization==='Bearer '+token));
 const invalid=fixture(qa,true,result=>[result,result]);
 await assert.rejects(invalid.transport.connected360AppleCandidateCoachRecipients(token,clientId));
});
test('V56 disabled, production, invalid token or aborted calls never reach the network',async()=>{
 for(const x of [fixture(qa,false),fixture(prod,true)]){
  await assert.rejects(x.transport.connected360AppleCandidateCoachRecipients(token,clientId),/CANDIDATE_QA_ONLY/u);
  await assert.rejects(x.transport.setConnected360AppleCandidateCoachConsent(token,decision,{confirmed:true}),/CANDIDATE_QA_ONLY/u);
  await assert.rejects(x.transport.connected360AppleCandidateCoachExerciseDays(token,clientId),/CANDIDATE_QA_ONLY/u);
  assert.equal(x.calls.length,0);
 }
 const x=fixture(),controller=new AbortController();controller.abort();
 await assert.rejects(x.transport.connected360AppleCandidateCoachRecipients('',clientId),/AUTH_REQUIRED/u);
 await assert.rejects(x.transport.connected360AppleCandidateCoachExerciseDays(token,clientId,{signal:controller.signal}),/REQUEST_CANCELLED/u);
 assert.equal(x.calls.length,0);
});

test('V58 exact trend purpose and dates never accept weekly or private history data',()=>{
 const opts={clientId,days:28,now};
 assert.equal(verifyConnected360AppleCoachTrends(trendDto(28),opts).periods[0].observedDays,2);
 assert.throws(()=>verifyConnected360AppleCoachTrendRecipients(recipients(),{clientId}));
 assert.throws(()=>verifyConnected360AppleCoachRecipients(trendRecipients(),{clientId}));
 assert.equal(verifyConnected360AppleCoachTrendRecipients(trendRecipients(),{clientId}).purpose,trendPurpose);
 const receipt={ok:true,provider:'apple_health',purpose:trendPurpose,shared:true,revision:1},params={p_allow:true,p_expected_revision:0};
 assert.equal(verifyConnected360AppleCoachTrendConsentReceipt(receipt,params).purpose,trendPurpose);
 assert.throws(()=>verifyConnected360AppleCoachConsentReceipt(receipt,params));
 assert.throws(()=>verifyConnected360AppleCoachTrendConsentReceipt({ok:true,provider:'apple_health',shared:true,revision:1},params));
 const dto=trendDto(28),first=dto.periods[0];
 for(const change of [{...dto,purpose:'coaching-apple-exercise-days-v1'},{...dto,clientId:coachId},{...dto,periods:[{...first,retainedOnlyDays:1},dto.periods[1]]},{...dto,periods:[{...first,periodEnd:'2026-11-28'},dto.periods[1]]},{...dto,periods:[{...first,disciplines:[{sport:'running',observedDays:3}]},dto.periods[1]]}])assert.throws(()=>verifyConnected360AppleCoachTrends(change,opts));
});
test('V58 transport uses only explicit QA trend endpoints and confirms purpose-specific receipt',async()=>{
 const x=fixture();
 await assert.rejects(x.transport.setConnected360AppleCandidateCoachTrendConsent(token,decision),/EXPLICIT_CONSENT_REQUIRED/u);
 assert.equal(x.calls.length,0);
 await x.transport.connected360AppleCandidateCoachTrendRecipients(token,clientId);
 await x.transport.setConnected360AppleCandidateCoachTrendConsent(token,decision,{confirmed:true});
 await x.transport.connected360AppleCandidateCoachTrends(token,clientId,28);
 assert.deepEqual(x.calls.map(c=>c.path),['/rest/v1/rpc/m26_wearable_v58_my_apple_coach_trend_recipients_v1','/rest/v1/rpc/m26_wearable_v58_set_apple_coach_trend_consent_v1','/rest/v1/rpc/m26_wearable_v58_apple_coach_trends_v1']);
 assert.deepEqual(x.calls[2].body,{p_client:clientId,p_days:28});
 for(const y of [fixture(qa,false),fixture(prod,true)]){
  await assert.rejects(y.transport.connected360AppleCandidateCoachTrendRecipients(token,clientId));
  await assert.rejects(y.transport.setConnected360AppleCandidateCoachTrendConsent(token,decision,{confirmed:true}));
  await assert.rejects(y.transport.connected360AppleCandidateCoachTrends(token,clientId,28));
  assert.equal(y.calls.length,0);
 }
});

test('dual QA requires explicit opt-in for both capabilities and never crosses projects',async()=>{
 for(const x of [fixture(qa,true,null,false),fixture(qa,false,null,true),fixture(prod,true,null,true),fixture({...qa,canary:false},true,null,true)]){
  assert.equal(x.transport.connected360DualCoachCandidateAvailable(),false);
  await assert.rejects(x.transport.connected360DualCoachCandidateDays(token,clientId,{stillCurrent:()=>true}),/QA_ONLY/);
  assert.equal(x.calls.length,0);
 }
 assert.throws(()=>fixture({...qa,projectRef:M26_PRODUCTION_PROJECT_REF},true,null,true));
 assert.throws(()=>fixture({...qa,url:prod.url},true,null,true));
});
test('dual QA reads both independently authorized DTOs once with one owner and bearer',async()=>{
 const x=fixture(qa,true,null,true);
 assert.equal(x.transport.connected360DualCoachCandidateAvailable(),true);
 const pair=await x.transport.connected360DualCoachCandidateDays(token,clientId,{stillCurrent:()=>true});
 assert.deepEqual(pair.map(x=>x.provider),['health_connect','apple_health']);
 assert.ok(Object.isFrozen(pair));
 assert.deepEqual(x.calls.map(x=>x.path).sort(),['/rest/v1/rpc/m26_wearable_v49_coach_exercise_days_v1','/rest/v1/rpc/m26_wearable_v56_apple_coach_exercise_days_v1']);
 assert.ok(x.calls.every(x=>x.authorization==='Bearer '+token&&x.method==='POST'&&x.body.p_client===clientId));
});
test('dual QA never returns a partial result when one provider fails or DTO identity drifts',async()=>{
 for(const override of [r=>{if(r.provider==='apple_health')throw Error('denied');return r;},r=>r.provider==='apple_health'?{...r,clientId:coachId}:r,r=>r.provider==='apple_health'?{...r,provider:'health_connect'}:r,r=>r.provider==='apple_health'?[r,r]:r]){
  const x=fixture(qa,true,override,true);
  await assert.rejects(x.transport.connected360DualCoachCandidateDays(token,clientId,{stillCurrent:()=>true}));
  assert.equal(x.calls.length,2);
 }
});
test('dual QA does not start with missing scope, token or cancelled request',async()=>{
 const x=fixture(qa,true,null,true),abort=new AbortController();abort.abort();
 for(const options of [{},{stillCurrent:()=>false},{stillCurrent:()=>true,signal:abort.signal}])await assert.rejects(x.transport.connected360DualCoachCandidateDays(token,clientId,options));
 await assert.rejects(x.transport.connected360DualCoachCandidateDays('',clientId,{stillCurrent:()=>true}));
 assert.equal(x.calls.length,0);
});
test('dual QA discards in-flight data when the selected owner changes',async()=>{
 let live=true;const x=fixture(qa,true,r=>{live=false;return r;},true);
 await assert.rejects(x.transport.connected360DualCoachCandidateDays(token,clientId,{stillCurrent:()=>live}),/STALE_COACH_SCOPE/);
 assert.ok(x.calls.length>=1&&x.calls.length<=2);
});

test('weekly and longitudinal Apple RPCs reject late cancelled responses independently',async()=>{
 for(const [method,params] of [
  ['connected360AppleCandidateCoachRecipients',[token,clientId]],
  ['connected360AppleCandidateCoachTrendRecipients',[token,clientId]],
  ['connected360AppleCandidateCoachExerciseDays',[token,clientId]],
  ['connected360AppleCandidateCoachTrends',[token,clientId,28]],
  ['setConnected360AppleCandidateCoachConsent',[token,decision]],
  ['setConnected360AppleCandidateCoachTrendConsent',[token,decision]],
 ]){
  const abort=new AbortController(),x=fixture(qa,true,result=>{abort.abort();return result;});
  await assert.rejects(x.transport[method](...params,{confirmed:true,signal:abort.signal}),/REQUEST_CANCELLED/);
  assert.equal(x.calls.length,1);
 }
 const x=fixture(qa,true,result=>({...result,purpose:'coaching-apple-exercise-days-v1'}));
 await assert.rejects(x.transport.connected360AppleCandidateCoachTrendRecipients(token,clientId),/COACH_ACTIVITY_INVALID/);
 const y=fixture(qa,true,result=>({...result,purpose:'coaching-apple-trends-v1'}));
 await assert.rejects(y.transport.connected360AppleCandidateCoachRecipients(token,clientId),/COACH_ACTIVITY_INVALID/);
});

const detailPurpose='coaching-apple-activity-detail-v1';
const detailRecipients=()=>({...recipients(),schema:'iberfit.connected360.apple-coach-detail-recipients.v1',purpose:detailPurpose});
function detailDto(clock=now,rows=[]){
 const end=reportCivilDate(clock),start=new Date(end+'T00:00:00Z');start.setUTCDate(start.getUTCDate()-29);
 return {ok:true,schema:'iberfit.connected360.apple-coach-activity-page.v1',provider:'apple_health',clientId,purpose:detailPurpose,coverage:'partial',
  periodStart:start.toISOString().slice(0,10),periodEnd:end,exerciseEvidence:rows,nextCursor:null};
}
const detailRow={id:coachId,sport:'running',startedAt:'2026-11-28T10:00:00.123456Z',endedAt:'2026-11-28T11:00:00.123456Z',activeSeconds:1800,distanceMeters:5000};
test('V59 individual rows, consent and recipients reject cross-purpose and private data',()=>{
 const dto=detailDto(now,[detailRow]),options={clientId,now};
 const page=connected360AppleCoachActivityPage(dto,options);
 assert.equal(page.rows[0].measurements.activePaceSecondsPerKm,360);
 assert.equal(page.rows[0].measurements.distanceMeters,5000);
 assert.ok(Object.isFrozen(page.rows[0]));
 for(const r of [{...dto,clientId:coachId},{...dto,purpose:trendPurpose},{...dto,periodStart:'2026-11-01'},{...dto,exerciseEvidence:[{...detailRow,authorizationState:'retained'}]},{...dto,exerciseEvidence:[{...detailRow,distanceMeters:'5000'}]},{...dto,exerciseEvidence:[{...detailRow,startedAt:'2026-10-01T10:00:00.123456Z',endedAt:'2026-10-01T11:00:00.123456Z'}]},{...dto,exerciseEvidence:[detailRow,detailRow]},{...dto,nextCursor:{id:coachId,startedAt:detailRow.startedAt}}])assert.throws(()=>connected360AppleCoachActivityPage(r,options));
 assert.throws(()=>connected360AppleCoachActivityPage(dto,{...options,cursor:{id:coachId,startedAt:detailRow.startedAt}}));
 assert.equal(verifyConnected360AppleCoachDetailRecipients(detailRecipients(),{clientId}).purpose,detailPurpose);
 assert.throws(()=>verifyConnected360AppleCoachDetailRecipients(trendRecipients(),{clientId}));
 assert.throws(()=>verifyConnected360AppleCoachRecipients(detailRecipients(),{clientId}));
 const receipt={ok:true,provider:'apple_health',purpose:detailPurpose,shared:true,revision:1},params={p_allow:true,p_expected_revision:0};
 assert.equal(verifyConnected360AppleCoachDetailConsentReceipt(receipt,params).purpose,detailPurpose);
 assert.throws(()=>verifyConnected360AppleCoachTrendConsentReceipt(receipt,params));
});
test('V59 preserves exact microseconds and rejects repeated page boundaries',()=>{
 const rows=Array.from({length:20},(_,i)=>({...detailRow,id:'44444444-4444-4444-8444-'+String(20-i).padStart(12,'0')}));
 const cursor={id:rows[19].id,startedAt:rows[19].startedAt};
 const dto={...detailDto(now,rows),nextCursor:cursor};
 assert.deepEqual(connected360AppleCoachActivityPage(dto,{clientId,now}).nextCursor,cursor);
 assert.throws(()=>connected360AppleCoachActivityPage(dto,{clientId,now,cursor}));
 assert.throws(()=>connected360AppleCoachActivityPage({...dto,nextCursor:{...cursor,startedAt:'2026-11-28T10:00:00.123000Z'}},{clientId,now}));
});

test('V59 transport requires exact QA, confirmation, scope and dedicated RPCs',async()=>{
 const x=fixture();
 await assert.rejects(x.transport.setConnected360AppleCandidateCoachDetailConsent(token,decision),/EXPLICIT_CONSENT_REQUIRED/);
 await assert.rejects(x.transport.connected360AppleCandidateCoachActivityPage(token,clientId),/STALE_COACH_SCOPE/);
 assert.equal(x.calls.length,0);
 await x.transport.connected360AppleCandidateCoachDetailRecipients(token,clientId);
 await x.transport.setConnected360AppleCandidateCoachDetailConsent(token,decision,{confirmed:true});
 await x.transport.connected360AppleCandidateCoachActivityPage(token,clientId,null,{stillCurrent:()=>true});
 assert.deepEqual(x.calls.map(c=>c.path),['/rest/v1/rpc/m26_wearable_v59_my_apple_coach_detail_recipients_v1','/rest/v1/rpc/m26_wearable_v59_set_apple_coach_detail_consent_v1','/rest/v1/rpc/m26_wearable_v59_apple_coach_activity_page_v1']);
 assert.deepEqual(x.calls[2].body,{p_client:clientId,p_before_started_at:null,p_before_id:null});
 for(const y of [fixture(qa,false),fixture(prod,true)]){
  await assert.rejects(y.transport.connected360AppleCandidateCoachDetailRecipients(token,clientId));
  await assert.rejects(y.transport.setConnected360AppleCandidateCoachDetailConsent(token,decision,{confirmed:true}));
  await assert.rejects(y.transport.connected360AppleCandidateCoachActivityPage(token,clientId,null,{stillCurrent:()=>true}));
  assert.equal(y.calls.length,0);
 }
 let live=true;const late=fixture(qa,true,r=>{live=false;return r;});
 await assert.rejects(late.transport.connected360AppleCandidateCoachActivityPage(token,clientId,null,{stillCurrent:()=>live}),/STALE_COACH_SCOPE/);
 const abort=new AbortController(),cancel=fixture(qa,true,r=>{abort.abort();return r;});
 await assert.rejects(cancel.transport.connected360AppleCandidateCoachActivityPage(token,clientId,null,{stillCurrent:()=>true,signal:abort.signal}),/REQUEST_CANCELLED/);
});

test('Android detail candidate is provider, purpose and metric isolated from Apple and owner history',()=>{
 const purpose='coaching-health-connect-activity-detail-v1';
 const row={id:coachId,sport:'swimming',startedAt:'2026-11-28T10:00:00.123456Z',endedAt:'2026-11-28T11:00:00.123456Z',distanceMeters:1000};
 const dto={...detailDto(now,[row]),provider:'health_connect',schema:'iberfit.connected360.android-coach-activity-page.v1',purpose};
 const opts={clientId,now},page=connected360AndroidCoachActivityPage(dto,opts),metrics=page.rows[0].measurements;
 assert.equal(metrics.elapsedSeconds,3600);assert.equal(metrics.elapsedPaceSecondsPer100m,360);
 assert.equal(Object.hasOwn(metrics,'activeSeconds'),false);assert.equal(Object.hasOwn(metrics,'averageBpm'),false);
 assert.equal(connected360AndroidCoachActivityPage({...dto,exerciseEvidence:[{...row,distanceMeters:null}]},opts).rows[0].measurements.distanceMeters,null);
 for(const x of [{...dto,provider:'apple_health'},{...dto,purpose:detailPurpose},{...dto,clientId:coachId},{...dto,exerciseEvidence:[{...row,avgBpm:150}]},{...dto,exerciseEvidence:[{...row,activeSeconds:1800}]},{...dto,exerciseEvidence:[{...row,distanceMeters:'1000'}]},{...dto,exerciseEvidence:[{...row,authorizationState:'retained'}]},{...dto,exerciseEvidence:[row,row]},{...dto,exerciseEvidence:[{...row,endedAt:'2026-11-29T11:00:00.123456Z'}]}])assert.throws(()=>connected360AndroidCoachActivityPage(x,opts));
 assert.throws(()=>connected360AppleCoachActivityPage(dto,opts));
 const r={...detailRecipients(),provider:'health_connect',schema:'iberfit.connected360.android-coach-detail-recipients.v1',purpose};
 assert.equal(verifyConnected360AndroidCoachDetailRecipients(r,{clientId}).purpose,purpose);
 assert.throws(()=>verifyConnected360AppleCoachDetailRecipients(r,{clientId}));
 assert.throws(()=>verifyConnected360CoachRecipients(r,{clientId}));
 const ack={ok:true,provider:'health_connect',purpose,shared:true,revision:1},params={p_allow:true,p_expected_revision:0};
 assert.equal(verifyConnected360AndroidCoachDetailConsentReceipt(ack,params).purpose,purpose);
 assert.throws(()=>verifyConnected360AppleCoachDetailConsentReceipt(ack,params));
});

test('V60 transport requires independent explicit QA gate, consent, and current scope',async()=>{
 for(const x of [fixture(qa,true),fixture(prod,true,null,false,true)]){
  assert.equal(x.transport.connected360AndroidDetailCandidateAvailable(),false);
  await assert.rejects(x.transport.connected360AndroidCandidateCoachDetailRecipients(token,clientId));
  await assert.rejects(x.transport.setConnected360AndroidCandidateCoachDetailConsent(token,decision,{confirmed:true}));
  await assert.rejects(x.transport.connected360AndroidCandidateCoachActivityPage(token,clientId,null,{stillCurrent:()=>true}));
  assert.equal(x.calls.length,0);
 }
 const x=fixture(qa,false,null,false,true);
 assert.equal(x.transport.connected360AndroidDetailCandidateAvailable(),true);
 assert.equal(x.transport.connected360AppleCandidateAvailable(),false);
 await assert.rejects(x.transport.setConnected360AndroidCandidateCoachDetailConsent(token,decision),/EXPLICIT_CONSENT_REQUIRED/);
 await assert.rejects(x.transport.connected360AndroidCandidateCoachActivityPage(token,clientId),/STALE_COACH_SCOPE/);
 await x.transport.connected360AndroidCandidateCoachDetailRecipients(token,clientId);
 await x.transport.setConnected360AndroidCandidateCoachDetailConsent(token,decision,{confirmed:true});
 await x.transport.connected360AndroidCandidateCoachActivityPage(token,clientId,null,{stillCurrent:()=>true});
 await x.transport.connected360AndroidCandidateCoachExerciseDays(token,clientId);
 assert.deepEqual(x.calls.map(c=>c.path),['/rest/v1/rpc/m26_wearable_v60_my_android_coach_detail_recipients_v1','/rest/v1/rpc/m26_wearable_v60_set_android_coach_detail_consent_v1','/rest/v1/rpc/m26_wearable_v60_android_coach_activity_page_v1','/rest/v1/rpc/m26_wearable_v49_coach_exercise_days_v1']);
 let live=true;const stale=fixture(qa,false,r=>{live=false;return r;},false,true);
 await assert.rejects(stale.transport.connected360AndroidCandidateCoachActivityPage(token,clientId,null,{stillCurrent:()=>live}),/STALE_COACH_SCOPE/);
});

test('V61 Android owner history is reachable only through both explicit QA provider harnesses',async()=>{
 const page={ok:true,schema:'iberfit.connected360.activity-page.v1',provider:'health_connect',exerciseEvidence:[],nextCursor:null};
 for(const [runtime,apple,android] of [[qa,false,true],[qa,true,false],[prod,true,true]]){
  const f=fixture(runtime,apple,()=>page,false,android);
  assert.equal(f.transport.connected360DualOwnerCandidateAvailable(),false);
  await assert.rejects(f.transport.connected360AndroidCandidateOwnerHistory(token),/DUAL_OWNER_QA_ONLY/);
  assert.equal(f.calls.length,0);
 }
 const f=fixture(qa,true,()=>page,false,true);
 assert.equal(f.transport.connected360DualOwnerCandidateAvailable(),true);
 const result=await f.transport.connected360AndroidCandidateOwnerHistory(token);
 assert.equal(result.rows.length,0);
 assert.equal(f.calls[0].path,'/rest/v1/rpc/m26_wearable_v48_my_activity_page_prod_v1');
 assert.deepEqual(f.calls[0].body,{p_before_started_at:null,p_before_id:null});
 const bad=fixture(qa,true,()=>({...page,provider:'apple_health'}),false,true);
 await assert.rejects(bad.transport.connected360AndroidCandidateOwnerHistory(token),/ACTIVITY_PAGE_INVALID/);
});
