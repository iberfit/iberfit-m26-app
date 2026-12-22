import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBrokerHandler} from '../server/handler.mjs';
import {createPhoneCaptureTransport} from '../server/phone-web-transport.mjs';
import {createNarrowPool} from '../server/narrow-pool.mjs';
import {createCaptureBroker} from '../server/composition.mjs';
const ORIGIN='https://m26-canary.iberfit.cl',key='sb_publishable_test',token='abc.def.ghi';
const scope={project:'gjztkdwfmunnzhtvxrsu',account:'11111111-1111-4111-8111-111111111111',client:'22222222-2222-4222-8222-222222222222',session:'33333333-3333-4333-8333-333333333333',device:'a'.repeat(64),side:'WATCH'};
const request={...scope,activity:'44444444-4444-4444-8444-444444444444',sport:'RUNNING',nonce:'b'.repeat(64)};
const envelope={message:'IBERFIT_TEST|a',signature:'a'.repeat(12)};
const reserve={request,duration:60000,proof:envelope};
const req=(body,changes={})=>new Request('https://qa.example/capture',{method:'POST',headers:{origin:ORIGIN,apikey:key,authorization:'Bearer '+token,'content-type':'application/json',...changes.headers},body:JSON.stringify(body),...Object.fromEntries(Object.entries(changes).filter(([k])=>k!=='headers'))});
function fixture(options={}){
 const calls=[];const call=async(p,c)=>{calls.push({p,c});if(options.delay)await options.delay;return envelope};
 const authority={reserve:call,complete:call,cancelUnstarted:call,recoverBound:call},registry={challenge:call,enroll:call,revoke:call};
 return {calls,handle:createBrokerHandler({enabled:true,authority,registry,apiKey:key,...options})};
}
test('disabled default composition no external calls',async()=>assert.equal((await createCaptureBroker()(req({operation:'reserve',payload:reserve}))).status,503));
test('valid strict reserve uses only verified-context token, no token in reply',async()=>{const f=fixture();const r=await f.handle(req({operation:'reserve',payload:reserve}));assert.equal(r.status,200);assert.deepEqual(await r.json(),envelope);assert.deepEqual(f.calls,[{p:reserve,c:{token}}]);assert.equal(r.headers.get('cache-control'),'no-store')});
for(const [name,body] of Object.entries({'unknown route':{operation:'constructor',payload:reserve},'extra request token':{operation:'reserve',payload:{...reserve,token}},'extra top-level key':{operation:'reserve',payload:reserve,url:'evil'},'wrong project':{operation:'reserve',payload:{...reserve,request:{...request,project:'x'}}},'incorrect duration':{operation:'reserve',payload:{...reserve,duration:0}},'oversized body':{operation:'reserve',payload:{...reserve,proof:{...envelope,message:'a'.repeat(9000)}}}})){
 test('reject '+name,async()=>{const f=fixture();assert.equal((await f.handle(req(body))).status,403);assert.equal(f.calls.length,0)});
}
test('reject cross origin, wrong key and token',async()=>{const f=fixture();const body={operation:'reserve',payload:reserve};assert.equal((await f.handle(req(body,{headers:{origin:'https://evil.example'}}))).status,403);assert.equal((await f.handle(req(body,{headers:{apikey:'wrong'}}))).status,401);assert.equal((await f.handle(req(body,{headers:{authorization:'Bearer bad'}}))).status,401);assert.equal(f.calls.length,0)});
test('timeout retains real worker slot until work returns; no false receipt',async()=>{let release;const f=fixture({delay:new Promise(r=>release=r),timeoutMs:100,maxInFlight:1});const body={operation:'reserve',payload:reserve};assert.equal((await f.handle(req(body))).status,503);assert.equal((await f.handle(req(body))).status,429);release();await new Promise(r=>setTimeout(r,1));assert.equal((await f.handle(req(body))).status,200)});
function phone(options={}){
 let session={...scope,role:'client',token},authority={...scope,peer:'watch1',channel:request.activity};const calls=[];
 const transport=createPhoneCaptureTransport({enabled:true,apiKey:key,origin:ORIGIN,getSession:()=>session,getPeerAuthority:()=>authority,fetchImpl:async(url,init)=>{
  calls.push({url,init});if(options.delayed)await options.delayed;return new Response(JSON.stringify(options.reply??envelope),{status:options.status??200});
 }});
 return {transport,calls,setSession:v=>session=v,setAuthority:v=>authority=v};
}
test('phone uses fixed QA endpoint and bearer only HTTPS, not response',async()=>{const f=phone();const r=await f.transport.exchange('watch1',request.activity,'reserve',reserve);assert.deepEqual(r,envelope);assert.match(f.calls[0].url,/^https:\/\/gjztkdwfmunnzhtvxrsu\.supabase\.co\/functions\/v1\/iberfit-capture-broker-v1$/);assert.equal(f.calls[0].init.headers.authorization,'Bearer '+token);assert.ok(!f.calls[0].init.body.includes(token));assert.equal(f.calls[0].init.redirect,'error');assert.equal(f.calls[0].init.credentials,'omit');assert.equal(f.calls[0].init.referrerPolicy,'no-referrer')});
test('wrong peer, wrong channel, wrong device, wrong owner denied before fetch',async()=>{const f=phone();for(const [peer,channel,p] of [['wrong',request.activity,reserve],['watch1',scope.client,reserve],['watch1',request.activity,{...reserve,request:{...request,device:'f'.repeat(64)}}],['watch1',request.activity,{...reserve,request:{...request,account:scope.client}}]])await assert.rejects(f.transport.exchange(peer,channel,'reserve',p));assert.equal(f.calls.length,0)});
test('new session prevents new reserve with old identity; terminal may reconcile same device',async()=>{const f=phone();const session='55555555-5555-4555-8555-555555555555';f.setSession({...scope,session,token,role:'client'});f.setAuthority({...scope,session,peer:'watch1',channel:request.activity});await assert.rejects(f.transport.exchange('watch1',request.activity,'reserve',reserve));const grant={message:['IBERFIT_EXCLUSIVE_CAPTURE_V1',...Object.values(request),1,1800000000000,1800000060000].join('|'),signature:envelope.signature};await f.transport.exchange('watch1',request.activity,'complete',{grant,record:'abc',terminal:envelope});assert.equal(f.calls.length,1)});
test('account switch during fetch prevents response',async()=>{let release;const f=phone({delayed:new Promise(r=>release=r)});const p=f.transport.exchange('watch1',request.activity,'reserve',reserve);f.setSession({...scope,account:scope.client,token,role:'client'});release();await assert.rejects(p)});
test('malformed receipt and unauthorized response denied',async()=>{for(const opts of [{status:403},{reply:{...envelope,token}},{reply:{ok:true}}]){const f=phone(opts);await assert.rejects(f.transport.exchange('watch1',request.activity,'reserve',reserve))}});
const bind="SELECT pg_catalog.set_config('request.jwt.claims',$1,true),pg_catalog.set_config('request.jwt.claim.sub',$2,true),pg_catalog.set_config('request.jwt.claim.role','authenticated',true)";
function rawPool(safe=true){const calls=[],releases=[];return {calls,releases,pool:{async connect(){return {async query(sql,args=[]){calls.push({sql,args});return sql.includes(' AS safe')?{rows:[{safe}]}:sql.includes('capture_call')?{rows:[{result:{authority:{project:scope.project}}}]}:{}},release(v){releases.push(v)}}}}}}
test('narrow SQL mapping and transaction-local role',async()=>{const f=rawPool(),c=await createNarrowPool(f.pool).connect();await c.query('BEGIN');await c.query(bind,['{}',scope.account]);const q=await c.query('SELECT iberfit_capture_authority.canonical_context($1::jsonb) AS authority',[JSON.stringify(request)]);assert.equal(q.rows[0].authority.project,scope.project);assert.equal(f.calls.at(-1).sql,'SELECT iberfit_capture_broker.capture_call($1,$2::jsonb) AS result');assert.deepEqual(JSON.parse(f.calls.at(-1).args[1]),[request]);await assert.rejects(c.query('SELECT * FROM auth.users'));await c.query('COMMIT');c.release();assert.deepEqual(f.releases,[false])});
test('reject unbound operation, broad login, never release failed transaction for reuse',async()=>{const f=rawPool(false),c=await createNarrowPool(f.pool).connect();await assert.rejects(c.query('BEGIN'));await c.query('ROLLBACK');c.release();assert.deepEqual(f.releases,[true]);const g=rawPool(),d=await createNarrowPool(g.pool).connect();await d.query('BEGIN');await assert.rejects(d.query('SELECT iberfit_capture_authority.canonical_context($1::jsonb) AS authority',[JSON.stringify(request)]));await d.query('ROLLBACK');d.release();assert.deepEqual(g.releases,[true])});

test('enrollment-only route cannot dispatch a sporting operation or owner-history',async()=>{
 const f=fixture({enabled:false,enrollmentOnly:true});
 const payloads={reserve,complete:{grant:envelope,record:'abc',terminal:envelope},'cancel-unstarted':{request,signed:envelope},'recover-bound':{grant:envelope,journal:'abc',kind:'NO_CHECKPOINT',terminal:envelope},'owner-history':{}};
 for(const [operation,payload] of Object.entries(payloads))assert.equal((await f.handle(req({operation,payload}))).status,403);
 assert.equal(f.calls.length,0);
 assert.equal((await f.handle(req({operation:'enroll-challenge',payload:{scope,spki:'AQID'}}))).status,200);
 assert.equal(f.calls.length,1);
 assert.equal((await f.handle(req({operation:'enroll-finish',payload:{scope,spki:'AQID',nonce:request.nonce,expires:1800000000000,proof:envelope}}))).status,200);
 assert.equal(f.calls.length,2);
 const conflict=fixture({enabled:true,enrollmentOnly:true});
 assert.equal((await conflict.handle(req({operation:'enroll-challenge',payload:{scope,spki:'AQID'}}))).status,503);
 assert.equal(conflict.calls.length,0);
});

test('production phone uses explicit project and exact HTTPS origin; rejects mixing before fetch',async()=>{
 const projectRef='pjhmrhejsoofmouedavw',origin='https://app.iberfit.cl',prodScope={...scope,project:projectRef};
 const session={...prodScope,role:'client',token},authority={...prodScope,peer:'watch1',channel:request.activity};
 const urls=[],options={enabled:true,projectRef,origin,apiKey:'sb_publishable_productiontest',getSession:()=>session,getPeerAuthority:()=>authority,
  fetchImpl:async(url,init)=>{urls.push(url);assert.equal(init.headers.authorization,'Bearer '+token);return Response.json(envelope)}};
 assert.throws(()=>createPhoneCaptureTransport({...options,origin:ORIGIN}));
 assert.throws(()=>createPhoneCaptureTransport({...options,projectRef:scope.project}));
 assert.throws(()=>createPhoneCaptureTransport({...options,apiKey:'QA-label'}));
 const h=createPhoneCaptureTransport(options);
 await assert.rejects(h.exchange('watch1',request.activity,'reserve',reserve));assert.equal(urls.length,0);
 assert.deepEqual(await h.exchange('watch1',request.activity,'reserve',{...reserve,request:{...request,project:projectRef}}),envelope);
 assert.deepEqual(urls,['https://'+projectRef+'.supabase.co/functions/v1/iberfit-capture-broker-v1']);
});
