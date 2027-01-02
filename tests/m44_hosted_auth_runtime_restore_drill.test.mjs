import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const path='scripts/ops/m44_hosted_auth_runtime_restore_drill.sh';
const script=readFileSync(path,'utf8');
const probe=readFileSync('scripts/ops/m44_isolated_auth_roundtrip.mjs','utf8');
const denial=more=>spawnSync('bash',[path,'/nonexistent'],{
 env:{PATH:process.env.PATH,GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',
 GITHUB_REPOSITORY:'iberfit/iberfit-m26-app',
 M44_AUTH_RUNTIME_DRILL_ENABLED:'true',PGHOST:'127.0.0.1',PGPORT:'5432',
 PGUSER:'supabase_admin',PGDATABASE:'iberfit_recovery_test',
 PGPASSWORD:'a'.repeat(64),RUNNER_TEMP:'/tmp/fixture',
 ...more},encoding:'utf8',timeout:3000
});
test('Hosted recovery proof always fails outside isolated restored PG17 context',()=>{
 for(const e of [
 {GITHUB_ACTIONS:'false'},{RUNNER_OS:'Windows'},
 {GITHUB_REPOSITORY:'other/repo'},
 {M44_AUTH_RUNTIME_DRILL_ENABLED:'false'},
 {PGHOST:'db.pjhmrhejsoofmouedavw.supabase.co'},
 {PGDATABASE:'postgres'}, {PGPASSWORD:'x'},
 {SUPABASE_ACCESS_TOKEN:'never-expose'},
 {IBERFIT_PROD_DATABASE_URL:'postgres://prod.invalid/db'},
 {SUPABASE_SERVICE_ROLE_KEY:'never-expose'},
 {SUPABASE_DB_URL:'postgres://prod.invalid/db'},
 {DATABASE_URL:'postgres://prod.invalid/db'},
 {IBERFIT_BACKUP_PASSPHRASE:'never-expose'}
 ]){
  const r=denial(e);assert.notEqual(r.status,0);
  assert.match(r.stderr,/M44_AUTH_RUNTIME_DRILL_(?:RUNNER_INVALID|LOCAL_DATABASE_INVALID|RESTORE_PATH_INVALID|LIVE_CREDENTIALS_FORBIDDEN)/);
  assert.doesNotMatch(r.stdout+r.stderr,/never-expose|postgres:\/\/prod/);
 }
});
test('operational recovery is always an internal Docker network and disposable clone',()=>{
 assert.match(script,/docker network create --internal/);
 assert.match(script,/--template=iberfit_recovery_test/);
 assert.match(script,/clone=iberfit_m44_hosted_auth_runtime_test/);
 assert.match(script,/current_database\(\)<>'iberfit_m44_hosted_auth_runtime_test'/);
 assert.match(script,/docker network connect --alias m44db/);
 assert.match(script,/axllent\/mailpit:v1\.27\.2/);
 assert.match(script,/supabase\/gotrue:v2\.198\.0/);
 assert.match(script,/GOTRUE_JWT_KEYS/);
 assert.match(script,/DELETE FROM auth\.refresh_tokens;/);
 assert.match(script,/DELETE FROM auth\.sessions;/);
 assert.match(script,/trap cleanup EXIT/);
 assert.match(script,/docker rm -f/);
 assert.match(script,/docker network rm/);
 assert.match(script,/dropdb --if-exists --force/);
 assert.doesNotMatch(script,/--publish[= ]/);
 assert.doesNotMatch(script,/DELETE FROM auth\.(?:users|identities|mfa_factors)/);
 assert.doesNotMatch(script,/platformRecoveryVerified=true/);
});
test('synthetic recovery probe checks hosted auth SMTP ES256 and token rotation',()=>{
 for(const endpoint of ["/health","/signup","/verify","/api/v1/messages","/token?grant_type=password","/token?grant_type=refresh_token","/.well-known/jwks.json","/logout"])
  assert.ok(probe.includes(endpoint),endpoint);
 assert.match(probe,/header\.alg!=='ES256'/);
 assert.match(probe,/verify\('sha256'/);
 assert.match(probe,/@gmail\.com/);
 assert.match(probe,/REVOKED_REFRESH_ACCEPTED/);
 assert.doesNotMatch(probe,/SUPABASE_ACCESS_TOKEN|https:\/\/app\.iberfit\.cl|service_role/);
});
test('no real Hosted Auth restoration is inferred from the synthetic fixture',()=>{
 assert.match(script,/M44_HOSTED_PLATFORM_AND_EDGE_RUNTIME_NOT_CERTIFIED/);
 assert.match(script,/M44_ISOLATED_GOTRUE_ES256_SMTP_AUTH_ROUNDTRIP_VERIFIED_ONLY/);
 assert.match(probe,/M44_ISOLATED_GOTRUE_NEW_ES256_SIGNUP_SMTP_REFRESH_LOGOUT_PASS/);
});

test('SMTP uses fresh random material; HTTP exemptions stay internal-only; parser bounded',()=>{
 assert.match(script,/GOTRUE_SMTP_PASS="\$\(openssl rand -hex 32\)"/);
 assert.ok(script.includes('-e GOTRUE_SMTP_PASS'));
 assert.doesNotMatch(script,/GOTRUE_SMTP_PASS=only-local/);
 assert.equal((probe.match(/NOSONAR: isolated internal-only recovery test|NOSONAR: same isolated network/g)||[]).length,2);
 assert.match(probe,/s\.length>200000/);
 assert.match(probe,/start\+2048/);
 assert.doesNotMatch(probe,/\.matchAll\(/);
});

test('GoTrue recovery clone forwards guarded SQL transaction via Docker stdin',()=>{
 assert.match(script,/pg\(\)\{ docker run --rm -i --network host/u);
 assert.match(script,/pg psql -X -q -v ON_ERROR_STOP=1 -d "\$clone"/u);
 assert.match(script,/<<'SQL' \|\| fail CLONE_AUTH_INVALIDATION_FAILED/u);
 assert.match(script,/DELETE FROM auth\.refresh_tokens;/u);
 assert.match(script,/DELETE FROM auth\.sessions;/u);
 assert.match(script,/OLD_SESSIONS_REMAIN/u);
 assert.match(script,/ORIGINAL_RESTORED_AUTH_CHANGED/u);
 assert.match(script,/PGOPTIONS='-csearch_path=auth' pg psql/);
 assert.match(script,/docker run --rm -i --network host.* -e PGOPTIONS postgres:17-alpine/);
 assert.match(script,/to_regclass\('sessions'\)='auth.sessions'::regclass/);
 assert.match(script,/current_schema\(\)='auth'/);
 assert.match(script,/current_setting\('search_path'\)='auth'/);
 assert.match(script,/M44_ISOLATED_GOTRUE_AUTH_SCHEMA_ROUTING_VERIFIED_ONLY/);
 assert.match(script,/CLONE_AUTH_SCHEMA_ROUTING_NOT_EFFECTIVE/);
 assert.match(script,/options=-csearch_path%3Dauth/);
 assert.match(script,/-e GOTRUE_DB_DRIVER=postgres -e DB_NAMESPACE=auth/);
 assert.doesNotMatch(script,/ALTER ROLE supabase_admin (?:IN DATABASE|SET search_path)/);
});


test('real Auth disaster script passes Bash syntax validation',()=>{
 const result=spawnSync('bash',['-n',path],{encoding:'utf8',timeout:3000});
 assert.equal(result.status,0,result.stderr);
});
test('probe failure output remains bounded and redacted',()=>{
 assert.match(script,/safe_failure="\$\(grep -Eom1/);
 assert.match(script,/M44_AUTH_PROBE_\[A-Z0-9_\]/);
 assert.match(script,/M44_AUTH_PROBE_UNKNOWN_ERROR/);
 assert.match(script,/fail HOSTED_AUTH_SMTP_ROUNDTRIP_FAILED/);
 assert.doesNotMatch(script,/cat "\$scratch\/http-private.log"|tee .*http-private.log/);
});

test('500 signup errors expose fixed codes, never private GoTrue logs',()=>{
 assert.match(probe,/reply\?\.msg/);
 for(const code of ['DB_WRITE','SMTP_DELIVERY','JWT_SIGNING','DB_PERMISSION'])
  assert.ok(probe.includes("category='"+code+"'"));
 assert.match(script,/docker logs --since "\$probe_started" "\$auth" > "\$scratch\/gotrue-failure-private\.log" 2>&1 \|\| true/);
 assert.match(script,/M44_AUTH_RUNTIME_PRIVATE_CAUSE_/);
 assert.match(script,/log_reason=UNCLASSIFIED/);
 assert.doesNotMatch(script,/cat "\$scratch\/gotrue-failure-private\.log"|tee .*gotrue-failure-private/);
 assert.doesNotMatch(probe,/console\.log\(hint\)|console\.error\(hint\)/);
});

test('isolated GoTrue SMTP requires verified STARTTLS and ephemeral trust root',()=>{
 assert.match(script,/openssl req -x509 -newkey rsa:2048/);
 assert.match(script,/subjectAltName=DNS:iberfit-m44-smtp-isolated/);
 assert.match(script,/MP_SMTP_REQUIRE_STARTTLS=true/);
 assert.match(script,/MP_SMTP_TLS_CERT=\/certs\/smtp-cert.pem/);
 assert.match(script,/MP_SMTP_TLS_KEY=\/certs\/smtp-private.key/);
 assert.match(script,/SSL_CERT_FILE=\/certs\/smtp-ca.pem/);
 assert.match(script,/MP_DISABLE_VERSION_CHECK=true/);
 assert.doesNotMatch(script,/MP_SMTP_AUTH_ALLOW_INSECURE/);
 assert.match(probe,/250-STARTTLS/);
 assert.match(probe,/EHLO m44-recovery\.local/);
 assert.ok(script.includes('"$scratch/m44-smtp-private.key"'));
 assert.ok(script.includes('"$scratch/m44-smtp-cert.pem"'));
 assert.doesNotMatch(script,/--publish[= ]/);
});

test('SMTP readiness is checked internally without sending any message',()=>{
 assert.match(probe,/import \{connect\} from 'node:net'/);
 assert.match(probe,/async function waitSmtpReady\(\)/);
 assert.match(probe,/await waitSmtpReady\(\)/);
 assert.match(probe,/port:1025/);
 assert.ok(probe.includes('/^220[ -]/'));
 assert.match(probe,/LOCAL_SMTP_NOT_READY/);
 assert.match(probe,/redirect:'error'/);
 assert.doesNotMatch(probe,/https:\/\/iberfit-m44-smtp/);
 for(const category of ['SMTP_AUTH','SMTP_CONNECT','SMTP_TLS','SMTP_SEND'])
  assert.ok(script.includes('log_reason='+category));
 assert.doesNotMatch(script,/cat "\$scratch\/gotrue-failure-private\.log"|tee .*gotrue-failure-private/);
});

test('premerge synthetic SMTP verifies STARTTLS and auth without Supabase',()=>{
 const source=readFileSync('scripts/ops/m44_smtp_tls_preflight.sh','utf8');
 assert.match(source,/docker network create --internal/);
 assert.match(source,/MP_SMTP_REQUIRE_STARTTLS=true/);
 assert.match(source,/python:3\.12-alpine python -/);
 assert.match(source,/smtp\.starttls\(context=context\)/);
 assert.match(source,/smtp\.login\('only-local','synthetic-local-only'\)/);
 assert.match(source,/M44_SYNTHETIC_SMTP_STARTTLS_AUTH_VERIFIED_ONLY/);
 assert.doesNotMatch(source,/SUPABASE_ACCESS_TOKEN|IBERFIT_PROD_DATABASE_URL|pg_dump/);
 assert.match(script,/--user "\$\(id -u\):\$\(id -g\)"/);
 const syntax=spawnSync('bash',['-n','scripts/ops/m44_smtp_tls_preflight.sh'],{encoding:'utf8',timeout:3000});
 assert.equal(syntax.status,0,syntax.stderr);
});
test('login failure is classified by bounded status and GoTrue codes, no raw data',()=>{
 assert.match(probe,/async function authFailure\(response,phase\)/);
 assert.match(probe,/NEW_SESSION_LOGIN/);
 assert.match(probe,/NEW_SESSION_REFRESH/);
 for(const code of ['EMAIL_NOT_CONFIRMED','INVALID_CREDENTIALS','DATABASE_ERROR','UNEXPECTED_FAILURE'])
  assert.ok(probe.includes(code),code);
 assert.match(probe,/CONFIRMATION_REJECTED_BY_AUTH/);
 assert.match(script,/M44_AUTH_RUNTIME_SQLSTATE_/);
 assert.match(script,/m44_classify_gotrue_missing_column\.mjs/);
 assert.match(script,/M44_AUTH_RUNTIME_42703_COLUMN_/);
 assert.match(script,/docker logs --since "\$probe_started" iberfit-m44-local-restore/);
 assert.match(script,/postgres-failure-private\.log/);
 assert.match(script,/M44_AUTH_PG42703_CANDIDATE_/);
 // The PostgreSQL log only runs in the SQLSTATE=42703 failure branch.
 assert.ok(script.indexOf('if [[ "$state" == 42703 ]]') < script.indexOf('postgres-failure-private.log'));
 assert.doesNotMatch(script,/cat "\$scratch\/postgres-failure-private\.log"|tee .*postgres-failure-private/);
 assert.match(script,/23502\|23503\|23505\|42501\|42703\|42P01\|42P10\|42883\|22023/);
 assert.match(script,/M44_AUTH_RUNTIME_SYNTHETIC_EMAIL_CONFIRMED_ONLY/);
 assert.match(script,/SYNTHETIC_EMAIL_CONFIRMATION_NOT_PERSISTED/);
 assert.match(script,/count\(email_confirmed_at\)=1/);
 assert.match(script,/auth\.users WHERE email LIKE 'm44-recovery-%@gmail\.com'/);
 assert.match(script,/--since "\$probe_started"/);
 assert.doesNotMatch(probe,/console\.(?:log|error)\((?:result|hint|response)/);
 assert.doesNotMatch(script,/cat "\$scratch\/gotrue-failure-private\.log"|tee .*gotrue-failure-private/);
});

test('isolated signup uses DNS-valid synthetic recipient with no external delivery',()=>{
 assert.match(probe,/m44-recovery-/);
 assert.doesNotMatch(probe,/@example\.invalid/);
 assert.match(script,/GOTRUE_SMTP_ADMIN_EMAIL=m44-recovery-sink@gmail\.com/);
 assert.match(script,/docker network create --internal/);
 assert.match(script,/axllent\/mailpit:v1\.27\.2/);
 assert.match(probe,/email_address_invalid/);
 assert.match(probe,/SYNTHETIC_SIGNUP_/);
 assert.match(probe,/known\.has\(code\)/);
 assert.doesNotMatch(probe,/console\.log\(reply\)|console\.error\(reply\)/);
});

const {generateKeyPairSync,sign,randomUUID}=await import('node:crypto');
const {verifySignature,assertRefreshDenied,verifySessionLifecycle}=await import('../scripts/ops/m44_isolated_auth_roundtrip.mjs');
const user='b0024d00-0000-4000-8000-000000000001';
const session='b0024d00-0000-4000-8000-000000000002';
const other='b0024d00-0000-4000-8000-000000000003';
const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key'};
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
function signed(claims={},header={}){
 const now=Math.floor(Date.now()/1000);
 const payload={iss:'http://m44-auth:9999',aud:'authenticated',role:'authenticated',aal:'aal1',
  sub:user,session_id:session,iat:now,exp:now+3600,...claims};
 const data=encode({alg:'ES256',kid:jwk.kid,...header})+'.'+encode(payload);
 return data+'.'+sign('sha256',Buffer.from(data),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
}
const keys=async()=>response({keys:[jwk]});
test('ES256 proof binds account, session, issuer, audience, assurance and bounded lifetime',async()=>{
 assert.equal(await verifySignature(signed(),user,session,keys),session);
 const now=Math.floor(Date.now()/1000);
 for(const claims of [{sub:other},{session_id:other},{iss:'foreign'},{aud:'foreign'},
  {aud:['authenticated','foreign']},{role:'anon'},{aal:'aal2'},{exp:now-1},{iat:now+120},
  {exp:now+7200},{exp:'future'}]){
  await assert.rejects(verifySignature(signed(claims),user,session,keys),/JWT_(IDENTITY|LIFETIME)_INVALID/);
 }
 await assert.rejects(verifySignature(signed({}, {alg:'HS256'}),user,session,keys),/JWT_NOT_REPLACEMENT_ES256/);
 await assert.rejects(verifySignature(signed(),user,session,async()=>response({keys:[jwk,jwk]})),/LOCAL_JWKS_INVALID/);
 const parts=signed().split('.');parts[1]=encode({unexpected:true});
 await assert.rejects(verifySignature(parts.join('.'),user,session,keys),/ISSUED_JWT_SIGNATURE_INVALID/);
});
test('revocation requires explicit invalidation, never arbitrary HTTP failures',async()=>{
 for(const [status,body] of [[400,{error_code:'refresh_token_not_found'}],[401,{msg:'Invalid Refresh Token: Already Used'}],[403,{error_code:'session_not_found'}]])
  await assert.doesNotReject(assertRefreshDenied(response(body,status)));
 for(const [status,body] of [[200,{}],[500,{error_code:'refresh_token_not_found'}],[429,{}],[503,{}],[400,{error_code:'validation_failed'}],[401,{msg:'Invalid login credentials'}],[404,{error_code:'session_not_found'}]])
  await assert.rejects(assertRefreshDenied(response(body,status)),/REVOKED_REFRESH_(ACCEPTED|NOT_PROVEN)/);
});
function lifecycle(options={}){
 const seen=[]; let refreshed=false,loggedOut=false;
 const request=async(url,opts={})=>{
  const p=new URL(url),payload=opts.body?JSON.parse(opts.body):null;
  if(p.pathname==='/.well-known/jwks.json')return keys();
  if(p.pathname==='/user')return response({id:options.userMismatch?other:user});
  if(p.pathname==='/logout'){loggedOut=true;return response({});}
  if(p.searchParams.get('grant_type')==='password')return response({user:{id:user},access_token:signed(),refresh_token:'initial'});
  if(loggedOut){seen.push(payload.refresh_token);return response({error_code:'refresh_token_not_found'},options.replayStatus??400);}
  if(refreshed)throw Error('unexpected refresh');
  refreshed=true;
  return response({user:{id:user},access_token:signed(options.sessionMismatch?{session_id:other}:{}),refresh_token:options.noRotation?'initial':'next'});
 };
 return {request,seen};
}
test('session lifecycle binds current user, rotates refresh token and verifies both tokens revoked',async()=>{
 const f=lifecycle();assert.equal(await verifySessionLifecycle({email:'fixture',password:randomUUID()},f.request),true);
 assert.deepEqual(f.seen,['next','initial']);
 for(const [options,code] of [[{sessionMismatch:true},'JWT_IDENTITY_INVALID'],[{noRotation:true},'NEW_SESSION_REFRESH_INVALID'],
  [{userMismatch:true},'SESSION_USER_MISMATCH'],[{replayStatus:500},'REVOKED_REFRESH_NOT_PROVEN'],[{replayStatus:200},'REVOKED_REFRESH_ACCEPTED']]){
  await assert.rejects(verifySessionLifecycle({email:'fixture',password:randomUUID()},lifecycle(options).request),new RegExp(code));
 }
});

test('real HTTP fixture is PR-only, uses isolated fresh synthetic data and owns its cleanup',()=>{
 const path='scripts/ops/m44_synthetic_auth_http.sh';
 const fixture=readFileSync(path,'utf8');
 const workflow=readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8').replace(/\r\n/g,'\n');
 assert.match(workflow,/name: Verify real isolated GoTrue HTTP signup and session revocation\n\s+if: github.event_name == 'pull_request'\n\s+timeout-minutes: 8/);
 assert.match(workflow,/run: bash scripts\/ops\/m44_synthetic_auth_http\.sh/);
 assert.equal((workflow.match(/- 'scripts\/ops\/m44_synthetic_auth_http\.sh'/g)||[]).length,2);
 assert.match(fixture,/GITHUB_EVENT_NAME:-.*pull_request/);
 assert.match(fixture,/docker network create --internal/);
 assert.match(fixture,/docker port "\$id"/);
 assert.match(fixture,/GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true/);
 assert.match(fixture,/GOTRUE_MFA_TOTP_ENROLL_ENABLED=true/);
 assert.match(fixture,/GOTRUE_MFA_TOTP_VERIFY_ENABLED=true/);
 assert.match(fixture,/node \/work\/probe\.mjs --extended-synthetic/);
 assert.match(fixture,/auth\.mfa_factors\)=0/);
 assert.match(fixture,/M44_SYNTHETIC_AUTH_HTTP_TOTP_AND_PASSWORD_RECOVERY_VERIFIED_ONLY/);
 assert.match(fixture,/supabase\/postgres:17\.6\.1\.147/);
 assert.match(fixture,/M44_SYNTHETIC_AUTH_HTTP_NATIVE_PG17_LAYOUT_VERIFIED/);
 assert.match(fixture,/M44_SYNTHETIC_AUTH_HTTP_PRIVATE_CAUSE_/);
 assert.doesNotMatch(fixture,/cat .*auth-private\.log|tee .*auth-private\.log/);
 assert.match(fixture,/supabase\/gotrue:v2\.198\.0/);
 assert.match(fixture,/MP_SMTP_REQUIRE_STARTTLS=true/);
 assert.match(fixture,/timeout 150s docker wait/);
 assert.match(fixture,/auth\.sessions\)=0/);
 assert.match(fixture,/docker rm -f "\$\{ids\[idx\]\}"/);
 assert.doesNotMatch(fixture,/--publish[= ]|--network host|iberfit_recovery_test|pg_dump|docker network connect/);
 assert.equal(spawnSync('bash',['-n',path],{encoding:'utf8'}).status,0);
 const refusal=spawnSync('bash',[path],{encoding:'utf8',env:{PATH:process.env.PATH,GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',
  GITHUB_REPOSITORY:'iberfit/iberfit-m26-app',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ID:'1',GITHUB_RUN_ATTEMPT:'1',RUNNER_TEMP:'/tmp'}});
 assert.equal(refusal.status,79);assert.match(refusal.stderr,/M44_SYNTHETIC_AUTH_HTTP_CONTEXT/);
});

const {totpCode,verifyMfaLifecycle,verifyPasswordRecovery,recoveryRedirect,safeUrl}=await import('../scripts/ops/m44_isolated_auth_roundtrip.mjs');
const totpVector='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
test('TOTP follows the published HOTP/TOTP time-counter vector and rejects malformed secrets',()=>{
 assert.equal(totpCode(totpVector,59000),'287082');
 assert.equal(totpCode(totpVector,1111111109000),'081804');
 assert.throws(()=>totpCode('not a base32 secret',59000),/TOTP_SECRET_INVALID/);
 assert.throws(()=>totpCode(totpVector,-1),/TOTP_SECRET_INVALID/);
});
function mfaFixture(options={}){
 let logins=0,attempts=0,removed=false,loggedOut=false;
 const factor='b0024d00-0000-4000-8000-000000000004';
 const challenge='b0024d00-0000-4000-8000-000000000005';
 const request=async(url,opts={})=>{
  const p=new URL(url),payload=opts.body?JSON.parse(opts.body):null;
  if(p.pathname==='/.well-known/jwks.json')return keys();
  if(p.pathname==='/user')return response({id:user});
  if(p.pathname==='/factors')return response({id:factor,type:'totp',totp:{secret:totpVector}});
  if(p.pathname.endsWith('/challenge'))return response({id:challenge});
  if(p.pathname.endsWith('/verify')){
   if(attempts++===0){
    assert.notEqual(payload.code,totpCode(totpVector,59000));
    return response({error_code:'mfa_verification_failed'},options.wrongStatus??400);
   }
   assert.equal(payload.code,totpCode(totpVector,59000));
   return response({access_token:signed({aal:options.noAal2?'aal1':'aal2'}),refresh_token:'mfa'});
  }
  if(p.pathname==='/factors/'+factor&&opts.method==='DELETE'){
   if(!removed){removed=true;return response({error_code:'insufficient_aal'},options.badUnenroll?200:403);}
   return response({});
  }
  if(p.pathname==='/logout'){loggedOut=true;return response({});}
  if(p.searchParams.get('grant_type')==='password'){
   const first=logins++===0;
   return response({user:{id:user},access_token:signed({session_id:first?session:other}),refresh_token:first?'first':'second'});
  }
  if(loggedOut&&p.searchParams.get('grant_type')==='refresh_token')return response({error_code:'refresh_token_not_found'},400);
  throw Error('unexpected fixture call');
 };
 return request;
}
test('MFA requires explicit wrong-code denial, AAL2 promotion and denial of password-only removal',async()=>{
 assert.equal(await verifyMfaLifecycle({email:'fixture',password:randomUUID()},mfaFixture(),()=>59000),user);
 for(const [options,code] of [[{wrongStatus:500},'MFA_WRONG_CODE_NOT_DENIED'],[{noAal2:true},'JWT_IDENTITY_INVALID'],[{badUnenroll:true},'MFA_AAL1_UNENROLL_NOT_DENIED']]){
  await assert.rejects(verifyMfaLifecycle({email:'fixture',password:randomUUID()},mfaFixture(options),()=>59000),new RegExp(code));
 }
});
const recoveryLink='http://m44-auth:9999/verify?token=synthetic-token&type=recovery';
const recoveryResponse=(fragment='type=recovery&access_token=fixture-access&refresh_token=fixture-refresh',origin='http://m44-auth:9999')=>new Response(null,{status:302,headers:{location:origin+'/#'+fragment}});
test('recovery links are scoped to local origin and recovery type; redirect must contain a clean token pair',()=>{
 assert.equal(safeUrl('http://m44-auth:9999/verify?token=signup&type=signup '+recoveryLink,'recovery').href,recoveryLink);
 assert.equal(safeUrl('http://m44-auth:9999/verify?token=signup&type=signup','recovery'),null);
 assert.equal(safeUrl('https://foreign.invalid/verify?token=x&type=recovery','recovery'),null);
 assert.deepEqual(recoveryRedirect(recoveryResponse()),{access_token:'fixture-access',refresh_token:'fixture-refresh'});
 for(const r of [recoveryResponse('type=signup&access_token=a&refresh_token=b'),recoveryResponse('type=recovery&access_token=a'),recoveryResponse('type=recovery&access_token=a&refresh_token=b&error=bad'),recoveryResponse(undefined,'https://foreign.invalid'),response({})])
  assert.throws(()=>recoveryRedirect(r),/RECOVERY_REDIRECT_INVALID/);
});
function recoveryFixture(old,options={}){
 let passwordNow=old,changed=false,loggedOut=false,loginNumber=0;
 const request=async(url,opts={})=>{
  const p=new URL(url),payload=opts.body?JSON.parse(opts.body):null;
  if(p.pathname==='/.well-known/jwks.json')return keys();
  if(p.pathname==='/recover')return response({});
  if(p.pathname==='/verify')return recoveryResponse('type=recovery&access_token='+signed()+'&refresh_token=recovery');
  if(p.pathname==='/user'){
   if(opts.method==='PUT'){passwordNow=payload.password;changed=true;return response({id:options.foreignUpdate?other:user});}
   return response({id:user});
  }
  if(p.pathname==='/logout'){loggedOut=true;return response({});}
  if(p.searchParams.get('grant_type')==='password'){
   if(payload.password!==passwordNow)return response({error_code:'invalid_credentials'},options.oldStatus??400);
   loggedOut=false;return response({user:{id:user},access_token:signed(),refresh_token:'login-'+(++loginNumber)});
  }
  if(p.searchParams.get('grant_type')==='refresh_token'){
   if(loggedOut)return response({error_code:'refresh_token_not_found'},400);
   return response({user:{id:user},access_token:signed(),refresh_token:'fresh'});
  }
  throw Error('unexpected fixture call');
 };
 return {request,changed:()=>changed};
}
test('account recovery rejects original credentials and old sessions, then proves a new login',async()=>{
 const old=randomUUID(),f=recoveryFixture(old);
 const provide=async()=>new URL(recoveryLink);
 assert.equal(await verifyPasswordRecovery({email:'fixture',password:old},user,f.request,provide),true);
 assert.equal(f.changed(),true);
 for(const [options,code] of [[{foreignUpdate:true},'RECOVERY_USER_MISMATCH'],[{oldStatus:500},'RECOVERY_OLD_PASSWORD_NOT_DENIED']]){
  await assert.rejects(verifyPasswordRecovery({email:'fixture',password:old},user,recoveryFixture(old,options).request,provide),new RegExp(code));
 }
 await assert.rejects(verifyPasswordRecovery({email:'fixture',password:old},user,recoveryFixture(old).request,async()=>new URL('https://foreign.invalid/verify?token=x&type=recovery')),/RECOVERY_LINK_INVALID/);
});
