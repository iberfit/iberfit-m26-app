// Real JS coordinator + RPC DTO validation + exact V48–V60 SQL.
// Synthetic sensor and legacy Auth/assurance/status adapters ONLY. Never hosted.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createM26Transport,M26_QA_PROJECT_REF,M26_PRODUCTION_PROJECT_REF} from '../../src/m26/supabase-transport.js';
import {createConnected360ProductionSync} from '../../src/m26/wearables/v46-production-sync.js';
import {createAppleForegroundQaSync} from '../../src/m26/wearables/apple-foreground-qa-channel.js';
import {createWearableForegroundSync,runConnected360ForegroundPages} from '../../src/m26/wearables/foreground-sync.js';
import {connected360DualOwnerRecentView} from '../../src/m26/wearables/v46-production-summary.js';
const env=process.env;
assert.ok(env.GITHUB_ACTIONS==='true'&&env.RUNNER_OS==='Linux'&&env.IBERFIT_PG17_SYNTHETIC_ONLY==='YES'
 &&env.IBERFIT_C360_CROSS_LAYER_PROOF==='YES'&&env.PGHOST==='127.0.0.1'&&env.PGPORT==='5432'
 &&env.PGUSER==='postgres'&&/^[a-f0-9]{64}$/.test(env.PGPASSWORD||'')
 &&['gx_c360_js_prod','gx_c360_js_qa'].includes(env.PGDATABASE),'DISPOSABLE_PG17_ONLY');
globalThis.fetch=async()=>{throw Error('HOSTED_NETWORK_FORBIDDEN');};
const A='10000000-0000-4000-8000-000000000001',C='10000000-0000-4000-8000-000000000002',B='10000000-0000-4000-8000-000000000003';
const client='30000000-0000-4000-8000-000000000001',foreign='30000000-0000-4000-8000-000000000002',assignment='50000000-0000-4000-8000-000000000001';
const tokenA='synthetic-only-token-a',tokenB='synthetic-only-token-b',tokenC='synthetic-only-token-coach';
const actors=new Map([[tokenA,A],[tokenB,B],[tokenC,C]]);
const literal=x=>x===null?'NULL':"'"+String(x).replaceAll("'","''")+"'";
function pg(sql,actor=null){
 const input="BEGIN; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='1s'; SET LOCAL standard_conforming_strings=on;\n"
  +(actor?"SELECT gx_test.actor("+literal(actor)+"::uuid); SET LOCAL ROLE authenticated;\n":"")+sql+"\nCOMMIT;\n";
 const r=spawnSync('docker',['run','--interactive','--rm','--network','host','-e','PGPASSWORD','-e','PGHOST','-e','PGPORT','-e','PGUSER','-e','PGDATABASE','postgres:17-alpine','psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input,encoding:'utf8',timeout:18000,maxBuffer:1024*1024});
 if(r.error||r.status!==0){
  const code=(r.stderr||'').match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1];
  // Missing SQL grants are an infrastructure failure, not successful denial.
  if(code==='42501'&&!/permission denied for (?:schema|table|relation|function|sequence|database)/i.test(r.stderr||''))return {denied:true};
  throw Error('LOCAL_PG17_RPC_FAILED:'+String(code||r.status||'PROCESS')+':'+(r.stderr||'').split('\n').find(x=>x.includes('ERROR:'))?.slice(0,240));
 }
 const output=r.stdout.trim().split('\n').filter(Boolean).at(-1);
 return output?JSON.parse(output):null;
}
assert.equal(pg("SELECT to_jsonb(current_database() IN ('gx_c360_js_prod','gx_c360_js_qa') AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND to_regnamespace('gx_test') IS NOT NULL AND (SELECT NOT enabled AND NOT swimming_enabled AND NOT apple_exercise_enabled FROM public.m26_wearable_v46_release_control_prod WHERE id) AND NOT EXISTS(SELECT 1 FROM public.m26_wearable_exercise_evidence_v46 WHERE owner_user_id="+literal(A)+"::uuid));"),true);
// Only the legacy fixture adapter runs with an invoker's privileges,
 // unlike the real legacy authorization RPC. On the dedicated disposable
 // clone make that existing owner-scoped synthetic lookup callable. No
 // candidate RPC, source ACL, schema or hosted authorization is modified.
assert.equal(pg("SELECT to_jsonb(NOT prosecdef AND pg_get_functiondef(oid) LIKE '%gx_test%' IS FALSE AND pg_get_functiondef(oid) LIKE '%v_result FROM public.m26_wearable_authorization_sources_v3%' AND pg_get_functiondef(oid) LIKE '%a.owner_user_id=auth.uid()%') FROM pg_proc WHERE oid='public.m26_wearable_authorization_status_v2(text)'::regprocedure;"),true);
pg("ALTER FUNCTION public.m26_wearable_authorization_status_v2(text) SECURITY DEFINER;");
const specs={
 m26_wearable_v46_capabilities_prod_v1:[],
 m26_wearable_authorization_status_v2:[['p_provider','text']],
 m26_wearable_v47_authorize_prod_v1:[['p_expected_grant','uuid'],['p_expected_cursor','bigint'],['p_scopes','text[]']],
 m26_wearable_v46_import_prod_v1:[['p_grant_id','uuid'],['p_payload','jsonb']],
 m26_wearable_v48_my_activity_page_prod_v1:[['p_before_started_at','timestamptz'],['p_before_id','uuid']],
 m26_wearable_v53_apple_exercise_status_v1:[],
 m26_wearable_v53_authorize_apple_exercise_v1:[['p_expected_grant','uuid'],['p_expected_cursor','bigint'],['p_confirmed','boolean']],
 m26_wearable_v54_import_apple_exercise_v1:[['p_grant_id','uuid'],['p_payload','jsonb']],
 m26_wearable_v55_apple_owner_history_v1:[['p_before_started_at','timestamptz'],['p_before_id','uuid']],
 m26_wearable_v59_set_apple_coach_detail_consent_v1:[['p_coach','uuid'],['p_assignment','uuid'],['p_expected_revision','integer'],['p_allow','boolean']],
 m26_wearable_v60_set_android_coach_detail_consent_v1:[['p_coach','uuid'],['p_assignment','uuid'],['p_expected_revision','integer'],['p_allow','boolean']],
 m26_wearable_v59_apple_coach_activity_page_v1:[['p_client','uuid'],['p_before_started_at','timestamptz'],['p_before_id','uuid']],
 m26_wearable_v60_android_coach_activity_page_v1:[['p_client','uuid'],['p_before_started_at','timestamptz'],['p_before_id','uuid']],
};
function arg(x,type){
 if(type==='jsonb')return literal(JSON.stringify(x))+'::jsonb';
 if(type==='text[]'){assert.ok(Array.isArray(x)&&x.every(y=>typeof y==='string'));return 'ARRAY['+x.map(literal).join(',')+']::text[]';}
 return literal(x)+'::'+type;
}
let calls=0;
function runtime(qa){
 const projectRef=qa?M26_QA_PROJECT_REF:M26_PRODUCTION_PROJECT_REF,host=qa?'m26-canary.iberfit.cl':'app.iberfit.cl';
 const origin='https://'+projectRef+'.supabase.co';
 return createM26Transport({enabled:true,qaOnly:qa,canary:qa,host,projectRef,url:origin,publishableKey:'sb_publishable_SYNTHETIC_not_real'},{
 connected360AppleCandidate:qa,connected360AndroidDetailCandidate:qa,connected360DualCoachCandidate:qa,
 fetchImpl:async(url,init)=>{
  const u=new URL(url),name=u.pathname.split('/').at(-1),spec=Object.hasOwn(specs,name)?specs[name]:null;
  const actor=actors.get(String(init.headers.authorization).replace(/^Bearer /,''));
  assert.ok(u.origin===origin&&u.pathname==='/rest/v1/rpc/'+name&&!u.search&&init.method==='POST'&&actor&&spec,'LOCAL_RPC_ALLOWLIST');
  assert.ok(++calls<=160,'LOCAL_RPC_BUDGET');
  const body=JSON.parse(init.body);assert.deepEqual(Object.keys(body).sort(),spec.map(x=>x[0]).sort());
  let expression='public.'+name+'('+spec.map(([k,t])=>arg(body[k],t)).join(',')+')';
  // Existing legacy fixture has an intentionally minimal authorization-status
  // adapter. Complete missing transport fields ONLY for that synthetic adapter.
  // Never rewrite a candidate RPC result or manufacture its ACK.
  if(name==='m26_wearable_authorization_status_v2')
   expression="jsonb_build_object('provider','health_connect','revocationCursor',0,'scopes','[]'::jsonb,'grantId',NULL) || "+expression;
  const result=pg('SELECT '+expression+';',actor);
  return result?.denied===true?new Response(JSON.stringify({code:'42501',message:'LOCAL_DENIED'}),{status:403,headers:{'content-type':'application/json'}}):new Response(JSON.stringify(result),{status:200,headers:{'content-type':'application/json'}});
 }});
}
const prod=runtime(false),qa=runtime(true),identity={role:'client',ownerId:A,clientId:client};
let now=Math.floor(Date.now()/1000)*1000,reads=0,acks=0,refreshes=0;
const acquiredAt=new Date(now).toISOString(),day=86400000;
const records=Array.from({length:21},(_,i)=>({observationKey:createHash('sha256').update('synthetic-c360-'+i).digest('hex'),
 sport:i===0?'swimming':'running',startedAt:new Date(now-(i+2)*day).toISOString(),endedAt:new Date(now-(i+2)*day+3600000).toISOString(),distanceMeters:i===0?1000:5000}));
const cursor='70000000-0000-4000-8000-000000000009';
function nativePage(days,prior){
 assert.ok(days===30||days===7);
 if(days===7){assert.ok(prior==null);return {records:records.slice(0,5),nextCursor:null};}
 assert.ok(prior==null||prior===cursor);
 return prior===cursor?{records:records.slice(20),nextCursor:null}:{records:records.slice(0,20),nextCursor:cursor};
}
const android=createConnected360ProductionSync({transport:prod,getIdentity:()=>identity,getToken:async()=>tokenA,isOnline:()=>true,now:()=>now,
 onPersisted:()=>acks++,refreshState:async()=>{refreshes++;},
 native:{readLocal:async({metrics,workoutHistoryDays:days,workoutCursor:prior})=>{
  reads++;const p=nativePage(days,prior);
  return {ownerId:A,clientId:client,provider:'health_connect',persisted:false,metrics,envelope:{schema:'iberfit.connected360.v46.ingest.v1',heartRateDaily:[],exerciseEvidence:p.records.map(x=>({...x,acquiredAt}))},workoutPage:{days,nextCursor:p.nextCursor}};
 }}});
let apple;
const denied=async fn=>assert.rejects(fn,e=>e?.status===403&&e?.body?.code==='42501');
async function read21(read){
 const first=await read(null);assert.equal(first.rows.length,20);assert.ok(first.nextCursor);
 const last=await read(first.nextCursor);assert.equal(last.rows.length,1);assert.equal(last.nextCursor,null);
 assert.ok(last.rows[0].orderAt<now-7*day);assert.equal(new Set([...first.rows,...last.rows].map(x=>x.orderAt)).size,21);return first;
}
try{
 assert.equal((await android.sync()).skipped,'release-disabled');assert.equal(reads,0);
 // This switch update is exclusively on the already guarded extra local clone.
 pg('UPDATE public.m26_wearable_v46_release_control_prod SET enabled=true,swimming_enabled=true,apple_exercise_enabled=true WHERE id;');
 assert.equal((await android.sync()).skipped,'consent-required');assert.equal(reads,0);
 await android.authorize(['exerciseSessions']);assert.equal(reads,0);
 const scheduler=createWearableForegroundSync({now:()=>now,canRun:()=>true,run:({signal})=>runConnected360ForegroundPages({signal,canRun:()=>true,now:()=>now,runPage:()=>android.sync({signal})})});
 const result=await scheduler.trigger();assert.equal(result.ok,true);assert.equal(result.workoutHistoryPending,false);assert.equal(reads,2);assert.equal(acks,2);
 assert.equal((await scheduler.trigger()).skipped,'recently-checked');
 const replay=await scheduler.trigger({force:true});assert.equal(replay.inserted,0);assert.equal(replay.unchanged,5);
 const h=await read21(c=>prod.connected360ProductionActivityPage(tokenA,c));
 assert.equal((await prod.connected360ProductionActivityPage(tokenB)).rows.length,0);
 // Apple exercises use the real independent QA authorization and native
 // message parser. No physical device or signed JWT is implied by this adapter.
 const initial=await qa.connected360AppleCandidateStatus(tokenA);
 assert.equal(initial.authorized,false);
 await qa.authorizeConnected360AppleCandidate(tokenA,initial,{confirmed:true});
 let id=0,appleReads=0,appleAcks=0;const listeners=new Set();
 const emit=v=>{for(const fn of [...listeners])fn({detail:v});};
 const prefix='iberfit.connected360.apple.foreground.qa.';
 const scope={location:{origin:'https://m26-canary.iberfit.cl'},crypto:{randomUUID:()=> '80000000-0000-4000-8000-'+String(++id).padStart(12,'0')},setTimeout,clearTimeout,
 addEventListener:(_event,cb)=>listeners.add(cb),removeEventListener:(_event,cb)=>listeners.delete(cb),
 webkit:{messageHandlers:{iberfitConnected360AppleForegroundQa:{postMessage(cmd){
  if(cmd.action==='health.bind')queueMicrotask(()=>emit({schema:prefix+'bound.v1',binding:cmd.binding,requestId:cmd.requestId,approved:true}));
  if(cmd.action==='health.readPage'){appleReads++;const p=nativePage(cmd.days,cmd.cursor);queueMicrotask(()=>emit({schema:prefix+'page.v1',binding:cmd.binding,requestId:cmd.requestId,page:{schema:'iberfit.connected360.v54.apple.page.v1',provider:'apple_health',days:cmd.days,cursor:cmd.cursor,nextCursor:p.nextCursor,acquiredAt,records:p.records.map(x=>({...x,activeSeconds:1800})),readPermissionStatus:'not_disclosed',persisted:false}}));}
 }}}}};
 apple=createAppleForegroundQaSync({scope,transport:qa,getIdentity:()=>identity,getToken:async()=>tokenA,canRun:()=>true,now:()=>now,onPersisted:()=>appleAcks++});
 const synced=await apple.trigger();assert.equal(synced.ok,true);assert.equal(appleReads,2);assert.equal(appleAcks,1);
 const a=await read21(c=>qa.connected360AppleCandidateHistory(tokenA,c));
 assert.equal((await qa.connected360AppleCandidateHistory(tokenB)).rows.length,0);
 const view=connected360DualOwnerRecentView({apple:a.rows,android:h.rows});
 assert.ok(view&&view.apple.length>0&&view.android.length>0);
 assert.ok(view.rows.every(x=>x.source==='imported'));
 const stillCurrent=()=>true;
 const readA=(who,c=client,p=null)=>qa.connected360AndroidCandidateCoachActivityPage(who,c,p,{stillCurrent});
 const readI=(who,c=client,p=null)=>qa.connected360AppleCandidateCoachActivityPage(who,c,p,{stillCurrent});
 await denied(()=>readA(tokenC));await denied(()=>readI(tokenC));
 const decision={coachId:C,assignmentId:assignment,expectedRevision:0,allow:true};
 await qa.setConnected360AndroidCandidateCoachDetailConsent(tokenA,decision,{confirmed:true});
 await read21(c=>readA(tokenC,client,c));await denied(()=>readI(tokenC));
 await qa.setConnected360AppleCandidateCoachDetailConsent(tokenA,decision,{confirmed:true});
 await read21(c=>readI(tokenC,client,c));await denied(()=>readI(tokenC,foreign));await denied(()=>readA(tokenC,foreign));
 const withdrawal={coachId:C,assignmentId:null,expectedRevision:1,allow:false};
 await qa.setConnected360AndroidCandidateCoachDetailConsent(tokenA,withdrawal,{confirmed:true});
 await denied(()=>readA(tokenC));assert.equal((await readI(tokenC)).rows.length,20);
 await qa.setConnected360AppleCandidateCoachDetailConsent(tokenA,withdrawal,{confirmed:true});await denied(()=>readI(tokenC));
 assert.equal(pg("SELECT to_jsonb(count(*)=42 AND count(DISTINCT (provider,source_record_key))=42) FROM public.m26_wearable_exercise_evidence_v46 WHERE owner_user_id="+literal(A)+"::uuid;"),true);
 // The existing real SQL selective deletion triggers are tested separately.
 // Here close the candidate and ensure the real JS sync stops reading.
 pg('UPDATE public.m26_wearable_v46_release_control_prod SET enabled=false,swimming_enabled=false,apple_exercise_enabled=false WHERE id;');
 const before=reads;assert.equal((await android.sync()).skipped,'release-disabled');assert.equal(reads,before);
 console.log('CONNECTED360_JS_RPC_PG17_CROSS_LAYER_PASS:'+env.PGDATABASE+':records=42:legacyStatusAdapter=true:physical=false');
}finally{android.destroy();apple?.destroy();}
