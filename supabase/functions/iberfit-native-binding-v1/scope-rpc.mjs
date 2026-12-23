// Private Edge helper. No service role, no fallback to broad gateway.
export const QA_PROJECT_REF='gjztkdwfmunnzhtvxrsu',PRODUCTION_PROJECT_REF='pjhmrhejsoofmouedavw';
export function bindingDeployment(projectRef=QA_PROJECT_REF){
 if(projectRef!==QA_PROJECT_REF&&projectRef!==PRODUCTION_PROJECT_REF)deny();
 const production=projectRef===PRODUCTION_PROJECT_REF;
 return Object.freeze({projectRef,production,url:'https://'+projectRef+'.supabase.co',origin:production?'https://app.iberfit.cl':'https://m26-canary.iberfit.cl'});
}
const RPC=Object.freeze({native:'iberfit_native_binding_authority_v1',guided:'iberfit_wear_guided_authority_v1'});
const deny=()=>{throw Error('CL360_AUTHORITY_SCOPE_DENIED');};
const isPlain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>isPlain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(v);
const challenge=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const guidedFields=['accountId','clientId','authSession','occurrenceId','sessionId','executionId','challenge'];
const valid=(r,kind)=>kind==='native'?exact(r,['clientId','challenge'])&&uuid(r.clientId)&&challenge(r.challenge):
 exact(r,guidedFields)&&guidedFields.slice(0,-1).every(k=>uuid(r[k]))&&challenge(r.challenge);
export function createScopeAuthorityRpc({kind,publishableKey,fetchImpl=globalThis.fetch,projectRef=QA_PROJECT_REF}={}){
 const {projectRef:REF}=bindingDeployment(projectRef);
 if(!Object.hasOwn(RPC,kind)||typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_')||typeof fetchImpl!=='function')deny();
 return async ({token,request,signal}={})=>{
  if(signal?.aborted||typeof token!=='string'||token.length<1||token.length>8192||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(token)||!valid(request,kind))deny();
  const body=JSON.stringify({p_request:{...request}});
  const controller=new AbortController(), abort=()=>controller.abort();
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  const timer=setTimeout(abort,8000);
  let reader;
  try{
   if(controller.signal.aborted)deny();
   const response=await fetchImpl('https://'+REF+'.supabase.co/rest/v1/rpc/'+RPC[kind],{
    method:'POST',redirect:'error',cache:'no-store',credentials:'omit',
    headers:{apikey:publishableKey,authorization:'Bearer '+token,'content-type':'application/json'},body,signal:controller.signal
   });
   if(controller.signal.aborted||!response.ok||!response.body)deny();
   const decoder=new TextDecoder('utf-8',{fatal:true});let n=0,json='';
   reader=response.body.getReader();
   // A receipt carries IDs and a challenge only, never a prescription.
   for(;;){
    const part=await reader.read();if(controller.signal.aborted)deny();if(part.done)break;
    n+=part.value.byteLength;if(n>4096)deny();json+=decoder.decode(part.value,{stream:true});
   }
   json+=decoder.decode();const result=JSON.parse(json);if(controller.signal.aborted)deny();return result;
  }finally{
   clearTimeout(timer);signal?.removeEventListener('abort',abort);abort();
   if(reader)reader.cancel().catch(()=>{});
  }
 };
}
