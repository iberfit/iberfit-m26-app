import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createFreeActivitySupabase,createFreeActivityOwnerRemote,freeActivityRpcQaAvailable} from '../src/m26/activities/free-activity-supabase.js';
import {FREE_ACTIVITY_SYNC_PURPOSE as purpose} from '../src/m26/activities/free-activity-history-sync.js';
import {FREE_ACTIVITY_COACH_PURPOSE as share} from '../src/m26/activities/free-activity-coach-history.js';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ref='gjztkdwfmunnzhtvxrsu',runtime={enabled:true,host:'m26-canary.iberfit.cl',qaOnly:true,canary:true,projectRef:ref,url:`https://${ref}.supabase.co`,publishableKey:'synthetic-public-key'};
const owner={role:'client',actorId:id(1),clientId:id(2),lease:{}};
const grant=(allowed=false,revision=1)=>({purpose,clientId:owner.clientId,ownerId:owner.actorId,allowed,revision});
const response=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
function setup(overrides={}){let scope=owner,calls=[];const config={runtime,enabled:true,getScope:()=>scope,getToken:async()=> 'synthetic-user-token',fetchImpl:async(url,opts)=>{calls.push({url,opts});return response(grant());},...overrides};return {config,calls,api:createFreeActivitySupabase(config),scope:s=>scope=s};}
test('exact QA project + explicit switch, never production or redirect',()=>{assert.equal(freeActivityRpcQaAvailable(runtime,true),true);for(const x of [{...runtime,enabled:false},{...runtime,host:'app.iberfit.cl'},{...runtime,qaOnly:false},{...runtime,canary:false},{...runtime,projectRef:'pjhmrhejsoofmouedavw'},{...runtime,url:'https://evil.example'},{...runtime,url:`https://${ref}.supabase.co@evil.example`}])assert.equal(freeActivityRpcQaAvailable(x,true),false);assert.equal(freeActivityRpcQaAvailable(runtime,false),false);});
test('actual RPC envelope, token only in authorization, no role or owner from body',async()=>{const f=setup();assert.deepEqual(await f.api.grant(),grant());const [{url,opts}]=f.calls;assert.equal(url,`${runtime.url}/rest/v1/rpc/iberfit_free_activity_v1`);assert.equal(opts.headers.authorization,'Bearer synthetic-user-token');assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.deepEqual(JSON.parse(opts.body),{p_operation:'grant',p_request:{purpose,clientId:owner.clientId}});});
test('missing token cannot invoke Data API',async()=>{const f=setup({getToken:async()=>null});await assert.rejects(f.api.grant(),/AUTH/);assert.equal(f.calls.length,0);});
test('reject owner swap while obtaining fresh token before sending',async()=>{let finish;const f=setup({getToken:()=>new Promise(r=>finish=r)});const p=f.api.grant();f.scope({...owner,lease:{}});finish('synthetic-token');await assert.rejects(p,/STALE/);assert.equal(f.calls.length,0);});
test('reject response after session replacement',async()=>{let finish;const f=setup({fetchImpl:()=>new Promise(r=>finish=r)});const p=f.api.grant();await new Promise(r=>setImmediate(r));f.scope({...owner,lease:{}});finish(response(grant(true,2)));await assert.rejects(p,/STALE/);});
test('abort with hung transport and disposed controller',async()=>{const f=setup({fetchImpl:()=>new Promise(()=>{})});const p=f.api.grant();f.api.destroy();await assert.rejects(p,/STALE/);});
test('timeout and no remote error body leak',async()=>{const f=setup({timeoutMs:10,fetchImpl:()=>new Promise(()=>{})});await assert.rejects(f.api.grant(),/TIMEOUT|STALE/);const d=setup({fetchImpl:async()=>new Response('private data',{status:403})});await assert.rejects(d.api.grant(),/^Error: M26_FREE_RPC_DENIED$/);});
test('strict consent receipt and scope correlation',async()=>{for(const bad of [{...grant(),ownerId:id(9)},{...grant(),allowed:'true'},{...grant(),extra:true},{...grant(),revision:0}]){const f=setup({fetchImpl:async()=>response(bad)});await assert.rejects(f.api.grant(),/RECEIPT/);}});
test('owner CAS update verifies server grant; no repeated authorization needed',async()=>{const f=setup({fetchImpl:async(_u,o)=>{const b=JSON.parse(o.body);assert.equal(b.p_operation,'set-grant');assert.equal(b.p_request.expectedRevision,1);assert.equal(b.p_request.allowed,true);return response(grant(true,2));}});assert.deepEqual(await f.api.setGrant({expectedRevision:1,allowed:true}),grant(true,2));});
test('owner cannot submit a batch for another client',()=>{const f=setup();assert.throws(()=>f.api.commit({clientId:id(5),items:[]}),/SCOPE/);assert.equal(f.calls.length,0);});
test('coach must use scoped assignment and WebAuthn assurance; cannot grant access',async()=>{const s={role:'coach',actorId:id(3),clientId:owner.clientId,assignmentId:id(4),lease:{}};let assured=0;const f=setup({getScope:()=>s,ensureCoachAssurance:async(token,actor)=>{assert.equal(actor,s.actorId);assured++;},fetchImpl:async()=>response({purpose:share,clientId:s.clientId,assignmentId:s.assignmentId,coachId:s.actorId,assignmentRevision:1,allowed:true,revision:2})});await assert.rejects(f.api.grant(),/SCOPE/);await assert.rejects(f.api.setGrant({assignmentId:s.assignmentId,expectedRevision:2,allowed:true}),/SCOPE/);assert.equal((await f.api.grant({assignmentId:s.assignmentId})).allowed,true);assert.equal(assured,1);});
test('coach read rejects extra biometrics in a row before exposing page',async()=>{const s={role:'coach',actorId:id(3),clientId:owner.clientId,assignmentId:id(4),lease:{}};const r={clientId:s.clientId,assignmentId:s.assignmentId,consentRevision:2,purpose:share,cursor:null,limit:10};const raw={schema:'iberfit.free-activity.coach-summary-page.v2',coachId:s.actorId,...r,rows:[{activityId:id(8),origin:'self-recorded',sport:'walking',endedAt:10,activeMs:1,distanceMeters:1,gpsPartial:false,heartRate:100}],nextCursor:null,overview:{fromMs:0,toMs:2419200000,sports:[]}};delete raw.cursor;delete raw.limit;const f=setup({getScope:()=>s,ensureCoachAssurance:async()=>{},fetchImpl:async()=>response(raw)});await assert.rejects(f.api.readCoach(r),/INVALID/);});
test('owner adapter clears authority before revoking and preserves archive on denied write',async()=>{let currentGrant=grant(true,2),events=[];const remote=createFreeActivityOwnerRemote({runtime,enabled:true,identity:{role:'client',ownerId:owner.actorId,clientId:owner.clientId},getIdentity:()=>({role:'client',ownerId:owner.actorId,clientId:owner.clientId}),getScope:()=>owner,getToken:async()=> 'token',repository:{history:async()=>[]},onGrant:v=>events.push(v),fetchImpl:async(_u,o)=>JSON.parse(o.body).p_operation==='grant'?response(currentGrant):new Response('denied',{status:403})});await remote.refresh();assert.equal(remote.getAuthorization().allowed,true);const p=remote.change(false);assert.equal(remote.getAuthorization(),null);await assert.rejects(p,/DENIED/);assert.equal(remote.getAuthorization(),null);assert.deepEqual(events,[null,currentGrant,null,null]);remote.destroy();});
test('SQL draft is explicitly closed, private, isolated and has no grants',()=>{const sql=readFileSync(new URL('../qa/sql/connected-live360-postgres-candidate.sql',import.meta.url),'utf8');assert.match(sql,/VALUES \(true,false,'gjztkdwfmunnzhtvxrsu'\)/);assert.match(sql,/qa_client_id/);assert.equal((sql.match(/FORCE ROW LEVEL SECURITY/g)||[]).length,3);assert.match(sql,/REVOKE ALL ON FUNCTION public\.iberfit_free_activity_v1/);assert.doesNotMatch(sql,/^GRANT\s/im);assert.match(sql,/auth\.sessions/);assert.match(sql,/iberfit_require_privileged_assurance_v65d/);assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/sha256\(pg_catalog\.convert_to/);assert.match(sql,/assignment_revision IS DISTINCT FROM ar/);});
test('real application route uses existing session lease and explicit QA gate, not an independent pilot token',()=>{const s=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');assert.match(s,/historySyncFactory:freeActivityRpcQaAvailable\(runtime,runtimeConfig\?\.connectedLive360HistoryQaCertified\)/);assert.match(s,/freeActivityLease===hydrationLeaseFor\(session\)/);assert.match(s,/getToken:async\(\)=>\{await refreshSessionIfNeeded\(\);return currentToken\(\);\}/);});
test('SQL checks actor profile, Canary enrollment and unique active access before processing',()=>{const sql=readFileSync(new URL('../qa/sql/connected-live360-postgres-candidate.sql',import.meta.url),'utf8');assert.match(sql,/SELECT p\.role::text INTO role_name FROM public\.user_profiles p WHERE p\.user_id=actor FOR SHARE/);assert.match(sql,/m26_canary_clients_v26 q WHERE q\.client_id=c AND q\.active FOR SHARE/);assert.match(sql,/INTO STRICT owner_id_v/);assert.match(sql,/NO_DATA_FOUND OR TOO_MANY_ROWS/);});
test('disposable PostgreSQL harness uses exact candidate and no hosted credentials',()=>{const sql=readFileSync(new URL('../qa/sql/connected-live360-postgres-certification.sql',import.meta.url),'utf8');const runner=readFileSync(new URL('../qa/connected-live360-postgres-local.py',import.meta.url),'utf8');assert.match(sql,/\\ir connected-live360-postgres-candidate\.sql/);assert.match(sql,/canonical JS SHA-256 commit/);assert.match(sql,/invalid batch rolled back/);assert.match(sql,/coach summary excludes biometrics/);assert.match(sql,/ROLLBACK;/);assert.match(runner,/TemporaryDirectory/);assert.match(runner,/-h '' -k/);assert.match(runner,/not k\.startswith\('PG'\)/);});
test('existing isolated PG17 workflow runs new SQL gate without changing old jobs',()=>{const w=readFileSync(new URL('../.github/workflows/m26-c-connected360-isolated-pg17.yml',import.meta.url),'utf8');const r=readFileSync(new URL('../scripts/data-safety/run_disposable_pg17_ci.sh',import.meta.url),'utf8');const s=readFileSync(new URL('../scripts/data-safety/connected_live360_history_isolated_pg17.sh',import.meta.url),'utf8');assert.equal((w.match(/qa\/sql\/connected-live360-postgres-\*\.sql/g)||[]).length,2);for(const job of ['isolated-pg17-roles-and-rollback','isolated-pg17-document-consent','isolated-pg17-provider-release-chain','isolated-pg17-reassessment','isolated-pg17-free-activity-history'])assert.match(w,new RegExp(`^  ${job}:`,'m'));assert.match(r,/connected_live360_history_isolated_pg17\.sh\) ;;/);assert.match(s,/CL360_FRESH_PG17_REQUIRED/);assert.match(s,/CL360_POST_TEST_CLOSURE_FAILED/);assert.match(s,/connected-live360-postgres-certification\.sql/);});

function remoteFixture(overrides={}){let scope=owner,actor={role:'client',ownerId:owner.actorId,clientId:owner.clientId},calls=0;const opts={runtime,enabled:true,identity:actor,getIdentity:()=>actor,getScope:()=>scope,getToken:async()=> 'token',repository:{history:async()=>[]},fetchImpl:async()=>{calls++;return response(grant(true,2));},...overrides};const remote=createFreeActivityOwnerRemote(opts);return {remote,opts,setScope:x=>scope=x,setActor:x=>actor=x,get calls(){return calls;}};}
test('new login for same owner cannot reuse a previously confirmed grant or sync factory',async()=>{
 const f=remoteFixture();await f.remote.refresh();assert.equal(f.remote.getAuthorization().allowed,true);const sync=f.remote.createSync();f.setScope({...owner,lease:{}});assert.equal(f.remote.getAuthorization(),null);await assert.rejects(f.remote.refresh(),/SCOPE/);await assert.rejects(f.remote.change(false),/SCOPE/);assert.throws(()=>f.remote.createSync(),/SCOPE/);await assert.rejects(sync.syncPage(),/OWNER_CHANGED/);assert.equal(f.calls,1);f.remote.destroy();
});
test('new login during grant retrieval cannot publish or return stale authorization',async()=>{
 let resolve;const f=remoteFixture({fetchImpl:()=>new Promise(r=>resolve=r)});const p=f.remote.refresh();await new Promise(r=>setImmediate(r));f.setScope({...owner,lease:{}});resolve(response(grant(true,2)));await assert.rejects(p,/STALE/);assert.equal(f.remote.getAuthorization(),null);f.remote.destroy();
});
test('observer retirement while publishing grant cannot return a successful authorization',async()=>{
 let f;f=remoteFixture({onGrant:g=>{if(g)f.remote.destroy();}});await assert.rejects(f.remote.refresh(),/STALE/);assert.equal(f.remote.getAuthorization(),null);assert.equal(f.calls,1);
});
test('throwing identity provider denies the adapter without exposing its exception',async()=>{
 let broken=false;const f=remoteFixture({getIdentity:()=>{if(broken)throw Error('private identity diagnostic');return {role:'client',ownerId:owner.actorId,clientId:owner.clientId};}});await f.remote.refresh();broken=true;assert.equal(f.remote.getAuthorization(),null);await assert.rejects(f.remote.refresh(),/^Error: M26_FREE_RPC_SCOPE$/);assert.equal(f.calls,1);f.remote.destroy();
});
test('legitimate token rotation preserving the opaque lease keeps the scoped grant',async()=>{
 const f=remoteFixture();await f.remote.refresh();f.setScope({...owner});assert.equal(f.remote.getAuthorization().allowed,true);await f.remote.refresh();assert.equal(f.calls,2);f.remote.destroy();
});

test('owner remote only offers native pages with an explicit adapter and current session lease',async()=>{
 const identity={role:'client',ownerId:owner.actorId,clientId:owner.clientId};let liveScope=owner,reads=0;
 const opts={runtime,enabled:true,identity,getIdentity:()=>identity,getScope:()=>liveScope,getToken:async()=> 'token',repository:{history:async()=>[]},fetchImpl:async()=>response(grant(true))};
 const old=createFreeActivityOwnerRemote(opts);assert.equal(old.nativeHistoryEnabled,false);old.destroy();
 const remote=createFreeActivityOwnerRemote({...opts,nativeHistory:{acquirePage:async()=>{reads++;return {text:JSON.stringify({schema:'iberfit.native-activity-page.v1',projectRef:ref,ownerId:owner.actorId,clientId:owner.clientId,entries:[],next:null}),isCurrent:()=>true};}}});
 assert.equal(remote.nativeHistoryEnabled,true);await remote.refresh();const sync=remote.createSync();assert.deepEqual(await sync.syncNativePage(),{confirmed:0,uploaded:0,retained:[],next:null});assert.equal(reads,1);liveScope={...owner,lease:{}};await assert.rejects(sync.syncNativePage(),/OWNER_CHANGED/);assert.equal(reads,1);sync.destroy();remote.destroy();
});

test('session lock uses UUID key then verifies actual expiry; malformed claim fails closed',()=>{
 const sql=readFileSync(new URL('../qa/sql/connected-live360-postgres-candidate.sql',import.meta.url),'utf8');
 assert.match(sql,/session_claim IS NULL OR session_claim !~/);
 assert.match(sql,/session_uuid:=session_claim::uuid/);
 assert.match(sql,/s\.id=session_uuid AND s\.user_id=actor FOR SHARE/);
 assert.doesNotMatch(sql,/s\.id::text/);
 assert.ok(sql.indexOf('s.user_id=actor FOR SHARE')<sql.indexOf('s.not_after>pg_catalog.clock_timestamp()'));
 assert.ok(sql.indexOf('s.not_after>pg_catalog.clock_timestamp()')<sql.indexOf("IF op='native-binding-authority'"));
});
test('SQL certification exercises denied roles, expired sessions, separate consent and post-rollback closure',()=>{
 const sql=readFileSync(new URL('../qa/sql/connected-live360-postgres-certification.sql',import.meta.url),'utf8');
 for(const label of ['service role cannot execute wrapper','anonymous cannot execute wrapper','JWT without session denied','malformed session denied','other user session denied','expired session denied','admin not a sports data principal','other owner denied same client','withdrawal rejects old commit','withdrawal preserves historical record','owner sync withdrawal does not change separate coach consent'])assert.ok(sql.includes(label),label);
 for(const file of ['../qa/connected-live360-postgres-local.py','../scripts/data-safety/connected_live360_history_isolated_pg17.sh']){
  const runner=readFileSync(new URL(file,import.meta.url),'utf8');
  assert.match(runner,/CL360_POST_TEST_CLOSURE_FAILED/);assert.match(runner,/count\(\*\)=0 FROM private\.cl360_grant_v1/);assert.match(runner,/NOT has_function_privilege\('authenticated','private\.cl360_gateway_v1\(text,jsonb\)','EXECUTE'\)/);
 }
});

test('hosted sports pilot runtime is explicitly opt-in, exact QA only, native features remain closed',()=>{
 const repo=fileURLToPath(new URL('../',import.meta.url));
 const dir=mkdtempSync(join(tmpdir(),'iberfit-cl360-runtime-'));
 try{
  mkdirSync(join(dir,'m26'));
  const env={...process.env,M26_BUILD_DIR:dir,M26_SUPABASE_URL:runtime.url,M26_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic_test',M26_PROJECT_REF:ref,M26_QA_ONLY:'true',M26_QA_CLIENT_A_FREE_HISTORY_PILOT:'false'};
  delete env.M26_CL360_HOSTED_HISTORY_PILOT;
  const run=(overrides={})=>spawnSync(process.execPath,['scripts/generate_rc74_4_runtime_config.mjs'],{cwd:repo,env:{...env,...overrides},encoding:'utf8'});
  const read=()=>JSON.parse(readFileSync(join(dir,'m26/runtime-config.js'),'utf8').match(/Object\.freeze\(([\s\S]+)\);/u)[1]);
  let result=run();assert.equal(result.status,0,result.stderr);let config=read();
  assert.equal(config.connectedLive360HostedPilot,false);assert.equal(config.connectedLive360HistoryQaCertified,false);
  result=run({M26_CL360_HOSTED_HISTORY_PILOT:'true'});assert.equal(result.status,0,result.stderr);config=read();
  assert.equal(config.connectedLive360HostedPilot,true);assert.equal(config.connectedLive360HistoryQaCertified,true);
  assert.equal(config.freeClientCompletedHistoryDemand,false);
  assert.equal(config.connectedLive360NativeHistoryQaCertified,false);assert.equal(config.connectedLive360NativeCaptureQaCertified,false);
  assert.notEqual(run({M26_CL360_HOSTED_HISTORY_PILOT:'TRUE'}).status,0);
  assert.notEqual(run({M26_CL360_HOSTED_HISTORY_PILOT:'true',M26_QA_ONLY:'false'}).status,0);
  assert.notEqual(run({M26_CL360_HOSTED_HISTORY_PILOT:'true',M26_PROJECT_REF:'pjhmrhejsoofmouedavw'}).status,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('hosted browser entry requires dual flags and exact QA identity before using synthetic application harness',()=>{
 const entry=readFileSync(new URL('../public/m26/app.js',import.meta.url),'utf8');
 const begin=entry.indexOf('const hostedSportsPilot='),end=entry.indexOf('const app=await bootstrapDeadline(',begin);
 assert.ok(begin>=0&&end>begin);
 const block=entry.slice(begin,end);
 for(const expected of ["runtime.connectedLive360HostedPilot===true","runtime.connectedLive360HistoryQaCertified===true","runtime.enabled===true","runtime.qaOnly===true","globalThis.location?.origin==='https://m26-canary.iberfit.cl'","runtime.projectRef==='gjztkdwfmunnzhtvxrsu'","runtime.url==='https://gjztkdwfmunnzhtvxrsu.supabase.co'"])assert.ok(block.includes(expected),expected);
 assert.ok(entry.includes('hostedSportsPilot?createM26Application({connectedLive360PilotHarness:true}):createM26Application()'));
 const app=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
 assert.match(app,/connectedLive360PilotHarness===true&&runtime\.qaOnly===true&&runtime\.canary===true/);
 assert.ok(app.includes('qa.rc74.client-a@iberfit.cl'));
 assert.ok(app.includes('qa.rc74.coach@iberfit.cl'));
});

test('exclusive QA owner uses canonical consent without legacy commit',async()=>{
 const s={...owner,clientId:'57f56a87-d04e-47d5-b1cc-8d4939d7c804'};
 const calls=[];const f=setup({getScope:()=>s,fetchImpl:async(url,opts)=>{calls.push({url,opts});return response({...grant(),clientId:s.clientId});}});
 assert.equal((await f.api.grant()).allowed,false);
 assert.equal(calls[0].url,runtime.url+'/rest/v1/rpc/iberfit_wear_consent_read_v1');
 await assert.rejects(f.api.commit({clientId:s.clientId,items:[]}),/DENIED/);
 assert.equal(calls.length,1);
});
