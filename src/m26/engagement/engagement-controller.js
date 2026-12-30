import { normalizeCheckinDraft,validateCheckinDraft,normalizeHabitDefinitionDraft,validateHabitDefinitionDraft,validatePrivateNoteDraft } from './activity-drafts.js';
import {actionOutcomeEntities,summarizeActionOutcomes,actionOutcomeReviewQuality,validateActionOutcomeReview,validateActionOutcomeDraft,validateActionDecisionDraft,matchesActionOutcomeReceipt} from '../intelligence/action-outcome.js';
import {reportCivilDate} from '../domain/civil-date.js';
import {stableEvidenceJson} from '../domain/evidence-signal.js';
import {iberfitSurfaceTranslate} from '../ui/i18n-surface.js';
import {createM26Id} from '../platform/id.js';

const actionOutcomeRenderEvidence=new WeakMap();

// Translate each status independently, including combinations of simultaneous recovery outcomes.
export function actionReceiptStatusText(messages,options){
  return (messages.length?messages:['No hay recibos de guardado pendientes de comprobar.']).map(message=>iberfitSurfaceTranslate(message,options)).join(' ');
}

function setStatus(root,scope,message,kind='info'){
  const node=root?.querySelector?.(`[data-engagement-status="${scope}"]`);
  if(!node)return;
  node.textContent=message;
  node.dataset.status=kind;
}
function formValues(form){const data=new FormData(form);return Object.fromEntries(data.entries());}
function ensureValidForm(form){if(typeof form?.checkValidity==='function'&&!form.checkValidity()){form.reportValidity?.();throw new Error('M26_FORM_INVALID');}return form;}
function dispatchError(root,action,error){if(typeof CustomEvent==='function')root.dispatchEvent(new CustomEvent('m26:engagement-error',{bubbles:true,detail:{action,code:String(error?.message||error)}}));}
function friendlyError(error){const code=String(error?.message||error||'');if(/ROLE|FORBIDDEN|CLIENT_CONTEXT/.test(code))return 'No tienes permiso para completar esta acción.';if(/INVALID|REQUIRED/.test(code))return 'Revisa los campos obligatorios y vuelve a intentarlo.';if(/BACKEND|REGISTRY/.test(code))return 'Esta función aún no está habilitada para tu cuenta.';return 'No fue posible completar la acción. El borrador local permanece protegido.';}
function friendlyRenewalError(error){
  const code=String(error?.message||error||'');
  if(/ROLE|FORBIDDEN|CLIENT_CONTEXT/.test(code))return 'No tienes permiso para modificar esta renovación.';
  if(/ONLINE_REQUIRED/.test(code))return 'Necesitas conexión para guardar una renovación en la fuente canónica.';
  if(/INVALID|REQUIRED|DATE|STATUS|REVISION|EVIDENCE/.test(code))return 'Revisa los datos de la renovación y vuelve a intentarlo.';
  if(/BACKEND|REGISTRY/.test(code))return 'La edición de renovaciones aún no está habilitada para tu cuenta.';
  if(/NOT_PERSISTED|REFRESH/.test(code))return 'No se pudo verificar la renovación después de la respuesta del servidor. Actualiza la cartera antes de volver a intentarlo.';
  if(/NOT_CONFIRMED/.test(code))return 'El servidor no confirmó la renovación. No se registró ningún cambio local.';
  return 'No fue posible guardar la renovación. No se registró ningún cambio local.';
}
function friendlyActionOutcomeError(error){
  const code=String(error?.message||error||'');
  if(/ROLE|FORBIDDEN|CLIENT_CONTEXT/.test(code))return 'No tienes permiso para registrar esta decisión o resultado.';
  if(/ONLINE_REQUIRED/.test(code))return 'Necesitas conexión para guardar este seguimiento en la fuente canónica.';
  if(/ACTION_TRACKING_RETRY_CHANGED|ACTION_TRACKING_PENDING|ACTION_TRACKING_RETRY_LIMIT/.test(code))return 'Hay una decisión pendiente de verificar. Conserva los datos originales y reintenta, o revisa las operaciones pendientes antes de registrar otra.';
  if(/ACTION_OUTCOME_RETRY_CHANGED|ACTION_OUTCOME_PENDING|ACTION_OUTCOME_RETRY_LIMIT/.test(code))return 'Hay un resultado pendiente de verificar. Conserva los datos originales y reintenta, o revisa las operaciones pendientes antes de registrar otro.';
  if(/ACTION_OUTCOME_REVIEW_INVALID/.test(code))return 'Revisa la fecha y documenta la evidencia del resultado. Si no se puede evaluar, registra el motivo.';
  if(/INVALID|REQUIRED|DATE|STATUS|REVISION|EVIDENCE/.test(code))return 'Revisa señal, decisión, intervención, fecha y resultado antes de guardar.';
  if(/BACKEND|REGISTRY/.test(code))return 'El seguimiento decisión → resultado aún no está habilitado para tu cuenta.';
  if(/NOT_PERSISTED|REFRESH/.test(code))return 'El servidor respondió, pero no se pudo verificar el seguimiento. Actualiza el expediente antes de volver a intentarlo.';
  if(/NOT_CONFIRMED/.test(code))return 'El servidor no confirmó el seguimiento. Revisa el expediente y las operaciones pendientes antes de registrar otro.';
  return 'No se pudo confirmar el seguimiento. Revisa la conexión y las operaciones pendientes; el servidor podría haberlo guardado.';
}
function entityField(record,...keys){const body=record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:{};for(const key of keys){const value=record?.[key]??body?.[key];if(value!==undefined&&value!==null&&value!=='')return value;}return null;}
function renewalEntity(state,clientId){return [...(state?.collections?.m26Entities||[])].filter((item)=>String(entityField(item,'entityType','entity_type')||'').toLowerCase()==='renewal'&&String(entityField(item,'clientId','client_id')||'')===String(clientId||'')).sort((a,b)=>Number(entityField(b,'revision')||0)-Number(entityField(a,'revision')||0))[0]||null;}
function renewalFormForClient(root,clientId){return Array.from(root?.querySelectorAll?.('[data-engagement-form="commercial-renewal"]')||[]).find((form)=>String(form?.dataset?.clientId||'')===String(clientId||''))||null;}
function escapeText(value){return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');}
function createField(documentLike,labelText,name,type='text'){const label=documentLike.createElement('label');const span=documentLike.createElement('span');span.textContent=labelText;const input=documentLike.createElement('input');input.name=name;input.type=type;label.append(span,input);return {label,input};}
function createTextarea(documentLike,labelText,name,maxLength=1600){const label=documentLike.createElement('label');const span=documentLike.createElement('span');span.textContent=labelText;const input=documentLike.createElement('textarea');input.name=name;input.maxLength=maxLength;label.append(span,input);return {label,input};}
function createSelect(documentLike,labelText,name,options=[]){const label=documentLike.createElement('label');const span=documentLike.createElement('span');span.textContent=labelText;const select=documentLike.createElement('select');select.name=name;for(const [value,text] of options){const option=documentLike.createElement('option');option.value=value;option.textContent=text;select.append(option);}label.append(span,select);return {label,select};}
function civilDateOffset(days=0){const date=new Date(reportCivilDate(new Date())+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+Number(days||0));return date.toISOString().slice(0,10);}
function percent(value){return typeof value==='number'&&Number.isFinite(value)?`${Math.round(value*100)}%`:'—';}
function actionOutcomeManagerForClient(root,clientId,{workspace=false}={}){
  const expected=String(clientId||'').trim();
  return Array.from(root?.querySelectorAll?.('[data-action-outcome-manager][data-client-id]')||[])
    .find((manager)=>
      String(manager?.dataset?.clientId||'').trim()===expected&&
      Boolean(manager?.classList?.contains?.('is-workspace'))===Boolean(workspace)
    )||null;
}
function ensureCoachDecisionContinuity(manager,role){
  if(String(role||'').trim().toLowerCase()!=='coach'||!manager?.classList?.contains?.('is-workspace'))return false;
  if(manager.querySelector?.('[data-action-outcome-continuity]'))return true;
  const clientId=String(manager?.dataset?.clientId||'').trim();
  const nextSessionId=String(manager?.dataset?.nextSessionId||'').trim();
  if(!clientId)return false;
  const documentLike=manager.ownerDocument||globalThis.document;
  if(!documentLike?.createElement)return false;
  const wrap=documentLike.createElement('div');
  wrap.className='m26-action-outcome-continuity';
  wrap.setAttribute('data-action-outcome-continuity','true');
  const copy=documentLike.createElement('p');
  const button=documentLike.createElement('button');
  button.type='button';
  button.className='m26-primary-action';
  if(nextSessionId){
    copy.textContent='Siguiente paso: revisa la próxima sesión y decide si necesita cambios.';
    button.setAttribute('data-m26-coach-action','true');
    button.setAttribute('data-m26-client-id',clientId);
    button.setAttribute('data-m26-target-area','sesion');
    button.setAttribute('data-m26-target-focus','next-session-preparation');
    button.textContent='Revisar próxima sesión';
  }else{
    copy.textContent='Siguiente paso: prepara la próxima sesión con el criterio que acabas de registrar.';
    button.setAttribute('data-workflow-action','open-session-builder');
    button.setAttribute('data-client-id',clientId);
    button.textContent='Preparar próxima sesión';
  }
  wrap.append(copy,button);
  manager.append(wrap);
  return true;
}
function actionOutcomeTargets(root){
  const targets=[];
  const seen=new Set();
  const add=(clientId,mount,mode='compact')=>{
    const id=String(clientId||'').trim();
    if(!id||!mount||seen.has(mount))return;
    seen.add(mount);
    targets.push({clientId:id,mount,mode});
  };
  for(const card of root?.querySelectorAll?.('.m26-client-card')||[]){
    const select=card.querySelector?.('[data-m26-select-client]');
    const clientId=select?.getAttribute?.('data-m26-select-client');
    add(clientId,card.querySelector?.('.m26-client-meta'),'compact');
  }
  for(const host of root?.querySelectorAll?.('[data-action-outcome-host][data-client-id]')||[]){
    add(
      host.getAttribute?.('data-client-id'),
      host,
      host.getAttribute?.('data-action-outcome-mode')||'workspace',
    );
  }
  return targets;
}

// One in-flight canonical intent per signed-in operator/client/action.
// The backend command bus remains the authority for CAS, RLS and idempotency.
export function engagementActionFlightKey({ownerId='',role='',clientId='',action='',targetId=''}={}){
  return JSON.stringify([String(ownerId),String(role),String(clientId),String(action),String(targetId)]);
}
export function createEngagementActionFlightGuard(){
  const pending=new Map();
  return Object.freeze({
    run(key,operation){
      if(typeof key!=='string'||!key||typeof operation!=='function')
        throw new Error('M26_ENGAGEMENT_FLIGHT_INVALID');
      const existing=pending.get(key);
      if(existing)return existing;
      const task=Promise.resolve().then(operation);
      pending.set(key,task);
      const cleanup=()=>{if(pending.get(key)===task)pending.delete(key);};
      // Both branches are handled; a rejected operation must be retryable
      // without generating an unhandled rejection from the cleanup.
      task.then(cleanup,cleanup);
      return task;
    },
    has(key){return pending.has(key);},
  });
}

// EX59: retain only one unresolved create intent per owner/client. This is
// intentionally memory-only; the canonical owner-scoped command repository
// handles durable pending operations. Do not infer failure from a lost ACK.
export function createActionTrackingRetryGuard({newId=createM26Id,maxPending=32}={}){
  let owner=null;
  const pending=new Map();
  return Object.freeze({
    acquire({ownerId,role,clientId,tracking,recovered=null}){
      if(!ownerId||!clientId||!['admin','coach'].includes(role))throw new Error('M26_ACTION_TRACKING_ROLE_FORBIDDEN');
      const ownerKey=JSON.stringify([ownerId,role]);
      if(owner!==ownerKey){pending.clear();owner=ownerKey;}
      const validation=validateActionDecisionDraft(tracking);
      if(!validation.ok)throw new Error('M26_ACTION_TRACKING_INVALID');
      const signature=stableEvidenceJson(validation.value);
      const previous=pending.get(clientId);
      if(previous){
        if(previous.signature!==signature||recovered&&(previous.entityId!==recovered.entityId||previous.operationId!==recovered.operationId))throw new Error('M26_ACTION_TRACKING_RETRY_CHANGED');
        return previous;
      }
      if(pending.size>=maxPending)throw new Error('M26_ACTION_TRACKING_RETRY_LIMIT');
      const intent=Object.freeze({signature,entityId:recovered?.entityId||newId(),operationId:recovered?.operationId||newId()});
      pending.set(clientId,intent);return intent;
    },
    release(clientId,intent){if(pending.get(clientId)===intent)pending.delete(clientId);},
    releaseVerified(clientId,operationId){if(pending.get(clientId)?.operationId===operationId)pending.delete(clientId);},
    clear(){pending.clear();owner=null;},
  });
}

// A close is an immutable intent for one decision revision. Keep its ID
// through uncertain transport/readback without creating a second write.
export function createActionOutcomeRetryGuard({newId=createM26Id,maxPending=32}={}){
  let owner=null;
  const pending=new Map();
  const keyFor=(clientId,trackingId)=>JSON.stringify([clientId,trackingId]);
  return Object.freeze({
    acquire({ownerId,role,clientId,trackingId,baseRevision,outcome,recovered=null}){
      if(!ownerId||!clientId||!trackingId||!['admin','coach'].includes(role))throw new Error('M26_ACTION_OUTCOME_ROLE_FORBIDDEN');
      const ownerKey=JSON.stringify([ownerId,role]);
      if(owner!==ownerKey){pending.clear();owner=ownerKey;}
      const validation=validateActionOutcomeDraft(outcome);
      if(!validation.ok||!Number.isSafeInteger(baseRevision)||baseRevision<1)throw new Error('M26_ACTION_OUTCOME_REVIEW_INVALID');
      const key=keyFor(clientId,trackingId),signature=stableEvidenceJson([baseRevision,validation.value]);
      const previous=pending.get(key);
      if(previous){
        if(previous.signature!==signature||recovered&&previous.operationId!==recovered.operationId)throw new Error('M26_ACTION_OUTCOME_RETRY_CHANGED');
        return previous;
      }
      if(pending.size>=maxPending)throw new Error('M26_ACTION_OUTCOME_RETRY_LIMIT');
      const intent=Object.freeze({signature,operationId:recovered?.operationId||newId()});
      pending.set(key,intent);return intent;
    },
    release(clientId,trackingId,intent){const key=keyFor(clientId,trackingId);if(pending.get(key)===intent)pending.delete(key);},
    releaseVerified(clientId,trackingId,operationId){const key=keyFor(clientId,trackingId);if(pending.get(key)?.operationId===operationId)pending.delete(key);},
    clear(){pending.clear();owner=null;},
  });
}

// Keep activity navigation inside the mounted Client route. Native links remain
// valid without JS, while the SPA explicitly scrolls and transfers keyboard focus.
const activitySectionIds=new Set(['m26-activity-checkin','m26-activity-habits','m26-device-hub-heading']);
export function handleClientActivitySectionNavigation(event){
  if(event?.defaultPrevented||event?.metaKey||event?.ctrlKey||event?.shiftKey||event?.altKey||(event?.button??0)!==0)return false;
  const link=event?.target?.closest?.('.m26-activity-section-nav a[href]');
  const route=link?.closest?.('.m26-route');
  if(!route?.closest?.('.m26-shell[data-m26-role="client"]'))return false;
  const href=link.getAttribute('href');
  if(!href?.startsWith('#')||!activitySectionIds.has(href.slice(1)))return false;
  const target=route.querySelector(href);
  if(!target||target.getClientRects().length===0)return false;
  event.preventDefault();
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  return true;
}

export function createEngagementController({root,store,draftRepository,service,submitCheckin,savePrivateNote,refreshState}={}){
  if(!root?.addEventListener||!store?.getState||!draftRepository?.save)throw new Error('M26_ENGAGEMENT_CONTROLLER_REQUIRED');let mounted=false;let restoreScheduled=false;let renewalUiScheduled=false;let actionOutcomeUiScheduled=false;let renewalObserver=null;
  const actionFlights=createEngagementActionFlightGuard();
  const actionTrackingRetries=createActionTrackingRetryGuard();
  const actionOutcomeRetries=createActionOutcomeRetryGuard();
  function context(){const state=store.getState();const role=String(state.identity?.role||'').toLowerCase();const clientId=['client','cliente'].includes(role)?state.identity?.clientId:state.selectedClientId;return {state,role,clientId};}
  // UI-only managers must never duplicate the authenticated Coach archive
  // for a route repaint. This snapshot is a separate, frozen representation
  // of the server-authorized canonical state; action/command handlers keep
  // using context() and a fresh, defensively cloned owner-scoped state.
  function presentationContext(){
    const state=typeof store.getRenderSnapshot==='function'
      ?store.getRenderSnapshot():store.getState();
    const role=String(state.identity?.role||'').toLowerCase();
    const clientId=['client','cliente'].includes(role)
      ?state.identity?.clientId:state.selectedClientId;
    return {state,role,clientId};
  }
  function requireClient(){const {clientId}=context();if(!clientId)throw new Error('M26_CLIENT_CONTEXT_REQUIRED');return clientId;}
  function canRunPresentationManagers(){
    const state=typeof store.getSessionActorSnapshot==='function'
      ?store.getSessionActorSnapshot():store.getState();
    return ['admin','coach'].includes(String(state.identity?.role||'').toLowerCase())
      &&Boolean((root.ownerDocument||globalThis.document)?.createElement);
  }
  function ensureCommercialRenewalManagers(){
    const cards=root.querySelectorAll?.('.m26-client-card')||[];
    if(!cards.length)return canRunPresentationManagers();
    const {state,role}=presentationContext();
    if(!['admin','coach'].includes(role))return false;
    const documentLike=root.ownerDocument||globalThis.document;
    if(!documentLike?.createElement)return false;
    for(const card of cards){
      const select=card.querySelector?.('[data-m26-select-client]');
      const clientId=String(select?.getAttribute?.('data-m26-select-client')||'').trim();
      const meta=card.querySelector?.('.m26-client-meta');
      if(!clientId||!meta)continue;
      const entity=renewalEntity(state,clientId);
      const entityId=String(entityField(entity,'entityId','entity_id','id')||'');
      const revision=Number(entityField(entity,'revision')||0);
      const signature=`${entityId}:${revision}`;
      let manager=meta.querySelector?.('[data-commercial-renewal-manager]');
      if(manager?.dataset?.canonicalSignature===signature)continue;
      manager?.remove?.();
      manager=documentLike.createElement('details');
      manager.className='m26-commercial-renewal-manager';
      manager.setAttribute('data-commercial-renewal-manager','true');
      manager.dataset.canonicalSignature=signature;
      const summary=documentLike.createElement('summary');summary.textContent='Gestionar renovación';
      const form=documentLike.createElement('form');form.setAttribute('data-engagement-form','commercial-renewal');form.dataset.clientId=clientId;form.dataset.entityId=entityId;form.dataset.baseRevision=String(revision);
      const statusLabel=documentLike.createElement('label');const statusSpan=documentLike.createElement('span');statusSpan.textContent='Estado comercial';const status=documentLike.createElement('select');status.name='renewalStatus';
      for(const [value,label] of [['','Sin estado explícito'],['current','Vigente'],['upcoming','Próxima'],['overdue','Por revisar'],['completed','Completada']]){const option=documentLike.createElement('option');option.value=value;option.textContent=label;status.append(option);}
      status.value=String(entityField(entity,'renewalStatus','renewal_status')||'');statusLabel.append(statusSpan,status);
      const date=createField(documentLike,'Fecha de renovación','renewalDate','date');date.input.value=String(entityField(entity,'renewalDate','renewal_date')||'').slice(0,10);
      const plan=createField(documentLike,'Plan comercial','commercialPlan');plan.input.maxLength=140;plan.input.value=String(entityField(entity,'commercialPlan','commercial_plan')||'');
      const notesLabel=documentLike.createElement('label');const notesSpan=documentLike.createElement('span');notesSpan.textContent='Notas';const notes=documentLike.createElement('textarea');notes.name='notes';notes.maxLength=1000;notes.value=String(entityField(entity,'notes')||'');notesLabel.append(notesSpan,notes);
      const guard=documentLike.createElement('small');guard.textContent='Registra evidencia comercial explícita. No registra pagos, deuda, cobros ni mensajes automáticos.';
      const button=documentLike.createElement('button');button.type='submit';button.setAttribute('data-engagement-action','save-commercial-renewal');button.textContent='Guardar renovación';
      const feedback=documentLike.createElement('p');feedback.setAttribute('data-engagement-status','commercial-renewal');feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
      form.append(statusLabel,date.label,plan.label,notesLabel,guard,button,feedback);manager.append(summary,form);meta.append(manager);
    }
    return true;
  }
  function scheduleCommercialRenewalManagers(){if(renewalUiScheduled)return;renewalUiScheduled=true;const run=()=>{renewalUiScheduled=false;ensureCommercialRenewalManagers();};if(typeof globalThis.queueMicrotask==='function')globalThis.queueMicrotask(run);else Promise.resolve().then(run);}
  function ensureActionOutcomeManagers(){
    if(service?.capabilities?.actionOutcomeTracking?.ready!==true)return false;
    const targets=actionOutcomeTargets(root);
    if(!targets.length)return canRunPresentationManagers();
    const {state,role}=presentationContext();
    if(!['admin','coach'].includes(role))return false;
    const documentLike=root.ownerDocument||globalThis.document;
    if(!documentLike?.createElement)return false;
    for(const target of targets){
      const {clientId,mount,mode}=target;
      const workspaceMode=mode==='workspace';
      const workspacePriority=workspaceMode&&mount.getAttribute?.('data-action-outcome-priority')==='review'?'review':'normal';
      const workspaceNextSessionId=workspaceMode?String(mount.getAttribute?.('data-action-outcome-next-session-id')||'').trim():'';
      const summaryData=summarizeActionOutcomes(state?.collections?.m26Entities||[],clientId);
      const records=summaryData.reviewQueue;
      const signature=`${mode}:${workspacePriority}:${workspaceNextSessionId||'no-session'}:${clientId}:${summaryData.asOf}:${summaryData.conflictCount}:${summaryData.unconfirmedCount}:${records.map(item=>`${item.id}:${item.revision}:${item.status}`).join('|')||'empty'}`;
      const renderEvidence=stableEvidenceJson([records,mount.getAttribute?.('data-action-outcome-prefill-signal'),mount.getAttribute?.('data-action-outcome-prefill-source')]);
      let manager=mount.querySelector?.('[data-action-outcome-manager]');
      if(manager?.dataset?.canonicalSignature===signature&&actionOutcomeRenderEvidence.get(manager)===renderEvidence)continue;
      const sameOwner=manager?.dataset?.clientId===clientId;
      const previousOpen=sameOwner&&manager?.open===true;
      const previousNewOpen=sameOwner&&manager?.querySelector?.('[data-action-outcome-new]')?.open===true;
      const drafts=new Map();
      for(const draft of Array.from(sameOwner?manager?.querySelectorAll?.('form[data-action-dirty="true"]')||[]:[])){
        if(draft.dataset.clientId!==clientId)continue;
        const key=draft.dataset.trackingId?`${draft.dataset.trackingId}:${draft.dataset.baseRevision}`:'new';
        drafts.set(key,formValues(draft));
      }
      manager?.remove?.();
      manager=documentLike.createElement('details');
      manager.className=`m26-action-outcome-manager${workspaceMode?' is-workspace':''}`;
      manager.setAttribute('data-action-outcome-manager','true');
      if(workspaceMode&&(summaryData.overdueCount>0||workspacePriority==='review'))manager.open=true;
      if(previousOpen||summaryData.dueTodayCount>0)manager.open=true;
      manager.dataset.clientId=clientId;
      manager.dataset.nextSessionId=workspaceNextSessionId;
      manager.dataset.canonicalSignature=signature;
      actionOutcomeRenderEvidence.set(manager,renderEvidence);
      const restoreDraft=(form,key)=>{
        const draft=drafts.get(key);if(!draft)return;
        for(const [name,value] of Object.entries(draft)){
          const control=form.elements?.namedItem?.(name);if(control)control.value=value;
        }
        form.dataset.actionDirty='true';drafts.delete(key);
      };
      manager.addEventListener('input',event=>{
        const form=event.target?.closest?.('form[data-engagement-form]');
        if(form)form.dataset.actionDirty='true';
      });

      const summary=documentLike.createElement('summary');
      const summaryMain=documentLike.createElement('span');
      summaryMain.textContent='Decisiones y resultados';
      const summaryMeta=documentLike.createElement('small');
      summaryMeta.textContent=summaryData.openCount
        ?`${summaryData.openCount} abierto${summaryData.openCount===1?'':'s'} · ${summaryData.overdueCount+summaryData.dueTodayCount} por revisar`
        :summaryData.closedCount
          ?`${summaryData.closedCount} cerrado${summaryData.closedCount===1?'':'s'}`
          :'Sin seguimiento todavía';
      summary.append(summaryMain,summaryMeta);

      const metrics=documentLike.createElement('div');
      metrics.className='m26-action-outcome-metrics';
      for(const [label,value] of [
        ['Abiertos',summaryData.openCount],
        ['Por revisar',summaryData.overdueCount+summaryData.dueTodayCount],
        ['Cerrados',summaryData.closedCount],
        ['Resultados favorables',percent(summaryData.improvementRate)],
      ]){
        const item=documentLike.createElement('span');
        const strong=documentLike.createElement('strong');strong.textContent=String(value);
        const small=documentLike.createElement('small');small.textContent=label;
        item.append(strong,small);metrics.append(item);
      }
      const managerFeedback=documentLike.createElement('p');
      managerFeedback.className='m26-action-outcome-manager-status';
      managerFeedback.setAttribute('data-engagement-status','action-manager');
      managerFeedback.setAttribute('role','status');
      managerFeedback.setAttribute('aria-live','polite');
      if(summaryData.conflictCount||summaryData.unconfirmedCount)managerFeedback.textContent='Hay seguimientos pendientes de verificación. No se incluyen en los indicadores.';
      const metricNote=documentLike.createElement('p');
      metricNote.className='m26-field-help m26-action-outcome-metric-note';
      metricNote.textContent=summaryData.assessableCount?'Resultados favorables entre revisiones con evidencia documentada. No implican causalidad.':'Sin resultados evaluables con evidencia documentada.';
      if(summaryData.undocumentedClosedCount)metricNote.textContent+=` Cierres sin fecha o evidencia suficiente: ${summaryData.undocumentedClosedCount}.`;
      metrics.append(metricNote);

      const formDisclosure=documentLike.createElement('details');
      formDisclosure.className='m26-action-outcome-new';
      formDisclosure.setAttribute('data-action-outcome-new','true');
      const formSummary=documentLike.createElement('summary');
      formSummary.textContent=records.length?'Registrar una nueva decisión':'Registrar la primera decisión';
      const form=documentLike.createElement('form');
      form.className='m26-action-tracking-form';
      form.setAttribute('data-engagement-form','action-tracking');
      form.setAttribute('data-guided-required-form','');
      form.dataset.clientId=clientId;
      const signalSource=createSelect(documentLike,'Origen de la señal','signalSource',[
        ['','Seleccionar origen'],['checkin','Bienestar / check-in'],['adherence','Adherencia'],['session','Sesión'],['progress','Evolución'],
        ['coach_observation','Observación del Coach'],['other','Otra señal'],
      ]);
      const signal=createTextarea(documentLike,'Señal observada','signalSummary',1200);
      const suggestedSignal=String(mount.getAttribute?.('data-action-outcome-prefill-signal')||'').trim().slice(0,1200);
      const suggestedSource=String(mount.getAttribute?.('data-action-outcome-prefill-source')||'').trim();
      const allowedSuggestedSources=new Set(['checkin','adherence','session','progress','coach_observation','other']);
      if(suggestedSignal)signal.input.value=suggestedSignal;
      if(allowedSuggestedSources.has(suggestedSource))signalSource.select.value=suggestedSource;
      const decision=createTextarea(documentLike,'Decisión profesional','decisionSummary',1200);
      const interventionType=createSelect(documentLike,'Tipo de intervención','interventionType',[
        ['','Seleccionar intervención'],['load_adjustment','Ajuste de carga'],['technique','Técnica'],['recovery','Recuperación'],['adherence','Adherencia'],
        ['schedule','Agenda'],['communication','Comunicación'],['plan','Planificación'],['other','Otra'],
      ]);
      const intervention=createTextarea(documentLike,'Intervención realizada','interventionSummary',1600);
      const expected=createTextarea(documentLike,'Qué esperas observar','expectedOutcome',1200);
      const review=createField(documentLike,'Revisar el','reviewAt','date');review.input.value=civilDateOffset(14);
      for(const control of [signalSource.select,signal.input,decision.input,interventionType.select,intervention.input,expected.input,review.input])control.required=true;
      const reviewHint=documentLike.createElement('small');reviewHint.textContent='IBERFIT propone revisar en 14 días. Ajusta la fecha según tu criterio profesional.';
      const guard=documentLike.createElement('small');
      guard.className='m26-action-outcome-guard';
      guard.textContent='Seguimiento privado Coach/Admin. Registra criterio y evidencia; no cambia cargas, sesiones ni mensajes automáticamente.';
      const button=documentLike.createElement('button');button.type='submit';button.setAttribute('data-engagement-action','save-action-tracking');button.textContent='Registrar decisión y seguimiento';
      const feedback=documentLike.createElement('p');feedback.setAttribute('data-engagement-status','action-tracking');feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
      const progress=documentLike.createElement('p');progress.className='m26-field-help';progress.setAttribute('data-guided-required-progress','');progress.setAttribute('aria-live','polite');

      const criterionGroup=documentLike.createElement('fieldset');
      criterionGroup.className='m26-action-outcome-fieldset';
      const criterionLegend=documentLike.createElement('legend');criterionLegend.textContent='1 · Señal y criterio';
      const criterionHelp=documentLike.createElement('small');criterionHelp.textContent='Describe únicamente la señal confirmada y la decisión profesional que tomas a partir de ella.';
      criterionGroup.append(criterionLegend,criterionHelp,signalSource.label,signal.label,decision.label);

      const interventionGroup=documentLike.createElement('fieldset');
      interventionGroup.className='m26-action-outcome-fieldset';
      const interventionLegend=documentLike.createElement('legend');interventionLegend.textContent='2 · Intervención';
      const interventionHelp=documentLike.createElement('small');interventionHelp.textContent='Registra qué cambias o qué acción realizas y qué esperas observar después.';
      interventionGroup.append(interventionLegend,interventionHelp,interventionType.label,intervention.label,expected.label);

      const reviewGroup=documentLike.createElement('fieldset');
      reviewGroup.className='m26-action-outcome-fieldset';
      const reviewLegend=documentLike.createElement('legend');reviewLegend.textContent='3 · Cuándo revisar';
      reviewGroup.append(reviewLegend,review.label,reviewHint);

      form.append(criterionGroup,interventionGroup,reviewGroup,guard,progress,button,feedback);
      restoreDraft(form,'new');
      formDisclosure.append(formSummary,form);
      if(previousNewOpen)formDisclosure.open=true;

      const history=documentLike.createElement('div');
      history.className='m26-action-outcome-history';
      if(records.length){
        const title=documentLike.createElement('h4');title.textContent='Seguimientos pendientes e historial';history.append(title);
        const showMore=documentLike.createElement('button');showMore.type='button';showMore.className='m26-action-outcome-more';showMore.textContent='Mostrar más seguimientos';
        let shown=0;
        const appendHistoryPage=(limit=4)=>{
        const next=Math.min(shown+limit,records.length);
        for(const item of records.slice(shown,next)){
          const article=documentLike.createElement('article');
          article.className='m26-action-outcome-item';
          article.dataset.status=item.status;
          const head=documentLike.createElement('div');
          const stateLabel=documentLike.createElement('strong');stateLabel.textContent=item.status==='cerrado'?'Resultado revisado':'Seguimiento abierto';
          const date=documentLike.createElement('small');date.textContent=item.reviewAt?`Revisión · ${item.reviewAt}`:'Sin fecha de revisión';
          head.append(stateLabel,date);
          const signalCopy=documentLike.createElement('p');signalCopy.innerHTML=`<b>Señal</b> · ${escapeText(item.signalSummary||'Sin detalle')}`;
          const decisionCopy=documentLike.createElement('p');decisionCopy.innerHTML=`<b>Decisión</b> · ${escapeText(item.decisionSummary||'Sin detalle')}`;
          const interventionCopy=documentLike.createElement('p');interventionCopy.innerHTML=`<b>Intervención</b> · ${escapeText(item.interventionSummary||'Sin detalle')}`;
          const expectedCopy=documentLike.createElement('p');expectedCopy.innerHTML=`<b>Esperado</b> · ${escapeText(item.expectedOutcome||'Sin detalle')}`;
          article.append(head,signalCopy,decisionCopy,interventionCopy,expectedCopy);
          if(item.status==='cerrado'){
            const result=documentLike.createElement('p');
            result.className='m26-action-outcome-result';
            result.innerHTML=`<b>Resultado</b> · ${escapeText(item.outcomeSummary||'Registrado')}`;
            const quality=actionOutcomeReviewQuality(item,{asOf:summaryData.asOf});
            const labels={improved:'Mejoró',stable:'Estable',worse:'Empeoró',mixed:'Mixto',not_assessable:'No evaluable'};
            const contextCopy=documentLike.createElement('p');
            contextCopy.textContent=`${labels[item.outcomeStatus]||'Sin clasificación'} · ${item.reviewedAt||'Sin fecha de revisión'}`;
            const evidenceCopy=documentLike.createElement('p');
            evidenceCopy.innerHTML=`<b>Evidencia / contexto</b> · ${escapeText(item.outcomeEvidence||'Sin evidencia documentada')}`;
            const boundary=documentLike.createElement('small');
            boundary.className='m26-field-help';
            boundary.textContent=quality.assessable?'Observación profesional documentada; no demuestra causalidad.'
              :item.outcomeStatus==='not_assessable'?'No evaluable; no se incluye entre los resultados favorables o desfavorables.'
              :'Resultado no incluido en los indicadores evaluables: fecha o evidencia insuficiente.';
            article.append(result,contextCopy,evidenceCopy,boundary);
          }else{
            const outcomeForm=documentLike.createElement('form');
            outcomeForm.setAttribute('data-engagement-form','action-outcome');
            outcomeForm.setAttribute('data-guided-required-form','');
            outcomeForm.dataset.clientId=clientId;
            outcomeForm.dataset.trackingId=item.id;
            outcomeForm.dataset.baseRevision=String(item.revision);
            const outcomeStatus=createSelect(documentLike,'Resultado observado','outcomeStatus',[
              ['','Seleccionar resultado'],['improved','Mejoró'],['stable','Estable'],['worse','Empeoró'],['mixed','Mixto'],['not_assessable','No evaluable'],
            ]);
            const outcomeSummary=createTextarea(documentLike,'Qué ocurrió','outcomeSummary',1600);
            const evidence=createTextarea(documentLike,'Evidencia / contexto','outcomeEvidence',1600);
            const reviewed=createField(documentLike,'Revisado el','reviewedAt','date');reviewed.input.value=civilDateOffset(0);
            for(const control of [outcomeStatus.select,outcomeSummary.input,reviewed.input])control.required=true;
            reviewed.input.max=summaryData.asOf||civilDateOffset(0);
            const createdDay=item.createdAt?reportCivilDate(item.createdAt):null;
            if(createdDay)reviewed.input.min=createdDay;
            evidence.input.minLength=3;
            const evidenceHint=documentLike.createElement('small');
            evidenceHint.className='m26-field-help';
            evidenceHint.textContent='Indica qué observaste y cuándo. Si no puedes evaluar el resultado, elige «No evaluable» y explica el motivo.';
            evidence.label.append(evidenceHint);
            const updateEvidenceRequirement=()=>{evidence.input.required=Boolean(outcomeStatus.select.value&&outcomeStatus.select.value!=='not_assessable');};
            outcomeStatus.select.addEventListener('change',updateEvidenceRequirement);
            const close=documentLike.createElement('button');close.type='submit';close.setAttribute('data-engagement-action','save-action-outcome');close.textContent='Cerrar con resultado';
            const outcomeFeedback=documentLike.createElement('p');outcomeFeedback.setAttribute('data-engagement-status','action-outcome');outcomeFeedback.setAttribute('role','status');outcomeFeedback.setAttribute('aria-live','polite');
            const outcomeProgress=documentLike.createElement('p');outcomeProgress.className='m26-field-help';outcomeProgress.setAttribute('data-guided-required-progress','');outcomeProgress.setAttribute('aria-live','polite');
            outcomeForm.append(outcomeStatus.label,outcomeSummary.label,evidence.label,reviewed.label,outcomeProgress,close,outcomeFeedback);
            restoreDraft(outcomeForm,`${item.id}:${item.revision}`);
            updateEvidenceRequirement();
            article.append(outcomeForm);
          }
          history.insertBefore(article,showMore);
        }
        shown=next;showMore.hidden=shown>=records.length;
        };
        history.append(showMore);
        const requiredPage=records.reduce((last,item,index)=>drafts.has(`${item.id}:${item.revision}`)?Math.max(last,index+1):last,4);
        appendHistoryPage(requiredPage);
        showMore.addEventListener('click',()=>appendHistoryPage());
      }else{
        const empty=documentLike.createElement('p');empty.className='m26-action-outcome-empty';empty.textContent='Registra la primera decisión cuando una señal justifique una intervención y quieras comprobar después qué ocurrió.';history.append(empty);
      }

      if(drafts.size)managerFeedback.textContent='Un seguimiento cambió en el servidor. Revisa su nueva versión antes de registrar el resultado.';
      if(workspaceMode){
        const intro=documentLike.createElement('p');
        intro.className='m26-action-outcome-workspace-intro';
        intro.textContent='Primero revisa decisiones pendientes. Abre “Registrar una nueva decisión” solo cuando una señal justifique una intervención que quieras comprobar después.';
        manager.append(summary,metrics,managerFeedback,intro,history,formDisclosure);
      }else{
        manager.append(summary,metrics,managerFeedback,history,formDisclosure);
      }
      if(typeof service.verifyActionReceipts==='function'){
        const verify=documentLike.createElement('button');verify.type='button';verify.dataset.clientId=clientId;verify.setAttribute('data-engagement-action','verify-action-receipts');verify.textContent='Comprobar guardados pendientes';manager.append(verify);
      }
      mount.append(manager);
    }
    return true;
  }
  function scheduleActionOutcomeManagers(){if(actionOutcomeUiScheduled)return;actionOutcomeUiScheduled=true;const run=()=>{actionOutcomeUiScheduled=false;ensureActionOutcomeManagers();};if(typeof globalThis.queueMicrotask==='function')globalThis.queueMicrotask(run);else Promise.resolve().then(run);}
  function scheduleClientManagers(){scheduleCommercialRenewalManagers();scheduleActionOutcomeManagers();}

  async function saveCheckinDraft(){const form=root.querySelector?.('[data-engagement-form="checkin"]');if(!form)throw new Error('M26_CHECKIN_FORM_REQUIRED');const clientId=requireClient();const value=normalizeCheckinDraft(formValues(form));await draftRepository.save(clientId,'checkin',value);setStatus(root,'checkin','Borrador guardado en este dispositivo. Aún no está confirmado.','pending');return value;}
  async function submit(){const form=root.querySelector?.('[data-engagement-form="checkin"]');if(!form)throw new Error('M26_CHECKIN_FORM_REQUIRED');ensureValidForm(form);const {clientId,role}=context();if(!clientId)throw new Error('M26_CLIENT_CONTEXT_REQUIRED');const validation=validateCheckinDraft(formValues(form));if(!validation.ok)throw new Error(`M26_CHECKIN_INVALID:${validation.errors.join(',')}`);await draftRepository.save(clientId,'checkin',validation.value);const result=service?.registerCheckin?await service.registerCheckin({clientId,checkin:validation.value}):typeof submitCheckin==='function'?await submitCheckin({clientId,role,checkin:validation.value}):(()=>{throw new Error('M26_CHECKIN_BACKEND_CAPABILITY_REQUIRED');})();if(result?.ok){await draftRepository.remove(clientId,'checkin');setStatus(root,'checkin','Registro de bienestar confirmado.','success');}else setStatus(root,'checkin',result?.queued?'Registro de bienestar guardado para sincronizar al recuperar la conexión.':'El registro de bienestar permanece como borrador pendiente.','pending');return result;}
  async function saveHabitDraft(){const form=root.querySelector?.('[data-engagement-form="habit-definition"]');if(!form)throw new Error('M26_HABIT_FORM_REQUIRED');const clientId=requireClient();const value=normalizeHabitDefinitionDraft(formValues(form));await draftRepository.save(clientId,'habit-definition',value);setStatus(root,'habit','Borrador de hábito guardado localmente.','pending');return value;}
  async function defineHabit(){const form=root.querySelector?.('[data-engagement-form="habit-definition"]');if(!form)throw new Error('M26_HABIT_FORM_REQUIRED');ensureValidForm(form);const clientId=requireClient();const validation=validateHabitDefinitionDraft(formValues(form));if(!validation.ok)throw new Error(`M26_HABIT_INVALID:${validation.errors.join(',')}`);await draftRepository.save(clientId,'habit-definition',validation.value);if(!service?.defineHabit)throw new Error('M26_HABIT_BACKEND_CAPABILITY_REQUIRED');const result=await service.defineHabit({clientId,habit:validation.value});if(result?.ok){await draftRepository.remove(clientId,'habit-definition');form.reset?.();setStatus(root,'habit','Hábito confirmado.','success');}else setStatus(root,'habit','El hábito permanece pendiente y no se muestra como confirmado.','pending');return result;}
  async function logHabit(button){const clientId=requireClient();const habitId=String(button.getAttribute('data-habit-id')||'').trim();if(!habitId)throw new Error('M26_HABIT_ID_REQUIRED');if(!service?.registerHabit)throw new Error('M26_HABIT_BACKEND_CAPABILITY_REQUIRED');const completed=button.getAttribute('data-completed')!=='false';const result=await service.registerHabit({clientId,log:{habitId,completed,recordedAt:new Date().toISOString()}});setStatus(root,'habit-log',result?.ok?'Hábito registrado.':result?.queued?'Registro guardado para sincronización.':'Registro pendiente.',result?.ok?'success':'pending');return result;}
  async function privateNote(){const {clientId,role,state}=context();if(!['admin','coach'].includes(role))throw new Error('M26_PRIVATE_NOTE_ROLE_FORBIDDEN');if(!clientId)throw new Error('M26_CLIENT_CONTEXT_REQUIRED');const field=root.querySelector?.('[data-private-note-draft]');const validation=validatePrivateNoteDraft({body:field?.value});if(!validation.ok)throw new Error('M26_PRIVATE_NOTE_REQUIRED');const before=(state.collections?.privateNotes||[]).filter((item)=>(item.clientId||item.client_id)===clientId);const result=service?.createPrivateNote?await service.createPrivateNote({clientId,body:validation.value}):typeof savePrivateNote==='function'?await savePrivateNote({clientId,body:validation.value}):(()=>{throw new Error('M26_PRIVATE_NOTE_BACKEND_CAPABILITY_REQUIRED');})();if(result?.ok){if(typeof refreshState!=='function')throw new Error('M26_PRIVATE_NOTE_REFRESH_REQUIRED');await refreshState({reason:'private-note-created'});const after=(store.getState().collections?.privateNotes||[]).filter((item)=>(item.clientId||item.client_id)===clientId);const entityId=String(result?.command?.entityId||result?.response?.entityId||result?.response?.id||'');const persisted=entityId?after.some((item)=>String(item.id||item.noteId||item.note_id||'')===entityId):after.length>before.length;if(!persisted)throw new Error('M26_PRIVATE_NOTE_NOT_PERSISTED');field.value='';setStatus(root,'private-note','Nota privada confirmada.','success');}else setStatus(root,'private-note','La nota no fue confirmada.','pending');return result;}
  async function commercialRenewal(button){
    const form=button?.closest?.('[data-engagement-form="commercial-renewal"]');
    if(!form)throw new Error('M26_RENEWAL_FORM_REQUIRED');
    ensureValidForm(form);
    const {role}=context();
    if(!['admin','coach'].includes(role))throw new Error('M26_RENEWAL_ROLE_FORBIDDEN');
    if(!service?.recordCommercialRenewal)throw new Error('M26_RENEWAL_BACKEND_CAPABILITY_REQUIRED');
    const values=formValues(form);
    const clientId=String(form.dataset?.clientId||'').trim();
    if(!clientId)throw new Error('M26_CLIENT_CONTEXT_REQUIRED');
    const entityId=String(form.dataset?.entityId||'').trim()||undefined;
    const baseRevision=Number(form.dataset?.baseRevision||0);
    const result=await service.recordCommercialRenewal({clientId,entityId,baseRevision,renewal:{renewalStatus:values.renewalStatus,renewalDate:values.renewalDate,commercialPlan:values.commercialPlan,notes:values.notes}});
    if(!result?.ok)throw new Error('M26_RENEWAL_NOT_CONFIRMED');
    if(typeof refreshState!=='function')throw new Error('M26_RENEWAL_REFRESH_REQUIRED');
    await refreshState({reason:'commercial-renewal-recorded'});
    const commandEntityId=String(result?.command?.entityId||entityId||'');
    const persisted=renewalEntity(store.getState(),clientId);
    if(!persisted||commandEntityId&&String(entityField(persisted,'entityId','entity_id','id')||'')!==commandEntityId)throw new Error('M26_RENEWAL_NOT_PERSISTED');
    ensureCommercialRenewalManagers();
    const confirmedForm=renewalFormForClient(root,clientId)||form;
    setStatus(confirmedForm,'commercial-renewal','Renovación guardada en la fuente canónica.','success');
    return result;
  }
  async function actionTracking(button){
    const form=button?.closest?.('[data-engagement-form="action-tracking"]');
    if(!form)throw new Error('M26_ACTION_TRACKING_FORM_REQUIRED');
    ensureValidForm(form);
    const {state,role}=context();
    const operatorId=state.identity?.id;
    if(!operatorId||!['admin','coach'].includes(role))throw new Error('M26_ACTION_TRACKING_ROLE_FORBIDDEN');
    if(!service?.recordActionTracking)throw new Error('M26_ACTION_TRACKING_BACKEND_CAPABILITY_REQUIRED');
    const clientId=String(form.dataset?.clientId||'').trim();
    if(!clientId)throw new Error('M26_CLIENT_CONTEXT_REQUIRED');
    const values=formValues(form);
    const workspaceOrigin=Boolean(form.closest?.('[data-action-outcome-manager]')?.classList?.contains?.('is-workspace'));
    const recovered=await service.recoverActionTracking?.({clientId,tracking:values});
    const active=context();
    if(active.state.identity?.id!==operatorId||active.role!==role)throw new Error('M26_ACTION_TRACKING_CLIENT_CONTEXT_CHANGED');
    const intent=actionTrackingRetries.acquire({ownerId:operatorId,role,clientId,tracking:values,recovered});
    const result=await service.recordActionTracking({clientId,tracking:values,entityId:intent.entityId,operationId:intent.operationId});
    if(!result?.ok){
      // Only a definite rejection frees the slot. A conflict, unknown reply or
      // failed readback cannot prove the original operation never committed.
      if(result?.kind==='rejected'&&result?.response?.kind==='rejected')actionTrackingRetries.release(clientId,intent);
      throw new Error('M26_ACTION_TRACKING_NOT_CONFIRMED');
    }
    if(result?.command?.entityId!==intent.entityId||result?.command?.operationId!==intent.operationId)throw new Error('M26_ACTION_TRACKING_NOT_CONFIRMED');
    if(typeof refreshState!=='function')throw new Error('M26_ACTION_TRACKING_REFRESH_REQUIRED');
    await refreshState({reason:'action-tracking-recorded'});
    const refreshed=context();
    if(refreshed.state.identity?.id!==operatorId||refreshed.role!==role)throw new Error('M26_ACTION_TRACKING_CLIENT_CONTEXT_CHANGED');
    const entityId=String(result?.command?.entityId||'');
    const persisted=actionOutcomeEntities(refreshed.state?.collections?.m26Entities||[],clientId).find((item)=>item.id===entityId);
    if(!persisted)throw new Error('M26_ACTION_TRACKING_NOT_PERSISTED');
    if(!matchesActionOutcomeReceipt(persisted,{clientId,id:entityId,baseRevision:0,expected:values}))throw new Error('M26_ACTION_TRACKING_NOT_PERSISTED');
    if(typeof service.verifyActionReceipts==='function'){
      const checked=await service.verifyActionReceipts({clientId,operationId:intent.operationId,records:refreshed.state?.collections?.m26Entities||[]});
      if(checked.unverified)throw new Error('M26_ACTION_TRACKING_NOT_PERSISTED');
      const latest=context();if(latest.state.identity?.id!==operatorId||latest.role!==role)throw new Error('M26_ACTION_TRACKING_CLIENT_CONTEXT_CHANGED');
    }
    actionTrackingRetries.release(clientId,intent);
    ensureActionOutcomeManagers();
    const confirmed=actionOutcomeManagerForClient(root,clientId,{workspace:workspaceOrigin});
    // The refresh may have replaced the submitted form. Clear only the
    // acknowledged values, never newer edits or another owner's form.
    const currentForm=confirmed?.querySelector?.('[data-engagement-form="action-tracking"]');
    if(currentForm?.dataset?.clientId===clientId&&stableEvidenceJson(formValues(currentForm))===stableEvidenceJson(values)){
      delete currentForm.dataset.actionDirty;
      currentForm.reset?.();
      const review=currentForm.elements?.namedItem?.('reviewAt');
      if(review)review.value=civilDateOffset(14);
    }
    if(confirmed)confirmed.open=true;
    setStatus(confirmed||root,'action-manager','Decisión registrada. El resultado queda pendiente de revisión.','success');
    if(confirmed&&workspaceOrigin&&role==='coach')ensureCoachDecisionContinuity(confirmed,role);
    return result;
  }
  async function actionOutcome(button){
    const form=button?.closest?.('[data-engagement-form="action-outcome"]');
    if(!form)throw new Error('M26_ACTION_OUTCOME_FORM_REQUIRED');
    ensureValidForm(form);
    const {state,role}=context();
    const operatorId=state.identity?.id;
    if(!operatorId||!['admin','coach'].includes(role))throw new Error('M26_ACTION_OUTCOME_ROLE_FORBIDDEN');
    if(!service?.recordActionOutcome)throw new Error('M26_ACTION_OUTCOME_BACKEND_CAPABILITY_REQUIRED');
    const clientId=String(form.dataset?.clientId||'').trim();
    const trackingId=String(form.dataset?.trackingId||'').trim();
    const baseRevision=Number(form.dataset?.baseRevision||0);
    if(!clientId)throw new Error('M26_CLIENT_CONTEXT_REQUIRED');
    if(!trackingId)throw new Error('M26_ACTION_OUTCOME_ID_REQUIRED');
    const workspaceOrigin=Boolean(form.closest?.('[data-action-outcome-manager]')?.classList?.contains?.('is-workspace'));
    const current=actionOutcomeEntities(state?.collections?.m26Entities||[],clientId).find(item=>item.id===trackingId);
    if(!current||current.status!=='abierto'||current.revision!==baseRevision)throw new Error('M26_ACTION_OUTCOME_STALE_REVISION');
    const values=formValues(form);
    const validation=validateActionOutcomeReview(values,current);
    if(!validation.ok)throw new Error('M26_ACTION_OUTCOME_REVIEW_INVALID');
    const recovered=await service.recoverActionOutcome?.({clientId,trackingId,baseRevision,outcome:validation.value});
    const active=context();
    if(active.state.identity?.id!==operatorId||active.role!==role)throw new Error('M26_ACTION_OUTCOME_CLIENT_CONTEXT_CHANGED');
    const intent=actionOutcomeRetries.acquire({ownerId:operatorId,role,clientId,trackingId,baseRevision,outcome:validation.value,recovered});
    const result=await service.recordActionOutcome({clientId,trackingId,baseRevision,outcome:validation.value,operationId:intent.operationId});
    if(!result?.ok){
      if(result?.kind==='rejected'&&result?.response?.kind==='rejected')actionOutcomeRetries.release(clientId,trackingId,intent);
      throw new Error('M26_ACTION_OUTCOME_NOT_CONFIRMED');
    }
    if(result?.command?.entityId!==trackingId||result?.command?.operationId!==intent.operationId)throw new Error('M26_ACTION_OUTCOME_NOT_CONFIRMED');
    if(typeof refreshState!=='function')throw new Error('M26_ACTION_OUTCOME_REFRESH_REQUIRED');
    await refreshState({reason:'action-outcome-recorded'});
    const refreshed=context();
    if(refreshed.state.identity?.id!==operatorId||refreshed.role!==role)throw new Error('M26_ACTION_OUTCOME_CLIENT_CONTEXT_CHANGED');
    const persisted=actionOutcomeEntities(refreshed.state?.collections?.m26Entities||[],clientId).find((item)=>item.id===trackingId);
    if(!matchesActionOutcomeReceipt(persisted,{clientId,id:trackingId,baseRevision,expected:validation.value,previous:current}))throw new Error('M26_ACTION_OUTCOME_NOT_PERSISTED');
    if(typeof service.verifyActionReceipts==='function'){
      const checked=await service.verifyActionReceipts({clientId,operationId:intent.operationId,records:refreshed.state?.collections?.m26Entities||[]});
      if(checked.unverified)throw new Error('M26_ACTION_OUTCOME_NOT_PERSISTED');
      const latest=context();if(latest.state.identity?.id!==operatorId||latest.role!==role)throw new Error('M26_ACTION_OUTCOME_CLIENT_CONTEXT_CHANGED');
    }
    actionOutcomeRetries.release(clientId,trackingId,intent);
    delete form.dataset.actionDirty;
    ensureActionOutcomeManagers();
    const confirmed=actionOutcomeManagerForClient(root,clientId,{workspace:workspaceOrigin});
    if(confirmed)confirmed.open=true;
    setStatus(confirmed||root,'action-manager','Resultado confirmado y seguimiento cerrado.','success');
    return result;
  }
  async function verifyActionReceipts(button){
    const {state,role}=context(),operatorId=state.identity?.id;
    const clientId=String(button?.dataset?.clientId||'');
    const workspace=Boolean(button?.closest?.('[data-action-outcome-manager]')?.classList?.contains?.('is-workspace'));
    if(!operatorId||!clientId||!['admin','coach'].includes(role))throw new Error('M26_ACTION_RECOVERY_ROLE_FORBIDDEN');
    if(typeof refreshState!=='function'||typeof service.verifyActionReceipts!=='function')throw new Error('M26_ACTION_OUTCOME_REFRESH_REQUIRED');
    await refreshState({reason:'action-receipts-verification'});
    const fresh=context();if(fresh.state.identity?.id!==operatorId||fresh.role!==role)throw new Error('M26_ACTION_RECOVERY_CLIENT_CONTEXT_CHANGED');
    const checked=await service.verifyActionReceipts({clientId,records:fresh.state?.collections?.m26Entities||[],allowSuperseded:true});
    const latest=context();if(latest.state.identity?.id!==operatorId||latest.role!==role)throw new Error('M26_ACTION_RECOVERY_CLIENT_CONTEXT_CHANGED');
    ensureActionOutcomeManagers();
    const manager=actionOutcomeManagerForClient(root,clientId,{workspace});
    for(const receipt of checked.verifiedOperations||[]){
      if(receipt.type==='ACCION_SEGUIMIENTO_REGISTRAR'){
        actionTrackingRetries.releaseVerified(clientId,receipt.operationId);
        if(receipt.superseded)continue;
        // Clear only the already saved form, never newer or unrelated edits.
        const saved=actionOutcomeEntities(fresh.state?.collections?.m26Entities||[],clientId).find(item=>item.id===receipt.entityId);
        for(const host of root.querySelectorAll?.('[data-action-outcome-manager]')||[]){
          if(host.dataset.clientId!==clientId)continue;
          const form=host.querySelector?.('[data-engagement-form="action-tracking"]');
          if(!form||!saved||!matchesActionOutcomeReceipt(saved,{clientId,id:receipt.entityId,baseRevision:0,expected:formValues(form)}))continue;
          delete form.dataset.actionDirty;form.reset?.();const review=form.elements?.namedItem?.('reviewAt');if(review)review.value=civilDateOffset(14);
        }
      }else actionOutcomeRetries.releaseVerified(clientId,receipt.entityId,receipt.operationId);
    }
    if(manager){
      manager.open=true;
      const messages=[];
      if(checked.superseded)messages.push('Se han comprobado guardados en una revisión posterior que conserva los datos originales.');
      if(checked.verified>Number(checked.superseded||0))messages.push('Guardados confirmados en el expediente.');
      if(checked.reasons?.awaitingAck)messages.push('Hay operaciones sin confirmación. Reintenta desde el formulario original con los mismos datos.');
      if(checked.reasons?.discordant||checked.reasons?.invalidReceipt)messages.push('Hay guardados que requieren revisión del expediente. No crees otro registro para sustituirlos.');
      if(checked.reasons?.storageChanged||checked.reasons?.inFlight)messages.push('Hay una comprobación pendiente. Vuelve a comprobar los guardados.');
      if(checked.unverified)messages.push('No se han reenviado ni descartado los guardados pendientes.');
      setStatus(manager,'action-manager',actionReceiptStatusText(messages),checked.unverified?'pending':'info');
    }
  }
  function flightKeyForAction(action,button,{state,role,clientId}=context()){
    const form=button?.closest?.('[data-engagement-form]')||null;
    return engagementActionFlightKey({
      ownerId:state.identity?.id||'',
      role,
      clientId:form?.dataset?.clientId||button?.dataset?.clientId||clientId||'',
      action,
      targetId:button?.getAttribute?.('data-habit-id')
        ||form?.dataset?.trackingId||form?.dataset?.entityId||'',
    });
  }
  async function executeAction(action,button){
    const initial=context(),initialActorId=initial.state.identity?.id,initialRole=initial.role;
    const key=flightKeyForAction(action,button,initial);
    return actionFlights.run(key,async()=>{
    const wasDisabled=Boolean(button?.disabled);
    if(button){button.disabled=true;button.setAttribute('aria-busy','true');}
    try{
      if(action==='save-checkin-draft')await saveCheckinDraft();
      else if(action==='submit-checkin')await submit();
      else if(action==='save-habit-draft')await saveHabitDraft();
      else if(action==='define-habit')await defineHabit();
      else if(action==='log-habit')await logHabit(button);
      else if(action==='save-private-note')await privateNote();
      else if(action==='save-commercial-renewal')await commercialRenewal(button);
      else if(action==='save-action-tracking')await actionTracking(button);
      else if(action==='save-action-outcome')await actionOutcome(button);
      else if(action==='verify-action-receipts')await verifyActionReceipts(button);
      else throw new Error('M26_ENGAGEMENT_ACTION_UNKNOWN');
    }catch(error){
      const isRenewal=action==='save-commercial-renewal';
      const isOutcome=action==='save-action-tracking'||action==='save-action-outcome'||action==='verify-action-receipts';
      const scope=isRenewal?'commercial-renewal':action==='save-action-tracking'?'action-tracking':action==='save-action-outcome'?'action-outcome':action?.includes('private-note')?'private-note':action?.includes('habit')?'habit':'checkin';
      const statusRoot=isRenewal?(button?.closest?.('[data-engagement-form="commercial-renewal"]')||root):isOutcome?(button?.closest?.('[data-action-outcome-manager]')||root):root;
      if(isOutcome){
        const form=button?.closest?.('[data-engagement-form]');
        const manager=button?.closest?.('[data-action-outcome-manager]');
        const current=context();
        if(current.state.identity?.id===initialActorId&&current.role===initialRole){
          const visible=actionOutcomeManagerForClient(root,form?.dataset?.clientId||button?.dataset?.clientId,{workspace:Boolean(manager?.classList?.contains?.('is-workspace'))});
          // A readback may replace the form; keep the error in the same owner's visible manager.
          setStatus(form||manager||root,scope,friendlyActionOutcomeError(error),'error');
          if(visible){visible.open=true;setStatus(visible,'action-manager',friendlyActionOutcomeError(error),'error');}
        }
      }else setStatus(statusRoot,scope,isRenewal?friendlyRenewalError(error):friendlyError(error),'error');
      dispatchError(root,action,error);
    }finally{
      if(button){button.disabled=wasDisabled;button.removeAttribute('aria-busy');}
    }
    });
  }
  async function onClick(event){if(handleClientActivitySectionNavigation(event))return;const button=event.target.closest?.('[data-engagement-action]');if(!button)return;const action=button.getAttribute('data-engagement-action');if(button.closest?.('form')&&['submit-checkin','define-habit','save-commercial-renewal','save-action-tracking','save-action-outcome'].includes(action))return;event.preventDefault?.();await executeAction(action,button);}
  async function onSubmit(event){const form=event.target.closest?.('[data-engagement-form]');if(!form)return;event.preventDefault?.();const scope=form.getAttribute('data-engagement-form');const action=scope==='checkin'?'submit-checkin':scope==='habit-definition'?'define-habit':scope==='commercial-renewal'?'save-commercial-renewal':scope==='action-tracking'?'save-action-tracking':scope==='action-outcome'?'save-action-outcome':null;if(!action)return;const button=event.submitter?.matches?.(`[data-engagement-action="${action}"]`)?event.submitter:form.querySelector?.(`[data-engagement-action="${action}"]`);await executeAction(action,button);}
  function scheduleRestore(event){if(event?.target?.closest?.('.m26-activity-section-nav a[href]'))return;const area=event?.target?.closest?.('[data-m26-area]')?.getAttribute?.('data-m26-area');if(area&&area!=='actividad'&&area!=='clientes')return;if(!area||area==='clientes')scheduleClientManagers();if(area==='clientes')return;if(restoreScheduled)return;restoreScheduled=true;queueMicrotask(()=>{restoreScheduled=false;void restore();});}
  function draftRestoreScope(){
    const state=typeof store.getWorkspaceScopeSnapshot==='function'
      ?store.getWorkspaceScopeSnapshot():store.getState();
    const role=String(state.identity?.role||'').toLowerCase();
    return {actorId:state.identity?.id||null,role,clientId:['client','cliente'].includes(role)
      ?state.identity?.clientId:state.selectedClientId,revision:state.workspaceRevision};
  }
  async function restoreScope(scope,formSelector){
    const form=root.querySelector?.(formSelector);
    if(!form)return; // Never read a private draft on an unrelated route.
    const owner=draftRestoreScope();
    if(!owner.clientId)return;
    const record=await draftRepository.load(owner.clientId,scope);
    const current=draftRestoreScope();
    if(!mounted||!record?.value||root.querySelector?.(formSelector)!==form
      ||current.actorId!==owner.actorId||current.role!==owner.role
      ||current.clientId!==owner.clientId||current.revision!==owner.revision)return;
    for(const [key,value] of Object.entries(record.value)){
      const field=form.elements?.namedItem?.(key);
      if(!field||value===null||value===undefined)continue;
      if(field.type==='checkbox'||field.type==='radio')field.checked=Boolean(value);else field.value=String(value);
    }
    setStatus(root,scope==='checkin'?'checkin':'habit','Borrador local recuperado. Aún no está confirmado.','pending');
  }
  async function restore(){await restoreScope('checkin','[data-engagement-form="checkin"]');await restoreScope('habit-definition','[data-engagement-form="habit-definition"]');}
  return Object.freeze({mount(){if(mounted)return;root.addEventListener('click',onClick);root.addEventListener('click',scheduleRestore);root.addEventListener('submit',onSubmit);mounted=true;scheduleClientManagers();if(typeof globalThis.MutationObserver==='function'){renewalObserver=new globalThis.MutationObserver(scheduleClientManagers);renewalObserver.observe(root,{childList:true,subtree:true});}void restore();},destroy(){actionTrackingRetries.clear();actionOutcomeRetries.clear();if(!mounted)return;root.removeEventListener('click',onClick);root.removeEventListener('click',scheduleRestore);root.removeEventListener('submit',onSubmit);renewalObserver?.disconnect?.();renewalObserver=null;mounted=false;},restore,saveCheckinDraft,saveHabitDraft,ensureCommercialRenewalManagers,ensureActionOutcomeManagers});
}
