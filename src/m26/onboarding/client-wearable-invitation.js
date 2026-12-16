import {clientGuidedWelcomeLegacySeed,clientGuidedWelcomeScopeKey,normalizeClientGuidedWelcomeState} from './client-guided-welcome.js';
import {providerReadiness} from '../wearables/contracts.js';
import {hasTrainingService} from '../domain/training-service.js';
import {zeroCostProviderReadiness} from '../wearables/free-policy.js';
import {iberfitSurfaceTranslate} from '../ui/i18n-surface.js';
import {getIberfitLanguage} from '../ui/i18n.js';
import {isConnected360ProdNativeAvailable} from '../wearables/v46-prod-native-channel.js';
import {isCertifiedNativeAutoSyncSource} from '../wearables/foreground-sync.js';

export const CONNECTED360_INVITATION_SCHEMA='iberfit.connected360.invitation.v1';
const PREFIX='iberfit.m26.connected360.invitation.v1:';
const NATIVE_PREFIX='iberfit.m26.connected360.native-invitation.v1:';
const RECOVERY_PREFIX='iberfit.m26.connected360.recovery.20261103:';
// Privacy-safe, double-hashed target account cohort. Never store a user ID,
// name, email, clinical measurements or grant in a public feature flag.
// This is UI targeting only; authorizations remain server + OS enforced.
const RECOVERY_COHORT=Object.freeze({a:'7c5ae781',b:'6f1b4c3f'});
const NATIVE_SCOPES=Object.freeze([
  ['steps','Pasos diarios'],['sleepMinutes','Duración del sueño'],
  ['restingHeartRate','Frecuencia cardíaca en reposo'],
  ['generalHeartRate','Frecuencia cardíaca general'],
  ['exerciseSessions','Actividades y entrenamientos observados'],
]);
// Recommended scopes are presented in plain language before explicit acceptance.
export const CONNECTED360_QUICK_LINK_SCOPES=Object.freeze(['generalHeartRate','exerciseSessions']);
const FINAL=new Set(['chosen','dismissed','suppressed']);
const ACTIVE=new Set(['active','connected','conectado']);
const INACTIVE_BY_CHOICE=new Set(['revoked','revocado','paused','pausado']);
function nativeSourceOptedOut(connections,capabilities){
  return capabilities.nativeReady===true&&Array.isArray(connections)&&connections.some(item=>
    String(item?.provider||item?.source||'').toLowerCase()==='health_connect'&&
    INACTIVE_BY_CHOICE.has(clean(item?.status||item?.state,32).toLowerCase()));
}
const STYLE_ID='data-m26-connected360-style';
const STYLE=[
  '[data-m26-connected360-invitation]{position:fixed;z-index:1180;right:clamp(12px,2.5vw,32px);bottom:max(16px,env(safe-area-inset-bottom));width:min(435px,calc(100vw - 24px));max-height:min(78vh,680px);overflow:auto;background:#f6f0e4;color:#18362a;border:1px solid rgba(165,127,65,.48);border-radius:18px;padding:clamp(19px,3vw,29px);box-shadow:0 18px 66px rgba(7,27,20,.30);box-sizing:border-box}',
  '[data-m26-connected360-invitation] .m26-connected360-eyebrow{display:block;color:#73581f;font-size:.71rem;font-weight:760;letter-spacing:.12em;text-transform:uppercase;margin:0 0 .7rem}',
  '[data-m26-connected360-invitation] h2{margin:0;max-width:25ch;font-size:clamp(1.4rem,3vw,1.85rem);line-height:1.17;letter-spacing:-.035em;color:#17372b}',
  '[data-m26-connected360-invitation] p{font-size:.93rem;line-height:1.55;margin:.8rem 0;color:#314d40}',
  '[data-m26-connected360-invitation] .m26-connected360-provider{border-top:1px solid rgba(23,55,43,.13);padding-top:.82rem;font-size:.88rem;font-weight:650}',
  '[data-m26-connected360-invitation] .m26-connected360-options{margin-top:.85rem;font-size:.87rem}',
  '[data-m26-connected360-invitation] .m26-connected360-options summary{min-height:44px;display:flex;align-items:center;cursor:pointer;text-decoration:underline;text-underline-offset:3px}',
  '[data-m26-connected360-invitation] .m26-connected360-scopes{display:grid;gap:.65rem;margin-top:1rem;border:0;padding:0;min-width:0}',
  '[data-m26-connected360-invitation] .m26-connected360-scopes legend{font-weight:750;font-size:.92rem;margin-bottom:.6rem}',
  '[data-m26-connected360-invitation] .m26-connected360-scopes label{display:flex;align-items:center;gap:.7rem;min-height:44px;font-size:.9rem;cursor:pointer}',
  '[data-m26-connected360-invitation] .m26-connected360-scopes input{width:20px;height:20px;flex:none;accent-color:#17543a}',
  '[data-m26-connected360-invitation] [data-m26-connected360-status]{font-size:.87rem;font-weight:600;min-height:1.25rem}',
  '[data-m26-connected360-invitation] button:disabled{opacity:.55;cursor:wait}',
  '[data-m26-connected360-invitation] .m26-connected360-actions{display:flex;gap:.6rem;flex-wrap:wrap;margin-top:1.15rem}',
  '[data-m26-connected360-invitation] button{min-height:44px;padding:.65rem 1rem;border-radius:10px;font:inherit;font-weight:700;cursor:pointer}',
  '[data-m26-connected360-action=start],[data-m26-connected360-action=resume]{background:#b99348;border:1px solid #89652a;color:#192b20}',
  '[data-m26-connected360-action=later]{background:transparent;border:1px solid rgba(23,55,43,.32);color:#18362a}',
  '[data-m26-connected360-invitation] button:focus-visible{outline:3px solid #74531b;outline-offset:3px}',
  '[data-m26-connected360-native] [data-m26-connected360-status]:empty{display:none}',
  '[data-m26-connected360-native] .m26-connected360-actions{display:grid;grid-template-columns:1fr;margin-top:.85rem;gap:.35rem}',
  '[data-m26-connected360-native] [data-m26-connected360-action=start]{background:#132E22;border-color:#132E22;color:#F5F5F0}',
  '[data-m26-connected360-native] [data-m26-connected360-action=later]{border-color:transparent;color:#314D40}',
  '[data-m26-connected360-native] .m26-connected360-privacy{margin-bottom:0}',
  '[data-m26-connected360-invitation] .m26-connected360-privacy{font-size:.77rem;line-height:1.5;margin-top:1.15rem;color:#51645a}',
  '@media(max-width:560px){[data-m26-connected360-invitation]{right:12px;bottom:calc(6.25rem + env(safe-area-inset-bottom));max-height:min(62dvh,540px)}}',
  '@media(prefers-reduced-motion:reduce){[data-m26-connected360-invitation]{scroll-behavior:auto;animation:none;transition:none}}',
].join('\n');
function hash(value){let result=0x811c9dc5;for(const char of String(value||'')){result^=char.charCodeAt(0);result=Math.imul(result,0x01000193);}return (result>>>0).toString(16).padStart(8,'0');}
export function connected360RecoveryCampaignKey({role='',userId=''}={}){
  const id=String(userId||'').trim();
  if(String(role||'').toLowerCase()!=='client'||!id)return null;
  if(hash('iberfit|c360|recovery|20261103|'+id)!==RECOVERY_COHORT.a
    ||hash('second-check|'+id+'|c360')!==RECOVERY_COHORT.b)return null;
  return RECOVERY_PREFIX+hash(id+'|20261103|recovery');
}
function clean(value,max=240){return String(value??'').trim().slice(0,max);}
function storageFrom(storage,scope){if(storage!==undefined)return storage;try{return scope?.localStorage||null;}catch{return null;}}
function readJson(storage,key){try{const raw=storage?.getItem?.(key);return raw?JSON.parse(raw):null;}catch{return null;}}
function persist(storage,key,status){try{storage?.setItem?.(key,JSON.stringify({schema:CONNECTED360_INVITATION_SCHEMA,status}));return true;}catch{return false;}}
export function connected360InvitationKey({userId,role,native=false}={}){
  const id=clean(userId);
  return clean(role,32).toLowerCase()==='client'&&id
    ?(native?NATIVE_PREFIX:PREFIX)+hash(id+'|client'):null;
}
export function connected360Capabilities(scope=globalThis){
  const rows=zeroCostProviderReadiness(providerReadiness(scope));
  const nativeReady=isConnected360ProdNativeAvailable(scope);
  const direct=nativeReady
    ?[{key:'health_connect',label:'Android · Health Connect'}]
    :rows.filter(item=>item.usableNow&&item.mode!=='local_file');
  return Object.freeze({
    direct:Object.freeze(direct.map(item=>Object.freeze({key:item.key,label:item.label}))),
    nativeReady,
    importReady:rows.some(item=>item.key==='normalized_file'&&item.importReady&&item.usableNow),
  });
}
// Native connection status alone is not proof of an OS-authorized sync.
// Keep the opt-in invitation until the owner actually has confirmed source
// evidence; never infer a watch model or override an explicit opt-out.
function verifiedLinkedSource(connections,capabilities={}){
  if(!Array.isArray(connections))return false;
  if(capabilities.nativeReady===true){
    return connections.some(item=>{
      if(String(item?.provider||item?.source||'').toLowerCase()!=='health_connect'
        ||!isCertifiedNativeAutoSyncSource(item))return false;
      const proof=item.lastSyncedAt||item.last_synced_at
        ||item.metadata?.lastConfirmedSyncAt;
      return typeof proof==='string'&&proof.length>0
        &&Number.isFinite(Date.parse(proof));
    });
  }
  return connections.some(item=>ACTIVE.has(
    clean(item?.status||item?.state,32).toLowerCase()
  ));
}
export function connected360InvitationDecision({role='',userId='',recorded=null,guideStatus='never',connections=[],capabilities={direct:[],importReady:false}}={}){
  if(!connected360InvitationKey({role,userId}))return Object.freeze({show:false,status:'unavailable'});
  if(verifiedLinkedSource(connections,capabilities))
    return Object.freeze({show:false,status:'connected'});
  const current=FINAL.has(recorded?.status)?recorded.status:'pending';
  if(FINAL.has(current))return Object.freeze({show:false,status:current});
  // The server-side source decision survives reinstall and local storage loss.
  // Do not solicit fresh consent for a deliberately paused/revoked source.
  if(nativeSourceOptedOut(connections,capabilities))return Object.freeze({show:false,status:'suppressed'});
  const ready=Boolean(capabilities.importReady||capabilities.direct?.length);
  return Object.freeze({show:ready&&(['completed','skipped'].includes(guideStatus)||(capabilities.nativeReady===true&&guideStatus==='never')),status:'pending',nativeReady:Boolean(capabilities.direct?.length)});
}
export function connected360InvitationMarkup(capabilities,language='es'){
  const t=(value)=>iberfitSurfaceTranslate(value,{language});
  const direct=Boolean(capabilities.direct?.length);
  if(capabilities.nativeReady){
    const choices=NATIVE_SCOPES.map(([id,label])=>'<label><input type="checkbox" data-m26-connected360-native-scope="'+id+'"'+(CONNECTED360_QUICK_LINK_SCOPES.includes(id)?' checked':'')+'><span>'+t(label)+'</span></label>').join('');
    return '<section data-m26-connected360-invitation data-m26-connected360-native role="dialog" aria-modal="false" aria-labelledby="m26-connected360-heading" aria-describedby="m26-connected360-desc">'
      +'<span class="m26-connected360-eyebrow">'+t('Tu salud, integrada en IBERFIT')+'</span>'
      +'<h2 id="m26-connected360-heading">'+t('¿Quieres vincular tu dispositivo de actividad?')+'</h2>'
      +'<p id="m26-connected360-desc">'+t('Vincula tus entrenamientos y frecuencia cardíaca una vez. Se actualizarán automáticamente al abrir la aplicación, mientras mantengas los permisos de Android.')+'</p>'
      +'<p class="m26-connected360-provider">'+t('Android y Samsung · Health Connect')+'</p>'
      +'<details class="m26-connected360-options"><summary>'+t('Personalizar datos compartidos')+'</summary><fieldset class="m26-connected360-scopes"><legend>'+t('¿Qué datos quieres compartir?')+'</legend>'+choices+'</fieldset></details>'
      +'<p data-m26-connected360-status role="status" aria-live="polite">'+''+'</p>'
      +'<div class="m26-connected360-actions"><button type="button" data-m26-connected360-action="start">'+t('Sí, vincular dispositivo')+'</button>'
      +'<button type="button" data-m26-connected360-action="later">'+t('Ahora no')+'</button></div>'
      +'<p class="m26-connected360-privacy">'+t('Tu entrenador solo tendrá acceso con un permiso independiente en Mi actividad. Puedes cambiar o revocar tus permisos cuando quieras.')+'</p>'
      +'</section>';
  }
  const description=direct
    ?'Autoriza una fuente compatible para incorporar actividad, entrenamiento y recuperación. Tú decides qué permisos conceder.'
    :'Te mostraremos las fuentes y su disponibilidad real. La vinculación automática del reloj aún requiere una integración móvil o de proveedor certificada; mientras tanto, la importación es opcional.';
  return '<section data-m26-connected360-invitation role="dialog" aria-modal="false" aria-labelledby="m26-connected360-heading" aria-describedby="m26-connected360-desc">'
    +'<span class="m26-connected360-eyebrow">'+t('Tu actividad, desde el primer día')+'</span>'
    +'<h2 id="m26-connected360-heading">'+t('¿Quieres vincular tu dispositivo de actividad?')+'</h2>'
    +'<p id="m26-connected360-desc">'+t(description)+'</p>'
    +'<p class="m26-connected360-provider">'+t(direct?'Conexión compatible detectada':'Disponible hoy: importación de archivo verificada')+'</p>'
    +'<div class="m26-connected360-actions"><button type="button" data-m26-connected360-action="start">'+t('Ver opciones de vinculación')+'</button>'
    +'<button type="button" data-m26-connected360-action="later">'+t('Ahora no')+'</button></div>'
    +'<p class="m26-connected360-privacy">'+t('Es opcional. No se importa nada sin tu autorización; puedes gestionar tus datos desde Ajustes.')+'</p></section>';
}
export function connected360RecoveryMarkup(capabilities,language='es'){
  const t=value=>iberfitSurfaceTranslate(value,{language});
  const native=capabilities?.nativeReady===true;
  return '<section data-m26-connected360-invitation data-m26-connected360-recovery role="dialog" aria-modal="false" aria-labelledby="m26-connected360-heading" aria-describedby="m26-connected360-desc">'
    +'<span class="m26-connected360-eyebrow">'+t('Tu salud, actualizada')+'</span>'
    +'<h2 id="m26-connected360-heading">'+t('Revisar conexión de actividad')+'</h2>'
    +'<p id="m26-connected360-desc">'+t('Hay registros anteriores de actividad. Revisa la conexión para recibir nuevas mediciones, sin modificar los datos ya guardados.')+'</p>'
    +'<p class="m26-connected360-provider">'+t(native?'Health Connect · Android':'Versión web · sin lectura directa de Health Connect')+'</p>'
    +'<p>'+t(native
      ?'Comprueba los permisos del teléfono. IBERFIT volverá a leer únicamente las categorías autorizadas al regresar a la aplicación.'
      :'Para sincronizar automáticamente Health Connect es necesaria la aplicación Android de IBERFIT. La web no puede acceder a las mediciones del teléfono.')+'</p>'
    +'<div class="m26-connected360-actions"><button type="button" data-m26-connected360-action="resume">'
    +t(native?'Revisar permisos en Android':'Ver opciones de dispositivos')+'</button>'
    +'<button type="button" data-m26-connected360-action="later">'+t('Ahora no')+'</button></div>'
    +'<p class="m26-connected360-privacy">'+t('Opcional. Ningún permiso se concede automáticamente. Puedes desconectar o eliminar tus datos en cualquier momento.')+'</p></section>';
}
export function createClientWearableInvitationController({root,identityProvider=()=>({}),stateProvider=()=>null,connectNativeHealth=null,reviewNativeHealth=null,nativeHealthReady=()=>true,storage,scope=globalThis,recoveryCampaignKey=connected360RecoveryCampaignKey}={}){
  if(!root?.addEventListener)throw new Error('M26_CONNECTED360_ROOT_REQUIRED');
  const doc=root.ownerDocument||scope?.document;
  const storageValue=storageFrom(storage,scope);
  const memory=new Map();
  let mounted=false,scheduled=false,dialog=null,style=null,activeKey=null,activeRecoveryKey=null,busy=false;
  // OS callbacks may arrive before the native request promise resolves, or
  // after WebView pageshow. Neither lifecycle may manufacture a consent.
  let pendingNativeKey=null,recoverableNativeKey=null,nativeRequestKey=null,pendingRecoveryKey=null;
  let earlyNativeOutcome=null,nativePermissionRetry=false;
  function guideStatus(userId){
    const key=clientGuidedWelcomeScopeKey({userId,role:'client'});
    const recorded=readJson(storageValue,key);
    return recorded?normalizeClientGuidedWelcomeState(recorded).status:clientGuidedWelcomeLegacySeed({storage:storageValue,userId}).status;
  }
  function record(key){return readJson(storageValue,key)||memory.get(key)||null;}
  function write(key,status){memory.set(key,{schema:CONNECTED360_INVITATION_SCHEMA,status});persist(storageValue,key,status);}
  function close(){dialog?.remove?.();dialog=null;activeKey=null;activeRecoveryKey=null;}
  function ensureStyle(){
    if(doc?.querySelector?.('['+STYLE_ID+']'))return;
    style=doc?.createElement?.('style')||null;if(!style)return;
    style.setAttribute?.(STYLE_ID,'');style.textContent=STYLE;doc?.head?.append?.(style);
  }
  function identity(){
    const value=identityProvider?.()||{},role=clean(value.role,32).toLowerCase(),userId=clean(value.userId);
    const native=isConnected360ProdNativeAvailable(scope);
    const key=connected360InvitationKey({role,userId,native});return key?{role,userId,key,native}:null;
  }
  function guideIsActive(){
    return root?.getAttribute?.('data-m26-guided-tour-open')==='true'
      ||Boolean(doc?.querySelector?.('[data-m26-client-guided-welcome]'))
      ||Boolean(doc?.querySelector?.('[data-m26-guided-tour],[data-m26-client-context-guide],[data-guidance-popover],dialog[open]'))
      ||Boolean(root.querySelector?.('[data-session-live-v3],[data-session-live-state],[data-session-touch-focus]'));
  }
  function render(){
    scheduled=false;if(!mounted)return;
    const ctx=identity();if(!ctx){close();return;}
    // Align the invitation with the canonical service boundary. Do not record an
    // opt-out or request permission merely because a service is not available.
    let snapshot=null;try{snapshot=stateProvider?.()||null;}catch{}
    const owner=clean(snapshot?.identity?.clientId);
    const recordForOwner=owner&&Array.isArray(snapshot?.collections?.clients)
      ?snapshot.collections.clients.find(item=>clean(item?.id)===owner):null;
    if(recordForOwner&&!hasTrainingService(recordForOwner)){close();return;}
    // The first-run prompt cannot race the post-login native controller mount.
    if(ctx.native&&!nativeHealthReady()){close();return;}
    // A pending Android permission ceremony is not a verified connection.
    if(ctx.native&&pendingNativeKey===ctx.key){close();return;}
    let state=record(ctx.key);
    const welcome=guideStatus(ctx.userId);
    if(!state){
      // Never interrupt an existing client who had already finished onboarding.
      // A native installation deserves its own first-run offer, including returning
      // clients. The existing PWA onboarding decision is never overwritten.
      write(ctx.key,ctx.native||['never','in-progress','paused'].includes(welcome)?'pending':'suppressed');
      state=record(ctx.key);
    }
    const connections=snapshot?.collections?.wearableConnections||[];
    const capabilities=connected360Capabilities(scope);
    const decision=connected360InvitationDecision({role:ctx.role,userId:ctx.userId,recorded:state,guideStatus:welcome,connections,capabilities});
    const campaignKey=recoveryCampaignKey({role:ctx.role,userId:ctx.userId});
    // Respect explicit opt-out and connected sources. The designated account
    // receives a single recovery offer if prior onboarding was auto-suppressed
    // or a previous permission attempt was acknowledged but data is stale.
    const linked=verifiedLinkedSource(connections,capabilities);
    const campaign=Boolean(campaignKey&&!linked&&!nativeSourceOptedOut(connections,capabilities)&&state
      &&['chosen','suppressed'].includes(state.status)
      &&!['chosen','dismissed'].includes(record(campaignKey)?.status)
      &&['completed','skipped'].includes(welcome));
    const area=clean(root.querySelector?.('[data-m26-area][aria-current="page"]')?.getAttribute?.('data-m26-area'),60);
    if((!decision.show&&!campaign)||guideIsActive()||(area&&area!=='hoy')){close();return;}
    if(dialog&&activeKey===ctx.key&&Boolean(activeRecoveryKey)===campaign)return;
    close();ensureStyle();if(!doc?.body?.insertAdjacentHTML)return;
    doc.body.insertAdjacentHTML('beforeend',campaign
      ?connected360RecoveryMarkup(capabilities,getIberfitLanguage())
      :connected360InvitationMarkup(capabilities,getIberfitLanguage()));
    dialog=doc.querySelector?.('[data-m26-connected360-invitation]')||null;
    activeKey=dialog?ctx.key:null;
    activeRecoveryKey=campaign&&dialog?campaignKey:null;
    if(ctx.native&&nativePermissionRetry){
      const status=dialog?.querySelector?.('[data-m26-connected360-status]');
      if(status)status.textContent=iberfitSurfaceTranslate(
        'No podemos confirmar todavía la conexión. Tus autorizaciones existentes se conservan; puedes reintentar sin reinstalar la aplicación.',
        {language:getIberfitLanguage()},
      );
      nativePermissionRetry=false;
    }
    // Non-modal: no focus theft, no forced permission prompt and no overlay over the app.
  }
  function yieldToExplicitHelp(){
    // Only yield the passive surface. Never interrupt a permission ceremony
    // or persist a dismissal on the user's behalf.
    if(!busy&&!pendingNativeKey&&!nativeRequestKey)close();
  }
  function refresh(){if(!mounted||scheduled)return;scheduled=true;queueMicrotask(render);}
  function openDevicePickerWhenReady(){
    const picker=root.querySelector?.('[data-m26-device-link-picker]');
    if(!picker)return false;
    picker.open=true;
    picker.scrollIntoView?.({block:'nearest',behavior:'auto'});
    return true;
  }
  function navigate(){
    const nodes=[...(root.querySelectorAll?.('[data-m26-area="actividad"]')||[])];
    const button=nodes.find(node=>node?.tagName==='BUTTON'&&node?.getClientRects?.()?.length>0)
      ||nodes.find(node=>node?.tagName==='BUTTON')||nodes[0];
    if(!button?.click)return false;
    button.click();
    if(!openDevicePickerWhenReady())scope?.requestAnimationFrame?.(()=>{
      if(!openDevicePickerWhenReady())scope?.requestAnimationFrame?.(openDevicePickerWhenReady);
    });
    return true;
  }
  async function startNative(ctx,button){
    const t=(value)=>iberfitSurfaceTranslate(value,{language:getIberfitLanguage()});
    if(busy)return;
    const metrics=[...(dialog?.querySelectorAll?.('[data-m26-connected360-native-scope]')||[])]
      .filter(item=>item.checked===true).map(item=>item.getAttribute('data-m26-connected360-native-scope'));
    const note=dialog?.querySelector?.('[data-m26-connected360-status]');
    if(!metrics.length){if(note)note.textContent=t('Elige al menos una categoría para autorizar.');return;}
    if(typeof connectNativeHealth!=='function'){
      if(note)note.textContent=t('La conexión no está lista. Puedes gestionarla más tarde desde Dispositivos.');
      return;
    }
    busy=true;button.disabled=true;
    // A fresh explicit attempt supersedes an interrupted return, never a server grant.
    recoverableNativeKey=null;
    nativeRequestKey=ctx.key;
    earlyNativeOutcome=null;
    if(note)note.textContent=t('Comprobando tu sesión y registrando las categorías autorizadas…');
    try{
      const request=await connectNativeHealth(metrics);
      if(request?.requested!==true)throw new Error('M26_CONNECTED360_OS_PERMISSION_REQUEST_NOT_CONFIRMED');
      // Server consent is not an Android OS permission. Record success only
      // after an owner-scoped native return and a verified read/grant result.
      if(!mounted||identity()?.key!==ctx.key)return;
      pendingNativeKey=ctx.key;
      nativePermissionRetry=false;
      close();
      // Android can deliver a verified read/grant outcome before the awaiting
      // JS call confirms that the permission ceremony was actually requested.
      // Do not commit the queued result until that request is acknowledged.
      if(earlyNativeOutcome!==null){
        onNativePermissionOutcome({detail:{confirmed:earlyNativeOutcome}});
      }
    }catch(error){
      if(!mounted||identity()?.key!==ctx.key)return;
      if(note)note.textContent=/OFFLINE|NetworkError|Failed to fetch/u.test(String(error?.message||''))
        ?t('No hay conexión. Tu elección no se ha completado; vuelve a intentar cuando tengas internet.')
        :t('No podemos confirmar todavía la conexión. Tus autorizaciones existentes se conservan; puedes reintentar sin reinstalar la aplicación.');
    }finally{
      if(nativeRequestKey===ctx.key){nativeRequestKey=null;earlyNativeOutcome=null;}
      busy=false;button.disabled=false;
    }
  }
  async function resumeRecovery(ctx,btn){
    const ticket=activeRecoveryKey;
    if(!ticket||busy)return;
    if(!ctx.native){
      if(navigate()){write(ticket,'chosen');close();}
      return;
    }
    if(typeof reviewNativeHealth!=='function')return;
    const note=dialog?.querySelector?.('.m26-connected360-provider');
    busy=true;btn.disabled=true;
    nativeRequestKey=ctx.key;earlyNativeOutcome=null;
    try{
      const outcome=await reviewNativeHealth();
      if(outcome?.requested!==true)throw new Error('M26_V46_PROD_PERMISSION_REVIEW_FAILED');
      if(!mounted||identity()?.key!==ctx.key)return;
      // Opening Android settings is NOT permission acceptance or verified
      // ingestion. Keep this recovery offer pending until native foreground
      // reconciliation returns a current owner-scoped outcome.
      pendingNativeKey=ctx.key;
      pendingRecoveryKey=ticket;
      nativePermissionRetry=false;
      close();
      if(earlyNativeOutcome!==null)
        onNativePermissionOutcome({detail:{confirmed:earlyNativeOutcome}});
    }catch{
      if(mounted&&identity()?.key===ctx.key&&note)note.textContent=iberfitSurfaceTranslate(
        'No se pudieron abrir los permisos de Android. Puedes reintentarlo desde Dispositivos.',
        {language:getIberfitLanguage()},
      );
    }finally{
      if(nativeRequestKey===ctx.key){nativeRequestKey=null;earlyNativeOutcome=null;}
      busy=false;btn.disabled=false;
    }
  }
  function click(event){
    const btn=event.target?.closest?.('[data-m26-connected360-action]');
    if(!btn||!dialog?.contains?.(btn))return;
    const ctx=identity();if(!ctx||ctx.key!==activeKey){close();return;}
    const action=btn.getAttribute?.('data-m26-connected360-action');
    if(busy)return;
    if(action==='later'){
      pendingNativeKey=null;recoverableNativeKey=null;pendingRecoveryKey=null;
      nativeRequestKey=null;earlyNativeOutcome=null;
      write(activeRecoveryKey||ctx.key,'dismissed');close();return;
    }
    if(action==='resume'&&activeRecoveryKey){void resumeRecovery(ctx,btn);return;}
    if(action==='start'&&ctx.native){void startNative(ctx,btn);return;}
    if(action==='start'&&navigate()){write(ctx.key,'chosen');close();return;}
    const hint=dialog.querySelector?.('.m26-connected360-provider');
    if(hint)hint.textContent=iberfitSurfaceTranslate('No se ha podido abrir Actividad. Puedes encontrarla también desde Ajustes.',{language:getIberfitLanguage()});
  }
  function onNativePermissionOutcome(event){
    const pending=pendingNativeKey||recoverableNativeKey;
    if(!pending){
      // A callback racing the explicit Android bridge call is buffered only
      // in memory, for this owner. It cannot mark the offer as completed until
      // the bridge returns requested:true (and never survives rejection).
      if(nativeRequestKey&&mounted&&identity()?.key===nativeRequestKey){
        earlyNativeOutcome=event?.detail?.confirmed===true;
      }
      return;
    }
    const recoveryTicket=pendingRecoveryKey;
    pendingNativeKey=null;recoverableNativeKey=null;pendingRecoveryKey=null;
    if(!mounted||identity()?.key!==pending||FINAL.has(record(pending)?.status)&&!recoveryTicket)return;
    if(event?.detail?.confirmed===true){
      write(pending,'chosen');
      if(recoveryTicket)write(recoveryTicket,'chosen');
      close();
    }else{
      // Declined/unknown permissions retain the original optional offer;
      // never present an unverified Health Connect connection as complete.
      nativePermissionRetry=true;close();refresh();
    }
  }
  function onPageShow(){
    // A returning WebView must show a usable retry if no callback arrives.
    // Keep the original owner-scoped ticket to reconcile a late verified
    // outcome instead of dropping it solely because pageshow fired first.
    if(pendingNativeKey){
      recoverableNativeKey=pendingNativeKey;
      pendingNativeKey=null;
    }
    refresh();
  }
  function keydown(event){
    if(event?.key!=='Escape'||!dialog)return;
    pendingNativeKey=null;recoverableNativeKey=null;pendingRecoveryKey=null;
    nativeRequestKey=null;earlyNativeOutcome=null;
    const ctx=identity();if(ctx)write(activeRecoveryKey||ctx.key,'dismissed');close();
  }
  return Object.freeze({
    mount(){
      if(mounted)return;mounted=true;
      doc?.addEventListener?.('click',click);doc?.addEventListener?.('keydown',keydown);
      root.addEventListener?.('m26:client-guided-welcome-completed',refresh);
      root.addEventListener?.('m26:client-context-guide-requested',yieldToExplicitHelp);
      root.addEventListener?.('m26:native-wearables-ready',refresh);
      root.addEventListener?.('m26:connected360-native-permission-outcome',onNativePermissionOutcome);
      scope?.addEventListener?.('pageshow',onPageShow);refresh();
    },
    refresh,
    destroy(){
      mounted=false;scheduled=false;busy=false;
      pendingNativeKey=null;recoverableNativeKey=null;nativeRequestKey=null;pendingRecoveryKey=null;
      earlyNativeOutcome=null;nativePermissionRetry=false;
      doc?.removeEventListener?.('click',click);doc?.removeEventListener?.('keydown',keydown);
      root.removeEventListener?.('m26:client-guided-welcome-completed',refresh);
      root.removeEventListener?.('m26:client-context-guide-requested',yieldToExplicitHelp);
      root.removeEventListener?.('m26:native-wearables-ready',refresh);
      root.removeEventListener?.('m26:connected360-native-permission-outcome',onNativePermissionOutcome);
      scope?.removeEventListener?.('pageshow',onPageShow);
      close();style?.remove?.();style=null;
    },
  });
}
