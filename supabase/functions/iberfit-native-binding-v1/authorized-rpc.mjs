// Server-side only: caller bearer; never service-role credentials.
const REF='gjztkdwfmunnzhtvxrsu';
export function createNativeBindingAuthorityRpc({publishableKey,fetchImpl=globalThis.fetch}={}){
 if(typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_')||typeof fetchImpl!=='function')throw Error('CL360_NATIVE_BINDING_CONFIG');
 return async ({token,request,signal})=>{
  const controller=new AbortController();const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  const timer=setTimeout(abort,8000);
  try{
   if(controller.signal.aborted)throw Error('CL360_NATIVE_BINDING_DENIED');
   const response=await fetchImpl(`https://${REF}.supabase.co/rest/v1/rpc/iberfit_free_activity_v1`,{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',headers:{apikey:publishableKey,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({p_operation:'native-binding-authority',p_request:request}),signal:controller.signal});
   if(controller.signal.aborted||!response.ok)throw Error('CL360_NATIVE_BINDING_DENIED');const r=await response.json();if(controller.signal.aborted)throw Error('CL360_NATIVE_BINDING_DENIED');return r;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 };
}
