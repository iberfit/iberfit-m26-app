// One-time QA-only provisioning. Secrets are generated inside the protected
// Actions process, never printed or written to its filesystem.
import {randomBytes,generateKeyPairSync,createHash,createHmac,pbkdf2Sync} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
export const QA_REF='gjztkdwfmunnzhtvxrsu';
export const BRANCH='review/ultimate-wear-qa-package-20261220';
const BASE='https://api.supabase.com/v1/projects/'+QA_REF;
export const NAMES=Object.freeze(['IBERFIT_CAPTURE_BROKER_ENABLED','IBERFIT_CAPTURE_BROKER_DATABASE_URL','IBERFIT_CAPTURE_BROKER_PUBLISHABLE_KEY','IBERFIT_CAPTURE_GRANT_PKCS8','IBERFIT_CAPTURE_GRANT_PIN_SHA256','IBERFIT_CAPTURE_RECEIPT_PKCS8','IBERFIT_CAPTURE_RECEIPT_PIN_SHA256']);
const check=(v,code)=>{if(!v)throw Error(code)};
const hash=b=>createHash('sha256').update(b).digest();
const hmac=(key,input)=>createHmac('sha256',key).update(input).digest();
export function scramVerifier(password,salt=randomBytes(16),iterations=16384){
 check(typeof password==='string'&&/^[a-f0-9]{64}$/.test(password)&&Buffer.isBuffer(salt)&&salt.length===16&&iterations===16384,'CAPTURE_PASSWORD_INVALID');
 const salted=pbkdf2Sync(password,salt,iterations,32,'sha256');
 try{return 'SCRAM-SHA-256$'+iterations+':'+salt.toString('base64')+'$'+hash(hmac(salted,'Client Key')).toString('base64')+':'+hmac(salted,'Server Key').toString('base64');}
 finally{salted.fill(0);}
}
function keypair(){
 const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const pub=publicKey.export({format:'der',type:'spki'}),priv=privateKey.export({format:'der',type:'pkcs8'});
 try{return {spki:pub.toString('base64'),pin:hash(pub).toString('hex'),private:priv.toString('base64url')};}
 finally{priv.fill(0);}
}
const PRE=`SELECT public.iberfit_environment()->>'environment'='QA'
 AND current_user='postgres'
 AND (SELECT count(*) FROM iberfit_capture_authority.activation)=1
 AND EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT ever_opened)
 AND NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 AND NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.devices)
 AND NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.unstarted_tombstones)
 AND NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.enrollment_challenges)
 AND NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.device_sessions)
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='iberfit_capture_login')
 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='iberfit_capture_worker' AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR rolinherit))
 AND NOT EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member WHERE r.rolname='iberfit_capture_worker' AND NOT(m.roleid=r.oid AND m.member=current_user::regrole AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
 AND (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('iberfit_capture_authority','iberfit_capture_broker') AND has_function_privilege('iberfit_capture_worker',p.oid,'EXECUTE'))=5
 AND NOT EXISTS(SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_%' AND a.grantee=0 AND a.privilege_type='CREATE')
 AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_%' AND EXISTS(SELECT 1 FROM aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE a.grantee=0 AND a.privilege_type='USAGE') AND EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
 AS safe;`;
const POST=`SELECT public.iberfit_environment()->>'environment'='QA'
 AND EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT ever_opened)
 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='iberfit_capture_login' AND rolcanlogin AND NOT(rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR rolinherit) AND rolconnlimit=6)
 AND EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='iberfit_capture_worker'::regrole AND member='iberfit_capture_login'::regrole AND NOT admin_option AND NOT inherit_option AND set_option)
 AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member='iberfit_capture_login'::regrole AND roleid<>'iberfit_capture_worker'::regrole)
 AND NOT pg_has_role('iberfit_capture_login','postgres','MEMBER')
 AND NOT pg_has_role('iberfit_capture_login','service_role','MEMBER')
 AND NOT pg_has_role('iberfit_capture_login','authenticated','MEMBER')
 AND NOT pg_has_role('iberfit_capture_login','anon','MEMBER')
 AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('iberfit_capture_authority','iberfit_capture_broker') AND c.relkind='r' AND has_table_privilege('iberfit_capture_login',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('iberfit_capture_authority','iberfit_capture_broker') AND has_function_privilege('iberfit_capture_login',p.oid,'EXECUTE'))
 AS safe;`;
export async function provisionCaptureQa({projectRef,token,publishableKey,fetchImpl=globalThis.fetch}={}){
 check(projectRef===QA_REF,'CAPTURE_PROVISION_QA_ONLY');
 check(typeof token==='string'&&token.length>=20&&typeof publishableKey==='string'&&/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(publishableKey),'CAPTURE_PROVISION_CONFIGURATION');
 async function api(path,method,body){
  check(['/database/query','/secrets'].includes(path),'CAPTURE_PROVISION_API');
  let response;
  try{response=await fetchImpl(BASE+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});}
  catch{throw Error('CAPTURE_PROVISION_TRANSPORT_'+method);}
  check(response.ok,'CAPTURE_PROVISION_HTTP_'+(path==='/secrets'?'SECRETS':'DATABASE')+'_'+method+'_'+response.status);
  try{return await response.json();}catch{if(method==='POST'&&path==='/secrets')return {};throw Error('CAPTURE_PROVISION_RESPONSE');}
 }
 // The Management API read-only role cannot inspect the private capture schema.
 // Use the exact fixed SELECT with the same postgres owner as the guarded DDL.
 const query=(sql,readOnly)=>{check(readOnly?sql===PRE||sql===POST:sql.startsWith('BEGIN; SET LOCAL lock_timeout='),'CAPTURE_PROVISION_QUERY_SCOPE');return api('/database/query','POST',{query:sql});};
 const verified=r=>Array.isArray(r)&&r.length===1&&r[0].safe===true;
 const names=async()=>{
  const list=await api('/secrets','GET');
  check(Array.isArray(list)&&list.every(x=>typeof x.name==='string'),'CAPTURE_PROVISION_SECRET_LIST');
  return new Set(list.map(x=>x.name));
 };
 let keyResponse;try{keyResponse=await fetchImpl('https://'+QA_REF+'.supabase.co/auth/v1/settings',{headers:{apikey:publishableKey},redirect:'error',signal:AbortSignal.timeout(10000)});}catch{throw Error('CAPTURE_PROVISION_QA_KEY_TRANSPORT');}
 check(keyResponse.ok,'CAPTURE_PROVISION_QA_KEY_REJECTED');
 check(verified(await query(PRE,true)),'CAPTURE_PROVISION_DB_PREFLIGHT');
 const before=await names();
 check(NAMES.every(n=>!before.has(n)),'CAPTURE_PROVISION_ALREADY_PRESENT');
 const password=randomBytes(32).toString('hex'),grant=keypair(),receipt=keypair();
 check(grant.pin!==receipt.pin,'CAPTURE_PROVISION_SIGNER_COLLISION');
 const values=['false','postgresql://iberfit_capture_login:'+password+'@db.'+QA_REF+'.supabase.co:5432/postgres',publishableKey,grant.private,grant.pin,receipt.private,receipt.pin];
 // No automatic destructive cleanup after an uncertain response. All stored
 // credentials are disabled and cannot be used until explicit later activation.
 // A rerun refuses partial/existing names or roles; operator inventories them.
 await api('/secrets','POST',NAMES.map((name,i)=>({name,value:values[i]})));
 const after=await names();
 check(NAMES.every(n=>after.has(n)),'CAPTURE_PROVISION_SECRET_READBACK');
 // Recheck state inside a transaction, fail closed on concurrent change.
 const verifier=scramVerifier(password);
 const ddl="BEGIN; SET LOCAL lock_timeout='5s'; SELECT pg_advisory_xact_lock(761260195); DO $guard$ BEGIN IF NOT ("+PRE.replace(/;$/,'')+") THEN RAISE EXCEPTION 'CAPTURE_PROVISION_STATE_DRIFT'; END IF; END $guard$; CREATE ROLE iberfit_capture_login LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 6 PASSWORD '"+verifier+"'; GRANT iberfit_capture_worker TO iberfit_capture_login WITH ADMIN FALSE, SET TRUE, INHERIT FALSE; ALTER ROLE iberfit_capture_login SET statement_timeout='5s'; ALTER ROLE iberfit_capture_login SET lock_timeout='2s'; ALTER ROLE iberfit_capture_login SET idle_in_transaction_session_timeout='15s'; ALTER ROLE iberfit_capture_login SET search_path=''; DO $post$ BEGIN IF NOT ("+POST.replace(/;$/,'')+") THEN RAISE EXCEPTION 'CAPTURE_PROVISION_ISOLATION_FAILED'; END IF; END $post$; COMMIT;";
 await query(ddl,false);
 check(verified(await query(POST,true)),'CAPTURE_PROVISION_ROLE_READBACK');
 return {schema:'iberfit.capture.qa-public-pins.v1',projectRef:QA_REF,activated:false,loginScoped:true,grant:{spki:grant.spki,sha256:grant.pin},receipt:{spki:receipt.spki,sha256:receipt.pin}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_EVENT_NAME==='push'&&process.env.GITHUB_REPOSITORY==='iberfit/iberfit-m26-app'&&process.env.GITHUB_REF_NAME===BRANCH&&process.env.GITHUB_ACTOR==='iberfit'&&process.env.GITHUB_RUN_ATTEMPT==='1','CAPTURE_PROVISION_RUN_CONTEXT');
  const evidence=await provisionCaptureQa({projectRef:process.env.CAPTURE_PROJECT_REF,token:process.env.SUPABASE_ACCESS_TOKEN,publishableKey:process.env.M26_SUPABASE_PUBLISHABLE_KEY});
  writeFileSync('CAPTURE_QA_PUBLIC_PINS.json',JSON.stringify(evidence,null,2)+'\n',{flag:'wx',mode:0o600});
  // Only public SPKI and fingerprints are printed.
  console.log('CAPTURE_QA_CREDENTIALS_PROVISIONED_DISABLED '+JSON.stringify(evidence));
 }catch(e){console.error(/^CAPTURE_PROVISION_[A-Z0-9_]+$/.test(e?.message)?e.message:'CAPTURE_PROVISION_FAILED');process.exitCode=1;}
}
