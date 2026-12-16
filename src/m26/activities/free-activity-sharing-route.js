import {createFreeActivityCoachPanel} from './free-activity-coach-panel.js';
import {createFreeActivitySupabase} from './free-activity-supabase.js';
import {FREE_ACTIVITY_COACH_PURPOSE} from './free-activity-coach-history.js';

export const freeActivitySharingHost=()=>'<section class="m26-panel" data-free-activity-sharing-host></section>';
const same=(a,b)=>!!a&&!!b&&a.role===b.role&&a.actorId===b.actorId&&a.clientId===b.clientId&&a.lease===b.lease;
// Mounted only from the authenticated synthetic Canary route. Demand-only; no
// cached authorizations, no remote request during shell mount, no inferred grants.
export function createFreeActivitySharingRoute({root,getScope,subscribeScope,runtime,getToken,ensureCoachAssurance,scope=globalThis,fetchImpl,createApi=createFreeActivitySupabase,createCoachPanel=createFreeActivityCoachPanel}={}){
 let disposed=false,host=null,captured=null,api=null,panel=null,grant=null,assignmentId,epoch=0,active=null;
 const visible=()=>scope.document?.visibilityState==='visible';
 const current=()=>!disposed&&visible()&&host?.isConnected&&same(captured,getScope());
 function clear(){epoch++;active?.abort();active=null;panel?.destroy();panel=null;api?.destroy();api=null;grant=null;assignmentId=undefined;host?.replaceChildren();host=null;captured=null;}
 function mount(){const next=root.querySelector('[data-free-activity-sharing-host]'),s=getScope();if(next===host&&current())return;clear();if(disposed||!next||!s||!visible())return;host=next;captured=Object.freeze({...s});const doc=host.ownerDocument;
  const el=(tag,text)=>{const x=doc.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
  const title=el('h3',s.role==='client'?'Compartir entrenamientos libres':'Entrenamientos libres del cliente');const info=el('p',s.role==='client'?'Elige con quién compartir fecha, deporte, tiempo y distancia de tus actividades sincronizadas. No se comparten pulsaciones, rutas ni series.':'Consulta únicamente los resúmenes autorizados de actividades libres, separados de la planificación.');const open=el('button',s.role==='client'?'Consultar permisos':'Consultar actividades compartidas');open.type='button';const status=el('p');status.setAttribute('role','status');const body=el('div');host.append(title,info,open,status,body);
  try{api=createApi({runtime,enabled:true,getScope:()=>current()?{...captured,...(assignmentId?{assignmentId}:{})}:null,getToken,ensureCoachAssurance,fetchImpl});}catch{open.disabled=true;status.textContent='La consulta no está disponible.';return;}
  function still(n){return n===epoch&&current()&&!active?.signal.aborted;}
  function error(n){if(still(n)){body.replaceChildren();status.textContent='No se pudo confirmar el acceso. Vuelve a consultar.';}}
  async function load(){if(active||!current())return;panel?.destroy();panel=null;body.replaceChildren();grant=null;assignmentId=undefined;const n=++epoch;active=new AbortController();open.disabled=true;status.textContent='Comprobando autorización…';
   try{const list=await api.recipients({signal:active.signal});if(!still(n))return;
    if(s.role==='coach'){
     if(list.length!==1){status.textContent='No hay una asignación vigente confirmada.';return;}
     assignmentId=list[0].assignmentId;grant=await api.grant({assignmentId,signal:active.signal});if(!still(n))return;
     if(!grant.allowed){status.textContent='El cliente no ha autorizado estos resúmenes.';return;}
     status.textContent='Autorización confirmada para la consulta.';
     panel=createCoachPanel({root:body,scope,includeOverview:true,getScope:()=>current()&&grant?.allowed?{role:'coach',area:'expediente',purpose:FREE_ACTIVITY_COACH_PURPOSE,allowed:true,coachId:s.actorId,lease:s.lease,clientId:s.clientId,assignmentId,consentRevision:grant.revision}:null,subscribeScope:()=>()=>{},read:(request,opts)=>api.readCoach(request,opts)});
     void panel.open();return;
    }
    if(!list.length){status.textContent='No hay entrenadores con una asignación vigente.';return;}
    // Keep discovery and subsequent CAS separate; fetch each grant only on demand.
    status.textContent='Selecciona el entrenador para revisar su autorización.';
    for(const recipient of list){const row=el('section');const name=el('strong',recipient.displayName);const check=el('button','Revisar permiso');check.type='button';const detail=el('p');row.append(name,check,detail);body.append(row);
     check.addEventListener('click',async()=>{if(active||!current())return;const k=++epoch;active=new AbortController();check.disabled=true;open.disabled=true;try{const v=await api.grant({assignmentId:recipient.assignmentId,signal:active.signal});if(!still(k))return;if(v.coachId!==recipient.coachId)throw Error('M26_FREE_RECIPIENT_CHANGED');detail.textContent=v.allowed?'Compartición autorizada.':'Compartición no autorizada.';const change=el('button',v.allowed?'Retirar acceso':'Autorizar acceso');change.type='button';detail.append(' ',change);change.addEventListener('click',async()=>{if(active||!current()||!change.isConnected)return;if(!v.allowed&&scope.confirm?.(`¿Compartir tus resúmenes de entrenamiento con ${recipient.displayName}?`)!==true)return;const j=++epoch;active=new AbortController();change.disabled=true;open.disabled=true;try{const receipt=await api.setGrant({assignmentId:recipient.assignmentId,expectedRevision:v.revision,expectedCoachId:v.coachId,expectedAssignmentRevision:v.assignmentRevision,allowed:!v.allowed,signal:active.signal});if(still(j))detail.textContent=receipt.allowed?'Acceso autorizado.':'Acceso retirado.';}catch{if(still(j))detail.textContent='No se confirmó el cambio. Vuelve a revisar el permiso.';}finally{if(j===epoch){active=null;open.disabled=false;}}});}catch{if(still(k))detail.textContent='No se pudo verificar el permiso.';}finally{if(k===epoch){active=null;check.disabled=false;open.disabled=false;}}});
    }
   }catch{error(n);}finally{if(n===epoch){active=null;open.disabled=false;}}
  }
  open.addEventListener('click',()=>void load());
 }
 const invalidate=()=>{clear();mount();};const un=subscribeScope(invalidate);root.addEventListener('m26:shell-rendered',mount);scope.document.addEventListener('visibilitychange',invalidate);scope.addEventListener('pagehide',clear);scope.addEventListener('pageshow',mount);scope.addEventListener('offline',invalidate);mount();
 return Object.freeze({destroy(){disposed=true;clear();un();root.removeEventListener('m26:shell-rendered',mount);scope.document.removeEventListener('visibilitychange',invalidate);scope.removeEventListener('pagehide',clear);scope.removeEventListener('pageshow',mount);scope.removeEventListener('offline',invalidate);}});
}
