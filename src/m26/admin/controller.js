import {createClientCreateWizard} from './client-create-wizard.js';
import {focusFirstNeededControl} from '../ui/guided-input.js';
import {createAdminRouteViewModel} from './view-model.js';
import {openBusinessReport} from './business-report.js';
import {coachAvailabilityMinute,COACH_AVAILABILITY_MODES} from './coach-capacity.js';
import {canWriteCoachAvailability} from './permission-policy.js';
import {LEAD_STATES,resolveLeadNextAction} from './lead-followup.js';
const toast=(message)=>{try{globalThis.dispatchEvent(new CustomEvent('m26:toast',{detail:{message}}));}catch{}};
const text=(data,key,max=4000)=>String(data.get(key)||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
const rev=(data)=>{const n=Number(data.get('baseRevision')||0);return Number.isInteger(n)&&n>=0?n:0;};
function json(value){const raw=String(value||'').trim();if(!raw)return {};const parsed=JSON.parse(raw);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('M26_ADMIN_CONFIGURATION_JSON_INVALID');return parsed;}
function normalizeUserFilter(value){
  return String(value||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
}
function personDirectoryMatchesFilter({personStatus='',serviceKind='',trainingServiceStatus=''}={},selected='all'){
  const option=String(selected||'all').toLowerCase();
  const lifecycle=String(personStatus||'').toLowerCase();
  const kind=String(serviceKind||'').toLowerCase();
  const service=String(trainingServiceStatus||'').toLowerCase();
  return option==='all'||(option==='operational'&&lifecycle!=='inactive')||lifecycle===option||
    (option==='training'&&kind==='training')||
    (option==='no-training'&&service!=='active');
}
function adminOperationLockKey(kind,data){
  const value=(key,max=200)=>text(data,key,max);
  if(kind==='user-status'||kind==='role-change'||kind==='user-delete')return `user:${value('userId')||'unknown'}`;
  if(kind==='assignment-end')return `assignment:${value('assignmentId')||'unknown'}`;
  if(kind==='coach-availability-save'||kind==='coach-availability-retire')return `coach-availability:${value('coachUserId')||'unknown'}`;
  if(kind==='lead-update')return `lead:${value('leadId')||'unknown'}`;
  if(kind==='client-lifecycle'||kind==='client-training-service'||kind==='client-delete'||kind==='client-profile-update'||kind==='client-invite-resend')return `client:${value('clientId')||'unknown'}`;
  if(kind==='task-resolve')return `task:${value('taskId')||'unknown'}`;
  if(kind==='settings-save')return `organization:${value('organizationId')||'current'}`;
  if(kind==='template-save')return `template:${value('key',80)||'unknown'}`;
  if(kind==='automation-save')return `automation:${value('key',80)||'unknown'}`;
  return `${String(kind||'operation')}:new`;
}
function userDirectoryFilterState(root){
  const directory=root.querySelector?.('[data-admin-user-directory]');
  return Object.freeze({
    query:String(directory?.querySelector?.('[data-admin-user-search]')?.value||''),
    status:String(directory?.querySelector?.('[data-admin-user-filter="status"]')?.value||''),
    role:String(directory?.querySelector?.('[data-admin-user-filter="role"]')?.value||''),
    attention:String(directory?.querySelector?.('[data-admin-user-filter="attention"]')?.value||''),
  });
}
/* Preserve Admin 360 interaction state only across a confirmed refresh;
 * never store personal identifiers or privileged form contents persistently.
 */
function userDirectoryDisclosureState(root){
  const directory=root?.querySelector?.('[data-admin-user-directory]');
  return [...(directory?.querySelectorAll?.('[data-admin-user-card]')||[])].map(card=>{
    const userId=String(card.getAttribute?.('data-user-id')||'');
    const expanded=card.querySelector?.('[data-admin-user-disclosure]');
    return {
      userId,
      open:Boolean(expanded?.open),
      contextOpen:Boolean(card.querySelector?.('.m26-admin-user360-context')?.open),
      managementOpen:Boolean(card.querySelector?.('.m26-admin-user-management')?.open),
    };
  }).filter(item=>item.userId);
}
function restoreUserDirectoryDisclosures(root,state=[]){
  const directory=root?.querySelector?.('[data-admin-user-directory]');
  if(!directory)return 0;
  const previous=new Map((Array.isArray(state)?state:[])
    .filter(item=>item?.userId).map(item=>[String(item.userId),item]));
  let count=0;
  for(const card of directory.querySelectorAll?.('[data-admin-user-card]')||[]){
    const userId=String(card.getAttribute?.('data-user-id')||'');
    const old=previous.get(userId);
    if(!old)continue;
    const outer=card.querySelector?.('[data-admin-user-disclosure]');
    // Fresh integrity issues outrank stale UI disclosure preferences.
    if(outer)outer.open=card.getAttribute?.('data-user-integrity')==='true'||Boolean(old.open);
    const context=card.querySelector?.('.m26-admin-user360-context');
    if(context)context.open=Boolean(old.contextOpen);
    const management=card.querySelector?.('.m26-admin-user-management');
    if(management)management.open=Boolean(old.managementOpen);
    count++;
  }
  return count;
}
function applyUserDirectoryFilters(root,state=null){
  const directory=root.querySelector?.('[data-admin-user-directory]');
  if(!directory)return 0;
  if(state){
    const search=directory.querySelector?.('[data-admin-user-search]');
    const statusSelect=directory.querySelector?.('[data-admin-user-filter="status"]');
    const roleSelect=directory.querySelector?.('[data-admin-user-filter="role"]');
    const attentionSelect=directory.querySelector?.('[data-admin-user-filter="attention"]');
    if(search)search.value=String(state.query||'');
    if(statusSelect)statusSelect.value=String(state.status||'');
    if(roleSelect)roleSelect.value=String(state.role||'');
    if(attentionSelect)attentionSelect.value=String(state.attention||'');
  }
  const query=normalizeUserFilter(directory.querySelector?.('[data-admin-user-search]')?.value||'');
  const status=normalizeUserFilter(directory.querySelector?.('[data-admin-user-filter="status"]')?.value||'');
  const role=normalizeUserFilter(directory.querySelector?.('[data-admin-user-filter="role"]')?.value||'');
  const attention=normalizeUserFilter(directory.querySelector?.('[data-admin-user-filter="attention"]')?.value||'');
  const cards=[...(directory.querySelectorAll?.('[data-admin-user-card]')||[])];
  let visible=0;
  for(const card of cards){
    const haystack=normalizeUserFilter(card.getAttribute?.('data-user-search')||'');
    const cardStatus=normalizeUserFilter(card.getAttribute?.('data-user-status')||'');
    const cardRoles=String(card.getAttribute?.('data-user-roles')||'').toLowerCase();
    const matchesAttention=!attention
      ||(attention==='integrity'&&card.getAttribute?.('data-user-integrity')==='true')
      ||(attention==='invitation'&&card.getAttribute?.('data-user-access-state')==='invitacion_pendiente')
      ||(attention==='unlinked'&&card.getAttribute?.('data-user-unlinked')==='true');
    const matches=(!query||haystack.includes(query))&&(!status||cardStatus===status)&&(!role||cardRoles.includes(`|${role}|`))&&matchesAttention;
    card.hidden=!matches;
    if(matches)visible+=1;
  }
  const count=directory.querySelector?.('[data-admin-user-visible-count]');
  if(count)count.textContent=String(visible);
  const emptyState=directory.querySelector?.('[data-admin-user-no-results]');
  if(emptyState)emptyState.hidden=visible!==0;
  const reset=directory.querySelector?.('[data-admin-user-filter-reset]');
  if(reset)reset.hidden=!(query||status||role||attention);
  const review=root.querySelector?.('[data-admin-user-review-filter]');
  if(review)review.setAttribute?.('aria-pressed',attention==='integrity'?'true':'false');
  return visible;
}

const CLIENT_EDIT_FIELDS=Object.freeze([
  'name','phone','birthDate','sexForNorms','preferredContactChannel','preferredContactTime',
  'modality','weeklyFrequency','sessionDurationMinutes','initialAssessmentMode','zone','address',
  'preferredSchedule','locationType','accessInstructions','objective','secondaryObjectives','level',
  'history','currentTraining','restrictions','pain','equipment','preferences',
  'emergencyContactName','emergencyContactRelation','emergencyContactPhone',
]);
function clientEditRecords(root){
  const node=root?.querySelector?.('[data-admin-client-edit-data]');
  if(!node)return [];
  try{
    const parsed=JSON.parse(String(node.textContent||'[]'));
    return Array.isArray(parsed)?parsed:[];
  }catch{return [];}
}
function populateClientEditForm(root,record){
  const dialog=root?.querySelector?.('[data-admin-client-edit-dialog]');
  const form=dialog?.querySelector?.('[data-admin-form="client-profile-update"]');
  if(!dialog||!form||!record)return null;
  const clientId=form.elements?.namedItem?.('clientId');
  const revision=form.elements?.namedItem?.('baseRevision');
  if(clientId)clientId.value=String(record.clientId||'');
  if(revision)revision.value=String(Number(record.baseRevision||0)||0);
  for(const key of CLIENT_EDIT_FIELDS){
    const control=form.elements?.namedItem?.(key);
    if(!control)continue;
    control.value=String(record[key]??'');
  }
  const training=String(record.serviceKind||'none')==='training';
  for(const wrapper of form.querySelectorAll?.('[data-client-edit-training-only]')||[]){
    wrapper.hidden=!training;
    wrapper.setAttribute?.('aria-hidden',training?'false':'true');
  }
  for(const name of ['weeklyFrequency','sessionDurationMinutes']){
    const control=form.elements?.namedItem?.(name);
    if(!control)continue;
    control.disabled=!training;
    control.required=training;
    if(training)control.setAttribute?.('required','');
    else control.removeAttribute?.('required');
  }
  const email=dialog.querySelector?.('[data-admin-client-edit-email]');
  if(email)email.textContent=String(record.email||'Sin correo de acceso');
  return {dialog,form};
}
function openClientEditDialog(root,clientId){
  const id=String(clientId||'').trim();
  const record=clientEditRecords(root).find((item)=>String(item?.clientId||'')===id);
  const ready=populateClientEditForm(root,record);
  if(!ready)return false;
  if(typeof ready.dialog.showModal==='function'){
    if(!ready.dialog.open)ready.dialog.showModal();
  }else ready.dialog.setAttribute?.('open','');
  queueMicrotask(()=>{if(!focusFirstNeededControl(ready.form,{requiredOnly:true}))ready.form.elements?.namedItem?.('name')?.focus?.({preventScroll:true});});
  return true;
}
function closeClientEditDialog(root){
  const dialog=root?.querySelector?.('[data-admin-client-edit-dialog]');
  if(!dialog)return false;
  if(typeof dialog.close==='function'&&dialog.open)dialog.close();
  else dialog.removeAttribute?.('open');
  return true;
}

function creationSuccess(result={},context={}){
  const invitation=result?.response?.invitation||result?.invitation||{};
  const delivery=String(invitation.deliveryStatus||'').toLowerCase();
  const reason=String(invitation.reason||'').toLowerCase();
  const internal=context.accessMode==='internal'||reason==='internal_record'||String(invitation.accessStatus||'').toLowerCase()==='sin_acceso';
  const subject=context.iriEntry?'Persona':'Cliente';
  if(reason==='creation_recovered_review_access'||result?.response?.recoveryOnly===true||result?.recoveryOnly===true)return 'Alta anterior localizada. Revisa el estado actual de la persona y su acceso antes de solicitar una invitación.';
  if(internal)return `${subject} creado sin enviar invitación. El acceso puede habilitarse después.`;
  if(delivery==='sent')return `${subject} creado. El proveedor aceptó la invitación; confirma la recepción con la persona.`;
  if(delivery==='error')return `${subject} creado, pero la invitación no pudo enviarse. Queda pendiente para reintento.`;
  if(delivery==='pending')return `${subject} creado. Invitación en proceso.`;
  return `${subject} creado y acceso preparado.`;
}
function invitationSuccess(result={}){return creationSuccess(result,{iriEntry:false,accessMode:'app'});}
function invitationResendSuccess(result={}){const invitation=result?.response?.invitation||result?.invitation||{};const delivery=String(invitation.deliveryStatus||'').toLowerCase();const reason=String(invitation.reason||'').toLowerCase();if(reason==='already_sent')return 'La invitación ya constaba como enviada; no se duplicó el correo.';if(reason==='already_active')return 'La persona ya tiene acceso activo.';if(delivery==='sent')return 'El proveedor aceptó la invitación. Confirma la recepción con la persona.';if(delivery==='pending')return 'La invitación está pendiente de confirmación. Revisa el estado antes de solicitar otro envío.';if(delivery==='error')return 'El reenvío no pudo completarse. La invitación sigue pendiente para reintento.';return 'Estado de invitación actualizado.';}
function createdClientId(result={}){
  const response=Array.isArray(result?.response)?result.response[0]:result?.response;
  const candidates=[
    response?.clientId,response?.client_id,response?.entityId,response?.entity_id,
    response?.data?.clientId,response?.data?.client_id,
    result?.clientId,result?.client_id,result?.entityId,result?.entity_id,
  ];
  return candidates.map((value)=>String(value||'').trim()).find(Boolean)||'';
}
function adminError(error){const value=String(error?.message||error||'');if(/PM08_AVAILABILITY_CONFLICT/.test(value))return 'El horario cambió. Actualiza el perfil antes de guardar otra vez.';if(/PM08_AVAILABILITY_OVERLAP/.test(value))return 'Ya existe un tramo de esa modalidad que coincide con el horario.';if(/PM08_AVAILABILITY_INVALID/.test(value))return 'Revisa el día, la modalidad y las horas del tramo.';if(/PGRST202|M26_HTTP_404/.test(value))return 'La edición del horario todavía no está habilitada en este entorno.';if(/V1_TRAINING_SERVICE_REVISION_CONFLICT/.test(value))return 'El servicio cambió desde que abriste esta ficha. Actualízala y confirma el estado antes de guardar.';if(/V26_CLIENT_PROFILE_REVISION_CONFLICT/.test(value))return 'La ficha cambió mientras la estabas editando. La vista se actualizará para que revises la última versión antes de guardar de nuevo.';if(/V26_CLIENT_PROFILE_(?:NAME|OBJECTIVE|MODALITY|FREQUENCY|DURATION)_INVALID/.test(value))return 'Revisa los datos obligatorios de la ficha antes de guardar.';if(/M26_ADMIN_CREATION_REVIEW_REQUIRED/.test(value))return 'Hay demasiadas altas sin confirmación. Revisa las fichas existentes antes de iniciar nuevas altas.';if(/ONLINE_REQUIRED/.test(value))return 'Esta operación administrativa requiere conexión.';if(/IBERFIT_PRIVILEGED_WEBAUTHN_REQUIRED/.test(value))return 'Confirma tu identidad con la verificación segura de IBERFIT antes de continuar.';if(/ADMIN_USER_DELETE_SELF_FORBIDDEN|USER_DELETE_SELF_FORBIDDEN/.test(value))return 'No puedes eliminar la cuenta con la que estás administrando IBERFIT.';if(/ADMIN_USER_DELETE_LAST_ADMIN_PROTECTED|LAST_ADMIN_PROTECTED/.test(value))return 'IBERFIT protege al último Admin activo. Autoriza otro Admin antes de eliminar esta cuenta.';if(/ADMIN_USER_DELETE_ACK_REQUIRED/.test(value))return 'Debes confirmar que entiendes la pérdida inmediata de acceso antes de eliminar la cuenta.';if(/ADMIN_USER_DELETE_CONFIRMATION_INVALID|USER_DECOMMISSION_COMMAND_INVALID/.test(value))return 'La confirmación no coincide con la cuenta. Revisa el correo y escribe ELIMINAR.';if(/ADMIN_USER_DELETE_REVISION_CONFLICT/.test(value))return 'La cuenta cambió mientras la estabas revisando. Actualiza la vista y vuelve a intentarlo.';if(/ADMIN_USER_AUTH_SOFT_DELETE|USER_DECOMMISSION_FAILED/.test(value))return 'El acceso ya quedó revocado, pero falta terminar la baja de identidad. Reintenta para completar el cierre seguro.';if(/V26_INVITATION_RATE_LIMITED/.test(value))return 'El cliente se creó, pero el proveedor limitó temporalmente el envío. La invitación queda pendiente.';if(/V26_INVITATION|V26_ADMIN_CLIENT_CREATE/.test(value))return 'No fue posible completar el alta segura del cliente.';if(/IBERFIT_CLIENT_DELETE_PROTECTED_HISTORY/.test(value))return 'Este cliente conserva registros protegidos que IBERFIT no puede eliminar. El expediente permanece intacto.';if(/IBERFIT_CLIENT_DELETE_UNMANAGED_REFERENCE/.test(value))return 'IBERFIT detectó información vinculada que todavía no tiene una política de eliminación segura. No se ha borrado nada.';if(/IBERFIT_CLIENT_DELETE_CONFIRMATION_INVALID/.test(value))return 'La confirmación no coincide con el cliente. Revisa el correo o nombre y escribe ELIMINAR.';if(/IBERFIT_CLIENT_DELETE_NOT_FOUND|V65E_CLIENT_SCOPE/.test(value))return 'El cliente no existe o no pertenece a esta organización.';return 'No fue posible confirmar el cambio.';}
// Administrative receipts are not proof of whole-person erasure.
// Backend may preserve a legal history or require a separate Auth action.
export function adminDeletionOutcome(kind,result={}){
  const outer=result?.response||{};
  const receipt=outer?.response||outer?.result||outer;
  if(kind==='client'){
    return receipt?.authIdentityRetained===true
      ?'Expediente eliminado. La cuenta de acceso sigue pendiente de baja; no se ha completado la supresión integral.'
      :'Expediente eliminado. Confirma por separado la baja de acceso y los datos sujetos a retención.';
  }
  if(kind==='user'){
    return receipt?.authIdentitySoftDeleted===true
      ?'Acceso revocado e identidad Auth desactivada. Pueden conservarse registros sujetos a retención.'
      :'Acceso revocado. La baja de identidad Auth aún no está confirmada.';
  }
  throw new Error('M26_ADMIN_DELETION_OUTCOME_INVALID');
}

export function createAdminController({root,store,service,render=()=>{},getSessionLease=null}={}){
  if(!root?.addEventListener||!store?.getState)throw new Error('M26_ADMIN_CONTROLLER_CONTEXT_REQUIRED');
  const pendingLocks=new Set();
  const submitLabels=new WeakMap();
  let mounted=false;
  let clientEditReturnFocus=null;
  let pendingCreatedClientId='';
  function adminScope(){
    const state=store.getState();
    const actor=String(state.identity?.id||'').trim(),org=String(state.admin?.organization?.id||'').trim();
    const id=/^[0-9a-zA-Z-]{1,54}$/u;
    return state.identity?.role==='admin'&&id.test(actor)&&id.test(org)?'org:'+org+':actor:'+actor:'';
  }
  const clientWizard=createClientCreateWizard({
    root,
    getScopeKey:adminScope,
    getLegacyScopeKey:()=>String(store.getState().admin?.organization?.id||''),
  });
  function restoreCreatedClientFocus(){
    const clientId=String(pendingCreatedClientId||'').trim();
    if(!clientId)return false;
    const rows=Array.from(root?.querySelectorAll?.('[data-admin-client-id]')||[]);
    const row=rows.find((node)=>String(node?.getAttribute?.('data-admin-client-id')||'').trim()===clientId);
    if(!row)return false;
    for(const node of Array.from(root?.querySelectorAll?.('[data-admin-client-created]')||[]))node.removeAttribute?.('data-admin-client-created');
    selectPerson(clientId);
    row.setAttribute?.('data-admin-client-created','true');
    const target=row.querySelector?.('[data-admin-client-edit-open]')||row;
    try{target.focus?.({preventScroll:true});}catch{target.focus?.();}
    try{row.scrollIntoView?.({block:'center'});}catch{row.scrollIntoView?.();}
    pendingCreatedClientId='';
    return true;
  }
  function setFormPending(form,pending){
    if(!form)return;
    const button=form.querySelector?.('button[type="submit"]');
    if(pending){
      form.setAttribute?.('aria-busy','true');
      form.dataset.adminPending='true';
      if(button){
        if(!submitLabels.has(button))submitLabels.set(button,String(button.textContent||'Guardar'));
        button.disabled=true;
        button.textContent='Guardando…';
      }
      return;
    }
    form.removeAttribute?.('aria-busy');
    delete form.dataset.adminPending;
    if(button){
      button.disabled=false;
      const original=submitLabels.get(button);
      if(original)button.textContent=original;
      submitLabels.delete(button);
    }
  }
  function syncPendingUserForms(){
    for(const card of root.querySelectorAll?.('[data-admin-user-card]')||[]){
      const userId=String(card.getAttribute?.('data-user-id')||'').trim();
      const pending=userId&&pendingLocks.has(`user:${userId}`);
      if(pending)card.setAttribute?.('aria-busy','true');
      else card.removeAttribute?.('aria-busy');
      for(const form of card.querySelectorAll?.('[data-admin-form]')||[]){
        setFormPending(form,Boolean(pending));
      }
    }
  }
  async function execute(input,success,{form,lockKey,onSuccess}={}){
    const key=String(lockKey||input?.entityId||input?.type||'operation');
    if(pendingLocks.has(key)){
      toast('Ese registro ya tiene un cambio en curso.');
      return false;
    }
    const scope=adminScope(),lease=typeof getSessionLease==='function'?getSessionLease():null;
    if(!scope||(typeof getSessionLease==='function'&&!lease)){toast('No se pudo confirmar la sesión administrativa. Vuelve a acceder.');return false;}
    const sameScope=()=>mounted&&adminScope()===scope&&(typeof getSessionLease!=='function'||getSessionLease()===lease);
    pendingLocks.add(key);
    setFormPending(form,true);
    syncPendingUserForms();
    const filters=userDirectoryFilterState(root);
    const disclosures=userDirectoryDisclosureState(root);
    const selectedPerson=root.querySelector?.('[data-admin-person-select][aria-pressed="true"]')?.getAttribute('data-admin-person-select');
    const restorePerson=()=>{
      const exists=Array.from(root.querySelectorAll?.('[data-admin-person-select]')||[]).some(node=>node.getAttribute('data-admin-person-select')===selectedPerson);
      if(exists)selectPerson(selectedPerson);
    };
    try{
      const result=await service.execute(input);
      if(!sameScope())return false;
      try{onSuccess?.(result);}catch{}
      const successMessage=typeof success==='function'?success(result):success;
      const initialMessage=result?.refreshPending===true
        ?`${successMessage} Actualizando la vista…`
        :result?.refreshOk===false
          ?`${successMessage} El cambio quedó guardado, pero la vista no pudo actualizarse.`
          :successMessage;
      toast(initialMessage);
      if(result?.refreshPending===true&&result?.whenRefreshed?.then){
        void result.whenRefreshed.then((outcome)=>{
          if(!sameScope())return;
          if(outcome?.ok===true){
            render();
            restoreUserDirectoryDisclosures(root,disclosures);
            restorePerson();
            applyUserDirectoryFilters(root,filters);
            syncPendingUserForms();
            clientWizard.sync();
            restoreCreatedClientFocus();
            return;
          }
          toast('El cambio quedó guardado, pero no fue posible actualizar la vista. Reintenta la conexión para refrescar los datos.');
        });
      }else{
        render();
        restoreUserDirectoryDisclosures(root,disclosures);
        restorePerson();
        applyUserDirectoryFilters(root,filters);
        syncPendingUserForms();
        clientWizard.sync();
        restoreCreatedClientFocus();
      }
      return true;
    }catch(error){
      if(sameScope())toast(adminError(error));
      return false;
    }finally{
      pendingLocks.delete(key);
      if(sameScope()){setFormPending(form,false);syncPendingUserForms();}
    }
  }
  async function onSubmit(event){
    const form=event.target.closest?.('[data-admin-form]');
    if(!form)return false;
    event.preventDefault();
    const kind=form.dataset.adminForm;
    const data=new FormData(form);
    const org=store.getState().admin?.organization?.id;
    const lockKey=adminOperationLockKey(kind,data);
    const run=(input,success,options={})=>execute(input,success,{form,lockKey,...options});
    if(kind==='user-status')return run({type:'ADMIN_USUARIO_CAMBIAR_ESTADO',entityId:text(data,'userId',200),organizationId:org,baseRevision:rev(data),reason:text(data,'reason',500),payload:{userId:text(data,'userId',200),status:text(data,'status',40)}},'Estado actualizado.');
    if(kind==='role-change'){const action=text(data,'action',20);return run({type:action==='revoke'?'ADMIN_ROL_REVOCAR':'ADMIN_ROL_OTORGAR',entityId:text(data,'userId',200),organizationId:org,reason:text(data,'reason',500),payload:{userId:text(data,'userId',200),role:text(data,'role',30)}},action==='revoke'?'Aplicación revocada.':'Aplicación autorizada.');}
    if(kind==='user-delete')return run({type:'ADMIN_USUARIO_ELIMINAR',entityId:text(data,'userId',200),organizationId:org,baseRevision:rev(data),reason:text(data,'reason',500),payload:{userId:text(data,'userId',200),confirmUserId:text(data,'confirmUserId',200),confirmValue:text(data,'confirmValue',254),confirmPhrase:text(data,'confirmPhrase',20),confirmAcknowledged:text(data,'confirmAcknowledged',10)==='yes'}},(result)=>adminDeletionOutcome('user',result));
    if(kind==='coach-availability-save'||kind==='coach-availability-retire'){
      if(!canWriteCoachAvailability(store.getState().admin)){toast('La edición de horarios aún no está disponible. Puedes consultar la capacidad registrada.');return false;}
      const coachUserId=text(data,'coachUserId',200),slotId=text(data,'slotId',200);
      const retiring=kind==='coach-availability-retire';
      const action=retiring?'retire':slotId?'update':'create';
      const weekdayRaw=text(data,'weekday',2),weekday=weekdayRaw===''?null:Number(weekdayRaw);
      const startMinute=coachAvailabilityMinute(text(data,'startTime',5));
      const endMinute=coachAvailabilityMinute(text(data,'endTime',5),{end:true});
      const mode=text(data,'mode',30);
      if(!coachUserId||(retiring&&!slotId)||(!retiring&&(!Number.isInteger(weekday)||weekday<0||weekday>6||startMinute===null||endMinute===null||endMinute<=startMinute||!COACH_AVAILABILITY_MODES.includes(mode)))){
        toast('Revisa el día, la modalidad y las horas del tramo.');return false;
      }
      const payload=retiring?{coachUserId,slotId,action}:{coachUserId,slotId:slotId||null,action,weekday,startMinute,endMinute,mode};
      return run({type:'ADMIN_COACH_DISPONIBILIDAD_GUARDAR',entityId:coachUserId,organizationId:org,baseRevision:rev(data),reason:'Configuración de disponibilidad semanal',payload},retiring?'Tramo desactivado.':'Horario guardado.');
    }
    if(kind==='assignment-create')return run({type:'ADMIN_ASIGNACION_CREAR',entityId:org,organizationId:org,reason:text(data,'reason',500),payload:{coachUserId:text(data,'coachUserId',200),clientId:text(data,'clientId',200),startsAt:text(data,'startsAt',40)}},'Asignación creada.');
    if(kind==='assignment-end')return run({type:'ADMIN_ASIGNACION_FINALIZAR',entityId:text(data,'assignmentId',200),organizationId:org,baseRevision:rev(data),reason:text(data,'reason',500),payload:{assignmentId:text(data,'assignmentId',200)}},'Asignación finalizada.');
    if(kind==='lead-create')return run({type:'ADMIN_LEAD_CREAR',entityId:org,organizationId:org,payload:{name:text(data,'name',200),email:text(data,'email',254),phone:text(data,'phone',80),source:text(data,'source',120),objective:text(data,'objective',1000)}},'Contacto registrado.');
    if(kind==='lead-update'){
      const leadId=text(data,'leadId',200),status=text(data,'status',40),mode=text(data,'nextActionMode',20)||'keep',local=text(data,'nextActionAt',80);
      const records=(store.getState().admin?.collections?.leads||[]).filter(item=>String(item.id)===leadId);
      if(records.length!==1||Number(records[0].revision)!==rev(data)||!Object.hasOwn(LEAD_STATES,status)){
        toast('El contacto o su estado requiere revisión. Actualiza la información antes de guardar.');return false;
      }
      const nextActionAt=mode==='keep'&&local!==''?null:resolveLeadNextAction({mode,current:records[0].nextActionAt,local});
      if(nextActionAt===null){toast('Revisa la opción de seguimiento y la fecha. Elige una hora válida y no ambigua.');return false;}
      return run({type:'ADMIN_LEAD_ACTUALIZAR',entityId:leadId,organizationId:org,baseRevision:rev(data),reason:text(data,'reason',500),payload:{leadId,status,nextActionAt}},'Contacto actualizado.');
    }
    if(kind==='client-profile-update'){
      const weeklyFrequency=text(data,'weeklyFrequency',20);
      return run({
        type:'ADMIN_CLIENTE_ACTUALIZAR_FICHA',
        entityId:text(data,'clientId',200),
        organizationId:org,
        baseRevision:rev(data),
        payload:{
          clientId:text(data,'clientId',200),
          name:text(data,'name',200),
          phone:text(data,'phone',80),
          birthDate:text(data,'birthDate',20),
          sexForNorms:text(data,'sexForNorms',20),
          preferredContactChannel:text(data,'preferredContactChannel',80),
          preferredContactTime:text(data,'preferredContactTime',120),
          modality:text(data,'modality',40),
          weeklyFrequency:Number(weeklyFrequency)||null,
          sessionDurationMinutes:Number(text(data,'sessionDurationMinutes',20))||null,
          initialAssessmentMode:text(data,'initialAssessmentMode',30),
          zone:text(data,'zone',120),
          address:text(data,'address',300),
          preferredSchedule:text(data,'preferredSchedule',240),
          locationType:text(data,'locationType',80),
          accessInstructions:text(data,'accessInstructions',500),
          objective:text(data,'objective',1000),
          secondaryObjectives:text(data,'secondaryObjectives',1000),
          level:text(data,'level',100),
          history:text(data,'history',1500),
          currentTraining:text(data,'currentTraining',1000),
          restrictions:text(data,'restrictions',1000),
          pain:text(data,'pain',1000),
          equipment:text(data,'equipment',1200),
          preferences:text(data,'preferences',1200),
          emergencyContactName:text(data,'emergencyContactName',160),
          emergencyContactRelation:text(data,'emergencyContactRelation',120),
          emergencyContactPhone:text(data,'emergencyContactPhone',80),
        },
      },'Ficha actualizada.',{onSuccess:()=>closeClientEditDialog(root)});
    }

    if(kind==='client-create'){
      if(!clientWizard.validateForSubmit(form))return false;
      const serviceIntent=text(data,'serviceIntent',40)==='iri'?'iri':'training';
      const iriEntry=serviceIntent==='iri';
      const accessMode=text(data,'accessMode',20)==='internal'?'internal':'app';
      const weeklyFrequency=iriEntry?'':text(data,'weeklyFrequency',20);
      const sessionDurationMinutes=iriEntry?null:(Number(text(data,'sessionDurationMinutes',20))||null);
      const frequency=iriEntry?'':(text(data,'frequency',100)||(weeklyFrequency?`${weeklyFrequency} sesiones por semana`:''));
      const profile={
        initialAssessmentMode:iriEntry?'iri':(text(data,'initialAssessmentMode',30)||'iri'),
        birthDate:text(data,'birthDate',20),
        sexForNorms:text(data,'sexForNorms',20),
        email:text(data,'email',254),
        phone:text(data,'phone',80),
        preferredContactChannel:text(data,'preferredContactChannel',80),
        preferredContactTime:text(data,'preferredContactTime',120),
        timezone:'America/Santiago',
        modality:text(data,'modality',40),
        weeklyFrequency:iriEntry?null:(Number(weeklyFrequency)||null),
        sessionDurationMinutes,
        preferredSchedule:text(data,'preferredSchedule',240),
        commune:text(data,'zone',120),
        trainingAddress:text(data,'address',300),
        locationType:text(data,'locationType',80),
        accessInstructions:text(data,'accessInstructions',500),
        primaryObjective:text(data,'objective',1000),
        secondaryObjectives:text(data,'secondaryObjectives',1000),
        experienceLevel:text(data,'level',100),
        trainingHistory:text(data,'history',1500),
        currentTraining:text(data,'currentTraining',1000),
        restrictions:text(data,'restrictions',1000),
        pain:text(data,'pain',1000),
        equipment:text(data,'equipment',1200),
        preferences:text(data,'preferences',1200),
        emergencyContactName:text(data,'emergencyContactName',160),
        emergencyContactRelation:text(data,'emergencyContactRelation',120),
        emergencyContactPhone:text(data,'emergencyContactPhone',80),
      };
      return run({
        type:'ADMIN_CLIENTE_CREAR',
        entityId:org,
        organizationId:org,
        payload:{
          name:text(data,'name',200),
          email:text(data,'email',254),
          phone:text(data,'phone',80),
          birthDate:profile.birthDate,
          sexForNorms:profile.sexForNorms,
          initialAssessmentMode:profile.initialAssessmentMode,
          entryIntent:serviceIntent,
          trainingServiceStatus:iriEntry?'none':'active',
          initialLifecycleStatus:'onboarding',
          accessMode,
          coachUserId:text(data,'coachUserId',200),
          modality:profile.modality,
          weeklyFrequency:profile.weeklyFrequency,
          sessionDurationMinutes:profile.sessionDurationMinutes,
          preferredSchedule:profile.preferredSchedule,
          objective:profile.primaryObjective,
          primaryObjective:profile.primaryObjective,
          secondaryObjectives:profile.secondaryObjectives,
          frequency,
          zone:profile.commune,
          commune:profile.commune,
          address:profile.trainingAddress,
          trainingAddress:profile.trainingAddress,
          locationType:profile.locationType,
          accessInstructions:profile.accessInstructions,
          preferredContactChannel:profile.preferredContactChannel,
          preferredContactTime:profile.preferredContactTime,
          level:profile.experienceLevel,
          history:profile.trainingHistory,
          currentTraining:profile.currentTraining,
          restrictions:profile.restrictions,
          pain:profile.pain,
          equipment:profile.equipment,
          preferences:profile.preferences,
          emergencyContactName:profile.emergencyContactName,
          emergencyContactRelation:profile.emergencyContactRelation,
          emergencyContactPhone:profile.emergencyContactPhone,
          profile,
        },
      },(result)=>creationSuccess(result,{iriEntry,accessMode}),{onSuccess:(result)=>{
        const clientId=createdClientId(result);
        if(clientId)pendingCreatedClientId=clientId;
        clientWizard.clear();
      }});
    }
    if(kind==='client-invite-resend'){
      const clientId=text(data,'clientId',200);
      return run({
        type:'ADMIN_CLIENTE_REENVIAR_INVITACION',
        entityId:clientId,
        organizationId:org,
        payload:{clientId},
      },invitationResendSuccess);
    }
    if(kind==='client-lifecycle')return run({type:'ADMIN_CLIENTE_CAMBIAR_CICLO',entityId:text(data,'clientId',200),organizationId:org,reason:text(data,'reason',500),payload:{clientId:text(data,'clientId',200),status:text(data,'status',40)}},'Ciclo actualizado.');
    if(kind==='client-training-service'){
      const expectedStatus=text(data,'expectedStatus',40);
      return run({type:'ADMIN_CLIENTE_CAMBIAR_SERVICIO',entityId:text(data,'clientId',200),organizationId:org,reason:text(data,'reason',500),payload:{clientId:text(data,'clientId',200),status:text(data,'status',40),...(['none','active','paused','ended'].includes(expectedStatus)?{expectedStatus}:{})}},'Servicio de entrenamiento actualizado.');
    }
    if(kind==='client-delete'){
      const clientId=text(data,'clientId',200);
      const confirmValue=text(data,'confirmValue',254);
      const confirmPhrase=text(data,'confirmPhrase',20).toUpperCase();
      const reason=text(data,'reason',500);
      if(text(data,'confirmAcknowledged',20)!=='yes'||confirmPhrase!=='ELIMINAR'||reason.length<8){toast('Completa la confirmación de eliminación y explica el motivo antes de continuar.');return false;}
      return run({type:'ADMIN_CLIENTE_ELIMINAR',entityId:clientId,organizationId:org,reason,payload:{clientId,confirmClientId:clientId,confirmValue,confirmPhrase}},(result)=>adminDeletionOutcome('client',result));
    }
    if(kind==='task-create')return run({type:'ADMIN_TAREA_CREAR',entityId:org,organizationId:org,payload:{priority:text(data,'priority',30),taskType:text(data,'taskType',80),title:text(data,'title',200),detail:text(data,'detail',2000)}},'Tarea creada.');
    if(kind==='task-resolve')return run({type:'ADMIN_TAREA_RESOLVER',entityId:text(data,'taskId',200),organizationId:org,baseRevision:rev(data),reason:text(data,'reason',500),payload:{taskId:text(data,'taskId',200)}},'Tarea resuelta.');
    if(kind==='template-save'){const key=text(data,'key',80);return run({type:'ADMIN_PLANTILLA_GUARDAR',entityId:key,organizationId:org,payload:{key,name:text(data,'name',160),channel:text(data,'channel',30),subject:text(data,'subject',200),body:text(data,'body',4000)}},'Plantilla guardada.');}
    if(kind==='automation-save'){const key=text(data,'key',80);return run({type:'ADMIN_AUTOMATIZACION_GUARDAR',entityId:key,organizationId:org,payload:{key,name:text(data,'name',160),triggerType:text(data,'triggerType',80),actionType:text(data,'actionType',80),status:text(data,'status',30),configuration:json(data.get('configuration'))}},'Automatización guardada.');}
    if(kind==='settings-save')return run({type:'ADMIN_ORGANIZACION_ACTUALIZAR',entityId:text(data,'organizationId',200)||org,organizationId:org,baseRevision:rev(data),reason:text(data,'reason',500),payload:{name:text(data,'name',200),timezone:text(data,'timezone',100),locale:text(data,'locale',30)}},'Configuración actualizada.');
    return false;
  }
  function onSubmitEvent(event){
    void onSubmit(event).catch((error)=>toast(/ADMIN_CONFIGURATION_JSON_INVALID/.test(String(error?.message||error))?'La configuración JSON no es válida.':'No fue posible procesar la operación administrativa.'));
  }
  function onDirectoryFilter(event){
    if(event.target?.closest?.('[data-admin-person-filter],[data-admin-person-search]')){
      const selected=String(root.querySelector?.('[data-admin-person-filter]')?.value||'all');
      const query=String(root.querySelector?.('[data-admin-person-search]')?.value||'').trim().toLocaleLowerCase();
      const visible=[];
      const buttons=new Map(Array.from(root.querySelectorAll?.('[data-admin-person-select]')||[],node=>[node.getAttribute('data-admin-person-select'),node]));
      for(const row of root.querySelectorAll?.('[data-admin-person-status]')||[]){
        const id=row.getAttribute('data-admin-client-id');
        const button=buttons.get(id);
        const matches=personDirectoryMatchesFilter({personStatus:row.getAttribute('data-admin-person-status'),serviceKind:row.getAttribute('data-service-kind'),trainingServiceStatus:row.getAttribute('data-training-service-status')},selected)&&(!query||String(button?.textContent||'').toLocaleLowerCase().includes(query));
        if(button)button.hidden=!matches;
        if(matches)visible.push(id);
        row.hidden=true;
      }
      const active=Array.from(root.querySelectorAll?.('[data-admin-person-select]')||[]).find(node=>node.getAttribute('aria-pressed')==='true'&&!node.hidden);
      selectPerson(active?.getAttribute('data-admin-person-select')||visible[0]||'');
      const feedback=root.querySelector?.('[data-admin-person-filter-status]');
      if(feedback)feedback.textContent=visible.length?`${visible.length} personas visibles`:'No hay personas con este estado.';
      return;
    }
    if(!event.target?.closest?.('[data-admin-user-search],[data-admin-user-filter]'))return;
    applyUserDirectoryFilters(root);
  }
  function selectPerson(id){
    for(const node of root.querySelectorAll?.('[data-admin-person-select]')||[])node.setAttribute('aria-pressed',String(node.getAttribute('data-admin-person-select')===id));
    for(const node of root.querySelectorAll?.('.m26-crm-record')||[])node.hidden=node.getAttribute('data-admin-client-id')!==id;
    const empty=root.querySelector?.('[data-admin-person-empty]');
    if(empty)empty.hidden=Boolean(id);
  }
  function onClientEditClick(event){
    if(event.target?.closest?.('[data-admin-business-report]')){
      event.preventDefault?.();
      try{const state=store.getState();if(state.identity?.role!=='admin'||state.activeArea!=='admin-analitica')throw Error('M26_BUSINESS_REPORT_FORBIDDEN');
        const vm=createAdminRouteViewModel({}, {identity:state.identity,activeArea:state.activeArea},state);
        openBusinessReport(vm.businessReport);
      }catch(error){toast(String(error?.message)==='M26_BUSINESS_REPORT_POPUP_BLOCKED'?'Permite abrir una ventana para imprimir el informe.':'No fue posible abrir el informe interno con los permisos actuales.');}
      return;
    }
    const person=event.target?.closest?.('[data-admin-person-select]');
    if(person){event.preventDefault();selectPerson(person.getAttribute('data-admin-person-select'));return;}

    const review=event.target?.closest?.('[data-admin-user-review-filter]');
    if(review){
      event.preventDefault?.();
      const select=root.querySelector?.('[data-admin-user-filter="attention"]');
      if(select){
        select.value='integrity';
        // A critical-access shortcut should not be obscured by old searches.
        const search=root.querySelector?.('[data-admin-user-search]');
        const status=root.querySelector?.('[data-admin-user-filter="status"]');
        const role=root.querySelector?.('[data-admin-user-filter="role"]');
        if(search)search.value='';
        if(status)status.value='';
        if(role)role.value='';
        applyUserDirectoryFilters(root);
        select.focus?.({preventScroll:true});
      }
      return;
    }
    const reset=event.target?.closest?.('[data-admin-user-filter-reset]');
    if(reset){
      event.preventDefault?.();
      applyUserDirectoryFilters(root,{query:'',status:'',role:'',attention:''});
      root.querySelector?.('[data-admin-user-search]')?.focus?.({preventScroll:true});
      return;
    }
    const open=event.target?.closest?.('[data-admin-client-edit-open]');
    if(open){
      event.preventDefault();
      clientEditReturnFocus=open;
      if(!openClientEditDialog(root,open.getAttribute('data-admin-client-edit-open')))toast('No fue posible abrir la ficha del cliente.');
      return;
    }
    const close=event.target?.closest?.('[data-admin-client-edit-close]');
    if(!close)return;
    event.preventDefault();
    closeClientEditDialog(root);
    queueMicrotask(()=>clientEditReturnFocus?.isConnected&&clientEditReturnFocus.focus?.({preventScroll:true}));
  }
  function onClientEditCancel(event){
    const dialog=event.target;
    if(!dialog?.matches?.('[data-admin-client-edit-dialog]'))return;
    event.preventDefault();
    closeClientEditDialog(root);
    queueMicrotask(()=>clientEditReturnFocus?.isConnected&&clientEditReturnFocus.focus?.({preventScroll:true}));
  }
  return Object.freeze({
    mount(){
      if(mounted)return;
      mounted=true;
      root.addEventListener('submit',onSubmitEvent);
      root.addEventListener('input',onDirectoryFilter);
      root.addEventListener('change',onDirectoryFilter);
      root.addEventListener('click',onClientEditClick);
      root.addEventListener('cancel',onClientEditCancel,true);
      clientWizard.mount();
      applyUserDirectoryFilters(root);
    },
    destroy(){
      if(!mounted)return;
      mounted=false;
      clientWizard.destroy();
      root.removeEventListener('submit',onSubmitEvent);
      root.removeEventListener('input',onDirectoryFilter);
      root.removeEventListener('change',onDirectoryFilter);
      root.removeEventListener('click',onClientEditClick);
      root.removeEventListener('cancel',onClientEditCancel,true);
    },
  });
}

export const __adminControllerInternals=Object.freeze({
  normalizeUserFilter,
  personDirectoryMatchesFilter,
  adminOperationLockKey,
  userDirectoryFilterState,
  userDirectoryDisclosureState,
  restoreUserDirectoryDisclosures,
  applyUserDirectoryFilters,
  createdClientId,
});
