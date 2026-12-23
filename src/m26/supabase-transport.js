import {ordinaryTransitionEvidenceContract,verifyOrdinaryTransitionEvidence} from './workflows/ordinary-transition-evidence.js';
import {verifyStagedOrdinaryPreparationReceipt} from './workflows/ordinary-preparation-command.js';
import {ordinaryPreparationScope,ordinaryPreparationEnvelope} from './workflows/ordinary-preparation-reader.js';
import {createPrivilegedHistoryAssembler,__u36HistoryInternals} from './domain/privileged-history-assembler.js';
import {verifyAppleExerciseStatus,appleExerciseConsentParams,verifyAppleExerciseConsentReceipt,appleExerciseImportParams,verifyAppleExerciseImportReceipt} from './wearables/v53-apple-authorization-contract.js';
import {CONNECTED360_PRODUCTION_WORKOUT_BATCH_LIMIT} from './wearables/measurement-capability-contract.js';
import {connected360AndroidCoachActivityPage,connected360AppleCoachActivityPage,connected360AppleOwnerTrends,connected360AppleOwnerTrendParams,connected360AppleActivityPage,connected360ActivityPage,connected360ActivityPageParams} from './wearables/v46-production-summary.js';
import {verifyConnected360AndroidCoachDetailRecipients,verifyConnected360AndroidCoachDetailConsentReceipt,verifyConnected360AppleCoachDetailRecipients,verifyConnected360AppleCoachDetailConsentReceipt,connected360CoachActivityParams,connected360CoachConsentParams,connected360CoachConsentStatusParams,verifyConnected360CoachExerciseDays,verifyConnected360CoachConsentStatus,verifyConnected360CoachConsentReceipt,verifyConnected360CoachRecipients,verifyConnected360AppleCoachExerciseDays,verifyConnected360AppleCoachRecipients,verifyConnected360AppleCoachConsentReceipt,verifyConnected360AppleCoachTrendRecipients,verifyConnected360AppleCoachTrendConsentReceipt,verifyConnected360AppleCoachTrends} from './wearables/v49-coach-activity-contract.js';
import {verifyConnected360DocumentInbox,verifyConnected360DocumentReview,verifyConnected360DocumentDecisionReceipt,verifyConnected360DocumentCoachReceipt,verifyConnected360DocumentTransitionReceipt} from './wearables/document-consent-contract.js';
import {verifyInvitationReceipt} from './workflows/coach-invitation-outcome.js';
import {createQaInFlightReadGate} from './domain/qa-inflight-read-gate.js';
import {compactQaCanonicalExecutionSummaries} from './domain/qa-canonical-summary-transport.js';
import {professionalFollowupParams,verifyProfessionalFollowupReceipt,professionalFollowupPageParams,verifyProfessionalFollowupPage,professionalFollowupVoidParams,verifyProfessionalFollowupVoidReceipt,professionalFollowupRecentParams,verifyProfessionalFollowupRecent,professionalFollowupDetailParams,verifyProfessionalFollowupDetail,professionalPublicationWriteParams,professionalPublicationReadParams,verifyProfessionalPublicationReceipt,verifyProfessionalPublicationRead,professionalPublicationFindParams,verifyProfessionalPublicationFind,professionalPublicationListParams,verifyProfessionalPublicationList,professionalPublicationWithdrawParams,verifyProfessionalPublicationWithdrawal,professionalPublicationOperationParams,verifyProfessionalPublicationRecovery,professionalReportProofParams,verifyProfessionalReportEvidence} from './domain/professional-followup.js';
const DEFAULT_TIMEOUT_MS = 12_000;
const EXACT_REMOTE_HOSTS = new Set(['app.iberfit.cl', 'coach.iberfit.cl', 'm26-canary.iberfit.cl']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
export const M26_PRODUCTION_PROJECT_REF='pjhmrhejsoofmouedavw';
export const M26_QA_PROJECT_REF='gjztkdwfmunnzhtvxrsu';
export const M26_PRODUCTION_SUPABASE_ORIGIN=`https://${M26_PRODUCTION_PROJECT_REF}.supabase.co`;
export const M26_QA_SUPABASE_ORIGIN=`https://${M26_QA_PROJECT_REF}.supabase.co`;
// PostgREST can briefly see a just-issued, valid GoTrue JWT as issued in the
// future when Auth and PostgREST clocks differ. This is not proof of revocation.
// Never classify arbitrary 401s or other JWT signature/expiry failures as skew.
// Canonical bootstrap is read-only. Only SQLSTATE 57014 from the authenticated
// statement timeout gets one bounded retry. A separately verified future-iat
// PGRST303 has its own bounded read recovery, never for other 401s or writes.
export function isBootstrapStatementTimeout(error){
  return Number(error?.status||0)===500
    &&String(error?.body?.code||'').trim()==='57014'
    &&/canceling statement due to statement timeout/iu.test(String(error?.body?.message||''));
}

// Read-only assurance can be retried once after an actual network outage.
// Authorization denial, malformed responses, JWT failures and SQL errors are
// never treated as transport glitches.
export function isTransientReadOnlyAssuranceTransportFailure(error){
  const status=Number(error?.status||0);
  if(status!==0)return [502,503,504].includes(status);
  const message=String(error?.message||'');
  return message==='M26_TIMEOUT'
    || (error?.name==='TypeError'&&/Failed to fetch|Load failed|NetworkError|network request failed/iu.test(message));
}

export function isFutureIssuedJwtClockSkew(error){
  return Number(error?.status||0)===401
    &&String(error?.body?.code||'').trim().toUpperCase()==='PGRST303'
    &&/JWT issued at future/i.test(String(error?.body?.message||error?.message||''));
}

// Backwards-compatible aliases: unqualified canonical continues to mean production.
export const M26_CANONICAL_PROJECT_REF=M26_PRODUCTION_PROJECT_REF;
export const M26_CANONICAL_SUPABASE_ORIGIN=M26_PRODUCTION_SUPABASE_ORIGIN;
const PROJECT_REF_PATTERN=/^[a-z0-9]{20}$/;
const SAFE_ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const MAX_TOKEN_CHARS=16_384;
const MAX_REFRESH_TOKEN_CHARS=16_384;
const MAX_AUTH_EMAIL_CHARS=254;
const QA_AUTHORIZED_EMAILS=new Set(['iberfit.cl@gmail.com']);
const QA_RC_EMAIL_PATTERN=/^qa\.rc\d+(?:-\d+)?(?:\.[a-z0-9][a-z0-9-]{0,63})+@iberfit\.cl$/u;
function isQaAuthorizedEmail(email){const normalized=String(email||'').trim().toLowerCase();const legacyAlias=normalized.startsWith('iberfit.cl+qa.')&&normalized.endsWith('@gmail.com');return QA_RC_EMAIL_PATTERN.test(normalized)||legacyAlias||QA_AUTHORIZED_EMAILS.has(normalized);}
const MAX_RESPONSE_BYTES=20_000_000;
const OCCURRENCE_STAGED_RPC='iberfit_occurrence_api_u60_v1';
const OCCURRENCE_PRIVATE_READ_RPC='iberfit_occurrence_detail_v1';
const ORDINARY_PREPARATION_READ_RPC='iberfit_execution_preparation_read_v1';
const ORDINARY_START_ADMISSION_RPC='iberfit_ordinary_start_admission_v1';
const ORDINARY_RECEIPT_LOOKUP_RPC='iberfit_ordinary_preparation_receipt_lookup_v1';
const ORDINARY_CLOSURE_PROOF_RPC='iberfit_ordinary_closure_proof_v1';
const OCCURRENCE_PREPARATION_READ_RPC='iberfit_occurrence_preparation_read_v1';
const OCCURRENCE_ACTIONS=Object.freeze({
  OCURRENCIAS_CREAR_LOTE:'CREAR_LOTE',
  OCURRENCIA_CONFIRMAR:'TRANSICION',
  OCURRENCIA_INICIAR:'TRANSICION',
  OCURRENCIA_GUARDAR_PROGRESO:'TRANSICION',
  OCURRENCIA_PAUSAR:'TRANSICION',
  OCURRENCIA_REANUDAR:'TRANSICION',
  OCURRENCIA_COMPLETAR:'TRANSICION',
  OCURRENCIA_CANCELAR:'CAMBIO',
  OCURRENCIA_REPROGRAMAR:'CAMBIO',
});
const CANONICAL_RPC=Object.freeze({
  bootstrap:'iberfit_bootstrap_v26',
  preflight:'iberfit_command_preflight_v26',
  execute:'iberfit_execute_command_v26',
});
const RC65C_AUTH_ASSURANCE_RPC='iberfit_privileged_assurance_context_v65d';
const RC65C_WEBAUTHN_FUNCTION='/functions/v1/iberfit-webauthn-v1';
const RC65_EMAIL_ASSURANCE_FUNCTION='/functions/v1/iberfit-email-assurance-v1';
const RC65C_WEBAUTHN_REGISTRATION_FACTOR_ID='65000000-0000-4000-8000-000000000001';
const RC65C_WEBAUTHN_AUTHENTICATION_FACTOR_ID='65000000-0000-4000-8000-000000000002';
const CLIENT_ONBOARDING_RPC=Object.freeze({
  legacy:'iberfit_create_client_draft',
  preflight:'iberfit_client_onboarding_preflight_v12',
  create:'iberfit_create_client_draft_v12',
});
const CUSTOM_EXERCISE_RPC='iberfit_create_custom_exercise_v1';
const RC43_RPC=Object.freeze({
  health:'m26_backend_health_v43',
  bootstrap:'m26_backend_bootstrap_v43',
  recordMeasurement:'m26_record_measurement_v43',
  saveTrainingSession:'m26_save_training_session_v43',
  sendMessage:'m26_send_message_v43',
});
const RC431_RPC=Object.freeze({
  health:'m26_backend_health_v431',
  getDraft:'m26_draft_get_v431',
  upsertDraft:'m26_draft_upsert_v431',
  deleteDraft:'m26_draft_delete_v431',
});
const COACH_TEMPLATE_RPC=Object.freeze({
  get:'iberfit_coach_template_workspace_get_v1',
  upsert:'iberfit_coach_template_workspace_upsert_v1',
});
const COACH_TEMPLATE_SCHEMA_VERSION='iberfit.session-template.v1';
const COACH_TEMPLATE_MAX_BYTES=900_000;
const IRI_DRAFT_RPC=Object.freeze({
  get:'m26_iri_draft_get_v1',
  upsert:'m26_iri_draft_upsert_v1',
  delete:'m26_iri_draft_delete_v1',
});
const RC44_RPC=Object.freeze({
  health:'m26_wearable_health_v44',
  bootstrap:'m26_wearable_bootstrap_v44',
  importSummaries:'m26_wearable_import_v44',
  upsertConnection:'m26_wearable_connection_upsert_v44',
  revokeConnection:'m26_wearable_revoke_v44',
  deleteAll:'m26_wearable_delete_all_v44',
});
const CONNECTED360_RPC=Object.freeze({
  authorizationStatus:'m26_wearable_authorization_status_v2',
  reauthorize:'m26_wearable_reauthorize_v2',
  importAuthorized:'m26_wearable_import_authorized_v2',
  validateQaPreview:'m26_wearable_v45_validate_native_preview_qa_v1',
  importQaV45:'m26_wearable_v45_import_explicit_qa_v1',
  importQaV46:'m26_wearable_v46_import_explicit_qa_v1',
  extendQaV46:'m26_wearable_v46_extend_scopes_explicit_qa_v1',
  prodCapabilities:'m26_wearable_v46_capabilities_prod_v1',
  prodAuthorizeV46:'m26_wearable_v46_authorize_prod_v1',
  prodAuthorize:'m26_wearable_v47_authorize_prod_v1',
  prodImport:'m26_wearable_v46_import_prod_v1',
  prodSummary:'m26_wearable_v46_my_summary_prod_v1',
  prodActivityPage:'m26_wearable_v48_my_activity_page_prod_v1',
  prodCoachDays:'m26_wearable_v49_coach_exercise_days_v1',
  prodCoachRecipients:'m26_wearable_v49_my_coach_recipients_v1',
  prodCoachConsentStatus:'m26_wearable_v49_my_coach_consent_status_v1',
  prodCoachConsentSet:'m26_wearable_v49_set_coach_consent_v1',
  prodDailyImport:'m26_wearable_v47_import_daily_prod_v1',
  prodDailySummary:'m26_wearable_v47_my_daily_prod_v1',
});
const RC59_TELEMETRY_RPC=Object.freeze({
  importBatch:'m26_telemetry_import_v59',
});
const TELEMETRY_REMOTE_SCHEMA_VERSION='iberfit.telemetry.remote.v1';
const TELEMETRY_EVENT_SCHEMA_VERSION='iberfit.telemetry.v1';
const TELEMETRY_BATCH_MAX_EVENTS=100;
const TELEMETRY_BATCH_MAX_BYTES=192_000;
const TELEMETRY_SAFE_ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const UUID_PATTERN=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// U80: narrow a real, server-authorized QA Coach core to the one client
// explicitly requested. The full client roster is restored to the readback
// only AFTER every history page passes the existing owner/revision checks.
export function scopeQaCoachHistoryCore(core,clientId=null){
  if(core?.environment!=='QA'||core?.user?.role!=='coach'
     ||!Array.isArray(core?.data?.clients))
    throw new Error('U80_COACH_HISTORY_CORE_INVALID');
  if(clientId===null)return core;
  const id=String(clientId||'').trim();
  if(!UUID_PATTERN.test(id))throw new Error('U80_COACH_HISTORY_CLIENT_INVALID');
  const clients=core.data.clients.filter(client=>String(client?.id||'')===id);
  if(clients.length!==1)throw new Error('U80_COACH_HISTORY_SCOPE_FORBIDDEN');
  return {...core,data:{...core.data,clients}};
}


// EX93D wire contract only. The server owns authorization and hash checks.
// A successful receipt lookup is never an instruction to resend or delete.
const ordinaryLookupKinds=new Set(['SESION_INICIAR','EJECUCION_GUARDAR_PROGRESO','EJECUCION_COMPLETAR','EJECUCION_PAUSAR','EJECUCION_REANUDAR','EJECUCION_CANCELAR']);
const ordinaryLookupId=x=>typeof x==='string'&&UUID_PATTERN.test(x)&&x===x.toLowerCase();
const ordinaryLookupObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const ordinaryLookupFail=()=>{throw Error('M26_ORDINARY_RECONCILIATION_INVALID');};
const ordinaryClosureTrueFields=['submittedResultsVerified','submittedSkippedSetsVerified','submittedEventsVerified','submittedFeedbackVerified','preparationReadValidated','terminalStateVerified','closureSideEffectsVerified'];
const ordinaryClosureOptionalFields=['submittedPreparationVerified','submittedClockFieldsVerified'];
// Refuse non-JSON shapes before serialization, including toJSON, getters,
// sparse arrays and custom prototypes. Bound depth/work before stringify.
function validateOrdinaryLookupJson(root){
 const ancestors=new Set();let nodes=0,characters=0;
 function visit(value,depth){
  if(++nodes>40000||depth>64)ordinaryLookupFail();
  if(value===null||typeof value==='boolean')return;
  if(typeof value==='string'){characters+=value.length;if(characters>240000)ordinaryLookupFail();return;}
  if(typeof value==='number'&&Number.isFinite(value)&&!Object.is(value,-0))return;
  if(typeof value!=='object'||ancestors.has(value))ordinaryLookupFail();
  const array=Array.isArray(value),proto=Object.getPrototypeOf(value);
  if(array?proto!==Array.prototype:(proto!==Object.prototype&&proto!==null))ordinaryLookupFail();
  const names=Reflect.ownKeys(value);
  if(array&&(value.length>40000||names.length!==value.length+1))ordinaryLookupFail();
  ancestors.add(value);
  for(const name of names){
   if(array&&name==='length')continue;
   if(typeof name!=='string'||(array&&(!/^(?:0|[1-9][0-9]*)$/u.test(name)||Number(name)>=value.length))||
    /^(?:toJSON|__proto__|constructor|prototype|token|access[_-]?token|refresh[_-]?token|password|authorization|jwt|recovery[_-]?phrase|api[_-]?key)$/iu.test(name))ordinaryLookupFail();
   characters+=name.length;if(characters>240000)ordinaryLookupFail();
   const descriptor=Object.getOwnPropertyDescriptor(value,name);
   if(!descriptor?.enumerable||!Object.hasOwn(descriptor,'value'))ordinaryLookupFail();
   visit(descriptor.value,depth+1);
  }
  ancestors.delete(value);
 }
 visit(root,0);
}
function ordinaryLookupInput(input,closure){
 validateOrdinaryLookupJson(input);
 if(!ordinaryLookupObject(input)||Object.keys(input).length!==3||!['sessionId','actorUserId','command'].every(k=>Object.hasOwn(input,k)))ordinaryLookupFail();
 const {sessionId,actorUserId,command}=input;
 if(!ordinaryLookupId(sessionId)||!ordinaryLookupId(actorUserId)||!ordinaryLookupObject(command))ordinaryLookupFail();
 // Capture JSON exactly once, rejecting lossy conversions and credential
 // fields rather than silently rewriting the original pending operation.
 let encoded;
 try{
  validateOrdinaryLookupJson(command);
  encoded=JSON.stringify(command,(k,v)=>{
   if(/^(?:token|access[_-]?token|refresh[_-]?token|password|authorization|jwt|recovery[_-]?phrase|api[_-]?key)$/iu.test(k)
    ||v===undefined||typeof v==='function'||typeof v==='symbol'||(typeof v==='number'&&(!Number.isFinite(v)||Object.is(v,-0))))ordinaryLookupFail();
   return v;
  });
 }catch{ordinaryLookupFail();}
 if(typeof encoded!=='string'||typeof TextEncoder!=='function'||new TextEncoder().encode(encoded).byteLength>240000)ordinaryLookupFail();
 const c=JSON.parse(encoded);
 if(!ordinaryLookupKinds.has(c.type)||!['operationId','entityId','clientId'].every(k=>ordinaryLookupId(c[k]))||
  !Number.isSafeInteger(c.baseRevision)||c.baseRevision<1||c.baseRevision===Number.MAX_SAFE_INTEGER||!ordinaryLookupObject(c.payload))ordinaryLookupFail();
 const start=c.type==='SESION_INICIAR';
 const snapshot=c.type==='EJECUCION_GUARDAR_PROGRESO'?c.payload.progressSnapshot:c.payload.patch;
 if(start?(c.entityType!=='session'||c.entityId!==sessionId||!ordinaryLookupId(c.payload.executionId)||c.payload.preparationWriteVersion!==1):
   (c.entityType!=='session_execution'||!ordinaryLookupObject(snapshot)||snapshot.id!==c.entityId||snapshot.sessionId!==sessionId||
     snapshot.clientId!==c.clientId||snapshot.occurrenceId!=null||snapshot.revision!==c.baseRevision))ordinaryLookupFail();
 if(closure&&c.type!=='EJECUCION_COMPLETAR')ordinaryLookupFail();
 return {sessionId,actorUserId,command:c,executionId:start?c.payload.executionId:c.entityId,executionRevision:start?1:c.baseRevision+1};
}
function ordinaryLookupResponse(raw,expected,closure){
 const base=['kind','operationId','actorUserId','clientId','sessionId','commandType','executionId','executionRevision','remoteRevision','currentExecutionRevision','fullExecutionVerified'];
 const keys=closure?[...base,...ordinaryClosureTrueFields,...ordinaryClosureOptionalFields,'journalRetirementAllowed']:base;
 const c=expected.command;
 if(!ordinaryLookupObject(raw)||Object.keys(raw).length!==keys.length||!keys.every(k=>Object.hasOwn(raw,k))||
  raw.kind!==(closure?'verified-ordinary-closure-evidence':'verified-ordinary-receipt-lookup')||
  raw.operationId!==c.operationId||raw.actorUserId!==expected.actorUserId||raw.clientId!==c.clientId||
  raw.sessionId!==expected.sessionId||raw.commandType!==c.type||raw.executionId!==expected.executionId||
  raw.executionRevision!==expected.executionRevision||raw.remoteRevision!==c.baseRevision+1||
  !Number.isSafeInteger(raw.currentExecutionRevision)||raw.currentExecutionRevision<expected.executionRevision||
  raw.fullExecutionVerified!==false)ordinaryLookupFail();
 if(closure&&(raw.currentExecutionRevision!==expected.executionRevision||raw.journalRetirementAllowed!==false||
  !ordinaryClosureTrueFields.every(k=>raw[k]===true)||!ordinaryClosureOptionalFields.every(k=>typeof raw[k]==='boolean')))ordinaryLookupFail();
 return Object.freeze({...raw});
}

function expectedRemoteProject(qaOnly){
  return qaOnly===true
    ?Object.freeze({projectRef:M26_QA_PROJECT_REF,origin:M26_QA_SUPABASE_ORIGIN,environment:'qa'})
    :Object.freeze({projectRef:M26_PRODUCTION_PROJECT_REF,origin:M26_PRODUCTION_SUPABASE_ORIGIN,environment:'production'});
}

export function resolveM26Runtime(raw, locationLike = globalThis.location) {
  const host = locationLike?.hostname || '';
  const local = LOCAL_HOSTS.has(host);
  const exactRemote = EXACT_REMOTE_HOSTS.has(host);
  const canary = host === 'm26-canary.iberfit.cl';
  const qaOnly = canary || raw?.qaOnly === true;
  const expected=expectedRemoteProject(qaOnly);
  const enabled = Boolean(raw?.enabled) && (local || (qaOnly ? canary : exactRemote));
  return Object.freeze({
    enabled,
    host,
    projectRef: raw?.projectRef || expected.projectRef,
    url: raw?.url || '',
    publishableKey: raw?.publishableKey || raw?.anonKey || '',
    timeoutMs: Math.max(1_000, Math.min(Number(raw?.timeoutMs || DEFAULT_TIMEOUT_MS), 30_000)),
    qaOnly,
    canary,
    // Native identity requires a separate production release opt-in, exact
    // production deployment and the actual origin-bound Android port.
    wearProductionIdentityEnabled:enabled&&raw?.connectedLive360WearProductionIdentity===true
      &&qaOnly===false&&canary===false&&host==='app.iberfit.cl'
      &&raw?.projectRef===M26_PRODUCTION_PROJECT_REF&&raw?.url===M26_PRODUCTION_SUPABASE_ORIGIN,
    // M1: this is an explicit, deployment-owned UX switch, NOT authorization.
    // PROD remains closed by default; SQL JWT/owner/RLS/ACL still decide access.
    // Canary and localhost may never turn on the production release switch.
    datedTrainingProductionReleased: enabled&&raw?.datedTrainingProductionReleased===true
      &&qaOnly===false&&canary===false&&host==='app.iberfit.cl'
      &&raw?.projectRef===M26_PRODUCTION_PROJECT_REF
      &&raw?.url===M26_PRODUCTION_SUPABASE_ORIGIN,
    // Freeze NEW starts independently of the existing workout/save/recovery
    // transport. Disabling the whole U60 UI during an active session is unsafe.
    datedTrainingProductionStartsEnabled: enabled
      &&raw?.datedTrainingProductionReleased===true
      &&raw?.datedTrainingProductionStartsEnabled===true
      &&qaOnly===false&&canary===false&&host==='app.iberfit.cl'
      &&raw?.projectRef===M26_PRODUCTION_PROJECT_REF
      &&raw?.url===M26_PRODUCTION_SUPABASE_ORIGIN,
    // EX90: explicit QA certification only, never production or localhost.
    // This is not authorization; the server must independently grant access.
    preparationReadCertificationEnabled:enabled&&raw?.preparationReadCertificationEnabled===true
      &&canary===true&&qaOnly===true&&raw?.projectRef===M26_QA_PROJECT_REF
      &&raw?.url===M26_QA_SUPABASE_ORIGIN,
    ordinaryPreparationReadCertificationEnabled:enabled&&raw?.ordinaryPreparationReadCertificationEnabled===true
      &&canary===true&&qaOnly===true&&raw?.projectRef===M26_QA_PROJECT_REF
      &&raw?.url===M26_QA_SUPABASE_ORIGIN,
    // EX93D: read-only reconciliation is independent of enrollment reads and writes.
    // EX94B: separate, default-closed, explicit first-start certification.
    ordinaryStartAdmissionCertificationEnabled:enabled&&raw?.ordinaryStartAdmissionCertificationEnabled===true
      &&canary===true&&qaOnly===true&&raw?.projectRef===M26_QA_PROJECT_REF
      &&raw?.url===M26_QA_SUPABASE_ORIGIN,
    ordinaryTransitionRecoveryCertificationEnabled:enabled&&raw?.ordinaryTransitionRecoveryCertificationEnabled===true
      &&canary===true&&qaOnly===true&&raw?.projectRef===M26_QA_PROJECT_REF&&raw?.url===M26_QA_SUPABASE_ORIGIN,
    ordinaryReconciliationCertificationEnabled:enabled&&raw?.ordinaryReconciliationCertificationEnabled===true
      &&canary===true&&qaOnly===true&&raw?.projectRef===M26_QA_PROJECT_REF
      &&raw?.url===M26_QA_SUPABASE_ORIGIN,
    environment:expected.environment,
    version:String(raw?.version||'26.0.0').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,80)||'26.0.0',
    rpc: Object.freeze({
      bootstrap: raw?.rpc?.bootstrap || CANONICAL_RPC.bootstrap,
      preflight: raw?.rpc?.preflight || CANONICAL_RPC.preflight,
      execute: raw?.rpc?.execute || CANONICAL_RPC.execute,
    }),
  });
}

function normalizeUrl(value,projectRef,qaOnly) {
  let url;
  try{url=new URL(String(value || ''));}catch{throw new Error('M26_SUPABASE_URL_INVALID');}
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('M26_HTTPS_REQUIRED');
  if(!local){
    const expected=expectedRemoteProject(qaOnly);
    if(!PROJECT_REF_PATTERN.test(String(projectRef||'')))throw new Error('M26_PROJECT_REF_INVALID');
    if(projectRef!==expected.projectRef)throw new Error('M26_PROJECT_REF_MISMATCH');
    if(url.origin!==expected.origin)throw new Error('M26_SUPABASE_ORIGIN_MISMATCH');
    if(url.username||url.password||!['','/'].includes(url.pathname)||url.search||url.hash)throw new Error('M26_SUPABASE_URL_INVALID');
  }
  return url.origin;
}

function validateRpcConfig(rpc={}){
  for(const key of Object.keys(CANONICAL_RPC)){const value=rpc?.[key]||CANONICAL_RPC[key];if(value!==CANONICAL_RPC[key])throw new Error(`M26_RPC_CONFIG_INVALID:${key}`);}
  return Object.freeze({...CANONICAL_RPC});
}

export function validateM26Runtime(raw) {
  if (!raw?.enabled) throw new Error('M26_BACKEND_DISABLED');
  if (!raw?.url || !raw?.publishableKey) throw new Error('M26_PUBLIC_CONFIG_MISSING');
  if(!PROJECT_REF_PATTERN.test(String(raw.projectRef||'')))throw new Error('M26_PROJECT_REF_INVALID');
  const qaOnly=raw.qaOnly===true;
  const expected=expectedRemoteProject(qaOnly);
  if(raw.projectRef!==expected.projectRef)throw new Error('M26_PROJECT_REF_MISMATCH');
  if(String(raw.publishableKey).length<2||String(raw.publishableKey).length>MAX_TOKEN_CHARS)throw new Error('M26_PUBLIC_KEY_INVALID');
  return { ...raw, qaOnly, environment:expected.environment, projectRef:expected.projectRef, url: normalizeUrl(raw.url,raw.projectRef,qaOnly), rpc:validateRpcConfig(raw.rpc) };
}

function normalizeRpcResponse(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const receiptResponse=body?.receipt?.response&&typeof body.receipt.response==='object'&&!Array.isArray(body.receipt.response)?body.receipt.response:{};
  const executionId=body.executionId??body.execution_id??receiptResponse.executionId??receiptResponse.execution_id??null;
  const rawExecutionRevision=body.executionRevision??body.execution_revision??receiptResponse.executionRevision??receiptResponse.execution_revision;
  const executionRevision=rawExecutionRevision===undefined||rawExecutionRevision===null?null:Number(rawExecutionRevision);
  const appointmentId=body.appointmentId??body.appointment_id??receiptResponse.appointmentId??receiptResponse.appointment_id??null;
  return {
    ...body,
    operationId: body.operationId || body.operation_id || null,
    commandType: body.commandType || body.command_type || null,
    entityType: body.entityType || body.entity_type || null,
    entityId: body.entityId || body.entity_id || null,
    clientId: body.clientId || body.client_id || null,
    remoteRevision: body.remoteRevision ?? body.remote_revision ?? null,
    baseRevision: body.baseRevision ?? body.base_revision ?? null,
    ...(executionId?{executionId:String(executionId)}:{}),
    ...(Number.isInteger(executionRevision)&&executionRevision>=0?{executionRevision}:{}),
    ...(appointmentId?{appointmentId:String(appointmentId)}:{}),
  };
}

function validateAuthBody(body,code='M26_AUTH_INVALID_RESPONSE'){
  const token=String(body?.access_token||'');
  const refreshToken=body?.refresh_token==null?'':String(body.refresh_token);
  const userId=String(body?.user?.id||'');
  const email=String(body?.user?.email||'');
  const expiresAt=body?.expires_at==null?null:Number(body.expires_at);
  if(!token||token.length>MAX_TOKEN_CHARS||/[\u0000-\u001f\u007f]/.test(token)||!SAFE_ID_PATTERN.test(userId)||email.length<3||email.length>MAX_AUTH_EMAIL_CHARS||!email.includes('@')||/[\u0000-\u001f\u007f]/.test(email)||refreshToken.length>MAX_REFRESH_TOKEN_CHARS||/[\u0000-\u001f\u007f]/.test(refreshToken))throw new Error(code);
  if(expiresAt!==null&&(!Number.isInteger(expiresAt)||expiresAt<0))throw new Error(code);
  return body;
}

function contentLength(response){const value=Number(response?.headers?.get?.('content-length')||0);return Number.isFinite(value)&&value>0?value:0;}
function jsonByteLength(value){let text;try{text=JSON.stringify(value);}catch{throw new Error('M26_RESPONSE_NOT_SERIALIZABLE');}if(text===undefined)return 0;return typeof TextEncoder==='function'?new TextEncoder().encode(text).length:text.length;}

/** U49: Authenticated read-only bootstrap parses ONCE after enforcing the
 * exact 20MB UTF-8 wire-body cap. Never cache private data or bypass RLS.
 * Large Client payloads previously incurred a second JSON.stringify.
 */
export async function parseCanonicalBootstrapResponse(response,maxBytes=MAX_RESPONSE_BYTES){
  const bound=Number(maxBytes);
  if(!Number.isSafeInteger(bound)||bound<1||bound>MAX_RESPONSE_BYTES)
    throw new Error('M26_RESPONSE_LIMIT_INVALID');
  const raw=await response.text();
  if(typeof raw!=='string')throw new Error('M26_BOOTSTRAP_TEXT_INVALID');
  if(raw.length>bound)throw Object.assign(new Error('M26_RESPONSE_TOO_LARGE'),{status:413});
  const bytes=typeof TextEncoder==='function'
    ?new TextEncoder().encode(raw).byteLength
    :typeof Blob==='function'?new Blob([raw]).size:Infinity;
  if(bytes>bound)throw Object.assign(new Error('M26_RESPONSE_TOO_LARGE'),{status:413});
  try{return JSON.parse(raw);}catch{return {};}
}

export function createM26Transport(rawRuntime, dependencies = {}) {
  const runtime = validateM26Runtime(rawRuntime);
  const fetchImpl = dependencies.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('M26_FETCH_UNAVAILABLE');

  async function requestDirect(path, options = {}) {
    if(typeof path!=='string'||!path.startsWith('/')||path.startsWith('//')||/[\u0000-\u001f\u007f]/.test(path))throw new Error('M26_REQUEST_PATH_INVALID');
    const controller = new AbortController();
    // Only the password exchange may use a shorter attempt budget. One
    // retriable transport stall should not consume the entire login watchdog.
    // Read/write RPCs keep their existing runtime timeout and CAS semantics.
    const {requestTimeoutMs,token:providedToken,headers:providedHeaders={},body,signal:externalSignal,...fetchOptions}=options;
    const configuredTimeout=Number(runtime.timeoutMs)||DEFAULT_TIMEOUT_MS;
    const requestedTimeout=Number(requestTimeoutMs);
    const timeoutMs=Number.isFinite(requestedTimeout)&&requestedTimeout>=1_000
      ?Math.min(configuredTimeout,requestedTimeout):configuredTimeout;
    const abortFromCaller=()=>controller.abort();
    let timer=null;
    try {
      if(externalSignal?.aborted)throw new Error('M26_REQUEST_CANCELLED');
      externalSignal?.addEventListener?.('abort',abortFromCaller,{once:true});
      if(externalSignal?.aborted)controller.abort();
      timer=setTimeout(() => controller.abort(), timeoutMs);
      const token = providedToken || runtime.publishableKey;
      if(!token||String(token).length>MAX_TOKEN_CHARS)throw new Error('M26_AUTH_TOKEN_INVALID');
      const response = await fetchImpl(`${runtime.url}${path}`, {
        ...fetchOptions,
        ...(body!==undefined?{body}:{}),
        signal: controller.signal,
        credentials:'omit',
        cache:'no-store',
        redirect:'error',
        referrerPolicy:'no-referrer',
        headers: {
          ...providedHeaders,
          apikey: runtime.publishableKey,
          authorization: `Bearer ${String(token)}`,
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          'x-client-info': `iberfit-m26-web/${runtime.version}`,
        },
      });
      if(contentLength(response)>MAX_RESPONSE_BYTES)throw Object.assign(new Error('M26_RESPONSE_TOO_LARGE'),{status:413});
      const contentType = response.headers?.get?.('content-type') || '';
      const canonicalBootstrapWire=path==='/rest/v1/rpc/iberfit_bootstrap_v26'
        &&response.status!==204&&contentType.includes('application/json')
        &&typeof response.text==='function';
      // Keep all other RPCs unchanged, including Auth and write operations.
      const payload = response.status === 204
        ? null
        : canonicalBootstrapWire
          ? await parseCanonicalBootstrapResponse(response)
          : contentType.includes('application/json')
            ? await response.json().catch(error => {
                if(response.ok||error?.name==='AbortError'||error?.name==='TypeError')throw error;
                return {};
              })
            : await response.text();
      if(!canonicalBootstrapWire&&((typeof payload==='string'&&payload.length>MAX_RESPONSE_BYTES)||(payload&&typeof payload==='object'&&jsonByteLength(payload)>MAX_RESPONSE_BYTES)))throw Object.assign(new Error('M26_RESPONSE_TOO_LARGE'),{status:413});
      if (!response.ok) {
        const error = new Error(payload?.message || payload?.error_description || payload?.error || `M26_HTTP_${response.status}`);
        error.status = response.status;
        error.body = payload;
        throw error;
      }
      return payload;
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(externalSignal?.aborted?'M26_REQUEST_CANCELLED':'M26_TIMEOUT');
      throw error;
    } finally {
      if(timer!==null)clearTimeout(timer);
      externalSignal?.removeEventListener?.('abort',abortFromCaller);
    }
  }

  // Exact, audited, read-only endpoints. Do NOT include canonical bootstrap,
  // history cursor pages, writes, session refresh, mutation preflights or MFA
  // ceremonies: those must retain independent cancellation/freshness.
  const qaPendingReads=createQaInFlightReadGate({enabled:runtime.qaOnly===true});
  const qaReadOnlyPosts=new Set([
    '/rest/v1/rpc/iberfit_privileged_assurance_context_v65d',
    '/rest/v1/rpc/m26_backend_bootstrap_v43',
    '/rest/v1/rpc/m26_wearable_bootstrap_v44',
  ]);
  async function request(path,options={}){
    const keys=Object.keys(options||{});
    const onlyStandard=keys.every(key=>key==='token'||key==='method'||key==='body');
    const safeRead=onlyStandard&&typeof options?.token==='string'&&options.token.length>0
      &&(
        (options.method==='POST'&&options.body==='{}'&&qaReadOnlyPosts.has(path))
        ||(options.method==='GET'&&options.body===undefined
          &&(path==='/auth/v1/user'
             ||path.startsWith('/rest/v1/domain_command_registry_v26?select=')))
      );
    if(!safeRead)return requestDirect(path,options);
    return qaPendingReads.run({
      token:options.token,name:path,params:options.body??'',
      request:()=>requestDirect(path,options),
    });
  }

  const authRetryDelay=typeof dependencies.authRetryDelay==='function'
    ?dependencies.authRetryDelay
    :(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));

  function transientPasswordLoginError(error){
    const status=Number(error?.status||0);
    if([502,503,504].includes(status))return true;
    if(status!==0)return false;
    const code=String(error?.message||error||'');
    return code==='M26_TIMEOUT'||error?.name==='TypeError'
      ||/Failed to fetch|NetworkError|network request failed/i.test(code);
  }

  async function passwordLoginRequest(payload){
    let firstError=null;
    for(let attempt=0;attempt<2;attempt+=1){
      try{
        return await request('/auth/v1/token?grant_type=password',{
          method:'POST',
          body:JSON.stringify(payload),
          requestTimeoutMs:8_000,
        });
      }catch(error){
        if(attempt>0||!transientPasswordLoginError(error))throw error;
        firstError=error;
        await authRetryDelay(220);
      }
    }
    throw firstError||new Error('M26_AUTH_TRANSIENT_RETRY_FAILED');
  }

  async function login(email, password) {
    const normalizedEmail=String(email||'').trim().toLowerCase();const normalizedPassword=String(password||'');
    if(normalizedEmail.length<5||normalizedEmail.length>MAX_AUTH_EMAIL_CHARS||!normalizedEmail.includes('@'))throw new Error('M26_AUTH_EMAIL_INVALID');
    if(normalizedPassword.length<8||normalizedPassword.length>1024)throw new Error('M26_AUTH_PASSWORD_INVALID');
    const body = validateAuthBody(await passwordLoginRequest({
      email:normalizedEmail,
      password:normalizedPassword,
    }));
    if (runtime.qaOnly && !isQaAuthorizedEmail(body.user.email)) {
      throw new Error('M26_QA_ACCOUNT_REQUIRED');
    }
    return {
      token: body.access_token,
      refreshToken: body.refresh_token || null,
      expiresAt: body.expires_at || null,
      user: body.user,
    };
  }

  function normalizeEmailOtpAddress(email){
    const normalizedEmail=String(email||'').trim().toLowerCase();
    if(normalizedEmail.length<5||normalizedEmail.length>MAX_AUTH_EMAIL_CHARS||!normalizedEmail.includes('@')||/[\u0000-\u001f\u007f]/u.test(normalizedEmail)){
      throw new Error('M26_AUTH_EMAIL_INVALID');
    }
    if(runtime.qaOnly&&!isQaAuthorizedEmail(normalizedEmail))throw new Error('M26_QA_ACCOUNT_REQUIRED');
    return normalizedEmail;
  }

  async function requestEmailOtp(email){
    const normalizedEmail=normalizeEmailOtpAddress(email);
    await request('/auth/v1/otp',{
      method:'POST',
      body:JSON.stringify({
        email:normalizedEmail,
        create_user:false,
      }),
    });
    return Object.freeze({ok:true,email:normalizedEmail});
  }

  async function verifyEmailOtp(email,otp){
    const normalizedEmail=normalizeEmailOtpAddress(email);
    const token=String(otp||'').replace(/\s+/gu,'');
    if(!/^\d{6}$/u.test(token))throw new Error('M26_EMAIL_OTP_INVALID');
    const body=validateAuthBody(await request('/auth/v1/verify',{
      method:'POST',
      body:JSON.stringify({
        email:normalizedEmail,
        token,
        type:'email',
      }),
    }),'M26_EMAIL_OTP_VERIFY_INVALID_RESPONSE');
    if(body.user.email!==normalizedEmail)throw new Error('M26_EMAIL_OTP_IDENTITY_MISMATCH');
    return Object.freeze({
      token:body.access_token,
      refreshToken:body.refresh_token||null,
      expiresAt:body.expires_at||null,
      user:body.user,
    });
  }

  async function finalizeEmailAssurance(primaryToken,otpAccessToken){
    const primary=String(primaryToken||'');
    const otpToken=String(otpAccessToken||'');
    if(!primary||primary.length>MAX_TOKEN_CHARS)throw new Error('M26_AUTH_TOKEN_INVALID');
    if(!otpToken||otpToken.length>MAX_TOKEN_CHARS)throw new Error('M26_EMAIL_OTP_SESSION_INVALID');
    const body=await request(RC65_EMAIL_ASSURANCE_FUNCTION,{
      method:'POST',
      token:primary,
      body:JSON.stringify({otpAccessToken:otpToken}),
    });
    if(
      !body||
      typeof body!=='object'||
      Array.isArray(body)||
      body.ok!==true||
      body.verified!==true||
      body.method!=='email_otp'||
      !SAFE_ID_PATTERN.test(String(body?.user?.id||''))
    )throw new Error('M26_EMAIL_ASSURANCE_INVALID_RESPONSE');
    return Object.freeze({
      verified:true,
      method:'email_otp',
      user:Object.freeze({id:String(body.user.id),email:String(body.user.email||'').trim().toLowerCase()}),
      expiresAt:body.expiresAt??null,
    });
  }

  async function requestPasswordRecovery(email, redirectTo) {
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (
      normalizedEmail.length < 5 ||
      normalizedEmail.length > MAX_AUTH_EMAIL_CHARS ||
      !normalizedEmail.includes('@')
    ) {
      throw new Error('M26_AUTH_EMAIL_INVALID');
    }

    if (
      runtime.qaOnly &&
      !isQaAuthorizedEmail(normalizedEmail)
    ) {
      throw new Error('M26_QA_ACCOUNT_REQUIRED');
    }

    let redirect;

    try {
      redirect = new URL(String(redirectTo || ''));
    } catch {
      throw new Error('M26_RECOVERY_REDIRECT_INVALID');
    }

    const runtimeHost =
      String(runtime.host || '')
        .trim()
        .toLowerCase();

    const redirectHost =
      String(redirect.hostname || '')
        .trim()
        .toLowerCase();

    const localRuntime =
      LOCAL_HOSTS.has(runtimeHost);

    const localRedirect =
      LOCAL_HOSTS.has(redirectHost);

    const qaRedirectAllowed =
      runtime.qaOnly === true &&
      redirect.origin === 'https://m26-canary.iberfit.cl';

    const productionRedirectAllowed =
      runtime.qaOnly !== true &&
      EXACT_REMOTE_HOSTS.has(runtimeHost) &&
      runtimeHost !== 'm26-canary.iberfit.cl' &&
      redirect.protocol === 'https:' &&
      redirectHost === runtimeHost;

    const localRedirectAllowed =
      runtime.qaOnly !== true &&
      localRuntime &&
      localRedirect &&
      redirectHost === runtimeHost &&
      ['http:', 'https:'].includes(redirect.protocol);

    if (
      (!qaRedirectAllowed &&
        !productionRedirectAllowed &&
        !localRedirectAllowed) ||
      redirect.pathname !== '/' ||
      redirect.search ||
      redirect.hash ||
      redirect.username ||
      redirect.password
    ) {
      throw new Error('M26_RECOVERY_REDIRECT_INVALID');
    }

    await request(
      `/auth/v1/recover?redirect_to=${encodeURIComponent(redirect.href)}`,
      {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
        }),
      }
    );

    return { ok: true };
  }

  async function updatePassword(accessToken, password) {
    const token = String(accessToken || '');
    const normalizedPassword = String(password || '');

    if (
      !token ||
      token.length > MAX_TOKEN_CHARS ||
      /[\u0000-\u001f\u007f]/.test(token)
    ) {
      throw new Error('M26_RECOVERY_TOKEN_INVALID');
    }

    if (
      normalizedPassword.length < 8 ||
      normalizedPassword.length > 1024
    ) {
      throw new Error('M26_AUTH_PASSWORD_INVALID');
    }

    const validateRecoveryUser = (user, code) => {
      const id = String(user?.id || '');
      const email = String(user?.email || '').trim().toLowerCase();

      if (
        !SAFE_ID_PATTERN.test(id) ||
        email.length < 3 ||
        email.length > MAX_AUTH_EMAIL_CHARS ||
        !email.includes('@') ||
        /[\u0000-\u001f\u007f]/.test(email)
      ) {
        throw new Error(code);
      }

      if (runtime.qaOnly && !isQaAuthorizedEmail(email)) {
        throw new Error('M26_QA_ACCOUNT_REQUIRED');
      }

      return { id, email };
    };

    const currentUser = validateRecoveryUser(
      await request('/auth/v1/user', {
        method: 'GET',
        token,
      }),
      'M26_RECOVERY_USER_INVALID'
    );

    const user = await request('/auth/v1/user', {
      method: 'PUT',
      token,
      body: JSON.stringify({
        password: normalizedPassword,
      }),
    });

    const updatedUser = validateRecoveryUser(
      user,
      'M26_RECOVERY_UPDATE_INVALID_RESPONSE'
    );

    if (
      updatedUser.id !== currentUser.id ||
      updatedUser.email !== currentUser.email
    ) {
      throw new Error('M26_RECOVERY_IDENTITY_MISMATCH');
    }

    return user;
  }

  function normalizeMfaFactorId(value){
    const factorId=String(value||'').trim();
    if(!UUID_PATTERN.test(factorId))throw new Error('M26_MFA_FACTOR_ID_INVALID');
    return factorId;
  }

  function normalizeMfaFactor(factor){
    const factorId=normalizeMfaFactorId(factor?.id);
    const factorType=String(factor?.factor_type||factor?.factorType||'').trim().toLowerCase();
    const status=String(factor?.status||'').trim().toLowerCase();
    if(!['totp','phone','webauthn'].includes(factorType)||!['verified','unverified'].includes(status)){
      throw new Error('M26_MFA_FACTOR_INVALID');
    }
    return Object.freeze({
      factorId,
      factorType,
      status,
      friendlyName:String(factor?.friendly_name||'').replace(/[\u0000-\u001f\u007f]/gu,' ').trim().slice(0,120),
    });
  }

  async function authAssuranceContext(token){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    // This is a read-only, server-enforced assurance RPC. A transient outage
    // may retry ONCE using exactly the same JWT; no privileged state is
    // inferred locally. Verified future-iat skew retains its separate bound.
    // Never retry arbitrary 401/403, invalid tokens, 500 or malformed JSON.
    let body,skewRetries=0,networkRetries=0;
    for(;;){
      try{
        body=await request('/rest/v1/rpc/'+RC65C_AUTH_ASSURANCE_RPC,{
          method:'POST',
          token,
          body:'{}',
        });
        break;
      }catch(error){
        if(isFutureIssuedJwtClockSkew(error)&&skewRetries<3){
          await authRetryDelay([350,800,1300][skewRetries++]);
          continue;
        }
        if(isTransientReadOnlyAssuranceTransportFailure(error)&&networkRetries<1){
          networkRetries+=1;
          await authRetryDelay(220);
          continue;
        }
        throw error;
      }
    }
    if(
      !body||
      typeof body!=='object'||
      Array.isArray(body)||
      body.ok!==true||
      typeof body.privileged!=='boolean'||
      typeof body.mfaRequired!=='boolean'||
      typeof body.webauthnRequired!=='boolean'||
      typeof body.credentialEnrolled!=='boolean'||
      !['not-required','required','verified'].includes(String(body.iberfitAssurance||''))||
      !['aal1','aal2'].includes(String(body.supabaseAal||''))||
      ![null,'coach','admin'].includes(body.privilegedRole??null)||
      body.privileged!==body.mfaRequired||
      body.privileged!==body.webauthnRequired||
      (body.privileged&&body.privilegedRole===null)
    ){
      throw new Error('M26_AUTH_ASSURANCE_INVALID_RESPONSE');
    }
    return Object.freeze({
      ok:true,
      privileged:body.privileged,
      privilegedRole:body.privilegedRole??null,
      mfaRequired:body.mfaRequired,
      webauthnRequired:body.webauthnRequired,
      credentialEnrolled:body.credentialEnrolled,
      emailOtpAvailable:body.emailOtpAvailable===true,
      iberfitAssurance:String(body.iberfitAssurance),
      verifiedAt:body.verifiedAt??null,
      expiresAt:body.expiresAt??null,
      supabaseAal:String(body.supabaseAal),
    });
  }

  async function authUser(token){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const body=await request('/auth/v1/user',{method:'GET',token});
    const id=String(body?.id||'');
    const email=String(body?.email||'').trim().toLowerCase();
    if(
      !SAFE_ID_PATTERN.test(id)||
      email.length<3||
      email.length>MAX_AUTH_EMAIL_CHARS||
      !email.includes('@')||
      /[\u0000-\u001f\u007f]/u.test(email)
    ){
      throw new Error('M26_AUTH_USER_INVALID_RESPONSE');
    }
    if(runtime.qaOnly&&!isQaAuthorizedEmail(email))throw new Error('M26_QA_ACCOUNT_REQUIRED');
    const rawFactors=body?.factors??[];
    if(!Array.isArray(rawFactors)||rawFactors.length>10)throw new Error('M26_MFA_FACTORS_INVALID_RESPONSE');
    const factors=rawFactors.map(normalizeMfaFactor);
    return Object.freeze({id,email,factors:Object.freeze(factors)});
  }

  function normalizeWebAuthnAction(value,code='M26_WEBAUTHN_CHALLENGE_INVALID_RESPONSE'){
    const action=String(value||'').trim().toLowerCase();
    if(!['create','request'].includes(action))throw new Error(code);
    return action;
  }

  function normalizeWebAuthnCredentialResponse(value){
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('M26_WEBAUTHN_CREDENTIAL_RESPONSE_INVALID');
    const id=String(value.id||'');
    if(
      id.length<1||
      id.length>8192||
      !/^[A-Za-z0-9_-]+$/u.test(id)||
      String(value.type||'')!=='public-key'||
      !value.response||
      typeof value.response!=='object'||
      Array.isArray(value.response)
    )throw new Error('M26_WEBAUTHN_CREDENTIAL_RESPONSE_INVALID');
    let serialized;
    try{serialized=JSON.stringify(value);}catch{throw new Error('M26_WEBAUTHN_CREDENTIAL_RESPONSE_INVALID');}
    if(serialized.length<20||serialized.length>512000)throw new Error('M26_WEBAUTHN_CREDENTIAL_RESPONSE_INVALID');
    try{return JSON.parse(serialized);}catch{throw new Error('M26_WEBAUTHN_CREDENTIAL_RESPONSE_INVALID');}
  }

  async function enrollWebAuthn(token){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    return Object.freeze({
      factorId:RC65C_WEBAUTHN_REGISTRATION_FACTOR_ID,
      factorType:'webauthn',
    });
  }

  async function challengeWebAuthn(token,factorId){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const id=normalizeMfaFactorId(factorId);
    const action=id===RC65C_WEBAUTHN_REGISTRATION_FACTOR_ID
      ?'registration-options'
      :id===RC65C_WEBAUTHN_AUTHENTICATION_FACTOR_ID
        ?'authentication-options'
        :null;
    if(!action)throw new Error('M26_MFA_FACTOR_ID_INVALID');
    const body=await request(RC65C_WEBAUTHN_FUNCTION,{
      method:'POST',
      token,
      body:JSON.stringify({action}),
    });
    if(!body||typeof body!=='object'||Array.isArray(body)||body.ok!==true)throw new Error('M26_WEBAUTHN_CHALLENGE_INVALID_RESPONSE');
    const challengeId=String(body.challengeId||'').trim();
    if(!UUID_PATTERN.test(challengeId))throw new Error('M26_WEBAUTHN_CHALLENGE_INVALID_RESPONSE');
    const expectedType=action==='registration-options'?'create':'request';
    const type=normalizeWebAuthnAction(body.type);
    if(type!==expectedType)throw new Error('M26_WEBAUTHN_CHALLENGE_TYPE_MISMATCH');
    const credentialOptions=body.credentialOptions;
    if(!credentialOptions||typeof credentialOptions!=='object'||Array.isArray(credentialOptions)||jsonByteLength(credentialOptions)>512000)throw new Error('M26_WEBAUTHN_CHALLENGE_INVALID_RESPONSE');
    return Object.freeze({challengeId,type,credentialOptions});
  }

  async function verifyWebAuthn(token,{factorId,challengeId,type,credentialResponse}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const id=normalizeMfaFactorId(factorId);
    const challenge=String(challengeId||'').trim();
    if(!UUID_PATTERN.test(challenge))throw new Error('M26_MFA_CHALLENGE_ID_INVALID');
    const actionType=normalizeWebAuthnAction(type,'M26_WEBAUTHN_VERIFY_TYPE_INVALID');
    const expectedId=actionType==='create'
      ?RC65C_WEBAUTHN_REGISTRATION_FACTOR_ID
      :RC65C_WEBAUTHN_AUTHENTICATION_FACTOR_ID;
    if(id!==expectedId)throw new Error('M26_WEBAUTHN_VERIFY_TYPE_INVALID');
    const credential=normalizeWebAuthnCredentialResponse(credentialResponse);
    const action=actionType==='create'?'registration-verify':'authentication-verify';
    const body=await request(RC65C_WEBAUTHN_FUNCTION,{
      method:'POST',
      token,
      body:JSON.stringify({
        action,
        challengeId:challenge,
        credentialResponse:credential,
      }),
    });
    const userId=String(body?.user?.id||'');
    const email=String(body?.user?.email||'').trim().toLowerCase();
    const privilegedRole=String(body?.privilegedRole||'').trim().toLowerCase();
    if(
      !body||
      typeof body!=='object'||
      Array.isArray(body)||
      body.ok!==true||
      body.verified!==true||
      !SAFE_ID_PATTERN.test(userId)||
      email.length<3||
      email.length>MAX_AUTH_EMAIL_CHARS||
      !email.includes('@')||
      !['admin','coach'].includes(privilegedRole)||
      /[ -]/u.test(email)
    )throw new Error('M26_WEBAUTHN_VERIFY_INVALID_RESPONSE');
    if(runtime.qaOnly&&!isQaAuthorizedEmail(email))throw new Error('M26_QA_ACCOUNT_REQUIRED');
    return Object.freeze({
      user:Object.freeze({id:userId,email}),
      privilegedRole,
      expiresAt:body.expiresAt??null,
    });
  }

  async function refresh(refreshToken) {
    if (!refreshToken || String(refreshToken).length>MAX_REFRESH_TOKEN_CHARS) throw new Error('M26_REFRESH_TOKEN_REQUIRED');
    const body = validateAuthBody(await request('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }),
    }),'M26_REFRESH_INVALID_RESPONSE');
    if(runtime.qaOnly&&!isQaAuthorizedEmail(body.user.email))throw new Error('M26_QA_ACCOUNT_REQUIRED');
    return { token: body.access_token, refreshToken: body.refresh_token || refreshToken, expiresAt: body.expires_at || null, user: body.user };
  }

  async function logout(token,{scope='local'}={}) {
    if (!token) return { ok: true, skipped: true };
    const normalizedScope=String(scope||'local').trim().toLowerCase();
    if(!['global','local','others'].includes(normalizedScope))throw new Error('M26_LOGOUT_SCOPE_INVALID');
    await request(`/auth/v1/logout?scope=${encodeURIComponent(normalizedScope)}`, { method: 'POST', token });
    return { ok: true, scope:normalizedScope };
  }

  // P0 #1209: lightweight QA auth-only smoke; never used by ordinary Coach UX.
  // The existing versioned SQL core endpoint enforces actual Coach auth,
  // WebAuthn and assignment scope. This method does not bypass them.
  async function bootstrapQaCoachCoreAuthSmoke(token,{assertOwner=()=>{},signal}={}){
    if(runtime.qaOnly!==true||runtime.canary!==true
       ||runtime.projectRef!==M26_QA_PROJECT_REF
       ||runtime.url!==M26_QA_SUPABASE_ORIGIN)
      throw new Error('M26_FREE_QA_CORE_SMOKE_ONLY');
    if(!token||typeof assertOwner!=='function')
      throw new Error('M26_FREE_QA_CORE_SMOKE_AUTH_REQUIRED');
    assertOwner();
    const core=await request('/rest/v1/rpc/iberfit_bootstrap_v26_core_u37_qa',{
      method:'POST',token,body:'{}',signal,
    });
    assertOwner();
    if(core?.environment!=='QA'||core?.user?.role!=='coach'
       ||!Array.isArray(core?.data?.clients))
      throw new Error('M26_FREE_QA_CORE_SMOKE_CONTEXT_INVALID');
    return core;
  }

  // SIGNATURE U39: opt-in QA Coach full-snapshot replacement.
  // Never expose or persist a partially hydrated snapshot. This is only
  // selected by the QA Coach test identity; PostgreSQL independently verifies
  // auth.uid(), role, scope and the genuine WebAuthn assurance on every RPC.
  async function bootstrapQaCoachWithHistory(token,{assertOwner=()=>{},signal,clientId=null}={}){
    if(!runtime.qaOnly)throw new Error('U39_QA_ONLY');
    if(!token||typeof assertOwner!=='function')throw new Error('U39_AUTH_OR_OWNER_INVALID');
    assertOwner();
    const core=await request('/rest/v1/rpc/iberfit_bootstrap_v26_core_u37_qa',{
      method:'POST',token,body:'{}',signal,
    });
    assertOwner();
    if(core?.environment!=='QA'||core?.user?.role!=='coach'
      ||!Array.isArray(core?.data?.clients))
      throw new Error('U39_COACH_CORE_CONTEXT_INVALID');
    // No implicit all-client history on the authentication critical path.
    // Only an explicit, independently scoped user request supplies clientId.
    const scopedCore=scopeQaCoachHistoryCore(core,clientId);
    const owner={};
    const assembler=createPrivilegedHistoryAssembler(scopedCore,{owner,profile:'u38-qa-adaptive'});
    const limits=__u36HistoryInternals.U38_QA_PAGE_LIMITS;
    const sections=__u36HistoryInternals.SECTIONS;
    const jobs=scopedCore.data.clients.flatMap(client=>sections.map(section=>({
      clientId:client.id,section,
    })));
    let cursor=0;
    let cancelled=false;
    const nextJob=()=>jobs[cursor++]||null;
    const check=()=>{
      if(cancelled||signal?.aborted)throw new Error('U39_HISTORY_CANCELLED');
      assertOwner();
    };
    async function readSection({clientId,section}){
      let next={snapshotAt:null,cursor:null,expectedCount:null};
      let limit=limits[section];
      let pages=0;
      do{
        check();
        if(++pages>128)throw new Error('U39_HISTORY_PAGE_LOOP');
        let page;
        for(;;){
          check();
          try{
            page=await request('/rest/v1/rpc/iberfit_privileged_history_page_u38_qa',{
              method:'POST',token,signal,
              body:JSON.stringify({
                p_client_id:clientId,p_section:section,
                p_snapshot_at:next.snapshotAt,
                p_cursor:next.cursor,
                p_expected_count:next.expectedCount,
                p_limit:limit,
              }),
            });
            break;
          }catch(error){
            // Only SQLSTATE 54000 with the exact U38 size-budget reason
            // permits a smaller *read-only* page. Never retry MFA, 401/403,
            // server timeouts, unrelated 500s or identity errors.
            if(String(error?.body?.code||'')!=='54000'
               ||String(error?.body?.message||'')!=='U38_PAGE_BODY_BUDGET_EXCEEDED'
               ||limit===1)throw error;
            limit=Math.max(1,Math.floor(limit/2));
          }
        }
        check();
        const result=assembler.accept({
          owner,clientId,section,request:next,page,
        });
        if(result.done)return;
        next=result.nextRequest;
      }while(true);
    }
    async function worker(){
      for(;;){
        check();
        const job=nextJob();
        if(!job)return;
        await readSection(job);
      }
    }
    // A verified QA Coach may have several independent client histories.
    // Three sequential section workers could exhaust the 16s post-MFA
    // budget before a *complete* authenticated snapshot reached the store.
    // Five bounded workers make progress across clients without unbounded
    // requests or weakening the atomic assembler, owner/CAS or SQL guards.
    const workers=Array.from({length:Math.min(5,jobs.length)},()=>worker());
    try{
      await Promise.all(workers);
    }catch(error){
      cancelled=true;
      await Promise.allSettled(workers);
      throw error;
    }
    check();
    if(assembler.status().ready!==true)throw new Error('U39_HISTORY_NOT_COMPLETE');
    // Privileged U38 history includes exact copies of each execution summary
    // in legacy sessionExecutions and canonical entity.body. Reference only
    // verified duplicates; retain full lossless reconstruction and 20MB cap.
    const complete=assembler.finish({owner});
    // Keep all authorized clients selectable. Historical sections contain
    // only the selected client's complete, verified record set.
    const projected=clientId===null?complete:{
      ...complete,data:{...complete.data,clients:core.data.clients},
    };
    return compactQaCanonicalExecutionSummaries(projected);
  }

  async function bootstrapWithBoundedStatementTimeoutRecovery(token,{signal}={}){
    // Two independent capped read-only recoveries. Only the exact PGRST303
    // future-iat signature qualifies; generic 401, expired/revoked JWT and
    // all mutations stay fail-closed. Never replace the authenticated JWT.
    let skewRetries=0,timeoutRetries=0;
    for(;;){
      if(signal?.aborted)throw new Error('M26_REQUEST_CANCELLED');
      try{
        return await rpc(runtime.rpc.bootstrap,token,{}, {signal});
      }catch(error){
        if(isFutureIssuedJwtClockSkew(error)&&skewRetries<3){
          await authRetryDelay([350,800,1300][skewRetries++]);
          continue;
        }
        if(isBootstrapStatementTimeout(error)&&timeoutRetries<1){
          timeoutRetries+=1;
          await authRetryDelay(220);
          continue;
        }
        throw error;
      }
    }
  }

  // U36 transport is deliberately opt-in: no Client/Coach UI invokes it
  // until the audited backend explicitly grants EXECUTE after final gates.
  // Keep it separate from the V26 dispatcher; never downshift a dated
  // completion to the legacy canonical session command.
  async function occurrenceGateway(token,action,payload){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    // Never probe a CLOSED PROD RPC from a merely deployed UI. This is a
    // usability barrier, not the backend security or operational release gate.
    if(runtime.qaOnly!==true&&runtime.datedTrainingProductionReleased!==true)
      throw new Error('M26_OCCURRENCE_PRODUCTION_NOT_RELEASED');
    if(!['CALENDARIO','CREAR_LOTE','TRANSICION','CAMBIO'].includes(action))
      throw new Error('M26_OCCURRENCE_ACTION_INVALID');
    if(!payload||typeof payload!=='object'||Array.isArray(payload)
      ||jsonByteLength(payload)>524288)throw new Error('M26_OCCURRENCE_PAYLOAD_INVALID');
    return request('/rest/v1/rpc/'+OCCURRENCE_STAGED_RPC,{
      method:'POST',token,body:JSON.stringify({p_action:action,p_payload:payload}),
    });
  }

  async function occurrenceCalendar(token,query){
    if(!query||typeof query!=='object'||Array.isArray(query)
      ||Object.keys(query).some(key=>![
        'clientId','startDate','endDate','afterDate','afterId','limit'
      ].includes(key)))throw new Error('M26_OCCURRENCE_CALENDAR_FILTER_INVALID');
    const result=await occurrenceGateway(token,'CALENDARIO',query);
    if(!result||typeof result!=='object'||Array.isArray(result)
      ||result.kind!=='calendar'||!Array.isArray(result.occurrences)
      ||result.occurrences.length>100||result.count!==result.occurrences.length
      ||typeof result.hasMore!=='boolean')
      throw new Error('M26_OCCURRENCE_CALENDAR_RESPONSE_INVALID');
    return Object.freeze({...result,occurrences:Object.freeze(result.occurrences)});
  }

  // Shared query and scope validation; release and version remain route-specific.
  function validateOccurrenceReadQuery(query,errorCode){
    if(!query||typeof query!=='object'||Array.isArray(query)
      ||Object.keys(query).length!==2
      ||Object.keys(query).some(key=>!['clientId','occurrenceId'].includes(key))
      ||typeof query.clientId!=='string'||!UUID_PATTERN.test(query.clientId)
      ||typeof query.occurrenceId!=='string'||!UUID_PATTERN.test(query.occurrenceId))
      throw new Error(errorCode);
  }

  function validateOccurrenceReadScope(result,query,errorCode){
    if(!result||typeof result!=='object'||Array.isArray(result)
      ||result.kind!=='private-occurrence'
      ||String(result.occurrence?.id||'').toLowerCase()!==query.occurrenceId.toLowerCase()
      ||String(result.occurrence?.clientId||'').toLowerCase()!==query.clientId.toLowerCase())
      throw new Error(errorCode);
  }

  // U60 opt-in QA, or explicitly staged production UX AFTER protected rollout.
  // Never fall back to legacy; the SQL RPC independently checks owner/RLS.
  async function occurrencePrivateRead(token,query){
    if(runtime.qaOnly!==true&&runtime.datedTrainingProductionReleased!==true)
      throw new Error('M26_OCCURRENCE_PRIVATE_READ_NOT_RELEASED');
    validateOccurrenceReadQuery(query,'M26_OCCURRENCE_PRIVATE_READ_FILTER_INVALID');
    const result=await request('/rest/v1/rpc/'+OCCURRENCE_PRIVATE_READ_RPC,{
      method:'POST',token,
      body:JSON.stringify({p_client_id:query.clientId,p_occurrence_id:query.occurrenceId}),
    });
    validateOccurrenceReadScope(result,query,'M26_OCCURRENCE_PRIVATE_READ_RESPONSE_INVALID');
    return result;
  }

  function requirePreparationReadCertification(enabled,token,errorCode){
    if(enabled!==true||runtime.qaOnly!==true
      ||runtime.canary!==true||runtime.host!=='m26-canary.iberfit.cl'
      ||runtime.projectRef!==M26_QA_PROJECT_REF||runtime.url!==M26_QA_SUPABASE_ORIGIN)
      throw new Error(errorCode);
    if(typeof token!=='string'||!token.trim()||/[\u0000-\u001f\u007f]/u.test(token))
      throw new Error('M26_AUTH_REQUIRED');
  }

  // Separate ordinary evidence route; never use a legacy summary as proof.
  async function ordinaryPreparationPrivateRead(token,query,{signal}={}){
    requirePreparationReadCertification(runtime.ordinaryPreparationReadCertificationEnabled,token,'M26_ORDINARY_PREPARATION_NOT_RELEASED');
    const scope=ordinaryPreparationScope(query);
    const result=await request('/rest/v1/rpc/'+ORDINARY_PREPARATION_READ_RPC,{
      method:'POST',token,signal,
      body:JSON.stringify({p_client_id:scope.clientId,p_session_id:scope.sessionId,p_execution_id:scope.executionId,p_version:1}),
    });
    if(signal?.aborted)throw new Error('M26_REQUEST_CANCELLED');
    if(jsonByteLength(result)>524288)throw new Error('M26_ORDINARY_PREPARATION_RESPONSE_INVALID');
    return ordinaryPreparationEnvelope(result,scope);
  }


  // EX93D: distinct read-only RPCs. No execute/preflight fallback or retry.
  // EX94B: a single dedicated start RPC; never generic execute or retry.
  async function ordinaryStartAdmission(token,input,{signal}={}){
    requirePreparationReadCertification(runtime.ordinaryStartAdmissionCertificationEnabled,token,'M26_ORDINARY_START_NOT_RELEASED');
    if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
    let expected;
    try{
      validateOrdinaryLookupJson(input);
      expected=ordinaryLookupInput(input,false);
      const c=expected.command,p=c.payload;
      if(c.type!=='SESION_INICIAR'||Object.keys(c).some(k=>!['type','entityType','entityId','clientId','operationId','baseRevision','payload'].includes(k))
        ||Object.keys(p).some(k=>!['executionId','appointmentId','patch','preparationWriteVersion'].includes(k))
        ||(Object.hasOwn(p,'appointmentId')&&!ordinaryLookupId(p.appointmentId))
        ||(Object.hasOwn(p,'patch')&&(!ordinaryLookupObject(p.patch)||Object.keys(p.patch).length!==1||p.patch.activeExecutionId!==p.executionId))
        ||new TextEncoder().encode(JSON.stringify(c)).byteLength>15000)ordinaryLookupFail();
    }catch{throw Error('M26_ORDINARY_START_INVALID');}
    let raw;
    try{
      raw=await requestDirect('/rest/v1/rpc/'+ORDINARY_START_ADMISSION_RPC,{method:'POST',token,signal,
        body:JSON.stringify({p_session_id:expected.sessionId,p_command:expected.command,p_version:1})});
    }catch{
      if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
      throw Error('M26_ORDINARY_START_UNCONFIRMED');
    }
    if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
    try{
      if(jsonByteLength(raw)>4096)ordinaryLookupFail();
      const verified=verifyStagedOrdinaryPreparationReceipt({certificationVersion:1,command:expected.command,reply:raw,actorUserId:expected.actorUserId});
      if(verified.duplicate!==false||raw.receipt.response.appointmentId!==(expected.command.payload.appointmentId??null))ordinaryLookupFail();
      // Return only the fields required by the independent receipt verifier.
      const rr=raw.receipt;
      return Object.freeze({kind:'ack',operationId:verified.operationId,remoteRevision:verified.remoteRevision,duplicate:false,
        receipt:Object.freeze({operation_id:rr.operation_id,command_type:rr.command_type,entity_type:rr.entity_type,entity_id:rr.entity_id,
          client_id:rr.client_id,actor_user_id:rr.actor_user_id,base_revision:rr.base_revision,remote_revision:rr.remote_revision,
          response:Object.freeze({executionId:verified.executionId,executionRevision:verified.executionRevision,appointmentId:rr.response.appointmentId})})});
    }catch{throw Error('M26_ORDINARY_START_UNCONFIRMED');}
  }

  async function ordinaryReconciliationRead(token,input,{signal}={},closure=false){
    requirePreparationReadCertification(runtime.ordinaryReconciliationCertificationEnabled,token,'M26_ORDINARY_RECONCILIATION_NOT_RELEASED');
    if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
    const expected=ordinaryLookupInput(input,closure);
    const path='/rest/v1/rpc/'+(closure?ORDINARY_CLOSURE_PROOF_RPC:ORDINARY_RECEIPT_LOOKUP_RPC);
    let raw;
    try{
      raw=await request(path,{method:'POST',token,signal,
        body:JSON.stringify({p_session_id:expected.sessionId,p_command:expected.command,p_version:1})});
    }catch{
      if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
      // Do not propagate backend error bodies that could echo private inputs.
      throw Error('M26_ORDINARY_RECONCILIATION_UNAVAILABLE');
    }
    if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
    if(jsonByteLength(raw)>4096)ordinaryLookupFail();
    return ordinaryLookupResponse(raw,expected,closure);
  }
  async function ordinaryTransitionProof(method,token,input,{signal}={}){
    requirePreparationReadCertification(runtime.ordinaryTransitionRecoveryCertificationEnabled,token,'M26_ORDINARY_TRANSITION_RECOVERY_NOT_RELEASED');
    if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
    const expected=ordinaryLookupInput(input,false),contract=ordinaryTransitionEvidenceContract(expected.command.type);
    if(contract?.method!==method)ordinaryLookupFail();
    let raw;
    try{
      raw=await request('/rest/v1/rpc/'+contract.rpc,{method:'POST',token,signal,
        body:JSON.stringify({p_session_id:expected.sessionId,p_command:expected.command,p_version:1})});
    }catch{
      if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
      throw Error('M26_ORDINARY_RECONCILIATION_UNAVAILABLE');
    }
    if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
    if(jsonByteLength(raw)>4096)ordinaryLookupFail();
    return verifyOrdinaryTransitionEvidence(raw,expected);
  }
  const ordinaryProgressProof=(token,input,options)=>ordinaryTransitionProof('ordinaryProgressProof',token,input,options);
  const ordinaryPauseResumeProof=(token,input,options)=>ordinaryTransitionProof('ordinaryPauseResumeProof',token,input,options);
  const ordinaryCancellationProof=(token,input,options)=>ordinaryTransitionProof('ordinaryCancellationProof',token,input,options);
  async function ordinaryReceiptLookup(token,input,options){
    return ordinaryReconciliationRead(token,input,options,false);
  }
  async function ordinaryClosureProof(token,input,options){
    return ordinaryReconciliationRead(token,input,options,true);
  }

  // Separate negotiated read. No probing, automatic retries or fallback.
  async function occurrencePreparationPrivateRead(token,query,{signal}={}){
    requirePreparationReadCertification(runtime.preparationReadCertificationEnabled,token,'M26_PREPARATION_READ_NOT_RELEASED');
    validateOccurrenceReadQuery(query,'M26_PREPARATION_READ_FILTER_INVALID');
    const result=await request('/rest/v1/rpc/'+OCCURRENCE_PREPARATION_READ_RPC,{
      method:'POST',token,signal,
      body:JSON.stringify({p_client_id:query.clientId,p_occurrence_id:query.occurrenceId,p_version:1}),
    });
    validateOccurrenceReadScope(result,query,'M26_PREPARATION_READ_RESPONSE_INVALID');
    if(result.preparationContractVersion!==1
      ||!Object.hasOwn(result,'executionBody')
      ||(result.executionBody!==null&&(!result.executionBody||typeof result.executionBody!=='object'
        ||Array.isArray(result.executionBody)||!Array.isArray(result.executionBody.preparationResults)))
      ||jsonByteLength(result)>2097152)
      throw new Error('M26_PREPARATION_READ_RESPONSE_INVALID');
    // The existing occurrence-private-reader performs full scope, snapshot,
    // clock and observation validation before accepting this response.
    return result;
  }

  // CP31 private receipt READ. QA-only AND an independent explicit host
  // dependency; not a generic gateway action or fallback write transport.
  async function occurrenceGuidedReceipt(token,command){
    requirePreparationReadCertification(dependencies.wearGuidedReceiptCandidate===true,token,'M26_GUIDED_RECEIPT_NOT_RELEASED');
    if(!command||typeof command!=='object'||Array.isArray(command)
       ||command.type!=='OCURRENCIA_GUARDAR_PROGRESO'
       ||!UUID_PATTERN.test(String(command.operationId||''))
       ||!UUID_PATTERN.test(String(command.clientId||''))
       ||!UUID_PATTERN.test(String(command.entityId||''))
       ||!UUID_PATTERN.test(String(command.payload?.executionId||''))
       ||!Number.isSafeInteger(command.baseRevision)||command.baseRevision<0
       ||!Number.isSafeInteger(command.payload?.executionBaseRevision)||command.payload.executionBaseRevision<1
       ||jsonByteLength(command)>524288)throw new Error('M26_GUIDED_RECEIPT_COMMAND_INVALID');
    const result=await request('/rest/v1/rpc/'+OCCURRENCE_STAGED_RPC,{
      method:'POST',token,body:JSON.stringify({p_action:'RECIBO_GUIADO',p_payload:command}),
    });
    if(result===null)return null;
    if(!result||typeof result!=='object'||Array.isArray(result)
       ||Object.keys(result).length!==3||Object.keys(result).some(k=>!['receiptHash','ack','sessionId'].includes(k))
       ||! /^[a-f0-9]{64}$/u.test(result.receiptHash)||!UUID_PATTERN.test(String(result.sessionId||''))
       ||!result.ack||typeof result.ack!=='object'||Array.isArray(result.ack))
      throw new Error('M26_GUIDED_RECEIPT_RESPONSE_INVALID');
    return result;
  }

  async function occurrenceCommand(token,command){
    if(!command||typeof command!=='object'||Array.isArray(command))
      throw new Error('M26_OCCURRENCE_COMMAND_INVALID');
    const action=OCCURRENCE_ACTIONS[command.type];
    if(!action||!Object.hasOwn(OCCURRENCE_ACTIONS,command.type))
      throw new Error('M26_OCCURRENCE_COMMAND_FORBIDDEN');
    if(!UUID_PATTERN.test(String(command.operationId||''))
      ||!UUID_PATTERN.test(String(command.clientId||''))
      ||!UUID_PATTERN.test(String(command.entityId||''))
      ||!Number.isSafeInteger(command.baseRevision)||command.baseRevision<0)
      throw new Error('M26_OCCURRENCE_COMMAND_INVALID');
    const result=await occurrenceGateway(token,action,command);
    if(!result||typeof result!=='object'||Array.isArray(result)
      ||!['ack','conflict','rejected'].includes(result.kind))
      throw new Error('M26_OCCURRENCE_RESPONSE_INVALID');
    return Object.freeze(normalizeRpcResponse(result));
  }

  // P0 #1209: caller must have a real authenticated QA Client session.
  // This endpoint has no clientId parameter: the database resolves ownership
  // from auth.uid() and its own trusted client assignment. Never use PROD.
  async function clientCompletedHistoryPage(token,params={}, {signal}={}){
    if(runtime.qaOnly!==true||runtime.canary!==true
       ||runtime.projectRef!==M26_QA_PROJECT_REF)
      throw new Error('M26_FREE_HISTORY_QA_ONLY');
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    if(!params||typeof params!=='object'||Array.isArray(params)
       ||Object.keys(params).some(key=>![
         'p_section','p_snapshot_at','p_cursor','p_expected_count','p_expected_fingerprint','p_limit',
       ].includes(key)))
      throw new Error('M26_FREE_HISTORY_ARGUMENTS_INVALID');
    if(!['session','session_execution'].includes(params.p_section)
       ||!Number.isInteger(params.p_limit)||params.p_limit<1||params.p_limit>64
       ||(params.p_cursor!==null&&params.p_cursor!==undefined
         &&(!params.p_cursor||typeof params.p_cursor!=='object'||Array.isArray(params.p_cursor))))
      throw new Error('M26_FREE_HISTORY_ARGUMENTS_INVALID');
    // HTTP 401/403 and expired sessions are errors, never empty history.
    return request('/rest/v1/rpc/iberfit_client_completed_history_page_free_v1',{
      method:'POST',token,body:JSON.stringify(params),signal,
    });
  }

  async function rpc(name, token, params = {}, {signal} = {}) {
    if (!token) throw new Error('M26_AUTH_REQUIRED');
    if(!Object.values(CANONICAL_RPC).includes(name))throw new Error('M26_RPC_NOT_ALLOWED');
    return request(`/rest/v1/rpc/${name}`, {
      method: 'POST', token, body: JSON.stringify(params), signal,
    });
  }

  async function rc43Rpc(name,token,params={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    if(!Object.values(RC43_RPC).includes(name))throw new Error('M26_RC43_RPC_NOT_ALLOWED');
    return request('/rest/v1/rpc/'+name,{method:'POST',token,body:JSON.stringify(params)});
  }

  function normalizeRc43Result(result,code){
    const item=Array.isArray(result)?result[0]:result;
    if(!item||typeof item!=='object'||item.ok!==true)throw new Error(code);
    return Object.freeze({...item});
  }

  async function backendHealth(token){
    if(!token)throw new Error('M26_RC43_HEALTH_AUTH_REQUIRED');
    const result=await request('/rest/v1/rpc/'+RC43_RPC.health,{method:'POST',token,body:'{}'});
    const item=normalizeRc43Result(result,'M26_RC43_HEALTH_INVALID_RESPONSE');
    if(item.ready!==true||item.version!=='RC43'||item.environment!==runtime.environment)throw new Error('M26_RC43_BACKEND_NOT_READY');
    return item;
  }

  async function backendBootstrap(token){
    const item=normalizeRc43Result(await rc43Rpc(RC43_RPC.bootstrap,token,{}),'M26_RC43_BOOTSTRAP_INVALID_RESPONSE');
    if(item.ready!==true||item.version!=='RC43')throw new Error('M26_RC43_BACKEND_NOT_READY');
    return item;
  }

  async function recordMeasurement(token,payload={}){
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('M26_RC43_PAYLOAD_INVALID');
    return normalizeRc43Result(await rc43Rpc(RC43_RPC.recordMeasurement,token,{p_payload:payload}),'M26_RC43_MEASUREMENT_INVALID_RESPONSE');
  }

  // GX13: independent professional evidence. Explicit calls only; no bootstrap,
  // no background refresh and no automatic write retry. The caller must reuse
  // the same persisted observation id after an uncertain acknowledgement.
  async function recordProfessionalFollowup(token,draft,{signal}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=professionalFollowupParams(draft);
    const response=await request('/rest/v1/rpc/iberfit_gx_followup_record_v1',{method:'POST',token,body:JSON.stringify(params),signal});
    return verifyProfessionalFollowupReceipt(response,params);
  }
  async function voidProfessionalFollowup(token,draft,{signal}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=professionalFollowupVoidParams(draft);
    const response=await request('/rest/v1/rpc/iberfit_gx_followup_void_v1',{method:'POST',token,body:JSON.stringify(params),signal});
    return verifyProfessionalFollowupVoidReceipt(response,params);
  }
  // Prepared only: do not expose a write action until listing, duplicate
  // prevention and authenticated backend acceptance have been certified.
  async function publishProfessionalComparison(token,draft,operationId,{signal}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=professionalPublicationWriteParams(draft,operationId);
    const result=await request('/rest/v1/rpc/iberfit_gx_publication_write_v1',{method:'POST',token,body:JSON.stringify(params),signal});
    return verifyProfessionalPublicationReceipt(result,{id:params.p_publication,clientId:params.p_client,expectedRevision:params.p_expected,pair:params.p_pair});
  }
  async function readProfessionalPublication(token,clientId,publicationId,{signal}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=professionalPublicationReadParams(clientId,publicationId);
    const result=await request('/rest/v1/rpc/iberfit_gx_publication_read_v1',{method:'POST',token,body:JSON.stringify(params),signal});
    return verifyProfessionalPublicationRead(result,params);
  }
  async function findProfessionalPublication(token,clientId,previousId,currentId,{signal}={}){
    if(!token)throw Error('M26_AUTH_REQUIRED');const params=professionalPublicationFindParams(clientId,previousId,currentId);
    return verifyProfessionalPublicationFind(await request('/rest/v1/rpc/iberfit_gx_publication_find_v1',{method:'POST',token,body:JSON.stringify(params),signal}),params);
  }
  async function listProfessionalPublications(token,clientId,{cursor=null,limit=10,signal}={}){
    if(!token)throw Error('M26_AUTH_REQUIRED');const params=professionalPublicationListParams(clientId,{cursor,limit});
    return verifyProfessionalPublicationList(await request('/rest/v1/rpc/iberfit_gx_publication_list_v1',{method:'POST',token,body:JSON.stringify(params),signal}),params);
  }
  async function withdrawProfessionalPublication(token,draft,operationId,{signal}={}){
    if(!token)throw Error('M26_AUTH_REQUIRED');const params=professionalPublicationWithdrawParams(draft,operationId);
    return verifyProfessionalPublicationWithdrawal(await request('/rest/v1/rpc/iberfit_gx_publication_write_v1',{method:'POST',token,body:JSON.stringify(params),signal}),params);
  }
  async function recoverProfessionalPublication(token,op,{signal}={}){
    if(!token)throw Error('M26_AUTH_REQUIRED');const params=professionalPublicationOperationParams(op);
    return verifyProfessionalPublicationRecovery(await request('/rest/v1/rpc/iberfit_gx_publication_recover_v1',{method:'POST',token,body:JSON.stringify(params),signal}),params);
  }
  async function readProfessionalReportProof(token,heads,{clientId,periodStart,periodEnd,signal}={}){
    if(!token)throw Error('M26_AUTH_REQUIRED');const params=professionalReportProofParams(heads,{clientId,periodStart,periodEnd});
    return verifyProfessionalReportEvidence(await request('/rest/v1/rpc/iberfit_gx_report_evidence_v1',{method:'POST',token,body:JSON.stringify(params),signal}),params,heads);
  }
  async function professionalFollowupDetail(token,clientId,operationId,{signal}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=professionalFollowupDetailParams(clientId,operationId);
    const response=await request('/rest/v1/rpc/iberfit_gx_followup_detail_v1',{method:'POST',token,body:JSON.stringify(params),signal});
    return verifyProfessionalFollowupDetail(response,params);
  }
  async function professionalFollowupRecent(token,clientId,{signal}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=professionalFollowupRecentParams(clientId);
    const response=await request('/rest/v1/rpc/iberfit_gx_followup_recent_v1',{method:'POST',token,body:JSON.stringify(params),signal});
    return verifyProfessionalFollowupRecent(response,params);
  }
  async function professionalFollowupHistory(token,clientId,{limit=30,cursor=null,signal}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=professionalFollowupPageParams(clientId,{limit,cursor});
    const response=await request('/rest/v1/rpc/iberfit_gx_followup_list_v1',{method:'POST',token,body:JSON.stringify(params),signal});
    return verifyProfessionalFollowupPage(response,params);
  }

  async function sendMessage(token,payload={}){
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('M26_RC43_PAYLOAD_INVALID');
    return normalizeRc43Result(await rc43Rpc(RC43_RPC.sendMessage,token,{p_payload:payload}),'M26_RC43_MESSAGE_INVALID_RESPONSE');
  }

  async function rc431Rpc(name,token,params={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    if(!Object.values(RC431_RPC).includes(name))throw new Error('M26_RC431_RPC_NOT_ALLOWED');
    return request('/rest/v1/rpc/'+name,{method:'POST',token,body:JSON.stringify(params)});
  }

  function normalizeDraftScope(value='session-builder'){
    const scope=String(value||'').trim();
    if(scope!=='session-builder')throw new Error('M26_RC431_DRAFT_SCOPE_INVALID');
    return scope;
  }

  function normalizeDraftClientId(value){
    const clientId=String(value||'').trim();
    if(!SAFE_ID_PATTERN.test(clientId))throw new Error('M26_RC431_CLIENT_ID_INVALID');
    return clientId;
  }

  async function draftBackendHealth(token){
    if(!token)throw new Error('M26_RC431_HEALTH_AUTH_REQUIRED');
    const result=await request('/rest/v1/rpc/'+RC431_RPC.health,{method:'POST',token,body:'{}'});
    const item=normalizeRc43Result(result,'M26_RC431_HEALTH_INVALID_RESPONSE');
    if(item.ready!==true||item.version!=='RC43.1'||item.environment!==runtime.environment)throw new Error('M26_RC431_BACKEND_NOT_READY');
    return item;
  }

  async function getSessionDraft(token,clientId,scope='session-builder'){
    const safeClientId=normalizeDraftClientId(clientId);
    const safeScope=normalizeDraftScope(scope);
    const item=normalizeRc43Result(
      await rc431Rpc(
        RC431_RPC.getDraft,
        token,
        {p_client_id:safeClientId,p_scope:safeScope},
      ),
      'M26_RC431_DRAFT_GET_INVALID_RESPONSE',
    );
    if(item.found===true&&(!item.draft||typeof item.draft!=='object'||Array.isArray(item.draft)))throw new Error('M26_RC431_DRAFT_GET_INVALID_RESPONSE');
    return item;
  }

  async function upsertSessionDraft(token,payload={}){
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('M26_RC431_DRAFT_PAYLOAD_INVALID');
    const clientId=normalizeDraftClientId(payload.clientId);
    const scope=normalizeDraftScope(payload.scope);
    if(!payload.draft||typeof payload.draft!=='object'||Array.isArray(payload.draft))throw new Error('M26_RC431_DRAFT_PAYLOAD_INVALID');
    const safePayload={
      clientId,
      scope,
      revision:Math.max(0,Number(payload.revision)||0),
      draft:payload.draft,
    };
    const body=JSON.stringify({p_payload:safePayload});
    if(body.length<20||body.length>125000)throw new Error('M26_RC431_DRAFT_PAYLOAD_INVALID');
    const item=normalizeRc43Result(
      await rc431Rpc(
        RC431_RPC.upsertDraft,
        token,
        {p_payload:safePayload},
      ),
      'M26_RC431_DRAFT_SAVE_INVALID_RESPONSE',
    );
    if(item.saved!==true||!SAFE_ID_PATTERN.test(String(item.id||'')))throw new Error('M26_RC431_DRAFT_SAVE_INVALID_RESPONSE');
    return item;
  }

  async function deleteSessionDraft(token,clientId,scope='session-builder'){
    const safeClientId=normalizeDraftClientId(clientId);
    const safeScope=normalizeDraftScope(scope);
    return normalizeRc43Result(
      await rc431Rpc(
        RC431_RPC.deleteDraft,
        token,
        {p_client_id:safeClientId,p_scope:safeScope},
      ),
      'M26_RC431_DRAFT_DELETE_INVALID_RESPONSE',
    );
  }

  function coachTemplateWorkspaceBytes(workspace){
    let serialized;
    try{serialized=JSON.stringify(workspace);}
    catch{throw new Error('M26_COACH_TEMPLATE_WORKSPACE_INVALID');}
    if(serialized===undefined)throw new Error('M26_COACH_TEMPLATE_WORKSPACE_INVALID');
    return typeof TextEncoder==='function'
      ?new TextEncoder().encode(serialized).length
      :serialized.length;
  }

  function validateCoachTemplateWorkspace(workspace){
    if(
      !workspace||
      typeof workspace!=='object'||
      Array.isArray(workspace)||
      workspace.schemaVersion!==COACH_TEMPLATE_SCHEMA_VERSION||
      !Array.isArray(workspace.templates)||
      workspace.templates.length>20||
      coachTemplateWorkspaceBytes(workspace)>COACH_TEMPLATE_MAX_BYTES
    ){
      throw new Error('M26_COACH_TEMPLATE_WORKSPACE_INVALID');
    }
    return workspace;
  }

  function normalizeCoachTemplateResult(result,code){
    const item=Array.isArray(result)?result[0]:result;
    if(!item||typeof item!=='object'||Array.isArray(item)||item.ok!==true)throw new Error(code);
    const revision=Number(item.revision||0);
    if(!Number.isInteger(revision)||revision<0)throw new Error(code);
    if(item.found===true)validateCoachTemplateWorkspace(item.workspace);
    if(item.conflict===true&&item.found===true)validateCoachTemplateWorkspace(item.workspace);
    return Object.freeze({...item,revision});
  }

  async function getSessionTemplateWorkspace(token){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const result=await request(
      '/rest/v1/rpc/'+COACH_TEMPLATE_RPC.get,
      {method:'POST',token,body:'{}'},
    );
    const item=normalizeCoachTemplateResult(
      result,
      'M26_COACH_TEMPLATE_GET_INVALID_RESPONSE',
    );
    if(item.found!==true&&item.found!==false)throw new Error('M26_COACH_TEMPLATE_GET_INVALID_RESPONSE');
    return item;
  }

  async function upsertSessionTemplateWorkspace(token,{workspace,remoteRevision=0}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const safeWorkspace=validateCoachTemplateWorkspace(workspace);
    const revision=Math.max(0,Number(remoteRevision)||0);
    if(!Number.isInteger(revision))throw new Error('M26_COACH_TEMPLATE_REVISION_INVALID');
    const body=JSON.stringify({
      p_payload:{
        workspace:safeWorkspace,
        remoteRevision:revision,
      },
    });
    if(body.length>950000)throw new Error('M26_COACH_TEMPLATE_WORKSPACE_INVALID');
    const result=await request(
      '/rest/v1/rpc/'+COACH_TEMPLATE_RPC.upsert,
      {method:'POST',token,body},
    );
    const item=normalizeCoachTemplateResult(
      result,
      'M26_COACH_TEMPLATE_SAVE_INVALID_RESPONSE',
    );
    if(item.saved===true&&item.conflict===true)throw new Error('M26_COACH_TEMPLATE_SAVE_INVALID_RESPONSE');
    if(item.saved!==true&&item.conflict!==true)throw new Error('M26_COACH_TEMPLATE_SAVE_INVALID_RESPONSE');
    return item;
  }

  async function iriDraftRpc(name,token,params={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    if(!Object.values(IRI_DRAFT_RPC).includes(name))throw new Error('M26_IRI_DRAFT_RPC_NOT_ALLOWED');
    return request('/rest/v1/rpc/'+name,{method:'POST',token,body:JSON.stringify(params)});
  }

  function normalizeIriDraftId(value,code){
    const id=String(value||'').trim();
    if(!UUID_PATTERN.test(id))throw new Error(code);
    return id;
  }

  async function getIriDraft(token,clientId,assessmentId){
    const safeClientId=normalizeIriDraftId(clientId,'M26_IRI_DRAFT_CLIENT_INVALID');
    const safeAssessmentId=normalizeIriDraftId(assessmentId,'M26_IRI_DRAFT_ASSESSMENT_INVALID');
    const item=await iriDraftRpc(IRI_DRAFT_RPC.get,token,{
      p_client_id:safeClientId,
      p_assessment_id:safeAssessmentId,
    });
    const result=Array.isArray(item)?item[0]:item;
    if(!result||typeof result!=='object'||result.ok!==true)throw new Error('M26_IRI_DRAFT_GET_INVALID_RESPONSE');
    if(result.found===true&&(!result.draft||typeof result.draft!=='object'||Array.isArray(result.draft)))throw new Error('M26_IRI_DRAFT_GET_INVALID_RESPONSE');
    return Object.freeze({...result});
  }

  async function upsertIriDraft(token,payload={}){
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('M26_IRI_DRAFT_PAYLOAD_INVALID');
    const clientId=normalizeIriDraftId(payload.clientId,'M26_IRI_DRAFT_CLIENT_INVALID');
    const assessmentId=normalizeIriDraftId(payload.assessmentId,'M26_IRI_DRAFT_ASSESSMENT_INVALID');
    if(!payload.draft||typeof payload.draft!=='object'||Array.isArray(payload.draft))throw new Error('M26_IRI_DRAFT_PAYLOAD_INVALID');
    const safePayload={
      clientId,
      assessmentId,
      revision:Math.max(0,Number(payload.revision)||0),
      remoteRevision:Math.max(0,Number(payload.remoteRevision)||0),
      draft:payload.draft,
    };
    const body=JSON.stringify({p_payload:safePayload});
    if(body.length<20||body.length>125000)throw new Error('M26_IRI_DRAFT_PAYLOAD_INVALID');
    const item=await iriDraftRpc(IRI_DRAFT_RPC.upsert,token,{p_payload:safePayload});
    const result=Array.isArray(item)?item[0]:item;
    if(!result||typeof result!=='object'||result.ok!==true)throw new Error('M26_IRI_DRAFT_SAVE_INVALID_RESPONSE');
    if(result.conflict===true){
      if(!Number.isInteger(Number(result.revision))||Number(result.revision)<0)throw new Error('M26_IRI_DRAFT_CONFLICT_INVALID_RESPONSE');
      if(result.draft!==null&&(!result.draft||typeof result.draft!=='object'||Array.isArray(result.draft)))throw new Error('M26_IRI_DRAFT_CONFLICT_INVALID_RESPONSE');
      return Object.freeze({...result,saved:false,conflict:true,revision:Number(result.revision)});
    }
    if(result.saved!==true||!UUID_PATTERN.test(String(result.id||''))||!Number.isInteger(Number(result.revision))||Number(result.revision)<1)throw new Error('M26_IRI_DRAFT_SAVE_INVALID_RESPONSE');
    return Object.freeze({...result,conflict:false,revision:Number(result.revision)});
  }

  async function deleteIriDraft(token,clientId,assessmentId){
    const safeClientId=normalizeIriDraftId(clientId,'M26_IRI_DRAFT_CLIENT_INVALID');
    const safeAssessmentId=normalizeIriDraftId(assessmentId,'M26_IRI_DRAFT_ASSESSMENT_INVALID');
    const item=await iriDraftRpc(IRI_DRAFT_RPC.delete,token,{
      p_client_id:safeClientId,
      p_assessment_id:safeAssessmentId,
    });
    const result=Array.isArray(item)?item[0]:item;
    if(!result||typeof result!=='object'||result.ok!==true)throw new Error('M26_IRI_DRAFT_DELETE_INVALID_RESPONSE');
    return Object.freeze({...result});
  }

  async function rc44Rpc(name,token,params={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    if(!Object.values(RC44_RPC).includes(name))throw new Error('M26_RC44_RPC_NOT_ALLOWED');
    return request('/rest/v1/rpc/'+name,{method:'POST',token,body:JSON.stringify(params)});
  }

  function normalizeRc44Result(result,code){
    const item=Array.isArray(result)?result[0]:result;
    if(!item||typeof item!=='object'||item.ok!==true)throw new Error(code);
    return Object.freeze({...item});
  }

  async function wearableHealth(token){
    if(!token)throw new Error('M26_RC44_HEALTH_AUTH_REQUIRED');
    const result=await request('/rest/v1/rpc/'+RC44_RPC.health,{method:'POST',token,body:'{}'});
    const item=normalizeRc44Result(result,'M26_RC44_HEALTH_INVALID_RESPONSE');
    if(item.ready!==true||item.version!=='RC44'||item.environment!==runtime.environment)throw new Error('M26_RC44_BACKEND_NOT_READY');
    return item;
  }

  async function wearableBootstrap(token){
    const item=normalizeRc44Result(
      await rc44Rpc(RC44_RPC.bootstrap,token,{}),
      'M26_RC44_BOOTSTRAP_INVALID_RESPONSE',
    );
    if(item.ready!==true||item.version!=='RC44')throw new Error('M26_RC44_BACKEND_NOT_READY');
    if(!Array.isArray(item.connections)||!Array.isArray(item.dailySummaries)||!Array.isArray(item.consents))throw new Error('M26_RC44_BOOTSTRAP_INVALID_RESPONSE');
    return item;
  }

  async function importWearableSummaries(token,payload={}){
    if(!payload||typeof payload!=='object'||!Array.isArray(payload.records)||payload.records.length<1||payload.records.length>250)throw new Error('M26_RC44_IMPORT_PAYLOAD_INVALID');
    const body=JSON.stringify({p_payload:{records:payload.records}});
    if(body.length<20||body.length>900000)throw new Error('M26_RC44_IMPORT_PAYLOAD_INVALID');
    return normalizeRc44Result(
      await rc44Rpc(
        RC44_RPC.importSummaries,
        token,
        {p_payload:{records:payload.records}},
      ),
      'M26_RC44_IMPORT_INVALID_RESPONSE',
    );
  }

  async function upsertWearableConnection(token,payload={}){
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('M26_RC44_CONNECTION_PAYLOAD_INVALID');
    return normalizeRc44Result(
      await rc44Rpc(
        RC44_RPC.upsertConnection,
        token,
        {p_payload:payload},
      ),
      'M26_RC44_CONNECTION_INVALID_RESPONSE',
    );
  }

  async function revokeWearableConnection(token,provider,deleteData=false){
    const value=String(provider||'').trim().toLowerCase();
    if(!value)throw new Error('M26_WEARABLE_PROVIDER_UNKNOWN');
    return normalizeRc44Result(
      await rc44Rpc(
        RC44_RPC.revokeConnection,
        token,
        {
          p_provider:value,
          p_delete_data:Boolean(deleteData),
        },
      ),
      'M26_RC44_REVOKE_INVALID_RESPONSE',
    );
  }

  async function deleteWearableData(token){
    return normalizeRc44Result(
      await rc44Rpc(
        RC44_RPC.deleteAll,
        token,
        {},
      ),
      'M26_RC44_DELETE_INVALID_RESPONSE',
    );
  }

  // Client-consented native reading is still QA-only. The authenticated
  // transport may request a grant for Health Connect exclusively from the
  // exact Canary origin/project; production remains file-only.
  function assertConnected360ConsentProvider(provider){
    if(provider==='normalized_file')return;
    if(provider==='health_connect'&&runtime.qaOnly===true
      &&runtime.host==='m26-canary.iberfit.cl'
      &&runtime.projectRef===M26_QA_PROJECT_REF)return;
    throw new Error('M26_CONNECTED360_CLIENT_FILE_REQUIRED');
  }

  async function wearableAuthorizationStatus(token,provider='normalized_file'){
    if(!token)throw new Error('M26_CONNECTED360_CLIENT_FILE_REQUIRED');
    assertConnected360ConsentProvider(provider);
    const data=await request('/rest/v1/rpc/'+CONNECTED360_RPC.authorizationStatus,{
      method:'POST',token,body:JSON.stringify({p_provider:provider}),
    });
    const result=Array.isArray(data)?data[0]:data;
    if(!result||typeof result!=='object'||!Number.isSafeInteger(result.revocationCursor)
      ||(result.grantId!=null&&typeof result.grantId!=='string'))
      throw new Error('M26_CONNECTED360_STATUS_INVALID_RESPONSE');
    return Object.freeze({...result});
  }
  async function reauthorizeWearable(token,{provider='normalized_file',expectedCursor,expectedGrant=null,scopes=[]}={}){
    const nativeQaScopes=runtime.qaOnly===true&&runtime.canary===true
      &&runtime.projectRef===M26_QA_PROJECT_REF&&provider==='health_connect';
    if(!token||!Number.isSafeInteger(expectedCursor)
      ||expectedCursor<0||!Array.isArray(scopes)||!scopes.length
      ||scopes.length>(nativeQaScopes?9:7))
      throw new Error('M26_CONNECTED360_REAUTHORIZE_INVALID');
    assertConnected360ConsentProvider(provider);
    const validMetrics=new Set(['steps','activeMinutes','sleepMinutes',
      'restingHeartRate','hrvMs','activeEnergyKcal','workoutMinutes']);
    if(nativeQaScopes){
      validMetrics.add('generalHeartRate');
      validMetrics.add('exerciseSessions');
    }
    if(scopes.some(scope=>!validMetrics.has(scope))
      ||new Set(scopes).size!==scopes.length)
      throw new Error('M26_CONNECTED360_REAUTHORIZE_INVALID');
    const data=await request('/rest/v1/rpc/'+CONNECTED360_RPC.reauthorize,{
      method:'POST',token,body:JSON.stringify({
        p_provider:provider,p_expected_cursor:expectedCursor,
        p_expected_grant:expectedGrant,p_scopes:scopes,
      }),
    });
    const result=normalizeRc44Result(data,'M26_CONNECTED360_REAUTHORIZE_INVALID_RESPONSE');
    if(typeof result.grantId!=='string')throw new Error('M26_CONNECTED360_REAUTHORIZE_INVALID_RESPONSE');
    return result;
  }
  async function importWearableAuthorized(token,grantId,payload={}){
    if(!token||!grantId||!Array.isArray(payload.records)
      ||!payload.records.length||payload.records.length>250)
      throw new Error('M26_CONNECTED360_IMPORT_INVALID');
    const data=await request('/rest/v1/rpc/'+CONNECTED360_RPC.importAuthorized,{
      method:'POST',token,body:JSON.stringify({
        p_grant_id:grantId,p_payload:{records:payload.records},
      }),
    });
    return normalizeRc44Result(data,'M26_CONNECTED360_IMPORT_INVALID_RESPONSE');
  }

  // Connected360 QA only. A server-side read-only preflight is required
  // before the explicitly authorized v44 native import. This never writes v45.
  async function validateConnected360QaNativePreview(token,grantId,payload={}){
    if(runtime.qaOnly!==true||runtime.canary!==true)
      throw new Error('M26_HEALTH_QA_PREFLIGHT_PRODUCTION_DENIED');
    if(!token||!UUID_PATTERN.test(String(grantId||''))||
      !Array.isArray(payload?.records)||payload.records.length<1||
      payload.records.length>7)
      throw new Error('M26_HEALTH_QA_PREFLIGHT_INVALID');
    const requestBody=JSON.stringify({
      p_grant_id:grantId,p_payload:{records:payload.records},
    });
    if(requestBody.length>24000)throw new Error('M26_HEALTH_QA_PREFLIGHT_INVALID');
    const data=await request('/rest/v1/rpc/'+CONNECTED360_RPC.validateQaPreview,{
      method:'POST',token,body:requestBody,
    });
    const result=Array.isArray(data)?data[0]:data;
    if(!result||result.ok!==true||
      result.validated!==payload.records.length||
      result.persisted!==false||result.automatic!==false||
      result.sourceTimeVerified!==false||
      result.sourceIdentityVerified!==false||
      result.provider!=='health_connect')
      throw new Error('M26_HEALTH_QA_PREFLIGHT_INVALID_RESPONSE');
    return Object.freeze({...result});
  }

  // Explicit QA-only V45 persistence: never available to the production
  // runtime, never used by passive sync or an unconfirmed Android read.
  // Backend rechecks the real JWT, consent, scopes and revocation under lock.
  async function importConnected360QaV45(token,grantId,payload={}){
    if(runtime.qaOnly!==true||runtime.canary!==true
      ||runtime.projectRef!==M26_QA_PROJECT_REF)
      throw new Error('M26_HEALTH_V45_PRODUCTION_DENIED');
    if(!token||!UUID_PATTERN.test(String(grantId||''))
      ||!Array.isArray(payload?.records)||payload.records.length<1
      ||payload.records.length>7)
      throw new Error('M26_HEALTH_V45_IMPORT_INVALID');
    const body=JSON.stringify({
      p_grant_id:grantId,p_payload:{records:payload.records},
    });
    if(body.length>24000)throw new Error('M26_HEALTH_V45_IMPORT_INVALID');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.importQaV45,{
      method:'POST',token,body,
    });
    const result=Array.isArray(raw)?raw[0]:raw;
    const inserted=Number(result?.inserted),updated=Number(result?.updated);
    const unchanged=Number(result?.unchanged);
    if(result?.ok!==true||result.persisted!==true||
      result.automatic!==false||result.provider!=='health_connect'||
      result.sourceTimeVerified!==false||result.sourceIdentityVerified!==false||
      [inserted,updated,unchanged].some(n=>!Number.isInteger(n)||n<0)||
      inserted+updated+unchanged!==payload.records.length||
      Number(result.count)!==payload.records.length)
      throw new Error('M26_HEALTH_V45_IMPORT_RESPONSE_INVALID');
    return Object.freeze({...result});
  }

  async function extendConnected360QaV46Grant(token,{
    provider='health_connect',expectedGrant,expectedCursor,scopes=[],
  }={}){
    if(runtime.qaOnly!==true||runtime.canary!==true
      ||runtime.projectRef!==M26_QA_PROJECT_REF
      ||provider!=='health_connect')
      throw new Error('M26_HEALTH_V46_PRODUCTION_DENIED');
    if(!token||!UUID_PATTERN.test(String(expectedGrant||''))
      ||!Number.isSafeInteger(expectedCursor)||expectedCursor<0
      ||!Array.isArray(scopes)||!scopes.length||scopes.length>2
      ||new Set(scopes).size!==scopes.length
      ||scopes.some(v=>!['generalHeartRate','exerciseSessions'].includes(v)))
      throw new Error('M26_V46_QA_SCOPE_EXTENSION_INVALID');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.extendQaV46,{
      method:'POST',token,body:JSON.stringify({
        p_expected_grant:expectedGrant,
        p_expected_cursor:expectedCursor,
        p_scopes:scopes,
      }),
    });
    const value=Array.isArray(raw)?raw[0]:raw;
    if(value?.ok!==true||value.provider!=='health_connect'
      ||value.grantId!==expectedGrant
      ||value.revocationCursor!==expectedCursor
      ||!Array.isArray(value.scopes)
      ||scopes.some(metric=>!value.scopes.includes(metric)))
      throw new Error('M26_V46_QA_SCOPE_EXTENSION_RESPONSE_INVALID');
    return Object.freeze({...value});
  }

  // Explicitly selected categories only, from an authenticated Canary owner.
  // Never exposed by production runtime, automated foreground sync or Android native code.
  async function importConnected360QaV46(token,grantId,payload={}){
    if(runtime.qaOnly!==true||runtime.canary!==true
      ||runtime.projectRef!==M26_QA_PROJECT_REF)
      throw new Error('M26_HEALTH_V46_PRODUCTION_DENIED');
    const heartRateDaily=payload?.heartRateDaily;
    const exerciseEvidence=payload?.exerciseEvidence;
    if(!token||!UUID_PATTERN.test(String(grantId||''))||
       payload?.schema!=='iberfit.connected360.qa.v46.explicit.v1'
       ||!Array.isArray(heartRateDaily)||!Array.isArray(exerciseEvidence)
       ||heartRateDaily.length>7||exerciseEvidence.length>20
       ||heartRateDaily.length+exerciseEvidence.length<1)
      throw new Error('M26_HEALTH_V46_IMPORT_INVALID');
    const body=JSON.stringify({
      p_grant_id:grantId,p_payload:{
        schema:payload.schema,heartRateDaily,exerciseEvidence,
      },
    });
    if(body.length>48000)throw new Error('M26_HEALTH_V46_IMPORT_INVALID');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.importQaV46,{
      method:'POST',token,body,
    });
    const result=Array.isArray(raw)?raw[0]:raw;
    const inserted=Number(result?.inserted),updated=Number(result?.updated);
    const unchanged=Number(result?.unchanged);
    if(result?.ok!==true||result.persisted!==true||
       result.automatic!==false||
       result.sourceIdentityVerified!==false||
       result.automaticSyncCertified!==false||
       [inserted,updated,unchanged].some(n=>!Number.isInteger(n)||n<0)||
       inserted+updated+unchanged!==heartRateDaily.length+exerciseEvidence.length)
      throw new Error('M26_HEALTH_V46_IMPORT_RESPONSE_INVALID');
    return Object.freeze({...result});
  }

  // Production native Android only. Backend independently checks active
  // membership, owner, grant cursor, category consent and rollout kill switch.
  // No token or secret is ever transmitted into the Android native bridge.
  function assertConnected360Production(){
    if(runtime.qaOnly!==false||
       runtime.projectRef!==M26_PRODUCTION_PROJECT_REF||
       runtime.environment!=='production')
      throw new Error('M26_V46_PRODUCTION_RUNTIME_REQUIRED');
  }
  // Only an explicitly enabled certification harness on the exact QA project
  // can invoke candidate Apple RPCs. No production or automatic retry.
  function connected360AndroidDetailCandidateAvailable(){
    return dependencies.connected360AndroidDetailCandidate===true&&runtime.qaOnly===true&&runtime.canary===true
      &&runtime.projectRef===M26_QA_PROJECT_REF&&runtime.url===M26_QA_SUPABASE_ORIGIN;
  }
  function assertAndroidDetailCandidate(token){
    if(!connected360AndroidDetailCandidateAvailable())throw Error('M26_V60_ANDROID_CANDIDATE_QA_ONLY');
    if(typeof token!=='string'||!token.trim())throw Error('M26_AUTH_REQUIRED');
  }
  function connected360AppleCandidateAvailable(){
    return dependencies.connected360AppleCandidate===true&&runtime.qaOnly===true&&runtime.canary===true
      &&runtime.projectRef===M26_QA_PROJECT_REF&&runtime.url===M26_QA_SUPABASE_ORIGIN;
  }
  // An explicit certification harness, never a runtime flag from the browser.
  function connected360DocumentCandidateAvailable(){
    return dependencies.connected360DocumentCandidate===true&&runtime.qaOnly===true&&runtime.canary===true
      &&runtime.projectRef===M26_QA_PROJECT_REF&&runtime.url===M26_QA_SUPABASE_ORIGIN;
  }
  const documentUuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value);
  const documentSha=value=>typeof value==='string'&&/^[0-9a-f]{64}$/u.test(value);
  function assertDocumentCandidate(token){
    if(!connected360DocumentCandidateAvailable())throw Error('GX_DOCUMENT_CANDIDATE_QA_ONLY');
    if(typeof token!=='string'||!token.trim())throw Error('M26_AUTH_REQUIRED');
  }
  async function connected360DocumentCandidateRequest(token,{reportId,clientId,reportRevision,provider}={},{signal}={}){
    assertDocumentCandidate(token);
    if(!documentUuid(reportId)||!documentUuid(clientId)||!Number.isSafeInteger(reportRevision)||reportRevision<1||reportRevision>2147483647||!['apple_health','health_connect'].includes(provider))throw Error('GX_DOCUMENT_ARGUMENTS_INVALID');
    const raw=await request('/rest/v1/rpc/iberfit_gx_document_request_v1',{method:'POST',token,body:JSON.stringify({p_report:reportId,p_provider:provider,p_expected_revision:reportRevision}),signal});
    return verifyConnected360DocumentCoachReceipt(raw,{reportId,clientId,reportRevision,provider});
  }
  // Explicit candidate transition only. Never retry an ambiguous write.
  async function connected360DocumentCandidateTransition(token,{reportId,requestId,operationId,reportRevision,action,previewConfirmed=false}={},{signal}={}){
    assertDocumentCandidate(token);
    if(!documentUuid(reportId)||!documentUuid(requestId)||!documentUuid(operationId)||!Number.isSafeInteger(reportRevision)||reportRevision<1||reportRevision>2147483646||!['approve','publish'].includes(action)||typeof previewConfirmed!=='boolean'||(action==='publish'&&previewConfirmed!==true))throw Error('GX_DOCUMENT_ARGUMENTS_INVALID');
    const raw=await request('/rest/v1/rpc/iberfit_gx_document_transition_v1',{method:'POST',token,body:JSON.stringify({p_report:reportId,p_request:requestId,p_expected_revision:reportRevision,p_operation:operationId,p_action:action,p_preview_confirmed:previewConfirmed}),signal});
    return verifyConnected360DocumentTransitionReceipt(raw,{reportId,requestId,operationId,reportRevision,action});
  }
  async function connected360DocumentCandidateInbox(token,clientId,after=null,{signal}={}){
    assertDocumentCandidate(token);
    if(!documentUuid(clientId)||(after!==null&&!documentUuid(after)))throw Error('GX_DOCUMENT_ARGUMENTS_INVALID');
    const raw=await request('/rest/v1/rpc/iberfit_gx_document_inbox_v1',{method:'POST',token,body:JSON.stringify({p_after:after}),signal});
    return verifyConnected360DocumentInbox(raw,{clientId,after});
  }
  async function connected360DocumentCandidateReview(token,clientId,requestId,preview,{signal}={}){
    assertDocumentCandidate(token);
    if(!documentUuid(clientId)||!documentUuid(requestId)||typeof preview!=='boolean')throw Error('GX_DOCUMENT_ARGUMENTS_INVALID');
    const raw=await request('/rest/v1/rpc/iberfit_gx_document_review_v1',{method:'POST',token,body:JSON.stringify({p_request:requestId,p_preview:preview}),signal});
    const result=verifyConnected360DocumentReview(raw,{clientId,requestId});
    if(preview!==(result.preview!==null))throw Error('GX_DOCUMENT_REVIEW_INVALID');
    return result;
  }
  async function connected360DocumentCandidateDecide(token,params,{signal}={}){
    assertDocumentCandidate(token);
    const keys=['p_request','p_expected_revision','p_operation','p_decision','p_draft_sha','p_evidence_sha'];
    if(!params||typeof params!=='object'||Array.isArray(params)||Object.keys(params).length!==keys.length||!keys.every(k=>Object.hasOwn(params,k))
       ||!documentUuid(params.p_request)||!documentUuid(params.p_operation)||!documentSha(params.p_draft_sha)||!documentSha(params.p_evidence_sha)
       ||!['accepted','declined','withdrawn'].includes(params.p_decision)||params.p_expected_revision!==(params.p_decision==='withdrawn'?1:0))throw Error('GX_DOCUMENT_ARGUMENTS_INVALID');
    const command=Object.fromEntries(keys.map(key=>[key,params[key]]));
    const raw=await request('/rest/v1/rpc/iberfit_gx_document_decide_v1',{method:'POST',token,body:JSON.stringify(command),signal});
    return verifyConnected360DocumentDecisionReceipt(raw,command);
  }
  function assertAppleExerciseCandidate(token){
    if(!connected360AppleCandidateAvailable())
      throw Error('M26_V54_APPLE_CANDIDATE_QA_ONLY');
    if(typeof token!=='string'||!token)throw Error('M26_AUTH_REQUIRED');
  }
  function appleCandidateResponse(raw){
    if(Array.isArray(raw)){if(raw.length!==1)throw Error('M26_V54_APPLE_IMPORT_CONTRACT_INVALID');return raw[0];}
    return raw;
  }
  async function connected360AppleCandidateStatus(token,{signal}={}){
    assertAppleExerciseCandidate(token);
    return verifyAppleExerciseStatus(appleCandidateResponse(await request('/rest/v1/rpc/m26_wearable_v53_apple_exercise_status_v1',{method:'POST',token,body:'{}',signal})));
  }
  async function authorizeConnected360AppleCandidate(token,status,{confirmed=false,signal}={}){
    assertAppleExerciseCandidate(token);
    const params=appleExerciseConsentParams(status,{confirmed});
    return verifyAppleExerciseConsentReceipt(appleCandidateResponse(await request('/rest/v1/rpc/m26_wearable_v53_authorize_apple_exercise_v1',{method:'POST',token,body:JSON.stringify(params),signal})),params);
  }
  async function importConnected360AppleCandidate(token,status,payload,{signal}={}){
    assertAppleExerciseCandidate(token);
    const params=appleExerciseImportParams(status,payload);
    return verifyAppleExerciseImportReceipt(appleCandidateResponse(await request('/rest/v1/rpc/m26_wearable_v54_import_apple_exercise_v1',{method:'POST',token,body:JSON.stringify(params),signal})),params);
  }
  async function connected360AppleCandidateHistory(token,cursor=null,{signal}={}){
    assertAppleExerciseCandidate(token);
    const params=connected360ActivityPageParams(cursor);
    const raw=await request('/rest/v1/rpc/m26_wearable_v55_apple_owner_history_v1',{method:'POST',token,body:JSON.stringify(params),signal});
    return connected360AppleActivityPage(appleCandidateResponse(raw),{cursor});
  }
  // Owner-only dual certification: both independent provider harnesses
  // must be explicitly enabled. This does not weaken the production guard.
  function connected360DualOwnerCandidateAvailable(){
    return connected360AppleCandidateAvailable()&&connected360AndroidDetailCandidateAvailable();
  }
  async function connected360AndroidCandidateOwnerHistory(token,cursor=null,{signal}={}){
    if(!connected360DualOwnerCandidateAvailable())throw Error('M26_V61_DUAL_OWNER_QA_ONLY');
    assertAndroidDetailCandidate(token);
    const params=connected360ActivityPageParams(cursor);
    const raw=await appleCandidateScopedRpc(CONNECTED360_RPC.prodActivityPage,token,params,signal);
    return connected360ActivityPage(raw,{cursor});
  }
  // Each caller retains its own QA gate, endpoint and purpose validator.
  async function appleCandidateScopedRpc(rpc,token,params,signal){
    const raw=await request('/rest/v1/rpc/'+rpc,{method:'POST',token,body:JSON.stringify(params),signal});
    if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
    return appleCandidateResponse(raw);
  }
  // V56 requires the explicit Apple certification harness. These are not
  // exposed through production flags or the legacy Health Connect interface.
  async function connected360AppleCandidateOwnerTrends(token,clientId,days,{signal}={}){
    assertAppleExerciseCandidate(token);
    connected360CoachActivityParams(clientId);
    const params=connected360AppleOwnerTrendParams(days);
    return connected360AppleOwnerTrends(await appleCandidateScopedRpc('m26_wearable_v57_apple_owner_trends_v1',token,params,signal),{clientId,days});
  }
  async function connected360AppleCandidateCoachRecipients(token,clientId,{signal}={}){
    assertAppleExerciseCandidate(token);
    connected360CoachActivityParams(clientId);
    return verifyConnected360AppleCoachRecipients(await appleCandidateScopedRpc('m26_wearable_v56_my_apple_coach_recipients_v1',token,{},signal),{clientId});
  }
  async function setConnected360AppleCandidateCoachConsent(token,decision,{confirmed=false,signal}={}){
    assertAppleExerciseCandidate(token);
    if(confirmed!==true)throw Error('M26_V56_EXPLICIT_CONSENT_REQUIRED');
    const params=connected360CoachConsentParams(decision);
    return verifyConnected360AppleCoachConsentReceipt(await appleCandidateScopedRpc('m26_wearable_v56_set_apple_coach_consent_v1',token,params,signal),params);
  }
  // Explicit, same-project QA certification only. Both RPCs independently
  // enforce the live Coach, assignment, assurance and source consent.
  // Never turn a denial or malformed result into an authorized empty feed.
  function connected360DualCoachCandidateAvailable(){
    return dependencies.connected360DualCoachCandidate===true&&connected360AppleCandidateAvailable();
  }
  async function connected360DualCoachCandidateDays(token,clientId,{signal,stillCurrent}={}){
    if(!connected360DualCoachCandidateAvailable())throw Error('M26_V56_DUAL_CANDIDATE_QA_ONLY');
    assertAppleExerciseCandidate(token);
    const params=connected360CoachActivityParams(clientId);
    const check=()=>{
      if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
      if(typeof stillCurrent!=='function'||stillCurrent()!==true)throw Error('M26_V49_STALE_COACH_SCOPE');
    };
    check();
    const read=async(rpc)=>{
      check();
      const raw=await request('/rest/v1/rpc/'+rpc,{method:'POST',token,body:JSON.stringify(params),signal});
      check();return appleCandidateResponse(raw);
    };
    const results=await Promise.allSettled([
      read(CONNECTED360_RPC.prodCoachDays),read('m26_wearable_v56_apple_coach_exercise_days_v1'),
    ]);
    check();
    if(results.some(result=>result.status!=='fulfilled'))throw Error('M26_V56_DUAL_READ_INCOMPLETE');
    const now=new Date();
    const verified=[verifyConnected360CoachExerciseDays(results[0].value,{clientId,now}),
      verifyConnected360AppleCoachExerciseDays(results[1].value,{clientId,now})];
    check();return Object.freeze(verified);
  }
  async function connected360AppleCandidateCoachExerciseDays(token,clientId,{signal}={}){
    assertAppleExerciseCandidate(token);
    const params=connected360CoachActivityParams(clientId);
    return verifyConnected360AppleCoachExerciseDays(await appleCandidateScopedRpc('m26_wearable_v56_apple_coach_exercise_days_v1',token,params,signal),{clientId});
  }
  async function connected360AppleCandidateCoachTrendRecipients(token,clientId,{signal}={}){
    assertAppleExerciseCandidate(token);
    connected360CoachActivityParams(clientId);
    return verifyConnected360AppleCoachTrendRecipients(await appleCandidateScopedRpc('m26_wearable_v58_my_apple_coach_trend_recipients_v1',token,{},signal),{clientId});
  }
  async function setConnected360AppleCandidateCoachTrendConsent(token,decision,{confirmed=false,signal}={}){
    assertAppleExerciseCandidate(token);
    if(confirmed!==true)throw Error('M26_V58_EXPLICIT_CONSENT_REQUIRED');
    const params=connected360CoachConsentParams(decision);
    return verifyConnected360AppleCoachTrendConsentReceipt(await appleCandidateScopedRpc('m26_wearable_v58_set_apple_coach_trend_consent_v1',token,params,signal),params);
  }
  async function connected360AppleCandidateCoachTrends(token,clientId,days,{signal}={}){
    assertAppleExerciseCandidate(token);
    const params={...connected360CoachActivityParams(clientId),...connected360AppleOwnerTrendParams(days)};
    return verifyConnected360AppleCoachTrends(await appleCandidateScopedRpc('m26_wearable_v58_apple_coach_trends_v1',token,params,signal),{clientId,days});
  }
  async function connected360AppleCandidateCoachDetailRecipients(token,clientId,{signal}={}){
    assertAppleExerciseCandidate(token);
    connected360CoachActivityParams(clientId);
    return verifyConnected360AppleCoachDetailRecipients(await appleCandidateScopedRpc('m26_wearable_v59_my_apple_coach_detail_recipients_v1',token,{},signal),{clientId});
  }
  async function setConnected360AppleCandidateCoachDetailConsent(token,decision,{confirmed=false,signal}={}){
    assertAppleExerciseCandidate(token);
    if(confirmed!==true)throw Error('M26_V59_EXPLICIT_CONSENT_REQUIRED');
    const params=connected360CoachConsentParams(decision);
    return verifyConnected360AppleCoachDetailConsentReceipt(await appleCandidateScopedRpc('m26_wearable_v59_set_apple_coach_detail_consent_v1',token,params,signal),params);
  }
  async function connected360AppleCandidateCoachActivityPage(token,clientId,cursor=null,{signal,stillCurrent}={}){
    assertAppleExerciseCandidate(token);
    const check=()=>{
      if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
      if(typeof stillCurrent!=='function'||stillCurrent()!==true)throw Error('M26_V49_STALE_COACH_SCOPE');
    };
    check();
    if(cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!Object.hasOwn(cursor,'id')||!Object.hasOwn(cursor,'startedAt')))throw Error('M26_V59_APPLE_COACH_DETAIL_INVALID');
    const params={...connected360CoachActivityParams(clientId),...connected360ActivityPageParams(cursor)};
    const raw=await appleCandidateScopedRpc('m26_wearable_v59_apple_coach_activity_page_v1',token,params,signal);
    check();
    const page=connected360AppleCoachActivityPage(raw,{clientId,cursor});
    check();return page;
  }
  async function connected360AndroidCandidateCoachDetailRecipients(token,clientId,{signal}={}){
    assertAndroidDetailCandidate(token);
    connected360CoachActivityParams(clientId);
    return verifyConnected360AndroidCoachDetailRecipients(await appleCandidateScopedRpc('m26_wearable_v60_my_android_coach_detail_recipients_v1',token,{},signal),{clientId});
  }
  async function setConnected360AndroidCandidateCoachDetailConsent(token,decision,{confirmed=false,signal}={}){
    assertAndroidDetailCandidate(token);
    if(confirmed!==true)throw Error('M26_V60_EXPLICIT_CONSENT_REQUIRED');
    const params=connected360CoachConsentParams(decision);
    return verifyConnected360AndroidCoachDetailConsentReceipt(await appleCandidateScopedRpc('m26_wearable_v60_set_android_coach_detail_consent_v1',token,params,signal),params);
  }
  async function connected360AndroidCandidateCoachActivityPage(token,clientId,cursor=null,{signal,stillCurrent}={}){
    assertAndroidDetailCandidate(token);
    const check=()=>{
      if(signal?.aborted)throw Error('M26_REQUEST_CANCELLED');
      if(typeof stillCurrent!=='function'||stillCurrent()!==true)throw Error('M26_V49_STALE_COACH_SCOPE');
    };
    check();
    if(cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!Object.hasOwn(cursor,'id')||!Object.hasOwn(cursor,'startedAt')))throw Error('M26_V60_ANDROID_COACH_DETAIL_INVALID');
    const params={...connected360CoachActivityParams(clientId),...connected360ActivityPageParams(cursor)};
    const raw=await appleCandidateScopedRpc('m26_wearable_v60_android_coach_activity_page_v1',token,params,signal);
    check();
    const page=connected360AndroidCoachActivityPage(raw,{clientId,cursor});
    check();return page;
  }
  async function connected360AndroidCandidateCoachExerciseDays(token,clientId,{signal}={}){
    assertAndroidDetailCandidate(token);
    const params=connected360CoachActivityParams(clientId);
    return verifyConnected360CoachExerciseDays(await appleCandidateScopedRpc(CONNECTED360_RPC.prodCoachDays,token,params,signal),{clientId});
  }
  async function connected360DailyProduction(token){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodDailySummary,{
      method:'POST',token,body:'{}',
    });
    const daily=Array.isArray(raw)?raw[0]:raw;
    if(daily?.ok!==true||daily.provider!=='health_connect'
      ||daily.sourceIdentityVerified!==false||!Array.isArray(daily.dailyHealth)
      ||daily.dailyHealth.length>7)
      throw new Error('M26_V47_PRODUCTION_SUMMARY_INVALID');
    return Object.freeze({...daily,dailyHealth:Object.freeze([...daily.dailyHealth])});
  }
  async function connected360ProductionSummary(token){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodSummary,{
      method:'POST',token,body:'{}',
    });
    const r=Array.isArray(raw)?raw[0]:raw;
    if(r?.ok!==true||r.provider!=='health_connect'
      ||!Array.isArray(r.heartRateDaily)||!Array.isArray(r.exerciseEvidence)
      ||r.heartRateDaily.length>7||r.exerciseEvidence.length>10
      ||r.restingHeartRate!==null||r.clinicalInterpretation!==false)
      throw new Error('M26_V46_PRODUCTION_SUMMARY_INVALID');
    const daily=await connected360DailyProduction(token);
    return Object.freeze({...r,dailyHealth:daily.dailyHealth});
  }
  // Only an explicit user history action calls this RPC; recent summary and
  // automatic synchronization retain their previous request budget.
  async function connected360ProductionActivityPage(token,cursor=null){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=connected360ActivityPageParams(cursor);
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodActivityPage,{
      method:'POST',token,body:JSON.stringify(params),
    });
    return connected360ActivityPage(Array.isArray(raw)?raw[0]:raw,{cursor});
  }
  // Explicit calls only: do not invoke from boot, polling or automatic sync.
  // Consumers must wait for the certified backend capability; these methods
  // are not themselves an authorization grant.
  async function connected360ProductionCoachExerciseDays(token,clientId){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=connected360CoachActivityParams(clientId);
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodCoachDays,{
      method:'POST',token,body:JSON.stringify(params),
    });
    return verifyConnected360CoachExerciseDays(Array.isArray(raw)?raw[0]:raw,{clientId});
  }
  async function connected360ProductionCoachRecipients(token,clientId){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    connected360CoachActivityParams(clientId);
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodCoachRecipients,{
      method:'POST',token,body:'{}',
    });
    return verifyConnected360CoachRecipients(Array.isArray(raw)?raw[0]:raw,{clientId});
  }
  async function connected360ProductionCoachConsentStatus(token,coachId){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodCoachConsentStatus,{
      method:'POST',token,body:JSON.stringify(connected360CoachConsentStatusParams(coachId)),
    });
    return verifyConnected360CoachConsentStatus(Array.isArray(raw)?raw[0]:raw);
  }
  async function setConnected360ProductionCoachConsent(token,decision){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const params=connected360CoachConsentParams(decision);
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodCoachConsentSet,{
      method:'POST',token,body:JSON.stringify(params),
    });
    return verifyConnected360CoachConsentReceipt(Array.isArray(raw)?raw[0]:raw,params);
  }
  async function connected360ProductionCapabilities(token){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodCapabilities,{
      method:'POST',token,body:'{}',
    });
    const value=Array.isArray(raw)?raw[0]:raw;
    if(value?.ok!==true||value.provider!=='health_connect'
      ||value.nativeAndroidOnly!==true
      ||typeof value.serverEnabled!=='boolean'
      ||value.schema!=='iberfit.connected360.v46.ingest.v1')
      throw new Error('M26_V46_PRODUCTION_CAPABILITY_RESPONSE_INVALID');
    return Object.freeze({...value});
  }
  // Explicit production read path. Do not relax the legacy file-only/Canary
  // provider gate: that API is also used by manual imports and QA consent.
  // The backend independently authorizes the signed-in client and restricts
  // this response to its own health_connect grant and revocation cursor.
  async function connected360ProductionAuthorizationStatus(token){
    assertConnected360Production();
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.authorizationStatus,{
      method:'POST',token,body:JSON.stringify({p_provider:'health_connect'}),
    });
    const value=Array.isArray(raw)?raw[0]:raw;
    const supported=new Set(['generalHeartRate','exerciseSessions',
      'steps','sleepMinutes','restingHeartRate']);
    if(!value||typeof value!=='object'||value.provider!=='health_connect'
      ||typeof value.authorized!=='boolean'
      ||!Number.isSafeInteger(value.revocationCursor)||value.revocationCursor<0
      ||(value.grantId!==null&&value.grantId!==undefined
        &&!UUID_PATTERN.test(String(value.grantId)))
      ||!Array.isArray(value.scopes)||value.scopes.length>16
      ||new Set(value.scopes).size!==value.scopes.length
      ||value.scopes.some(v=>typeof v!=='string'||v.length>80)
      ||(value.authorized===true&&!UUID_PATTERN.test(String(value.grantId||''))))
      throw new Error('M26_V46_PRODUCTION_AUTHORIZATION_STATUS_INVALID');
    return Object.freeze({...value,
      scopes:Object.freeze(value.scopes.filter(v=>supported.has(v)))});
  }
  async function authorizeConnected360Production(token,{
    expectedGrant=null,expectedCursor,scopes=[],
  }={}){
    assertConnected360Production();
    if(!token||(expectedGrant!==null&&!UUID_PATTERN.test(String(expectedGrant)))
      ||!Number.isSafeInteger(expectedCursor)||expectedCursor<0
      ||!Array.isArray(scopes)||scopes.length<1||scopes.length>5
      ||new Set(scopes).size!==scopes.length
      ||scopes.some(v=>!['generalHeartRate','exerciseSessions',
        'steps','sleepMinutes','restingHeartRate'].includes(v)))
      throw new Error('M26_V46_PRODUCTION_CONSENT_INVALID');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodAuthorize,{
      method:'POST',token,body:JSON.stringify({
        p_expected_grant:expectedGrant,p_expected_cursor:expectedCursor,
        p_scopes:scopes,
      }),
    });
    const r=Array.isArray(raw)?raw[0]:raw;
    if(r?.ok!==true||r.provider!=='health_connect'
      ||!UUID_PATTERN.test(String(r.grantId||''))
      ||r.revocationCursor!==expectedCursor
      ||!Array.isArray(r.scopes)||scopes.some(v=>!r.scopes.includes(v)))
      throw new Error('M26_V46_PRODUCTION_CONSENT_RESPONSE_INVALID');
    return Object.freeze({...r});
  }
  async function importConnected360Production(token,grantId,payload={}){
    assertConnected360Production();
    const hr=payload?.heartRateDaily,ex=payload?.exerciseEvidence;
    if(!token||!UUID_PATTERN.test(String(grantId||''))
      ||payload?.schema!=='iberfit.connected360.v46.ingest.v1'
      ||!Array.isArray(hr)||!Array.isArray(ex)||hr.length>7||ex.length>CONNECTED360_PRODUCTION_WORKOUT_BATCH_LIMIT
      ||(hr.length+ex.length)<1)
      throw new Error('M26_V46_PRODUCTION_PAYLOAD_INVALID');
    const body=JSON.stringify({p_grant_id:grantId,p_payload:{
      schema:payload.schema,heartRateDaily:hr,exerciseEvidence:ex,
    }});
    if(body.length>48000)throw new Error('M26_V46_PRODUCTION_BATCH_TOO_LARGE');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodImport,{
      method:'POST',token,body,
    });
    const r=Array.isArray(raw)?raw[0]:raw;
    if(r?.ok!==true||r.persisted!==true||r.automatic!==false
      ||r.sourceIdentityVerified!==false||r.automaticSyncCertified!==false
      ||![r.inserted,r.updated,r.unchanged].every(v=>Number.isInteger(v)&&v>=0)
      ||r.inserted+r.updated+r.unchanged!==hr.length+ex.length)
      throw new Error('M26_V46_PRODUCTION_IMPORT_RESPONSE_INVALID');
    return Object.freeze({...r});
  }

  async function importConnected360DailyProduction(token,grantId,rows=[]){
    assertConnected360Production();
    if(!token||!UUID_PATTERN.test(String(grantId||''))
      ||!Array.isArray(rows)||rows.length<1||rows.length>7)
      throw new Error('M26_V47_PRODUCTION_PAYLOAD_INVALID');
    const body=JSON.stringify({p_grant_id:grantId,p_rows:rows});
    if(body.length>25000)throw new Error('M26_V47_PRODUCTION_BATCH_TOO_LARGE');
    const raw=await request('/rest/v1/rpc/'+CONNECTED360_RPC.prodDailyImport,{
      method:'POST',token,body,
    });
    const r=Array.isArray(raw)?raw[0]:raw;
    if(r?.ok!==true||r.provider!=='health_connect'
      ||r.persisted!==true||r.automatic!==false
      ||r.sourceIdentityVerified!==false||r.automaticSyncCertified!==false
      ||![r.inserted,r.updated,r.unchanged].every(v=>Number.isInteger(v)&&v>=0)
      ||r.inserted+r.updated+r.unchanged!==rows.length)
      throw new Error('M26_V47_PRODUCTION_IMPORT_RESPONSE_INVALID');
    return Object.freeze({...r});
  }

  async function createReportDraft(token,{clientId,reportId,draft}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    if(!clientId||!reportId||!draft||typeof draft!=='object')throw new Error('M44_REPORT_CREATE_INPUT_INVALID');
    const raw=await request('/rest/v1/rpc/iberfit_m44_create_report_draft_v1',{
      method:'POST',token,body:JSON.stringify({p_client_id:clientId,p_report_id:reportId,p_draft:draft}),
    });
    if(raw?.ok!==true||!['created','already-created'].includes(raw.kind)||Number(raw.remoteRevision)!==1)
      throw new Error('M44_REPORT_CREATE_NOT_CONFIRMED');
    return Object.freeze(raw);
  }

  async function clientOnboardingPreflight(token) {
    if (!token) throw new Error('M26_AUTH_REQUIRED');
    let result;
    try {
      result=await request(`/rest/v1/rpc/${CLIENT_ONBOARDING_RPC.preflight}`, {method:'POST',token,body:'{}'});
    } catch (error) {
      if(error?.status===404||/PGRST202|not find the function|M26_HTTP_404/i.test(String(error?.message||error)))throw new Error('M26_CLIENT_ONBOARDING_BACKEND_REQUIRED');
      throw error;
    }
    if(!result||typeof result!=='object'||Array.isArray(result)||result.ok!==true||result.ready!==true)throw new Error('M26_CLIENT_ONBOARDING_BACKEND_NOT_READY');
    return Object.freeze({...result});
  }

  async function coachInviteClient(token,{clientId,operationId}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
    if(!uuid.test(String(clientId||''))||!String(operationId||'').trim())
      throw new Error('M26_COACH_INVITE_INPUT_INVALID');
    const command={
      type:'ADMIN_CLIENTE_REENVIAR_INVITACION',
      operationId:String(operationId),entityId:String(clientId),
      payload:{clientId:String(clientId)},
    };
    const result=await request('/functions/v1/iberfit-admin-client-invite-v1',{
      method:'POST',token,body:JSON.stringify({command}),
    });
    verifyInvitationReceipt(result,{clientId,operationId:command.operationId});
    return Object.freeze(result);
  }

  async function createClientDraft(token, payload = {}) {
    if (!token) throw new Error('M26_AUTH_REQUIRED');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('M26_CLIENT_DRAFT_PAYLOAD_INVALID');
    const body = JSON.stringify({ p_payload: payload });
    if (body.length < 10 || body.length > 120_000) throw new Error('M26_CLIENT_DRAFT_PAYLOAD_INVALID');
    let result;
    try {
      result=await request(`/rest/v1/rpc/${CLIENT_ONBOARDING_RPC.create}`, {method:'POST',token,body});
    } catch (error) {
      if(error?.status===404||/PGRST202|not find the function|M26_HTTP_404/i.test(String(error?.message||error)))throw new Error('M26_CLIENT_ONBOARDING_BACKEND_REQUIRED');
      throw error;
    }
    const item=Array.isArray(result)?result[0]:result;
    const nested=item?.data||item?.result||item?.client||item;
    const clientId=String(nested?.clientId||nested?.client_id||nested?.cliente_id||nested?.client?.id||'').trim();
    if(item?.ok!==true||item?.visible!==true||!SAFE_ID_PATTERN.test(clientId))throw new Error('M26_CLIENT_CREATE_INVALID_RESPONSE');
    return Object.freeze({...item,clientId,client_id:clientId});
  }

  function telemetryPayloadByteLength(payload){
    let text;
    try{text=JSON.stringify(payload);}
    catch{throw new Error('M26_TELEMETRY_IMPORT_PAYLOAD_INVALID');}
    if(text===undefined)throw new Error('M26_TELEMETRY_IMPORT_PAYLOAD_INVALID');
    return typeof TextEncoder==='function'
      ?new TextEncoder().encode(text).length
      :text.length;
  }

  function validateTelemetryImportPayload(payload={}){
    if(!payload||typeof payload!=='object'||Array.isArray(payload)){
      throw new Error('M26_TELEMETRY_IMPORT_PAYLOAD_INVALID');
    }
    if(payload.schemaVersion!==TELEMETRY_REMOTE_SCHEMA_VERSION){
      throw new Error('M26_TELEMETRY_REMOTE_SCHEMA_INVALID');
    }
    const clientId=String(payload.clientId||'').trim();
    const sessionId=String(payload.sessionId||'').trim();
    const executionId=String(payload.executionId||'').trim();
    if(!UUID_PATTERN.test(clientId)){
      throw new Error('M26_TELEMETRY_CLIENT_ID_INVALID');
    }
    if(
      !TELEMETRY_SAFE_ID_PATTERN.test(sessionId)||
      !TELEMETRY_SAFE_ID_PATTERN.test(executionId)
    ){
      throw new Error('M26_TELEMETRY_BATCH_SCOPE_INVALID');
    }
    if(
      !Array.isArray(payload.events)||
      payload.events.length<1||
      payload.events.length>TELEMETRY_BATCH_MAX_EVENTS
    ){
      throw new Error('M26_TELEMETRY_IMPORT_BATCH_INVALID');
    }
    const eventIds=new Set();
    for(const event of payload.events){
      if(
        !event||
        typeof event!=='object'||
        Array.isArray(event)||
        event.schemaVersion!==TELEMETRY_EVENT_SCHEMA_VERSION||
        String(event.clientId||'').trim().toLowerCase()!==clientId.toLowerCase()||
        String(event.sessionId||'').trim()!==sessionId||
        String(event.executionId||'').trim()!==executionId||
        !TELEMETRY_SAFE_ID_PATTERN.test(String(event.eventId||'').trim())
      ){
        throw new Error('M26_TELEMETRY_EVENT_INVALID');
      }
      const eventId=String(event.eventId).trim();
      if(eventIds.has(eventId)){
        throw new Error('M26_TELEMETRY_BATCH_DUPLICATE_EVENT');
      }
      eventIds.add(eventId);
    }
    if(telemetryPayloadByteLength(payload)>TELEMETRY_BATCH_MAX_BYTES){
      throw new Error('M26_TELEMETRY_IMPORT_PAYLOAD_TOO_LARGE');
    }
    return payload;
  }

  async function importTelemetryBatch(token,payload={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const validated=validateTelemetryImportPayload(payload);
    const result=await request(
      '/rest/v1/rpc/'+RC59_TELEMETRY_RPC.importBatch,
      {
        method:'POST',
        token,
        body:JSON.stringify({p_payload:validated}),
      }
    );
    const item=Array.isArray(result)?result[0]:result;
    if(
      !item||
      typeof item!=='object'||
      Array.isArray(item)||
      item.ok!==true||
      item.schemaVersion!==TELEMETRY_REMOTE_SCHEMA_VERSION
    ){
      throw new Error('M26_TELEMETRY_IMPORT_INVALID_RESPONSE');
    }
    return Object.freeze({...item});
  }
  async function createCustomExercise(token,payload={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('M26_CUSTOM_EXERCISE_INVALID');

    const clean=(value,max)=>String(value??'')
      .replace(/[\u0000-\u001f\u007f]/gu,' ')
      .replace(/\s+/gu,' ')
      .trim()
      .slice(0,max);
    const list=(value,maxItems,maxLength)=>{
      if(value==null)return [];
      if(!Array.isArray(value)||value.length>maxItems)throw new Error('M26_CUSTOM_EXERCISE_LIST_INVALID');
      const out=[];
      const seen=new Set();
      for(const item of value){
        const text=clean(item,maxLength);
        if(!text)continue;
        const key=text.toLocaleLowerCase('es');
        if(seen.has(key))continue;
        seen.add(key);out.push(text);
      }
      return out;
    };

    const nameEs=clean(payload.nameEs,160);
    const pattern=clean(payload.pattern,80);
    const intent=clean(payload.intent,80);
    const equipment=clean(payload.equipment,80);
    const difficulty=clean(payload.difficulty,40);
    if(nameEs.length<2||pattern.length<2||intent.length<2||equipment.length<2||difficulty.length<2)throw new Error('M26_CUSTOM_EXERCISE_INVALID');

    const result=await request('/rest/v1/rpc/'+CUSTOM_EXERCISE_RPC,{
      method:'POST',
      token,
      body:JSON.stringify({
        p_name_es:nameEs,
        p_pattern:pattern,
        p_intent:intent,
        p_equipment:equipment,
        p_difficulty:difficulty,
        p_primary_muscles:list(payload.primaryMuscles,12,80),
        p_secondary_muscles:list(payload.secondaryMuscles,12,80),
        p_cues:list(payload.cues,12,240),
        p_instructions_es:list(payload.instructionsEs,20,240),
        p_precautions:list(payload.precautions,12,240),
      }),
    });
    const item=Array.isArray(result)?result[0]:result;
    if(
      !item||
      typeof item!=='object'||
      Array.isArray(item)||
      item.ok!==true||
      !SAFE_ID_PATTERN.test(String(item.exerciseId||''))||
      String(item.source||'')!=='IBERFIT_COACH_CUSTOM'||
      String(item.reviewStatus||'')!=='pendiente'||
      item.active!==true||
      !Number.isInteger(Number(item.revision))||
      Number(item.revision)<1
    )throw new Error('M26_CUSTOM_EXERCISE_INVALID_RESPONSE');
    return Object.freeze({...item});
  }


  async function renameExercise(
    token,
    {
      exerciseId,
      nameEs,
      expectedRevision,
    }={},
  ){
    if(!token)throw new Error('M26_AUTH_REQUIRED');

    const id=String(exerciseId||'').trim();
    const name=String(nameEs||'')
      .replace(/[\u0000-\u001f\u007f]/gu,' ')
      .replace(/\s+/gu,' ')
      .trim();

    const revision=Number(expectedRevision);

    if(!SAFE_ID_PATTERN.test(id)){
      throw new Error('M26_EXERCISE_ID_INVALID');
    }

    if(name.length<2||name.length>160){
      throw new Error('M26_EXERCISE_NAME_INVALID');
    }

    if(!Number.isInteger(revision)||revision<0){
      throw new Error('M26_EXERCISE_REVISION_INVALID');
    }

    const result=await request(
      '/functions/v1/iberfit-catalog-admin',
      {
        method:'POST',
        token,
        body:JSON.stringify({
          action:'rename_exercise',
          exerciseId:id,
          nameEs:name,
          expectedRevision:revision,
        }),
      },
    );

    if(
      !result||
      result.ok!==true||
      String(result.exerciseId||'')!==id||
      result.translationStatus!=='ready'
    ){
      throw new Error('M26_EXERCISE_RENAME_INVALID_RESPONSE');
    }

    return Object.freeze({...result});
  }

  async function updateExerciseMeasurementProfile(token,{exerciseId,profile='',expectedRevision=0}={}){
    if(!token)throw new Error('M26_AUTH_REQUIRED');
    const id=String(exerciseId||'').trim(),value=String(profile??'').trim();
    const revision=Number(expectedRevision);
    if(!SAFE_ID_PATTERN.test(id))throw new Error('M26_EXERCISE_ID_INVALID');
    if(!['','strength','isometric','endurance','intervals','carry','mobility','power'].includes(value))
      throw new Error('M26_EXERCISE_PROFILE_INVALID');
    if(!Number.isSafeInteger(revision)||revision<0)throw new Error('M26_EXERCISE_PROFILE_REVISION_INVALID');
    const response=await request('/rest/v1/rpc/iberfit_admin_set_exercise_measurement_profile_v1',{
      method:'POST',token,
      body:JSON.stringify({p_exercise_id:id,p_profile:value||null,p_expected_revision:revision}),
    });
    if(response?.ok!==true||String(response.exerciseId||'')!==id||
       !Number.isInteger(Number(response.measurementProfileRevision))||
       Number(response.measurementProfileRevision)!==revision+1)
      throw new Error('M26_EXERCISE_PROFILE_RESPONSE_INVALID');
    return Object.freeze({...response});
  }

  // Read one explicitly identified execution under the existing authenticated
  // session_executions SELECT RLS. Never use an admin/service key or enumerate.
  async function readExistingExecution(token,{clientId,sessionId,executionId}={}){
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
    if(!token)throw Error('M48_RECOVERY_AUTH_REQUIRED');
    if(![clientId,sessionId,executionId].every(id=>uuid.test(String(id||''))))
      throw Error('M48_RECOVERY_IDENTITY_INVALID');
    const select='id,client_id,session_id,execution_status,revision,summary';
    const path='/rest/v1/session_executions?select='+encodeURIComponent(select)+
      '&id=eq.'+encodeURIComponent(executionId)+
      '&session_id=eq.'+encodeURIComponent(sessionId)+
      '&client_id=eq.'+encodeURIComponent(clientId)+'&limit=2';
    const rows=await request(path,{method:'GET',token});
    if(!Array.isArray(rows)||rows.length!==1)throw Error('M48_RECOVERY_REMOTE_NOT_UNIQUE');
    const row=rows[0];
    if(String(row?.id)!==String(executionId)||
      String(row?.session_id)!==String(sessionId)||
      String(row?.client_id)!==String(clientId)||
      !Number.isSafeInteger(Number(row?.revision))||Number(row.revision)<1||
      !row.summary||typeof row.summary!=='object'||Array.isArray(row.summary))
      throw Error('M48_RECOVERY_REMOTE_INVALID');
    return row;
  }

  async function commandRegistry(token) {
    if (!token) throw new Error('M26_AUTH_REQUIRED');
    const select = 'command_type,entity_type,event_name,allowed_roles,requires_reason,requires_preview,snapshot_on_apply,conflict_sensitive,bootstrap_allowed,enabled';
    const rows = await request(`/rest/v1/domain_command_registry_v26?select=${encodeURIComponent(select)}&order=command_type.asc&limit=100`, { method: 'GET', token });
    if (!Array.isArray(rows)||rows.length>100) throw new Error('M26_COMMAND_REGISTRY_INVALID_RESPONSE');
    return rows;
  }

  return Object.freeze({
    runtime,
    login,
    requestEmailOtp,
    verifyEmailOtp,
    finalizeEmailAssurance,
    requestPasswordRecovery,
    updatePassword,
    refresh,
    logout,
    authAssuranceContext,
    authUser,
    enrollWebAuthn,
    challengeWebAuthn,
    verifyWebAuthn,
    bootstrap: bootstrapWithBoundedStatementTimeoutRecovery,
    bootstrapQaCoachWithHistory,
    bootstrapQaCoachCoreAuthSmoke,
    clientCompletedHistoryPage,
    backendHealth,
    backendBootstrap,
    draftBackendHealth,
    getSessionDraft,
    upsertSessionDraft,
    deleteSessionDraft,
    getSessionTemplateWorkspace,
    upsertSessionTemplateWorkspace,
    getIriDraft,
    upsertIriDraft,
    deleteIriDraft,
    wearableHealth,
    wearableBootstrap,
    wearableAuthorizationStatus,
    reauthorizeWearable,
    importWearableAuthorized,
    validateConnected360QaNativePreview,
    importConnected360QaV45,
    importConnected360QaV46,
    extendConnected360QaV46Grant,
    connected360DocumentCandidateAvailable,
    connected360DocumentCandidateRequest,
    connected360DocumentCandidateTransition,
    connected360DocumentCandidateInbox,
    connected360DocumentCandidateReview,
    connected360DocumentCandidateDecide,
    connected360AndroidDetailCandidateAvailable,
    connected360AndroidCandidateCoachDetailRecipients,
    setConnected360AndroidCandidateCoachDetailConsent,
    connected360AndroidCandidateCoachActivityPage,
    connected360AndroidCandidateCoachExerciseDays,
    connected360AppleCandidateAvailable,
    connected360AppleCandidateStatus,
    connected360AppleCandidateHistory,
    connected360DualOwnerCandidateAvailable,
    connected360AndroidCandidateOwnerHistory,
    connected360AppleCandidateOwnerTrends,
    connected360AppleCandidateCoachRecipients,
    setConnected360AppleCandidateCoachConsent,
    connected360AppleCandidateCoachExerciseDays,
    connected360DualCoachCandidateAvailable,
    connected360DualCoachCandidateDays,
    connected360AppleCandidateCoachTrendRecipients,
    setConnected360AppleCandidateCoachTrendConsent,
    connected360AppleCandidateCoachTrends,
    connected360AppleCandidateCoachDetailRecipients,
    setConnected360AppleCandidateCoachDetailConsent,
    connected360AppleCandidateCoachActivityPage,
    authorizeConnected360AppleCandidate,
    importConnected360AppleCandidate,
    connected360ProductionCapabilities,
    connected360ProductionAuthorizationStatus,
    connected360ProductionSummary,
    connected360ProductionActivityPage,
    connected360ProductionCoachExerciseDays,
    connected360ProductionCoachRecipients,
    connected360ProductionCoachConsentStatus,
    setConnected360ProductionCoachConsent,
    connected360DailyProduction,
    authorizeConnected360Production,
    importConnected360Production,
    importConnected360DailyProduction,
    importWearableSummaries,
    upsertWearableConnection,
    revokeWearableConnection,
    deleteWearableData,
    importTelemetryBatch,
    recordMeasurement,
    recordProfessionalFollowup,
    voidProfessionalFollowup,
    professionalFollowupRecent,
    professionalFollowupDetail,
    publishProfessionalComparison,
    readProfessionalPublication,
    findProfessionalPublication,
    listProfessionalPublications,
    withdrawProfessionalPublication,
    recoverProfessionalPublication,
    readProfessionalReportProof,
    professionalFollowupHistory,
    sendMessage,
    createCustomExercise,
    renameExercise,
    updateExerciseMeasurementProfile,
    commandRegistry,
    readExistingExecution,
    occurrenceCalendar,
    occurrencePrivateRead,
    occurrencePreparationPrivateRead,
    ordinaryPreparationPrivateRead,
    ordinaryStartAdmission,
    ordinaryReceiptLookup,
    ordinaryClosureProof,
    ordinaryProgressProof,
    ordinaryPauseResumeProof,
    ordinaryCancellationProof,
    occurrenceCommand,
    occurrenceGuidedReceipt,
    guidedReceiptCapability:dependencies.wearGuidedReceiptCandidate===true&&runtime.qaOnly===true
      &&runtime.canary===true&&runtime.host==='m26-canary.iberfit.cl'
      &&runtime.projectRef===M26_QA_PROJECT_REF&&runtime.url===M26_QA_SUPABASE_ORIGIN
      ?'qa-private-guided-receipt-v1':null,
    clientOnboardingPreflight,
    coachInviteClient,
    createReportDraft,
    createClientDraft,
    preflight: async (token, command) => normalizeRpcResponse(await rpc(runtime.rpc.preflight, token, { p_command: command })),
    execute: async (token, command) => normalizeRpcResponse(await rpc(runtime.rpc.execute, token, { p_command: command })),
  });
}
