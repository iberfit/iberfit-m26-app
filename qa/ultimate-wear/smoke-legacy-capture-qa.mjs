// One synthetic QA login; no sporting writes, no token or credentials logged.
import { randomBytes, randomUUID } from 'node:crypto';
const REF='gjztkdwfmunnzhtvxrsu',BASE='https://'+REF+'.supabase.co';
const check=(v,code)=>{if(!v)throw Error(code)};
let bearer;
try{
 check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY==='iberfit/iberfit-m26-app'&&process.env.GITHUB_REF_NAME==='review/ultimate-wear-qa-package-20261220'&&process.env.GITHUB_EVENT_NAME==='push','CAPTURE_QA_SMOKE_CONTEXT');
 const key=process.env.M26_SUPABASE_PUBLISHABLE_KEY,email=process.env.M26_QA_CLIENT_A_EMAIL,password=process.env.M26_QA_CLIENT_A_PASSWORD;
 check(/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(key||'')&&email&&password,'CAPTURE_QA_SMOKE_CREDENTIALS');
 const headers={apikey:key,'Content-Type':'application/json',Origin:'https://m26-canary.iberfit.cl'};
 const login=await fetch(BASE+'/auth/v1/token?grant_type=password',{method:'POST',headers,body:JSON.stringify({email,password}),redirect:'error',signal:AbortSignal.timeout(15000)});
 check(login.ok,'CAPTURE_QA_SMOKE_LOGIN_DENIED');
 const auth=await login.json();bearer=auth.access_token;
 check(typeof bearer==='string'&&bearer.split('.').length===3&&bearer.length<8192,'CAPTURE_QA_SMOKE_TOKEN');
 const clientId='57f56a87-d04e-47d5-b1cc-8d4939d7c804';
 const result=await fetch(BASE+'/functions/v1/iberfit-native-binding-v1',{method:'POST',headers:{...headers,Authorization:'Bearer '+bearer},body:JSON.stringify({operation:'offline-capture',clientId,challenge:randomBytes(32).toString('hex'),workoutId:randomUUID()}),redirect:'error',signal:AbortSignal.timeout(15000)});
 check(result.status===403||result.status===503,'CAPTURE_QA_SMOKE_LEGACY_UNEXPECTED_'+result.status);
 const body=await result.json();
 check(body?.code===(result.status===403?'CL360_BINDING_DENIED':'CL360_BINDING_UNAVAILABLE')&&Object.keys(body).length===1,'CAPTURE_QA_SMOKE_DENIAL_MISMATCH');
 console.log(result.status===403?'CAPTURE_QA_LEGACY_AUTHENTICATED_DENIAL_403_PASS':'CAPTURE_QA_LEGACY_MASTER_CLOSED_503');
}catch(e){console.error(/^CAPTURE_QA_SMOKE_[A-Z0-9_]+$/.test(e?.message)?e.message:'CAPTURE_QA_SMOKE_FAILED');process.exitCode=1;}
finally{
 if(bearer){
  try{const r=await fetch(BASE+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:process.env.M26_SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+bearer},redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok){console.error('CAPTURE_QA_SMOKE_LOCAL_LOGOUT_FAILED');process.exitCode=1;}}
  catch{console.error('CAPTURE_QA_SMOKE_LOCAL_LOGOUT_FAILED');process.exitCode=1;}
 }
}
