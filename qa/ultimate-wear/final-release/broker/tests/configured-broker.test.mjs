import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {configureCaptureBroker} from '../server/configured-broker.mjs';
const origin='https://m26-canary.iberfit.cl';
const options=()=>new Request(origin,{method:'OPTIONS',headers:{origin,'access-control-request-method':'POST'}});
function config(){
 const env={IBERFIT_CAPTURE_BROKER_ENABLED:'true',SUPABASE_URL:'https://gjztkdwfmunnzhtvxrsu.supabase.co',IBERFIT_CAPTURE_BROKER_PUBLISHABLE_KEY:'sb_publishable_testsynthetic',
  IBERFIT_CAPTURE_BROKER_DATABASE_URL:'postgresql://iberfit_capture_login:'+('x'.repeat(40))+'@db.gjztkdwfmunnzhtvxrsu.supabase.co:5432/postgres'};
 for(const prefix of ['IBERFIT_CAPTURE_GRANT','IBERFIT_CAPTURE_RECEIPT']){
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  env[prefix+'_PKCS8']=privateKey.export({format:'der',type:'pkcs8'}).toString('base64url');
  env[prefix+'_PIN_SHA256']=createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex');
 }
 let calls=0,opts;
 return {env,makePool:o=>{calls++;opts=o;return {connect:async()=>{throw Error('NO_NETWORK')}}},get calls(){return calls},get opts(){return opts}};
}
test('explicit QA config gives strict dedicated TLS pool; no external call at initialization',async()=>{
 const f=config();const handler=configureCaptureBroker({getEnv:k=>f.env[k],makePool:f.makePool});
 assert.equal(f.calls,1);assert.equal(f.opts.max,2);assert.equal(f.opts.ssl.rejectUnauthorized,true);assert.equal((await handler(options())).status,204);
});
for(const name of ['disabled','production','postgres-login','wrong-host','ssl-override','wrong-pin','same-signer','default-db-url']){
 test('fail closed: '+name,async()=>{
  const f=config(),e=f.env;
  if(name==='disabled')e.IBERFIT_CAPTURE_BROKER_ENABLED='false';
  if(name==='production')e.SUPABASE_URL='https://pjhmrhejsoofmouedavw.supabase.co';
  if(name==='postgres-login')e.IBERFIT_CAPTURE_BROKER_DATABASE_URL=e.IBERFIT_CAPTURE_BROKER_DATABASE_URL.replace('iberfit_capture_login','postgres');
  if(name==='wrong-host')e.IBERFIT_CAPTURE_BROKER_DATABASE_URL=e.IBERFIT_CAPTURE_BROKER_DATABASE_URL.replace('gjztkdwfmunnzhtvxrsu','pjhmrhejsoofmouedavw');
  if(name==='ssl-override')e.IBERFIT_CAPTURE_BROKER_DATABASE_URL+='?sslmode=disable';
  if(name==='wrong-pin')e.IBERFIT_CAPTURE_GRANT_PIN_SHA256='0'.repeat(64);
  if(name==='same-signer'){e.IBERFIT_CAPTURE_RECEIPT_PKCS8=e.IBERFIT_CAPTURE_GRANT_PKCS8;e.IBERFIT_CAPTURE_RECEIPT_PIN_SHA256=e.IBERFIT_CAPTURE_GRANT_PIN_SHA256;}
  if(name==='default-db-url'){e.SUPABASE_DB_URL=e.IBERFIT_CAPTURE_BROKER_DATABASE_URL;delete e.IBERFIT_CAPTURE_BROKER_DATABASE_URL}
  const handler=configureCaptureBroker({getEnv:k=>e[k],makePool:f.makePool});
  assert.equal(f.calls,0);assert.equal((await handler(options())).status,503);
 });
}

test('enrollment-only QA constructs dedicated pool but conflicting switches fail closed',async()=>{
 const f=config();f.env.IBERFIT_CAPTURE_BROKER_ENABLED='false';f.env.IBERFIT_CAPTURE_BROKER_ENROLLMENT_ONLY='true';
 assert.equal((await configureCaptureBroker({getEnv:k=>f.env[k],makePool:f.makePool})(options())).status,204);
 assert.equal(f.calls,1);
 f.env.IBERFIT_CAPTURE_BROKER_ENABLED='true';
 assert.equal((await configureCaptureBroker({getEnv:k=>f.env[k],makePool:f.makePool})(options())).status,503);
 assert.equal(f.calls,1);
 f.env.IBERFIT_CAPTURE_BROKER_ENABLED='false';f.env.SUPABASE_URL='https://pjhmrhejsoofmouedavw.supabase.co';
 assert.equal((await configureCaptureBroker({getEnv:k=>f.env[k],makePool:f.makePool})(options())).status,503);
 assert.equal(f.calls,1);
});

test('startup reports only fixed configuration labels; callback cannot affect availability',async()=>{
 const f=config(),labels=[];
 f.env.IBERFIT_CAPTURE_BROKER_ENABLED='false';f.env.IBERFIT_CAPTURE_BROKER_ENROLLMENT_ONLY='true';
 const handler=configureCaptureBroker({getEnv:k=>f.env[k],makePool:f.makePool,onConfiguration:s=>{labels.push(s);throw Error('LOG_FAILURE')}});
 assert.equal((await handler(options())).status,204);
 assert.deepEqual(labels,['ENROLLMENT_READY']);
 f.env.IBERFIT_CAPTURE_RECEIPT_PIN_SHA256='0'.repeat(64);
 const denied=configureCaptureBroker({getEnv:k=>f.env[k],makePool:f.makePool,onConfiguration:s=>labels.push(s)});
 assert.equal((await denied(options())).status,503);
 assert.deepEqual(labels,['ENROLLMENT_READY','RECEIPT_SIGNER_PUBLIC_PIN','RECEIPT_SIGNER']);
});

test('wrong named curve rejected even with a matching SHA256 public pin',async()=>{
 const f=config(),{privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'secp384r1'});
 f.env.IBERFIT_CAPTURE_GRANT_PKCS8=privateKey.export({format:'der',type:'pkcs8'}).toString('base64url');
 f.env.IBERFIT_CAPTURE_GRANT_PIN_SHA256=createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex');
 const labels=[];const handler=configureCaptureBroker({getEnv:k=>f.env[k],makePool:f.makePool,onConfiguration:x=>labels.push(x)});
 assert.equal((await handler(options())).status,503);assert.equal(f.calls,0);assert.deepEqual(labels,['GRANT_SIGNER_PUBLIC_PIN','GRANT_SIGNER']);
});

test('production is explicit and refuses QA URL, QA DB and QA browser origin',async()=>{
 const prod='pjhmrhejsoofmouedavw',qa='gjztkdwfmunnzhtvxrsu',f=config();
 const productionOrigin='https://app.iberfit.cl',preflight=()=>new Request(productionOrigin,{method:'OPTIONS',headers:{origin:productionOrigin,'access-control-request-method':'POST'}});
 const handle=()=>configureCaptureBroker({projectRef:prod,getEnv:k=>f.env[k],makePool:f.makePool});
 assert.equal((await handle()(preflight())).status,503);assert.equal(f.calls,0);
 f.env.SUPABASE_URL=f.env.SUPABASE_URL.replace(qa,prod);
 assert.equal((await handle()(preflight())).status,503);assert.equal(f.calls,0);
 f.env.IBERFIT_CAPTURE_BROKER_DATABASE_URL=f.env.IBERFIT_CAPTURE_BROKER_DATABASE_URL.replace(qa,prod);
 const h=handle();assert.equal(f.calls,1);
 const response=await h(preflight());assert.equal(response.status,204);assert.equal(response.headers.get('access-control-allow-origin'),productionOrigin);
 assert.equal((await h(options())).status,403);
 assert.equal((await configureCaptureBroker({getEnv:k=>f.env[k],makePool:f.makePool})(options())).status,503);
 assert.throws(()=>configureCaptureBroker({projectRef:'invalid',getEnv:k=>f.env[k],makePool:f.makePool}));
});
