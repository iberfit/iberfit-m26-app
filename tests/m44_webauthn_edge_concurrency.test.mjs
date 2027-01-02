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
const token=['fixture',Buffer.from(JSON.stringify({sub:user,session_id:session})).toString('base64url'),'fixture'].join('.');
function fixture(options={}){
 let handler;
 const state={counter:options.counter??3,revoked:false,consumed:new Set(),assurances:0,updates:0};
 const queries=[];
 function query(table){
  const q={table,filters:[],mode:'read',value:null};
  const chain={
   select(fields){q.selected=fields;return chain;},
   eq(key,value){q.filters.push([key,value]);return chain;},
   is(key,value){q.filters.push([key,value]);return chain;},
   gt(key,value){q.filters.push([key,value]);return chain;},
   update(value){q.mode='update';q.value=value;return chain;},
   upsert(value){state.assurances++;queries.push({...q,value});return Promise.resolve({error:null});},
   async maybeSingle(){
    queries.push(q);
    const field=key=>q.filters.find(x=>x[0]===key)?.[1];
    if(table==='iberfit_webauthn_challenges_v1'){
     const id=field('id');
     if(state.consumed.has(id))return {data:null,error:null};
     state.consumed.add(id);return {data:{challenge:'fixtureChallenge'},error:null};
    }
    assert.equal(table,'iberfit_webauthn_credentials_v1');
    if(q.mode==='read')return {data:{credential_id:credential,public_key_b64:'AQID',counter:state.counter,transports:[]},error:null};
    state.updates++;
    assert.equal(field('user_id'),user);
    assert.equal(field('rp_id'),'app.iberfit.cl');
    assert.equal(field('credential_id'),credential);
    assert.equal(q.selected,'credential_id');assert.ok(q.filters.some(([k,v])=>k==='revoked_at'&&v===null));
    if(options.revokeOnUpdate)state.revoked=true;
    if(options.databaseError)return {error:{code:'fixture'},data:null};
    if(options.noMatch||state.revoked||field('counter')!==state.counter)return {data:null,error:null};
    state.counter=q.value.counter;
    return {data:{credential_id:credential},error:null};
   }
  };
  return chain;
 }
 const createClient=(_url,_key,opts)=>opts.global?{
  auth:{getUser:async()=>({data:{user:{id:user,email:'synthetic-user'}},error:null})},
  rpc:async()=>({data:{ok:true,roles:[options.role??'coach']},error:null})
 }:{from:query};
 const verifier=async()=>({verified:true,authenticationInfo:{newCounter:options.missingCounter?undefined:(options.newCounter??4)}});
 // Only replace the pinned import prefix with controlled doubles; all handler
 // branches and query construction execute from the exact candidate source.
 assert.match(code,/^import \{createClient\} from 'npm:@supabase\/supabase-js@2\.112\.4';/);
 const start=code.indexOf("const RP_NAME=");
 assert.ok(start>0);
 runInNewContext(code.slice(start),{
  Deno:{env:{get:()=> 'synthetic-fixture'},serve:fn=>{handler=fn;}},
  createClient,verifyAuthenticationResponse:verifier,Request,Response,URL,TextEncoder,TextDecoder,atob,btoa,
  console:{error(){}}
 },{filename:sourcePath,timeout:1000});
 assert.equal(typeof handler,'function');
 async function send({requestOrigin=origin,id=challengeId,method='POST'}={}){
  const req=new Request('https://fixture.invalid',{method,headers:{origin:requestOrigin,authorization:'Bearer '+token},
   ...(method==='POST'?{body:JSON.stringify({action:'authentication-verify',challengeId:id,
    credentialResponse:{id:credential,type:'public-key',response:{}}})}:{})});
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
