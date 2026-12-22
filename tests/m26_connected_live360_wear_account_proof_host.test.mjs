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

const account='11111111-1111-4111-8111-111111111111',client='22222222-2222-4222-8222-222222222222',session='33333333-3333-4333-8333-333333333333';
const authority={peer:'watch-a',channel:'44444444-4444-4444-8444-444444444444',device:'a'.repeat(64),side:'WATCH',account,client,session,registered:false};
const identity={project:'gjztkdwfmunnzhtvxrsu',account,client,session,device:authority.device,side:'WATCH'};
const request={schema:SCHEMA,action:'broker',id:msg.id,authority,operation:'enroll-challenge',payload:{scope:identity,spki:'test-public-key'}};
function brokerFixture(fetchImpl){
 const scope=new EventTarget(),doc=new EventTarget(),sent=[];
 scope.location={origin:'https://m26-canary.iberfit.cl'};doc.visibilityState='visible';
 scope[CHANNEL]={onmessage:null,postMessage:raw=>sent.push(JSON.parse(raw))};
 let owner={actorId:account,clientId:client},change;
 const host=createWearAccountProofHost({scope,doc,currentScope:()=>owner,subscribeScope:fn=>{change=fn;return()=>{}},
  issueProof:async()=>({}),bind:async()=>{},apiKey:'qa-public-key',getToken:()=> 'test-token',fetchImpl});
 return {host,sent,gesture:async()=>{scope.dispatchEvent(new Event('m26:wear-proof-qa-gesture'));await Promise.resolve();await Promise.resolve()},
  request:m=>scope[CHANNEL].onmessage({data:JSON.stringify(m)}),logout:()=>{owner=null;change()}};
}
test('broker lane denies sport before registered native owner and preserves enrollment',async()=>{
 const nonce='b'.repeat(64),expires=1797840000000;
 const result={message:['IBERFIT_CAPTURE_DEVICE_ENROLL_V1',...Object.values(identity),nonce,expires].join('|'),nonce,expires};
 let calls=0;
 const f=brokerFixture(async(url,options)=>{calls++;assert.equal(url,'https://gjztkdwfmunnzhtvxrsu.supabase.co/functions/v1/iberfit-capture-broker-v1');
  assert.equal(options.headers.authorization,'Bearer test-token');assert.deepEqual(JSON.parse(options.body),{operation:request.operation,payload:request.payload});
  return new Response(JSON.stringify(result))});
 await f.request(request);assert.equal(calls,0);await f.gesture();
 await f.request({...request,operation:'reserve'});await f.request({...request,authority:{...authority,account:session}});
 assert.equal(calls,0);await f.request(request);assert.equal(calls,1);
 assert.deepEqual(f.sent.at(-1),{schema:SCHEMA,action:'broker-result',id:msg.id,result});assert.ok(!JSON.stringify(f.sent).includes('test-token'));f.host.destroy();
});
test('disabled broker returns immediate failure and logout suppresses late receipt',async()=>{
 const f=brokerFixture(async()=>new Response('{}',{status:503}));await f.gesture();await f.request(request);
 assert.equal(f.sent.at(-1).action,'broker-error');f.host.destroy();
 let resolve,signal;const g=brokerFixture(async(_,opts)=>{signal=opts.signal;return new Promise(r=>{resolve=r})});
 await g.gesture();const work=g.request(request);assert.ok(signal);g.logout();assert.equal(signal.aborted,true);resolve(new Response('{}'));await work;
 assert.ok(!g.sent.some(x=>x.action==='broker-result'));g.host.destroy();
});

test('sport relay accepts exact registered scope, rejects wrong device and unregistered authority before network',async()=>{
 const payload={request:{...identity,activity:'55555555-5555-4555-8555-555555555555',sport:'RUN',nonce:'b'.repeat(64)},duration:60000,proof:{message:'signed',signature:'abc'}};
 const reserve={...request,operation:'reserve',payload};let calls=0;
 const f=brokerFixture(async(_,o)=>{calls++;assert.deepEqual(JSON.parse(o.body),{operation:'reserve',payload});return Response.json({message:'signed-result',signature:'abcdefghijk'})});
 await f.gesture();await f.request(reserve);assert.equal(calls,0);
 await f.request({...reserve,authority:{...authority,registered:true,device:'c'.repeat(64)}});assert.equal(calls,0);
 await f.request({...reserve,authority:{...authority,registered:true}});assert.equal(calls,1);assert.equal(f.sent.at(-1).action,'broker-result');f.host.destroy();
});

test('production account host cannot discover QA port or accept QA gesture; explicit project and native gesture required',async()=>{
 const production='pjhmrhejsoofmouedavw',prodChannel='IBERFIT_WEAR_ACCOUNT_PROOF',scope=new EventTarget(),doc=new EventTarget(),sent=[];
 scope.location={origin:'https://app.iberfit.cl'};doc.visibilityState='visible';
 scope[CHANNEL]={onmessage:null,postMessage(){throw Error('QA_PORT_USED')}};
 scope[prodChannel]={onmessage:null,postMessage:raw=>sent.push(JSON.parse(raw))};
 const owner={actorId:account,clientId:client},opts={scope,doc,projectRef:production,currentScope:()=>owner,subscribeScope:()=>()=>{},
  issueProof:async()=>({message:'signed',signature:'signed'}),bind:async()=>{},apiKey:'sb_publishable_productiontest',getToken:()=> 'test-token',
  fetchImpl:async url=>{assert.equal(url,'https://'+production+'.supabase.co/functions/v1/iberfit-capture-broker-v1');const nonce='b'.repeat(64),expires=1797840000000;
  return Response.json({message:['IBERFIT_CAPTURE_DEVICE_ENROLL_V1',production,account,client,session,authority.device,'WATCH',nonce,expires].join('|'),nonce,expires})}};
 assert.equal(createWearAccountProofHost({...opts,scope:{...scope,location:{origin:'https://m26-canary.iberfit.cl'}}}),null);
 const h=createWearAccountProofHost(opts);assert.ok(h);assert.equal(scope[CHANNEL].onmessage,null);
 scope.dispatchEvent(new Event('m26:wear-proof-qa-gesture'));await Promise.resolve();assert.equal(sent.length,0);
 scope.dispatchEvent(new Event('m26:wear-proof-gesture'));await Promise.resolve();await Promise.resolve();
 assert.equal(sent.at(-1).action,'ready');
 await scope[prodChannel].onmessage({data:JSON.stringify(request)});assert.equal(sent.at(-1).action,'broker-error');
 await scope[prodChannel].onmessage({data:JSON.stringify({...request,payload:{...request.payload,scope:{...identity,project:production}}})});
 assert.equal(sent.at(-1).action,'broker-result');assert.ok(!JSON.stringify(sent).includes('test-token'));h.destroy();
});

test('foreground watch traffic renews the phone lease before expiry without extra polling',async()=>{
 const scope=new EventTarget(),doc=new EventTarget(),sent=[];doc.visibilityState='visible';scope[CHANNEL]={onmessage:null,postMessage:raw=>sent.push(JSON.parse(raw))};
 const owner={clientId:msg.clientId};let now=100,binds=0,issues=0;
 const h=createWearAccountProofHost({scope,doc,currentScope:()=>owner,subscribeScope:()=>()=>{},bind:async()=>{binds++},issueProof:async()=>{issues++;return {message:'signed',signature:'signed'}},monotonic:()=>now});
 scope.dispatchEvent(new Event('m26:wear-proof-qa-gesture'));await Promise.resolve();await Promise.resolve();assert.equal(binds,1);
 await scope[CHANNEL].onmessage({data:JSON.stringify(msg)});assert.equal(binds,1);
 now+=30000;await scope[CHANNEL].onmessage({data:JSON.stringify(msg)});assert.equal(binds,2);assert.equal(issues,2);assert.equal(sent.at(-1).action,'result');h.destroy();
});
