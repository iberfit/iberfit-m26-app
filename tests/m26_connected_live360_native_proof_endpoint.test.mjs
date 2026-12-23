import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createNativeBindingHandler,loadNativeBindingKey} from '../supabase/functions/iberfit-native-binding-v1/handler.mjs';
import {createNativeProofTransport} from '../src/m26/activities/free-activity-native-proof-transport.js';
import {createFreeActivityNativeBinding} from '../src/m26/activities/free-activity-native-binding.js';
const ref='gjztkdwfmunnzhtvxrsu', url=`https://${ref}.supabase.co`,origin='https://m26-canary.iberfit.cl',endpoint=`${url}/functions/v1/iberfit-native-binding-v1`,key='sb_publishable_synthetic',token='synthetic.header.signature',owner='00000000-0000-4000-8000-000000000001',clientId='00000000-0000-4000-8000-000000000010',sessionId='00000000-0000-4000-8000-000000000021',challenge='a'.repeat(64),body={clientId,challenge};
const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const spki=await webcrypto.subtle.exportKey('spki',keys.publicKey),pkcs8=await webcrypto.subtle.exportKey('pkcs8',keys.privateKey);
const pin=Buffer.from(await webcrypto.subtle.digest('SHA-256',spki)).toString('hex');
const keyConfig={privatePkcs8:Buffer.from(pkcs8).toString('base64'),publicSpki:Buffer.from(spki).toString('base64'),publicSha256:pin,cryptoImpl:webcrypto};
const signingKey=await loadNativeBindingKey(keyConfig);
const receipt={schema:'iberfit.native-binding-authority.v1',projectRef:ref,ownerId:owner,clientId,sessionId,challenge};
const accept=async (target,o)=>{assert.equal(target,`${url}/rest/v1/rpc/iberfit_native_binding_authority_v1`);assert.equal(o.headers.authorization,`Bearer ${token}`);assert.equal(o.headers.apikey,key);assert.deepEqual(JSON.parse(o.body),{p_request:body});return Response.json(receipt);};
const handler=(extra={})=>createNativeBindingHandler({enabled:true,supabaseUrl:url,publishableKey:key,signingKey,cryptoImpl:webcrypto,clock:()=>1700000000000,fetchImpl:accept,...extra});
const req=(extra={})=>new Request(endpoint,{method:'POST',headers:{origin,authorization:`Bearer ${token}`,apikey:key,'content-type':'application/json'},body:JSON.stringify(body),...extra});
const validHeaders={origin,authorization:`Bearer ${token}`,apikey:key,'content-type':'application/json'};
const runtime={enabled:true,canary:true,qaOnly:true,host:'m26-canary.iberfit.cl',projectRef:ref};
test('approved P-256 pin loads a nonextractable dedicated private key; wrong pin and wrong key fail',async()=>{assert.equal(signingKey.extractable,false);await assert.rejects(loadNativeBindingKey({...keyConfig,publicSha256:'0'.repeat(64)}));const other=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);await assert.rejects(loadNativeBindingKey({...keyConfig,privatePkcs8:Buffer.from(await webcrypto.subtle.exportKey('pkcs8',other.privateKey)).toString('base64')}));});
test('actual Fetch HTTP handler signs only after canonical RPC and returns no-store',async()=>{const r=await handler()(req());assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('access-control-allow-origin'),origin);const p=await r.json();assert.deepEqual(Object.keys(p),['message','signature']);assert.equal(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,Buffer.from(p.signature,'hex'),Buffer.from(p.message)),true);});
test('closed by default or on wrong project, even with valid configuration',async()=>{for(const extra of [{enabled:false},{supabaseUrl:'https://pjhmrhejsoofmouedavw.supabase.co'},{supabaseUrl:url+'/'}])assert.equal((await handler(extra)(req())).status,503);});
test('CORS denies arbitrary, opaque, suffix and absent origins; preflight exact',async()=>{const h=handler();for(const o of ['https://m26-canary.iberfit.cl.evil.test','null','https://app.iberfit.cl',undefined]){const headers={...validHeaders};if(o===undefined)delete headers.origin;else headers.origin=o;const r=await h(req({headers}));assert.equal(r.status,403);assert.equal(r.headers.get('access-control-allow-origin'),null);}const r=await h(new Request(endpoint,{method:'OPTIONS',headers:{origin,'access-control-request-method':'POST'}}));assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),origin);});
test('rejects missing bearer, wrong API key, methods, content-type before upstream',async()=>{let called=0;const h=handler({fetchImpl:()=>{called++;throw Error('not reached');}});for(const [headers,status] of [[{...validHeaders,authorization:'Bearer invalid'},401],[{...validHeaders,apikey:'sb_secret_synthetic'},403],[{...validHeaders,'content-type':'text/plain'},415]])assert.equal((await h(req({headers}))).status,status);assert.equal((await h(new Request(endpoint,{headers:validHeaders}))).status,405);assert.equal(called,0);});
test('rejects oversized stream, malformed JSON and injected identity without RPC',async()=>{let called=0;const h=handler({fetchImpl:()=>{called++;throw Error('not reached');}});for(const data of ['x'.repeat(1025),'{',JSON.stringify({...body,ownerId:owner}),JSON.stringify({...body,sessionId})])assert.equal((await h(req({body:data}))).status,403);assert.equal(called,0);});
test('RPC denial or a forged authority response never discloses upstream details',async()=>{for(const upstream of [()=>new Response('internal detail',{status:401}),()=>Response.json({...receipt,clientId:owner}),()=>{throw Error('internal detail');}]){const r=await handler({fetchImpl:upstream})(req());assert.equal(r.status,403);assert.deepEqual(await r.json(),{code:'CL360_BINDING_DENIED'});}});
test('deadline does not free a still-running worker slot; late response cannot sign',async()=>{let releases=[];const h=handler({timeoutMs:15,fetchImpl:()=>new Promise(r=>releases.push(r))});const pending=Array.from({length:4},()=>h(req()));await new Promise(r=>setTimeout(r,5));assert.equal(releases.length,4);assert.equal((await h(req())).status,429);for(const r of await Promise.all(pending))assert.equal(r.status,503);assert.equal((await h(req())).status,429);for(const r of releases)r(Response.json(receipt));await new Promise(r=>setImmediate(r));});
test('browser transport uses exact endpoint; passes only proof to native coordinator',async()=>{const lease={},scope={role:'client',actorId:owner,clientId,lease},session={...scope,accessToken:token};let signed,retired=0;const h=handler();const issueProof=createNativeProofTransport({runtime,enabled:true,publishableKey:key,getSession:()=>session,fetchImpl:async(target,o)=>{assert.equal(target,endpoint);assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');return h(new Request(target,{...o,headers:{...o.headers,origin}}));}});const binding=createFreeActivityNativeBinding({runtime,enabled:true,getScope:()=>scope,subscribeScope:()=>()=>{},bridge:{challenge:()=>challenge,accept:async p=>{signed=p;assert.equal(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,Buffer.from(p.signature,'hex'),Buffer.from(p.message)),true);return {bound:true};},retire(){retired++;}},issueProof});assert.equal(await binding.bind(),true);assert.deepEqual(Object.keys(signed),['message','signature']);assert.ok(!JSON.stringify(signed).includes(token));binding.destroy();assert.equal(retired,1);});
test('browser cancels response after session renewal or logout',async()=>{for(const change of [s=>({...s,accessToken:'another.header.signature'}),()=>null]){let s={role:'client',actorId:owner,clientId,lease:{},accessToken:token};const transport=createNativeProofTransport({runtime,enabled:true,publishableKey:key,getSession:()=>s,fetchImpl:async()=>{s=change(s);return Response.json({message:'x',signature:'a'.repeat(128)});}});await assert.rejects(transport(body));}});
test('browser refuses production, disabled or malformed requests without network',async()=>{const s={role:'client',actorId:owner,clientId,lease:{},accessToken:token};const config={runtime,enabled:true,publishableKey:key,getSession:()=>s,fetchImpl:()=>{assert.fail('network');}};assert.throws(()=>createNativeProofTransport({...config,enabled:false}));assert.throws(()=>createNativeProofTransport({...config,runtime:{...runtime,host:'app.iberfit.cl'}}));await assert.rejects(createNativeProofTransport(config)({...body,ownerId:owner}));});
test('deployed candidate imports exact shared signing implementation and gateway verification remains on',()=>{const index=readFileSync('supabase/functions/iberfit-native-binding-v1/index.ts','utf8');assert.match(index,/createConfiguredNativeBindingHandler/);assert.match(readFileSync('supabase/functions/iberfit-native-binding-v1/handler.mjs','utf8'),/getEnv\('IBERFIT_CL360_BINDING_ENABLED'\)!=='true'/);assert.match(index,/Deno\.serve\(handler\)/);assert.match(readFileSync('supabase/config.toml','utf8'),/\[functions\.iberfit-native-binding-v1\]\s+verify_jwt = true/);assert.match(readFileSync('qa/sql/connected-live360-postgres-candidate.sql','utf8'),/REVOKE ALL ON FUNCTION public\.iberfit_free_activity_v1\(text,jsonb\) FROM PUBLIC,anon,authenticated,service_role/);});

import {createNativeProofBridge} from '../src/m26/activities/free-activity-native-proof-bridge.js';
const bridgeSchema='iberfit.native-binding.bridge.qa.v1';
function bridgeHarness(timeoutMs=50){const sent=[];const port={onmessage:null,postMessage(raw){sent.push(JSON.parse(raw));}};const bridge=createNativeProofBridge({enabled:true,runtime,port,cryptoImpl:webcrypto,timeoutMs});const reply=(fields,id=sent.at(-1).id)=>port.onmessage?.({data:JSON.stringify({schema:bridgeSchema,id,...fields})});return {sent,port,bridge,reply};}
test('explicit bridge correlates both messages and ignores stale acknowledgements',async()=>{const {bridge,sent,reply}=bridgeHarness();const pending=bridge.challenge();reply({challenge},'stale-id');reply({challenge});assert.equal(await pending,challenge);const p=bridge.accept({message:'test',signature:'a'.repeat(128)});reply({bound:true},sent[0].id);reply({bound:true});assert.deepEqual(await p,{bound:true});assert.deepEqual(Object.keys(sent[1]).sort(),['action','id','message','schema','signature']);bridge.destroy();});
test('bridge retirement cancels a pending exchange and ignores old replies',async()=>{const {bridge,sent,reply}=bridgeHarness();const p=bridge.challenge();const first=sent[0].id;bridge.retire();await assert.rejects(p);reply({challenge},first);assert.throws(()=>bridge.accept({message:'test',signature:'a'.repeat(128)}));const next=bridge.challenge();reply({challenge},first);reply({challenge});assert.equal(await next,challenge);bridge.destroy();});
test('bridge times out without a native reply; missing runtime is fail closed',async()=>{const {bridge,sent}=bridgeHarness(5);await assert.rejects(bridge.challenge());assert.equal(sent.at(-1).action,'retire');bridge.destroy();assert.throws(()=>createNativeProofBridge({enabled:true,runtime:{...runtime,qaOnly:false},port:{postMessage(){}}}));});
test('native ingress shares pinned code across variants, explicit production opt-in and lifecycle retirement',()=>{const root='native/android-host/phone-app/';const p='java/cl/iberfit/m26/phone/Connected360NativeBindingQaChannel.kt';const d=readFileSync(root+'src/debug/'+p,'utf8'),a=readFileSync(root+'src/main/java/cl/iberfit/m26/phone/Connected360SecureWebViewActivity.kt','utf8'),g=readFileSync(root+'build.gradle.kts','utf8');assert.match(d,/pinnedKey\(/);assert.match(d,/if \(v != null\)/);assert.match(d,/require\(v.hasCurrent\(\)\)/);assert.match(d,/authority\?\.retire\(\)/);assert.doesNotMatch(d,/startForegroundService|\.cipher\(|AccountAthleticJournal/);assert.match(d,/IBERFITLegacySportAdmission\.productionEnabled/);assert.match(d,/IBERFIT_CONNECTED360_NATIVE_BINDING/);assert.match(d,/if \(production && captureOnly\) null/);assert.match(a,/if \(production && IBERFITLegacySportAdmission\.productionEnabled\(this\)\)/);assert.match(a,/if \(!production\) \{\s*nativeBindingQa =/);assert.match(a,/onWindowFocusChanged[\s\S]*?if \(!hasFocus\)[\s\S]*?hasOwnApprovalDialog\(\) != true\) nativeBindingQa\?\.retire\(\)[\s\S]*?nativeCaptureQa\?\.retire/);assert.match(g,/getByName\("debug"\)[\s\S]*?IBERFIT_CL360_BINDING_SPKI/);});

// Transport checks are independent of the coordinator and do not trust the caller's mutable request.
test('transport rejects invalid actor and scalar lease before sending credentials',async()=>{
 for(const change of [{actorId:null},{actorId:[owner]},{lease:'scalar'}]){
  const session={role:'client',actorId:owner,clientId,lease:{},accessToken:token,...change};
  const t=createNativeProofTransport({runtime,enabled:true,publishableKey:key,getSession:()=>session,fetchImpl:()=>assert.fail('unexpected network')});
  await assert.rejects(t(body));
 }
});
test('transport refuses a mismatched proof even outside the binding coordinator',async()=>{
 const session={role:'client',actorId:owner,clientId,lease:{},accessToken:token};
 const proof=await (await handler()(req())).json();
 for(const message of [proof.message.replace(owner,clientId),proof.message.replace(challenge,'b'.repeat(64)),proof.message.replace(ref,'pjhmrhejsoofmouedavw')]){
  const t=createNativeProofTransport({runtime,enabled:true,publishableKey:key,getSession:()=>session,fetchImpl:()=>Response.json({...proof,message})});
  await assert.rejects(t(body));
 }
});
test('transport correlates the original immutable snapshot after caller mutation',async()=>{
 const session={role:'client',actorId:owner,clientId,lease:{},accessToken:token};
 const proof=await (await handler()(req())).json();const mutable={...body};
 const t=createNativeProofTransport({runtime,enabled:true,publishableKey:key,getSession:()=>session,fetchImpl:(_url,o)=>{
  assert.deepEqual(JSON.parse(o.body),body);mutable.clientId=owner;mutable.challenge='b'.repeat(64);return Response.json(proof);
 }});
 assert.deepEqual(await t(mutable),proof);
});

function historyBridge({enabled=true}={}){
 const sent=[];let time=100,visible=true,visibilityObserver=()=>{};const port={onmessage:null,postMessage(raw){sent.push(JSON.parse(raw));}};
 const bridge=createNativeProofBridge({enabled:true,runtime,port,cryptoImpl:webcrypto,timeoutMs:100,historyEnabled:enabled,isVisible:()=>visible,subscribeVisibility:f=>{visibilityObserver=f;return()=>{visibilityObserver=()=>{};};},monotonic:()=>time});
 const reply=(fields,id=sent.at(-1).id)=>port.onmessage?.({data:JSON.stringify({schema:bridgeSchema,id,...fields})});
 async function bind(){const c=bridge.challenge();reply({challenge});await c;const a=bridge.accept({message:'test',signature:'a'.repeat(128)});reply({bound:true});await a;}
 return {bridge,sent,reply,bind,clock:n=>time=n,visible:v=>{visible=v;visibilityObserver();}};
}
test('history bridge defaults closed and requires a bound proof',async()=>{for(const enabled of [false,true]){const h=historyBridge({enabled});await assert.rejects(h.bridge.acquirePage());await h.bind();if(!enabled)await assert.rejects(h.bridge.acquirePage());h.bridge.destroy();}});
test('history reads only a bounded cursor and rejects stale correlated replies',async()=>{const h=historyBridge();await h.bind();for(const request of [{limit:11},{after:'../other'},{limit:'1'}])await assert.rejects(h.bridge.acquirePage(request));const p=h.bridge.acquirePage({limit:2});assert.deepEqual(Object.keys(h.sent.at(-1)).sort(),['action','after','id','limit','schema']);h.reply({page:'stale',remainingMs:5000},'wrong-id');h.reply({page:'valid',remainingMs:5000});const l=await p;assert.equal(l.text,'valid');assert.equal(l.isCurrent(),true);h.bridge.retire();assert.equal(l.isCurrent(),false);h.bridge.destroy();});
test('history lease conservatively subtracts request latency and rejects clock rollback',async()=>{const h=historyBridge();await h.bind();const p=h.bridge.acquirePage();h.clock(150);h.reply({page:'{}',remainingMs:100});const l=await p;assert.equal(l.isCurrent(),true);h.clock(200);assert.equal(l.isCurrent(),false);h.clock(160);assert.equal(l.isCurrent(),false);const q=h.bridge.acquirePage();h.clock(159);h.reply({page:'{}',remainingMs:100});await assert.rejects(q);h.bridge.destroy();});
test('history read abort retires binding and a late page cannot revive it',async()=>{const h=historyBridge();await h.bind();const c=new AbortController();const p=h.bridge.acquirePage({},{signal:c.signal});const id=h.sent.at(-1).id;c.abort();await assert.rejects(p);h.reply({page:'{}',remainingMs:100},id);await assert.rejects(h.bridge.acquirePage());h.bridge.destroy();});
test('loss of visibility and renewal invalidate delivered history leases',async()=>{const h=historyBridge();await h.bind();let p=h.bridge.acquirePage();h.reply({page:'{}',remainingMs:5000});let l=await p;h.visible(false);assert.equal(l.isCurrent(),false);h.visible(true);assert.equal(l.isCurrent(),false);await assert.rejects(h.bridge.acquirePage());await h.bind();p=h.bridge.acquirePage();h.reply({page:'{}',remainingMs:5000});l=await p;await h.bind();assert.equal(l.isCurrent(),false);h.bridge.destroy();});
test('history malformed remaining time and oversized payload fail closed',async()=>{for(const fields of [{page:'{}',remainingMs:60001},{page:'x'.repeat(24001),remainingMs:1}]){const h=historyBridge();await h.bind();const p=h.bridge.acquirePage();h.reply(fields);await assert.rejects(p);h.bridge.destroy();}});
test('native history worker is explicitly armed and fenced by exact proof in both variants',()=>{const root='native/android-host/phone-app/src/',name='java/cl/iberfit/m26/phone/Connected360NativeBindingQaChannel.kt',d=readFileSync(root+'debug/'+name,'utf8');assert.match(d,/historyArmed = false/);assert.match(d,/v\.historyLease\(\)/);assert.match(d,/worker\.execute/);assert.match(d,/history\.recoverAndExportPage\(after,limit\)/);assert.match(d,/if \(!historyArmed \|\| !binding\.isCurrent\(lease\)\) return@post/);assert.match(d,/historyArmed = !captureOnly && registered && allowed\(\) && !historyBusy/);});

test('owner history adapter binds on demand with real signed proof, reuses it across pages and retires on logout',async()=>{
 let scope={role:'client',actorId:owner,clientId,lease:{}},observe=()=>{},issued=0,reads=0;
 const p={onmessage:null,postMessage(raw){const m=JSON.parse(raw);if(m.action==='retire')return;queueMicrotask(async()=>{let fields;if(m.action==='challenge')fields={challenge};else if(m.action==='accept'){assert.equal(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,Buffer.from(m.signature,'hex'),Buffer.from(m.message)),true);fields={bound:true};}else{reads++;fields={page:'{}',remainingMs:30000};}p.onmessage?.({data:JSON.stringify({schema:bridgeSchema,id:m.id,...fields})});});}};
 const bridge=createNativeProofBridge({enabled:true,runtime,port:p,cryptoImpl:webcrypto,historyEnabled:true,isVisible:()=>true,subscribeVisibility:()=>()=>{}});
 const binding=createFreeActivityNativeBinding({runtime,enabled:true,historyEnabled:true,bridge,getScope:()=>scope,subscribeScope:f=>{observe=f;return()=>{};},issueProof:async()=>{issued++;return (await handler()(req())).json();}});
 const first=await binding.acquirePage({limit:1});assert.equal(first.isCurrent(),true);const second=await binding.acquirePage({limit:1});assert.equal(second.isCurrent(),true);assert.equal(first.isCurrent(),false);assert.equal(issued,1);assert.equal(reads,2);scope=null;observe();assert.equal(second.isCurrent(),false);await assert.rejects(binding.acquirePage({}));binding.destroy();bridge.destroy();
});
test('owner history adapter refuses unconfigured reader and retires in-flight page on account change',async()=>{
 const s={role:'client',actorId:owner,clientId,lease:{}};let scope=s,observe=()=>{},release,entered;const ready=new Promise(r=>entered=r);const bridge={challenge:()=>challenge,accept:()=>({bound:true}),retire(){},acquirePage:()=>{entered();return new Promise(r=>release=r);}};
 const config={runtime,enabled:true,bridge,getScope:()=>scope,subscribeScope:f=>{observe=f;return()=>{};},issueProof:async()=>(await handler()(req())).json()};
 const disabled=createFreeActivityNativeBinding(config);await assert.rejects(disabled.acquirePage({}));disabled.destroy();const b=createFreeActivityNativeBinding({...config,historyEnabled:true});const pending=b.acquirePage({});await ready;scope={...s,lease:{}};observe();release({text:'{}',isCurrent:()=>true});await assert.rejects(pending);b.destroy();
});

test('canonical identity RPC never falls back to the former broad gateway after denial',async()=>{let calls=0;const h=handler({fetchImpl:async(target,o)=>{calls++;assert.equal(target,`${url}/rest/v1/rpc/iberfit_native_binding_authority_v1`);assert.deepEqual(JSON.parse(o.body),{p_request:body});return new Response('{}',{status:403});}});assert.equal((await h(req())).status,403);assert.equal(calls,1);});

test('explicit production identity uses production RPC, signed proof and dedicated secrets; legacy capture retired',async()=>{
 const {createConfiguredNativeBindingHandler}=await import('../supabase/functions/iberfit-native-binding-v1/handler.mjs');
 const prodRef='pjhmrhejsoofmouedavw',prodUrl='https://'+prodRef+'.supabase.co',prodOrigin='https://app.iberfit.cl';
 const prodRuntime={enabled:true,wearProductionIdentityEnabled:true,environment:'PRODUCTION',canary:false,qaOnly:false,host:'app.iberfit.cl',projectRef:prodRef,url:prodUrl};
 const config={SUPABASE_URL:prodUrl,IBERFIT_CL360_BINDING_ENABLED:'true',IBERFIT_CL360_BINDING_PKCS8:keyConfig.privatePkcs8,IBERFIT_CL360_BINDING_SPKI:keyConfig.publicSpki,IBERFIT_CL360_BINDING_PIN_SHA256:pin,IBERFIT_CL360_BINDING_PUBLISHABLE_KEY:key};
 let rpcCalls=0;
 const opts={getEnv:k=>config[k],projectRef:prodRef,cryptoImpl:webcrypto,legacyOfflineCaptureAllowed:true,clock:()=>1700000000000,
  fetchImpl:async(target,o)=>{rpcCalls++;assert.equal(target,prodUrl+'/rest/v1/rpc/iberfit_native_binding_authority_v1');assert.equal(o.headers.authorization,'Bearer '+token);return Response.json({...receipt,projectRef:prodRef})}};
 const prodReq=(payload=body,o=prodOrigin)=>new Request(prodUrl+'/functions/v1/iberfit-native-binding-v1',{method:'POST',headers:{...validHeaders,origin:o},body:JSON.stringify(payload)});
 assert.equal((await (await createConfiguredNativeBindingHandler(opts))(prodReq())).status,503);
 assert.equal(rpcCalls,0);
 Object.assign(config,{IBERFIT_CL360_PROD_BINDING_ENABLED:'true',IBERFIT_CL360_PROD_BINDING_PKCS8:keyConfig.privatePkcs8,IBERFIT_CL360_PROD_BINDING_SPKI:keyConfig.publicSpki,IBERFIT_CL360_PROD_BINDING_PIN_SHA256:pin,IBERFIT_CL360_PROD_BINDING_PUBLISHABLE_KEY:key,IBERFIT_CL360_OFFLINE_CAPTURE_ENABLED:'true',IBERFIT_CL360_OFFLINE_QA_CLIENT_ID:clientId});
 const h=await createConfiguredNativeBindingHandler(opts);
 assert.equal((await h(prodReq(body,origin))).status,403);
 assert.equal((await h(prodReq({...body,operation:'offline-capture',workoutId:owner}))).status,403);
 assert.equal(rpcCalls,0);
 const scope={role:'client',actorId:owner,clientId,lease:{}},session={...scope,accessToken:token};
 const issueProof=createNativeProofTransport({runtime:prodRuntime,enabled:true,publishableKey:key,getSession:()=>session,fetchImpl:(target,o)=>{
  assert.equal(target,prodUrl+'/functions/v1/iberfit-native-binding-v1');return h(new Request(target,{...o,headers:{...o.headers,origin:prodOrigin}}));
 }});
 let signed;const b=createFreeActivityNativeBinding({runtime:prodRuntime,enabled:true,getScope:()=>scope,subscribeScope:()=>()=>{},issueProof,
  bridge:{challenge:()=>challenge,accept:p=>{signed=p;return {bound:true}},retire(){}}});
 assert.equal(await b.bind(),true);assert.equal(signed.message.split('|')[1],prodRef);
 assert.equal(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,Buffer.from(signed.signature,'hex'),Buffer.from(signed.message)),true);
 assert.throws(()=>createNativeProofTransport({runtime:prodRuntime,enabled:true,publishableKey:key,getSession:()=>session,captureEnabled:true}));
 b.destroy();assert.equal(rpcCalls,1);
});
