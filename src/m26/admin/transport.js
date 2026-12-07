import {createM26Transport} from '../supabase-transport.js';
import {verifyInvitationReceipt} from '../workflows/coach-invitation-outcome.js';
import {createQaInFlightReadGate} from '../domain/qa-inflight-read-gate.js';

const RPC=Object.freeze({context:'iberfit_application_context_v14',bootstrap:'iberfit_admin_bootstrap_v14',execute:'iberfit_admin_execute_v14'});
const CLIENT_INVITE_FUNCTION='/functions/v1/iberfit-admin-client-invite-v1';
const USER_DECOMMISSION_FUNCTION='/functions/v1/iberfit-admin-user-decommission-v1';
const MEDIA_REVIEW_FUNCTION='/functions/v1/iberfit-admin-media-review-v1';
const MISSING=/PGRST202|not find the function|M26_HTTP_404/i;
const DEFAULT_TIMEOUT_MS=12_000;
const MEDIA_REVIEW_TIMEOUT_MS=30_000;
const PRIVILEGED_WEBAUTHN_FACTOR_ID='65000000-0000-4000-8000-000000000002';

function requestTimeout(runtime){
  return Math.max(1_000,Math.min(Number(runtime?.timeoutMs||DEFAULT_TIMEOUT_MS),30_000));
}

export function createAdminTransport({runtime,fetchImpl=globalThis.fetch}={}){
  const url=new URL(String(runtime?.url||''));
  if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw new Error('M26_ADMIN_HTTPS_REQUIRED');
  const key=String(runtime?.publishableKey||runtime?.anonKey||'');
  const timeoutMs=requestTimeout(runtime);
  let authTransport=null;
  const privilegedAuth=()=>{
    if(!authTransport)authTransport=createM26Transport(runtime,{fetchImpl});
    return authTransport;
  };

  async function requestDirect(path,token,body,{timeout=timeoutMs}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),Math.max(1_000,Math.min(Number(timeout)||timeoutMs,30_000)));
    try{
      const response=await fetchImpl(`${url.origin}${path}`,{
        method:'POST',
        credentials:'omit',
        cache:'no-store',
        redirect:'error',
        referrerPolicy:'no-referrer',
        signal:controller.signal,
        headers:{
          apikey:key,
          authorization:`Bearer ${token}`,
          'content-type':'application/json',
          'x-client-info':`iberfit-m26-admin/${runtime?.version||'26.0.0'}`,
        },
        body:JSON.stringify(body),
      });
      const payload=response.status===204
        ?null
        :(response.headers?.get?.('content-type')||'').includes('json')
          ?await response.json().catch(()=>({}))
          :await response.text().catch(()=>'');
      if(!response.ok){
        const error=new Error(payload?.code||payload?.message||payload?.error||`M26_HTTP_${response.status}`);
        error.status=response.status;
        error.body=payload;
        throw error;
      }
      return Array.isArray(payload)&&payload.length===1?payload[0]:payload;
    }catch(error){
      if(error?.name==='AbortError')throw new Error('M26_TIMEOUT');
      throw error;
    }finally{
      clearTimeout(timer);
    }
  }

  const qaPendingReads=createQaInFlightReadGate({enabled:runtime?.qaOnly===true});
  function request(path,token,body,options={}){
    if(path==='/rest/v1/rpc/iberfit_application_context_v14'
      &&body&&typeof body==='object'&&!Array.isArray(body)
      &&Object.keys(body).length===0&&Object.keys(options).length===0){
      return qaPendingReads.run({token,name:path,params:'{}',
        request:()=>requestDirect(path,token,body,options)});
    }
    return requestDirect(path,token,body,options);
  }

  async function rpc(name,token,params={}){
    return request(`/rest/v1/rpc/${name}`,token,params);
  }

  async function optional(name,token,params={}){
    try{
      const data=await rpc(name,token,params);
      if(data?.ok!==true)throw new Error('M26_EXTENSION_NOT_CONFIRMED');
      return Object.freeze({available:true,reason:null,data:Object.freeze({...data,available:true})});
    }catch(error){
      if(error?.status===403)return Object.freeze({available:false,reason:'forbidden',data:null});
      if(error?.status===404||MISSING.test(String(error?.message||error)))return Object.freeze({available:false,reason:'missing',data:null});
      throw error;
    }
  }

  async function listMediaReview(token){
    const result=await request(MEDIA_REVIEW_FUNCTION,token,{action:'list'},{timeout:MEDIA_REVIEW_TIMEOUT_MS});
    if(result?.ok!==true||!Array.isArray(result?.candidates)||!Array.isArray(result?.inventory)||!result?.summary||typeof result.summary!=='object'){
      throw new Error('M26_ADMIN_MEDIA_REVIEW_LIST_INVALID');
    }
    return Object.freeze({
      ...result,
      summary:Object.freeze({...result.summary}),
      candidates:Object.freeze(result.candidates.map((item)=>Object.freeze({...item}))),
      inventory:Object.freeze(result.inventory.map((item)=>Object.freeze({...item,job:item?.job?Object.freeze({...item.job}):null}))),
    });
  }

  async function execute(token,command){
    const type=String(command?.type||'').trim().toUpperCase();
    const result=['ADMIN_CLIENTE_CREAR','ADMIN_CLIENTE_REENVIAR_INVITACION'].includes(type)
      ?await request(CLIENT_INVITE_FUNCTION,token,{command})
      :type==='ADMIN_USUARIO_ELIMINAR'
        ?await request(USER_DECOMMISSION_FUNCTION,token,{command})
        :type.startsWith('ADMIN_MEDIA_REVIEW_')
          ?await request(MEDIA_REVIEW_FUNCTION,token,{command},{timeout:MEDIA_REVIEW_TIMEOUT_MS})
          :type==='ADMIN_COACH_DISPONIBILIDAD_GUARDAR'
            ?await rpc('iberfit_admin_coach_availability_v1',token,{p_command:command})
            :await rpc(RPC.execute,token,{p_command:command});
    if(result?.ok!==true||!['ack','duplicate'].includes(String(result?.kind||'').toLowerCase()))throw new Error('M26_ADMIN_MUTATION_NOT_CONFIRMED');
    if(type==='ADMIN_COACH_DISPONIBILIDAD_GUARDAR'&&(result.operationId!==command.operationId||result.commandType!==type||result.entityId!==command.entityId||result.coachUserId!==command.payload?.coachUserId||result.action!==command.payload?.action||(command.payload?.slotId&&result.slotId!==command.payload.slotId)))throw new Error('M26_ADMIN_MUTATION_NOT_CONFIRMED');
    if(['ADMIN_CLIENTE_CREAR','ADMIN_CLIENTE_REENVIAR_INVITACION'].includes(type))
      verifyInvitationReceipt(result,{type,operationId:command.operationId,clientId:type==='ADMIN_CLIENTE_REENVIAR_INVITACION'?command.entityId:null});
    return Object.freeze({...result});
  }

  return Object.freeze({
    applicationContextOptional:(token)=>optional(RPC.context,token),
    bootstrapOptional:(token)=>optional(RPC.bootstrap,token),
    privilegedWebAuthnFactorId:PRIVILEGED_WEBAUTHN_FACTOR_ID,
    authAssuranceContext:(token)=>privilegedAuth().authAssuranceContext(token),
    authUser:(token)=>privilegedAuth().authUser(token),
    challengeWebAuthn:(token,factorId)=>privilegedAuth().challengeWebAuthn(token,factorId),
    verifyWebAuthn:(token,payload)=>privilegedAuth().verifyWebAuthn(token,payload),
    listMediaReview,
    execute,
  });
}
