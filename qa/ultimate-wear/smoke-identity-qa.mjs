// Real synthetic QA identities. Never logs credentials, JWTs or receipt payloads.
import { randomBytes, randomUUID, createHash, createPublicKey, verify } from 'node:crypto';
const REF='gjztkdwfmunnzhtvxrsu', BASE='https://'+REF+'.supabase.co', CLIENT='57f56a87-d04e-47d5-b1cc-8d4939d7c804';
const check=(v,c)=>{if(!v)throw Error('WEAR_IDENTITY_QA_'+c)};
const key=process.env.M26_SUPABASE_PUBLISHABLE_KEY;
const headers={apikey:key,'Content-Type':'application/json',Origin:'https://m26-canary.iberfit.cl'};
const tokens=[];
const rpc=(name,body,token)=>fetch(BASE+'/rest/v1/rpc/'+name,{method:'POST',headers:{...headers,...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
const edge=(body,token)=>fetch(BASE+'/functions/v1/iberfit-native-binding-v1',{method:'POST',headers:{...headers,Authorization:'Bearer '+token},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
async function login(label){
 const email=process.env['M26_QA_CLIENT_'+label+'_EMAIL'],password=process.env['M26_QA_CLIENT_'+label+'_PASSWORD'];
 check(email?.toLowerCase()==='qa.rc74.client-'+label.toLowerCase()+'@iberfit.cl'&&password,'FIXTURE_'+label);
 const r=await fetch(BASE+'/auth/v1/token?grant_type=password',{method:'POST',headers,body:JSON.stringify({email,password}),redirect:'error',signal:AbortSignal.timeout(15000)});
 check(r.ok,'LOGIN_'+label);const a=await r.json(),t=a.access_token;check(typeof t==='string'&&t.split('.').length===3&&t.length<8192,'TOKEN_'+label);
 tokens.push(t);const claims=JSON.parse(Buffer.from(t.split('.')[1],'base64url').toString());
 check(claims.sub===a.user?.id&&typeof claims.session_id==='string','SESSION_'+label);return {token:t,claims};
}
try{
 check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY==='iberfit/iberfit-m26-app'&&process.env.GITHUB_REF_NAME==='review/ultimate-wear-qa-package-20261220'&&['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME),'CONTEXT');
 check(/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(key||''),'KEY');
 const a=await login('A'),b=await login('B');check(a.claims.sub!==b.claims.sub,'DISTINCT_CLIENTS');
 const challenge=randomBytes(32).toString('hex'), request={clientId:CLIENT,challenge}, path='iberfit_native_binding_authority_v1';
 const response=await rpc(path,{p_request:request},a.token);check(response.status===200,'CANONICAL_HTTP_'+response.status);
 const identity=await response.json();check(identity?.schema==='iberfit.native-binding-authority.v1'&&identity.projectRef===REF&&identity.ownerId===a.claims.sub&&identity.clientId===CLIENT&&identity.sessionId===a.claims.session_id&&identity.challenge===challenge&&Object.keys(identity).length===6,'CANONICAL_RECEIPT');
 const foreign=await rpc(path,{p_request:request},b.token);check([401,403,404].includes(foreign.status),'FOREIGN_HTTP_'+foreign.status);
 const anon=await rpc(path,{p_request:request});check([401,403,404].includes(anon.status),'ANON_HTTP_'+anon.status);
 const broad=await rpc('iberfit_free_activity_v1',{p_operation:'native-binding-authority',p_request:request},a.token);check([401,403,404].includes(broad.status),'BROAD_HTTP_'+broad.status);
 const wrong=await rpc(path,{p_request:{...request,clientId:randomUUID()}},a.token);check([401,403,404].includes(wrong.status),'WRONG_SCOPE_HTTP_'+wrong.status);
 console.log('WEAR_IDENTITY_QA_CANONICAL_REAL_SESSION_AND_ISOLATION_PASS');
 const consentPath='iberfit_wear_consent_read_v1',consentRequest={p_operation:'grant',p_request:{clientId:CLIENT,purpose:'free-activity-owner-sync-v1'}};
 const consent=await rpc(consentPath,consentRequest,a.token);check(consent.status===200,'CONSENT_HTTP_'+consent.status);
 const grant=await consent.json();check(grant?.clientId===CLIENT&&grant.ownerId===a.claims.sub&&grant.purpose==='free-activity-owner-sync-v1'&&typeof grant.allowed==='boolean'&&Number.isInteger(grant.revision)&&grant.revision>=1,'CONSENT_RECEIPT');
 for(const token of [b.token,undefined]){const denied=await rpc(consentPath,consentRequest,token);check([401,403,404].includes(denied.status),'CONSENT_ISOLATION_'+denied.status);}
 const deniedCommit=await rpc(consentPath,{p_operation:'commit',p_request:{clientId:CLIENT,consentRevision:grant.revision,items:[]}},a.token);check(deniedCommit.status===403,'CONSENT_LEGACY_COMMIT_'+deniedCommit.status);
 console.log('WEAR_IDENTITY_QA_CONSENT_READ_AND_LEGACY_COMMIT_DENIED_PASS');
 const old=await edge({operation:'offline-capture',clientId:CLIENT,challenge:randomBytes(32).toString('hex'),workoutId:randomUUID()},a.token);
 check(old.status===403,'LEGACY_HTTP_'+old.status);
 const denial=await old.json();check(denial?.code==='CL360_BINDING_DENIED','LEGACY_DENIAL_BODY');
 console.log('WEAR_IDENTITY_QA_LEGACY_DENIED_'+old.status);
 const deniedEdge=await edge(request,b.token);
 check(deniedEdge.status===403,'EDGE_FOREIGN_HTTP_'+deniedEdge.status);
 check((await deniedEdge.json())?.code==='CL360_BINDING_DENIED','EDGE_FOREIGN_BODY');
 const signed=await edge(request,a.token);
 {
  check(signed.status===200,'EDGE_HTTP_'+signed.status);
  const p=await signed.json();
  const spki=Buffer.from(process.env.IBERFIT_CL360_BINDING_SPKI||'','base64'),pin=process.env.IBERFIT_CL360_BINDING_PIN_SHA256;
  check(/^[a-f0-9]{64}$/.test(pin||'')&&createHash('sha256').update(spki).digest('hex')===pin,'VERIFY_PIN');
  const publicKey=createPublicKey({key:spki,format:'der',type:'spki'}),f=p.message?.split('|');
  check(publicKey.asymmetricKeyType==='ec'&&publicKey.asymmetricKeyDetails?.namedCurve==='prime256v1'&&f?.length===8&&f.slice(0,6).join('|')===['IBERFIT_NATIVE_BINDING_V1',REF,a.claims.sub,CLIENT,a.claims.session_id,challenge].join('|')&&/^\d+$/.test(f[6])&&Number(f[7])-Number(f[6])===60000&&Math.abs(Date.now()-Number(f[6]))<=30000&&Number(f[7])>Date.now()&&/^[a-f0-9]{128}$/.test(p.signature||'')&&verify('sha256',Buffer.from(p.message),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(p.signature,'hex')),'EDGE_SIGNATURE');
  console.log('WEAR_IDENTITY_QA_EDGE_SIGNED_REAL_SESSION_PASS');
 }

}catch(e){console.error(/^WEAR_IDENTITY_QA_[A-Z0-9_]+$/.test(e?.message)?e.message:'WEAR_IDENTITY_QA_UNEXPECTED');process.exitCode=1;}
finally{
 for(const token of tokens){try{const r=await fetch(BASE+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(10000)});check(r.ok,'LOGOUT');}catch{console.error('WEAR_IDENTITY_QA_LOGOUT_FAILED');process.exitCode=1;}}
}
