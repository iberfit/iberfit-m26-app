// Execute the actual Edge handler with deterministic Auth/PostgREST/verifier
// doubles. No hosted credentials, network, or real authenticator assertion.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import {loadInventory} from '../scripts/ops/m44_edge_source_recovery_contract.mjs';
import {loadObservation} from '../scripts/ops/m44_edge_live_source_observation.mjs';

const sourcePath='supabase/functions/iberfit-webauthn-v1/index.ts';
const code=readFileSync(sourcePath,'utf8');
const origin='https://app.iberfit.cl';
const user='b0024d00-0000-4000-8000-000000000001';
const session='b0024d00-0000-4000-8000-000000000002';
const credential='syntheticCredential';
const challengeId='b0024d00-0000-4000-8000-000000000003';
const tokenFor=sessionId=>['fixture',Buffer.from(JSON.stringify({sub:user,session_id:sessionId})).toString('base64url'),'fixture'].join('.');
function fixture(options={}){
 let handler;
 const state={counter:options.counter??3,revoked:false,consumed:new Set(),assurances:0,updates:0,registrations:new Set(),verifiedSessions:new Set()};
 const queries=[];
 function query(table){
  const q={table,filters:[],mode:'read',value:null};
  const chain={
   select(fields){q.selected=fields;return chain;},
   eq(key,value){q.filters.push([key,value]);return chain;},
   is(key,value){q.filters.push([key,value]);return chain;},
   gt(key,value){q.filters.push([key,value]);return chain;},
   update(value){assert.equal(table,'iberfit_webauthn_challenges_v1');q.mode='update';q.value=value;return chain;},
   then(resolve,reject){
    assert.equal(table,'iberfit_webauthn_credentials_v1');
    const count=state.registrations.size;
    return Promise.resolve({count,error:null}).then(resolve,reject);
   },
   async maybeSingle(){
    queries.push(q);
    const field=key=>q.filters.find(x=>x[0]===key)?.[1];
    if(table==='iberfit_webauthn_challenges_v1'){
     const id=field('id');
     if(state.consumed.has(id))return {data:null,error:null};
     state.consumed.add(id);return {data:{challenge:'fixtureChallenge'},error:null};
    }
    if(table==='iberfit_privileged_assurance_v1')return {data:state.verifiedSessions.has(field('session_id'))?{credential_id:credential}:null,error:null};
    assert.equal(table,'iberfit_webauthn_credentials_v1');
    assert.equal(q.mode,'read');assert.equal(field('user_id'),user);
    assert.equal(field('rp_id'),'app.iberfit.cl');
    assert.ok(q.filters.some(([k,v])=>k==='revoked_at'&&v===null));
    return {data:{credential_id:credential,public_key_b64:'AQID',counter:state.counter,transports:[]},error:null};
   }
  };
  return chain;
 }
 const denied=code=>({data:{ok:false,code},error:null});
 async function rpc(name,args){
  queries.push({rpc:name,args});
  assert.equal(args.p_user,user);assert.equal(args.p_rp,'app.iberfit.cl');
  assert.ok(args.p_session);
  if(options.missingRpc)return {data:null,error:{code:'PGRST202'}};
  if(options.databaseError)return {data:null,error:{code:'fixture'}};
  if(options.malformedResult)return {data:{ok:true,expiresAt:'bad'},error:null};
  if(options.invalidSession)return denied('M26_AUTH_SESSION_INVALID');
  if(name==='iberfit_webauthn_finalize_authentication_v1'){
   state.updates++;
   assert.equal(args.p_credential,credential);
   if(options.revokeOnUpdate)state.revoked=true;
   if(options.noMatch||state.revoked||args.p_expected_counter!==state.counter)return denied('M26_WEBAUTHN_CREDENTIAL_CHANGED_RETRY');
   state.counter=args.p_new_counter;
  }else{
   assert.equal(name,'iberfit_webauthn_finalize_registration_v1');
   assert.equal(args.p_public_key,'AQID');assert.equal(args.p_counter,0);
   if(state.registrations.size&&!state.verifiedSessions.has(args.p_session))return denied('M26_WEBAUTHN_EXISTING_VERIFICATION_REQUIRED');
   if(state.registrations.has(args.p_credential))return denied('M26_WEBAUTHN_CREDENTIAL_ALREADY_REGISTERED');
   state.registrations.add(args.p_credential);
  }
  state.assurances++;state.verifiedSessions.add(args.p_session);
  return {data:{ok:true,expiresAt:new Date(Date.now()+43_200_000).toISOString()},error:null};
 }
 const createClient=(_url,_key,opts)=>opts.global?{
  auth:{getUser:async()=>({data:{user:{id:user,email:'synthetic-user'}},error:null})},
  rpc:async()=>({data:{ok:true,roles:[options.role??'coach']},error:null})
 }:{from:query,rpc};
 const verifier=async()=>({verified:true,authenticationInfo:{newCounter:options.missingCounter?undefined:(options.newCounter??4)}});
 // Only replace the pinned import prefix with controlled doubles; all handler
 // branches and query construction execute from the exact candidate source.
 assert.match(code,/^import \{createClient\} from 'npm:@supabase\/supabase-js@2\.112\.4';/);
 const start=code.indexOf("const RP_NAME=");
 assert.ok(start>0);
 runInNewContext(code.slice(start),{
  Deno:{env:{get:()=> 'synthetic-fixture'},serve:fn=>{handler=fn;}},
  createClient,verifyAuthenticationResponse:verifier,verifyRegistrationResponse:async({response})=>({verified:true,registrationInfo:{credential:{id:response.id,publicKey:new Uint8Array([1,2,3]),counter:0},credentialDeviceType:'singleDevice'}}),Request,Response,URL,TextEncoder,TextDecoder,atob,btoa,
  console:{error(){}}
 },{filename:sourcePath,timeout:1000});
 assert.equal(typeof handler,'function');
 async function send({requestOrigin=origin,id=challengeId,method='POST',rawBody,bodyHeaders={},action='authentication-verify',sessionId=session,credentialId=credential}={}){
  const req=new Request('https://fixture.invalid',{method,headers:{origin:requestOrigin,authorization:'Bearer '+tokenFor(sessionId),...bodyHeaders},
   ...(method==='POST'?{duplex:'half',body:rawBody??JSON.stringify({action,challengeId:id,
    credentialResponse:{id:credentialId,type:'public-key',response:{}}})}:{})});
  const res=await handler(req);return {status:res.status,body:res.status===204?null:await res.json(),cors:res.headers.get('access-control-allow-origin')};
 }
 return {send,state,queries};
}
test('successful authentication requires the scoped compare-and-set result before assurance; zero counters remain supported',async()=>{
 for(const opts of [{},{counter:0,newCounter:0}]){
  const f=fixture(opts),r=await f.send();
  assert.equal(r.status,200);assert.equal(r.body.verified,true);assert.equal(f.state.assurances,1);assert.equal(f.state.updates,1);
 }
});
test('revoked, stale or unmatched credential writes never issue assurance',async()=>{
 for(const opts of [{noMatch:true},{revokeOnUpdate:true},{newCounter:2},{newCounter:3},{missingCounter:true},{databaseError:true}]){
  const f=fixture(opts),r=await f.send();
  assert.equal(r.status,opts.databaseError||opts.missingCounter?500:409);
  assert.equal(f.state.assurances,0);
  assert.notEqual(r.body.verified,true);
 }
});
test('two concurrent challenges using the same nonzero counter issue at most one assurance',async()=>{
 const f=fixture();
 const result=await Promise.all([f.send(),f.send({id:'b0024d00-0000-4000-8000-000000000004'})]);
 assert.deepEqual(result.map(r=>r.status).sort((a,b)=>a-b),[200,409]);assert.equal(f.state.assurances,1);
});
test('challenge reuse, Client role and inherited or lookalike origins never reach assurance',async()=>{
 const f=fixture();assert.equal((await f.send()).status,200);
 assert.equal((await f.send()).status,500);assert.equal(f.state.assurances,1);
 const client=fixture({role:'client'});assert.equal((await client.send()).status,403);assert.equal(client.state.updates,0);
 for(const requestOrigin of ['constructor','__proto__','https://app.iberfit.cl.evil.invalid','null']){
  const x=fixture(),r=await x.send({requestOrigin});
  assert.equal(r.status,403);assert.equal(r.cors,null);assert.equal(x.state.updates,0);
 }
});
test('immutable observed production WebAuthn source remains separately hash-pinned; candidate is not asserted live',()=>{
 const snapshot=loadInventory().sources.find(x=>x.slug==='iberfit-webauthn-v1');
 const observation=loadObservation().functions.find(x=>x.slug===snapshot.slug).files.find(x=>x.bundle_path==='index.ts');
 assert.equal(snapshot.source_state,'canonical_live_snapshot_pending_release');
 assert.equal(snapshot.source_path,observation.repository_path);assert.equal(observation.kind,'archived_exact');
 const old=readFileSync(snapshot.source_path);
 assert.equal(createHash('sha256').update(old).digest('hex'),observation.sha256);
 assert.notEqual(createHash('sha256').update(code).digest('hex'),observation.sha256);
 assert.equal(snapshot.source_git_blob_sha1,observation.git_blob_sha1);
});

test('WebAuthn rejects oversize streaming requests before consuming the remaining body or touching credentials',async()=>{
 let pulls=0,cancelled=false;
 const stream=new ReadableStream({
  pull(controller){
   pulls++;
   if(pulls<=8)controller.enqueue(new Uint8Array(100_000).fill(32));
   else controller.close();
  },
  cancel(){cancelled=true;}
 });
 const f=fixture(),r=await f.send({rawBody:stream,bodyHeaders:{'content-length':'1'}});
 assert.equal(r.status,413);assert.equal(r.body.code,'M26_WEBAUTHN_BODY_TOO_LARGE');
 assert.ok(cancelled);assert.ok(pulls<9,'must not consume the entire request');
 assert.equal(f.queries.length,0);assert.equal(f.state.assurances,0);
});
test('WebAuthn preserves character limit for valid UTF-8, including split multibyte codepoints',async()=>{
 const body=JSON.stringify({action:'authentication-verify',challengeId,
  credentialResponse:{id:credential,type:'public-key',response:{}},padding:'é'.repeat(310_000)});
 const bytes=new TextEncoder().encode(body);
 assert.ok(bytes.length>600_000);assert.ok(body.length<600_000);
 const first=bytes.indexOf(195);
 const stream=new ReadableStream({start(c){c.enqueue(bytes.slice(0,first+1));c.enqueue(bytes.slice(first+1));c.close();}});
 const f=fixture(),r=await f.send({rawBody:stream});
 assert.equal(r.status,200);assert.equal(f.state.assurances,1);
});
test('WebAuthn rejects invalid UTF-8, malformed JSON and incomplete bodies without consuming challenges',async()=>{
 const prefix=new TextEncoder().encode('{"action":"authentication-verify","padding":"');
 const suffix=new TextEncoder().encode('"}');
 const badBytes=Uint8Array.from([...prefix,255,...suffix]);
 for(const rawBody of [badBytes,'{','[]','null','']){
  const f=fixture(),r=await f.send({rawBody});
  assert.equal(r.status,400);assert.equal(r.body.code,'M26_WEBAUTHN_BODY_INVALID');
  assert.equal(f.queries.length,0);assert.equal(f.state.assurances,0);
 }
});
test('WebAuthn accepts the exact historical character boundary and rejects one extra character',async()=>{
 const payload=JSON.stringify({action:'authentication-verify',challengeId,
  credentialResponse:{id:credential,type:'public-key',response:{}},padding:''});
 const body=payload.slice(0,-2)+'界'.repeat(600_000-payload.length)+payload.slice(-2);
 assert.equal(body.length,600_000);
 const good=fixture(),accepted=await good.send({rawBody:body});
 assert.equal(accepted.status,200);assert.equal(good.state.assurances,1);
 const bad=fixture(),rejected=await bad.send({rawBody:body+' '});
 assert.equal(rejected.status,413);assert.equal(bad.queries.length,0);
});
test('WebAuthn bounds a single oversized byte chunk and fails closed on stream interruption',async()=>{
 const oversized=fixture(),large=await oversized.send({rawBody:new Uint8Array(1_800_004).fill(32)});
 assert.equal(large.status,413);assert.equal(oversized.queries.length,0);
 const broken=new ReadableStream({start(c){c.error(new Error('fixture private stream failure'));}});
 const f=fixture(),r=await f.send({rawBody:broken});
 assert.equal(r.status,400);assert.equal(r.body.code,'M26_WEBAUTHN_BODY_INVALID');
 assert.equal(f.queries.length,0);assert.equal(f.state.assurances,0);
});

test('atomic RPC is the sole finalization path and fails closed on missing backend or malformed result',async()=>{
 for(const [opts,status,code] of [
  [{missingRpc:true},503,'M26_WEBAUTHN_ATOMIC_BACKEND_UNAVAILABLE'],
  [{invalidSession:true},401,'M26_AUTH_SESSION_INVALID'],
  [{malformedResult:true},500,'M26_WEBAUTHN_ATOMIC_RESULT_INVALID'],
  [{databaseError:true},500,'M26_WEBAUTHN_ATOMIC_FINALIZATION_FAILED'],
 ]){
  const f=fixture(opts),r=await f.send();
  assert.equal(r.status,status);assert.equal(r.body.code,code);
  assert.equal(f.state.assurances,0);
  assert.equal(f.queries.filter(q=>q.rpc).length,1);
 }
});
test('registration sends verified material to atomic RPC, never a separate credential write',async()=>{
 const f=fixture(),r=await f.send({action:'registration-verify'});
 assert.equal(r.status,200);assert.equal(f.state.registrations.size,1);assert.equal(f.state.assurances,1);
 const tx=f.queries.find(q=>q.rpc);
 assert.equal(tx.rpc,'iberfit_webauthn_finalize_registration_v1');assert.equal(tx.args.p_session,session);
 const failed=fixture({databaseError:true}),rejected=await failed.send({action:'registration-verify'});
 assert.equal(rejected.status,500);assert.equal(failed.state.registrations.size,0);assert.equal(failed.state.assurances,0);
});
test('concurrent first enrollment delegates the definitive decision to one atomic RPC per ceremony',async()=>{
 const f=fixture();
 const results=await Promise.all([
  f.send({action:'registration-verify'}),
  f.send({action:'registration-verify',id:'b0024d00-0000-4000-8000-000000000004',sessionId:'b0024d00-0000-4000-8000-000000000005',credentialId:'syntheticSecond'}),
 ]);
 assert.deepEqual(results.map(r=>r.status).sort((a,b)=>a-b),[200,403]);
 assert.equal(f.state.registrations.size,1);assert.equal(f.state.assurances,1);
 assert.equal(f.queries.filter(q=>q.rpc).length,2);
});
