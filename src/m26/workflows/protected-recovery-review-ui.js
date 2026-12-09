// EX37 · QA-only, read-only protected recovery surface. Never mounts a
// migration or a live writer. No secret is included in a form submission.
import {createProtectedRecoveryReview} from './encrypted-recovery-archive.js';
import {createAtomicOccurrenceIndexedDbStore} from './occurrence-indexeddb-store.js';
import {iberfitSurfaceTranslate} from '../ui/i18n-surface.js';

export function protectedRecoveryReviewQaEnabled({runtime,config,email}={}){
  return runtime?.qaOnly===true&&runtime?.canary===true&&runtime?.projectRef==='gjztkdwfmunnzhtvxrsu'&&
    runtime?.datedTrainingProductionReleased!==true&&config?.protectedRecoveryReviewQa===true&&
    ['qa.rc74.client-a@iberfit.cl','qa.rc74.coach@iberfit.cl'].includes(String(email||'').trim().toLowerCase());
}
export function renderProtectedRecoveryReview(){
  return '<details class="m26-panel m26-panel-soft" data-protected-recovery-review><summary>Consultar copias protegidas</summary>'+
    '<p>Prueba de recuperación local. No restaura entrenamientos ni modifica las copias.</p>'+
    '<div class="m26-field-grid"><label class="m26-wide">Clave privada de recuperación (no es tu contraseña IBERFIT)<input type="password" data-protected-recovery-phrase minlength="16" maxlength="256" autocomplete="off" spellcheck="false" autocapitalize="none"></label></div>'+
    '<button type="button" class="m26-text-action" data-session-action="review-protected-copies">Consultar copias protegidas</button> '+
    '<button type="button" class="m26-text-action" data-session-action="cancel-protected-review" hidden>Cancelar consulta protegida</button>'+
    '<p role="status" aria-live="polite" data-protected-recovery-status></p></details>';
}
const panelSelector='[data-protected-recovery-review]';
const phraseSelector='[data-protected-recovery-phrase]';
const statusSelector='[data-protected-recovery-status]';
const startSelector='[data-session-action="review-protected-copies"]';
const cancelSelector='[data-session-action="cancel-protected-review"]';
export function createProtectedRecoveryReviewUi({root,ownerId,projectRef,getScope,canReviewSnapshot,subscribe,
  createStore=createAtomicOccurrenceIndexedDbStore,createReview=createProtectedRecoveryReview,
  lifecycleTarget=globalThis,visibilityTarget=globalThis.document,timeoutMs=15000,translate=iberfitSurfaceTranslate}={}){
  if(!root?.addEventListener||typeof getScope!=='function'||typeof canReviewSnapshot!=='function'||typeof subscribe!=='function')throw Error('EX37_DEPENDENCIES_REQUIRED');
  let mounted=false,retired=false,epoch=0,active=null,unsubscribe=null;
  function scope(){
    if(!mounted||retired||visibilityTarget?.hidden===true)return null;
    try{
      const s=getScope();
      return s?.ownerId===ownerId&&s?.projectRef===projectRef&&['coach','client'].includes(s.role)&&s.clientId?
        {ownerId,projectRef,role:s.role,clientId:s.clientId,epoch:String(epoch)}:null;
    }catch{return null;}
  }
  function clearPanel(panel){
    const field=panel?.querySelector?.(phraseSelector);if(field){field.value='';field.disabled=false;}
    const status=panel?.querySelector?.(statusSelector);if(status)status.textContent='';
    const start=panel?.querySelector?.(startSelector);if(start){start.disabled=false;start.removeAttribute('aria-busy');start.removeAttribute('aria-disabled');}
    const cancel=panel?.querySelector?.(cancelSelector);if(cancel)cancel.hidden=true;
  }
  function release(request){
    if(!request)return;
    clearTimeout(request.timer);
    // Destroy only the private one-shot reviewer, never the live U60 vault.
    try{request.reviewer?.destroy();}catch{}
    try{request.persistence?.close?.();}catch{}
  }
  function invalidate(){
    epoch++;
    const request=active;active=null;release(request);
    if(request)clearPanel(request.panel);
    for(const panel of root.querySelectorAll?.(panelSelector)||[])clearPanel(panel);
  }
  function current(request){
    const latest=scope();
    return active===request&&root.contains?.(request.panel)&&request.panel.open===true&&latest&&
      latest.epoch===request.scope.epoch&&latest.clientId===request.scope.clientId&&latest.role===request.scope.role;
  }
  function inform(panel,text){const status=panel.querySelector(statusSelector);if(status)status.textContent=text;}
  async function start(panel){
    if(active||!root.contains?.(panel)||panel.open!==true)return;
    const field=panel.querySelector(phraseSelector),button=panel.querySelector(startSelector),cancel=panel.querySelector(cancelSelector);
    if(!field||!button||!cancel)return;
    let phrase=field.value;field.value='';
    const captured=scope();
    if(!captured){phrase=null;return;}
    if(typeof phrase!=='string'||phrase.length<16||phrase.length>256){phrase=null;inform(panel,translate('Introduce una clave privada de entre 16 y 256 caracteres.'));field.focus?.();return;}
    const request={panel,scope:captured};active=request;field.disabled=true;
    button.disabled=true;button.setAttribute('aria-busy','true');button.setAttribute('aria-disabled','true');cancel.hidden=false;
    inform(panel,translate('Comprobando copias protegidas…'));
    try{
      request.persistence=createStore();
      request.reviewer=createReview({ownerId,projectRef,store:request.persistence,getScope:scope,canReviewSnapshot:(snapshot,s)=>current(request)&&canReviewSnapshot(snapshot,s)===true});
      request.timer=setTimeout(()=>{
        if(active!==request)return;
        const visible=current(request);invalidate();
        if(visible)inform(panel,translate('No se pudo consultar las copias protegidas. Vuelve a intentarlo.'));
      },timeoutMs);
      const pending=request.reviewer.review(phrase);phrase=null;
      const result=await pending;
      if(!current(request))return;
      inform(panel,result.status==='available'?
        [translate('Copias protegidas encontradas:'),result.copies,translate('Sesiones con copias encontradas:'),result.sessions,translate('No se ha modificado ni sincronizado ninguna copia.')].join(' '):
        translate('No se encontraron copias protegidas autorizadas. Esto no confirma que la clave sea correcta.'));
    }catch{if(current(request))inform(panel,translate('No se pudo consultar las copias protegidas. Vuelve a intentarlo.'));}
    finally{
      phrase=null;release(request);
      if(active===request){
        const visible=current(request);active=null;
        if(visible){field.value='';field.disabled=false;button.disabled=false;button.removeAttribute('aria-busy');button.removeAttribute('aria-disabled');cancel.hidden=true;}
        else clearPanel(panel);
      }
    }
  }
  function click(event){
    const button=event.target.closest?.(`${startSelector},${cancelSelector}`),panel=button?.closest?.(panelSelector);
    if(!panel||!root.contains?.(panel))return;
    event.preventDefault?.();event.stopImmediatePropagation?.();
    if(button===panel.querySelector(cancelSelector)){invalidate();inform(panel,translate('Consulta cancelada. No se ha modificado ninguna copia.'));panel.querySelector(startSelector)?.focus?.();}
    else if(!button.disabled)void start(panel);
  }
  function keydown(event){
    if(event.key!=='Enter'||event.isComposing)return;
    const field=event.target.closest?.(phraseSelector),panel=field?.closest?.(panelSelector);
    if(!panel||!root.contains?.(panel))return;
    event.preventDefault?.();event.stopImmediatePropagation?.();void start(panel);
  }
  function toggle(event){if(event.target.matches?.(panelSelector)&&event.target.open!==true)invalidate();}
  function visibility(){if(visibilityTarget?.hidden===true)invalidate();}
  function shellRendered(){invalidate();}
  return Object.freeze({available:()=>Boolean(scope()),mount(){
    if(mounted||retired)return;mounted=true;unsubscribe=subscribe(invalidate);
    root.addEventListener('click',click,true);root.addEventListener('keydown',keydown,true);root.addEventListener('toggle',toggle,true);
    root.addEventListener('m26:shell-rendered',shellRendered);
    lifecycleTarget?.addEventListener?.('pagehide',invalidate);visibilityTarget?.addEventListener?.('visibilitychange',visibility);
  },destroy(){
    if(retired)return;retired=true;mounted=false;invalidate();unsubscribe?.();unsubscribe=null;
    root.removeEventListener('click',click,true);root.removeEventListener('keydown',keydown,true);root.removeEventListener('toggle',toggle,true);
    root.removeEventListener('m26:shell-rendered',shellRendered);
    lifecycleTarget?.removeEventListener?.('pagehide',invalidate);visibilityTarget?.removeEventListener?.('visibilitychange',visibility);
  }});
}
