// Synthetic QA only. Never logs credentials, tokens, device pins or receipt payloads.
// One ephemeral test key; registered device is revoked, consent restored by CAS.
import {generateKeyPairSync,randomUUID,randomBytes,createHash,createPublicKey,sign,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
const REF='gjztkdwfmunnzhtvxrsu',BASE='https://'+REF+'.supabase.co',ORIGIN='https://m26-canary.iberfit.cl';
const CLIENT='57f56a87-d04e-47d5-b1cc-8d4939d7c804',PURPOSE='free-activity-owner-sync-v1';
const check=(v,c)=>{if(!v)throw Error('CAPTURE_ENROLL_QA_'+c)};
const key=process.env.M26_SUPABASE_PUBLISHABLE_KEY,tokens=[];
const headers={apikey:key,'Content-Type':'application/json',Origin:ORIGIN};
let a,b,scope,changed=null,mayHaveRegistered=false;
const request=(path,body,token,origin=ORIGIN)=>fetch(BASE+path,{method:'POST',headers:{...headers,Origin:origin,...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
const broker=(operation,payload,token,origin)=>request('/functions/v1/iberfit-capture-broker-v1',{operation,payload},token,origin);
const consent=(operation,body,token)=>request('/rest/v1/rpc/iberfit_wear_consent_read_v1',{p_operation:operation,p_request:{clientId:CLIENT,purpose:PURPOSE,...body}},token);
async function login(label){
 const email=process.env['M26_QA_CLIENT_'+label+'_EMAIL'],password=process.env['M26_QA_CLIENT_'+label+'_PASSWORD'];
 check(email?.toLowerCase()==='qa.rc74.client-'+label.toLowerCase()+'@iberfit.cl'&&password,'FIXTURE_'+label);
 const r=await request('/auth/v1/token?grant_type=password',{email,password});check(r.ok,'LOGIN_'+label);
 const v=await r.json(),token=v.access_token;
 check(typeof token==='string'&&token.split('.').length===3&&token.length<8192,'TOKEN_'+label);
 tokens.push(token);const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
 check(claims.sub===v.user?.id&&typeof claims.session_id==='string','SESSION_'+label);
 return {token,claims};
}
async function grant(){
 const r=await consent('grant',{},a.token);check(r.status===200,'GRANT_HTTP_'+r.status);
 const g=await r.json();check(g.ownerId===a.claims.sub&&g.clientId===CLIENT&&g.purpose===PURPOSE&&typeof g.allowed==='boolean'&&Number.isSafeInteger(g.revision),'GRANT_SCOPE');return g;
}
async function deny(r,c){
 check(r.status===403,c+'_HTTP_'+r.status);
 check((await r.json())?.code==='CAPTURE_DENIED',c+'_BODY');
}
try{
 check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY==='iberfit/iberfit-m26-app'&&process.env.GITHUB_REF_NAME==='review/ultimate-wear-production-preparation-20261221'&&['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME),'CONTEXT');
 check(/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(key||''),'KEY');
 a=await login('A');b=await login('B');check(a.claims.sub!==b.claims.sub,'DISTINCT_USERS');
 const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),raw=pair.publicKey.export({format:'der',type:'spki'}),spki=raw.toString('base64url');
 scope={project:REF,account:a.claims.sub,client:CLIENT,session:a.claims.session_id,device:createHash('sha256').update(raw).digest('hex'),side:'WATCH'};
 const body={scope,spki};
 const g=await grant();
 if(!g.allowed){
  await deny(await broker('enroll-challenge',body,a.token),'MISSING_CONSENT');
  const r=await consent('set-grant',{expectedRevision:g.revision,allowed:true},a.token);check(r.status===200,'GRANT_SET_HTTP_'+r.status);
  const v=await r.json();check(v.allowed===true&&v.ownerId===a.claims.sub&&v.clientId===CLIENT&&Number.isSafeInteger(v.revision)&&v.revision>=g.revision,'GRANT_SET');
  changed=v.revision;
 }
 await deny(await broker('enroll-challenge',body,b.token),'FOREIGN_ACCOUNT');
 const wrongOrigin=await broker('enroll-challenge',body,a.token,'https://example.invalid');
 check(wrongOrigin.status===403&&(await wrongOrigin.json())?.code==='CAPTURE_ORIGIN_DENIED','ORIGIN');
 const r=await broker('enroll-challenge',body,a.token);check(r.status===200,'CHALLENGE_HTTP_'+r.status);
 const c=await r.json(),fields=[scope.project,scope.account,scope.client,scope.session,scope.device,scope.side];
 const message=['IBERFIT_CAPTURE_DEVICE_ENROLL_V1',...fields,c.nonce,c.expires].join('|');
 check(/^[a-f0-9]{64}$/.test(c.nonce||'')&&Number.isSafeInteger(c.expires)&&c.expires>Date.now()&&c.expires-Date.now()<90000&&c.message===message,'CHALLENGE_SCOPE');
 const proof={message,signature:sign('sha256',Buffer.from(message,'ascii'),pair.privateKey).toString('base64url')};
 const req={...body,nonce:c.nonce,expires:c.expires,proof};
 const bad={...req,proof:{...proof,signature:sign('sha256',Buffer.from(message+'x','ascii'),pair.privateKey).toString('base64url')}};
 await deny(await broker('enroll-finish',bad,a.token),'BAD_SIGNATURE');
 mayHaveRegistered=true;
 const complete=await broker('enroll-finish',req,a.token);check(complete.status===200,'REGISTER_HTTP_'+complete.status);
 const receipt=await complete.json(),pins=JSON.parse(readFileSync(new URL('./capture-qa-public-pins.json',import.meta.url),'utf8'));
 const receiptSpki=Buffer.from(pins.receipt.spki,'base64'),pub=createPublicKey({key:receiptSpki,format:'der',type:'spki'});
 const expected=['IBERFIT_CAPTURE_DEVICE_REGISTERED_V1',...fields,c.nonce,c.expires].join('|');
 check(pins.projectRef===REF&&pins.grant.sha256!==pins.receipt.sha256&&createHash('sha256').update(receiptSpki).digest('hex')===pins.receipt.sha256&&receipt.message===expected&&typeof receipt.signature==='string'&&verify('sha256',Buffer.from(expected,'ascii'),pub,Buffer.from(receipt.signature,'base64url')),'RECEIPT_SIGNATURE');
 console.log('CAPTURE_ENROLL_QA_REAL_SIGNED_DEVICE_REGISTERED_PASS');
 const retry=await broker('enroll-finish',req,a.token);check(retry.status===200,'RETRY_HTTP_'+retry.status);
 const again=await retry.json();check(again.message===expected&&verify('sha256',Buffer.from(expected,'ascii'),pub,Buffer.from(again.signature,'base64url')),'RETRY_SIGNATURE');
 const sport={request:{...scope,activity:randomUUID(),sport:'RUNNING',nonce:randomBytes(32).toString('hex')},duration:60000,proof};
 await deny(await broker('reserve',sport,a.token),'SPORT_DISABLED');
 await deny(await broker('owner-history',{},a.token),'HISTORY_DISABLED');
 console.log('CAPTURE_ENROLL_QA_REAL_RETRY_AND_SPORT_DENIED_PASS');
}catch(e){console.error(/^CAPTURE_ENROLL_QA_[A-Z0-9_]+$/.test(e?.message)?e.message:'CAPTURE_ENROLL_QA_UNEXPECTED');process.exitCode=1;}
finally{
 if(mayHaveRegistered&&a&&scope){
  try{const r=await broker('revoke-device',{client:CLIENT,device:scope.device},a.token);check(r.status===200,'REVOKE_HTTP_'+r.status);
   const v=await r.json();check(v.device===scope.device&&v.result==='revoked','REVOKE_RECEIPT');console.log('CAPTURE_ENROLL_QA_TEST_DEVICE_REVOKED_PASS');
  }catch(e){console.error(/^CAPTURE_ENROLL_QA_[A-Z0-9_]+$/.test(e?.message)?e.message:'CAPTURE_ENROLL_QA_REVOKE_FAILED');process.exitCode=1;}
 }
 if(changed!==null){
  try{const g=await grant();check(g.allowed&&g.revision===changed,'CONSENT_CHANGED_EXTERNALLY');
   const r=await consent('set-grant',{expectedRevision:changed,allowed:false},a.token);check(r.status===200,'RESTORE_HTTP_'+r.status);
   const v=await r.json();check(v.allowed===false&&v.ownerId===a.claims.sub&&v.clientId===CLIENT,'RESTORE_RECEIPT');console.log('CAPTURE_ENROLL_QA_CONSENT_RESTORED_PASS');
  }catch(e){console.error(/^CAPTURE_ENROLL_QA_[A-Z0-9_]+$/.test(e?.message)?e.message:'CAPTURE_ENROLL_QA_RESTORE_FAILED');process.exitCode=1;}
 }
 for(const token of tokens){try{const r=await fetch(BASE+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(10000)});check(r.ok,'LOGOUT');}catch{console.error('CAPTURE_ENROLL_QA_LOGOUT_FAILED');process.exitCode=1;}}
}
