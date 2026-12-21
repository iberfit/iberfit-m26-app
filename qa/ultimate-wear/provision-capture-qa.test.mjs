import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateKey,createPublicKey,createHash} from 'node:crypto';
import {QA_REF,NAMES,provisionCaptureQa,scramVerifier} from './provision-capture-qa.mjs';
const token='test-management-token-1234567890',publishableKey='sb_publishable_testkey_1234567890';
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
function mock({existing=false,dbSafe=true,failSecret=false}={}){
 let secrets=[],calls=[],sql=[];
 return {calls,sql,get secrets(){return secrets},fetch:async(url,opts)=>{
  calls.push([url,opts.method??'GET']);
  if(url.endsWith('/auth/v1/settings'))return response({});
  assert.ok(url.startsWith('https://api.supabase.com/v1/projects/'+QA_REF+'/'));
  assert.equal(opts.redirect,'error');
  if(url.endsWith('/secrets')){
   if(opts.method==='GET')return response(existing?[{name:NAMES[0]}]:secrets.map(x=>({name:x.name})));
   if(failSecret)return response({},500);
   secrets=JSON.parse(opts.body);return response({},201);
  }
  const body=JSON.parse(opts.body);sql.push(body);
  return response(body.query.startsWith('SELECT')?[{safe:dbSafe}]:[]);
 }};
}
test('QA-only guard refuses all other project refs before contacting network',async()=>{
 for(const projectRef of [undefined,'pjhmrhejsoofmouedavw','other'])
 await assert.rejects(provisionCaptureQa({projectRef,token,publishableKey,fetchImpl:()=>{throw Error('no network')}}),/QA_ONLY/);
});
test('creates distinct signing pins, stores secrets only via QA API, never enables capture',async()=>{
 const m=mock(),e=await provisionCaptureQa({projectRef:QA_REF,token,publishableKey,fetchImpl:m.fetch});
 assert.equal(e.activated,false);assert.equal(e.loginScoped,true);assert.notEqual(e.grant.sha256,e.receipt.sha256);
 const values=Object.fromEntries(m.secrets.map(s=>[s.name,s.value]));
 assert.deepEqual(m.secrets.map(x=>x.name),NAMES);
 assert.equal(values.IBERFIT_CAPTURE_BROKER_ENABLED,'false');
 const url=new URL(values.IBERFIT_CAPTURE_BROKER_DATABASE_URL);assert.equal(url.hostname,'db.'+QA_REF+'.supabase.co');assert.equal(url.username,'iberfit_capture_login');
 assert.match(url.password,/^[a-f0-9]{64}$/);
 for(const [prefix,proof] of [['IBERFIT_CAPTURE_GRANT',e.grant],['IBERFIT_CAPTURE_RECEIPT',e.receipt]]){
  const pk=createPrivateKey({key:Buffer.from(values[prefix+'_PKCS8'],'base64url'),format:'der',type:'pkcs8'});
  const pub=createPublicKey(pk).export({format:'der',type:'spki'});
  assert.equal(pub.toString('base64'),proof.spki);assert.equal(createHash('sha256').update(pub).digest('hex'),proof.sha256);
  assert.equal(values[prefix+'_PIN_SHA256'],proof.sha256);
  assert.ok(!JSON.stringify(e).includes(values[prefix+'_PKCS8']));
 }
 const ddl=m.sql.find(x=>x.query.startsWith('BEGIN;')).query;
 assert.match(ddl,/PASSWORD 'SCRAM-SHA-256\$16384:/);assert.ok(!ddl.includes(url.password));
 assert.match(ddl,/NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS/);
 assert.match(ddl,/WITH ADMIN FALSE, SET TRUE, INHERIT FALSE/);
 assert.equal(m.sql.filter(x=>x.query.startsWith('BEGIN;')).length,1);
});
test('preexisting configuration or unsafe QA state blocks every write',async()=>{
 for(const opts of [{existing:true},{dbSafe:false}]){
  const m=mock(opts);
  await assert.rejects(provisionCaptureQa({projectRef:QA_REF,token,publishableKey,fetchImpl:m.fetch}),/CAPTURE_PROVISION_(ALREADY_PRESENT|DB_PREFLIGHT)/);
  assert.equal(m.secrets.length,0);assert.equal(m.sql.filter(x=>x.query.startsWith('BEGIN;')).length,0);
 }
});
test('uncertain secret upload prevents role creation and never retries',async()=>{
 const m=mock({failSecret:true});
 await assert.rejects(provisionCaptureQa({projectRef:QA_REF,token,publishableKey,fetchImpl:m.fetch}),/HTTP_SECRETS_POST_500/);
 assert.equal(m.sql.filter(x=>x.query.startsWith('BEGIN;')).length,0);
 assert.equal(m.calls.filter(([u,m])=>u.endsWith('/secrets')&&m==='POST').length,1);
});
test('SCRAM verifier format and deterministic salt',()=>{
 const password='a'.repeat(64),salt=Buffer.alloc(16,7);
 const a=scramVerifier(password,salt);
 assert.equal(a,scramVerifier(password,salt));assert.match(a,/^SCRAM-SHA-256\$16384:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
 assert.ok(!a.includes(password));assert.throws(()=>scramVerifier('weak',salt),/PASSWORD_INVALID/);
});
