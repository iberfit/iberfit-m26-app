import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVerifiedContext} from '../server/verified-context.mjs';
const ref='gjztkdwfmunnzhtvxrsu',url='https://'+ref+'.supabase.co/auth/v1';
const subject='11111111-1111-4111-8111-111111111111',session='33333333-3333-4333-8333-333333333333',now=1800000000;
const raw=c=>Buffer.from(JSON.stringify(c)).toString('base64url');
const jwt=c=>[raw({alg:'ES256'}),raw(c),'signature'].join('.');
const claims={iss:url,aud:'authenticated',role:'authenticated',sub:subject,session_id:session,exp:now+100,iat:now-100,aal:'aal1',app_metadata:{role:'admin'},user_metadata:{clientId:'untrusted'}};
function setup(opts={}){
 const calls=[],db={async query(sql,args){calls.push({sql,args})}},fetchImpl=async (u,init)=>{
  assert.equal(u,url+'/user');assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.ok(init.signal);assert.equal(init.headers.authorization,'Bearer '+jwt({...claims,...opts.claims}));
  return new Response(JSON.stringify(opts.user??{id:subject,role:'authenticated',is_anonymous:false}),{status:opts.status??200});
 };
 const config={apiKey:'sb_publishable_test',clock:()=>now*1000,fetchImpl,...opts.config};
 return {calls,db,bind:createVerifiedContext(config),context:{token:jwt({...claims,...opts.claims})}};
}
test('verified Auth response, minimal transaction-local claims, no raw token or metadata in SQL',async()=>{const f=setup();await f.bind(f.db,f.context);assert.equal(f.calls.length,1);assert.match(f.calls[0].sql,/set_config\('request.jwt.claims',\$1,true\)/);const c=JSON.parse(f.calls[0].args[0]);assert.equal(c.sub,subject);assert.equal(c.session_id,session);assert.equal(c.role,'authenticated');assert.equal(c.user_metadata,undefined);assert.equal(c.app_metadata,undefined);assert.ok(!f.calls[0].args.includes(f.context.token))});
for(const [name,opts] of Object.entries({'bad issuer':{claims:{iss:'https://other.example/auth/v1'}},'wrong role':{claims:{role:'service_role'}},'expired':{claims:{exp:now}},'future token':{claims:{iat:now+61}},'anon':{claims:{is_anonymous:true}},'wrong audience':{claims:{aud:'anon'}},'missing session':{claims:{session_id:null}},'invalid assurance':{claims:{aal:'aal3'}},'auth denial':{status:401},'different subject':{user:{id:session,role:'authenticated'}},'anonymous auth user':{user:{id:subject,role:'authenticated',is_anonymous:true}},'wrong auth user role':{user:{id:subject,role:'admin'}}})){
 test('reject '+name,async()=>{const f=setup(opts);await assert.rejects(f.bind(f.db,f.context));assert.equal(f.calls.length,0)});
}
test('invalid public key and service role rejected',()=>{assert.throws(()=>createVerifiedContext({apiKey:'sb_secret_test'}));assert.throws(()=>createVerifiedContext({apiKey:jwt({role:'service_role',ref})}));assert.throws(()=>createVerifiedContext({apiKey:jwt({role:'anon',ref:'wrong'})}));});
test('oversized response denied',async()=>{const f=setup({user:{id:subject,role:'authenticated',pad:'x'.repeat(70000)}});await assert.rejects(f.bind(f.db,f.context));assert.equal(f.calls.length,0)});

test('production Auth verifies only production JWT and rejects QA before network or SQL',async()=>{
 const projectRef='pjhmrhejsoofmouedavw',issuer='https://'+projectRef+'.supabase.co/auth/v1';
 const calls=[],db={async query(sql,args){calls.push({sql,args})}};let fetches=0;
 const bind=createVerifiedContext({projectRef,apiKey:'sb_publishable_test',clock:()=>now*1000,fetchImpl:async u=>{
  fetches++;assert.equal(u,issuer+'/user');return new Response(JSON.stringify({id:subject,role:'authenticated',is_anonymous:false}));
 }});
 await assert.rejects(bind(db,{token:jwt(claims)}));assert.equal(fetches,0);assert.equal(calls.length,0);
 await bind(db,{token:jwt({...claims,iss:issuer})});assert.equal(fetches,1);assert.equal(JSON.parse(calls[0].args[0]).iss,issuer);
});
