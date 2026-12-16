// Foreground-only reconciliation. This never requests health permissions,
// creates a server grant or bypasses a provider's production policy.
export const WEARABLE_FOREGROUND_MIN_INTERVAL_MS=5*60*1000;

// Leave one day of overlap in the seven-day incremental workout window.
// Use the start of the last fully acknowledged snapshot, never a partial ACK
// or the time when its final page happened to finish.
export function connected360NeedsWorkoutRecovery(at,coveredThrough){
  return !Number.isFinite(at)||!Number.isFinite(coveredThrough)
    ||at<coveredThrough||at-coveredThrough>=6*86400000;
}

export function assertWearableClientContinuity(expected,actual){
  const role=String(actual?.role||'').toLowerCase();
  const clientId=String(actual?.clientId||'').trim();
  const expectedOwner=String(expected?.ownerId||'').trim();
  const actualOwner=String(actual?.ownerId||'').trim();
  // Client IDs can be shared/delegated; never equate same client with same
  // signed-in user. Empty owner is rejected when the operation is owner-bound.
  if(role!=='client'||!clientId||clientId!==String(expected?.clientId||'').trim()
    ||(expectedOwner&&actualOwner!==expectedOwner)
    ||String(expected?.role||'').toLowerCase()!=='client'){
    throw new Error('M26_WEARABLE_ACCOUNT_CHANGED');
  }
  return true;
}

export function createWearableForegroundSync({
  run,
  canRun,
  now=()=>Date.now(),
  minIntervalMs=WEARABLE_FOREGROUND_MIN_INTERVAL_MS,
  retryIntervalMs=30_000,
}={}){
  if(typeof run!=='function'||typeof canRun!=='function'
    ||!Number.isFinite(minIntervalMs)||minIntervalMs<0
    ||!Number.isFinite(retryIntervalMs)||retryIntervalMs<0){
    throw new Error('M26_WEARABLE_FOREGROUND_CONFIG_INVALID');
  }

  let inflight=null;
  let lastStartedAt=null;
  let lastFailedAt=null;
  let generation=0;
  function trigger({force=false}={}){
    if(!canRun())return Promise.resolve(Object.freeze({skipped:'inactive'}));
    if(inflight)return inflight.promise;
    const timestamp=now();
    if(!Number.isFinite(timestamp))return Promise.reject(new Error('M26_WEARABLE_FOREGROUND_CLOCK_INVALID'));
    // A failed Health Connect read must not block a legitimate retry for the
    // full healthy-sync interval. Bound retries separately to avoid storms
    // when the OS bridge or connection is temporarily unavailable.
    const delay=lastFailedAt!==null
      ?Math.min(minIntervalMs,retryIntervalMs):minIntervalMs;
    const anchor=lastFailedAt??lastStartedAt;
    if(!force&&anchor!==null&&timestamp-anchor>=0
      &&timestamp-anchor<delay){
      return Promise.resolve(Object.freeze({
        skipped:lastFailedAt!==null?'retry-backoff':'recently-checked',
      }));
    }
    const version=generation;
    // One AbortController per session generation. A new Client may proceed
    // immediately after logout without waiting for a hung old OS/network read.
    const controller=new AbortController();
    const stale=()=>version!==generation||controller.signal.aborted;
    let retryNeeded=false,started=false;
    const markRetry=()=>{if(!stale())retryNeeded=true;};
    const failureClock=()=>{const completedAt=now();return Number.isFinite(completedAt)?completedAt:timestamp;};
    const runPromise=Promise.resolve().then(()=>{
      if(stale()||!canRun())return Object.freeze({skipped:'invalidated'});
      // Only a real acquisition consumes the interval. A temporarily offline
      // or hidden preflight preserves the previous retry/healthy clocks.
      started=true;lastStartedAt=timestamp;
      return run({signal:controller.signal,markRetry});
    });
    const settled=runPromise.then(
      result=>{
        if(stale())return Object.freeze({skipped:'invalidated'});
        if(started)lastFailedAt=retryNeeded?failureClock():null;
        return result;
      },
      error=>{
        // An obsolete read must not show an error (or a result) to a new Client.
        if(stale())return Object.freeze({skipped:'invalidated'});
        lastFailedAt=failureClock();
        throw error;
      },
    ).finally(()=>{
      if(inflight?.promise===settled)inflight=null;
    });
    inflight={promise:settled,controller};
    return settled;
  }
  function invalidate(){
    generation+=1;
    lastStartedAt=null;
    lastFailedAt=null;
    // Do not permit stale reads to monopolize the next account's scheduler.
    const pending=inflight;
    inflight=null;
    pending?.controller.abort();
  }
  return Object.freeze({trigger,invalidate});
}

// Drain only a small, acknowledged backlog while the original foreground
// lease is still valid. No new polling timer, consent or parallel reads.
// The time budget controls starting another page; an in-flight page retains
// the native and transport deadlines and the caller's cancellation fence.
export const CONNECTED360_FOREGROUND_PAGE_LIMIT=3;
export const CONNECTED360_FOREGROUND_PAGE_START_BUDGET_MS=45_000;
export async function runConnected360ForegroundPages({
  runPage,canRun,signal=null,now=()=>Date.now(),onPage=()=>{},
}={}){
  if(typeof runPage!=='function'||typeof canRun!=='function'||typeof now!=='function'||typeof onPage!=='function')
    throw new Error('M26_WEARABLE_PAGE_CONFIG_INVALID');
  const began=now();
  if(!Number.isFinite(began))throw new Error('M26_WEARABLE_FOREGROUND_CLOCK_INVALID');
  let result=Object.freeze({skipped:'inactive'});
  const active=()=>!signal?.aborted&&canRun();
  for(let index=0;index<CONNECTED360_FOREGROUND_PAGE_LIMIT;index++){
    if(!active())return Object.freeze({skipped:'invalidated'});
    const elapsed=now()-began;
    if(!Number.isFinite(elapsed)||elapsed<0)break;
    if(index>0&&elapsed>=CONNECTED360_FOREGROUND_PAGE_START_BUDGET_MS)break;
    try{
      result=await runPage();
    }catch(error){
      // Errors from an obsolete provider read do not belong to the new lease.
      if(!active())return Object.freeze({skipped:'invalidated'});
      throw error;
    }
    if(!active())return Object.freeze({skipped:'invalidated'});
    onPage(result);
    // Publication may synchronously retire the owner or foreground lease.
    if(!active())return Object.freeze({skipped:'invalidated'});
    if(result?.workoutHistoryPending!==true)break;
  }
  return result;
}

export function isCertifiedNativeAutoSyncSource(connection){
  const record=connection&&typeof connection==='object'?connection:{};
  const metadata=record.metadata&&typeof record.metadata==='object'?record.metadata:{};
  const status=String(record.status||record.state||'').toLowerCase();
  const enabled=record.syncEnabled===true||record.sync_enabled===true;
  return ['active','connected','conectado'].includes(status)
    &&metadata.mode==='certified_native'
    &&metadata.automatic===true
    &&enabled
    &&Array.isArray(record.scopes)
    &&record.scopes.length>0;
}

/**
 * A low-frequency tick only while the signed Android Client is foregrounded.
 * This never opens OS permission dialogs and never schedules background reads.
 */
export const WEARABLE_NATIVE_FOREGROUND_HEARTBEAT_MS=30*60*1000;
export function createNativeForegroundHeartbeat({
  onTick,canRun,onError=()=>{},
  setTimer=(fn,ms)=>globalThis.setInterval(fn,ms),
  clearTimer=handle=>globalThis.clearInterval(handle),
  intervalMs=WEARABLE_NATIVE_FOREGROUND_HEARTBEAT_MS,
}={}){
  if(typeof onTick!=='function'||typeof canRun!=='function'
    ||typeof onError!=='function'
    ||typeof setTimer!=='function'||typeof clearTimer!=='function'
    ||!Number.isInteger(intervalMs)||intervalMs<WEARABLE_NATIVE_FOREGROUND_HEARTBEAT_MS)
    throw new Error('M26_WEARABLE_HEARTBEAT_CONFIG_INVALID');
  let timer=null,executing=false,version=0;
  const safeError=error=>{try{onError(error);}catch{}};
  function tick(lease){
    // A callback queued before clearInterval must never acquire a new lease.
    if(timer===null||version!==lease||executing||!canRun())return;
    executing=true;
    try{
      void Promise.resolve(onTick()).catch(error=>{
        if(version===lease)safeError(error);
      }).finally(()=>{
        if(version===lease)executing=false;
      });
    }catch(error){
      if(version===lease){executing=false;safeError(error);}
    }
  }
  function start(){
    if(timer!==null||!canRun())return false;
    const lease=++version;
    const handle=setTimer(()=>tick(lease),intervalMs);
    if(handle===null||handle===undefined)throw new Error('M26_WEARABLE_HEARTBEAT_TIMER_UNAVAILABLE');
    timer=handle;return true;
  }
  function stop(){
    if(timer===null)return false;
    const prior=timer;timer=null;version++;executing=false;
    clearTimer(prior);return true;
  }
  return Object.freeze({start,stop,get active(){return timer!==null;}});
}

// Choose a single mounted history surface. The diary takes precedence over
// the device controls so one lifecycle event cannot fan out into two reads.
export function visibleWearableHistoryWrap(root){
  return root?.querySelector?.('[data-prod-connected360-feed] [data-prod-connected360]')
    ||root?.querySelector?.('[data-m26-device-hub] [data-prod-connected360]')||null;
}

// Preserve an earlier durable acknowledgement when the final history page
// contains no observations. Keep the final receipt's status and counts intact.
export function summarizeWearableForegroundReceipt(receipt,savedPage){
  if(savedPage===true&&receipt?.skipped==='no-recent-observations'&&receipt.ok!==true)
    return Object.freeze({...receipt,savedEarlierPage:true});
  return receipt;
}

// Result of an automatic attempt is not synonymous with full recovery.
export function wearableManualSyncMessage(receipt){
  const missing=Array.isArray(receipt?.missingPermissions)?receipt.missingPermissions:[];
  const permissionNote=missing.includes('exerciseSessions')
    ?' Falta el permiso de actividades y entrenamientos en Android. Revisa los permisos de Android.'
    :missing.length?' Faltan permisos de algunas categorías en Android. Revisa los permisos de Android.':'';
  return wearableReceiptMessage(receipt)+permissionNote;
}

function wearableReceiptMessage(receipt){
  const savedEarlier=receipt?.skipped==='no-recent-observations'&&receipt.savedEarlierPage===true;
  if(receipt?.workoutHistoryPending===true)return receipt.ok===true||savedEarlier
    ?'Actividades guardadas. La recuperación del historial continuará al volver a sincronizar.'
    :'Recuperación del historial en curso. Quedan páginas por consultar.';
  if(receipt?.partial===true)return 'Se guardaron datos, pero la actualización se interrumpió. Puedes reintentar.';
  if(receipt?.ok===true||savedEarlier)return 'Sincronización automática completada.';
  if(receipt?.skipped==='android-permission-required')return 'Faltan permisos de lectura en Android. Pulsa Revisar permisos de Android.';
  if(receipt?.skipped==='health-connect-update-required')return 'Android necesita actualizar Health Connect. Actualiza el componente desde Google Play o los ajustes del sistema y vuelve a comprobar la conexión.';
  if(receipt?.skipped==='health-connect-unavailable')return 'Health Connect no está disponible en este teléfono. Comprueba la versión de Android y los ajustes de salud.';
  if(receipt?.skipped==='consent-required')return 'Autoriza primero las categorías que quieres compartir en IBERFIT y confirma los permisos de Android.';
  if(receipt?.skipped==='offline')return 'Sin conexión. La actividad podrá sincronizarse cuando recuperes la red.';
  if(receipt?.skipped==='inactive'||receipt?.skipped==='invalidated')return 'La comprobación se ha interrumpido. Vuelve a abrir Mi actividad y reintenta.';
  if(receipt?.skipped==='release-disabled')return 'La sincronización automática no está disponible en este momento.';
  if(receipt?.skipped==='no-recent-observations')return 'No hay mediciones recientes disponibles. Comprueba que tu actividad aparece en Samsung Health y que se comparte con Health Connect.';
  return 'No se pudo confirmar la sincronización. Puedes reintentar.';
}
