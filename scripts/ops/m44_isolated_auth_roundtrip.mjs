// Real GoTrue + Mailpit exercise inside an internal-only Docker network.
// Contains only synthetic data. Tokens, SMTP message bodies and identities never log.
import {randomBytes,createPublicKey,verify,createHmac} from 'node:crypto';
import {connect} from 'node:net';
import {pathToFileURL} from 'node:url';
// Explicit narrow Sonar exception: HTTP here only crosses a Docker --internal
// network with NO published ports, using synthetic credentials/identities.
const A='http://m44-auth:9999'; // NOSONAR: isolated internal-only recovery test; no public transport.
const M='http://iberfit-m44-smtp-isolated:8025'; // NOSONAR: same isolated network, no published port.
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// SMTP must be reachable within the Docker --internal network before signup.
// This sends no email and never opens an external network connection.
const SMTP_HOST='iberfit-m44-smtp-isolated';
async function smtpGreeting(){
 return new Promise(resolve=>{
  const socket=connect({host:SMTP_HOST,port:1025});
  let done=false,phase='banner',response='';
  const finish=ok=>{if(done)return;done=true;socket.destroy();resolve(ok)};
  socket.setTimeout(2500,()=>finish(false));
  socket.once('error',()=>finish(false));
  socket.once('close',()=>finish(false));
  socket.on('data',chunk=>{
   response+=chunk.toString('utf8');
   if(response.length>2048)return finish(false);
   if(phase==='banner'){
    if(!response.includes('\r\n'))return;
    if(!/^220[ -]/.test(response))return finish(false);
    phase='ehlo';response='';
    socket.write('EHLO m44-recovery.local\r\n');
   }else if(/(?:^|\r\n)250 [^\r\n]*\r\n/.test(response)){
    // Mailpit must offer STARTTLS, not merely accept an unencrypted socket.
    finish(/(?:^|\r\n)250-STARTTLS\r\n/.test(response));
   }
  });
 });
}
async function waitSmtpReady(){
 for(let i=0;i<20;i++){
  try{
   const result=await fetch(M+'/api/v1/messages',
    {signal:AbortSignal.timeout(1500),redirect:'error'});
   if(result.ok&&await smtpGreeting())return;
  }catch{}
  await sleep(500);
 }
 refuse('LOCAL_SMTP_NOT_READY');
}

const refuse=code=>{throw Error('M44_AUTH_PROBE_'+code)};
async function request(url,options={},timeout=8000){
 try{return await fetch(url,{...options,signal:AbortSignal.timeout(timeout),redirect:'manual'});}
 catch{refuse('LOCAL_REQUEST_FAILED');}
}
async function json(r){try{return await r.json();}catch{refuse('JSON_INVALID');}}
// Error details never leave the isolated runner. Only enum categories from
// known server response fields can be sent to Actions; bodies stay private.
async function authFailure(response,phase){
 const allowedStatus=new Set([400,401,403,404,409,422,429,500,502,503]);
 const status=allowedStatus.has(response.status)?response.status:'OTHER';
 let category='OTHER';
 try{
  const result=await response.json();
  const raw=String(result?.code||result?.error_code||'').toLowerCase();
  const codes=new Map([
   ['email_not_confirmed','EMAIL_NOT_CONFIRMED'],
   ['invalid_credentials','INVALID_CREDENTIALS'],
   ['user_not_found','USER_NOT_FOUND'],
   ['unexpected_failure','UNEXPECTED_FAILURE'],
   ['validation_failed','VALIDATION_FAILED'],
   ['over_request_rate_limit','RATE_LIMIT'],
   ['user_banned','USER_BANNED'],
  ]);
  if(codes.has(raw))category=codes.get(raw);
  else {
   const hint=[result?.msg,result?.error_description,result?.message,result?.error]
    .filter(v=>typeof v==='string'&&v.length<=1024).join(' ').toLowerCase();
   if(/email not confirmed|email_not_confirmed/.test(hint))category='EMAIL_NOT_CONFIRMED';
   else if(/invalid login credentials|invalid credentials/.test(hint))category='INVALID_CREDENTIALS';
   else if(/database error|sqlstate|db error|error granting user/.test(hint))category='DATABASE_ERROR';
   else if(/jwt.*(invalid|sign)|invalid.*jwt/.test(hint))category='JWT_ERROR';
  }
 }catch{}
 refuse(phase+'_'+status+'_'+category);
}
async function waitHealth(){
 for(let n=0;n<45;n++){
  try{
   const r=await fetch(A+'/health',{signal:AbortSignal.timeout(1500)});
   if(r.ok)return;
  }catch{}
  await sleep(1400);
 }
 refuse('GOTRUE_UNHEALTHY');
}
export function safeUrl(s,expectedType){
 if(typeof s!=='string'||s.length>200000)return null;
 const prefix=A+'/verify?';
 const delimiters=new Set([' ', '\n', '\r', '\t', '"', "'", '<', '>']);
 for(let from=0,found=0;found<30;found++){
  const start=s.indexOf(prefix,from);
  if(start<0)return null;
  const max=Math.min(s.length,start+2048);
  let end=start;
  while(end<max&&!delimiters.has(s[end]))end++;
  let candidate=s.slice(start,end).replaceAll('&amp;','&');
  let finish=candidate.length;
  while(finish>0&&'),.'.includes(candidate[finish-1]))finish--;
  candidate=candidate.slice(0,finish);
  try{
   const url=new URL(candidate);
   if(url.origin===A&&url.pathname==='/verify'&&url.searchParams.has('token')&&(!expectedType||url.searchParams.get('type')===expectedType))return url;
  }catch{}
  from=start+prefix.length;
 }
 return null;
}

async function confirmFromSmtp(){
 for(let n=0;n<20;n++){
  const resp=await request(M+'/api/v1/messages');
  if(resp.ok){
   const data=await json(resp);
   for(const item of data.messages||[]){
    if(!/^[a-zA-Z0-9-]{1,150}$/.test(item.ID||''))continue;
    const full=await request(M+'/api/v1/message/'+encodeURIComponent(item.ID));
    if(!full.ok)continue;
    const mail=await json(full);
    const url=safeUrl((mail.Text||'')+' '+(mail.HTML||''));
    if(url){
      const verified=await request(url.href);
      if(verified.status!==302 && verified.status!==303 && verified.status!==200)
       refuse('CONFIRMATION_DENIED');
      if(verified.status===302||verified.status===303){
       const location=verified.headers.get('location');
       let next;
       try{next=new URL(location,A);}catch{refuse('CONFIRMATION_REDIRECT_INVALID');}
       if(next.origin!==new URL(A).origin)refuse('CONFIRMATION_EXTERNAL_REDIRECT');
       const fragment=new URLSearchParams(next.hash.replace(/^#/,''));
       if(fragment.has('error')||fragment.has('error_code')||
          next.searchParams.has('error')||next.searchParams.has('error_code'))
        refuse('CONFIRMATION_REJECTED_BY_AUTH');
      }
      return true;
     }
   }
  }
  await sleep(750);
 }
 refuse('SMTP_CONFIRMATION_NOT_DELIVERED');
}
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
export async function verifySignature(access,expectedUser,expectedSession,requestImpl=request,now=Math.floor(Date.now()/1000),expectedAal='aal1'){
 if(typeof access!=='string'||access.length>16384)refuse('JWT_FORMAT_INVALID');
 const parts=access.split('.');
 if(parts.length!==3||parts.some(x=>!x||!/^[A-Za-z0-9_-]+$/.test(x)))refuse('JWT_FORMAT_INVALID');
 let header,claims;
 try{
  header=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
  claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
 }catch{refuse('JWT_HEADER_INVALID');}
 if(!header||header.alg!=='ES256'||typeof header.kid!=='string'||!header.kid||header.kid.length>200)refuse('JWT_NOT_REPLACEMENT_ES256');
 const r=await requestImpl(A+'/.well-known/jwks.json');
 if(!r.ok)refuse('LOCAL_JWKS_UNAVAILABLE');
 const jwks=await json(r);
 const keys=Array.isArray(jwks?.keys)?jwks.keys.filter(k=>k?.kid===header.kid):[];
 if(keys.length!==1)refuse('LOCAL_JWKS_INVALID');
 const pub=keys[0];
 if(pub.kty!=='EC'||pub.crv!=='P-256'||pub.d!==undefined)refuse('LOCAL_JWKS_INVALID');
 let key;
 try{key=createPublicKey({key:pub,format:'jwk'});}catch{refuse('LOCAL_JWKS_INVALID');}
 const signature=Buffer.from(parts[2],'base64url');
 const valid=signature.length===64&&verify('sha256',Buffer.from(parts[0]+'.'+parts[1]),
  {key,dsaEncoding:'ieee-p1363'},signature);
 if(!valid)refuse('ISSUED_JWT_SIGNATURE_INVALID');
 const audience=claims?.aud;
 const correctAudience=audience==='authenticated'||(Array.isArray(audience)&&audience.length===1&&audience[0]==='authenticated');
 if(!claims||claims.iss!==A||!correctAudience||claims.role!=='authenticated'||claims.aal!==expectedAal||
   !uuid(expectedUser)||claims.sub!==expectedUser||!uuid(claims.session_id)||
   (expectedSession!==undefined&&claims.session_id!==expectedSession))refuse('JWT_IDENTITY_INVALID');
 if(!Number.isSafeInteger(claims.exp)||!Number.isSafeInteger(claims.iat)||claims.exp<=now||
   claims.iat>now+30||claims.exp<=claims.iat||claims.exp-claims.iat>3630)refuse('JWT_LIFETIME_INVALID');
 return claims.session_id;
}
export async function assertRefreshDenied(response){
 if(response.ok)refuse('REVOKED_REFRESH_ACCEPTED');
 if(![400,401,403].includes(response.status))refuse('REVOKED_REFRESH_NOT_PROVEN');
 const data=await json(response);
 const code=String(data?.error_code||data?.code||'').toLowerCase();
 const hint=[data?.msg,data?.error_description,data?.message,data?.error]
  .filter(v=>typeof v==='string'&&v.length<=1024).join(' ').toLowerCase();
 if(!['refresh_token_not_found','refresh_token_already_used','session_not_found','invalid_refresh_token'].includes(code)&&
   !/invalid refresh token|refresh token (?:not found|already used)|session not found/.test(hint))refuse('REVOKED_REFRESH_NOT_PROVEN');
}
async function assertSessionUser(access,userId,requestImpl){
 const response=await requestImpl(A+'/user',{headers:{Authorization:'Bearer '+access}});
 if(!response.ok)await authFailure(response,'SESSION_USER');
 if((await json(response))?.id!==userId)refuse('SESSION_USER_MISMATCH');
}
export async function verifySessionLifecycle(body,requestImpl=request,expectedUser){
 const post=(endpoint,payload,access)=>requestImpl(A+endpoint,{method:'POST',headers:{
  'Content-Type':'application/json',...(access?{Authorization:'Bearer '+access}:{})},body:JSON.stringify(payload)});
 const signin=await post('/token?grant_type=password',body);
 if(!signin.ok)await authFailure(signin,'NEW_SESSION_LOGIN');
 const tokens=await json(signin);
 if(typeof tokens?.access_token!=='string'||typeof tokens?.refresh_token!=='string'||!tokens.refresh_token||!uuid(tokens?.user?.id))
  refuse('NEW_SESSION_TOKENS_MISSING');
 const userId=tokens.user.id;
 if(expectedUser!==undefined&&userId!==expectedUser)refuse('SESSION_USER_MISMATCH');
 const session=await verifySignature(tokens.access_token,userId,undefined,requestImpl);
 await assertSessionUser(tokens.access_token,userId,requestImpl);
 const refreshed=await post('/token?grant_type=refresh_token',{refresh_token:tokens.refresh_token});
 if(!refreshed.ok)await authFailure(refreshed,'NEW_SESSION_REFRESH');
 const next=await json(refreshed);
 if(typeof next?.access_token!=='string'||typeof next?.refresh_token!=='string'||!next.refresh_token||
   next.refresh_token===tokens.refresh_token||next?.user?.id!==userId)refuse('NEW_SESSION_REFRESH_INVALID');
 await verifySignature(next.access_token,userId,session,requestImpl);
 await assertSessionUser(next.access_token,userId,requestImpl);
 const logout=await post('/logout',{},next.access_token);
 if(!logout.ok)refuse('NEW_SESSION_LOGOUT_FAILED');
 // Both issued refresh tokens must be explicitly denied. A timeout, rate
 // limit, server failure or unrelated client error is not revocation proof.
 for(const refresh_token of [next.refresh_token,tokens.refresh_token]){
  const replay=await post('/token?grant_type=refresh_token',{refresh_token});
  await assertRefreshDenied(replay);
 }
 return true;
}
// Extended mode is invoked only by the fresh, PR-only synthetic fixture.
// The protected restored-schema probe retains its existing scope.
function authCall(requestImpl,endpoint,method,payload,access){
 return requestImpl(A+endpoint,{method,headers:{'Content-Type':'application/json',...(access?{Authorization:'Bearer '+access}:{})},
  ...(payload===undefined?{}:{body:JSON.stringify(payload)})});
}
async function requireAuth(response,phase){
 if(!response.ok)await authFailure(response,phase);
 return json(response);
}
function tokenPair(data){
 if(typeof data?.access_token!=='string'||typeof data?.refresh_token!=='string'||!data.refresh_token||!uuid(data?.user?.id))
  refuse('SESSION_TOKEN_PAIR_INVALID');
 return data;
}
async function login(body,requestImpl){
 return tokenPair(await requireAuth(await authCall(requestImpl,'/token?grant_type=password','POST',body),'SYNTHETIC_LOGIN'));
}
export function totpCode(secret,epochMs=Date.now()){
 // RFC 6238/HOTP uses HMAC-SHA-1 with a 30s counter, not a password hash.
 if(typeof secret!=='string'||!/^[A-Z2-7]{16,128}$/.test(secret)||!Number.isSafeInteger(epochMs)||epochMs<0)
  refuse('TOTP_SECRET_INVALID');
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
 let acc=0,bits=0;
 const bytes=[];
 for(const ch of secret){
  acc=(acc<<5)|alphabet.indexOf(ch);bits+=5;
  if(bits>=8){bits-=8;bytes.push((acc>>bits)&255);}
 }
 const counter=Buffer.alloc(8);
 counter.writeBigUInt64BE(BigInt(Math.floor(epochMs/30000)));
 const digest=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();
 return String((digest.readUInt32BE(digest.at(-1)&15)&0x7fffffff)%1000000).padStart(6,'0');
}
async function requireDenial(response,codes,phase){
 if(response.ok||![400,401,403,422].includes(response.status))refuse(phase);
 const data=await json(response);
 const code=String(data?.error_code||data?.code||'').toLowerCase();
 if(!codes.includes(code))refuse(phase);
}
async function logoutAndProve(tokens,requestImpl){
 const response=await authCall(requestImpl,'/logout','POST',{},tokens.access_token);
 if(!response.ok)refuse('EXTENDED_LOGOUT_FAILED');
 await assertRefreshDenied(await authCall(requestImpl,'/token?grant_type=refresh_token','POST',{refresh_token:tokens.refresh_token}));
}
export async function verifyMfaLifecycle(body,requestImpl=request,clock=Date.now){
 const initial=await login(body,requestImpl),userId=initial.user.id;
 const session=await verifySignature(initial.access_token,userId,undefined,requestImpl);
 const enrolled=await requireAuth(await authCall(requestImpl,'/factors','POST',{factor_type:'totp',friendly_name:'M44 synthetic TOTP'},initial.access_token),'MFA_ENROLL');
 if(!uuid(enrolled?.id)||enrolled?.type!=='totp'||typeof enrolled?.totp?.secret!=='string')refuse('MFA_ENROLL_INVALID');
 const factor='/factors/'+enrolled.id;
 const challenge=async()=>{
  const data=await requireAuth(await authCall(requestImpl,factor+'/challenge','POST',{},initial.access_token),'MFA_CHALLENGE');
  if(!uuid(data?.id))refuse('MFA_CHALLENGE_INVALID');
  return data.id;
 };
 const wrongId=await challenge();
 const now=clock();
 const adjacent=new Set([-1,0,1].map(n=>totpCode(enrolled.totp.secret,now+n*30000)));
 let wrong=0;
 while(adjacent.has(String(wrong).padStart(6,'0')))wrong++;
 const wrongResponse=await authCall(requestImpl,factor+'/verify','POST',{challenge_id:wrongId,code:String(wrong).padStart(6,'0')},initial.access_token);
 await requireDenial(wrongResponse,['mfa_verification_failed','mfa_verification_rejected'],'MFA_WRONG_CODE_NOT_DENIED');
 const validId=await challenge();
 const verified=await requireAuth(await authCall(requestImpl,factor+'/verify','POST',{challenge_id:validId,code:totpCode(enrolled.totp.secret,clock())},initial.access_token),'MFA_VERIFY');
 if(typeof verified?.access_token!=='string'||typeof verified?.refresh_token!=='string'||!verified.refresh_token)refuse('MFA_TOKENS_INVALID');
 await verifySignature(verified.access_token,userId,session,requestImpl,undefined,'aal2');
 await assertSessionUser(verified.access_token,userId,requestImpl);
 const second=await login(body,requestImpl);
 if(second.user.id!==userId||await verifySignature(second.access_token,userId,undefined,requestImpl)===session)refuse('MFA_SECOND_SESSION_INVALID');
 // A password-only session must not remove a verified factor.
 await requireDenial(await authCall(requestImpl,factor,'DELETE',undefined,second.access_token),
  ['insufficient_aal'],'MFA_AAL1_UNENROLL_NOT_DENIED');
 const removed=await authCall(requestImpl,factor,'DELETE',undefined,verified.access_token);
 if(!removed.ok)await authFailure(removed,'MFA_UNENROLL');
 // Global logout invalidates the other active session as well.
 await logoutAndProve(verified,requestImpl);
 await assertRefreshDenied(await authCall(requestImpl,'/token?grant_type=refresh_token','POST',{refresh_token:second.refresh_token}));
 return userId;
}
export async function findRecoveryLink(requestImpl=request){
 for(let n=0;n<20;n++){
  const resp=await requestImpl(M+'/api/v1/messages');
  if(resp.ok){
   const data=await json(resp);
   for(const item of data.messages||[]){
    if(!/^[a-zA-Z0-9-]{1,150}$/.test(item.ID||''))continue;
    const full=await requestImpl(M+'/api/v1/message/'+encodeURIComponent(item.ID));
    if(!full.ok)continue;
    const mail=await json(full);
    const url=safeUrl((mail.Text||'')+' '+(mail.HTML||''),'recovery');
    if(url)return url;
   }
  }
  await sleep(750);
 }
 refuse('RECOVERY_EMAIL_NOT_DELIVERED');
}
export function recoveryRedirect(response){
 if(![302,303].includes(response.status))refuse('RECOVERY_REDIRECT_INVALID');
 let target;
 try{target=new URL(response.headers.get('location'),A);}catch{refuse('RECOVERY_REDIRECT_INVALID');}
 if(target.origin!==A)refuse('RECOVERY_REDIRECT_INVALID');
 const fragment=new URLSearchParams(target.hash.slice(1));
 const access=fragment.get('access_token'),refresh=fragment.get('refresh_token');
 if(fragment.has('error')||fragment.has('error_code')||target.searchParams.has('error')||
   target.searchParams.has('error_code')||fragment.get('type')!=='recovery'||!access||!refresh)refuse('RECOVERY_REDIRECT_INVALID');
 return {access_token:access,refresh_token:refresh};
}
export async function verifyPasswordRecovery(body,userId,requestImpl=request,linkProvider=findRecoveryLink){
 const pre=await login(body,requestImpl);
 if(pre.user.id!==userId)refuse('RECOVERY_USER_MISMATCH');
 const issued=await authCall(requestImpl,'/recover','POST',{email:body.email});
 if(!issued.ok)await authFailure(issued,'RECOVERY_REQUEST');
 const link=await linkProvider(requestImpl);
 if(!(link instanceof URL)||link.origin!==A||link.pathname!=='/verify'||link.searchParams.get('type')!=='recovery'||!link.searchParams.has('token'))
  refuse('RECOVERY_LINK_INVALID');
 const recovery=recoveryRedirect(await requestImpl(link.href));
 await verifySignature(recovery.access_token,userId,undefined,requestImpl);
 await assertSessionUser(recovery.access_token,userId,requestImpl);
 const replacement='M44#'+randomBytes(20).toString('base64url');
 const updated=await requireAuth(await authCall(requestImpl,'/user','PUT',{password:replacement},recovery.access_token),'RECOVERY_UPDATE');
 if(updated?.id!==userId)refuse('RECOVERY_USER_MISMATCH');
 await logoutAndProve(recovery,requestImpl);
 await assertRefreshDenied(await authCall(requestImpl,'/token?grant_type=refresh_token','POST',{refresh_token:pre.refresh_token}));
 await requireDenial(await authCall(requestImpl,'/token?grant_type=password','POST',body),['invalid_credentials'],'RECOVERY_OLD_PASSWORD_NOT_DENIED');
 await verifySessionLifecycle({email:body.email,password:replacement},requestImpl,userId);
 return true;
}
async function run(){
 await waitHealth();
 await waitSmtpReady();
 const email='m44-recovery-'+randomBytes(9).toString('hex')+'@gmail.com';
 const password='M44#'+randomBytes(20).toString('base64url');
 const body={email,password};
 const signup=await request(A+'/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!signup.ok){
  // Fixed status/code categories only; no response body, addresses, headers
  // or tokens enter CI. The SMTP sink and network are isolated.
  let category='OTHER';
  try {
   const reply=await signup.json();
   const code=String(reply?.code||'');
   const known=new Set(['email_address_invalid','email_provider_disabled',
    'signup_disabled','validation_failed','weak_password',
    'email_address_not_authorized','unexpected_failure','over_email_send_rate_limit']);
   if(known.has(code))category=code.toUpperCase();
   else {
    // GoTrue v2 may use msg/error instead of a structured Auth code.
    // Classify fixed causes only; never emit arbitrary text from the body.
    const hint=[reply?.msg,reply?.error,reply?.message,reply?.error_description]
     .filter(v=>typeof v==='string'&&v.length<=1024).join(' ').toLowerCase();
    if(/database error|database.*(?:saving|creating)|sqlstate|constraint violation/.test(hint))
     category='DB_WRITE';
    else if(/(?:smtp|mailer|email).*(?:send|deliver|refused|failed)|(?:send|deliver).*email/.test(hint))
     category='SMTP_DELIVERY';
    else if(/(?:jwt|signing key).*(?:invalid|failed)|invalid.*(?:jwt|signing key)/.test(hint))
     category='JWT_SIGNING';
    else if(/(?:permission denied|insufficient privilege|not authorized)/.test(hint))
     category='DB_PERMISSION';
   }
  }catch{}
  const status=[400,401,403,404,409,422,429,500,502,503].includes(signup.status)?signup.status:'OTHER';
  refuse('SYNTHETIC_SIGNUP_'+status+'_'+category);
 }
 await confirmFromSmtp();
 await verifySessionLifecycle(body);
 if(process.argv[2]==='--extended-synthetic'){
  const userId=await verifyMfaLifecycle(body);
  console.log('M44_SYNTHETIC_TOTP_AAL2_AND_UNENROLL_VERIFIED');
  await verifyPasswordRecovery(body,userId);
  console.log('M44_SYNTHETIC_PASSWORD_RECOVERY_AND_OLD_SESSION_DENIAL_VERIFIED');
 }
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)try{
 await run();
 console.log('M44_ISOLATED_GOTRUE_NEW_ES256_SIGNUP_SMTP_REFRESH_LOGOUT_PASS');
}catch(e){
 const code=String(e?.message||'');
 console.error(/^M44_AUTH_PROBE_[A-Z0-9_]+$/.test(code)?code:'M44_AUTH_PROBE_UNKNOWN_ERROR');
 process.exitCode=1;
}
