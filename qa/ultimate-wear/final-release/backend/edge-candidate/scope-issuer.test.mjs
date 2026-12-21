import test from 'node:test';import assert from 'node:assert/strict';
import {createNativeBindingHandler,createConfiguredNativeBindingHandler} from './handler.mjs';
import {createGuidedIssuer} from './guided-issuer.mjs';
import {createScopeAuthorityRpc} from './scope-rpc.mjs';
const id=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const REF='gjztkdwfmunnzhtvxrsu',URL='https://'+REF+'.supabase.co',ORIGIN='https://m26-canary.iberfit.cl',KEY='sb_publishable_fixture',TOKEN='aaa.bbb.ccc',NOW=1800000000000;
const req={operation:'guided-authority',accountId:id(101),clientId:id(102),authSession:id(103),occurrenceId:id(104),sessionId:id(105),executionId:id(106),channel:id(107),peerHash:'a'.repeat(64),bindingId:id(108),nonce:'b'.repeat(64)};
const scope={accountId:req.accountId,clientId:req.clientId,authSession:req.authSession,occurrenceId:req.occurrenceId,sessionId:req.sessionId,executionId:req.executionId,challenge:req.nonce};
const receipt={schema:'iberfit.wear-guided-authority.v1',projectRef:REF,...scope};
const identity={schema:'iberfit.native-binding-authority.v1',projectRef:REF,ownerId:req.accountId,clientId:req.clientId,sessionId:req.authSession,challenge:req.nonce};
const kp=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),guided=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const signed=async(p,key=guided.publicKey)=>crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(p.signature,'hex'),new TextEncoder().encode(p.message));
const base={enabled:true,qaClientId:req.clientId,authorizeScope:async()=>receipt,signingKey:guided.privateKey,clock:()=>NOW};
const issue=(opts={},r=req,signal)=>createGuidedIssuer({...base,...opts})({token:TOKEN,request:r,signal});
function request(body=req,headers={},origin=ORIGIN){return new Request('https://fixture.invalid',{method:'POST',headers:{origin,authorization:'Bearer '+TOKEN,apikey:KEY,'content-type':'application/json',...headers},body:JSON.stringify(body)})}
function make({guidedEnabled=true,guidedClientId=req.clientId,url=URL,fetchOverride}={}){
 const calls=[];
 const fetchImpl=fetchOverride??(async(url,o)=>{
  assert.equal(o.headers.authorization,'Bearer '+TOKEN);assert.equal(o.headers.apikey,KEY);assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');
  const p=JSON.parse(o.body);calls.push({url,p});
  if(url.endsWith('/iberfit_native_binding_authority_v1')){assert.deepEqual(p,{p_request:{clientId:req.clientId,challenge:req.nonce}});return Response.json(identity);}
  assert.ok(url.endsWith('/iberfit_wear_guided_authority_v1'));assert.deepEqual(p,{p_request:scope});return Response.json(receipt);
 });
 return {calls,handler:createNativeBindingHandler({enabled:true,guidedEnabled,guidedClientId,guidedSigningKey:guided.privateKey,supabaseUrl:url,publishableKey:KEY,signingKey:kp.privateKey,fetchImpl,clock:()=>NOW})};
}
test('selected Edge handler uses ONE narrow scope RPC with caller bearer; response interoperates with CP32 native wire',async()=>{
 const {handler,calls}=make();const response=await handler(request());assert.equal(response.status,200);const p=await response.json();
 assert.equal(calls.length,1);assert.equal(await signed(p),true);
 assert.equal(p.message,['IBERFIT_GUIDED_AUTHORITY_V1',REF,req.accountId,req.clientId,req.authSession,req.occurrenceId,req.sessionId,req.executionId,req.channel,req.peerHash,req.bindingId,req.nonce,NOW,NOW+60000].join('|'));
 assert.equal(await signed(p,kp.publicKey),false);
});
test('normal native identity uses exact narrow native RPC and original signature format',async()=>{
 const {handler,calls}=make({guidedEnabled:false});const response=await handler(request({clientId:req.clientId,challenge:req.nonce}));assert.equal(response.status,200);
 const p=await response.json();assert.ok(p.message.startsWith('IBERFIT_NATIVE_BINDING_V1|'));assert.equal(await signed(p,kp.publicKey),true);assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith('/iberfit_native_binding_authority_v1'));
});
test('wrong production URL, origin, client or disabled gate never reaches RPC',async()=>{
 for(const opts of [{guidedEnabled:false},{guidedClientId:id(222)},{url:'https://prod.supabase.co'}]){
  const {handler,calls}=make(opts);assert.notEqual((await handler(request())).status,200);assert.equal(calls.length,0);
 }
 const {handler,calls}=make();assert.equal((await handler(request(req,{},'https://evil.invalid'))).status,403);assert.equal(calls.length,0);
});
test('every individual response identity and scope mismatch prevents signature',async()=>{
 for(const key of Object.keys(receipt))await assert.rejects(issue({authorizeScope:async()=>({...receipt,[key]:'wrong'})}));
 for(const bad of [null,[],{...receipt,extra:'training'},{...receipt,challenge:id(999)}])await assert.rejects(issue({authorizeScope:async()=>bad}));
});
test('strict scoped request excludes peer plaintext and operation selectors from database',async()=>{
 let actual;await issue({authorizeScope:async({request})=>{actual=request;return receipt}});
 assert.deepEqual(actual,scope);assert.equal(Object.hasOwn(actual,'channel'),false);assert.equal(Object.hasOwn(actual,'operation'),false);
 for(const bad of [{...req,peer:'node'},{...req,operation:'COMMIT'},{...req,accountId:id(26)},{...req,nonce:'bad'},{...req,sessionId:'bad'}])await assert.rejects(issue({},bad));
});
test('request mutation during authorization cannot affect signed scope or node binding',async()=>{
 const r={...req};const p=await issue({authorizeScope:async()=>{r.channel=id(999);r.sessionId=id(998);return receipt}},r);
 assert.ok(p.message.includes('|'+req.channel+'|'));assert.ok(p.message.includes('|'+req.sessionId+'|'));
});
test('caller abort after scoped read denies signature',async()=>{const c=new AbortController();await assert.rejects(issue({authorizeScope:async()=>{c.abort();return receipt}},req,c.signal))});
test('no HTTP fallback after unavailable narrow RPC; invalid body and oversized receipt denied',async()=>{
 for(const bad of [new Response('',{status:403}),new Response('x'.repeat(4097)),new Response('malformed')]){
  let n=0;const {handler}=make({fetchOverride:async()=>{n++;return bad}});assert.equal((await handler(request())).status,403);assert.equal(n,1);
 }
});
test('scope helper only accepts two fixed RPC paths and exact input',async()=>{
 assert.throws(()=>createScopeAuthorityRpc({kind:'commit',publishableKey:KEY}));
 let n=0;const fn=createScopeAuthorityRpc({kind:'native',publishableKey:KEY,fetchImpl:async()=>{n++;return Response.json(identity)}});
 await assert.rejects(fn({token:TOKEN,request:{clientId:req.clientId,challenge:req.nonce,operation:'commit'}}));
 await assert.rejects(fn({token:'bad',request:{clientId:req.clientId,challenge:req.nonce}}));
 const c=new AbortController();c.abort();await assert.rejects(fn({token:TOKEN,request:{clientId:req.clientId,challenge:req.nonce},signal:c.signal}));assert.equal(n,0);
});
test('live server configuration uses independent key pins; closed or invalid guided pin leaves normal identity unchanged',async()=>{
 async function cfg(pair){const pub=await crypto.subtle.exportKey('spki',pair.publicKey),priv=await crypto.subtle.exportKey('pkcs8',pair.privateKey);return {pub:Buffer.from(pub).toString('base64'),priv:Buffer.from(priv).toString('base64'),pin:Buffer.from(await crypto.subtle.digest('SHA-256',pub)).toString('hex')}}
 const a=await cfg(kp),b=await cfg(guided);
 const env={IBERFIT_CL360_BINDING_ENABLED:'true',SUPABASE_URL:URL,IBERFIT_CL360_BINDING_PKCS8:a.priv,IBERFIT_CL360_BINDING_SPKI:a.pub,IBERFIT_CL360_BINDING_PIN_SHA256:a.pin,IBERFIT_CL360_BINDING_PUBLISHABLE_KEY:KEY,IBERFIT_CL360_GUIDED_AUTHORITY_ENABLED:'true',IBERFIT_CL360_GUIDED_QA_CLIENT_ID:req.clientId,IBERFIT_CL360_GUIDED_PKCS8:b.priv,IBERFIT_CL360_GUIDED_SPKI:b.pub,IBERFIT_CL360_GUIDED_PIN_SHA256:b.pin};
 const fetchImpl=async url=>Response.json(url.endsWith('/iberfit_native_binding_authority_v1')?identity:receipt);
 const configure=()=>createConfiguredNativeBindingHandler({getEnv:n=>env[n],fetchImpl,clock:()=>NOW});
 let h=await configure();assert.equal((await h(request())).status,200);
 env.IBERFIT_CL360_GUIDED_PIN_SHA256=a.pin;env.IBERFIT_CL360_GUIDED_SPKI=a.pub;env.IBERFIT_CL360_GUIDED_PKCS8=a.priv;h=await configure();assert.equal((await h(request())).status,403);
 assert.equal((await h(request({clientId:req.clientId,challenge:req.nonce}))).status,200);
});
