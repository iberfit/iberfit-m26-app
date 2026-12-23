import { assertKnownRole } from './role-policy.js';
import {ADMIN_AREAS,ADMIN_NAVIGATION} from '../admin/navigation.js';

export const M26_AREAS = Object.freeze({
  acceso: Object.freeze({ key: 'acceso', label: 'Acceso', title: 'Acceso IBERFIT', scope: 'public', roles: [] }),
  hoy: Object.freeze({ key: 'hoy', label: 'Hoy', title: 'Hoy en IBERFIT', scope: 'global', roles: ['coach', 'client'] }),
  clientes: Object.freeze({ key: 'clientes', label: 'Clientes', title: 'Clientes', scope: 'global', roles: ['coach'] }),
  expediente: Object.freeze({ key: 'expediente', label: 'Expediente', title: 'Expediente IBERFIT', scope: 'selected-client', roles: ['coach'] }),
  iri: Object.freeze({ key: 'iri', label: 'Diagnóstico IRI', title: 'Diagnóstico IRI', scope: 'selected-client', roles: ['coach'] }),
  informes: Object.freeze({ key: 'informes', label: 'Informes', title: 'Informes', scope: 'client-context', roles: ['coach','client'] }),
  planificacion: Object.freeze({ key: 'planificacion', label: 'Planificación', title: 'Planificación', scope: 'client-context', roles: ['coach', 'client'] }),
  agenda: Object.freeze({ key: 'agenda', label: 'Agenda', title: 'Agenda', scope: 'global', roles: ['coach'] }),
  sesion: Object.freeze({ key: 'sesion', label: 'Sesiones', title: 'Sesiones', scope: 'client-context', roles: ['coach', 'client'] }),
  progreso: Object.freeze({ key: 'progreso', label: 'Progreso', title: 'Progreso y seguimiento', scope: 'client-context', roles: ['coach', 'client'] }),
  actividad: Object.freeze({ key: 'actividad', label: 'Actividad', title: 'Actividad, hábitos y dispositivos', scope: 'client-context', roles: ['coach', 'client'] }),
  notas: Object.freeze({ key: 'notas', label: 'Notas privadas', title: 'Notas privadas del entrenador', scope: 'selected-client', roles: ['coach'] }),
  inteligencia: Object.freeze({ key: 'inteligencia', label: 'Inteligencia', title: 'Inteligencia IBERFIT', scope: 'selected-client', roles: ['coach'] }),
  biblioteca: Object.freeze({ key: 'biblioteca', label: 'Biblioteca', title: 'Biblioteca visual', scope: 'global', roles: ['coach','admin'] }),
  retos: Object.freeze({ key: 'retos', label: 'Retos y comunidad', title: 'Retos y comunidad', scope: 'client-context', roles: ['coach', 'client'] }),
  ajustes: Object.freeze({ key: 'ajustes', label: 'Ajustes', title: 'Ajustes', scope: 'global', roles: ['coach', 'client'] }),
  verificacion: Object.freeze({ key: 'verificacion', label: 'Sincronización', title: 'Estado de cambios', scope: 'global', roles: ['coach'] }),
  mensajes: Object.freeze({ key: 'mensajes', label: 'Mensajes', title: 'Mensajes IBERFIT', scope: 'global', roles: ['coach','client'] }),
  ...ADMIN_AREAS,
});

const AREA_ALIASES = Object.freeze({
  inicio: 'hoy',home: 'hoy',cliente: 'expediente',diagnostico: 'iri',diagnóstico: 'iri',plan: 'planificacion',planificación: 'planificacion',entrenar: 'sesion',sesiones: 'sesion',informe: 'informes',reportes: 'informes',cliente360: 'progreso','cliente-360': 'progreso',cliente_360: 'progreso',library: 'biblioteca',qa: 'verificacion',mensaje:'mensajes',mensajes:'mensajes',comunicacion:'mensajes',comunicación:'mensajes',administracion:'admin-inicio',administración:'admin-inicio',usuarios:'admin-usuarios',equipo:'admin-equipo',operaciones:'admin-operaciones',auditoria:'admin-auditoria',auditoría:'admin-auditoria',
  comunidad: 'retos',
  challenges: 'retos',
  configuracion: 'ajustes',
  configuración: 'ajustes',
  settings: 'ajustes',
});

const NAVIGATION = Object.freeze({
  admin: Object.freeze({...ADMIN_NAVIGATION}),
  coach: Object.freeze({
    primary: ['hoy', 'clientes', 'agenda', 'biblioteca'],
    context: ['expediente', 'iri', 'planificacion', 'sesion', 'progreso', 'actividad', 'informes', 'retos', 'notas', 'inteligencia'],
    tools: ['mensajes', 'ajustes', 'verificacion'],
    mobile: ['hoy', 'clientes', 'agenda', 'mensajes'],
  }),
  client: Object.freeze({
    primary: ['hoy', 'planificacion', 'sesion', 'progreso'],
    context: ['informes', 'actividad', 'mensajes', 'retos'],
    tools: ['ajustes'],
    mobile: ['hoy', 'planificacion', 'sesion', 'progreso'],
  }),
});

export function canonicalArea(value) {const requested=String(value||'').trim().toLowerCase();if(M26_AREAS[requested])return requested;return AREA_ALIASES[requested]||null;}
export function areaDefinition(value){const key=canonicalArea(value);return key?M26_AREAS[key]:null;}
function resolveItems(keys){return keys.map((key)=>M26_AREAS[key]);}
export function navigationForRole(value){const role=assertKnownRole(value);const model=NAVIGATION[role];return Object.freeze({role,primary:Object.freeze(resolveItems(model.primary)),context:Object.freeze(resolveItems(model.context)),tools:Object.freeze(resolveItems(model.tools)),mobile:Object.freeze(resolveItems(model.mobile))});}
export function roleHome(value){const role=assertKnownRole(value);return role==='admin'?'admin-inicio':'hoy';}
export function areaAllowedForRole(area,role){
  const definition=areaDefinition(area);
  const normalized=assertKnownRole(role);
  if(normalized==='admin'){
    const key=definition?.key||'';
    return Boolean(
      definition?.roles?.includes('admin')&&
      (key.startsWith('admin-')||key==='biblioteca')
    );
  }
  return Boolean(definition?.roles?.includes(normalized));
}

const MOBILE_MORE_SELECTOR='details.m26-mobile-more';
const ADMIN_SHELL_SELECTOR='.m26-shell[data-m26-role="admin"]';
const GUIDED_TOUR_SELECTOR='[data-m26-guided-tour]';
const MOBILE_MORE_ROUTE_SELECTOR='[data-m26-area]';
const MOBILE_MORE_POINTER_TYPES=new Set(['touch','pen']);
const MOBILE_MORE_RETARGET_WINDOW_MS=700;
const MOBILE_MORE_BRIDGE_KEY='__IBERFIT_M26_MOBILE_MORE_TOUCH_RETARGET_V1__';

function normalizeMobileMorePointerType(event){
  return String(event?.pointerType||'').trim().toLowerCase();
}

function mobileMoreRouteControl(node){
  const areaButton=node?.closest?.(MOBILE_MORE_ROUTE_SELECTOR)||null;
  if(!areaButton)return null;
  const details=areaButton.closest?.(MOBILE_MORE_SELECTOR)||null;
  const adminShell=areaButton.closest?.(ADMIN_SHELL_SELECTOR)||null;
  return details&&adminShell?areaButton:null;
}

export function resolvePhysicalMobileMoreRoute(documentLike,event){
  const x=Number(event?.clientX);
  const y=Number(event?.clientY);
  if(!Number.isFinite(x)||!Number.isFinite(y))return null;
  const hit=documentLike?.elementFromPoint?.(x,y)||null;
  return mobileMoreRouteControl(hit);
}

function mobileMoreTouchList(value){
  try{return [...(value||[])];}catch{return [];}
}

export function createMobileMoreTouchRetargetBridge({
  documentLike=globalThis.document,
  setTimeoutFn=globalThis.setTimeout?.bind?.(globalThis),
  clearTimeoutFn=globalThis.clearTimeout?.bind?.(globalThis),
}={}){
  if(!documentLike?.addEventListener||!documentLike?.removeEventListener){
    throw new Error('M26_MOBILE_MORE_TOUCH_DOCUMENT_REQUIRED');
  }

  let pointerGesture=null;
  let touchGesture=null;
  let expiryTimer=null;
  let installed=false;
  let committedPointer=null;

  function clearExpiry(){
    if(expiryTimer===null)return;
    clearTimeoutFn?.(expiryTimer);
    expiryTimer=null;
  }

  function clearGestures(){
    clearExpiry();
    pointerGesture=null;
    touchGesture=null;
  }

  function armExpiry(){
    clearExpiry();
    if(typeof setTimeoutFn!=='function')return;
    expiryTimer=setTimeoutFn(()=>{
      expiryTimer=null;
      pointerGesture=null;
      touchGesture=null;
    },MOBILE_MORE_RETARGET_WINDOW_MS);
  }

  function createGesture(button,idKey,idValue){
    const details=button?.closest?.(MOBILE_MORE_SELECTOR)||null;
    if(!details||!(details.open||details.hasAttribute?.('open')))return null;
    return {button,details,[idKey]:idValue,armed:false};
  }

  function armGesture(gesture,point){
    if(!gesture)return false;
    const button=resolvePhysicalMobileMoreRoute(documentLike,point);
    if(button!==gesture.button)return false;
    gesture.armed=true;
    armExpiry();
    return true;
  }

  function onPointerDown(event){
    committedPointer=null;
    pointerGesture=null;
    if(event?.isPrimary===false)return;
    if(!MOBILE_MORE_POINTER_TYPES.has(normalizeMobileMorePointerType(event)))return;
    const button=resolvePhysicalMobileMoreRoute(documentLike,event);
    if(!button)return;
    pointerGesture=createGesture(button,'pointerId',event?.pointerId);
  }

  function onPointerUp(event){
    const current=pointerGesture;
    if(!current)return;
    if(event?.isPrimary===false||event?.pointerId!==current.pointerId||!MOBILE_MORE_POINTER_TYPES.has(normalizeMobileMorePointerType(event))){
      pointerGesture=null;
      return;
    }
    if(!armGesture(current,event))pointerGesture=null;
  }

  function onPointerCancel(event){
    const current=pointerGesture;
    if(!current)return;
    if(event?.pointerId===undefined||event.pointerId===current.pointerId)pointerGesture=null;
  }

  function onTouchStart(event){
    committedPointer=null;
    touchGesture=null;
    const changed=mobileMoreTouchList(event?.changedTouches);
    const active=mobileMoreTouchList(event?.touches);
    if(changed.length!==1||active.length>1)return;
    const point=changed[0];
    const button=resolvePhysicalMobileMoreRoute(documentLike,point);
    if(!button)return;
    touchGesture=createGesture(button,'touchId',point?.identifier);
  }

  function onTouchEnd(event){
    const current=touchGesture;
    if(!current)return;
    const point=mobileMoreTouchList(event?.changedTouches).find((item)=>item?.identifier===current.touchId)||null;
    if(!point){
      touchGesture=null;
      return;
    }
    if(!armGesture(current,point))touchGesture=null;
  }

  function onTouchCancel(event){
    const current=touchGesture;
    if(!current)return;
    const changed=mobileMoreTouchList(event?.changedTouches);
    if(!changed.length||changed.some((item)=>item?.identifier===current.touchId))touchGesture=null;
  }

  // The shell may commit a physical release before the browser dispatches
  // its compatibility click. Keep that receipt independent of the short
  // retarget timer: a heavy route render can delay the native click.
  function markCanonicalCommit(event){
    if(event?.isTrusted!==true||event.isPrimary===false||
       !MOBILE_MORE_POINTER_TYPES.has(normalizeMobileMorePointerType(event)))return false;
    committedPointer={pointerId:event.pointerId,pointerType:normalizeMobileMorePointerType(event)};
    clearGestures();
    return true;
  }

  function onClick(event){
    if(committedPointer&&event?.isTrusted===true&&Number(event.detail)>0){
      const type=normalizeMobileMorePointerType(event);
      // MouseEvent-only browsers omit pointer metadata. A new physical
      // pointerdown/touchstart clears the receipt; keyboard clicks (detail 0)
      // and synthetic controller clicks keep their normal behavior.
      const compatible=!type||type===committedPointer.pointerType||
        (type==='mouse'&&event.sourceCapabilities?.firesTouchEvents===true);
      const sameId=event.pointerId==null||event.pointerId<=0||
        !type||type==='mouse'||event.pointerId===committedPointer.pointerId;
      if(compatible&&sameId){
        committedPointer=null;
        clearGestures();
        event.preventDefault?.();
        event.stopImmediatePropagation?.();
        return;
      }
    }
    const current=touchGesture?.armed?touchGesture:pointerGesture?.armed?pointerGesture:null;
    if(!current)return;

    // Synthetic controller clicks are the canonical route path and must never
    // be intercepted. Keep the armed physical gesture for the later trusted
    // compatibility click that a browser may retarget to the <summary>.
    if(event?.isTrusted!==true)return;

    const directRoute=mobileMoreRouteControl(event?.target);
    if(directRoute===current.button){
      clearGestures();
      return;
    }

    const targetDetails=event?.target?.closest?.(MOBILE_MORE_SELECTOR)||null;
    const targetAdminShell=event?.target?.closest?.(ADMIN_SHELL_SELECTOR)||null;
    const targetGuidedTour=event?.target?.closest?.(GUIDED_TOUR_SELECTOR)||null;
    const button=current.button;
    const details=current.details;
    const buttonStillMounted=
      button?.isConnected!==false&&
      details?.contains?.(button)!==false;
    const retargetedWithinOriginal=targetDetails===details&&Boolean(targetAdminShell)&&buttonStillMounted;
    const residualAfterCanonicalCommit=Boolean(targetDetails)&&Boolean(targetAdminShell)&&!buttonStillMounted;
    // Chromium may touch-adjust the compatibility click to the nearby guided
    // tour even though pointer/touch hit-testing stayed on the same Admin route.
    const touchAdjustedToGuidedTour=Boolean(targetGuidedTour)&&buttonStillMounted;

    clearGestures();
    if(!retargetedWithinOriginal&&!residualAfterCanonicalCommit&&!touchAdjustedToGuidedTour)return;

    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    if(retargetedWithinOriginal||touchAdjustedToGuidedTour)button.click?.();
  }

  function install(){
    if(installed)return false;
    installed=true;
    documentLike.addEventListener('pointerdown',onPointerDown,{capture:true,passive:true});
    documentLike.addEventListener('pointerup',onPointerUp,{capture:true,passive:true});
    documentLike.addEventListener('pointercancel',onPointerCancel,{capture:true,passive:true});
    documentLike.addEventListener('touchstart',onTouchStart,{capture:true,passive:true});
    documentLike.addEventListener('touchend',onTouchEnd,{capture:true,passive:true});
    documentLike.addEventListener('touchcancel',onTouchCancel,{capture:true,passive:true});
    documentLike.addEventListener('click',onClick,{capture:true});
    return true;
  }

  function destroy(){
    if(!installed)return false;
    installed=false;
    committedPointer=null;
    clearGestures();
    documentLike.removeEventListener('pointerdown',onPointerDown,true);
    documentLike.removeEventListener('pointerup',onPointerUp,true);
    documentLike.removeEventListener('pointercancel',onPointerCancel,true);
    documentLike.removeEventListener('touchstart',onTouchStart,true);
    documentLike.removeEventListener('touchend',onTouchEnd,true);
    documentLike.removeEventListener('touchcancel',onTouchCancel,true);
    documentLike.removeEventListener('click',onClick,true);
    return true;
  }

  return Object.freeze({install,destroy,markCanonicalCommit});
}

export function installMobileMoreTouchRetargetBridge({globalLike=globalThis,documentLike=globalLike?.document}={}){
  if(!documentLike?.addEventListener)return null;
  const existing=globalLike?.[MOBILE_MORE_BRIDGE_KEY];
  if(existing?.destroy)return existing;
  const bridge=createMobileMoreTouchRetargetBridge({documentLike});
  bridge.install();
  try{globalLike[MOBILE_MORE_BRIDGE_KEY]=bridge;}catch{}
  return bridge;
}

export function markMobileMoreCanonicalCommit(event,documentLike=globalThis.document){
  const globalLike=documentLike?.defaultView||globalThis;
  const bridge=installMobileMoreTouchRetargetBridge({globalLike,documentLike});
  return bridge?.markCanonicalCommit?.(event)===true;
}

installMobileMoreTouchRetargetBridge();

// A high-priority task is a next-task navigation, never a synchronous click
// handler update. Browser support is optional (Safari, embedded PWA).
// No request, payload, owner identity or DOM node is retained by this helper.
export function schedulePriorityNavigation(commit,{windowLike=globalThis.window,priority='user-blocking'}={}){
  if(typeof commit!=='function')throw new TypeError('M26_NAVIGATION_COMMIT_REQUIRED');
  if(!['user-blocking','user-visible'].includes(priority))throw new TypeError('M26_NAVIGATION_PRIORITY_INVALID');
  const timer=windowLike?.setTimeout?.bind?.(windowLike);
  if(typeof timer!=='function')throw new TypeError('M26_NAVIGATION_TASK_TIMER_REQUIRED');
  let attempted=false;
  const once=()=>{
    if(attempted)return;
    attempted=true;
    commit();
  };
  const fallback=()=>{
    if(!attempted)timer(once,0);
  };
  const onTaskFailure=(error)=>{
    if(!attempted){fallback();return;}
    // A task error AFTER invocation is a real application failure, never an
    // excuse to replay the navigation. Preserve browser-visible diagnostics.
    if(typeof windowLike?.reportError==='function')windowLike.reportError(error);
    else queueMicrotask(()=>{throw error;});
  };
  const scheduler=windowLike?.scheduler;
  if(typeof scheduler?.postTask==='function'){
    try{
      // Priority applies to the scheduling slot, not to the user's permissions.
      // A rejected postTask is eligible for exactly one timer fallback *only*
      // if it was never invoked. Never replay a partially committed route.
      Promise.resolve(scheduler.postTask(once,{priority})).catch(onTaskFailure);
      return 'priority-task';
    }catch(error){
      onTaskFailure(error);
      return 'timer';
    }
  }
  fallback();
  return 'timer';
}
