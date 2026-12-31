import {assertProposalWorkspace,createLocalProposalDraft,recoverLocalProposalDraft,listLocalProposalDrafts,updateLocalProposalDraft,copyLocalProposalDraft,removeLocalProposalDraft,proposalPublicationIntent,proposalPublicationMatches,proposalPublicationVisible,assertNewProposalPublication} from '../intelligence/proposal-drafts.js';
import {invalidateSessionPdfExport} from '../workflows/session-pdf.js';
import {createPublishedSessionEntryReplay} from '../rc39/published-session-entry-intent.js';
import {normalizeAuthorizedRoles,resolveActiveRole,canSwitchApplication,readPreferredApplicationRole,writePreferredApplicationRole,clearPreferredApplicationRole} from '../rc39/multi-role.js';
import {createCommunicationTransport} from '../communication/transport.js';
import {createCommunicationService} from '../communication/service.js';
import {createCommunicationController} from '../communication/controller.js';
import {createAdminTransport} from '../admin/transport.js';
import {createAdminCommandService} from '../admin/service.js';
import {createAdminController} from '../admin/controller.js';
import {normalizeApplicationContextExtension,filterSnapshotForAssignmentScope} from '../shared/integration-context.js';
import {createRc39Transport,mergeRc39ChangeRequests} from '../rc39/transport.js';
import {createRc39Controller} from '../rc39/controller.js';
import {actorCanExecuteSession,sessionRequiresConfirmedAppointment,sessionReadyToStart,normalizePublishedSessionForExecution,legacyStartNeedsOccurrence} from '../rc39/session-policy.js';
import {confirmedAppointmentForSession,APPOINTMENT_EARLY_WINDOW_MS,APPOINTMENT_LATE_WINDOW_MS} from './confirmed-session-appointment.js';
import {castilianStatusLabel,castilianOperationTitle,castilianOperationDetail} from '../ui/castellano.js';
import {classifyOperationResolution} from '../engagement/operation-resolution.js';
import {resolveM26Runtime,createM26Transport,isFutureIssuedJwtClockSkew} from '../supabase-transport.js';
import {createCanonicalStore} from '../canonical-store.js';
import {prepareQaClientEnvelopeForApplicationRole} from '../production-state.js';
import {compactQaCoachArchive} from '../domain/qa-coach-archive-compact.js';
import {compactQaCanonicalExecutionSummaries,expandQaCanonicalExecutionSummaries} from '../domain/qa-canonical-summary-transport.js';
import {createClientHistoryDemandController} from './client-history-demand-controller.js';
import {canUseQaCoachCoreAuthSmoke} from './qa-coach-core-auth-smoke.js';
import {createCommandBus} from '../command-bus.js';
import {validatedRuntimeRegistry,M26_COMMAND_REGISTRY} from '../command-catalog.js';
import {createKeyValueOperationRepository} from '../platform/offline-command-repository.js';
import {createTelemetryDurableOutbox} from '../telemetry/durable-outbox.js';
import {createTelemetryRemoteSync} from '../telemetry/remote-sync.js';
import {createEngagementDraftRepository} from '../engagement/activity-drafts.js';
import {createEngagementCommandService} from '../engagement/command-service.js';
import {createEngagementController} from '../engagement/engagement-controller.js';
import {createDocumentConsentApi} from '../wearables/document-consent-api.js';
import {createDocumentCoachApi} from '../wearables/document-coach-api.js';
import {documentCoachReportScope,sameDocumentCoachScope,documentCoachApprovedPreview} from '../wearables/document-coach-panel.js';
import {createWearableController} from '../wearables/controller.js';
import {createFreeActivitySharingRoute} from '../activities/free-activity-sharing-route.js';
import {createFreeActivityPanel} from '../activities/free-activity-panel.js';
import {createFreeActivityOwnerRemote,freeActivityRpcQaAvailable} from '../activities/free-activity-supabase.js';
import {createFreeActivityNativeHistoryHost} from '../activities/free-activity-native-history-host.js';
import {createFreeActivityNativeBleBridge} from '../activities/free-activity-native-ble.js';
import {createFreeActivityPilotRecovery} from '../activities/free-activity-pilot-recovery.js';
import {createFreeActivityDeviceData} from '../activities/free-activity-recovery.js';
import {createIndexedDbKeyValueStore} from '../platform/key-value-store.js';
import {connected360CoachActivityView,connected360MultiProviderCoachActivityView,sameConnected360CoachScope} from '../wearables/v49-coach-activity-contract.js';
import {confirmedCoachTrainingRows} from '../intelligence/next-session-prep.js';
import {mergeV47DailyIntoClientProgress} from '../wearables/v47-progress-bridge.js';
import {buildWearableViewModel} from '../wearables/view-model.js';
import {recordsForClient} from '../modules/domain-selectors.js';
import {isConnected360ProdNativeAvailable} from '../wearables/v46-prod-native-channel.js';
import {createVerificationController,refreshVerificationState} from '../engagement/conflict-center.js';
import {createShellController} from '../shell/shell-controller.js';
import {createIberfitPosthogObserver} from '../analytics/posthog-manual.js';
import {createCoachProductivityController} from '../productivity/coach-productivity.js';
import {createClientAvatarController} from '../profile/client-avatar.js';
import {createWorkspaceEntryGate} from './workspace-entry-gate.js';
import {resolveCurrentSessionForEntry,resolveRecoveredSessionForEntry,sessionConflictClientAuthorization,sessionConflictReviewAuthorization,recoverAuthenticatedRemoteExecution,selectLocalRecoverySnapshot,runLocalRecoveryRead} from '../workflows/session-entry-freshness.js';
import {createM26MotionController} from '../motion/motion-controller.js';
import {createContextualGuidanceController} from '../guidance/contextual-guidance.js';
import {createProgressiveOnboardingController} from '../onboarding/progressive-onboarding.js';
import {createRouteViewModel} from '../modules/route-view-model.js';
import {renderRouteView,hydrateCoachPlanningBatchOnToggle} from '../modules/route-render.js';
import {createWorkflowController} from './workflow-controller.js';
import {createInvitationAttemptTracker} from '../workflows/coach-invitation-outcome.js';
import {createProfessionalFollowupController} from '../workflows/professional-followup-controller.js';
import {hasTrainingService,trainingServiceActive} from '../domain/training-service.js';
import {selectCurrentTrainingCycle} from '../workflows/planning-workflow.js';
import {buildProfessionalGoalMeasurementReview,goalReviewText} from '../planning/goal-review.js';
import {createSessionVault,sessionExpiresSoon} from './session-vault.js';
import {createSessionForegroundRefreshCoordinator} from './session-foreground-refresh.js';
import {createHydrationCoordinator} from './hydration-coordinator.js';
import {loadWearablesWithBoundedRoleEvidence} from './wearable-bootstrap-demand.js';
import {canPrefetchClientCommunication} from './client-communication-prefetch.js';
import {createVerifiedRoleRead} from './verified-role-read.js';
import {clearIberfitExperiencePreferences} from '../ui/preferences.js';
import {inspectOwnerDeviceData,ownerDeviceClearPrompt,clearOwnerDeviceData} from '../privacy/device-data.js';
import {renderAccessUi,preserveRecoveryEmail} from './access-ui.js';
import {RECOVERY_REQUEST_CONFIRMATION,RECOVERY_REQUEST_CONFIRMATION_PUBLIC,RECOVERY_LINK_INVALID,recoveryRequestConfirmation,recoveryRedirectForRuntime,recoveryNetworkError} from './recovery-request-policy.js';
import {runWebAuthnCeremony,webAuthnSupported} from './webauthn.js';
import {withAuthOperationTimeout} from './auth-operation-timeout.js';
import {inspectPasswordRecoveryHash,recoveryUrlWithoutFragment} from './password-recovery.js';
import {loadExerciseCatalog} from '../exercises/catalog.js';
import {createSessionDraft,sessionDraftDefaultsFromState} from '../workflows/session-builder.js';
import {createReusableSessionDraft,createSessionTemplateRepository,createDraftFromSessionTemplate,resolveSessionTemplateSelection,appendSessionTemplateBlocks} from '../productivity/session-reuse.js';
import {createExecution} from '../workflows/session-execution.js';
import {renderSessionBuilder,renderGuidedExecution} from '../workflows/session-ui.js';
import {createExercisePerformanceMemoryReader} from '../engagement/exercise-performance-engine.js';
import {createSessionController} from '../workflows/session-controller.js';
import {createDatedOccurrenceQaUi} from '../workflows/occurrence-qa-ui.js';
import {sessionCommandFailureOutcome} from '../workflows/session-sync-recovery-ui.js';
import {createActionState} from '../ui/action-state.js';
import {createExecutionRecoveryStore,createExecutionRecoveryCoordinator} from '../workflows/session-recovery.js';
import {createProtectedRecoveryReviewUi,protectedRecoveryReviewQaEnabled} from '../workflows/protected-recovery-review-ui.js';
import {registerM26ServiceWorker,createConnectivitySync,observeConnectivity} from '../platform/pwa.js';
import {loadExerciseMediaMap} from '../library/exercise-media.js';
import {createExerciseVideoExperienceController} from '../library/exercise-video-player.js';
import {waitForCreatedClient} from '../workflows/client-onboarding.js';
import {
  createIriExternalReportController,
  createIriReportGovernanceService,
  iriExternalReportAppUrl,
  parseIriExternalReportIntent,
  resolveIriExternalReportIntent,
} from '../workflows/iri-external-report-controller.js';
import {createIriPhotogrammetryController} from '../workflows/iri-photogrammetry-controller.js';
import {createEvolutionReportGovernanceService} from '../workflows/evolution-report-governance.js';

export const EMAIL_OTP_DEPLOYMENT_READY=true;
export const MFA_BACKEND_TIMEOUT_MS=18_000;
const POST_MFA_SETUP_TIMEOUT_MS=16_000;
// QA Coach intentionally reads a full, lossless, paginated privileged history.
// Its 20+ verified read-only pages can exceed the standard login budget on a
// loaded QA instance. Give this exact test identity a finite extra window;
// never change production Client/Coach/Admin deadlines or authorization.
const QA_COACH_FULL_HISTORY_SETUP_TIMEOUT_MS=28_000;
export function postMfaSetupBudgetMs({qaOnly=false,email=''}={}){
  return qaOnly===true&&String(email||'').trim().toLowerCase()==='qa.rc74.coach@iberfit.cl'
    ?QA_COACH_FULL_HISTORY_SETUP_TIMEOUT_MS:POST_MFA_SETUP_TIMEOUT_MS;
}
const OPTIONAL_AUTH_BOOTSTRAP_TIMEOUT_MS=4_000;
// The remote exercise catalog may legally use up to 5s per network page; a
// 6s outer auth deadline races that internal fallback and falsely logs out an
// already-authenticated Client. Preserve the 16s overall setup hard-stop.
const AUTH_CATALOG_TIMEOUT_MS=12_000;
const SESSION_DRAFT_SCOPE='session-builder';
const SESSION_TEMPLATE_SYNC_TIMEOUT_MS=4_500;
const SESSION_TEMPLATE_ROLES=new Set(['coach','admin']);
function qaStage(stage){
  const value=String(stage||'');
  if(!/^rc64-[a-z0-9-]{1,64}$/u.test(value))return;
  try{
    const hook=globalThis.__IBERFIT_M26_QA_STAGE__;
    if(typeof hook==='function')void hook(value);
  }catch{}
}
function escapeText(value){return String(value??'').replace(/[&<>"']/g,'');}
const normalizePublishedSession=normalizePublishedSessionForExecution;
function nextExpiry(session){return sessionExpiresSoon(session);}
function safeTime(value){const time=value?new Date(value).getTime():NaN;return Number.isFinite(time)?time:null;}
const PUBLISHED_SESSION_STATES=new Set(['disponible','published','publicado','active','activo','enabled','habilitado']);
function publishedSessionForClient(records=[],clientId){return records.map(normalizePublishedSession).filter((item)=>item.id&&item.clientId===clientId&&item.blocks.length&&PUBLISHED_SESSION_STATES.has(String(item.status||'').trim().toLowerCase())).sort((a,b)=>Number(b.revision||0)-Number(a.revision||0)||(safeTime(b.createdAt)||0)-(safeTime(a.createdAt)||0))[0]||null;}
function friendlyError(error){
  const code=String(error?.message||error||'');
  if(/M26_PROPOSAL_DRAFT_CONFLICT/.test(code))return 'Otra copia ha cambiado o el almacenamiento no responde. Mantén esta pantalla abierta. Usa Guardar copia independiente para conservar tus cambios sin reemplazar la otra copia.';
  if(/M26_RECOVERY_WRITE_CONFLICT/.test(code))return 'No se pudo confirmar el guardado: hay otra copia del entrenamiento o el almacenamiento no está disponible. No cierres esta sesión; los cambios actuales podrían no estar guardados.';
  if(/M26_SESSION_DRAFT_DELETE_REQUIRES_CONNECTION/.test(code))return 'Para descartar un borrador sincronizado necesitas conexión. No se ha eliminado ningún dato.';
  if(/M26_SESSION_DRAFT_DELETE_FAILED|M26_SESSION_DRAFT_LOCAL_DELETE_FAILED/.test(code))return 'No se pudo eliminar el borrador de forma completa. Se mantiene abierto para que puedas reintentarlo sin perder información.';
  if(/M35_SESSION_CONFIRM_NOT_VISIBLE/.test(code))return 'El servidor aceptó la publicación, pero no pudimos confirmar que aparezca en el expediente. El borrador se conserva; no crees otra sesión.';
  if(/QA_ACCOUNT_REQUIRED/.test(code))return 'Esta cuenta no está autorizada para este acceso.';
  if(/TIMEOUT|NETWORK|FETCH|Failed to fetch/i.test(code))return 'No fue posible conectar. Comprueba tu conexión a internet e inténtalo de nuevo.';
  if(/AUTH|SESSION_EXPIRED|401/.test(code)||Number(error?.status||0)===401)return 'La sesión perdió autorización. Vuelve a entrar.';
  if(Number(error?.status||0)===403)return 'La identidad es válida, pero esta cuenta no tiene permiso para completar esta acción.';
  return 'No fue posible completar la operación. Tu información local permanece protegida.';
}
function loginFailureMessage(error){
  const code=String(error?.message||error||'');
  const authCode=String(error?.body?.code||error?.body?.error_code||'').trim().toLowerCase();
  if(/M26_AUTH_EMAIL_INVALID/u.test(code))return 'Revisa el correo de acceso.';
  if(/M26_AUTH_PASSWORD_INVALID/u.test(code))return 'La contraseña debe tener entre 8 y 1024 caracteres.';
  if(authCode==='weak_password'||/weak[_ -]?password|password[^\n]{0,80}(?:leak|pwn|compromis)/i.test(code)){
    return 'Esta contraseña necesita renovarse por seguridad. Usa “¿Olvidaste tu contraseña?” para crear una nueva antes de continuar.';
  }
  if(Number(error?.status||0)===400||/invalid login credentials|invalid_credentials|email or password/i.test(code))return 'El correo o la contraseña no coinciden.';
  return friendlyError(error);
}
function diagnosticCode(error,stage='operation'){
  const raw=String(error?.message||'');
  const match=raw.match(/\bM26_[A-Z0-9_:-]{2,120}\b/u);
  if(match)return match[0];
  const normalizedStage=String(stage||'operation')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/gu,'_')
    .replace(/^_+|_+$/gu,'')
    .slice(0,60)||'OPERATION';
  return `M26_${normalizedStage}_FAILED`;
}
function reportDiagnostic(stage,error){
  const status=Number.isInteger(error?.status)
    ?error.status
    :null;
  const detail=Object.freeze({
    stage:String(stage||'operation')
      .replace(/[^a-z0-9_-]+/giu,'-')
      .slice(0,60),
    code:diagnosticCode(error,stage),
    status,
  });
  try{
    console.error(
      `[IBERFIT:${detail.stage}] ${detail.code}${status!==null?` HTTP ${status}`:''}`
    );
  }catch{}
  try{
    globalThis.dispatchEvent?.(
      new CustomEvent(
        'm26:diagnostic',
        {detail},
      ),
    );
  }catch{}
  return detail;
}

function reportSoftDiagnostic(stage,error){
  const status=Number.isInteger(error?.status)
    ?error.status
    :null;
  const detail=Object.freeze({
    stage:String(stage||'operation')
      .replace(/[^a-z0-9_-]+/giu,'-')
      .slice(0,60),
    code:diagnosticCode(error,stage),
    status,
    severity:'degraded',
  });
  try{
    globalThis.dispatchEvent?.(
      new CustomEvent(
        'm26:diagnostic',
        {detail},
      ),
    );
  }catch{}
  return detail;
}


function recoveryPasswordError(error){
  const code=String(error?.message||error||'');
  const authCode=String(error?.body?.code||error?.body?.error_code||'').trim().toLowerCase();
  if(/AUTH_PASSWORD_INVALID/.test(code))return 'La contraseña debe tener entre 8 y 1024 caracteres.';
  if(authCode==='weak_password'||/weak[_ -]?password|password[^\n]{0,80}(?:leak|pwn|compromis)/i.test(code)){
    return 'Esa contraseña aparece como débil o expuesta. Elige una contraseña nueva y única para proteger tu cuenta.';
  }
  if(error?.status===0||/TIMEOUT|NETWORK|FETCH|Failed to fetch/i.test(code))return 'No fue posible conectar. La contraseña no se ha modificado; inténtalo de nuevo.';
  return RECOVERY_LINK_INVALID;
}
function invalidRecoverySession(error){
  const code=String(error?.message||error||'');
  return error?.status===401||error?.status===403||/RECOVERY_(?:TOKEN|SESSION|USER|UPDATE|IDENTITY)|QA_ACCOUNT_REQUIRED|JWT|expired/i.test(code);
}

export function emailOtpFailureMessage(error){
  const code=String(error?.message||error||'');
  const authCode=String(error?.body?.code||error?.body?.error_code||'').trim().toUpperCase();
  const status=Number(error?.status||0);
  if(status===429||/rate.?limit|too many/i.test(code))return 'Por seguridad, espera un momento antes de solicitar otro código.';
  if(authCode==='M26_EMAIL_ASSURANCE_PASSWORD_RECENT_REQUIRED'||/PASSWORD_RECENT_REQUIRED/u.test(code)){
    return 'Para usar el código por correo, vuelve a entrar con tu contraseña y solicita un código nuevo.';
  }
  if(authCode==='M26_EMAIL_ASSURANCE_OTP_ALREADY_USED'){
    return 'Este código ya fue utilizado. Solicita uno nuevo.';
  }
  if(
    authCode==='M26_EMAIL_ASSURANCE_OTP_REQUIRED'||
    authCode==='M26_EMAIL_ASSURANCE_SESSION_INVALID'||
    authCode==='M26_EMAIL_ASSURANCE_AUTH_INVALID'||
    /token.*expired|otp.*expired|expired.*otp/i.test(code)
  ){
    return 'El código ha caducado. Solicita uno nuevo.';
  }
  if(status===400||/otp|token.*invalid/i.test(code))return 'El código no es válido o ha caducado. Solicita uno nuevo.';
  if(status===0||/TIMEOUT|NETWORK|FETCH|Failed to fetch/i.test(code)){
    return 'No fue posible conectar. Tu sesión sigue protegida; puedes reintentarlo o usar la seguridad del dispositivo.';
  }
  return 'No fue posible completar la verificación por correo. Puedes reintentarlo o usar la seguridad del dispositivo.';
}

export function emailOtpRequestFailureMode({resend=false,mfaState=null,fallbackMode='mfa-required'}={}){
  if(resend===true&&String(mfaState?.email||'').includes('@'))return 'mfa-email-code';
  return fallbackMode==='mfa-challenge'?'mfa-challenge':'mfa-required';
}

const TERMINAL_AUTH_SESSION_CODES=new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_not_found',
  'session_expired',
]);

export function sessionFailureRequiresFreshLogin(error){
  const code=String(error?.message||error||'');
  const authCode=String(error?.body?.code||error?.body?.error_code||'').trim().toLowerCase();
  if(isFutureIssuedJwtClockSkew(error))return false;
  if(Number(error?.status||0)===401)return true;
  if(TERMINAL_AUTH_SESSION_CODES.has(authCode))return true;
  return /M26_(?:SESSION_EXPIRED|AUTH_REQUIRED|REFRESH_IDENTITY_MISMATCH|MFA_IDENTITY_MISMATCH|AUTH_USER_INVALID_RESPONSE|QA_ACCOUNT_REQUIRED)/u.test(code);
}

export async function recoverExecutionAfterAuthentication({
  restoreExecution,
  pendingIriExternalReportIntent=false,
  reportDiagnostic,
  timeoutMs=1500,
  setTimeoutFn=globalThis.setTimeout,
  clearTimeoutFn=globalThis.clearTimeout,
}={}){
  if(pendingIriExternalReportIntent||typeof restoreExecution!=='function')return false;
  const safeTimeout=Math.max(50,Math.min(Number(timeoutMs)||1500,5000));
  const recoveryAbort=new AbortController();
  let timer=null;
  try{
    const result=await Promise.race([
      Promise.resolve().then(()=>restoreExecution({signal:recoveryAbort.signal})),
      new Promise((_,reject)=>{
        timer=setTimeoutFn?.(()=>{recoveryAbort.abort();reject(new Error('M26_SESSION_RECOVERY_TIMEOUT'));},safeTimeout)??null;
      }),
    ]);
    return Boolean(result);
  }catch(error){
    recoveryAbort.abort();
    try{reportDiagnostic?.('session-recovery-auto-restore',error);}catch{}
    return false;
  }finally{
    if(timer!==null)clearTimeoutFn?.(timer);
  }
}

export const AUTH_BUSY_WATCHDOG_MS=18_000;

export function createAuthBusyWatchdog({
  timeoutMs=AUTH_BUSY_WATCHDOG_MS,
  setTimeoutFn=globalThis.setTimeout,
  clearTimeoutFn=globalThis.clearTimeout,
  onTimeout=()=>{},
}={}){
  const safeTimeout=Math.max(5_000,Math.min(Number(timeoutMs)||AUTH_BUSY_WATCHDOG_MS,30_000));
  let timer=null;
  let activeId=0;
  function clear(){
    if(timer!==null){
      clearTimeoutFn?.(timer);
      timer=null;
    }
  }
  function begin(stage='auth',{timeoutMs:overrideTimeoutMs}={}){
    clear();
    activeId+=1;
    const id=activeId;
    // The default watchdog stays unchanged for all ordinary auth paths.
    // A single authenticated QA Coach may opt into a finite longer budget
    // without changing the generation/owner fencing or disabling recovery.
    const duration=Number.isFinite(Number(overrideTimeoutMs))&&Number(overrideTimeoutMs)>0
      ?Math.max(5_000,Math.min(Number(overrideTimeoutMs),30_000)):safeTimeout;
    timer=setTimeoutFn?.(()=>{
      if(id!==activeId)return;
      timer=null;
      activeId+=1;
      onTimeout({id,stage});
    },duration)??null;
    return id;
  }
  function complete(id){
    if(id!==activeId)return false;
    clear();
    return true;
  }
  function invalidate(){
    activeId+=1;
    clear();
    return activeId;
  }
  function isCurrent(id){return id===activeId;}
  return Object.freeze({begin,complete,invalidate,isCurrent,clear,timeoutMs:safeTimeout});
}

export function privilegedMfaDecision(assurance={}){
  if(assurance?.webauthnRequired!==true){
    return Object.freeze({kind:'ready'});
  }
  if(assurance?.iberfitAssurance==='verified'){
    return Object.freeze({kind:'ready'});
  }
  if(assurance?.credentialEnrolled===true){
    return Object.freeze({kind:'challenge',factorId:'65000000-0000-4000-8000-000000000002'});
  }
  return Object.freeze({kind:'enroll-required'});
}

// Distinguish a recoverable slow server from an actual native-device failure.
// Never weaken privileged assurance or recommend passkey re-enrolment for latency.
export function webAuthnFailureRecovery({code='',initialKind=''}={}){
  const normalized=String(code||'');
  const backendTimeout=/M26_(?:WEBAUTHN_BACKEND_TIMEOUT|TIMEOUT)/u.test(normalized);
  return Object.freeze({
    backendTimeout,
    deviceRecoveryRecommended:initialKind==='challenge'&&!backendTimeout&&
      /M26_WEBAUTHN_(?:TIMEOUT|NOT_ALLOWED|CREDENTIAL_MISSING|INVALID_STATE)/u.test(normalized),
  });
}

export async function ensurePrivilegedActionAssurance({
  transport,
  token,
  userId,
  runCeremony=runWebAuthnCeremony,
  webAuthnAvailable=webAuthnSupported,
  friendlyName='IBERFIT · confirmar acción segura',
  timeoutMs=MFA_BACKEND_TIMEOUT_MS,
}={}){
  if(!transport||!token)throw new Error('M26_PRIVILEGED_ACTION_AUTH_REQUIRED');
  const bounded=(operation)=>withAuthOperationTimeout(operation,{
    timeoutMs:Math.max(1_000,Math.min(Number(timeoutMs)||MFA_BACKEND_TIMEOUT_MS,30_000)),
    code:'M26_PRIVILEGED_ACTION_TIMEOUT',
  });
  const assurance=await bounded(()=>transport.authAssuranceContext(token));
  const decision=privilegedMfaDecision(assurance);
  if(decision.kind==='ready'){
    return Object.freeze({verified:true,performed:false,kind:'ready'});
  }
  if(typeof webAuthnAvailable!=='function'||webAuthnAvailable()!==true){
    throw new Error('M26_WEBAUTHN_UNSUPPORTED');
  }
  const user=await bounded(()=>transport.authUser(token));
  const expectedUserId=String(userId||'').trim();
  if(!expectedUserId||String(user?.id||'').trim()!==expectedUserId){
    throw new Error('M26_PRIVILEGED_ACTION_IDENTITY_MISMATCH');
  }

  let factorId=String(decision.factorId||'').trim();
  let expectedType='request';
  if(decision.kind==='enroll-required'){
    const enrollment=await bounded(()=>transport.enrollWebAuthn(token));
    factorId=String(enrollment?.factorId||'').trim();
    expectedType='create';
  }else if(decision.kind!=='challenge'){
    throw new Error('M26_PRIVILEGED_ACTION_ASSURANCE_INVALID');
  }
  if(!factorId)throw new Error('M26_PRIVILEGED_ACTION_FACTOR_INVALID');

  const challenge=await bounded(()=>transport.challengeWebAuthn(token,factorId));
  if(challenge?.type!==expectedType){
    throw new Error('M26_PRIVILEGED_ACTION_CHALLENGE_INVALID');
  }
  const ceremony=await runCeremony(challenge,{friendlyName});
  if(ceremony?.type!==challenge.type){
    throw new Error('M26_PRIVILEGED_ACTION_CEREMONY_INVALID');
  }
  const verified=await bounded(()=>transport.verifyWebAuthn(token,{
    factorId,
    challengeId:challenge.challengeId,
    type:ceremony.type,
    credentialResponse:ceremony.credentialResponse,
  }));
  if(String(verified?.user?.id||'').trim()!==expectedUserId){
    throw new Error('M26_PRIVILEGED_ACTION_IDENTITY_MISMATCH');
  }

  const finalAssurance=await bounded(()=>transport.authAssuranceContext(token));
  if(
    finalAssurance?.webauthnRequired===true&&
    finalAssurance?.iberfitAssurance!=='verified'
  ){
    throw new Error('M26_PRIVILEGED_ACTION_NOT_CONFIRMED');
  }
  return Object.freeze({verified:true,performed:true,kind:decision.kind});
}

/**
 * A user may start entering credentials in the lightweight login while the
 * full application module is mounting. The first full render replaces that
 * form. Transfer its live DOM inputs in the same synchronous call, with no
 * storage, network or event dispatch. Later auth/error renders never retain
 * credentials.
 */
export function preserveLoginInputsDuringMount(root,render){
  if(typeof render!=='function')throw new Error('M26_AUTH_HANDOFF_RENDER_REQUIRED');
  const before=root?.querySelector?.('[data-auth-form="login"]');
  const busy=before?.closest?.('.m26-auth-card')?.getAttribute?.('aria-busy')==='true';
  const emailBefore=before?.querySelector?.('input[name="email"]');
  const passwordBefore=before?.querySelector?.('input[name="password"]');
  if(!before||busy||!emailBefore||!passwordBefore){
    render();
    return false;
  }
  const documentLike=root?.ownerDocument||globalThis.document;
  const focused=documentLike?.activeElement===emailBefore
    ?'email':documentLike?.activeElement===passwordBefore?'password':null;
  const selection=focused==='password'&&Number.isInteger(passwordBefore.selectionStart)
    ?[passwordBefore.selectionStart,passwordBefore.selectionEnd]:null;
  // Local variables exist only for this synchronous render. Never write
  // credentials into storage, globals, logs, hidden fields or event payloads.
  let email=String(emailBefore.value||'');
  let password=String(passwordBefore.value||'');
  render();
  const after=root.querySelector?.('[data-auth-form="login"]');
  const emailAfter=after?.querySelector?.('input[name="email"]');
  const passwordAfter=after?.querySelector?.('input[name="password"]');
  let restored=false;
  if(after&&after!==before&&emailAfter&&passwordAfter){
    // Never attach a password typed for one account to a different account
    // that the browser autofilled into the replacement form.
    const prefilledEmail=String(emailAfter.value||'').trim().toLowerCase();
    const sameAccount=!prefilledEmail||prefilledEmail===email.trim().toLowerCase();
    if(email&&!emailAfter.value)emailAfter.value=email;
    if(password&&!passwordAfter.value&&sameAccount)passwordAfter.value=password;
    const nextFocused=focused==='email'?emailAfter:
      focused==='password'?passwordAfter:null;
    if(nextFocused){
      try{
        nextFocused.focus?.({preventScroll:true});
        if(focused==='password'&&selection)
          nextFocused.setSelectionRange?.(...selection);
      }catch{}
    }
    restored=true;
  }
  email='';
  password='';
  return restored;
}

export async function createM26Application({root=document.querySelector('#app'),runtimeConfig=globalThis.__IBERFIT_M26_RUNTIME__||{},locationLike=globalThis.location,historyLike=globalThis.history,connected360AppleCertificationHarness=false,connected360AndroidDetailCertificationHarness=false,connected360DualCoachCertificationHarness=false,connected360DocumentCertificationHarness=false,connectedLive360PilotHarness=false}={}){
  if(!root)throw new Error('M26_APP_ROOT_REQUIRED');
  const runtime=resolveM26Runtime(runtimeConfig,locationLike);const vault=createSessionVault({onPersistenceFailure:code=>reportSoftDiagnostic('session-vault-persistence',new Error(code))});
  const posthogObserver=createIberfitPosthogObserver({
    root,config:runtimeConfig?.analytics||{},
    production:runtimeConfig?.production===true,qaOnly:runtime.qaOnly,
    releaseSha:runtimeConfig?.sourceSha||'',
  });
  const rc39Transport=runtime.enabled?createRc39Transport({runtime}):null;
  const communicationTransport=runtime.enabled?createCommunicationTransport({runtime}):null;
  const adminTransport=runtime.enabled?createAdminTransport({runtime}):null;
  let activeApplicationRole=null;
  let transport=null,session=null,store=createCanonicalStore(),catalog=null,mediaMap=null,shell=null,clientHistoryDemand=null,productivity=null,motion=null,guidance=null,onboarding=null,mediaExperience=null,avatarController=null,workflow=null,engagement=null,wearables=null,verification=null,sessionController=null,iriExternalReports=null,iriPhotogrammetry=null,iriReportGovernance=null,evolutionReportGovernance=null,rc39=null,communication=null,communicationService=null,admin=null,adminService=null,operationRepository=null,draftRepository=null,sessionTemplateRepository=null,telemetryOutbox=null,telemetryRemoteSync=null,telemetrySyncStop=null,commandBus=null,recoveryStore=null,recoveryCoordinator=null,protectedRecoveryReviewUi=null,connectivityStop=null,templateConnectivityStop=null,sessionForegroundRefresh=null,stopSharedSessionWatch=null,sessionUi=null,datedUi=null,authMode='login',recoverySession=null,loginBusy=false,refreshInFlight=null,refreshInFlightOwnerSession=null,deviceClearBusy=false,mfaState=null,sessionRetryAvailable=false,accountSecurityBusy=false,emailOtpSession=null;
  let freeActivityPanel=null,freeActivitySharing=null,wearProductionNativeHost=null;
  // Explicit synthetic QA harness only. Never activated by a production flag.
  const freeActivityPilotAllowed=()=>connectedLive360PilotHarness===true&&runtime.qaOnly===true&&runtime.canary===true&&
    store.getSessionActorSnapshot().identity?.role==='client'&&String(session?.user?.email||'').trim().toLowerCase()==='qa.rc74.client-a@iberfit.cl';
  function freeActivitySharingScope(){
    if(connectedLive360PilotHarness!==true||!freeActivityRpcQaAvailable(runtime,runtimeConfig?.connectedLive360HistoryQaCertified))return null;
    const state=store.getRouteAuthorizationSnapshot(),actor=state.identity,lease=hydrationLeaseFor(session);
    if(!actor||actor.id!==session?.user?.id||!lease)return null;
    if(freeActivityPilotAllowed()&&state.activeArea==='actividad')return {role:'client',actorId:actor.id,clientId:actor.clientId,lease};
    if(actor.role==='coach'&&state.activeArea==='expediente'&&String(session?.user?.email||'').trim().toLowerCase()==='qa.rc74.coach@iberfit.cl'&&state.collections.clients.some(c=>c.id===state.selectedClientId&&hasTrainingService(c)))return {role:'coach',actorId:actor.id,clientId:state.selectedClientId,lease};
    return null;
  }
  let applicationMountGeneration=0;
  let progressiveControllerMountGeneration=0;
  let progressiveControllerMountPromise=null;
  let roleSwitchBusy=false,roleSwitchGeneration=0;
  // QA-only U80: history is NOT silently empty. A selected client archive is
  // explicitly not-loaded/loading/ready/error, never a substitute for RLS.
  let qaCoachHistory={status:'idle',clientId:null};
  const workspaceEntryGate=createWorkspaceEntryGate({getScope:()=>{
    const state=store.getWorkspaceScopeSnapshot(),identity=state.identity||{};
    return [session?.user?.id||'',identity.id||'',identity.role||'',
      identity.clientId||'',state.selectedClientId||'',activeApplicationRole||''].join('|');
  }});
  // A published-session tap during progressive authenticated setup is an intent,
  // not a workout command. Replay once only if the owner, role, client and route
  // are unchanged. Actual start still requires the server-authorized ACK.
  const firstSessionEntryReplay=createPublishedSessionEntryReplay({
    readScope:()=>{
      const state=store.getWorkspaceScopeSnapshot(), identity=state.identity||{};
      return {
        owner:session,
        role:identity.role,
        clientId:identity.clientId,
        selectedClientId:state.selectedClientId,
        area:state.activeArea,
      };
    },
    findButtons:()=>root.querySelectorAll?.('[data-workflow-action="start-published-session"]')||[],
  });
  let pendingIriExternalReportIntent=parseIriExternalReportIntent(locationLike);
  let currentAuthAttemptId=null;
  const authWatchdog=createAuthBusyWatchdog({
    timeoutMs:Math.max(AUTH_BUSY_WATCHDOG_MS,Number(runtime.timeoutMs||0)+4_000),
    onTimeout:({stage})=>{
      currentAuthAttemptId=null;
      if(!loginBusy)return;
      loginBusy=false;
      if(session?.token){
        surfaceRetriableSessionFailure(
          new Error('M26_AUTH_UI_TIMEOUT'),
          `${String(stage||'auth')}-watchdog`,
        );
      }else{
        authMode='login';
        sessionRetryAvailable=false;
        reportSoftDiagnostic('auth-ui-timeout',new Error('M26_AUTH_UI_TIMEOUT'));
        authMessage('El acceso está tardando más de lo esperado. Comprueba tu conexión y vuelve a intentarlo.','error');
      }
    },
  });
  function beginAuthAttempt(stage){
    const budget=postMfaSetupBudgetMs({qaOnly:runtime.qaOnly,email:session?.user?.email});
    const fullHistoryAuth=budget>POST_MFA_SETUP_TIMEOUT_MS&&
      ['post-mfa-setup','session-retry','resume'].includes(stage);
    const id=authWatchdog.begin(stage,fullHistoryAuth
      ?{timeoutMs:Math.min(30_000,budget+1_500)}:undefined);
    currentAuthAttemptId=id;
    return id;
  }
  function completeAuthAttempt(id){
    if(id===null||id===undefined)return false;
    const completed=authWatchdog.complete(id);
    if(completed&&currentAuthAttemptId===id)currentAuthAttemptId=null;
    return completed;
  }
  function invalidateAuthAttempt(){
    mfaOperationGeneration+=1;
    currentAuthAttemptId=null;
    authWatchdog.invalidate();
  }

  function authMessage(message='',noticeKind='status'){
  const render=()=>{root.innerHTML=renderAccessUi({
    message,
    busy:loginBusy,
    backendReady:runtime.enabled,
    qaOnly:runtime.qaOnly,
    host:runtime.host,
    mode:authMode,
    noticeKind,
    mfa:mfaState,
    deviceVerificationSupported:webAuthnSupported()&&mfaState?.deviceVerificationUnavailable!==true,
    sessionRetryAvailable,
    sessionIdentity:session?.user||null,
    passwordFlow:recoverySession?.type==='invite'?'invite':'recovery',
  });};
  if(authMode==='request-recovery')preserveRecoveryEmail(root,render);
  else render();
}

  function yieldWorkspacePaint({timeoutMs=180}={}){
    return new Promise((resolve)=>{
      const windowLike=root.ownerDocument?.defaultView||globalThis.window||globalThis;
      let settled=false;
      let timer=null;
      const finish=()=>{
        if(settled)return;
        settled=true;
        if(timer!==null)globalThis.clearTimeout?.(timer);
        resolve();
      };
      timer=globalThis.setTimeout?.(finish,Math.max(50,Math.min(Number(timeoutMs)||180,500)))??null;
      if(typeof windowLike?.requestAnimationFrame==='function'){
        windowLike.requestAnimationFrame(()=>{
          windowLike.requestAnimationFrame(finish);
        });
        return;
      }
      if(timer===null)queueMicrotask(finish);
    });
  }

  function yieldMainThread({timeoutMs=32}={}){
    return new Promise((resolve)=>{
      const windowLike=root.ownerDocument?.defaultView||globalThis.window||globalThis;
      let settled=false;
      let timer=null;
      const finish=()=>{
        if(settled)return;
        settled=true;
        if(timer!==null)globalThis.clearTimeout?.(timer);
        resolve();
      };
      timer=globalThis.setTimeout?.(finish,Math.max(16,Math.min(Number(timeoutMs)||32,250)))??null;
      if(typeof windowLike?.requestAnimationFrame==='function'){
        windowLike.requestAnimationFrame(finish);
        return;
      }
      if(timer===null)queueMicrotask(finish);
    });
  }

  function cancelProgressiveControllerMounts(){
    progressiveControllerMountGeneration+=1;
    progressiveControllerMountPromise=null;
    if(root?.dataset)delete root.dataset.m26Controllers;
    return progressiveControllerMountGeneration;
  }

  async function mountControllersProgressively(entries,{generation=progressiveControllerMountGeneration}={}){
    const safeEntries=Array.isArray(entries)?entries:[];
    if(root?.dataset)root.dataset.m26Controllers='mounting';
    for(const entry of safeEntries){
      await yieldMainThread();
      if(generation!==progressiveControllerMountGeneration||!session)return false;
      const name=String(entry?.name||'controller').replace(/[^a-z0-9_-]+/giu,'-').slice(0,60);
      const started=Date.now();
      try{
        entry?.controller?.mount?.();
      }catch(error){
        reportDiagnostic(`controller-mount-${name}`,error);
      }
      const durationMs=Math.max(0,Date.now()-started);
      if(durationMs>100){
        reportSoftDiagnostic(
          `controller-mount-slow-${name}`,
          Object.assign(new Error('M26_CONTROLLER_MOUNT_SLOW'),{durationMs}),
        );
      }
    }
    if(generation!==progressiveControllerMountGeneration||!session)return false;
    if(root?.dataset)root.dataset.m26Controllers='ready';
    qaStage('rc64-controller-mounts-ready');
    return true;
  }

  async function optionalAuthBootstrap(operation,fallback,stage='optional'){
    try{
      return await withAuthOperationTimeout(operation,{
        timeoutMs:OPTIONAL_AUTH_BOOTSTRAP_TIMEOUT_MS,
        code:'M26_OPTIONAL_AUTH_BOOTSTRAP_TIMEOUT',
      });
    }catch(error){
      reportSoftDiagnostic(`optional-auth-bootstrap-${String(stage||'optional')}`,error);
      return fallback;
    }
  }
  function currentToken(){return session?.token||null;}
  // An opaque owner lease survives only a valid token rotation. Fresh login,
  // account switch and logout do not inherit a previous session's lease.
  // WeakMap entries never serialize into storage or expose credentials.
  const hydrationSessionLeases=new WeakMap();
  function hydrationLeaseFor(value){
    if(!value||typeof value!=='object')return null;
    let lease=hydrationSessionLeases.get(value);
    if(!lease){
      lease=Object.freeze({});
      hydrationSessionLeases.set(value,lease);
    }
    return lease;
  }
  // Fence MFA operations by opaque authenticated owner and attempt generation.
  // A legitimate token refresh preserves the lease; a new login never does.
  let mfaOperationGeneration=0;
  function beginMfaOperation(){
    const lease=hydrationLeaseFor(session);
    if(!lease)throw new Error('M26_AUTH_REQUIRED');
    const generation=++mfaOperationGeneration;
    const current=()=>generation===mfaOperationGeneration&&hydrationLeaseFor(session)===lease;
    return Object.freeze({current,assertCurrent(){
      if(!current())throw new Error('M26_AUTH_ATTEMPT_SUPERSEDED');
    }});
  }
  async function refreshSessionIfNeeded(){
    const ownerSession=session;
    if(!ownerSession)return ownerSession;
    const sharedAtStart=vault.sharedSessionState?.(ownerSession);
    if(['retired','replaced'].includes(sharedAtStart?.kind)){
      retireExternalSession();
      throw new Error('M26_REFRESH_STALE_SESSION');
    }
    if(!nextExpiry(ownerSession))return ownerSession;
    // Concurrent refreshes coalesce only for the SAME session generation.
    // A new account must never inherit an in-flight refresh from a prior login.
    if(refreshInFlight&&refreshInFlightOwnerSession===ownerSession)return refreshInFlight;
    let refreshSource=sharedAtStart?.kind==='rotated'?sharedAtStart.session:ownerSession;
    if(!refreshSource.refreshToken)throw new Error('M26_SESSION_EXPIRED');
    const ownerId=ownerSession.user.id;
    const pending=Promise.resolve()
      .then(()=>{
        // Reject a superseded session before dispatching its refresh request.
        if(session!==ownerSession)throw new Error('M26_REFRESH_STALE_SESSION');
        const latest=vault.sharedSessionState?.(ownerSession);
        if(['retired','replaced'].includes(latest?.kind)){
          retireExternalSession();
          throw new Error('M26_REFRESH_STALE_SESSION');
        }
        if(latest?.kind==='rotated')refreshSource=latest.session;
        else if(latest?.kind==='current')refreshSource=ownerSession;
        return transport.refresh(refreshSource.refreshToken);
      })
      .then((next)=>{
        if(next?.user?.id!==ownerId||vault.verifiesRefreshLineage?.(ownerSession,next)===false)throw new Error('M26_REFRESH_IDENTITY_MISMATCH');
        // Logout, switching accounts or even a new login for the SAME user
        // retires the old refresh. Its reply must not restore an obsolete JWT.
        if(session!==ownerSession)throw new Error('M26_REFRESH_STALE_SESSION');
        // Unlike a new login, this verified refresh preserves the same owner.
        const sharedBeforeCommit=vault.sharedSessionState?.(refreshSource);
        if(['retired','replaced'].includes(sharedBeforeCommit?.kind)){
          retireExternalSession();
          throw new Error('M26_REFRESH_STALE_SESSION');
        }
        hydrationSessionLeases.set(next,hydrationLeaseFor(ownerSession));
        session=next;
        // Another tab may already have rotated this same server session.
        // Keep the server-verified result in memory without overwriting newer
        // shared credentials. A subsequent refresh reconciles via the server.
        if(!['rotated','unavailable'].includes(sharedBeforeCommit?.kind))vault.save(next);
        return next;
      })
      .finally(()=>{
        // An old refresh cannot clear the newer account's in-flight lease.
        if(refreshInFlight===pending){
          refreshInFlight=null;
          refreshInFlightOwnerSession=null;
        }
      });
    refreshInFlight=pending;
    refreshInFlightOwnerSession=ownerSession;
    return pending;
  }
  async function fetchCatalog({force=false}={}){
    qaStage('rc64-catalog-start');
    if(force)catalog=null;
    // Catalog and media have no data dependency. Start media while the remote
    // catalog pages load; retain the existing nullable/offline fallback.
    const mediaPending=mediaMap?null:loadExerciseMediaMap().catch(()=>null);
    if(!catalog)catalog=await loadExerciseCatalog('/baseline_m25_2/exercise-catalog-m25.json',{forceRemoteRefresh:force});
    qaStage('rc64-catalog-base-ready');
    if(!mediaMap)mediaMap=await mediaPending;
    qaStage('rc64-catalog-media-ready');
    qaStage('rc64-catalog-ready');
    return catalog;
  }
  async function hydratePass({reason='bootstrap',ownerSession,signal}={}){
    // Capture ownership at request time, not after a concurrent login starts.
    const requestedOwner=ownerSession===undefined?hydrationLeaseFor(session):ownerSession;
    if(!requestedOwner||hydrationLeaseFor(session)!==requestedOwner)
      throw new Error('M26_HYDRATION_STALE_SESSION');
    qaStage('rc64-hydrate-start');
    // Passive current-source QA diagnostics only. The fixed vocabulary has
    // no user data, cannot authorize an RPC and emits no HTTP requests.
    // PROD and every non-synthetic account retain identical runtime paths.
    if(runtime.qaOnly===true&&runtime.canary===true
      &&runtimeConfig?.freeClientProgressAckDeferredQa===true
      &&String(session?.user?.email||'').trim().toLowerCase()==='qa.rc74.client-a@iberfit.cl'){
      // RC64 trace contract requires literal bounded tags, not arbitrary
      // runtime strings. Map every allowed reason explicitly and fail closed.
      switch(reason){
        case 'login':qaStage('rc64-hydrate-reason-login');break;
        case 'ack':qaStage('rc64-hydrate-reason-ack');break;
        case 'session-entry-authoritative':
          qaStage('rc64-hydrate-reason-session-entry-authoritative');break;
        case 'role-switch':qaStage('rc64-hydrate-reason-role-switch');break;
        case 'engagement-refresh':qaStage('rc64-hydrate-reason-engagement-refresh');break;
        case 'bootstrap':qaStage('rc64-hydrate-reason-bootstrap');break;
        default:qaStage('rc64-hydrate-reason-other');
      }
    }
    const hydrationSession=await refreshSessionIfNeeded();
    if(!hydrationSession||signal?.aborted||hydrationLeaseFor(session)!==requestedOwner)
      throw new Error('M26_HYDRATION_STALE_SESSION');
    const requireOwner=()=>{
      if(signal?.aborted)throw new Error('M26_HYDRATION_CANCELLED');
      if(hydrationLeaseFor(session)!==requestedOwner)
        throw new Error('M26_HYDRATION_STALE_SESSION');
    };
    const coachHistoryDemand=reason==='coach-history-demand';
    const requestedHistoryClient=coachHistoryDemand
      ?String(store.getWorkspaceScopeSnapshot().selectedClientId||'').trim():null;
    const historyLease=coachHistoryDemand?store.getHistoryConcurrencySnapshot():null;
    const revisionLease=coachHistoryDemand?JSON.stringify(historyLease.remoteRevisions):null;
    const ackLease=coachHistoryDemand?JSON.stringify(historyLease.lastAck):null;
    if(typeof store.setHydrationFast==='function')store.setHydrationFast('loading');
    else store.setHydration('loading');
    try{
      // QA-only Coach rollout. Never infer authorization from this account
      // selector: both versioned RPCs independently enforce real WebAuthn,
      // server-side role and per-client ownership. PROD and QA Client/Admin
      // preserve their existing bootstrap until independently certified.
      const qaAtomicCoach=runtime.qaOnly===true
        &&String(session?.user?.email||'').trim().toLowerCase()==='qa.rc74.coach@iberfit.cl';
      // QA Coach auth-only smoke, double opt-in and always OFF by default.
      // All normal Coach, Client and Admin journeys retain full hydration.
      const qaCoreAuthSmoke=qaAtomicCoach&&canUseQaCoachCoreAuthSmoke({
        runtime,runtimeConfig,email:session?.user?.email,reason,
        probe:globalThis.__IBERFIT_QA_AUTH_ONLY_CORE_PROBE__===true,
      });
      // U80 only in the exact QA Coach fixture: authenticated core first.
      // All roles on PROD and all other QA accounts retain existing behavior.
      if(coachHistoryDemand&&(!qaAtomicCoach||!requestedHistoryClient||
        !store.getRouteAuthorizationSnapshot().collections.clients.some(client=>String(client.id)===requestedHistoryClient)))
        throw new Error('M26_COACH_HISTORY_SCOPE_FORBIDDEN');
      const assertHistoryLease=()=>{
        requireOwner();
        if(coachHistoryDemand&&String(store.getWorkspaceScopeSnapshot().selectedClientId||'')!==requestedHistoryClient)
          throw new Error('M26_COACH_HISTORY_SELECTION_CHANGED');
      };
      const primarySnapshot=qaAtomicCoach
        ?coachHistoryDemand&&!qaCoreAuthSmoke
          ?transport.bootstrapQaCoachWithHistory(currentToken(),{
            assertOwner:assertHistoryLease,signal,clientId:requestedHistoryClient,
          })
          :transport.bootstrapQaCoachCoreAuthSmoke(currentToken(),{
            assertOwner:requireOwner,signal,
          })
        :transport.bootstrap(currentToken(),{signal});
      // Resolve server-authorized role metadata concurrently with the
      // canonical snapshot. When it proves there is exactly ONE Client role,
      // the read-only communication bootstrap can begin before the potentially
      // slow canonical RPC completes. It never authorizes or renders anything.
      const extensionsPending=rc39Transport?optionalAuthBootstrap(
        ()=>rc39Transport.extensions(currentToken()),
        {rolesAvailable:false,authorizedRoles:[],changeRequestsAvailable:false,changeRequests:[]},
        'rc39',
      ):Promise.resolve({rolesAvailable:false,authorizedRoles:[],changeRequestsAvailable:false,changeRequests:[]});
      const contextPending=adminTransport?optionalAuthBootstrap(
        ()=>adminTransport.applicationContextOptional(currentToken()),
        {available:false,reason:'timeout_or_unavailable',data:null},
        'application-context',
      ):Promise.resolve({available:false,reason:'disabled',data:null});
      // Optimise the authenticated *read*, never authorization. Server-backed
      // role metadata may prove Coach/Admin-only quickly; ambiguous, multi-role
      // or slow metadata retains the original wearable read, without a waterfall.
      const earlyWearableRoles=Promise.all([extensionsPending,contextPending]).then(([earlyExtensions,earlyContext])=>{
        const verifiedContext=normalizeApplicationContextExtension(
          earlyContext.available?{...earlyContext.data,available:true}:{available:false},
        );
        return normalizeAuthorizedRoles({authorizedRoles:
          verifiedContext.roles.length?verifiedContext.roles:
            earlyExtensions.rolesAvailable?earlyExtensions.authorizedRoles:[],
        });
      });
      const wearableFallback={ready:false,version:'RC44',connections:[],dailySummaries:[],consents:[]};
      const wearablePreflightPending=loadWearablesWithBoundedRoleEvidence({
        roleEvidence:earlyWearableRoles,
        fallback:wearableFallback,
        waitMs:140,
        fetchWearable:()=>{
          requireOwner();
          return optionalAuthBootstrap(
            ()=>transport.wearableBootstrap(currentToken()),
            wearableFallback,'wearables',
          );
        },
      });
      const communicationFallback={available:false,reason:'timeout_or_unavailable',data:null};
      const preferredEarlyRole=String(activeApplicationRole||'').trim().toLowerCase();
      const clientCommunicationPending=communicationTransport
        ?Promise.all([extensionsPending,contextPending]).then(([earlyExtensions,earlyContext])=>{
          requireOwner();
          const verifiedContext=normalizeApplicationContextExtension(
            earlyContext.available?{...earlyContext.data,available:true}:{available:false},
          );
          const verifiedRoles=normalizeAuthorizedRoles({authorizedRoles:
            verifiedContext.roles.length?verifiedContext.roles:earlyExtensions.authorizedRoles,
          });
          if(!canPrefetchClientCommunication(verifiedRoles,preferredEarlyRole))return null;
          qaStage('rc64-client-communication-prefetch-start');
          return optionalAuthBootstrap(
            ()=>communicationTransport.bootstrapOptional(currentToken(),{application:'client'}),
            communicationFallback,
            'client-communication-prefetch',
          ).then(result=>{
            requireOwner();
            qaStage('rc64-client-communication-prefetch-ready');
            return result;
          });
        }).catch(()=>null) // A stale lease is checked again before ANY commit.
        :Promise.resolve(null);
      // Independent role-specific reads can overlap the canonical snapshot.
      // Neither speculative evidence nor the read result selects a role.
      const prefetchRead=(role,read)=>createVerifiedRoleRead({
        roleEvidence:earlyWearableRoles,requestedRole:preferredEarlyRole,
        role,assertOwner:requireOwner,read,
      });
      const adminRead=adminTransport?prefetchRead('admin',()=>optionalAuthBootstrap(
        ()=>adminTransport.bootstrapOptional(currentToken()),
        {available:false,reason:'timeout_or_unavailable',data:null},'admin',
      )):null;
      const coachCommunicationRead=communicationTransport?prefetchRead('coach',()=>optionalAuthBootstrap(
        ()=>communicationTransport.bootstrapOptional(currentToken(),{application:'coach'}),
        communicationFallback,'communication',
      )):null;
      const dailyProductionRead=runtime.environment==='production'&&runtime.qaOnly===false
        &&typeof transport.connected360DailyProduction==='function'
        ?prefetchRead('client',()=>optionalAuthBootstrap(
          ()=>transport.connected360DailyProduction(currentToken()),null,'connected360-v47-readonly',
        )):null;
      const [snapshot,installed,extensions,contextExtension,backendV43,wearablePreflight]=await Promise.all([
        primarySnapshot,
        transport.commandRegistry(currentToken()),
        extensionsPending,
        contextPending,
        optionalAuthBootstrap(
          ()=>transport.backendBootstrap(currentToken()),
          {available:false,ready:false,reason:'timeout_or_unavailable'},
          'backend-v43',
        ),
        wearablePreflightPending,
      ]);
      requireOwner(); // Never interpret A's snapshot under B's active role/token.
      qaStage('rc64-hydrate-primary-ready');
      const runtimeRegistry=validatedRuntimeRegistry(installed);
      if(!runtimeRegistry.base.ok)throw new Error(`M26_REMOTE_BASE_REGISTRY_INVALID:${runtimeRegistry.base.missing.join(',')}`);
      const applicationContext=normalizeApplicationContextExtension(contextExtension.available?{...contextExtension.data,available:true}:{available:false});
      const primaryRole=String(snapshot?.user?.role||'').trim().toLowerCase();
      const roleSource=applicationContext.roles.length?applicationContext.roles:extensions.authorizedRoles.length?extensions.authorizedRoles:[primaryRole].filter(Boolean);
      const authorizedRoles=normalizeAuthorizedRoles({authorizedRoles:roleSource});
      const roleChoiceRequired=canSwitchApplication({role:primaryRole,authorizedRoles});
      const requestedRole=String(activeApplicationRole||'').trim().toLowerCase()||null;
      if(requestedRole&&!authorizedRoles.includes(requestedRole))throw new Error('M26_ROLE_SWITCH_FORBIDDEN');
      const storedRole=readPreferredApplicationRole(session?.user?.id);
      const preferredRole=requestedRole||(storedRole&&authorizedRoles.includes(storedRole)?storedRole:primaryRole);
      const activeRole=resolveActiveRole(authorizedRoles,preferredRole);
      if(!activeRole)throw new Error('M26_ROLE_CONTEXT_MISSING');
      // A stale or contradictory role hint may NEVER suppress Client health
      // data. If final server-authorized scope is Client, recover the read.
      const wearableV44=activeRole==='client'&&wearablePreflight.skipped
        ?await optionalAuthBootstrap(
          ()=>transport.wearableBootstrap(currentToken()),
          wearableFallback,'wearables-client',
        )
        :wearablePreflight.data;
      requireOwner();
      const roleChoiceConfirmed=!roleChoiceRequired||Boolean(requestedRole);
      // Preserve QA Client owner validation before projecting a separately
      // authorized Admin/Coach role; never reconstruct compact metadata after
      // that role overlay (M26_QA_BODY_META_SCOPE_FORBIDDEN).
      const hydratedWire=prepareQaClientEnvelopeForApplicationRole(snapshot,{
        qaOnly:runtime.qaOnly===true,activeRole,authorizedRoles,
      });
      // Tuple packets must be decoded before strict assignment filtering: a
      // packet itself has no client_id and must never be silently dropped.
      const strictCoachArchive=coachHistoryDemand&&activeRole==='coach'&&applicationContext.available
        &&(applicationContext.assignmentScopeEnforced||applicationContext.revision>=2);
      if(coachHistoryDemand&&activeRole!=='coach')throw Error('M26_COACH_HISTORY_SCOPE_FORBIDDEN');
      const scopedSnapshot=filterSnapshotForAssignmentScope(strictCoachArchive
        ?expandQaCanonicalExecutionSummaries(hydratedWire):hydratedWire,applicationContext,activeRole);
      if(coachHistoryDemand&&!scopedSnapshot.data.clients.some(client=>String(client.id)===requestedHistoryClient))
        throw Error('M26_COACH_HISTORY_SCOPE_FORBIDDEN');
      qaStage('rc64-hydrate-scope-ready');
      const [adminExtension,communicationExtension,v47Daily]=await Promise.all([
        activeRole==='admin'&&adminRead?adminRead.forRole(activeRole)
          :Promise.resolve({available:false,reason:'role_not_admin',data:null}),
        ['client','coach'].includes(activeRole)&&communicationTransport
          ?(async()=>{
            // Consume exactly the one prefetched read if its verified role
            // matches. Otherwise perform the original role-specific read.
            if(activeRole==='client'){
              const early=await clientCommunicationPending;
              requireOwner();
              if(early&&typeof early==='object')return early;
            }
            if(activeRole==='coach'&&coachCommunicationRead)return coachCommunicationRead.forRole(activeRole);
            return optionalAuthBootstrap(
              ()=>communicationTransport.bootstrapOptional(currentToken(),{application:activeRole}),
              communicationFallback,
              'communication',
            );
          })()
          :Promise.resolve({available:false,reason:'unsupported',data:null}),
        activeRole==='client'&&dailyProductionRead
          ?dailyProductionRead.forRole(activeRole):Promise.resolve(null),
      ]);
      requireOwner(); // The second wave may finish after logout or account change.
      qaStage('rc64-hydrate-secondary-ready');
      const rawEnvironment=scopedSnapshot?.environment;const normalizedEnvironment=typeof rawEnvironment==='string'?{mode:rawEnvironment}:rawEnvironment&&typeof rawEnvironment==='object'&&!Array.isArray(rawEnvironment)?rawEnvironment:{};
      const appointments=mergeRc39ChangeRequests(scopedSnapshot?.data?.appointments||[],extensions.changeRequests||[]);
      const rawEnriched={...scopedSnapshot,user:{...(scopedSnapshot.user||{}),role:activeRole,authorizedRoles,roleChoiceConfirmed},data:{...(scopedSnapshot.data||{}),appointments,wearableConnections:wearableV44.connections||[],wearableDailySummaries:activeRole==='client'
        ?mergeV47DailyIntoClientProgress({
          existing:wearableV44.dailySummaries||[],
          dailyHealth:v47Daily?.dailyHealth||[],
          clientId:String(scopedSnapshot?.user?.clientId||scopedSnapshot?.user?.client_id||''),
        }):wearableV44.dailySummaries||[],wearableConsents:wearableV44.consents||[]},environment:{...normalizedEnvironment,commandRegistry:installed,reason,backendV43,rc39:{authorizedRoles:extensions.rolesAvailable,appointmentChangeRequests:extensions.changeRequestsAvailable},wearableV44:{ready:wearableV44.ready===true,version:wearableV44.version||'RC44'},applicationContext:{available:applicationContext.available,organizationId:applicationContext.organizationId,membershipStatus:applicationContext.membershipStatus,assignmentScopeEnforced:applicationContext.assignmentScopeEnforced},admin:{available:adminExtension.available===true,reason:adminExtension.reason||null},communication:{available:communicationExtension.available===true,reason:communicationExtension.reason||null}},canary:{...(scopedSnapshot.canary||{}),version:scopedSnapshot.canary?.version||runtime.version||'26.0.0'},admin:adminExtension.available?adminExtension.data:null,communication:communicationExtension.available?communicationExtension.data:null};
      requireOwner(); // No stale account may write to the shared canonical store.
      if(coachHistoryDemand){
        assertHistoryLease();
        const latest=store.getHistoryConcurrencySnapshot();
        if(JSON.stringify(latest.remoteRevisions||{})!==revisionLease
          ||JSON.stringify(latest.lastAck??null)!==ackLease)
          throw new Error('M26_COACH_HISTORY_CONCURRENT_CHANGE');
      }
      // Only explicit, authenticated QA Coach archive demand uses the extra
      // lossless codec. The normal PROD and login paths keep their wire cap.
      const enriched=coachHistoryDemand?compactQaCoachArchive(strictCoachArchive
        ?compactQaCanonicalExecutionSummaries(rawEnriched):rawEnriched):rawEnriched;
      requireOwner();
      if(coachHistoryDemand)assertHistoryLease();
      qaStage('rc64-hydrate-store-start');
      if(typeof store.hydrateFast==='function')store.hydrateFast(enriched);
      else store.hydrate(enriched);
      if(qaAtomicCoach)qaCoachHistory={
        status:coachHistoryDemand?'ready':'idle',
        clientId:coachHistoryDemand?requestedHistoryClient:null,
      };
      if(roleChoiceConfirmed)writePreferredApplicationRole(session?.user?.id,activeRole);
      qaStage('rc64-hydrate-store-ready');
      qaStage('rc64-hydrate-ready');
      return {snapshot:rawEnriched,installed,runtimeRegistry};
    }catch(error){
      // A selected client's optional archive must never evict an already
      // authenticated core or force a new password/passkey ceremony.
      if(!signal?.aborted&&hydrationLeaseFor(session)===requestedOwner){
        if(coachHistoryDemand){
          if(typeof store.setHydrationFast==='function')store.setHydrationFast('ready');
          else store.setHydration('ready');
        }else{
          if(typeof store.setHydrationFast==='function')store.setHydrationFast('error',error);
          else store.setHydration('error',error);
        }
      }
      throw error;
    }
  }
  const hydrationCoordinator=createHydrationCoordinator(hydratePass,{getOwner:()=>hydrationLeaseFor(session)});
  // Selection changes cancel the active private read. No old client's pages
  // may be committed after a different client is selected.
  // A Coach navigation must not clone a multi-MB private history merely to
  // check a primitive client selection. Selection changes (including hydrate,
  // reset and account switches) still cancel the old owner's lease immediately.
  const stopQaCoachHistorySelectionGuard=store.subscribeSelection(selectedClientId=>{
    if(qaCoachHistory.status==='loading'&&
      String(selectedClientId||'')!==qaCoachHistory.clientId){
      hydrationCoordinator.cancel();
      qaCoachHistory={status:'idle',clientId:null};
    }
  });
  function hydrate(options={}){
    return hydrationCoordinator.request(options);
  }
  function resolveQaCoachHistoryGateStatus(state,selected){
    const authorized=Boolean(selected)&&
      (state?.collections?.clients||[]).some(client=>String(client.id)===selected);
    if(!authorized)return 'unselected';
    return qaCoachHistory.clientId===selected
      &&['loading','error'].includes(qaCoachHistory.status)
      ?qaCoachHistory.status:'idle';
  }
  function renderQaCoachHistoryGate(status){
    if(status==='unselected'){
      return '<section class="m26-panel" data-m26-coach-history-gate data-status="unselected">'+
        '<div class="m26-panel-heading"><div>'+
        '<h2>Selecciona un cliente</h2>'+
        '<p role="status">Elige un expediente activo para consultar su historial.</p>'+
        '</div></div></section>';
    }
    const loading=status==='loading',failed=status==='error';
    const message=loading
      ?'Consultando el expediente completo del cliente seleccionado. La navegación seguirá disponible al terminar.'
      :failed
        ?'El expediente no pudo verificarse completamente. Ningún registro se ha eliminado. Reintenta la consulta.'
        :'El historial de este cliente aún no se ha consultado. Para mostrar resultados fiables, carga el expediente confirmado.';
    const action=loading
      ?'<p role="status" aria-live="polite">Verificando historial y revisiones…</p>'
      :'<button type="button" class="m26-primary-action" data-m26-qa-coach-history-load>Consultar expediente completo</button>';
    return '<section class="m26-panel" data-m26-coach-history-gate data-status="'+status+'">'+
      '<div class="m26-panel-heading"><div><p class="m26-eyebrow">Expediente del cliente</p>'+
      '<h2>Historial bajo demanda</h2><p>'+message+'</p></div></div>'+action+'</section>';
  }
  async function onQaCoachHistoryClick(event){
    const target=event?.target?.closest?.('[data-m26-qa-coach-history-load]');
    if(!target)return;
    event.preventDefault();
    const state=store.getRouteAuthorizationSnapshot();
    const clientId=String(state.selectedClientId||'');
    if(!session?.token||runtime.qaOnly!==true||state.identity?.role!=='coach'
      ||String(session?.user?.email||'').trim().toLowerCase()!=='qa.rc74.coach@iberfit.cl'
      ||!state.collections.clients.some(client=>String(client.id)===clientId)
      ||(qaCoachHistory.status==='loading'&&qaCoachHistory.clientId===clientId))return;
    const lease=hydrationLeaseFor(session);
    qaCoachHistory={status:'loading',clientId};
    render();
    try{
      await hydrate({reason:'coach-history-demand'});
      // The scoped request already committed atomically. Reflect readiness
      // without waiting for an unrelated state change or another navigation.
      if(hydrationLeaseFor(session)===lease
        &&store.getWorkspaceScopeSnapshot().selectedClientId===clientId)render();
    }
    catch(error){
      if(hydrationLeaseFor(session)===lease
        &&store.getWorkspaceScopeSnapshot().selectedClientId===clientId){
        qaCoachHistory={status:'error',clientId};
        render();
      }
    }
  }
  // The actual route render owns this already-computed, authorized Cockpit.
  // No second traversal of the (potentially large) Coach U38 history in DOM enhancement.
  let coachCockpitForCurrentFrame=null;
  function renderRoute(shellVm,state){
    coachCockpitForCurrentFrame=null;
    qaStage('rc64-route-start');
    const role=shellVm?.identity?.role||state?.identity?.role||'client';
    // Only the QA Coach is progressive; all other roles retain the full UI.
    // Never present missing archived data as zero activity or a clean report.
    const isQaCoach=role==='coach'&&runtime.qaOnly===true
      &&String(session?.user?.email||'').trim().toLowerCase()==='qa.rc74.coach@iberfit.cl';
    const selected=String(state?.selectedClientId||'');
    const historyReady=isQaCoach&&qaCoachHistory.status==='ready'
      &&qaCoachHistory.clientId===selected;
    if(isQaCoach&&!historyReady&&!sessionUi?.draft&&!sessionUi?.execution){
      const status=resolveQaCoachHistoryGateStatus(state,selected);
      const gate=renderQaCoachHistoryGate(status);
      const area=String(shellVm?.activeArea||'');
      // An initial IRI is a baseline evaluation available in the verified
      // core, NOT a longitudinal training-history conclusion. Keep the full
      // IRI assessment and its private photo consent controls operational
      // without making the Coach download an unrelated >20 MB archive.
      if(['sesion','planificacion'].includes(area)&&datedUi?.enabled)
        return '<div class="m26-route">'+datedUi.renderPanel()+gate+'</div>';
      if(!['clientes','ajustes','iri','informes'].includes(area))
        return '<div class="m26-route">'+gate+'</div>';
      // Directory and settings remain usable with a partial-history notice.
      // IRI is separate: show the actual baseline form without that notice.
      // All historical training decisions still require the verified archive.
    }

    const memoryClientId=String(
      sessionUi?.draft?.clientId||
      sessionUi?.execution?.clientId||
      sessionUi?.session?.clientId||
      '',
    ).trim();

    const memoryClient=(state?.collections?.clients||[])
      .find((item)=>String(item?.id||'').trim()===memoryClientId)||null;
    const sessionClientContext=
      memoryClient&&['coach','admin'].includes(String(role||'').trim().toLowerCase())
        ?Object.freeze({
            id:memoryClientId,
            name:String(memoryClient?.name||memoryClient?.nombre||'Cliente').trim()||'Cliente',
            modality:String(memoryClient?.modality||memoryClient?.modalidad||'').trim()||'Modalidad por definir',
          })
        :null;

    const exerciseMemoryFor=createExercisePerformanceMemoryReader(
      state,memoryClientId,{limit:20},
    );

    if(sessionUi?.draft)return renderSessionBuilder({
      draft:sessionUi.draft,
      catalog,
      query:sessionUi.query,
      filters:sessionUi.filters||{},
      libraryVisibleLimit:sessionUi.libraryVisibleLimit||24,
      undoRemoval:sessionUi.undoRemoval||null,
      templateUndo:sessionUi.templateUndo||null,
      templateAdaptation:sessionUi.templateAdaptation||null,
      proposalDraftContext:sessionUi.proposalDraftRecord?.value?.context||null,
      templates:sessionUi.templates||[],
      actionState:sessionUi.actionState,
      mediaMap,
      role,
      clientContext:sessionClientContext,
      exerciseMemoryFor,
    });

    if(sessionUi?.execution)return renderGuidedExecution({
      execution:sessionUi.execution,
      session:sessionUi.session,
      catalog,
      actionState:sessionUi.actionState,
      mediaMap,
      role,
      conflictReviewAvailable:typeof recoveryCoordinator?.reviewConflicts==='function',
      clientContext:sessionClientContext,
      wearableContext:role==='client'&&memoryClientId&&
        String(state?.identity?.clientId||state?.identity?.client_id||'')===memoryClientId
        ?buildWearableViewModel({records:recordsForClient(state,'wearableDailySummaries',memoryClientId),
          connections:[],role:'client',now:new Date()}):null,
      exerciseMemoryFor,
    });
    qaStage('rc64-route-vm-start');
    const routeVm=createRouteViewModel(shellVm,state,new Date(),{catalog:catalog?.list?.()||[],mediaMap,renderOnly:true});
    if(String(shellVm?.identity?.role||'')==='coach'&&String(shellVm?.activeArea||'')==='hoy')
      coachCockpitForCurrentFrame=routeVm?.coachCockpit??null;
    qaStage('rc64-route-vm-ready');
    // A confirmed initial IRI is independent of the training archive.
    // Render only its verified documents until history is loaded; no
    // longitudinal totals, approval editor, or inferred empty states.
    if(isQaCoach&&!historyReady&&String(shellVm?.activeArea||'')==='informes'){
      const status=resolveQaCoachHistoryGateStatus(state,selected);
      return renderRouteView(Object.freeze({...routeVm,initialIriOnly:true}))
        +renderQaCoachHistoryGate(status);
    }
    // Date workspace belongs inside the Client route scroller, BEFORE the
    // independent bottom dock, for both QA and explicitly released PROD.
    // The production branch is closed by default at resolveM26Runtime and
    // by server EXECUTE ACL, not solely by this presentation check.
    // Coach retains its standalone date workspace below the normal route.
    const datedArea=String(shellVm?.activeArea||'');
    const datedPanel=(runtime.qaOnly===true||runtime.datedTrainingProductionReleased===true)&&
      (datedArea==='sesion'||(role==='coach'&&datedArea==='planificacion'))&&
      datedUi?.enabled
      ?datedUi.renderPanel():'';
    const detachedReviewAvailable=datedArea==='sesion'&&['client','coach'].includes(role)&&
      !sessionUi&&!datedUi?.hasBlockingWorkout()&&typeof recoveryCoordinator?.reviewDetachedConflicts==='function';
    const markup=renderRouteView({...routeVm,detachedReviewAvailable,freeActivityPilot:freeActivityPilotAllowed(),freeActivitySharing:Boolean(freeActivitySharingScope()),
      protectedRecoveryReviewAvailable:detachedReviewAvailable&&protectedRecoveryReviewUi?.available()===true,
      ...(role==='client'&&datedPanel?{qaDatedPanel:datedPanel}:{})});
    qaStage('rc64-route-html-ready');
    if(isQaCoach&&!historyReady&&['clientes','ajustes'].includes(String(shellVm?.activeArea||''))){
      const status=resolveQaCoachHistoryGateStatus(state,selected);
      return renderQaCoachHistoryGate(status)+markup;
    }
    // The U60 date workspace is isolated from the legacy session builder.
    // Canary only; no fallback from dated CAS to SESION_INICIAR.
    return role==='client'?markup:markup+datedPanel;
  }
  function render(){shell?.render?.();}
  function draftOnline(){return globalThis.navigator?.onLine!==false;}
  function templateWorkspaceComparable(workspace){
    return JSON.stringify({
      schemaVersion:workspace?.schemaVersion||'',
      templates:Array.isArray(workspace?.templates)?workspace.templates:[],
    });
  }
  const templateSyncTails=new WeakMap();
  function captureTemplateScope(){
    const repository=sessionTemplateRepository;
    const lease=hydrationLeaseFor(session);
    const actor=store.getSessionActorSnapshot().identity;
    const role=String(actor?.role||'').trim().toLowerCase();
    const ownerId=session?.user?.id;
    const scopedTransport=transport;
    const isCurrent=()=>{
      const current=store.getSessionActorSnapshot().identity;
      return Boolean(repository&&lease&&ownerId&&actor?.id===ownerId
        &&SESSION_TEMPLATE_ROLES.has(role)
        &&sessionTemplateRepository===repository&&transport===scopedTransport
        &&hydrationLeaseFor(session)===lease&&session?.user?.id===ownerId
        &&current?.id===ownerId&&String(current?.role||'').trim().toLowerCase()===role);
    };
    const assertCurrent=()=>{if(!isCurrent())throw new Error('M26_COACH_TEMPLATE_SYNC_STALE_SCOPE');};
    return {repository,scopedTransport,role,isCurrent,assertCurrent};
  }
  async function syncSessionTemplateWorkspace({renderAfter=false}={}){
    const scope=captureTemplateScope();
    const {role,repository}=scope;
    if(
      !sessionTemplateRepository||
      !runtime.enabled||
      !draftOnline()||
      !SESSION_TEMPLATE_ROLES.has(role)
    ){
      return Object.freeze({ok:true,skipped:true,remote:false});
    }

    scope.assertCurrent();
    // Serialize per repository, not across accounts. A failed predecessor
    // cannot poison later saves; a queued stale scope never sends a request.
    const previous=templateSyncTails.get(repository)||Promise.resolve();
    const pending=previous.catch(()=>{}).then(()=>runSessionTemplateWorkspaceSync(scope,{renderAfter}));
    templateSyncTails.set(repository,pending);
    try{return await pending;}
    finally{if(templateSyncTails.get(repository)===pending)templateSyncTails.delete(repository);}
  }
  async function runSessionTemplateWorkspaceSync(scope,{renderAfter}){
    const {repository:sessionTemplateRepository,scopedTransport,assertCurrent}=scope;
    assertCurrent();
    await refreshSessionIfNeeded();
    assertCurrent();
    const token=currentToken();
    const remote=await scopedTransport.getSessionTemplateWorkspace(token);
    assertCurrent();
    let merged=sessionTemplateRepository.workspace();

    if(remote.found===true){
      merged=sessionTemplateRepository.mergeWorkspace(
        remote.workspace,
        {remoteRevision:remote.revision},
      );
    }else{
      merged=sessionTemplateRepository.replaceWorkspace(
        merged,
        {remoteRevision:0},
      );
    }

    const remoteAlreadyCanonical=
      remote.found===true&&
      templateWorkspaceComparable(remote.workspace)===templateWorkspaceComparable(merged);

    let result=null;
    if(!remoteAlreadyCanonical&&merged.templates.length){
      const sent=templateWorkspaceComparable(merged);
      result=await scopedTransport.upsertSessionTemplateWorkspace(token,{
        workspace:merged,
        remoteRevision:remote.found===true?remote.revision:0,
      });
      assertCurrent();
      let acknowledged=sent;

      if(result.conflict===true){
        if(result.found===true&&result.workspace){
          merged=sessionTemplateRepository.mergeWorkspace(
            result.workspace,
            {remoteRevision:result.revision},
          );
        }else{
          merged=sessionTemplateRepository.replaceWorkspace(
            sessionTemplateRepository.workspace(),
            {remoteRevision:0},
          );
        }

        acknowledged=templateWorkspaceComparable(merged);
        result=await scopedTransport.upsertSessionTemplateWorkspace(token,{
          workspace:merged,
          remoteRevision:result.found===true?result.revision:0,
        });
        assertCurrent();

        if(result.conflict===true){
          throw new Error('M26_COACH_TEMPLATE_SYNC_CONFLICT');
        }
      }

      // An edit made while the RPC was pending belongs to the next sync;
      // never replace that durable local edit with an older remote ACK.
      const localChanged=templateWorkspaceComparable(sessionTemplateRepository.workspace())!==acknowledged;
      if(localChanged){
        merged=sessionTemplateRepository.mergeWorkspace(result.workspace||merged,{remoteRevision:result.revision});
      }else{
        merged=sessionTemplateRepository.replaceWorkspace(result.workspace||merged,{remoteRevision:result.revision});
      }
    }else if(remote.found===true){
      merged=sessionTemplateRepository.replaceWorkspace(
        merged,
        {remoteRevision:remote.revision},
      );
    }

    if(sessionUi?.draft){
      sessionUi.templates=sessionTemplateRepository.list();
      if(renderAfter)render();
    }

    return Object.freeze({
      ok:true,
      skipped:false,
      remote:true,
      revision:Number(merged.remoteRevision||0),
      templates:merged.templates.length,
    });
  }
  async function saveCurrentSessionTemplate(name){
    if(!sessionUi?.draft||!sessionTemplateRepository)throw new Error('M26_SESSION_TEMPLATE_REPOSITORY_REQUIRED');
    const scope=captureTemplateScope();
    const editor=sessionUi;
    scope.assertCurrent();
    const saved=sessionTemplateRepository.save(name,sessionUi.draft);
    sessionUi.templates=sessionTemplateRepository.list();
    sessionUi.actionState.status='success';
    sessionUi.actionState.message=`Plantilla “${saved.name}” guardada como versión ${saved.version}.`;

    if(runtime.enabled&&draftOnline()){
      try{
        await withAuthOperationTimeout(
          ()=>syncSessionTemplateWorkspace({renderAfter:false}),
          {
            timeoutMs:SESSION_TEMPLATE_SYNC_TIMEOUT_MS,
            code:'M26_COACH_TEMPLATE_SYNC_TIMEOUT',
          },
        );
      }catch(error){
        reportSoftDiagnostic('coach-template-sync-after-save',error);
        if(!scope.isCurrent()||sessionUi!==editor)return saved;
        sessionUi.actionState.status='success';
        sessionUi.actionState.message='Plantilla guardada en este dispositivo. La sincronización se reintentará al reconectar.';
      }
    }

    if(scope.isCurrent()&&sessionUi===editor)sessionUi.templates=sessionTemplateRepository.list();
    return saved;
  }
  function loadCurrentSessionTemplate(templateId,selection={}){
    if(!sessionUi?.draft||!sessionTemplateRepository)throw new Error('M26_SESSION_TEMPLATE_REPOSITORY_REQUIRED');
    captureTemplateScope().assertCurrent();
    let template;
    try{template=resolveSessionTemplateSelection(sessionTemplateRepository,{id:templateId,...selection});}
    catch(error){
      sessionUi.templates=sessionTemplateRepository.list();
      throw error;
    }
    const previousDraft=structuredClone(sessionUi.draft);
    const nextDraft=createDraftFromSessionTemplate(template,{clientId:sessionUi.draft.clientId,catalog});
    const clientDefaults=sessionDraftDefaultsFromState(store.getState(),sessionUi.draft.clientId);
    sessionUi.templateUndo=Object.freeze({draft:previousDraft});
    sessionUi.templateAdaptation=Object.freeze({templateName:template.name,templateVersion:template.version,templateDurationMinutes:nextDraft.durationMinutes,clientDurationMinutes:clientDefaults.durationMinutes,source:clientDefaults.source});
    sessionUi.draft=nextDraft;
    sessionUi.undoRemoval=null;
    sessionUi.templates=sessionTemplateRepository.list();
    sessionUi.actionState.status='success';
    sessionUi.actionState.message=`Plantilla “${template.name}” v${template.version} cargada como borrador independiente.`;
    return sessionUi.draft;
  }
  function appendCurrentTemplateBlocks(templateId,selection,indices){
    if(!sessionUi?.draft||!sessionTemplateRepository)throw new Error('M26_SESSION_TEMPLATE_REPOSITORY_REQUIRED');
    captureTemplateScope().assertCurrent();
    const template=resolveSessionTemplateSelection(sessionTemplateRepository,{id:templateId,...selection});
    const previousDraft=structuredClone(sessionUi.draft);
    const nextDraft=appendSessionTemplateBlocks(sessionUi.draft,template,indices,catalog);
    sessionUi.templateUndo=Object.freeze({draft:previousDraft,append:true,adaptation:sessionUi.templateAdaptation||null});
    sessionUi.draft=nextDraft;
    sessionUi.undoRemoval=null;
    sessionUi.templates=sessionTemplateRepository.list();
    sessionUi.actionState.status='success';
    sessionUi.actionState.message='Bloques añadidos al borrador. Revisa la prescripción antes de publicar.';
    return nextDraft;
  }
  function restoreCurrentTemplateLoad(){
    const previous=sessionUi?.templateUndo?.draft;
    if(!sessionUi?.draft||!previous?.id)throw new Error('M26_SESSION_TEMPLATE_UNDO_UNAVAILABLE');
    captureTemplateScope().assertCurrent();
    if(String(previous.clientId||'')!==String(sessionUi.draft.clientId||''))throw new Error('M26_SESSION_TEMPLATE_UNDO_SCOPE_MISMATCH');
    sessionUi.draft=structuredClone(previous);
    sessionUi.templateAdaptation=sessionUi.templateUndo.append?sessionUi.templateUndo.adaptation:null;
    sessionUi.templateUndo=null;
    sessionUi.undoRemoval=null;
    sessionUi.actionState.status='success';
    sessionUi.actionState.message='Borrador anterior restaurado.';
    return sessionUi.draft;
  }
  function clearCurrentTemplateUndo(){if(sessionUi)sessionUi.templateUndo=null;}
  function captureSessionDraftScope(){
    const repository=draftRepository,scopedTransport=transport;
    const lease=hydrationLeaseFor(session);
    const ownerId=session?.user?.id;
    const actor=store.getSessionActorSnapshot().identity;
    const role=String(actor?.role||'').trim().toLowerCase();
    const isCurrent=()=>{
      const current=store.getSessionActorSnapshot().identity;
      return Boolean(repository&&lease&&ownerId&&actor?.id===ownerId
        &&draftRepository===repository&&transport===scopedTransport
        &&hydrationLeaseFor(session)===lease&&session?.user?.id===ownerId
        &&current?.id===ownerId&&String(current?.role||'').trim().toLowerCase()===role);
    };
    const assertCurrent=()=>{if(!isCurrent())throw new Error('M26_SESSION_DRAFT_CONTEXT_CHANGED');};
    return {repository,scopedTransport,ownerId,isCurrent,assertCurrent};
  }
  function assertLocalProposalEditor(editor,scope,{requireActive=false}={}){
    scope.assertCurrent();
    if(sessionUi!==editor||!editor?.proposalDraftRecord||editor.draft?.clientId!==editor.proposalDraftRecord.clientId)throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
    assertProposalWorkspace(store.getRouteAuthorizationSnapshot(),{actorId:scope.ownerId,clientId:editor.draft.clientId,area:'sesion',requireActive});
  }
  function sessionDraftAutosaveFor(editor,scope){
    if(!editor?.proposalDraftRecord)return draft=>saveSessionDraft(draft,scope);
    return async draft=>{
      const assertCurrent=()=>{assertLocalProposalEditor(editor,scope);if(editor.draft!==draft)throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');};
      const next=await updateLocalProposalDraft({repository:scope.repository,record:editor.proposalDraftRecord,draft,assertCurrent});
      editor.proposalDraftRecord=next;assertCurrent();
      editor.draftPersistence=Object.freeze({local:true,remote:false,localOnly:true,updatedAt:next.updatedAt});
      return Object.freeze({ok:true,...editor.draftPersistence});
    };
  }
  async function copyProposalEditorDraft(editor,scope){
    const draft=editor?.draft;
    const assertCurrent=()=>{assertLocalProposalEditor(editor,scope);if(editor.draft!==draft)throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');};
    const record=await copyLocalProposalDraft({repository:scope.repository,record:editor.proposalDraftRecord,draft,state:()=>store.getState(),assertCurrent});
    assertCurrent();
    editor.draft=structuredClone(record.value.draft);editor.proposalDraftRecord=record;
    editor.undoRemoval=null;editor.templateUndo=null;editor.templateAdaptation=null;
    editor.draftPersistence=Object.freeze({local:true,remote:false,localOnly:true,updatedAt:record.updatedAt});
    return true;
  }
  async function removeProposalEditorDraft(editor,scope){
    await removeLocalProposalDraft({repository:scope.repository,record:editor.proposalDraftRecord,assertCurrent:()=>assertLocalProposalEditor(editor,scope)});
    assertLocalProposalEditor(editor,scope);
  }
  async function saveSessionDraft(draftOverride=null,scope=captureSessionDraftScope()){
    // Each queued autosave must retain its exact client/session, even if the
    // Coach switches workspace before this asynchronous operation executes.
    const selectedDraft=draftOverride??sessionUi?.draft;
    if(!selectedDraft)return Object.freeze({ok:true,skipped:true,local:false,remote:false});
    scope.assertCurrent();
    const {repository:draftRepository,scopedTransport:transport}=scope;
    const draft=structuredClone(selectedDraft);
    const clientId=String(draft.clientId||'');
    let local=false,remote=false,remoteResult=null,localError=null,remoteError=null;
    try{
      await draftRepository.save(clientId,SESSION_DRAFT_SCOPE,draft);
      local=true;
    }catch(error){
      localError=error;
      reportDiagnostic('session-draft-local-save',error);
    }
    if(runtime.enabled&&draftOnline()){
      try{
        await refreshSessionIfNeeded();
        scope.assertCurrent();
        remoteResult=await transport.upsertSessionDraft(currentToken(),{
          clientId,
          scope:SESSION_DRAFT_SCOPE,
          revision:Number(draft.revision||0),
          draft,
        });
        scope.assertCurrent();
        remote=true;
      }catch(error){
        remoteError=error;
        reportDiagnostic('session-draft-remote-save',error);
      }
    }
    if(!local&&!remote){
      const source=remoteError||localError||new Error('M26_SESSION_DRAFT_PERSISTENCE_FAILED');
      throw Object.assign(new Error(diagnosticCode(source,'session-draft-save')),{status:source?.status});
    }
    const updatedAt=remoteResult?.updatedAt||new Date().toISOString();
    // Never mark a different client's current draft as saved.
    if(scope.isCurrent()&&sessionUi?.draft===selectedDraft){
      sessionUi.draftPersistence=Object.freeze({local,remote,updatedAt});
    }
    return Object.freeze({ok:true,local,remote,updatedAt});
  }
  async function loadSessionDraft(clientId){
    const scope=captureSessionDraftScope();
    scope.assertCurrent();
    const {repository:draftRepository,scopedTransport:transport}=scope;
    let localRecord;
    try{
      localRecord=await draftRepository?.load?.(clientId,SESSION_DRAFT_SCOPE);
    }catch(error){
      reportDiagnostic('session-draft-local-load',error);
    }
    let remoteRecord;
    if(runtime.enabled&&draftOnline()){
      try{
        await refreshSessionIfNeeded();
        scope.assertCurrent();
        const result=await transport.getSessionDraft(currentToken(),clientId,SESSION_DRAFT_SCOPE);
        scope.assertCurrent();
        if(result.found===true){
          remoteRecord={
            ownerId:scope.ownerId,
            clientId,
            scope:SESSION_DRAFT_SCOPE,
            value:structuredClone(result.draft),
            updatedAt:result.updatedAt||null,
            confirmed:false,
            remote:true,
          };
        }
      }catch(error){
        reportDiagnostic('session-draft-remote-load',error);
      }
    }
    scope.assertCurrent();
    const localTime=localRecord?.updatedAt?new Date(localRecord.updatedAt).getTime():0;
    const remoteTime=remoteRecord?.updatedAt?new Date(remoteRecord.updatedAt).getTime():0;
    const selected=remoteRecord&&(!localRecord||remoteTime>=localTime)?remoteRecord:localRecord;
    if(remoteRecord&&selected===remoteRecord){
      try{
        await draftRepository.save(clientId,SESSION_DRAFT_SCOPE,remoteRecord.value);
      }catch(error){
        reportDiagnostic('session-draft-local-cache',error);
      }
    }
    scope.assertCurrent();
    return selected;
  }
  function captureLocalProposalPublication(editor,scope){
    const draft=editor.draft,intent=proposalPublicationIntent(draft);
    const assertEditor=ack=>{assertLocalProposalEditor(editor,scope);if(editor.draft!==draft||!proposalPublicationMatches(intent,draft,ack))throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');};
    return async ack=>{
      assertEditor(ack);
      const published=()=>proposalPublicationVisible(store.getState(),intent);
      if(!published())await hydrate({reason:'session-published-verify'});
      assertEditor(ack);if(!published())throw new Error('M35_SESSION_CONFIRM_NOT_VISIBLE');
      await removeProposalEditorDraft(editor,scope).catch(error=>reportDiagnostic('proposal-draft-cleanup-after-publish',error));
      assertEditor(ack);sessionUi=null;store.navigate('sesion');
    };
  }
  function captureSessionPublication(editor,scope){
    if(editor?.proposalDraftRecord)return captureLocalProposalPublication(editor,scope);
    const draft=editor?.draft;
    const clientId=String(draft?.clientId||'');
    const sessionId=String(draft?.id||'');
    const revision=draft?.revision;
    const assertEditor=()=>{
      scope.assertCurrent();
      if(!draft||sessionUi!==editor||editor.draft!==draft||draft.revision!==revision)
        throw new Error('M26_SESSION_DRAFT_CONTEXT_CHANGED');
    };
    return async()=>{
      assertEditor();
      const published=()=>Boolean(sessionId&&clientId&&(store.getState().collections.sessions||[]).some(item=>String(item?.id||'')===sessionId&&String(item?.clientId||item?.client_id||'')===clientId&&['publicada','published','publicado','disponible'].includes(String(item?.status||'').toLowerCase())));
      if(!published())await hydrate({reason:'session-published-verify'});
      assertEditor();
      if(!published())throw new Error('M35_SESSION_CONFIRM_NOT_VISIBLE');
      await clearSessionDraft(clientId).catch(error=>reportDiagnostic('session-draft-cleanup-after-publish',error));
      assertEditor();
      sessionUi=null;
      store.navigate('sesion');
    };
  }
  async function clearSessionDraft(clientId){
    if(!clientId)return Object.freeze({ok:true,skipped:true});
    const scope=captureSessionDraftScope();
    scope.assertCurrent();
    const {repository:draftRepository,scopedTransport:transport}=scope;
    let local=false,remote=false,localError=null,remoteError=null;
    if(draftRepository){
      try{
        await draftRepository.remove(clientId,SESSION_DRAFT_SCOPE);
        local=true;
      }catch(error){
        localError=error;
        reportDiagnostic('session-draft-local-delete',error);
      }
    }
    if(runtime.enabled&&draftOnline()){
      try{
        await refreshSessionIfNeeded();
        scope.assertCurrent();
        await transport.deleteSessionDraft(currentToken(),clientId,SESSION_DRAFT_SCOPE);
        scope.assertCurrent();
        remote=true;
      }catch(error){
        remoteError=error;
        reportDiagnostic('session-draft-remote-delete',error);
      }
    }
    if(!local&&!remote){
      const source=remoteError||localError||new Error('M26_SESSION_DRAFT_DELETE_FAILED');
      throw Object.assign(new Error(diagnosticCode(source,'session-draft-delete')),{status:source?.status});
    }
    return Object.freeze({ok:true,local,remote});
  }
  async function discardLocalProposalEditor(){
    const editor=sessionUi,scope=captureSessionDraftScope();
    await removeProposalEditorDraft(editor,scope);
    sessionUi=null;store.navigate('sesion');return Object.freeze({ok:true,local:true,remote:false});
  }
  async function discardCurrentSessionDraft(){
    const selectedDraft=sessionUi?.draft||null;
    const clientId=String(selectedDraft?.clientId||'').trim();
    if(!selectedDraft||!clientId)throw new Error('M26_SESSION_DRAFT_REQUIRED');
    if(sessionUi?.proposalDraftRecord)return discardLocalProposalEditor();
    if(!draftOnline())throw new Error('M26_SESSION_DRAFT_DELETE_REQUIRES_CONNECTION');

    // Owner- and workspace-bound lease: hydration may swap identity or the
    // selected client while this async discard waits for a fresh token.
    const actorId=String(store.getSessionActorSnapshot().identity?.id||session?.user?.id||'').trim();
    const assertCurrentDraftScope=()=>{
      const state=store.getState(),identity=state.identity||{};
      const latestActorId=String(identity.id||session?.user?.id||'').trim();
      const role=String(identity.role||'').trim().toLowerCase();
      if(!actorId||latestActorId!==actorId||
        !['coach','entrenador','admin','administrador'].includes(role)||
        sessionUi?.draft!==selectedDraft||
        String(selectedDraft.clientId||'').trim()!==clientId||
        !(state.collections?.clients||[]).some(item=>String(item.id||'')===clientId))
        throw new Error('M26_SESSION_DRAFT_CONTEXT_CHANGED');
    };

    // Remote first to preserve a recoverable local draft on network failure.
    assertCurrentDraftScope();
    await refreshSessionIfNeeded();
    assertCurrentDraftScope();
    await transport.deleteSessionDraft(currentToken(),clientId,SESSION_DRAFT_SCOPE);
    assertCurrentDraftScope();

    try{
      await draftRepository?.remove?.(clientId,SESSION_DRAFT_SCOPE);
    }catch(error){
      reportDiagnostic('session-draft-local-delete-after-remote',error);
      throw Object.assign(new Error('M26_SESSION_DRAFT_LOCAL_DELETE_FAILED'),{cause:error});
    }

    // Do not navigate if another workspace replaced this draft while awaiting I/O.
    if(sessionUi?.draft!==selectedDraft)throw new Error('M26_SESSION_DRAFT_CONTEXT_CHANGED');
    sessionUi=null;
    store.navigate('sesion');
    return Object.freeze({ok:true,local:true,remote:true});
  }
  async function restoreExecution({signal,manual=false,entryCurrent=()=>true}={}){
    const ownerCoordinator=recoveryCoordinator;
    const ownerUserId=String(session?.user?.id||'');
    const ownerLease=hydrationLeaseFor(session);
    const getScope=()=>{
      if(!entryCurrent()||!ownerCoordinator||recoveryCoordinator!==ownerCoordinator||!ownerUserId||
        String(session?.user?.id||'')!==ownerUserId||hydrationLeaseFor(session)!==ownerLease||sessionUi||datedUi?.hasBlockingWorkout())return null;
      const scope=store.getWorkspaceScopeSnapshot();
      if(!['client','coach'].includes(scope.identity?.role)||scope.identity.id!==ownerUserId||
        (manual?scope.activeArea!=='sesion':scope.activeArea!=='hoy'))return null;
      return JSON.stringify(scope);
    };
    const scope=store.getWorkspaceScopeSnapshot();
    const clientId=scope.identity?.role==='client'?scope.identity.clientId:scope.selectedClientId;
    if(!clientId)return false;
    // Restrict the read to the selected authorized client; do not scan every
    // Coach client on login or implicitly enter another client's workspace.
    return runLocalRecoveryRead({getScope,subscribe:store.subscribeInvalidation,signal,
      read:()=>ownerCoordinator.list({clientId}),commit:snapshots=>{
        const snapshot=selectLocalRecoverySnapshot({state:store.getState(),snapshots,ownerId:ownerUserId,requireUnique:manual,
          resolve:args=>resolveRecoveredSessionForEntry({...args})});
        if(!snapshot?.execution||!snapshot?.session)return false;
        sessionUi={draft:null,query:'',actionState:createActionState(),session:snapshot.session,execution:snapshot.execution,
          sessionRevision:snapshot.sessionRevision??snapshot.session.revision??0,appointmentId:snapshot.appointmentId||null};
        sessionUi.actionState.status='success';sessionUi.actionState.message='Sesión recuperada desde este dispositivo.';store.navigate('sesion');if(manual)render();return true;
      }});
  }
  async function resumeInterruptedExecution({signal}={}){
    return workspaceEntryGate.run('resume-local-workout',({isCurrent})=>restoreExecution({signal,manual:true,entryCurrent:isCurrent}));
  }
  async function restoreExecutionAfterAuthentication(){
    const entryCurrent=workspaceEntryGate.capturePassive();
    return recoverExecutionAfterAuthentication({
      restoreExecution:(options)=>restoreExecution({...options,entryCurrent}),
      pendingIriExternalReportIntent,reportDiagnostic,
    });
  }
  function surfaceWorkspaceError(error){
    const detail=reportDiagnostic('session-workspace',error);
    const message=`${friendlyError(error)} Código: ${detail.code}.`;
    const node=root.querySelector?.('[data-workflow-status="session"]');
    if(node){node.textContent=message;node.dataset.status='error';}
    if(sessionUi){sessionUi.actionState.status='error';sessionUi.actionState.message=message;render();}
    try{globalThis.dispatchEvent?.(new CustomEvent('m26:toast',{detail:{message}}));}catch{}
  }
  function onOpenBuilderEvent(event){void onOpenBuilder(event).catch(surfaceWorkspaceError);}
  function onProposalDraftEvent(event){
    const detail=event?.detail;if(!detail||typeof detail!=='object')return;
    const completion=Promise.resolve().then(()=>openProposalDraft(detail));
    detail.completion=completion;void completion.catch(error=>reportSoftDiagnostic('proposal-draft-entry',error));
  }
  async function openProposalDraft(detail){
    const {action,actorId,clientId,proposal,scope:requestedScope}=detail;
    const scope=captureSessionDraftScope();
    const assertCurrent=(entryCurrent=()=>true)=>{
      scope.assertCurrent();
      if(!entryCurrent()||scope.ownerId!==actorId||typeof detail.isCurrent!=='function'||!detail.isCurrent())throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
      assertProposalWorkspace(store.getRouteAuthorizationSnapshot(),{actorId,clientId});
      if(sessionUi?.execution||sessionUi?.draft||datedUi?.hasBlockingWorkout())throw new Error('M42_WORKSPACE_ALREADY_ACTIVE');
    };
    assertCurrent();
    if(action==='list-intelligence-drafts'){
      const list=await listLocalProposalDrafts({repository:scope.repository,actorId,clientId,state:store.getState()});assertCurrent();return list;
    }
    if(!['transfer-intelligence','recover-intelligence-draft'].includes(action))throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
    return workspaceEntryGate.run('proposal:'+clientId+':'+String(proposal?.proposalId||requestedScope||''),async({isCurrent})=>{
      const assertEntry=()=>assertCurrent(isCurrent);assertEntry();
      const options={repository:scope.repository,actorId,clientId,assertCurrent:assertEntry};
      const record=action==='transfer-intelligence'
        ?await createLocalProposalDraft({...options,proposal,catalog})
        :await recoverLocalProposalDraft({...options,scope:requestedScope,state:()=>store.getState()});
      assertEntry();
      const draft=structuredClone(record.value.draft);draft.previewAccepted=false;
      sessionUi={draft,proposalDraftRecord:record,query:'',filters:{},undoRemoval:null,templateUndo:null,templateAdaptation:null,
        templates:sessionTemplateRepository?.list?.()||[],actionState:{...createActionState(),status:'success',message:'Borrador independiente guardado en este dispositivo. Revisa las indicaciones, selecciona la modalidad y confirma antes de publicar.'},
        draftPersistence:Object.freeze({local:true,remote:false,localOnly:true,updatedAt:record.updatedAt}),execution:null,session:null};
      store.navigate('sesion');render();return true;
    });
  }

  function onStartSessionEvent(event){
    const completion=onStartSession(event);
    // CustomEvent dispatch is synchronous. Expose the actual asynchronous
    // workspace preparation result to the originating workflow action.
    if(event?.detail&&typeof event.detail==='object')event.detail.completion=completion;
    // A programmatic event with no awaiter must never cause an unhandled
    // rejection or silence diagnostics.
    void completion.catch(error=>reportSoftDiagnostic('session-entry',error));
  }
  function safeAppPath(){const pathname=String(locationLike?.pathname||'/');return pathname.startsWith('/')&&!pathname.startsWith('//')?pathname:'/';}
  function replaceAppLocation(target){try{historyLike?.replaceState?.(null,'',target);}catch{}}
  function sanitizePendingIriExternalReportIntent(){
    if(!pendingIriExternalReportIntent)return;
    if(pendingIriExternalReportIntent.status!=='valid'){replaceAppLocation(safeAppPath());return;}
    const safe=new URL(iriExternalReportAppUrl(pendingIriExternalReportIntent.assessmentId));
    replaceAppLocation(`${safe.pathname}${safe.search}`);
  }
  async function consumePendingIriExternalReportIntent(){
    const intent=pendingIriExternalReportIntent;if(!intent)return false;
    pendingIriExternalReportIntent=null;replaceAppLocation(safeAppPath());
    store.navigate('informes');
    try{
      const context=resolveIriExternalReportIntent(store.getState(),intent);
      store.selectIriAssessment?.(context.assessmentId);
      render();
      await iriExternalReports.openAssessmentReport(context.assessmentId);
      return true;
    }catch{
      render();
      try{globalThis.dispatchEvent?.(new CustomEvent('m26:toast',{detail:{message:'El documento solicitado no está disponible para este expediente.'}}));}catch{}
      return false;
    }
  }
  async function setupAuthenticated(){
    const authAttemptId=currentAuthAttemptId;
    const setupOwner=hydrationLeaseFor(session);
    const ensureCurrentSetup=()=>{
      if(!setupOwner||hydrationLeaseFor(session)!==setupOwner||
        (authAttemptId!==null&&!authWatchdog.isCurrent(authAttemptId)))
        throw new Error('M26_AUTH_ATTEMPT_SUPERSEDED');
    };
    ensureCurrentSetup();
    qaStage('rc64-setup-start');
    destroyControllers();sessionUi=null;
    // The catalog is independent from the authenticated snapshot. Start it in
    // parallel so a healthy-but-slow backend does not turn a successful MFA
    // ceremony into a false recovery screen. Keep its own hard deadline and
    // surface any real catalog failure only when the shell is ready to use it.
    const catalogSetupPromise=withAuthOperationTimeout(
      ()=>fetchCatalog(),
      {timeoutMs:AUTH_CATALOG_TIMEOUT_MS,code:'M26_AUTH_CATALOG_TIMEOUT'},
    ).then(
      ()=>Object.freeze({ok:true,error:null}),
      (error)=>Object.freeze({ok:false,error}),
    );
    const hydrationResult=await hydrate({reason:'login'});
    ensureCurrentSetup();
    const {installed,runtimeRegistry}=hydrationResult;
    qaStage('rc64-setup-hydrate-ready');

    shell=createShellController({root,store,renderRoute,getCoachCockpit:()=>coachCockpitForCurrentFrame});
    // New history transport is NEVER issued in the default app path.
    // It requires an explicit QA-only opt-in after SQL/core role contracts,
    // pagination, device history UI and Egress benchmark are certified.
    const freeHistoryDemandEnabled=runtime.qaOnly===true&&runtime.canary===true
      &&runtimeConfig?.freeClientCompletedHistoryDemand===true
      &&store.getSessionActorSnapshot().identity?.role==='client'
      &&String(session?.user?.email||'').trim().toLowerCase()==='qa.rc74.client-a@iberfit.cl';
    if(freeHistoryDemandEnabled){
      clientHistoryDemand=createClientHistoryDemandController({
        root,store,transport,enabled:true,
        getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},
        getOwner:()=>hydrationLeaseFor(session),
        isOnline:()=>globalThis.navigator?.onLine!==false,
        render,
      });
      clientHistoryDemand.mount();
    }
    // The multiapp gateway is visible during progressive shell paint, so its handler must exist first.
    root.addEventListener('m26:switch-role',onSwitchRole);
    qaStage('rc64-shell-mount-start');
    shell.mount({progressive:true});
    qaStage('rc64-shell-frame-ready');
    await yieldWorkspacePaint();
    ensureCurrentSetup(); // Late result cannot repaint after login timeout/retry.
    qaStage('rc64-shell-first-paint-ready');

    const catalogSetup=await catalogSetupPromise;
    ensureCurrentSetup(); // Even successful catalog may outlive a failed auth attempt.
    if(!catalogSetup.ok)throw catalogSetup.error;
    qaStage('rc64-setup-catalog-ready');

    const ownerId=session.user.id;
    // One rollout surface: QA stays available; PROD requires an explicit
    // exact-host/project runtime switch only AFTER backend grants and M44.
    // Neither branch queries the date calendar automatically at login.
    const datedQa=runtime.qaOnly===true&&runtime.canary===true
      &&runtime.projectRef==='gjztkdwfmunnzhtvxrsu';
    const datedProd=runtime.datedTrainingProductionReleased===true;
    if(datedQa||datedProd){
      try{
        datedUi=createDatedOccurrenceQaUi({
          enabled:true,productionReleased:datedProd,
          newStartsEnabled:datedQa||runtime.datedTrainingProductionStartsEnabled===true,
          root,ownerId,projectRef:runtime.projectRef,transport,
          getState:()=>store.getDatedTrainingSnapshot(),onRender:render,
          getMediaMap:()=>mediaMap,getCatalogExercise:id=>catalog?.get?.(id)||null,
          getAuthContext:async()=>{
            await refreshSessionIfNeeded();
            const identity=store.getSessionActorSnapshot().identity||{};
            if(!session?.user?.id||String(session.user.id)!==String(ownerId))
              throw new Error('M26_U60_AUTH_IDENTITY_CHANGED');
            return {userId:ownerId,role:String(identity.role||'').toLowerCase(),
              clientId:String(identity.clientId||''),
              accessToken:currentToken()};
          },
        });
        datedUi.mount();
      }catch(error){
        datedUi?.destroy?.();datedUi=null;
        reportSoftDiagnostic('u60-dated-closed-unavailable',error);
      }
    }
    const operationOwnerLease=hydrationLeaseFor(session);
    async function operationOwnerToken(){
      if(!operationOwnerLease||hydrationLeaseFor(session)!==operationOwnerLease)throw new Error('M26_AUTH_OWNER_CHANGED');
      await refreshSessionIfNeeded();
      if(hydrationLeaseFor(session)!==operationOwnerLease||session?.user?.id!==ownerId)throw new Error('M26_AUTH_OWNER_CHANGED');
      return currentToken();
    }
    operationRepository=createKeyValueOperationRepository({ownerId});draftRepository=createEngagementDraftRepository({ownerId});sessionTemplateRepository=createSessionTemplateRepository({ownerId});telemetryOutbox=createTelemetryDurableOutbox({ownerId});
    qaStage('rc64-setup-repositories-ready');
    telemetryRemoteSync=createTelemetryRemoteSync({transport,outbox:telemetryOutbox,getToken:operationOwnerToken,isOnline:()=>navigator.onLine!==false,onDiagnostic:(code,error)=>reportDiagnostic(code,error)});
    commandBus=createCommandBus({transport,repository:operationRepository,getToken:operationOwnerToken,rehydrate:hydrate,onPostAckRefreshError:(error)=>reportDiagnostic('session-completion-refresh-after-ack',error),registry:runtimeRegistry.registry.length?runtimeRegistry.registry:M26_COMMAND_REGISTRY,getRole:()=>store.getSessionActorSnapshot().identity?.role,
      // Explicit QA synthetic Client A rollout: no PROD or other actor has
      // deferred post-ACK reads. Confirmation and CAS remain immediate.
      progressAckRefreshWindowMs:runtime.qaOnly===true&&runtime.canary===true
        &&runtimeConfig?.freeClientProgressAckDeferredQa===true
        &&String(session?.user?.email||'').trim().toLowerCase()==='qa.rc74.client-a@iberfit.cl'
        ?15000:0,
      getRefreshOwner:()=>hydrationLeaseFor(session),
    });
    const service=createEngagementCommandService({commandBus,installedRegistry:installed,getRole:()=>store.getSessionActorSnapshot().identity?.role,isOnline:()=>navigator.onLine!==false});
    adminService=createAdminCommandService({transport:adminTransport,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},getAdminState:()=>store.getAdminSnapshot(),getSessionLease:()=>store.getSessionActorSnapshot().identity?.role==='admin'?hydrationLeaseFor(session):null,isOnline:()=>navigator.onLine!==false,refreshState:hydrate,onRefreshError:(error)=>reportDiagnostic('admin-refresh-after-ack',error)});
    communicationService=createCommunicationService({transport:communicationTransport,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},getState:()=>store.getCommunicationSnapshot(),getIdentity:()=>store.getSessionActorSnapshot().identity,getRole:()=>store.getSessionActorSnapshot().identity?.role,isOnline:()=>navigator.onLine!==false,refreshState:hydrate});
    qaStage('rc64-setup-services-ready');
    recoveryStore=createExecutionRecoveryStore({ownerId});
    const scopedRecoveryStore=recoveryStore;
    const scopedRecoveryCurrent=()=>recoveryStore===scopedRecoveryStore
      &&session?.user?.id===ownerId;
    recoveryCoordinator=createExecutionRecoveryCoordinator({
      store:scopedRecoveryStore,commandBus,isOnline:()=>navigator.onLine!==false,
      getActiveContext:()=>scopedRecoveryCurrent()?sessionUi:null,
      isCurrentOwner:scopedRecoveryCurrent,
      canReviewConflict:(context)=>{
        if(!scopedRecoveryCurrent()||sessionUi!==context)return false;
        return sessionConflictReviewAuthorization({ownerId,context,
          state:store.getSessionReviewScopeSnapshot(context.execution?.clientId,context.execution?.sessionId)});
      },
      getDetachedReviewScope:()=>{
        if(!scopedRecoveryCurrent()||sessionUi||datedUi?.hasBlockingWorkout())return null;
        const scope=store.getRouteAuthorizationSnapshot();
        if(scope.activeArea!=='sesion'||scope.hydration?.status!=='ready')return null;
        const clientId=scope.identity?.role==='client'?scope.identity.clientId:scope.selectedClientId;
        const client=scope.collections.clients.find(row=>row.id===clientId);
        if(!client||!trainingServiceActive(client))return null;
        const role=sessionConflictClientAuthorization({ownerId,clientId,
          state:store.getSessionReviewScopeSnapshot(clientId,'')});
        return role?{role,clientId}:null;
      },
      canReviewDetachedConflict:(snapshot)=>scopedRecoveryCurrent()&&sessionConflictReviewAuthorization({ownerId,context:snapshot,
        state:store.getSessionReviewScopeSnapshot(snapshot.execution.clientId,snapshot.execution.sessionId)}),
      onReconcileError:(error)=>{if(scopedRecoveryCurrent())reportDiagnostic('session-recovery-reconcile',error);},
    });
    // EX37 · Synthetic Canary opt-in only; never active for real clients or PROD.
    // No storage opening, phrase derivation or network request until an explicit review.
    if(protectedRecoveryReviewQaEnabled({runtime,config:runtimeConfig,email:session?.user?.email})){
      protectedRecoveryReviewUi=createProtectedRecoveryReviewUi({root,ownerId,projectRef:runtime.projectRef,
        subscribe:store.subscribeInvalidation,
        getScope:()=>{
          if(!scopedRecoveryCurrent()||hydrationLeaseFor(session)!==operationOwnerLease||!currentToken()||
            !Number.isSafeInteger(session?.expiresAt)||session.expiresAt<=Math.floor(Date.now()/1000)||
            sessionUi||datedUi?.hasBlockingWorkout())return null;
          const scope=store.getRouteAuthorizationSnapshot();
          if(scope.activeArea!=='sesion'||scope.hydration?.status!=='ready')return null;
          const clientId=scope.identity?.role==='client'?scope.identity.clientId:scope.selectedClientId;
          const client=scope.collections.clients.find(row=>row.id===clientId);
          if(!client||!trainingServiceActive(client))return null;
          const role=sessionConflictClientAuthorization({ownerId,clientId,state:store.getSessionReviewScopeSnapshot(clientId,'')});
          return role?{ownerId,projectRef:runtime.projectRef,role,clientId}:null;
        },
        canReviewSnapshot:(snapshot,scope)=>snapshot.execution?.clientId===scope.clientId&&
          sessionConflictReviewAuthorization({ownerId,context:snapshot,
            state:store.getSessionReviewScopeSnapshot(snapshot.execution.clientId,snapshot.execution.sessionId)})===scope.role,
      });
      protectedRecoveryReviewUi.mount();
    }
    iriExternalReports=createIriExternalReportController({root,store,runtime,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},isOnline:()=>navigator.onLine!==false});
    iriPhotogrammetry=createIriPhotogrammetryController({root,store,runtime,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},isOnline:()=>navigator.onLine!==false,onDiagnostic:(code,error)=>reportDiagnostic(code,error)});
    iriReportGovernance=createIriReportGovernanceService({runtime});
    evolutionReportGovernance=createEvolutionReportGovernanceService({runtime});
    productivity=createCoachProductivityController({root,store,ownerId});
    motion=createM26MotionController({root});
    guidance=createContextualGuidanceController({root});
    onboarding=createProgressiveOnboardingController({
      root,
      identityProvider:()=>{
        const state=(store.getOnboardingAccessSnapshot?.()??store.getState())||{};
        const identity=state.identity||{};
        const applicationAccess=state.applicationAccess||{};
        const roleChoiceConfirmed=applicationAccess.roleChoiceConfirmed===true||!canSwitchApplication(applicationAccess);
        return {
          userId:session?.user?.id||'',
          role:roleChoiceConfirmed?(activeApplicationRole||identity.role||''):'',
        };
      },
      stateProvider:()=>store.getState(),
      // No clone or per-client full-history traversal during a route paint.
      // Readiness still comes from canonical, confirmed, owner-scoped truth.
      launchJourneyProvider:()=>store.getCoachLaunchJourney(),
      nativeHealthReady:()=>wearables?.productionHealthReady?.()===true,
      connectNativeHealth:async(scopes)=>{
        if(!wearables?.startProductionHealthConnection)
          throw new Error('M26_V46_PROD_NATIVE_REQUIRED');
        return wearables.startProductionHealthConnection(scopes);
      },
      reviewNativeHealth:async()=>{
        if(!wearables?.reviewProductionHealthPermissions)
          throw new Error('M26_V46_PROD_NATIVE_REQUIRED');
        return wearables.reviewProductionHealthPermissions();
      },
    });
    mediaExperience=createExerciseVideoExperienceController({root});
    avatarController=createClientAvatarController({root,runtime,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},getIdentity:()=>store.getSessionActorSnapshot().identity||{}});
    // Independent, demand-only professional measurements. Each request is
    // fenced to the authenticated session lease AND selected expediente.
    function professionalFollowupSession(){
      const s=store.getRouteAuthorizationSnapshot(),actorId=s.identity?.id;
      return s.identity?.role==='coach'&&actorId&&session?.user?.id===actorId?{actorId,lease:hydrationLeaseFor(session)}:null;
    }
    function professionalReportSelectionScope(){
      const s=store.getRouteAuthorizationSnapshot(),actorId=s.identity?.id,clientId=s.selectedClientId;
      if(s.identity?.role!=='coach'||!actorId||!clientId||!session)return null;
      const client=s.collections.clients.find(x=>x.id===clientId);
      const auth=professionalFollowupSession();
      return auth&&client&&hasTrainingService(client)?{...auth,clientId}:null;
    }
    // Release switch is deliberately absent from current deployment config.
    // Enable only after V49 server capability, authenticated and physical QA.
    // This UI gate is not authorization; RPC repeats live session/consent checks.
    function coachActivityScope(){
      const apple=transport?.connected360AppleCandidateAvailable?.()===true;
      const android=transport?.connected360AndroidDetailCandidateAvailable?.()===true;
      if(!apple&&!android&&(runtimeConfig?.connected360CoachActivityCertified!==true
        ||runtime.environment!=='production'||runtime.qaOnly!==false))return null;
      const area=store.getRouteAuthorizationSnapshot().activeArea;
      const auth=professionalReportSelectionScope();
      return auth&&['expediente','sesion'].includes(area)?{...auth,area,provider:apple?'apple_health':'health_connect'}:null;
    }
    async function readCoachActivity(scope,stillCurrent,{signal,trendDays=null,detailPage=false,androidDetailPage=false,cursor=null}={}){
      const check=()=>{if(signal?.aborted||!stillCurrent()||!sameConnected360CoachScope(scope,coachActivityScope()))
        throw Error('M26_V49_STALE_COACH_SCOPE');};
      check();
      if(typeof detailPage!=='boolean'||(detailPage&&(trendDays!==null||scope.area!=='expediente'||scope.provider!=='apple_health'))||(!detailPage&&!androidDetailPage&&cursor!==null))throw Error('M26_V59_SCOPE_INVALID');
      if(typeof androidDetailPage!=='boolean'||(androidDetailPage&&(detailPage||trendDays!==null||scope.area!=='expediente'||transport.connected360AndroidDetailCandidateAvailable?.()!==true)))throw Error('M26_V60_SCOPE_INVALID');
      if(trendDays!==null&&(scope.area!=='expediente'||scope.provider!=='apple_health'||![7,28,90,365].includes(trendDays)))throw Error('M26_V58_SCOPE_INVALID');
      await refreshSessionIfNeeded();check();
      const token=currentToken();
      await ensurePrivilegedActionAssurance({transport,token,userId:scope.actorId,friendlyName:'IBERFIT · seguimiento profesional'});check();
      if(androidDetailPage){
        const result=await transport.connected360AndroidCandidateCoachActivityPage(token,scope.clientId,cursor,{signal,stillCurrent:()=>{check();return true;}});check();return result;
      }
      if(detailPage){
        const result=await transport.connected360AppleCandidateCoachActivityPage(token,scope.clientId,cursor,{signal,stillCurrent:()=>{check();return true;}});check();return result;
      }
      if(trendDays!==null){
        const result=await transport.connected360AppleCandidateCoachTrends(token,scope.clientId,trendDays,{signal});check();return result;
      }
      if(scope.provider==='apple_health'){
        let payloads;
        if(transport.connected360DualCoachCandidateAvailable?.()===true){
          payloads=await transport.connected360DualCoachCandidateDays(token,scope.clientId,{signal,stillCurrent});check();
        }else{
          const payload=await transport.connected360AppleCandidateCoachExerciseDays(token,scope.clientId,{signal});check();
          payloads=[payload];
        }
        const now=new Date(),confirmedRows=confirmedCoachTrainingRows(store.getRenderSnapshot(),scope.clientId,{now});
        check();return connected360MultiProviderCoachActivityView(payloads,{clientId:scope.clientId,now,confirmedRows});
      }
      let payload;
      if(transport.connected360AndroidDetailCandidateAvailable?.()===true){
        payload=await transport.connected360AndroidCandidateCoachExerciseDays(token,scope.clientId,{signal});check();
      }else{
        payload=await transport.connected360ProductionCoachExerciseDays(token,scope.clientId);check();
      }
      const now=new Date();
      const confirmedRows=confirmedCoachTrainingRows(store.getRenderSnapshot(),scope.clientId,{now});
      check();return connected360CoachActivityView(payload,{clientId:scope.clientId,now,confirmedRows});
    }
    function professionalFollowupScope(){
      if(store.getRouteAuthorizationSnapshot().activeArea!=='expediente')return null;
      return professionalReportSelectionScope();
    }
    async function professionalFollowupRequest(clientId,signal,dispatch){
      const owner=hydrationLeaseFor(session),scope=professionalFollowupScope();
      const check=()=>{const current=professionalFollowupScope();if(!owner||hydrationLeaseFor(session)!==owner||signal?.aborted||!scope||current?.actorId!==scope.actorId||current?.clientId!==clientId||scope.clientId!==clientId)throw Error('M26_GX_FOLLOWUP_STALE_SCOPE');};
      check();await refreshSessionIfNeeded();check();
      const token=currentToken();
      await ensurePrivilegedActionAssurance({transport,token,userId:scope.actorId,friendlyName:'IBERFIT · seguimiento profesional'});check();
      const result=await dispatch(token);check();return result;
    }
    const professionalFollowupController=createProfessionalFollowupController({root,getScope:professionalFollowupScope,getSessionScope:professionalFollowupSession,getReportScope:professionalReportSelectionScope,subscribe:store.subscribeInvalidation,
      read:(clientId,options)=>professionalFollowupRequest(clientId,options.signal,token=>transport.professionalFollowupHistory(token,clientId,options)),
      readRecent:(clientId,options)=>professionalFollowupRequest(clientId,options.signal,token=>transport.professionalFollowupRecent(token,clientId,options)),
      readDetail:(clientId,operationId,options)=>professionalFollowupRequest(clientId,options.signal,token=>transport.professionalFollowupDetail(token,clientId,operationId,options)),
      findPublication:(clientId,a,b,options)=>professionalFollowupRequest(clientId,options.signal,token=>transport.findProfessionalPublication(token,clientId,a,b,options)),
      listPublications:(clientId,options)=>professionalFollowupRequest(clientId,options.signal,token=>transport.listProfessionalPublications(token,clientId,options)),
      readPublication:(clientId,id,options)=>professionalFollowupRequest(clientId,options.signal,token=>transport.readProfessionalPublication(token,clientId,id,options)),
      publish:(draft,operationId,options)=>professionalFollowupRequest(draft.clientId,options.signal,token=>transport.publishProfessionalComparison(token,draft,operationId,options)),
      withdraw:(draft,operationId,options)=>professionalFollowupRequest(draft.clientId,options.signal,token=>transport.withdrawProfessionalPublication(token,draft,operationId,options)),
      recoverPublication:(op,options)=>professionalFollowupRequest(op.payload.draft.clientId,options.signal,token=>transport.recoverProfessionalPublication(token,op,options)),
      readReportProof:(heads,options)=>professionalFollowupRequest(options.clientId,options.signal,token=>transport.readProfessionalReportProof(token,heads,options)),
      record:(payload,options)=>professionalFollowupRequest(payload.clientId,options.signal,token=>transport.recordProfessionalFollowup(token,payload,options)),
      rectify:(payload,options)=>professionalFollowupRequest(payload.clientId,options.signal,token=>transport.voidProfessionalFollowup(token,payload,options)),
      reviewGoal:(clientId,row)=>{if(professionalFollowupScope()?.clientId!==clientId)return '';const state=store.getRenderSnapshot();const cycle=selectCurrentTrainingCycle(recordsForClient(state,'trainingCycles',clientId),{clientId,now:new Date()});return goalReviewText(buildProfessionalGoalMeasurementReview(state,clientId,cycle,row));},
    });
    const coachInvitationAttempts=createInvitationAttemptTracker();
    // Only the explicit QA certification transport can create a binding.
    const documentCoachApiForReport=transport?.connected360DocumentCandidateAvailable?.()===true?reportId=>{
      const readScope=()=>documentCoachReportScope(store.getState(),reportId,{actorId:session?.user?.id,lease:hydrationLeaseFor(session)});
      const scope=readScope();if(!scope)return null;
      const preview=scope.status==='aprobado'?documentCoachApprovedPreview(store.getState(),scope):null;
      const stillCurrent=()=>sameDocumentCoachScope(scope,readScope())&&(scope.status!=='aprobado'||JSON.stringify(preview)===JSON.stringify(documentCoachApprovedPreview(store.getState(),scope)));
      const api=createDocumentCoachApi({transport,getScope:()=>stillCurrent()?scope:null,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},ensureAssurance:(token,userId)=>ensurePrivilegedActionAssurance({transport,token,userId,friendlyName:'IBERFIT · autorización de informe'})});
      return {api,stillCurrent,scope,preview,onTransition:async()=>{if(stillCurrent())await hydrate({reason:'connected360-document-transition'});}};
    }:null;
    const documentCoachDraftCreate=transport?.connected360DocumentCandidateAvailable?.()===true?async(payload,assertEditorCurrent)=>{
      const lease=hydrationLeaseFor(session),actorId=session?.user?.id;
      const check=()=>{assertEditorCurrent();const state=store.getState();if(!lease||hydrationLeaseFor(session)!==lease||session?.user?.id!==actorId||state.identity?.id!==actorId||state.identity?.role!=='coach'||state.selectedClientId!==payload.clientId||transport.connected360DocumentCandidateAvailable()!==true)throw Error('GX_DOCUMENT_COACH_SCOPE_CHANGED');};
      check();await refreshSessionIfNeeded();check();const token=currentToken();
      await ensurePrivilegedActionAssurance({transport,token,userId:actorId,friendlyName:'IBERFIT · autorización de informe'});check();
      return transport.createReportDraft(token,payload);
    }:null;
    workflow=createWorkflowController({root,store,commandBus,catalog,mediaMap,draftRepository,professionalFollowupController,refreshState:hydrate,getSessionLease:()=>hydrationLeaseFor(session),documentCoachApiForReport,documentCoachDraftCreate,createCustomExercise:async(payload)=>{await refreshSessionIfNeeded();return transport.createCustomExercise(currentToken(),payload);},renameExercise:async(payload)=>{await refreshSessionIfNeeded();return transport.renameExercise(currentToken(),payload);},updateExerciseMeasurementProfile:async(payload)=>{await refreshSessionIfNeeded();return transport.updateExerciseMeasurementProfile(currentToken(),payload);},refreshCatalog:()=>fetchCatalog({force:true}),getRegistry:()=>runtimeRegistry.registry,onRender:render,
      // When U60 is released in PROD, a Coach withdrawal must also check
      // all dated occurrences. Do not silently fall back to legacy-only
      // retirement authorization just because this is not the QA hostname.
      verifySessionDateRetirement:datedUi?.enabled===true
        ?async({clientId,sessionId})=>{
          if(!datedUi?.enabled||typeof datedUi.verifySessionRetirement!=='function')
            throw new Error('M26_U60_RETIRE_CALENDAR_NOT_AVAILABLE');
          return datedUi.verifySessionRetirement({clientId,sessionId});
        }:null,
      getIriExternalReport:(assessmentId,{variant='client'}={})=>variant==='coach'?iriExternalReports.coachReportForPdf(assessmentId):iriExternalReports.clientReportForPdf(assessmentId),getIriPhotogrammetryReport:(assessmentId,{variant='client'}={})=>iriPhotogrammetry.clientSnapshotForPdf(assessmentId,{audience:variant==='coach'?'coach':'client'}),ensureIriPhysicalConsent:(payload)=>iriPhotogrammetry.ensurePhysicalConsent(payload),issueEvolutionReport:async(reportId)=>{await refreshSessionIfNeeded();return evolutionReportGovernance.issue(currentToken(),{reportId});},getLatestEvolutionPdf:async(reportId)=>{await refreshSessionIfNeeded();return evolutionReportGovernance.latest(currentToken(),{reportId});},getEvolutionPdfHistory:async(reportId)=>{await refreshSessionIfNeeded();return evolutionReportGovernance.history(currentToken(),{reportId});},openEvolutionPdfById:async(issuanceId)=>{await refreshSessionIfNeeded();return evolutionReportGovernance.open(currentToken(),{issuanceId});},downloadEvolutionPdf:async(issuanceId,sha256)=>{await refreshSessionIfNeeded();return evolutionReportGovernance.download(currentToken(),{issuanceId,sha256});},withdrawEvolutionPdf:async(issuanceId,reason)=>{await refreshSessionIfNeeded();return evolutionReportGovernance.withdraw(currentToken(),{issuanceId,reason});},issueIriReport:async(assessmentId,{variant='client'}={})=>{await refreshSessionIfNeeded();return iriReportGovernance.issue(currentToken(),{assessmentId,audience:variant});},getIriReportHistory:async(assessmentId)=>{await refreshSessionIfNeeded();return iriReportGovernance.history(currentToken(),{assessmentId});},openIriIssuedReport:async(issuanceId)=>{await refreshSessionIfNeeded();return iriReportGovernance.open(currentToken(),{issuanceId});},withdrawIriIssuedReport:async(issuanceId,reason)=>{await refreshSessionIfNeeded();return iriReportGovernance.withdraw(currentToken(),{issuanceId,reason});},createReportDraft:async(payload)=>{await refreshSessionIfNeeded();return transport.createReportDraft(currentToken(),payload);},getRemoteDraft:async(clientId,assessmentId)=>{await refreshSessionIfNeeded();return transport.getIriDraft(currentToken(),clientId,assessmentId);},upsertRemoteDraft:async(payload)=>{await refreshSessionIfNeeded();return transport.upsertIriDraft(currentToken(),payload);},deleteRemoteDraft:async(clientId,assessmentId)=>{await refreshSessionIfNeeded();return transport.deleteIriDraft(currentToken(),clientId,assessmentId);},isOnline:()=>navigator.onLine!==false,inviteClientAccess:async({clientId,operationId})=>{
      const lease=hydrationLeaseFor(session);const actorId=session?.user?.id;
      const assertCurrent=()=>{if(!lease||hydrationLeaseFor(session)!==lease||store.getSessionActorSnapshot().identity?.role!=='coach'||store.getSessionActorSnapshot().identity?.id!==actorId)throw Error('M26_INVITATION_SESSION_CHANGED');};
      assertCurrent();const attempt=coachInvitationAttempts.begin(lease,clientId,()=>operationId);
      await refreshSessionIfNeeded();assertCurrent();const token=currentToken();
      await ensurePrivilegedActionAssurance({transport,token,userId:actorId,friendlyName:'IBERFIT · confirmar invitación a cliente'});assertCurrent();
      const receipt=await transport.coachInviteClient(token,{clientId,operationId:attempt});assertCurrent();
      coachInvitationAttempts.settle(lease,clientId,attempt,receipt);return receipt;
    },createClientDraft:async(payload)=>{
      const lease=hydrationLeaseFor(session),actorId=session?.user?.id,role=store.getSessionActorSnapshot().identity?.role;
      const assertCurrent=()=>{if(!lease||!['coach','admin'].includes(role)||hydrationLeaseFor(session)!==lease||store.getSessionActorSnapshot().identity?.role!==role||store.getSessionActorSnapshot().identity?.id!==actorId)throw Error('M26_INVITATION_SESSION_CHANGED');};
      assertCurrent();await refreshSessionIfNeeded();assertCurrent();const token=currentToken();
      await ensurePrivilegedActionAssurance({transport,token,userId:actorId,friendlyName:'IBERFIT · confirmar creación de cliente'});assertCurrent();
      await transport.clientOnboardingPreflight(token);assertCurrent();const result=await transport.createClientDraft(token,payload);assertCurrent();
      const verified=await waitForCreatedClient({result,payload,fetchSnapshot:async()=>{assertCurrent();const snapshot=await transport.bootstrap(token);assertCurrent();return snapshot;}});
      assertCurrent();await hydrate({reason:'client-created'});assertCurrent();return verified;
    }});
    const documentConsentApi=createDocumentConsentApi({transport,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},getScope:()=>{
      const identity=store.getSessionActorSnapshot().identity;
      return identity?.role==='client'&&identity.id===ownerId&&session?.user?.id===ownerId&&identity.clientId
        ?{ownerId,clientId:identity.clientId,lease:hydrationLeaseFor(session)}:null;
    }});
    engagement=createEngagementController({root,store,draftRepository,service,refreshState:({reason}={})=>hydrate({reason:reason||'engagement-refresh'})});wearables=createWearableController({root,store,ownerId,transport,documentConsentApi,productionHistoryEnabled:runtime.environment==='production'&&runtime.qaOnly===false,getCoachActivityScope:coachActivityScope,readCoachActivity,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},refreshState:({reason}={})=>hydrate({reason:reason||'wearables-refresh'}),isOnline:()=>navigator.onLine!==false});verification=createVerificationController({root,commandBus,repository:operationRepository,store});
    rc39=createRc39Controller({root,store,commandBus,transport:rc39Transport,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},refreshState:hydrate,render});
    communication=createCommunicationController({root,store,service:communicationService,render});
    admin=createAdminController({root,store,service:adminService,render,getSessionLease:()=>hydrationLeaseFor(session)});
    const sessionDraftScope=captureSessionDraftScope();
    sessionController=createSessionController({root,telemetryOutbox,telemetryRemoteSync,getContext:()=>({...(sessionUi||{}),catalog,mediaMap,role:String(store.getSessionActorSnapshot().identity?.role||'coach'),commandBus,online:navigator.onLine!==false,recoveryCoordinator,resumeInterruptedExecution,detachedReviewWorkspace:()=>store.getWorkspaceScopeSnapshot(),setQuery:(query)=>{if(sessionUi)sessionUi.query=query;},libraryVisibleLimit:sessionUi?.libraryVisibleLimit||24,setLibraryVisibleLimit:(n)=>{if(sessionUi)sessionUi.libraryVisibleLimit=Math.min(10000,Math.max(24,Math.ceil(Number(n||24)/24)*24));},setFilter:(key,value)=>{if(!sessionUi)return;const safeKey=String(key||'').trim();if(!['pattern','equipment','difficulty','intent'].includes(safeKey))return;const next={...(sessionUi.filters||{})};const normalized=String(value||'').trim();if(normalized)next[safeKey]=normalized;else delete next[safeKey];sessionUi.filters=next;},builderUndo:sessionUi?.undoRemoval||null,setBuilderUndo:(value)=>{if(sessionUi)sessionUi.undoRemoval=value||null;},templateUndo:sessionUi?.templateUndo||null,restoreTemplateLoad:restoreCurrentTemplateLoad,clearTemplateUndo:clearCurrentTemplateUndo,...(sessionUi?.proposalDraftRecord?{autosaveDraft:sessionDraftAutosaveFor(sessionUi,sessionDraftScope),localProposalDraft:true,copyProposalDraft:()=>copyProposalEditorDraft(sessionUi,sessionDraftScope),assertProposalPublication:()=>assertLocalProposalEditor(sessionUi,sessionDraftScope,{requireActive:true}),assertNewProposalPublication:()=>assertNewProposalPublication(store.getState(),sessionUi.draft)}:{autosaveDraft:(draft)=>saveSessionDraft(draft,sessionDraftScope)}),discardDraft:discardCurrentSessionDraft,saveTemplate:saveCurrentSessionTemplate,loadTemplate:loadCurrentSessionTemplate,appendTemplateBlocks:appendCurrentTemplateBlocks,onPublished:captureSessionPublication(sessionUi,sessionDraftScope),onExit:exitSessionWorkspace,actor:{userId:String(store.getSessionActorSnapshot().identity?.id||session?.user?.id||'')||null,role:String(store.getSessionActorSnapshot().identity?.role||'').trim().toLowerCase()||null,clientId:String(store.getSessionActorSnapshot().identity?.clientId||'')||null},appointmentId:sessionUi?.appointmentId||null,sessionRevision:sessionUi?.sessionRevision??sessionUi?.session?.revision??0}),
      getSessionEntryState:()=>store.getState(),
      onOperationResult:(operation,result)=>posthogObserver.recordOperation(operation,result),
      onOperationTiming:(operation,elapsedMs)=>globalThis.__IBERFIT_M26_QUALITY_OBSERVABILITY__?.recordCoachOperationTiming?.(operation,elapsedMs),
      render,onError:(error)=>{reportSoftDiagnostic('session-action',error);if(sessionUi){const recovery=sessionCommandFailureOutcome(error,{role:store.getSessionActorSnapshot().identity?.role,draft:sessionUi.draft,catalog});sessionUi.actionState.status=recovery?.status||'error';sessionUi.actionState.message=recovery?.message||friendlyError(error);}render();}});
    qaStage('rc64-setup-controllers-ready');
    root.addEventListener('click',guardSessionNavigation,true);
    ensureCurrentSetup();
    render();
    qaStage('rc64-shell-route-ready');
    const mountedShellRole=root.querySelector?.('.m26-shell[data-m26-role]')?.getAttribute('data-m26-role')||'';
    if(mountedShellRole==='coach')qaStage('rc64-shell-role-coach');
    else if(mountedShellRole==='client')qaStage('rc64-shell-role-client');
    else if(mountedShellRole==='admin')qaStage('rc64-shell-role-admin');
    else qaStage('rc64-shell-role-missing');

    // Admin forms are role-critical. Mount their delegated handlers before the
    // shell is advertised as interactive so a fast service-intent change can
    // never occur in the progressive-controller gap and be lost on final render.
    if(mountedShellRole==='admin'){
      admin?.mount?.();
      qaStage('rc64-admin-critical-controller-ready');
    }

    root.addEventListener('m26:logout',onLogout);root.addEventListener('m26:logout-all-sessions',onLogoutAllSessions);root.addEventListener('m26:logout-and-clear-device',onLogoutAndClearDevice);root.addEventListener('m26:account-password-recovery',onAccountPasswordRecoveryEvent);root.addEventListener('m26:open-session-builder',onOpenBuilderEvent);root.addEventListener('m26:proposal-draft',onProposalDraftEvent);root.addEventListener('m26:start-session',onStartSessionEvent);root.addEventListener('m26:inspect-operation',onInspectOperation);
    // A route is not interactive until its shared published-workout and
    // in-session click handlers are mounted. Prevent first-click loss on
    // running, strength, swimming and mixed sessions, on touch and desktop.
    ensureCurrentSetup();
    workflow.mount();
    sessionController.mount();
    if(root?.dataset)root.dataset.m26SessionEntryReady='ready';
    // Event listeners are now mounted; do not force a second tap after fast login.
    queueMicrotask(()=>firstSessionEntryReplay.release());
    qaStage('rc64-session-entry-controller-ready');
    if(authAttemptId!==null&&completeAuthAttempt(authAttemptId))loginBusy=false;
    if(root?.dataset)root.dataset.m26Interactive='ready';
    qaStage('rc64-shell-interactive-ready');
    qaStage('rc64-shell-mount-ready');

    const controllerShellRole=root.querySelector?.('.m26-shell[data-m26-role]')?.getAttribute('data-m26-role')||'';
    if(controllerShellRole==='coach')qaStage('rc64-controller-shell-role-coach');
    else if(controllerShellRole==='client')qaStage('rc64-controller-shell-role-client');
    else if(controllerShellRole==='admin')qaStage('rc64-controller-shell-role-admin');
    else qaStage('rc64-controller-shell-role-missing');

    const mountGeneration=++progressiveControllerMountGeneration;
    const controllerEntries=[
      {name:'motion',controller:motion},
      {name:'guidance',controller:guidance},
      {name:'onboarding',controller:onboarding},
      {name:'media-experience',controller:mediaExperience},
      {name:'profile-avatars',controller:avatarController},
      {name:'productivity',controller:productivity},
      {name:'iri-photogrammetry',controller:iriPhotogrammetry},
      {name:'engagement',controller:engagement},
      {name:'verification',controller:verification},
      {name:'rc39',controller:rc39},
      {name:'communication',controller:communication},
      {name:'admin',controller:admin},
      {name:'iri-external-reports',controller:iriExternalReports},
    ];

    progressiveControllerMountPromise=(async()=>{
      const mounted=await mountControllersProgressively(controllerEntries,{generation:mountGeneration});
      if(!mounted)return false;
      if(mountGeneration!==progressiveControllerMountGeneration||!session)return false;

      // The role chooser is modal and the underlying workspace is inert.
      // Recovering a persisted live session before the user selects a role
      // creates sessionUi and makes onSwitchRole reject both valid options.
      // Keep recovery data durable; resume it only after role confirmation.
      const accessBeforeChoice=store.getOnboardingAccessSnapshot().applicationAccess||{};
      const choicePending=canSwitchApplication(accessBeforeChoice)
        &&accessBeforeChoice.roleChoiceConfirmed!==true;
      const executionRestored=choicePending?false:await restoreExecutionAfterAuthentication();
      if(mountGeneration!==progressiveControllerMountGeneration||!session)return false;
      if(executionRestored)qaStage('rc64-session-auto-recovered');
      render();
      qaStage('rc64-final-render-ready');
      if(!executionRestored)await consumePendingIriExternalReportIntent();
      if(mountGeneration!==progressiveControllerMountGeneration||!session)return false;
      qaStage('rc64-setup-ready');

      qaStage('rc64-post-login-local-reconciliation-start');
      await yieldMainThread();
      if(mountGeneration!==progressiveControllerMountGeneration||!session)return false;
      // Preserve the post-login quiet-mount contract: do not bring a new
      // awaited network dependency back into the authentication critical path.
      wearables.mount({syncInitial:false});
      // Render first-use native health choice only after this safe post-login mount.
      root.dispatchEvent?.(new Event('m26:native-wearables-ready'));
      // Signed Android or explicitly enabled Apple foreground QA host only:
      // queue an owner-scoped sync after the shell is interactive.
      if(store.getSessionActorSnapshot().identity?.role==='client'
        &&(isConnected360ProdNativeAvailable(globalThis)||wearables.appleForegroundQaReady?.()===true))
        wearables.queueNativeInitialSync();
      if(freeActivityPilotAllowed()){
        freeActivityPanel?.destroy();
        const freeActivityLease=hydrationLeaseFor(session);
        freeActivityPanel=createFreeActivityPanel({root,getIdentity:()=>{
          const actor=store.getSessionActorSnapshot().identity;
          return freeActivityPilotAllowed()&&actor.id===session?.user?.id?{role:'client',ownerId:actor.id,clientId:actor.clientId}:null;
        },canStart:()=>!sessionUi&&!datedUi?.hasBlockingWorkout(),getCatalog:()=>catalog,autoArchiveFinished:true,
          exclusiveSportMode:runtimeConfig?.connectedLive360WearExclusiveQaPilot===true&&store.getSessionActorSnapshot().identity?.clientId==='57f56a87-d04e-47d5-b1cc-8d4939d7c804',
          recoveryFactory:options=>createFreeActivityPilotRecovery({...options,projectRef:runtime.projectRef}),
          sensorBridgeFactory:()=>freeActivityPilotAllowed()?createFreeActivityNativeBleBridge():null,
          historySyncFactory:freeActivityRpcQaAvailable(runtime,runtimeConfig?.connectedLive360HistoryQaCertified)?options=>{
            const getScope=()=>{
              const actor=store.getSessionActorSnapshot().identity;
              return freeActivityPilotAllowed()&&freeActivityLease===hydrationLeaseFor(session)&&actor?.id===session?.user?.id?{role:'client',actorId:actor.id,clientId:actor.clientId,lease:freeActivityLease}:null;
            };
            const nativeHistory=createFreeActivityNativeHistoryHost({runtime,enabled:runtimeConfig?.connectedLive360NativeHistoryQaCertified===true,
              getScope,subscribeScope:store.subscribeInvalidation,getToken:currentToken,
              captureEnabled:runtimeConfig?.connectedLive360NativeCaptureQaCertified===true,canCapture:options.canCapture});
            try{return createFreeActivityOwnerRemote({...options,runtime,enabled:true,getScope,nativeHistory,
              ownerHistoryEnabled:runtimeConfig?.connectedLive360WearOwnerHistoryQaCertified===true,readToken:currentToken,
              getToken:async()=>{await refreshSessionIfNeeded();return currentToken();}});}
            catch(error){nativeHistory?.destroy();throw error;}
          }:null});
      }
      if(connectedLive360PilotHarness===true&&freeActivityRpcQaAvailable(runtime,runtimeConfig?.connectedLive360HistoryQaCertified)){
        freeActivitySharing?.destroy();
        freeActivitySharing=createFreeActivitySharingRoute({root,runtime,getScope:freeActivitySharingScope,subscribeScope:store.subscribeInvalidation,getToken:async()=>{await refreshSessionIfNeeded();return currentToken();},ensureCoachAssurance:(token,userId)=>ensurePrivilegedActionAssurance({transport,token,userId,friendlyName:'IBERFIT · seguimiento deportivo'})});
      }
      // Production links only through the signed native port. Do not mount the
      // synthetic web sports pilot or its retired offline signer here.
      wearProductionNativeHost?.destroy();wearProductionNativeHost=null;
      if(runtime.wearProductionIdentityEnabled===true){
        const identityLease=hydrationLeaseFor(session),identitySession=session?.user?.id;
        const getScope=()=>{
          const actor=store.getSessionActorSnapshot().identity;
          return actor?.role==='client'&&actor.id===identitySession&&session?.user?.id===identitySession&&identityLease===hydrationLeaseFor(session)
            ?{role:'client',actorId:actor.id,clientId:actor.clientId,lease:identityLease}:null;
        };
        wearProductionNativeHost=createFreeActivityNativeHistoryHost({runtime,enabled:true,captureEnabled:false,
          getScope,subscribeScope:store.subscribeInvalidation,getToken:currentToken});
      }
      qaStage('rc64-wearables-post-login-mount-ready');

      const syncRepository=operationRepository;
      const syncStore=store;
      const syncOwner=session?.user?.id;
      const syncCoordinator=recoveryCoordinator;
      let syncRole=null;
      const syncIsCurrent=()=>Boolean(syncOwner&&session?.user?.id===syncOwner
        &&activeApplicationRole===syncRole&&mountGeneration===progressiveControllerMountGeneration
        &&operationRepository===syncRepository&&store===syncStore);
      const sync=createConnectivitySync({
        coordinator:{synchronize:()=>{
          // A legitimate role change does not rebuild these controllers.
          // Capture the role per sync, not once at mount.
          syncRole=activeApplicationRole;
          return syncCoordinator.synchronize();
        }},
        onResult:async()=>{
          if(!syncIsCurrent())return;
          await refreshVerificationState({repository:syncRepository,store:syncStore,isCurrent:syncIsCurrent});
          if(syncIsCurrent())render();
        },
        onError:(error,{phase}={})=>{
          if(syncIsCurrent())reportSoftDiagnostic(phase==='observer'?'connectivity-sync-observer':'connectivity-sync',error);
        },
      });
      connectivityStop=sync.start({emitInitial:false,reconcileInitial:true});
      templateConnectivityStop=observeConnectivity(globalThis,{
        navigatorLike:globalThis.navigator,
        onOnline:()=>syncSessionTemplateWorkspace({renderAfter:true}).catch((error)=>{
          reportSoftDiagnostic('coach-template-sync-reconnect',error);
        }),
        emitInitial:false,
      });
      telemetrySyncStop=telemetryRemoteSync.start({flushInitial:false});
      void registerM26ServiceWorker().catch(()=>{});
      qaStage('rc64-post-login-local-services-armed');
      return true;
    })().catch((error)=>{
      reportDiagnostic('progressive-controller-mounts',error);
      return false;
    });


  }
  // A published training CTA must never look interactive before its actual
  // delegated handlers exist. Applies to every sport and both execution roles.
  function guardPendingSessionEntry(event){
    const button=event?.target?.closest?.('[data-workflow-action="start-published-session"],[data-session-action="start"]');
    if(!button||root?.dataset?.m26SessionEntryReady==='ready')return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    const retained=button.getAttribute?.('data-workflow-action')==='start-published-session'
      &&firstSessionEntryReplay.capture(button);
    const message=retained
      ?'Preparando los controles del entrenamiento… Conservamos tu selección mientras termina de cargar.'
      :'IBERFIT está preparando los controles del entrenamiento. Vuelve a pulsar cuando termine de cargar.';
    const notice=button.closest?.('[data-rc39-session]')?.querySelector?.('[data-workflow-status="session"]');
    if(notice){notice.textContent=message;notice.dataset.status='pending';}
    try{globalThis.dispatchEvent?.(new CustomEvent('m26:toast',{detail:{message}}));}catch{}
  }
  function guardSessionNavigation(event){const route=event.target.closest?.('[data-m26-area]')?.getAttribute?.('data-m26-area');if(!route||route==='sesion')return;if(datedUi?.hasBlockingWorkout()){event.preventDefault();event.stopImmediatePropagation?.();try{globalThis.dispatchEvent?.(new CustomEvent('m26:toast',{detail:{message:'Guarda o recupera el entrenamiento de esta fecha y vuelve al calendario antes de salir.'}}));}catch{}return;}if(!sessionUi)return;const terminalStatus=String(sessionUi.execution?.status||'').toLowerCase();if(['completed','cancelled'].includes(terminalStatus)){sessionUi=null;return;}event.preventDefault();event.stopImmediatePropagation();sessionUi.actionState.status='retry';sessionUi.actionState.message='Finaliza, cancela o sal de la sesión antes de cambiar de módulo.';render();}
  function exitSessionWorkspace(){sessionUi=null;store.navigate('sesion');render();}
  async function onOpenBuilder(event){
    const clientId=String(event?.detail?.clientId||'');
    const sourceSession=event?.detail?.sourceSession||null;
    const sourceId=String(sourceSession?.id||sourceSession?.body?.id||'');
    return workspaceEntryGate.run('builder:'+clientId+':'+sourceId,async({isCurrent})=>{
      if(!isCurrent())return false;
      const state=store.getState(),visible=new Set((state.collections.clients||[]).map(item=>item.id));
      // The Coach authoring workspace is never a Client capability, even if
      // a forged local UI event names the Client's own account.
      if(['client','cliente'].includes(String(state.identity?.role||'').trim().toLowerCase()))
        throw new Error('M26_SESSION_BUILDER_ROLE_FORBIDDEN');
      if(!visible.has(clientId)||(state.identity?.role==='client'&&state.identity?.clientId!==clientId))
        throw new Error('M26_CLIENT_SCOPE_FORBIDDEN');
      if(sessionUi?.execution||sessionUi?.draft||datedUi?.hasBlockingWorkout())
        throw new Error('M42_WORKSPACE_ALREADY_ACTIVE');
      let saved=sourceSession?null:await loadSessionDraft(clientId);
      if(!isCurrent())return false;
      const savedId=String(saved?.value?.id||'').trim();
      const alreadyPublished=savedId&&String(saved?.value?.clientId||'')===clientId
        &&(store.getState().collections.sessions||[]).some(item=>
          String(item?.id||'')===savedId
          &&String(item?.clientId||item?.client_id||'')===clientId
          &&['publicada','publicado','published','disponible','en_curso'].includes(String(item?.status||'').toLowerCase()));
      if(alreadyPublished){
        await clearSessionDraft(clientId).catch(error=>reportSoftDiagnostic('session-published-draft-cleanup',error));
        if(!isCurrent())return false;
        saved=null;
      }
      const draft=sourceSession?createReusableSessionDraft(sourceSession,{clientId,catalog})
        :saved?.value?.clientId===clientId?saved.value:createSessionDraft(sessionDraftDefaultsFromState(state,clientId));
      if(!sourceSession&&!saved)draft.deliveryModality=null;
      if(!isCurrent())return false;
      sessionUi={draft,query:'',filters:{},undoRemoval:null,templateUndo:null,templateAdaptation:null,
        templates:sessionTemplateRepository?.list?.()||[],actionState:createActionState(),execution:null,session:null};
      if(sourceSession)sessionUi.actionState={...sessionUi.actionState,status:'success',message:'Sesión reutilizada como borrador independiente. Revisa y publica solo cuando corresponda.'};
      else if(saved)sessionUi.actionState={...sessionUi.actionState,status:'success',message:'Borrador recuperado de forma segura.'};
      store.navigate('sesion');render();
      if(runtime.enabled&&draftOnline())
        void withAuthOperationTimeout(()=>syncSessionTemplateWorkspace({renderAfter:true}),
          {timeoutMs:SESSION_TEMPLATE_SYNC_TIMEOUT_MS,code:'M26_COACH_TEMPLATE_SYNC_TIMEOUT'})
          .catch(error=>reportSoftDiagnostic('coach-template-sync-builder-open',error));
      return true;
    });
  }
  async function onStartSession(event){
    const clientId=String(event?.detail?.clientId||'');
    const requested=event?.detail?.session||null;
    const sessionId=String(requested?.id||requested?.body?.id||'');
    return workspaceEntryGate.run('session:'+clientId+':'+sessionId,async({isCurrent})=>{
      if(!isCurrent())return false;
      const state=store.getState(),visible=new Set((state.collections.clients||[]).map(item=>item.id));
      if(!visible.has(clientId)||(state.identity?.role==='client'&&state.identity?.clientId!==clientId))
        throw new Error('M26_CLIENT_SCOPE_FORBIDDEN');
      if(datedUi?.hasBlockingWorkout())throw new Error('M42_WORKSPACE_ALREADY_ACTIVE');
      if(sessionUi?.execution||sessionUi?.draft){
        if(sessionUi?.session?.id===sessionId&&sessionUi?.execution){
          store.navigate('sesion');render();return true;
        }
        throw new Error('M42_WORKSPACE_ALREADY_ACTIVE');
      }
      // Cross-device withdrawal is authoritative. A stale local snapshot
      // must not override the current published state when the Client enters.
      if(store.getSessionActorSnapshot().identity?.role==='client'&&draftOnline()){
        await hydrate({reason:'session-entry-authoritative'});
        if(!isCurrent())return false;
      }
      const recovered=await recoveryCoordinator?.latest?.({clientId});
      if(!isCurrent())return false;
      if(recovered){
        resolveRecoveredSessionForEntry({
          state:store.getState(),snapshot:recovered,clientId,requestedId:sessionId,
          role:String(store.getSessionActorSnapshot().identity?.role||'client'),
        });
        sessionUi={draft:null,query:'',actionState:{
          ...createActionState(),status:'success',message:'Sesión recuperada desde este dispositivo.'},
          session:recovered.session,execution:recovered.execution,
          sessionRevision:recovered.sessionRevision??recovered.session.revision??0,appointmentId:recovered.appointmentId||null};
        store.navigate('sesion');render();return true;
      }
      // A server-ACKed execution is not a new workout. The local snapshot can
      // be absent after browser/device loss; use the existing RLS read instead.
      const latestState=store.getState();
      const currentCandidate=(latestState.collections.sessions||[]).find(
        row=>String(row?.id||row?.body?.id||'')===sessionId&&
          String(row?.clientId||row?.body?.clientId||'')===clientId);
      if(String(currentCandidate?.status||currentCandidate?.body?.status||'').toLowerCase()==='en_curso'){
        if(!draftOnline())throw Error('M48_RECOVERY_ONLINE_REQUIRED');
        const visibleExecutions=(latestState.collections.sessionExecutions||[])
          .filter(row=>String(row?.sessionId||row?.session_id||'')===sessionId&&
            String(row?.clientId||row?.client_id||'')===clientId);
        const active=visibleExecutions.filter(row=>['activa','en_curso','active'].includes(
          String(row?.executionStatus||row?.execution_status||row?.status||'').toLowerCase()));
        if(active.length!==1)throw Error('M48_RECOVERY_NO_UNIQUE_ACTIVE_EXECUTION');
        const activeId=String(active[0].id||active[0].executionId||'');
        const recoveredRow=await transport.readExistingExecution(currentToken(),{
          clientId,sessionId,executionId:activeId,
        });
        if(!isCurrent()||String(session?.user?.id||'')!==String(state.identity?.id||''))
          return false;
        const remoteSession=normalizePublishedSession(currentCandidate);
        const certified=recoverAuthenticatedRemoteExecution({
          session:remoteSession,clientId,executionRow:recoveredRow,
          visibleExecutions,
          canonicalExecutions:(latestState.collections.m26Entities||[])
            .filter(row=>String(row?.entityType||row?.entity_type||'')==='session_execution'),
        });
        sessionUi={draft:null,query:'',actionState:{
          ...createActionState(),status:'success',
          message:'Entrenamiento en curso recuperado del servidor. No se ha iniciado otra sesión.'},
          session:certified.session,execution:certified.execution,
          sessionRevision:certified.sessionRevision,appointmentId:null};
        store.navigate('sesion');render();return true;
      }
      const current=resolveCurrentSessionForEntry({state:store.getState(),requested,clientId});
      const normalized=normalizePublishedSession(current);
      if(normalized.clientId!==clientId)throw new Error('M26_SESSION_CLIENT_MISMATCH');
      // A delegated/direct event cannot bypass the same multi-date fence used
      // by the visible CTA. Each planned date requires its own occurrence
      // execution; legacy start must not consume the shared prescription.
      const entryState=store.getState();
      if(legacyStartNeedsOccurrence({
        appointments:entryState.collections?.appointments||[],
        occurrences:entryState.collections?.trainingOccurrences||
          entryState.collections?.sessionOccurrences||[],
        sessionId:normalized.id,clientId,
      })){
        const error=new Error('M26_OCCURRENCE_EXECUTOR_REQUIRED');
        error.userMessage='Este entrenamiento tiene varias fechas independientes. El inicio por fecha todavía no está habilitado; la prescripción original permanece intacta.';
        throw error;
      }
      const role=String(store.getSessionActorSnapshot().identity?.role||'');
      if(!normalized.id||!normalized.clientId||!normalized.blocks.length){
        const node=root.querySelector?.('[data-workflow-status="session"]');
        if(node){node.textContent='La sesión publicada no contiene bloques ejecutables.';node.dataset.status='error';}
        return false;
      }
      const appointment=confirmedAppointmentForSession(store.getState().collections.appointments||[],normalized);
      if(!actorCanExecuteSession({role,session:current,appointment}))
        throw new Error('M26_SESSION_EXECUTION_FORBIDDEN');
      if(!sessionReadyToStart(current))throw new Error('M38_SESSION_NOT_YET_AVAILABLE');
      if(sessionRequiresConfirmedAppointment({role,session:current,appointment})&&!appointment?.id){
        const node=root.querySelector?.('[data-workflow-status="session"]');
        if(node){node.textContent='Se requiere una cita confirmada y vigente para iniciar la sesión.';node.dataset.status='error';}
        return false;
      }
      if(!isCurrent())return false;
      // Preserve the authoritative hydrated session revision in the start command.
      // Omitting this value silently sent baseRevision=0 and caused remote REVISION_MISMATCH.
      sessionUi={draft:null,query:'',actionState:createActionState(),session:normalized,
        execution:createExecution({session:normalized,clientId:normalized.clientId}),
        sessionRevision:normalized.revision,appointmentId:appointment?.id||null};
      store.navigate('sesion');render();return true;
    });
  }
  function surfaceRoleSwitchError(error){
    const detail=reportDiagnostic('role-switch',error);
    const message=`${friendlyError(error)} Código: ${detail.code}.`;
    render();
    try{globalThis.dispatchEvent?.(new CustomEvent('m26:toast',{detail:{message}}));}catch{}
  }
  function showRoleChoiceStatus(message='',isError=false){
    const gateway=root.querySelector?.('.m26-role-choice');
    if(!gateway)return;
    const status=gateway.querySelector?.('[data-m26-role-choice-status]');
    if(status){
      status.textContent=message;
      status.dataset.status=isError?'error':'status';
      status.setAttribute('role',isError?'alert':'status');
    }
    gateway.setAttribute('aria-busy',roleSwitchBusy?'true':'false');
    for(const button of gateway.querySelectorAll?.('[data-m26-switch-role]')||[]){
      button.disabled=roleSwitchBusy;
    }
  }
  async function onSwitchRole(event){
    if(roleSwitchBusy)return false;
    const role=String(event?.detail?.role||'').trim().toLowerCase();
    const applicationAccess=store.getOnboardingAccessSnapshot().applicationAccess||{};
    const allowed=Array.isArray(applicationAccess.authorizedRoles)?applicationAccess.authorizedRoles:[];
    if(!canSwitchApplication(applicationAccess)||!allowed.includes(role)){
      surfaceRoleSwitchError(new Error('M26_ROLE_SWITCH_FORBIDDEN'));
      return false;
    }
    const initialChoice=applicationAccess.roleChoiceConfirmed!==true;
    // Preserve the certified legacy role-chooser contract exactly; a
    // separate U60 date has the same no-exit guarantee after role selection.
    if(sessionUi&&!initialChoice){
      try{globalThis.dispatchEvent(new CustomEvent('m26:toast',{detail:{message:'Finaliza o cierra la sesión antes de cambiar de aplicación.'}}));}catch{}
      return false;
    }
    if(datedUi?.hasBlockingWorkout()&&!initialChoice){
      try{globalThis.dispatchEvent(new CustomEvent('m26:toast',{detail:{message:'Termina o recupera el entrenamiento de esta fecha antes de cambiar de aplicación.'}}));}catch{}
      return false;
    }
    // An obsolete pre-choice auto-recovery is a disposable UI projection:
    // its durable recovery snapshot remains intact and can be resumed after
    // the identity's permitted application has been explicitly selected.
    if(sessionUi&&initialChoice)sessionUi=null;
    const ownerLease=hydrationLeaseFor(session);
    if(!ownerLease)return false;
    const generation=++roleSwitchGeneration;
    const isCurrent=()=>generation===roleSwitchGeneration&&hydrationLeaseFor(session)===ownerLease;
    const previous=activeApplicationRole;
    roleSwitchBusy=true;
    showRoleChoiceStatus('Abriendo el espacio autorizado…');
    workspaceEntryGate.cancel();
    activeApplicationRole=role;
    try{
      await hydrate({reason:'role-switch'});
      if(!isCurrent())return false;
      const state=store.getOnboardingAccessSnapshot();
      if(state?.identity?.role!==role||state?.applicationAccess?.roleChoiceConfirmed!==true)
        throw new Error('M26_ROLE_SWITCH_CONFIRMATION_MISSING');
      // Do not restore Coach execution state inside Admin. A first-choice
      // Coach/Client may resume its own durable training context safely.
      if(initialChoice&&['coach','client'].includes(role)){
        await restoreExecutionAfterAuthentication();
      }
      if(!isCurrent())return false;
      render();
      return true;
    }catch(error){
      if(!isCurrent())return false;
      activeApplicationRole=previous;
      surfaceRoleSwitchError(error);
      showRoleChoiceStatus('No se pudo abrir ese espacio. Puedes intentarlo de nuevo.',true);
      return false;
    }finally{
      if(isCurrent()){
        roleSwitchBusy=false;
        showRoleChoiceStatus(root.querySelector?.('.m26-role-choice [data-m26-role-choice-status]')?.textContent||'',Boolean(root.querySelector?.('.m26-role-choice [data-m26-role-choice-status][data-status="error"]')));
      }
    }
  }
  let operationInspectionDialog=null;

  function closeOperationInspection(){
    const dialog=operationInspectionDialog;
    operationInspectionDialog=null;
    if(!dialog)return;
    if(dialog.open)dialog.close();
    dialog.remove();
  }

  function onInspectOperation(event){
    closeOperationInspection();

    const operation=event.detail?.operation;
    const doc=root.ownerDocument;

    if(!doc?.createElement)return;

    const dialog=doc.createElement('dialog');
    dialog.className='m26-operation-inspection';
    dialog.setAttribute('aria-label','Detalle de sincronización');



    const heading=doc.createElement('h2');
    heading.textContent='Detalle de sincronización';
    dialog.append(heading);

    function addField(label,value){
      const row=doc.createElement('div');
      row.className='m26-operation-inspection-field';
      const title=doc.createElement('strong');
      title.textContent=label;
      const content=doc.createElement('p');
      content.className='m26-operation-inspection-value';
      content.textContent=String(value??'No disponible');
      row.append(title,content);
      dialog.append(row);
    }

    function dateLabel(value){
      if(!value)return 'No disponible';
      const date=new Date(value);
      return Number.isNaN(date.getTime())
        ?'No disponible'
        :date.toLocaleString('es-CL');
    }

    if(operation){
      const status=operation.status;
      const code=String(operation.errorCode||'');
      const safeCode=/^[A-Za-z0-9_.:-]{1,100}$/.test(code)
        ?code
        :'No disponible';

      addField('Operación',
        castilianOperationTitle(operation.type,operation.entityType));

      addField('Estado',castilianStatusLabel(status));
      addField('Registrada',dateLabel(operation.createdAt));
      addField('Última actualización',dateLabel(operation.updatedAt));
      addField('Intentos',Math.max(0,Math.trunc(Number(operation.attempts)||0)));
      addField('Motivo',
        castilianOperationDetail(operation.errorCode,operation.entityType));
      addField('Código de diagnóstico',safeCode);

      const resolution=classifyOperationResolution({
        status:operation.status,
        errorCode:operation.errorCode,
        retryable:operation.retryable
      });

      addField('Diagnóstico',resolution.title);
      addField('Interpretación',resolution.detail);
      addField('Acción recomendada',resolution.recommendation);

      if(resolution.obsoleteCandidate){
        addField('Comprobación necesaria',
          'Verifica que la sesión finalizada esté registrada correctamente. Este diagnóstico no autoriza por sí solo a eliminar el cambio.');
      }

      if(resolution.reviewable){
        addField('Protección de datos',
          'Descartar una copia local no elimina información del servidor. Comprueba antes si el cambio sigue siendo necesario.');
      }

      if(status==='pending'&&!resolution.retryAllowed){
        addField('Reintento',
          'No disponible para esta operación.');
      }
    }else{
      addField('Estado',
        'La operación ya no está disponible en este dispositivo.');
    }

    const close=doc.createElement('button');
    close.type='button';
    close.className='m26-primary-action';
    close.textContent='Cerrar';
    close.classList.add('m26-operation-inspection-close');
    close.addEventListener('click',closeOperationInspection);
    dialog.append(close);

    dialog.addEventListener('close',()=>{
      if(operationInspectionDialog===dialog){
        operationInspectionDialog=null;
      }
      dialog.remove();
    },{once:true});

    root.append(dialog);
    operationInspectionDialog=dialog;

    try{
      if(typeof dialog.showModal==='function'){
        dialog.showModal();
      }else{
        dialog.setAttribute('open','');
        close.focus();
      }
    }catch{
      dialog.setAttribute('open','');
      close.focus();
    }
  }
  // Retire only the obsolete workspace. Never revoke or clear the new
  // shared identity, and never adopt a different user's credentials.
  function retireExternalSession(){
    hydrationCoordinator.cancel();invalidateAuthAttempt();loginBusy=false;
    session=null;activeApplicationRole=null;refreshInFlight=null;refreshInFlightOwnerSession=null;
    mfaState=null;emailOtpSession=null;sessionRetryAvailable=false;authMode='login';
    destroyControllers();store.reset();
    authMessage('La sesión de esta pestaña ha cambiado. Vuelve a entrar para continuar.','status');
  }
  function reconcileSharedSession(){
    if(!session?.token)return false;
    const state=vault.sharedSessionState(session);
    if(!['retired','replaced'].includes(state.kind))return false;
    retireExternalSession();return true;
  }
  function finishLogout({token,scope='local',message='',noticeKind='status',preserveWorkflowDrafts=true}={}){hydrationCoordinator.cancel();if(reconcileSharedSession())return;const shared=vault.sharedSessionState(session);invalidateAuthAttempt();loginBusy=false;const vaultCleared=Boolean(session)&&shared.kind!=='unavailable'&&vault.clear();session=null;activeApplicationRole=null;refreshInFlight=null;refreshInFlightOwnerSession=null;mfaState=null;sessionRetryAvailable=false;authMode='login';destroyControllers({preserveWorkflowDrafts});store.reset();authMessage(vaultCleared?message:'Sesión cerrada. No se pudo confirmar el borrado completo de los datos locales. Antes de compartir este dispositivo, elimina los datos del sitio desde el navegador.',vaultCleared?noticeKind:'error');void transport?.logout?.(token,{scope}).catch(()=>{});}
  function onLogout(){const token=currentToken();finishLogout({token,scope:'local'});}
  function onLogoutAllSessions(){
    if(!session)return false;
    const accepted=typeof globalThis.confirm==='function'
      ?globalThis.confirm('Se revocará la renovación de sesión en todos los dispositivos donde hayas iniciado sesión con esta cuenta. ¿Quieres continuar?')
      :false;
    if(!accepted)return false;
    const token=currentToken();
    finishLogout({
      token,
      scope:'global',
      message:'Se ha cerrado esta sesión y se ha solicitado revocar las demás sesiones de tu cuenta.',
    });
    return true;
  }
  async function onLogoutAndClearDevice(){
    if(deviceClearBusy||!session)return false;
    const ownerLease=hydrationLeaseFor(session);
    const ownerWorkflow=workflow;
    const preferenceScope=String(store.getSessionActorSnapshot().identity?.id||session.user?.id||'').trim();
    // Capture all adapters before the first await. A new login or a rebuilt
    // workspace must never become the target of an older confirmation.
    const targets={operations:operationRepository,drafts:draftRepository,recovery:recoveryStore,
      telemetry:telemetryOutbox,wearables,sessionTemplates:sessionTemplateRepository,productivity};
    const isCurrent=()=>Boolean(ownerLease&&hydrationLeaseFor(session)===ownerLease&&workflow===ownerWorkflow&&draftRepository===targets.drafts);
    // This encrypted namespace is created only for the synthetic Canary pilot.
    // Include it even when the harness is subsequently disabled or the role
    // changes, so "clear device" does not silently leave an activity behind.
    if(runtime.qaOnly===true&&runtime.canary===true&&String(session?.user?.email||'').trim().toLowerCase()==='qa.rc74.client-a@iberfit.cl'){
      const data=()=>createFreeActivityDeviceData({ownerId:preferenceScope,projectRef:runtime.projectRef,storage:createIndexedDbKeyValueStore(),isCurrent});
      targets.encryptedRecovery={inspectPending:()=>data().inspectPending(),clearOwner:async()=>{
        if(!isCurrent())return false;const panel=freeActivityPanel;freeActivityPanel=null;await panel?.destroy();if(!isCurrent())return false;return data().clearOwner();
      }};
    }
    deviceClearBusy=true;
    try{
      await workflow?.flushLocalDrafts?.();
      if(!isCurrent())return false;
      const summary=await inspectOwnerDeviceData(targets);
      if(!isCurrent())return false;
      const accepted=typeof globalThis.confirm==='function'
        ?globalThis.confirm(ownerDeviceClearPrompt(summary))
        :false;
      if(!accepted||!isCurrent())return false;
      const cleared=await clearOwnerDeviceData({
        ...targets,isCurrent,
        clearPreferences:()=>{
          const experienceCleared=clearIberfitExperiencePreferences(preferenceScope);
          const roleCleared=clearPreferredApplicationRole(preferenceScope);
          return experienceCleared&&roleCleared;
        },
      });
      if(!isCurrent())return false;
      const token=currentToken();
      finishLogout({
        token,
        scope:'local',
        message:cleared.ok
          ?'Sesión cerrada y datos locales de esta cuenta eliminados de este dispositivo.'
          :'Sesión cerrada. No se pudo confirmar el borrado completo de los datos locales. Antes de compartir este dispositivo, elimina los datos del sitio desde el navegador.',
        noticeKind:cleared.ok?'status':'error',
        preserveWorkflowDrafts:false,
      });
      return cleared.ok;
    }finally{
      deviceClearBusy=false;
    }
  }
  function destroyControllers({preserveWorkflowDrafts=true}={}){roleSwitchGeneration++;roleSwitchBusy=false;invalidateSessionPdfExport();closeOperationInspection();freeActivityPanel?.destroy();freeActivityPanel=null;freeActivitySharing?.destroy();freeActivitySharing=null;wearProductionNativeHost?.destroy();wearProductionNativeHost=null;protectedRecoveryReviewUi?.destroy();protectedRecoveryReviewUi=null;commandBus?.dispose?.();firstSessionEntryReplay.cancel();datedUi?.destroy?.();datedUi=null;clientHistoryDemand?.destroy?.();clientHistoryDemand=null;workspaceEntryGate.cancel();cancelProgressiveControllerMounts();if(preserveWorkflowDrafts)void workflow?.flushLocalDrafts?.();if(root?.dataset){delete root.dataset.m26Interactive;delete root.dataset.m26SessionEntryReady;}telemetrySyncStop?.();telemetrySyncStop=null;templateConnectivityStop?.();templateConnectivityStop=null;connectivityStop?.();connectivityStop=null;iriExternalReports?.destroy?.();iriPhotogrammetry?.destroy?.();sessionController?.destroy?.();admin?.destroy?.();communication?.destroy?.();rc39?.destroy?.();verification?.destroy?.();engagement?.destroy?.();wearables?.destroy?.();mediaExperience?.destroy?.();avatarController?.destroy?.();onboarding?.destroy?.();guidance?.destroy?.();motion?.destroy?.();productivity?.destroy?.();workflow?.destroy?.();shell?.destroy?.();iriExternalReports=null;iriPhotogrammetry=null;iriReportGovernance=null;admin=null;adminService=null;communication=null;communicationService=null;rc39=null;sessionController=verification=wearables=engagement=workflow=mediaExperience=avatarController=onboarding=guidance=motion=productivity=shell=null;sessionUi=null;operationRepository=draftRepository=sessionTemplateRepository=commandBus=recoveryStore=recoveryCoordinator=null;telemetryRemoteSync=telemetryOutbox=null;root.removeEventListener('click',guardSessionNavigation,true);root.removeEventListener('m26:logout',onLogout);root.removeEventListener('m26:logout-all-sessions',onLogoutAllSessions);root.removeEventListener('m26:logout-and-clear-device',onLogoutAndClearDevice);root.removeEventListener('m26:account-password-recovery',onAccountPasswordRecoveryEvent);root.removeEventListener('m26:switch-role',onSwitchRole);root.removeEventListener('m26:open-session-builder',onOpenBuilderEvent);root.removeEventListener('m26:proposal-draft',onProposalDraftEvent);root.removeEventListener('m26:start-session',onStartSessionEvent);root.removeEventListener('m26:inspect-operation',onInspectOperation);}
async function onAccountPasswordRecovery(){
  if(accountSecurityBusy||!session?.user?.email||!runtime.enabled)return false;
  accountSecurityBusy=true;
  try{
    await refreshSessionIfNeeded();
    await transport.requestPasswordRecovery(
      session.user.email,
      recoveryRedirectForRuntime(runtime,locationLike),
    );
    try{
      globalThis.dispatchEvent?.(new CustomEvent('m26:toast',{detail:{message:'Te enviamos un enlace seguro para cambiar la contraseña sin cerrar esta sesión.'}}));
    }catch{}
    return true;
  }catch(error){
    reportDiagnostic('account-password-recovery',error);
    try{
      globalThis.dispatchEvent?.(new CustomEvent('m26:toast',{detail:{message:recoveryNetworkError(error)}}));
    }catch{}
    return false;
  }finally{
    accountSecurityBusy=false;
  }
}
function onAccountPasswordRecoveryEvent(){void onAccountPasswordRecovery();}

function isIberfitAuthWorkerRegistration(registration){
  const workers=[registration?.active,registration?.waiting,registration?.installing].filter(Boolean);
  return workers.some((worker)=>{
    try{
      const url=new URL(String(worker.scriptURL||''),globalThis.location?.origin);
      return url.origin===globalThis.location?.origin&&
        ['/m26/iberfit-sw.js','/m26/sw.js'].includes(url.pathname);
    }catch{return false;}
  });
}

async function repairAuthRuntime(){
  if(loginBusy)return false;
  loginBusy=true;
  authMessage('Reparando los archivos seguros de acceso…');
  try{
    const sw=globalThis.navigator?.serviceWorker;
    if(sw?.getRegistrations){
      const registrations=await sw.getRegistrations().catch(()=>[]);
      await Promise.all(
        registrations
          .filter(isIberfitAuthWorkerRegistration)
          .map((registration)=>Promise.resolve(registration.unregister?.()).catch(()=>false)),
      );
    }
    if(globalThis.caches?.keys){
      const keys=await globalThis.caches.keys().catch(()=>[]);
      await Promise.all(
        keys
          .filter((key)=>String(key).startsWith('iberfit-m26-'))
          .map((key)=>globalThis.caches.delete(key).catch(()=>false)),
      );
    }
    loginBusy=false;
    authMessage('Acceso reparado. Recargando IBERFIT…','success');
    globalThis.location?.reload?.();
    return true;
  }catch(error){
    loginBusy=false;
    authMode=mfaDeviceMode();
    authMessage('No se pudieron limpiar los archivos temporales de acceso. Puedes usar el código por correo o volver a intentarlo.','error');
    throw error;
  }finally{
    loginBusy=false;
  }
}

function onAuthClick(event) {
  const action = event.target.closest?.('[data-auth-action]')?.getAttribute?.('data-auth-action');

  if (!action) return;

  event.preventDefault?.();

  if(action==='mfa-continue-webauthn'){
    void continueMfaWithWebAuthn().catch((error)=>reportDiagnostic('mfa-webauthn',error));
    return;
  }

  if(action==='mfa-send-email-code'||action==='mfa-resend-email-code'){
    void requestMfaEmailCode({resend:action==='mfa-resend-email-code'}).catch((error)=>reportDiagnostic('mfa-email-code-request',error));
    return;
  }

  if(action==='mfa-back-device'){
    if(loginBusy)return;
    authMode=mfaDeviceMode();
    authMessage();
    return;
  }

  if(action==='mfa-repair-access'){
    void repairAuthRuntime().catch((error)=>reportDiagnostic('mfa-repair-access',error));
    return;
  }

  if(action==='retry-session'){
    void retrySession().catch((error)=>reportDiagnostic('session-retry',error));
    return;
  }

  if(action==='use-another-account'){
    hydrationCoordinator.cancel();
    if(reconcileSharedSession())return;
    const token=currentToken();
    invalidateAuthAttempt();
    loginBusy=false;
    if(session&&vault.sharedSessionState(session).kind!=='unavailable')vault.clear();
    session=null;
    mfaState=null;
    sessionRetryAvailable=false;
    authMode='login';
    destroyControllers();
    store.reset();
    authMessage();
    void transport?.logout?.(token,{scope:'local'}).catch(()=>{});
    return;
  }

  if(action==='mfa-logout'){
    const token=currentToken();
    const otpToken=emailOtpSession?.token||null;
    emailOtpSession=null;
    if(otpToken)void transport?.logout?.(otpToken,{scope:'local'}).catch(()=>{});
    finishLogout({token});
    return;
  }

  if (action === 'forgot-password') {
    invalidateAuthAttempt();
    loginBusy = false;
    sessionRetryAvailable = false;
    authMode = 'request-recovery';
    authMessage();
    return;
  }

  if (action === 'back-to-login') {
    const recoveryToken = recoverySession?.accessToken || null;
    recoverySession = null;
    authMode = 'login';
    authMessage();
    void transport?.logout?.(recoveryToken,{scope:'local'}).catch(() => {});
  }
}
async function requestRecovery(email) {
  if (loginBusy) return false;

  if (!runtime.enabled) {
    throw new Error('M26_BACKEND_DISABLED');
  }

  const confirmation =
    recoveryRequestConfirmation(runtime);

  const redirectTo =
    recoveryRedirectForRuntime(
      runtime,
      locationLike
    );

  loginBusy = true;
  authMode = 'request-recovery';
  authMessage('Enviando enlace de recuperación…');

  try {
    await transport.requestPasswordRecovery(
      email,
      redirectTo
    );

    loginBusy = false;
    authMessage(confirmation);

    return true;
  } catch (error) {
    loginBusy = false;

    if (/QA_ACCOUNT_REQUIRED/.test(String(error?.message || error || ''))) {
      authMessage(confirmation);
      return true;
    }

    authMessage(recoveryNetworkError(error), 'error');
    throw error;
  }
}
async function updateRecoveredPassword(password, passwordConfirmation) {
  if (loginBusy) return false;

  if (
    !runtime.enabled ||
    !recoverySession?.accessToken
  ) {
    throw new Error('M26_RECOVERY_SESSION_REQUIRED');
  }

  const nextPassword = String(password || '');
  const confirmation = String(passwordConfirmation || '');

  if (nextPassword !== confirmation) {
    authMode = 'update-password';
    authMessage('Las contraseñas no coinciden.', 'error');
    return false;
  }

  loginBusy = true;
  authMode = 'update-password';
  authMessage('Guardando contraseña nueva…');

  try {
    const recoveryToken = recoverySession.accessToken;
    const firstAccessInvitation=recoverySession.type==='invite';

    await transport.updatePassword(
      recoveryToken,
      nextPassword
    );

    recoverySession = null;
    await transport.logout(recoveryToken,{scope:'local'}).catch(() => {});

    loginBusy = false;
    authMode = 'login';

    authMessage(
      firstAccessInvitation
        ?'Acceso activado. Entra con tu contraseña para comenzar en IBERFIT.'
        :'Contraseña actualizada. Ya puedes entrar con la contraseña nueva.'
    );

    return true;
  } catch (error) {
    loginBusy = false;

    if (invalidRecoverySession(error)) {
      const recoveryToken = recoverySession?.accessToken || null;
      recoverySession = null;
      authMode = 'request-recovery';
      authMessage(RECOVERY_LINK_INVALID, 'error');
      void transport?.logout?.(recoveryToken,{scope:'local'}).catch(() => {});
    } else {
      authMode = 'update-password';
      authMessage(recoveryPasswordError(error), 'error');
    }

    throw error;
  }
}
  async function continueAfterFirstFactor(){
    const authAttemptId=currentAuthAttemptId;
    if(!session?.token)throw new Error('M26_AUTH_REQUIRED');
    await refreshSessionIfNeeded();
    if(authAttemptId!==null&&!authWatchdog.isCurrent(authAttemptId))throw new Error('M26_AUTH_ATTEMPT_SUPERSEDED');
    const assurance=await transport.authAssuranceContext(session.token);
    if(authAttemptId!==null&&!authWatchdog.isCurrent(authAttemptId))throw new Error('M26_AUTH_ATTEMPT_SUPERSEDED');
    if(assurance.mfaRequired!==true){
      mfaState=null;
      authMode='login';
      qaStage('rc64-login-setup-start');
      await setupAuthenticated();
      qaStage('rc64-login-setup-ready');
      return true;
    }

    const user=await transport.authUser(session.token);
    if(authAttemptId!==null&&!authWatchdog.isCurrent(authAttemptId))throw new Error('M26_AUTH_ATTEMPT_SUPERSEDED');
    if(user.id!==session.user.id)throw new Error('M26_MFA_IDENTITY_MISMATCH');
    const decision=privilegedMfaDecision(assurance,user.factors);
    if(decision.kind==='ready'){
      mfaState=null;
      authMode='login';
      qaStage('rc64-login-setup-start');
      await setupAuthenticated();
      qaStage('rc64-login-setup-ready');
      return true;
    }
    mfaState=Object.freeze({
      kind:decision.kind,
      factorId:decision.factorId||null,
      privilegedRole:assurance.privilegedRole||null,
      emailOtpAvailable:EMAIL_OTP_DEPLOYMENT_READY&&assurance.emailOtpAvailable===true,
    });
    authMode=decision.kind==='challenge'?'mfa-challenge':'mfa-required';
    loginBusy=false;
    if(authAttemptId!==null)completeAuthAttempt(authAttemptId);
    authMessage();
    return false;
  }

  function mfaDeviceMode(){
    return mfaState?.kind==='challenge'?'mfa-challenge':'mfa-required';
  }

  async function requestMfaEmailCode({resend=false}={}){
    if(mfaState?.emailOtpAvailable!==true)throw new Error('M26_EMAIL_OTP_CHANNEL_NOT_READY');
    if(loginBusy||!session?.token||!mfaState)return false;
    const operation=beginMfaOperation();
    loginBusy=true;
    authMessage('Preparando tu código de acceso IBERFIT…');
    try{
      await refreshSessionIfNeeded();
      operation.assertCurrent();
      const user=await transport.authUser(session.token);
      operation.assertCurrent();
      if(user.id!==session.user.id)throw new Error('M26_MFA_IDENTITY_MISMATCH');
      await transport.requestEmailOtp(user.email);
      operation.assertCurrent();
      mfaState=Object.freeze({...mfaState,email:user.email});
      authMode='mfa-email-code';
      loginBusy=false;
      authMessage(resend?'Código reenviado. Revisa el correo asociado a tu cuenta.':'Código enviado. Revisa el correo asociado a tu cuenta.');
      return true;
    }catch(error){
      if(!operation.current())return false;
      authMode=emailOtpRequestFailureMode({
        resend,
        mfaState,
        fallbackMode:mfaDeviceMode(),
      });
      loginBusy=false;
      authMessage(emailOtpFailureMessage(error),'error');
      throw error;
    }finally{
      if(operation.current())loginBusy=false;
    }
  }

  async function verifyMfaEmailCode(otp){
    if(loginBusy||!session?.token||!mfaState?.email)return false;
    const operation=beginMfaOperation();
    loginBusy=true;
    authMode='mfa-email-code';
    authMessage('Verificando el código y protegiendo tu sesión…');
    let transientSession=null;
    let assuranceVerified=false;
    try{
      await refreshSessionIfNeeded();
      operation.assertCurrent();
      transientSession=await transport.verifyEmailOtp(mfaState.email,otp);
      operation.assertCurrent();
      emailOtpSession=transientSession;
      if(transientSession.user.id!==session.user.id)throw new Error('M26_EMAIL_OTP_IDENTITY_MISMATCH');
      const verified=await transport.finalizeEmailAssurance(session.token,transientSession.token);
      operation.assertCurrent();
      if(verified.user.id!==session.user.id)throw new Error('M26_EMAIL_ASSURANCE_IDENTITY_MISMATCH');
      const assurance=await transport.authAssuranceContext(session.token);
      operation.assertCurrent();
      if(
        assurance.privileged!==true||
        assurance.iberfitAssurance!=='verified'
      )throw new Error('M26_PRIVILEGED_EMAIL_ASSURANCE_REQUIRED');

      assuranceVerified=true;
      mfaState=null;
      authMode='post-mfa-loading';
      sessionRetryAvailable=false;
      beginAuthAttempt('post-mfa-setup');
      authMessage('Verificación segura confirmada. Cargando IBERFIT…','success');
      store.reset();
      qaStage('rc64-login-setup-start');
      await withAuthOperationTimeout(
        ()=>{operation.assertCurrent();return setupAuthenticated();},
        {timeoutMs:postMfaSetupBudgetMs({qaOnly:runtime.qaOnly,email:session?.user?.email}),
          code:'M26_POST_MFA_SETUP_TIMEOUT'},
      );
      operation.assertCurrent();
      qaStage('rc64-login-setup-ready');
      return true;
    }catch(error){
      if(!operation.current())return false;
      loginBusy=false;
      if(assuranceVerified){
        surfaceRetriableSessionFailure(error,'post-email-mfa-setup');
        throw error;
      }
      authMode='mfa-email-code';
      authMessage(emailOtpFailureMessage(error),'error');
      throw error;
    }finally{
      // Revoke only the transient session issued for this operation, never
      // a later operation's email session or its busy state.
      const otpToken=transientSession?.token||null;
      if(emailOtpSession===transientSession)emailOtpSession=null;
      if(otpToken)void transport?.logout?.(otpToken,{scope:'local'}).catch(()=>{});
      if(operation.current())loginBusy=false;
    }
  }

  async function continueMfaWithWebAuthn(){
    if(loginBusy||!session?.token||!mfaState)return false;
    const boundedMfaBackend=(work)=>withAuthOperationTimeout(()=>{operation.assertCurrent();return work();},{
      timeoutMs:MFA_BACKEND_TIMEOUT_MS,
      code:'M26_WEBAUTHN_BACKEND_TIMEOUT',
    });
    if(!['enroll-required','registration','challenge'].includes(mfaState.kind))return false;
    if(!webAuthnSupported()){
      // Never begin enrollment or a challenge on an unsupported host.
      // Keep the existing server-authorized second factor available.
      loginBusy=false;
      authMode=mfaDeviceMode();
      authMessage(mfaState.emailOtpAvailable===true
        ?'Puedes continuar con el código del correo asociado a tu cuenta.'
        :'Abre app.iberfit.cl en un navegador compatible para completar la verificación segura.');
      return false;
    }
    const currentUserId=session.user.id;
    const expectedRole=mfaState.privilegedRole||null;
    const initialKind=mfaState.kind;
    let assuranceVerified=false;
    const operation=beginMfaOperation();
    loginBusy=true;
    authMessage(initialKind==='challenge'?'Preparando la confirmación segura…':'Preparando el acceso seguro…');
    try{
      let factorId=mfaState.factorId||null;
      if(initialKind==='enroll-required'){
        const enrollment=await boundedMfaBackend(()=>transport.enrollWebAuthn(session.token));
        operation.assertCurrent();
        factorId=enrollment.factorId;
      }
      if(!factorId)throw new Error('M26_MFA_FACTOR_ID_INVALID');
      const challenge=await boundedMfaBackend(()=>transport.challengeWebAuthn(session.token,factorId));
      operation.assertCurrent();
      authMessage(initialKind==='challenge'?'Abriendo la seguridad de este dispositivo…':'Abriendo la configuración segura del dispositivo…');
      const expectedType=initialKind==='challenge'?'request':'create';
      if(challenge.type!==expectedType)throw new Error('M26_WEBAUTHN_CHALLENGE_TYPE_MISMATCH');
      let ceremony;
      try{
        ceremony=await runWebAuthnCeremony(challenge,{friendlyName:'IBERFIT acceso seguro'});
        operation.assertCurrent();
      }catch(error){
        operation.assertCurrent();
        if(mfaState&&/M26_WEBAUTHN_(?:UNSUPPORTED|SECURITY_ERROR)/u.test(String(error?.message||''))){
          mfaState=Object.freeze({...mfaState,deviceVerificationUnavailable:true});
        }
        throw error;
      }
      if(ceremony.type!==challenge.type)throw new Error('M26_WEBAUTHN_CEREMONY_TYPE_MISMATCH');
      authMessage('Comprobando la verificación segura…');
      const next=await boundedMfaBackend(()=>transport.verifyWebAuthn(
        session.token,
        {
          factorId,
          challengeId:challenge.challengeId,
          type:ceremony.type,
          credentialResponse:ceremony.credentialResponse,
        },
      ));
      operation.assertCurrent();
      if(next.user.id!==currentUserId)throw new Error('M26_MFA_IDENTITY_MISMATCH');

      if(next.privilegedRole!==expectedRole)throw new Error('M26_PRIVILEGED_WEBAUTHN_REQUIRED');

      assuranceVerified=true;
      mfaState=null;
      authMode='post-mfa-loading';
      sessionRetryAvailable=false;
      beginAuthAttempt('post-mfa-setup');
      authMessage('Verificación segura confirmada. Cargando IBERFIT…','success');
      store.reset();
      qaStage('rc64-login-setup-start');
      await withAuthOperationTimeout(
        ()=>{operation.assertCurrent();return setupAuthenticated();},
        {timeoutMs:postMfaSetupBudgetMs({qaOnly:runtime.qaOnly,email:session?.user?.email}),
          code:'M26_POST_MFA_SETUP_TIMEOUT'},
      );
      operation.assertCurrent();
      qaStage('rc64-login-setup-ready');
      return true;
    }catch(error){
      if(!operation.current())return false;
      loginBusy=false;
      if(assuranceVerified){
        surfaceRetriableSessionFailure(error,'post-mfa-setup');
        throw error;
      }
      authMode=initialKind==='challenge'?'mfa-challenge':'mfa-required';
      const code=String(error?.message||error||'');
      const {backendTimeout,deviceRecoveryRecommended}=webAuthnFailureRecovery({code,initialKind});
      if(mfaState){
        // A slow server is not evidence that the local passkey is damaged.
        mfaState=Object.freeze({...mfaState,deviceRecoveryRecommended});
      }
      const emailFallback=mfaState?.emailOtpAvailable===true;
      const message=mfaState?.deviceVerificationUnavailable===true
        ?emailFallback
          ?'Puedes continuar con el código del correo asociado a tu cuenta.'
          :'Abre app.iberfit.cl en un navegador compatible para completar la verificación segura.'
        :backendTimeout
        ?'La verificación segura tardó más de lo esperado. Tu cuenta sigue protegida. Inténtalo de nuevo; no necesitas volver a vincular este dispositivo.'
        :/M26_WEBAUTHN_TIMEOUT/u.test(code)
        ?emailFallback
          ?'La seguridad del dispositivo no respondió a tiempo. Tu sesión sigue protegida: usa “Código por correo” para entrar ahora o vuelve a intentar la verificación del dispositivo.'
          :'La seguridad del dispositivo no respondió a tiempo. Puedes reintentar o reparar los archivos temporales de acceso sin borrar tu cuenta ni tus datos.'
        :/M26_WEBAUTHN_(?:NOT_ALLOWED|CREDENTIAL_MISSING|INVALID_STATE)/u.test(code)
          ?emailFallback
            ?'No se completó la verificación del dispositivo. Puedes usar “Código por correo”, volver a intentarlo o configurar este dispositivo.'
            :'No se completó la verificación del dispositivo. Puedes reintentar; si este equipo aún no está configurado, usa “Configurar este dispositivo”.'
          :'No fue posible completar la verificación segura. Puedes usar el código por correo o intentarlo de nuevo.';
      authMessage(message,'error');
      throw error;
    }finally{
      if(operation.current())loginBusy=false;
    }
  }

  function surfaceRetriableSessionFailure(error,stage='resume'){
    invalidateAuthAttempt();
    // Stop obsolete reads; the identity lease below still fences stale writes.
    hydrationCoordinator.cancel();
    // Retire only the obsolete hydration generation; preserve the authenticated
    // token, WebAuthn assurance and durable user work for explicit retry.
    // Any late bootstrap response now fails requireOwner before store.hydrate.
    if(session&&typeof session==='object')hydrationSessionLeases.set(session,Object.freeze({}));
    loginBusy=false;
    destroyControllers();
    store.reset();
    mfaState=null;
    authMode='recoverable-session';
    sessionRetryAvailable=true;
    // Safe QA-only diagnostic: code/type and source location, never credentials or payloads.
    // This is intentionally passive; fail-closed recovery and time budgets do not change.
    const qaInput=globalThis.__IBERFIT_QA_AUTH_INPUT_EVENTS__;
    if(qaInput&&Array.isArray(qaInput.appStages)){
      const rawStack=String(error?.stack||'');
      const safeSource=rawStack.match(/(?:src\/m26\/|\/src\/m26\/)[a-z0-9_./-]+\.(?:js|mjs):\d+(?::\d+)?/iu)?.[0]||null;
      qaInput.lastRecoverableFailure={
        type:String(error?.name||'Error').replace(/[^a-z]/giu,'').slice(0,24),
        code:diagnosticCode(error,stage),
        source:safeSource?.slice(0,160)||null,
        stage:String(stage||'resume').slice(0,35),
      };
    }
    reportSoftDiagnostic(`auth-recoverable-${String(stage||'resume')}`,error);
    const contextMissing=/M26_ROLE_CONTEXT_MISSING/u.test(String(error?.message||error||''));
    authMessage(contextMissing?'M26_ROLE_CONTEXT_MISSING':'',contextMissing?'error':'status');
  }
  function discardSessionAfterFailure(error,stage='resume'){
    hydrationCoordinator.cancel();
    const shared=vault.sharedSessionState(session);
    if(['retired','replaced','rotated','unavailable'].includes(shared.kind)){retireExternalSession();return;}
    vault.clear();
    session=null;
    mfaState=null;
    sessionRetryAvailable=false;
    destroyControllers();
    store.reset();
    authMode='login';
    reportSoftDiagnostic(`auth-session-ended-${String(stage||'resume')}`,error);
    authMessage('Tu sesión ha caducado. Vuelve a entrar para continuar.','error');
  }
  async function retrySession(){
    if(loginBusy||!runtime.enabled||!session?.token)return false;
    loginBusy=true;
    sessionRetryAvailable=false;
    authMode='checking-session';
    const authAttemptId=beginAuthAttempt('session-retry');
    authMessage();
    try{
      store.reset();
      return await continueAfterFirstFactor();
    }catch(error){
      if(!authWatchdog.isCurrent(authAttemptId))return false;
      loginBusy=false;
      completeAuthAttempt(authAttemptId);
      if(sessionFailureRequiresFreshLogin(error))discardSessionAfterFailure(error,'session-retry');
      else surfaceRetriableSessionFailure(error,'session-retry');
      throw error;
    }finally{
      if(authWatchdog.isCurrent(authAttemptId)){
        completeAuthAttempt(authAttemptId);
        loginBusy=false;
      }
    }
  }
  async function login(email,password){
    if(loginBusy)return false;
    if(!runtime.enabled)throw new Error('M26_BACKEND_DISABLED');
    loginBusy=true;
    sessionRetryAvailable=false;
    const authAttemptId=beginAuthAttempt('login');
    authMessage('Confirmando identidad y permisos…');
    let firstFactorAccepted=false;
    try{
      // A timed-out or superseded attempt must never adopt its late result.
      // Check attempt ownership before assigning a new authenticated session.
      const firstFactorSession=await transport.login(email,password);
      if(!authWatchdog.isCurrent(authAttemptId))return false;
      session=firstFactorSession;
      firstFactorAccepted=true;
      qaStage('rc64-login-token-ready');
      vault.save(session);
      store.reset();
      return await continueAfterFirstFactor();
    }catch(error){
      if(!authWatchdog.isCurrent(authAttemptId))return false;
      loginBusy=false;
      completeAuthAttempt(authAttemptId);
      if(firstFactorAccepted&&session?.token&&!sessionFailureRequiresFreshLogin(error)){
        surfaceRetriableSessionFailure(error,'login-setup');
      }else{
        // A failed first factor has no authority to clear another tab's login.
        if(session&&!['retired','replaced','rotated','unavailable'].includes(vault.sharedSessionState(session).kind))vault.clear();
        session=null;
        mfaState=null;
        sessionRetryAvailable=false;
        destroyControllers();
        store.reset();
        authMode='login';
        reportSoftDiagnostic('auth-login-failed',error);
        authMessage(loginFailureMessage(error),'error');
      }
      throw error;
    }finally{
      if(authWatchdog.isCurrent(authAttemptId)){
        completeAuthAttempt(authAttemptId);
        loginBusy=false;
      }
    }
  }
  async function resume(){
    if(!runtime.enabled){
      sessionRetryAvailable=false;
      authMessage('El acceso no está disponible temporalmente en este sitio.');
      return false;
    }
    session=vault.load();
    if(!session){
      sessionRetryAvailable=false;
      authMessage();
      return false;
    }
    loginBusy=true;
    sessionRetryAvailable=false;
    authMode='checking-session';
    const authAttemptId=beginAuthAttempt('resume');
    authMessage();
    try{
      return await continueAfterFirstFactor();
    }catch(error){
      if(!authWatchdog.isCurrent(authAttemptId))return false;
      loginBusy=false;
      completeAuthAttempt(authAttemptId);
      if(sessionFailureRequiresFreshLogin(error)){
        discardSessionAfterFailure(error,'resume');
      }else{
        surfaceRetriableSessionFailure(error,'resume');
      }
      return false;
    }finally{
      // Another auth attempt may have superseded this suspended resume.
      // Only the owning generation may unlock the busy state of the UI.
      if(authWatchdog.isCurrent(authAttemptId)){
        completeAuthAttempt(authAttemptId);
        loginBusy=false;
      }
    }
  }
  async function onSubmit(event) {
  const form = event.target.closest?.('[data-auth-form]');

  if (!form) return;

  event.preventDefault();

  if (loginBusy) return;

  const formType = form.getAttribute('data-auth-form');
  const data = new FormData(form);

  if (formType === 'login') {
    try {
      await login(
        data.get('email'),
        data.get('password')
      );
    } catch (error) {
      reportDiagnostic('login', error);
    }

    return;
  }

  if (formType === 'mfa-email-code') {
    await verifyMfaEmailCode(
      data.get('otp')
    ).catch((error)=>reportDiagnostic('mfa-email-code-verify',error));
    return;
  }

  if (formType === 'request-recovery') {
    await requestRecovery(
      data.get('email')
    ).catch(() => {});

    return;
  }

  if (formType === 'update-password') {
    await updateRecoveredPassword(
      data.get('password'),
      data.get('passwordConfirmation')
    ).catch(() => {});
  }
}
  function mount() {
  const mountGeneration=++applicationMountGeneration;
  sanitizePendingIriExternalReportIntent();
  transport = runtime.enabled
    ? createM26Transport(runtime,{connected360AppleCandidate:connected360AppleCertificationHarness===true,connected360AndroidDetailCandidate:connected360AndroidDetailCertificationHarness===true,connected360DualCoachCandidate:connected360DualCoachCertificationHarness===true,connected360DocumentCandidate:connected360DocumentCertificationHarness===true})
    : null;

  sessionForegroundRefresh?.destroy?.();
  const lifecycleDocument=root.ownerDocument||globalThis.document;
  const lifecycleScope=lifecycleDocument?.defaultView||globalThis.window||globalThis;
  stopSharedSessionWatch?.();
  stopSharedSessionWatch=vault.watchSharedSession(lifecycleScope,reconcileSharedSession);
  sessionForegroundRefresh=createSessionForegroundRefreshCoordinator({
    scope:lifecycleScope,
    documentLike:lifecycleDocument,
    getSession:()=>session,
    getSessionOwner:()=>hydrationLeaseFor(session),
    refreshSession:()=>refreshSessionIfNeeded(),
    isBusy:()=>loginBusy,
    isPermanentFailure:sessionFailureRequiresFreshLogin,
    onPermanentFailure:(error,reason)=>discardSessionAfterFailure(error,`foreground-${reason}`),
    onTransientFailure:(error,reason)=>reportSoftDiagnostic(`auth-foreground-${reason}`,error),
  });

  root.addEventListener('submit', onSubmit);
  root.addEventListener('click', guardPendingSessionEntry, true);
  root.addEventListener('click', onAuthClick);
  root.addEventListener('click', onQaCoachHistoryClick);
  // Capture the non-bubbling native <details> toggle once; archive history
  // becomes interactive on demand without rendering hidden cards on login.
  root.addEventListener('toggle',hydrateCoachPlanningBatchOnToggle,true);

  const recovery = inspectPasswordRecoveryHash(
    locationLike?.hash || ''
  );

  if (recovery.status !== 'none') {
    let fragmentCleared = false;

    try {
      if (typeof historyLike?.replaceState !== 'function') {
        throw new Error('M26_RECOVERY_HISTORY_UNAVAILABLE');
      }

      historyLike.replaceState(
        null,
        '',
        recoveryUrlWithoutFragment(locationLike)
      );
      fragmentCleared = true;
    } catch {}

    if (
      fragmentCleared &&
      recovery.status === 'valid' &&
      runtime.enabled
    ) {
      recoverySession = recovery.session;
      authMode = 'update-password';
      authMessage();

      return Promise.resolve(false);
    }

    recoverySession = null;
    authMode = 'request-recovery';
    authMessage(RECOVERY_LINK_INVALID, 'error');

    return Promise.resolve(false);
  }

  session=vault.load();
  loginBusy=false;
  if(session?.token){
    authMode='checking-session';
    sessionRetryAvailable=false;
    authMessage();
    const continueSavedSession=()=>{
      // A scheduled continuation belongs only to this mounted access surface.
      if(mountGeneration!==applicationMountGeneration||loginBusy||authMode!=='checking-session'||!session?.token)return;
      void resume().catch((error)=>reportDiagnostic('resume',error));
    };
    if(typeof globalThis.setTimeout==='function')globalThis.setTimeout(continueSavedSession,0);
    else queueMicrotask(continueSavedSession);
  }else{
    authMode='login';
    sessionRetryAvailable=false;
    // Initial minimal-to-full handoff must not erase a form the user is
    // already typing into, even on a throttled phone or tablet.
    preserveLoginInputsDuringMount(root,()=>authMessage());
  }

  return Promise.resolve(false);
}
  function destroy() {
  applicationMountGeneration+=1;
  posthogObserver.destroy();
  hydrationCoordinator.cancel();
  invalidateAuthAttempt();
  loginBusy=false;
  const recoveryToken = recoverySession?.accessToken || null;
  recoverySession = null;
  sessionForegroundRefresh?.destroy?.();
  sessionForegroundRefresh=null;
  stopSharedSessionWatch?.();stopSharedSessionWatch=null;
  // Retire in-memory ownership, not the persisted sign-in. An obsolete
  // controller must never adopt or save a late refresh result.
  session=null;
  activeApplicationRole=null;
  refreshInFlight=null;
  refreshInFlightOwnerSession=null;
  destroyControllers();
  store.reset();
  root.removeEventListener('submit', onSubmit);
  root.removeEventListener('click', guardPendingSessionEntry, true);
  root.removeEventListener('click', onAuthClick);
  root.removeEventListener('click', onQaCoachHistoryClick);
  stopQaCoachHistorySelectionGuard();
  void transport?.logout?.(recoveryToken,{scope:'local'}).catch(() => {});
}
  return Object.freeze({mount,destroy,login,resume,getState:()=>store.getState(),getNavigationSnapshot:()=>store.getNavigationSnapshot(),runtime});
}

export const __applicationInternals=Object.freeze({normalizePublishedSession,publishedSessionForClient,confirmedAppointmentForSession,friendlyError,loginFailureMessage,recoveryNetworkError,recoveryPasswordError,invalidRecoverySession,sessionFailureRequiresFreshLogin,recoveryRequestConfirmation,recoveryRedirectForRuntime,recoverExecutionAfterAuthentication,createAuthBusyWatchdog,AUTH_BUSY_WATCHDOG_MS,RECOVERY_REQUEST_CONFIRMATION,RECOVERY_REQUEST_CONFIRMATION_PUBLIC,RECOVERY_LINK_INVALID,APPOINTMENT_EARLY_WINDOW_MS,APPOINTMENT_LATE_WINDOW_MS});
