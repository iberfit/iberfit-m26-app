import test from 'node:test';
import assert from 'node:assert/strict';
import {createWearAccountProofHost} from '../src/m26/activities/wear-account-proof-host.js';
const SCHEMA='iberfit.wear.account-proof.host.v1',CHANNEL='IBERFIT_WEAR_ACCOUNT_PROOF_QA';
const msg={schema:SCHEMA,action:'issue',id:'12345678-1234-4234-8234-123456789abc',clientId:'owner-client',challenge:'a'.repeat(64)};
function fixture(issueProof=async()=>({message:'signed-proof',signature:'signature'})){
 const scope=new EventTarget(),doc=new EventTarget(),sent=[];
 doc.visibilityState='visible';scope[CHANNEL]={onmessage:null,postMessage:raw=>sent.push(JSON.parse(raw))};
 let owner={clientId:msg.clientId},change,binds=0;
 const host=createWearAccountProofHost({scope,doc,currentScope:()=>owner,subscribeScope:fn=>{change=fn;return()=>{}},issueProof,bind:async()=>{binds++}});
 return {scope,doc,host,sent,get binds(){return binds},gesture:async()=>{scope.dispatchEvent(new Event('m26:wear-proof-qa-gesture'));await Promise.resolve();await Promise.resolve()},
  request:m=>scope[CHANNEL].onmessage({data:JSON.stringify(m)}),logout:()=>{owner=null;change()}};
}
test('mounted issuer requires native gesture and exact current client and returns signed envelope only',async()=>{
 const f=fixture();await f.request(msg);assert.equal(f.sent.length,0);await f.gesture();assert.equal(f.binds,1);assert.deepEqual(f.sent,[{schema:SCHEMA,action:'ready'}]);
 await f.request({...msg,clientId:'other'});assert.equal(f.sent.length,1);
 await f.request(msg);assert.deepEqual(f.sent[1],{schema:SCHEMA,action:'result',id:msg.id,message:'signed-proof',signature:'signature'});
 f.host.destroy();assert.equal(f.scope[CHANNEL].onmessage,null);
});
test('logout and page hide abort in-flight proof and suppress late replies',async()=>{
 for(const stop of ['logout','hide']){
  let resolveProof,signal;
  const f=fixture((_,opts)=>{signal=opts.signal;return new Promise(r=>{resolveProof=r})});
  await f.gesture();const work=f.request(msg);assert.ok(signal);
  if(stop==='logout')f.logout();else f.scope.dispatchEvent(new Event('pagehide'));
  assert.equal(signal.aborted,true);resolveProof({message:'late',signature:'late'});await work;
  assert.equal(f.sent.some(x=>x.action==='result'),false);f.host.destroy();
 }
});
test('missing port leaves existing history host unaffected',()=>{
 assert.equal(createWearAccountProofHost({scope:{}}),null)
});
