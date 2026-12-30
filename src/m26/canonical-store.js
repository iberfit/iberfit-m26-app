import { createProductionState, stateFromBootstrap } from './production-state.js';
import { sanitizeOperation } from './command-bus.js';
import {projectCompletedHistoryForClient} from './domain/client-completed-history-merge.js';
import {deriveCoachSelfLaunchJourney} from './onboarding/coach-launch-journey.js';

function clone(value) { return value == null ? value : structuredClone(value); }
function errorText(error){return error?String(error.message||error):null;}
function sameJson(a,b){try{return JSON.stringify(a)===JSON.stringify(b);}catch{return false;}}
function authorizationFailure(error){
  const status=Number(error?.status||0);
  if(status===401||status===403)return true;
  return /(?:M26_(?:SESSION_EXPIRED|REFRESH_IDENTITY_MISMATCH|AUTH_[A-Z0-9_:-]*)|\b401\b|\b403\b)/u.test(errorText(error)||'');
}

export function createCanonicalStore(initial = createProductionState(),{onListenerError=()=>{}}={}) {
  let state = clone(initial);
  const listeners = new Set();
  // A shell repaint is an invalidation signal, not permission to copy or
  // mutate the whole authenticated archive. Legacy full-state subscriptions
  // retain their separate defensive structuredClone contracts unchanged.
  const invalidationListeners = new Set();
  const selectionListeners = new Set();
  let notifiedClientId=String(state.selectedClientId||'');

  // A delayed navigation must not survive A → B → A, including reset to
  // identical claims. Ordinary content refreshes retain the same lease.
  function workspaceScopeKey(){
    return JSON.stringify([state.identity?.id||'',state.identity?.role||'',
      state.identity?.clientId||'',state.selectedClientId||'',state.activeArea||'',
      state.hydration?.status||'',state.admin?.organization?.id||'']);
  }
  let workspaceScope=workspaceScopeKey();
  let workspaceRevision=0;

  function emit() {
    const nextScope=workspaceScopeKey();
    if(nextScope!==workspaceScope){workspaceScope=nextScope;workspaceRevision++;}
    const selectedClientId=String(state.selectedClientId||'');
    if(selectedClientId!==notifiedClientId){
      notifiedClientId=selectedClientId;
      for(const listener of [...selectionListeners]){
        try{listener(selectedClientId);}catch(error){try{onListenerError(error);}catch{}}
      }
    }
    for(const listener of [...invalidationListeners]){
      try{listener();}catch(error){try{onListenerError(error);}catch{}}
    }
    for(const listener of [...listeners]){
      try{listener(getState());}catch(error){try{onListenerError(error);}catch{}}
    }
  }

  function getState() {
    return clone(state);
  }

  // Keep each service's existing defensive copy, without cloning unrelated
  // training, health and historic collections on every interaction.
  function getCommunicationSnapshot(){return clone(state.communication);}
  function getAdminSnapshot(){return clone(state.admin);}

  // Rendering is not an authorization boundary. The normal getState() API
  // still defensively clones on every call. Coach's verified U38 archive
  // needs a distinct isolated snapshot for presentation: copying tens of MB
  // on EVERY route click can stall the real main thread before first paint.
  // Freeze a cloned collection once per owner/role/collection identity, then
  // share only that defensive, immutable copy between Coach shell renders.
  // Client/Admin and all command/authorization consumers remain unchanged.
  let renderCollectionsReady=false;
  let renderCollectionsSource=null;
  let renderCollectionsOwnerScope='';
  let renderCollectionsFrozen=null;

  function freezeRenderCollections(value,seen=new WeakSet()){
    if(value===null||typeof value!=='object'||seen.has(value))return value;
    seen.add(value);
    // A canonical JSON collection should not contain typed binary views.
    // Preserve compatibility with historical structuredClone semantics.
    if(ArrayBuffer.isView(value))return value;
    for(const entry of Object.values(value))freezeRenderCollections(entry,seen);
    return Object.freeze(value);
  }

  function getRenderSnapshot(){
    if(String(state.identity?.role||'')!=='coach')return getState();
    const ownerScope=[
      String(state.identity?.id||''),
      String(state.identity?.role||''),
      String(state.identity?.clientId||''),
    ].join('|');
    const collections=state.collections||{};
    if(!renderCollectionsReady
      ||renderCollectionsSource!==collections
      ||renderCollectionsOwnerScope!==ownerScope){
      renderCollectionsFrozen=freezeRenderCollections(clone(collections));
      renderCollectionsSource=collections;
      renderCollectionsOwnerScope=ownerScope;
      renderCollectionsReady=true;
    }
    // Only lightweight routing/identity/operation fields are recloned after
    // an ordinary navigation. The frozen collection is a separate clone,
    // never a reference to canonical mutable store data.
    const {collections:discardedCollections,...outer}=state;
    return Object.freeze({...clone(outer),collections:renderCollectionsFrozen});
  }

  // Read-only, constant-size navigation evidence. The authenticated Coach
  // archive can contain thousands of events: copying it merely to read the
  // current route must never block physical input or QA route polling.
  // The full getState() contract and authorization checks remain unchanged.
  function getNavigationSnapshot() {
    return Object.freeze({
      activeArea:String(state.activeArea||''),
      identity:Object.freeze({
        id:String(state.identity?.id||''),
        role:String(state.identity?.role||''),
      }),
    });
  }

  // Stable authenticated identity claims for the live session controller.
  // Never clone the Coach's complete execution archive during shell events.
  // This immutable projection is not an authorization decision: backend/RLS
  // and the canonical session owner/ACK checks remain the security boundary.
  function getSessionActorSnapshot(){
    const identity=state.identity;
    return Object.freeze({identity:identity?Object.freeze({
      id:String(identity.id||''),
      role:String(identity.role||''),
      clientId:String(identity.clientId||'')||null,
    }):null});
  }

  // The demand controller only compares the current owner, hydration and
  // last ACK. Never clone the completed training archive for this decision.
  // Exact defensive ACK copy preserves the existing freshness fingerprint.
  function getHistoryConcurrencySnapshot(){
    return Object.freeze({remoteRevisions:clone(state.remoteRevisions||{}),lastAck:clone(state.lastAck??null)});
  }

  function getClientHistoryDemandSnapshot(){
    return Object.freeze({
      ...getSessionActorSnapshot(),
      activeArea:state.activeArea||'',
      hydration:Object.freeze({
        status:state.hydration?.status,
        confirmedAt:state.hydration?.confirmedAt,
      }),
      lastAck:clone(state.lastAck??null),
    });
  }

  // Navigation intents need only the current actor and selected workspace.
  // Return primitive fields and a defensive actor projection, not history.
  function getWorkspaceScopeSnapshot(){
    return Object.freeze({
      ...getSessionActorSnapshot(),
      workspaceRevision,
      selectedClientId:state.selectedClientId||null,
      activeArea:state.activeArea||'',
    });
  }

  // IRI context resolution needs the verified actor, selected assessment,
  // authorized directory and IRI records only. Never read training history,
  // wearables, or execution details to locate a private assessment panel.
  function getIriAssessmentSnapshot(){
    return {identity:clone(state.identity),selectedClientId:state.selectedClientId||null,
      selectedIriAssessmentId:state.selectedIriAssessmentId||null,
      collections:{clients:clone(state.collections?.clients||[]),
        iriAssessments:clone(state.collections?.iriAssessments||[])}};
  }

  // Dated training requires only an actor and, for Coach, the selected
  // client's planning records. Do not clone completed executions, events,
  // health records or other clients merely to mount the date controls.
  function getDatedTrainingSnapshot(){
    const {identity}=getSessionActorSnapshot();
    const selectedClientId=state.selectedClientId||null;
    const collections={clients:[],sessions:[],trainingCycles:[],appointments:[]};
    const normalize=value=>String(value||'').trim().toLowerCase();
    const selected=normalize(selectedClientId);
    if(identity?.role==='coach'&&selected){
      const visible=(state.collections?.clients||[]).some(row=>normalize(row.id)===selected);
      if(visible){
        collections.clients=[{id:selected}];
        const belongs=row=>{
          const body=row?.body&&typeof row.body==='object'&&!Array.isArray(row.body)?row.body:{};
          for(const key of ['clientId','client_id']){
            const value=row?.[key]??body[key];
            if(value!==undefined&&value!==null&&value!=='')return normalize(value)===selected;
          }
          return false;
        };
        for(const key of ['sessions','trainingCycles','appointments'])
          collections[key]=clone((state.collections?.[key]||[]).filter(belongs));
      }
    }
    return {identity,selectedClientId,collections};
  }

  // A local conflict review needs only the current role, visible client and
  // exact session. Preserve duplicate matching IDs so freshness checks fail
  // closed; never clone the complete execution/history collection.
  function getSessionReviewScopeSnapshot(clientId,sessionId){
    const {identity}=getSessionActorSnapshot();
    const target=String(sessionId||'');
    const sessionKey=row=>['id','entityId','entity_id'].map(key=>row?.[key]??row?.body?.[key]).find(value=>value!==null&&value!==undefined&&value!=='');
    return {identity,selectedClientId:state.selectedClientId||null,
      applicationAccess:clone(state.applicationAccess||{}),
      collections:{clients:(state.collections?.clients||[]).filter(row=>row.id===clientId).map(row=>({id:row.id})),
        sessions:clone((state.collections?.sessions||[]).filter(row=>String(sessionKey(row)||'').trim()===target))}};
  }

  // Onboarding needs verified role/app-choice only. Never clone multi-MB
  // Client/Coach histories to inspect these bounded access claims.
  function getOnboardingAccessSnapshot(){
    return Object.freeze({
      identity:Object.freeze({role:String(state.identity?.role||'')}),
      applicationAccess:clone(state.applicationAccess||{}),
    });
  }

  // Only a fully derived, frozen and owner-scope-filtered Coach milestone
  // projection leaves this store. The raw state/history never does.
  function getCoachLaunchJourney(){
    return deriveCoachSelfLaunchJourney({state,identity:state.identity});
  }

  // Route authorization needs only the verified identity, hydration lease,
  // selected owner, visible client/service scope and Admin media flag.
  // Keep the full getState() snapshot API for all other consumers; do not
  // clone the Coach's 38-page U38 history on each physical route click.
  function getRouteAuthorizationSnapshot() {
    return {
      activeArea:String(state.activeArea||''),
      workspaceRevision,
      identity:state.identity?Object.freeze({
        id:String(state.identity.id||''),
        role:String(state.identity.role||''),
        clientId:state.identity.clientId||null,
      }):null,
      hydration:Object.freeze({status:String(state.hydration?.status||'')}),
      selectedClientId:state.selectedClientId||null,
      operationAttentionCount:(state.conflicts?.length||0)+(state.rejectedOperations?.length||0),
      collections:Object.freeze({clients:clone(state.collections?.clients||[])}),
      admin:Object.freeze({
        available:state.admin?.available===true,
        organization:Object.freeze({settings:Object.freeze({
          admin_media_review_enabled:state.admin?.organization?.settings?.admin_media_review_enabled===true,
        })}),
      }),
    };
  }

  // Internal shell use: the state change and subscribed render are identical
  // to navigate(), but the unused return value must not clone the whole
  // authenticated archive a second time.
  function navigateFast(activeArea) {
    const next=String(activeArea||'hoy');
    if(state.activeArea===next)return false;
    state={...state,activeArea:next};
    emit();
    return true;
  }

  // Fast callers discard the returned snapshot; preserve the public contract
  // and all notifications while avoiding a second Coach archive clone.
  function commitHydrationStatus(status,error,returnSnapshot){
    const nextError=errorText(error),current=state.hydration||{};
    const verified=Boolean(state.identity)&&current.status==='ready';
    const keep=verified&&(status==='loading'||(status==='error'&&!authorizationFailure(error)));
    const nextStatus=keep?'ready':status;
    const refreshing=verified&&status==='loading';
    const visibleError=status==='loading'?null:nextError;
    if(current.status===nextStatus&&current.error===visibleError&&Boolean(current.refreshing)===refreshing)
      return returnSnapshot?getState():false;
    state={...state,hydration:{...current,status:nextStatus,error:visibleError,refreshing}};
    emit();
    return returnSnapshot?getState():true;
  }
  function setHydration(status,error=null){return commitHydrationStatus(status,error,true);}
  function setHydrationFast(status,error=null){return commitHydrationStatus(status,error,false);}

  function commitHydrate(snapshot,returnSnapshot){
    const next=stateFromBootstrap(snapshot,state);
    const initialHydration=!state?.identity||state?.hydration?.status!=='ready';
    if(!initialHydration&&sameJson(next,state))return returnSnapshot?getState():false;
    state=next;
    emit();
    return returnSnapshot?getState():true;
  }
  function hydrate(snapshot){return commitHydrate(snapshot,true);}
  function hydrateFast(snapshot){return commitHydrate(snapshot,false);}

  // Stage a complete, server-owner-verified archive atomically. No partially
  // received page may update the Client UI or overwrite an active draft/ACK.
  function incorporateClientCompletedHistory({ownerId,clientId,confirmedAt,lastAck,sections}={}){
    const projected=projectCompletedHistoryForClient({
      state,ownerId,clientId,confirmedAt,lastAck,sections,
    });
    if(sameJson(state.collections.sessions,projected.sessions)
       &&sameJson(state.collections.sessionExecutions,projected.sessionExecutions))
      return getState();
    state={...state,collections:{...state.collections,...projected}};
    emit();return getState();
  }

  function reset(next=createProductionState()) {
    state=clone(next);
    workspaceRevision++;
    emit();
    return getState();
  }

  // Same validation and notification order for both APIs. The fast path
  // avoids a full defensive archive copy when the caller needs no snapshot.
  function assertVisibleClientSelection(clientId) {
    const exists = state.collections.clients.some((client) => client.id === clientId);
    if (!exists) throw new Error('M26_CLIENT_NOT_VISIBLE');
    const role=String(state.identity?.role||'').toLowerCase();
    if(['client','cliente'].includes(role)&&clientId!==state.identity?.clientId)throw new Error('M26_CLIENT_SCOPE_FORBIDDEN');
  }
  function commitClientSelection(clientId,returnSnapshot) {
    assertVisibleClientSelection(clientId);
    if(state.selectedClientId===clientId)return returnSnapshot?getState():false;
    state = { ...state, selectedClientId: clientId };
    emit();return returnSnapshot?getState():true;
  }
  function selectClient(clientId){return commitClientSelection(clientId,true);}
  function selectClientFast(clientId){return commitClientSelection(clientId,false);}

  // A single authorized shell intent must not publish an intermediate workspace.
  function selectClientAndNavigateFast(clientId,activeArea){
    assertVisibleClientSelection(clientId);
    const next=String(activeArea||'hoy');
    if(state.selectedClientId===clientId&&state.activeArea===next)return false;
    state={...state,selectedClientId:clientId,activeArea:next};
    emit();
    return true;
  }

  function selectIriAssessment(assessmentId) {
    const id=String(assessmentId||'').trim();
    const role=String(state.identity?.role||'').toLowerCase();
    const clientId=['client','cliente'].includes(role)?state.identity?.clientId:state.selectedClientId;
    const record=(state.collections.iriAssessments||[]).find((item)=>{
      const body=item?.body&&typeof item.body==='object'?item.body:item;
      const recordId=String(item?.id||body?.id||'');
      const recordClientId=String(item?.clientId||item?.client_id||body?.clientId||body?.client_id||'');
      return recordId===id&&recordClientId===String(clientId||'');
    });
    if(!record)throw new Error('M26_IRI_ASSESSMENT_NOT_VISIBLE');
    if(state.selectedIriAssessmentId===id)return getState();
    state={...state,selectedIriAssessmentId:id};emit();return getState();
  }

  function navigate(activeArea) {
    const next=String(activeArea || 'hoy');if(state.activeArea===next)return getState();
    state = { ...state, activeArea: next };
    emit();return getState();
  }

  function projectOperations(records = []) {
    const sanitized = records.map(sanitizeOperation);
    const next={pendingOperations:sanitized.filter((item) => item.status === 'pending'),conflicts:sanitized.filter((item) => item.status === 'conflict'),rejectedOperations:sanitized.filter((item) => item.status === 'rejected')};
    if(sameJson(state.pendingOperations,next.pendingOperations)&&sameJson(state.conflicts,next.conflicts)&&sameJson(state.rejectedOperations,next.rejectedOperations))return getState();
    state = {...state,...next};emit();return getState();
  }

  function acknowledge(response) {
    const next=clone(response);if(sameJson(state.lastAck,next))return getState();
    state = { ...state, lastAck: next };
    emit();return getState();
  }

  function subscribe(listener) {
    if(typeof listener!=='function')throw new TypeError('listener must be a function');
    listeners.add(listener);
    return ()=>listeners.delete(listener);
  }

  function subscribeInvalidation(listener){
    if(typeof listener!=='function')throw new TypeError('listener must be a function');
    invalidationListeners.add(listener);
    return ()=>invalidationListeners.delete(listener);
  }

  function subscribeSelection(listener){
    if(typeof listener!=='function')throw new TypeError('listener must be a function');
    selectionListeners.add(listener);
    return ()=>selectionListeners.delete(listener);
  }

  return Object.freeze({ setHydrationFast, hydrateFast, getState, getCommunicationSnapshot, getAdminSnapshot, getRenderSnapshot, getNavigationSnapshot, getSessionActorSnapshot, getClientHistoryDemandSnapshot, getHistoryConcurrencySnapshot, getWorkspaceScopeSnapshot, getIriAssessmentSnapshot, getDatedTrainingSnapshot, getSessionReviewScopeSnapshot, getRouteAuthorizationSnapshot, setHydration, hydrate, incorporateClientCompletedHistory, reset, selectClient, selectClientFast, selectClientAndNavigateFast, selectIriAssessment, navigate, navigateFast, projectOperations, acknowledge, subscribe, subscribeInvalidation, subscribeSelection, getOnboardingAccessSnapshot, getCoachLaunchJourney });
}
