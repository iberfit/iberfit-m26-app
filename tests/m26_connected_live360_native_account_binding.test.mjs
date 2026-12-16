import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createNativeBindingIssuer} from '../qa/native-binding/issuer.mjs';
import {createNativeBindingAuthorityRpc} from '../qa/native-binding/authorized-rpc.mjs';
const ref='gjztkdwfmunnzhtvxrsu', owner='00000000-0000-4000-8000-000000000001',client='00000000-0000-4000-8000-000000000010',session='00000000-0000-4000-8000-000000000021',challenge='a'.repeat(64), token='synthetic-token';
const request={clientId:client,challenge};
const receipt={schema:'iberfit.native-binding-authority.v1',projectRef:ref,ownerId:owner,clientId:client,sessionId:session,challenge};
const key=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
const make=(a=async()=>receipt,more={})=>createNativeBindingIssuer({authorize:a,signingKey:key.privateKey,cryptoImpl:webcrypto,clock:()=>1700000000000,enabled:true,...more});
test('native proof signed by authority with 60-second expiry',async()=>{const p=await make()({token,request});assert.equal(p.message,`IBERFIT_NATIVE_BINDING_V1|${ref}|${owner}|${client}|${session}|${challenge}|1700000000000|1700000060000`);assert.equal(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key.publicKey,Buffer.from(p.signature,'hex'),Buffer.from(p.message)),true);assert.equal(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key.publicKey,Buffer.from(p.signature,'hex'),Buffer.from(p.message.replace(owner,client))),false);});
test('disabled by default and no public signing key',()=>{assert.throws(()=>make(undefined,{enabled:false}));assert.throws(()=>make(undefined,{signingKey:key.publicKey}));});
test('request cannot supply owner, session or invalid challenge',async()=>{for(const r of [{...request,ownerId:owner},{...request,sessionId:session},{...request,challenge:'a'},{...request,clientId:'00000000-0000-4000-8000-000000000027'}])await assert.rejects(make()({token,request:r}));});
test('server identity must match challenge and client; not laboratory scope',async()=>{for(const change of [{clientId:owner},{challenge:'b'.repeat(64)},{ownerId:'00000000-0000-4000-8000-000000000026'},{projectRef:'pjhmrhejsoofmouedavw'},{sessionId:null},{role:'coach'}])await assert.rejects(make(async()=>({...receipt,...change}))({token,request}));});
test('authorization failure and cancellation cannot sign',async()=>{await assert.rejects(make(async()=>{throw Error('denied');})({token,request}));const c=new AbortController();await assert.rejects(make(async()=>{c.abort();return receipt;})({token,request,signal:c.signal}));});
test('authority pins QA RPC and caller bearer',async()=>{let sent;const rpc=createNativeBindingAuthorityRpc({publishableKey:'sb_publishable_synthetic',fetchImpl:async(url,o)=>{sent={url,o};return {ok:true,json:async()=>receipt};}});assert.deepEqual(await rpc({token,request}),receipt);assert.equal(sent.url,`https://${ref}.supabase.co/rest/v1/rpc/iberfit_free_activity_v1`);assert.equal(sent.o.headers.authorization,`Bearer ${token}`);assert.deepEqual(JSON.parse(sent.o.body),{p_operation:'native-binding-authority',p_request:request});assert.equal(sent.o.redirect,'error');});
test('no service-role key or proof after rejected RPC',async()=>{assert.throws(()=>createNativeBindingAuthorityRpc({publishableKey:'sb_secret_synthetic'}));const rpc=createNativeBindingAuthorityRpc({publishableKey:'sb_publishable_synthetic',fetchImpl:async()=>({ok:false})});await assert.rejects(make(rpc)({token,request}));});
test('SQL derives identity after active session and retains closed grants',()=>{const sql=readFileSync('qa/sql/connected-live360-postgres-candidate.sql','utf8');assert.ok(sql.indexOf('FROM auth.sessions s')<sql.indexOf("IF op='native-binding-authority'"));assert.match(sql,/IF role_name<>'client' OR NOT private\.cl360_exact_v1\(r,ARRAY\['clientId','challenge'\]\)/);assert.match(sql,/'ownerId',owner_id_v,'clientId',c,'sessionId',auth\.jwt\(\)->>'session_id'/);assert.match(sql,/REVOKE ALL ON FUNCTION public\.iberfit_free_activity_v1\(text,jsonb\) FROM PUBLIC,anon,authenticated,service_role/);});
import {createFreeActivityNativeBinding} from '../src/m26/activities/free-activity-native-binding.js';
const runtime={enabled:true,canary:true,qaOnly:true,host:'m26-canary.iberfit.cl',projectRef:ref};
function browserFixture(overrides={}){let scope={role:'client',actorId:owner,clientId:client,lease:{}},notify,accepted=0,retired=0;const getScope=()=>scope;const bridge={challenge:async()=>challenge,accept:async proof=>{assert.deepEqual(Object.keys(proof),['message','signature']);accepted++;return {bound:true};},retire:()=>{retired++;}};const bind=createFreeActivityNativeBinding({runtime,enabled:true,getScope,subscribeScope:f=>{notify=f;return()=>{notify=null;};},bridge,issueProof:r=>make()({token,request:r}),...overrides});return {bind,change:s=>{scope=s;notify?.();},getScope,get accepted(){return accepted;},get retired(){return retired;}};}
test('browser hands only the signed receipt to native and retires on identity change',async()=>{const f=browserFixture();assert.equal(await f.bind.bind(),true);assert.equal(f.accepted,1);f.change({...f.getScope(),lease:{}});assert.equal(f.retired,1);f.bind.destroy();});
test('stale issuance after logout never reaches native',async()=>{let release;const f=browserFixture({issueProof:()=>new Promise(r=>{release=r;})});const pending=f.bind.bind();await Promise.resolve();f.change(null);await assert.rejects(pending);release(await make()({token,request}));await Promise.resolve();assert.equal(f.accepted,0);f.bind.destroy();});
test('native proof belonging to a different owner is not relayed',async()=>{const f=browserFixture({issueProof:r=>make(async()=>({...receipt,ownerId:client}))({token,request:r})});await assert.rejects(f.bind.bind());assert.equal(f.accepted,0);f.bind.destroy();});
test('unresponsive native bridge is retired on deadline',async()=>{const f=browserFixture({bridge:{challenge:()=>new Promise(()=>{}),accept:async()=>({bound:true}),retire(){}},timeoutMs:10});await assert.rejects(f.bind.bind());f.bind.destroy();});
test('browser refuses production flags and array-coerced identifiers',async()=>{assert.throws(()=>browserFixture({runtime:{...runtime,qaOnly:false}}));await assert.rejects(make()({token,request:{...request,clientId:[client]}}));});

test('native service storage separates receipt renewal from terminal session retirement',()=>{
 const path='native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone/';
 const session=readFileSync(path+'Connected360AccountAthleticSession.kt','utf8');
 const store=readFileSync(path+'Connected360AccountAthleticStore.kt','utf8');
 const journal=readFileSync(path+'Connected360AccountAthleticJournal.kt','utf8');
 assert.match(session,/enum class Access \{ READY, PROOF_REQUIRED, RETIRED \}/);
 assert.match(session,/next\.sessionId != scope\.sessionId/);
 assert.match(session,/receipt\.compareAndSet\(old,next\)/);
 assert.match(session,/Connected360AccountAthleticJournal\(binding,r,keys,storage\) \{ current\(r\) \}/);
 assert.match(journal,/binding\.cipher\(lease,keys,authority\)/);
 assert.match(journal,/synchronized\(diskLane\) \{guard\(\);val result=repo\.checkpoint/);
 assert.match(store,/applicationContext\.noBackupFilesDir/);
 const layout=readFileSync(path+'Connected360PrivateActivityFiles.kt','utf8');
 assert.match(layout,/athletic-\(account\|offline\|archive\)-v1-\[0-9a-f\]\{64\}/);
 assert.match(store,/require\(name==lease.namespace\)/);
 assert.match(store,/Connected360PrivateActivityFiles.listAfter/);
 assert.match(store,/CL360_PRIVATE_UNCONFIRMED/);
 assert.match(store,/AtomicFile\(base\)/);
 assert.match(store,/Connected360FreeActivityAndroidKeys/);
 assert.match(store,/atomic\.failWrite\(out\)/);
 assert.doesNotMatch(store,/athletic-qa-v1\.enc|SharedPreferences|HttpURLConnection|startForegroundService/);
 const debug=readFileSync('native/android-host/phone-app/src/debug/AndroidManifest.xml','utf8');
 assert.doesNotMatch(debug,/Connected360AccountAthletic(?:Store|Session)/);
});

test('capture controller remains unregistered and account scoped',()=>{
 const path='native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone/';
 const controller=readFileSync(path+'Connected360AccountAthleticController.kt','utf8');
 assert.match(controller,/session\.checkpoint\(record\)/);
 assert.match(controller,/session\.captureReceipt\(\) === authority/);
 assert.match(controller,/observed !== current && core != null/);
 assert.match(controller,/if \(refresh\(\) != Status.RUNNING\) return false/);
 assert.match(controller,/session\.read\(\)\.current/);
 assert.doesNotMatch(controller,/Connected360AthleticQaStore|startForegroundService|HttpURLConnection|SharedPreferences/);
 const manifest=readFileSync('native/android-host/phone-app/src/debug/AndroidManifest.xml','utf8');
 const lab=readFileSync(path+'Connected360AthleticQaService.kt','utf8');
 assert.doesNotMatch(manifest,/Connected360AccountAthleticController/);
 assert.doesNotMatch(lab,/Connected360AccountAthleticController/);
});

test('overlapping renewal is explicit and preserves the original deadline until signed replacement',()=>{
 const path='native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone/';
 const binding=readFileSync(path+'Connected360NativeAccountBinding.kt','utf8');
 const controller=readFileSync(path+'Connected360AccountAthleticController.kt','utf8');
 assert.match(binding,/private const val TTL = 60_000L/);
 assert.match(binding,/fun beginRenewal\(previous:Lease\):String/);
 assert.match(binding,/pending=Pending\(it,n,previous\)/);
 assert.match(binding,/check\(challenge.previous === previous\)/);
 assert.match(binding,/session==previous.sessionId/);
 assert.match(binding,/require\(end in previous.fromElapsed until previous.untilElapsed\)/);
 assert.match(controller,/@Synchronized fun completeRenewal/);
 assert.match(controller,/session\.completeContinuousRenewal\(previous,message,signature\)/);
 assert.match(controller,/observed=next/);
 assert.match(controller,/observed !== current && core != null/);
 assert.doesNotMatch(controller,/startForegroundService|HttpURLConnection|SharedPreferences/);
});

test('offline candidate is separate and unregistered; ordinary account proof remains 60 seconds',()=>{
 const path='native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone/';
 const offline=readFileSync(path+'Connected360OfflineCapture.kt','utf8');
 const cipher=readFileSync(path+'Connected360FreeActivityNativeCipher.kt','utf8');
 const binding=readFileSync(path+'Connected360NativeAccountBinding.kt','utf8');
 const manifest=readFileSync('native/android-host/phone-app/src/debug/AndroidManifest.xml','utf8');
 assert.match(binding,/private const val TTL = 60_000L/);
 assert.match(offline,/IBERFIT_OFFLINE_CAPTURE_V1/);
 assert.match(offline,/MAX_DURATION_MS = 6 \* 60 \* 60 \* 1000L/);
 assert.match(offline,/binding\.verifyOfflineCaptureSignature\(receipt,message,signature\)/);
 assert.match(offline,/if\(record==last\)/);
 assert.match(cipher,/IBERFIT\|offline-capture\|v1/);
 assert.doesNotMatch(offline,/fun read\(|\.open\(|HttpURLConnection|startForegroundService/);
 assert.doesNotMatch(manifest,/Connected360OfflineCapture/);
});

test('offline recovery is local, retains source and requires a current receipt',()=>{
 const path='native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone/';
 const recovery=readFileSync(path+'Connected360OfflineCaptureRecovery.kt','utf8');
 const capture=readFileSync(path+'Connected360OfflineCapture.kt','utf8');
 const journal=readFileSync(path+'Connected360AccountAthleticJournal.kt','utf8');
 assert.match(recovery,/!binding\.isCurrent\(lease\)/);
 assert.match(recovery,/Connected360OfflineCaptureDisk\.namespace\(lease, workoutId\)/);
 assert.match(recovery,/synchronized\(Connected360OfflineCaptureDisk\.lane\)/);
 assert.match(capture,/synchronized\(Connected360OfflineCaptureDisk\.lane\)/);
 assert.match(recovery,/journal\.reconcileFinished\(record\)/);
 assert.match(recovery,/INCOMPLETE_RETAINED/);
 assert.match(journal,/fun reconcileFinished[\s\S]*synchronized\(diskLane\)/);
 assert.match(journal,/repo\.read\(\)\.history\.singleOrNull \{ it\.id==record\.id \}==record/);
 assert.doesNotMatch(recovery,/\.delete\(|\.replace\(|HttpURLConnection|startForegroundService/);
 assert.doesNotMatch(readFileSync('native/android-host/phone-app/src/debug/AndroidManifest.xml','utf8'),/Connected360OfflineCaptureRecovery/);
});

test('rebind retires prior scope even if scope subscription missed the change',async()=>{
 let scope={role:'client',actorId:owner,clientId:client,lease:{}},retired=0;
 const b=createFreeActivityNativeBinding({runtime,enabled:true,getScope:()=>scope,subscribeScope:()=>()=>{},bridge:{challenge:()=>challenge,accept:()=>({bound:true}),retire(){retired++;}},issueProof:r=>make()({token,request:r})});
 await b.bind();scope={...scope,lease:{}};await b.bind();assert.equal(retired,1);b.destroy();assert.equal(retired,2);
});
