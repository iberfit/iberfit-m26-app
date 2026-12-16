// Connected 360 production: foreground-only, owner-scoped, remote-consent-first.
// The signed Android host ONLY reads health data. The authenticated website
// holds the JWT and submits aggregates to the server after verifying the grant.
// No raw GPS, no device identity inference, no local health queue.
import {CONNECTED360_PRODUCTION_SCOPES} from './measurement-capability-contract.js';
import {connected360NeedsWorkoutRecovery} from './foreground-sync.js';
export const V46_PROD_SCOPES=CONNECTED360_PRODUCTION_SCOPES;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const METRICS=new Set(V46_PROD_SCOPES);
// Native WorkoutHistoryLease uses a two-hour monotonic lifetime. Use the
// preceding page's read start as a conservative wall-clock lower bound.
// Native still validates every handle; no persisted cursor or extra request.
const WORKOUT_CURSOR_MAX_AGE_MS=2*60*60*1000;
function workoutCursorExpired(at,issuedAt){
  return !Number.isFinite(at)||!Number.isFinite(issuedAt)||at<issuedAt
    ||at-issuedAt>=WORKOUT_CURSOR_MAX_AGE_MS;
}
function same(a,b){return a?.role==='client'&&b?.role==='client'&&a?.ownerId===b?.ownerId&&a?.clientId===b?.clientId;}
function fullReceipt(receipt,count){
  return receipt?.ok===true&&receipt.persisted===true
    &&[receipt.inserted,receipt.updated,receipt.unchanged].every(n=>Number.isSafeInteger(n)&&n>=0)
    &&receipt.inserted+receipt.updated+receipt.unchanged===count;
}
function scoped(scopes){return Array.isArray(scopes)&&scopes.length>0&&scopes.length<=METRICS.size
  &&new Set(scopes).size===scopes.length&&scopes.every(x=>METRICS.has(x));}
export function createConnected360ProductionSync({
  transport,native,getIdentity,getToken,
  isOnline=()=>globalThis.navigator?.onLine!==false,
  now=()=>Date.now(),refreshState=async()=>{},onPersisted=()=>{},
}={}){
  if(!transport||typeof transport.connected360ProductionAuthorizationStatus!=='function'
    ||typeof native?.readLocal!=='function'
    ||typeof getIdentity!=='function'||typeof getToken!=='function'||typeof onPersisted!=='function')
    throw new Error('M26_V46_PROD_DEPENDENCIES_MISSING');
  let dead=false,inflight=null,generation=0,lastSuccess=null;
  let workoutSweep=null;
  function resetWorkoutSweep(){workoutSweep=null;}
  function owner(){
    if(dead)throw new Error('M26_V46_PROD_DISPOSED');
    const a=getIdentity()||{};
    const result={role:a.role,ownerId:String(a.ownerId||''),clientId:String(a.clientId||'')};
    if(result.role!=='client'||!UUID.test(result.ownerId)||!UUID.test(result.clientId))
      throw new Error('M26_V46_PROD_CLIENT_REQUIRED');
    return result;
  }
  function assertCurrent(expected,version,signal){
    if(signal?.aborted||version!==generation||dead)
      throw new Error('M26_V46_PROD_ABORTED');
    if(!same(expected,owner()))throw new Error('M26_V46_PROD_OWNER_CHANGED');
  }
  async function getTokenFor(expected,version,signal){
    const token=await getToken();
    assertCurrent(expected,version,signal);
    if(typeof token!=='string'||token.length<10)
      throw new Error('M26_V46_PROD_SESSION_REQUIRED');
    return token;
  }
  async function availability(){
    const version=generation,expected=owner();
    const token=await getTokenFor(expected,version);
    const flags=await transport.connected360ProductionCapabilities(token);
    assertCurrent(expected,version);
    return flags;
  }
  async function authorize(scopes){
    if(!scoped(scopes))throw new Error('M26_V46_PROD_SCOPES_INVALID');
    if(!isOnline())throw new Error('M26_V46_PROD_OFFLINE');
    const version=generation,expected=owner();
    const token=await getTokenFor(expected,version);
    const flags=await transport.connected360ProductionCapabilities(token);
    assertCurrent(expected,version);
    if(flags.serverEnabled!==true)throw new Error('M26_V46_PROD_NOT_ACTIVATED');
    const old=await transport.connected360ProductionAuthorizationStatus(token);
    assertCurrent(expected,version);
    if(!Number.isSafeInteger(old?.revocationCursor)||old.revocationCursor<0
      ||(old.grantId!=null&&!UUID.test(String(old.grantId))))
      throw new Error('M26_V46_PROD_AUTHORIZATION_UNKNOWN');
    if(old.authorized===true&&UUID.test(String(old.grantId||''))&&scopes.every(metric=>old.scopes?.includes(metric))){
      return Object.freeze({...old,ok:true,reused:true});
    }
    const grant=await transport.authorizeConnected360Production(token,{
      expectedGrant:old.grantId||null,expectedCursor:old.revocationCursor,
      scopes,
    });
    assertCurrent(expected,version);
    await refreshState({reason:'connected360-prod-consent'});
    assertCurrent(expected,version);
    return grant;
  }
  async function sync({signal=null}={}){
    if(inflight?.generation===generation)return inflight.promise;
    if(!isOnline())return Object.freeze({skipped:'offline'});
    const operation=(async()=>{
      const version=generation,expected=owner();
      const token=await getTokenFor(expected,version,signal);
      const flags=await transport.connected360ProductionCapabilities(token);
      assertCurrent(expected,version,signal);
      if(flags.serverEnabled!==true){resetWorkoutSweep();return Object.freeze({skipped:'release-disabled'});}
      const status=await transport.connected360ProductionAuthorizationStatus(token);
      assertCurrent(expected,version,signal);
      const scopes=V46_PROD_SCOPES.filter(x=>status?.scopes?.includes(x));
      if(status?.authorized!==true||!UUID.test(String(status.grantId||''))
        ||!scopes.length){resetWorkoutSweep();return Object.freeze({skipped:'consent-required'});}
      if(!Number.isSafeInteger(status.revocationCursor)||status.revocationCursor<0){
        resetWorkoutSweep();throw new Error('M26_V46_PROD_AUTHORIZATION_UNKNOWN');
      }
      const exerciseAuthorized=scopes.includes('exerciseSessions');
      // A capability change restarts the bounded sweep; never reuse a cursor
      // created under a different native vocabulary. Legacy servers omit it.
      const includeSwimming=exerciseAuthorized&&flags.swimmingEnabled===true;
      const sweepKey=JSON.stringify([expected.ownerId,expected.clientId,status.grantId,status.revocationCursor,scopes,includeSwimming]);
      const readStartedAt=now();
      if(!exerciseAuthorized||workoutSweep?.key!==sweepKey
        ||(workoutSweep?.days===7&&connected360NeedsWorkoutRecovery(readStartedAt,workoutSweep.coveredThrough))
        ||(workoutSweep?.cursor&&(connected360NeedsWorkoutRecovery(readStartedAt,workoutSweep.startedAt)
          ||workoutCursorExpired(readStartedAt,workoutSweep.cursorIssuedAt))))
        resetWorkoutSweep();
      if(exerciseAuthorized&&!workoutSweep)workoutSweep={key:sweepKey,days:30,cursor:null,failures:0,seen:new Set()};
      const sweep=workoutSweep;
      const snapshotStartedAt=sweep?.cursor?sweep.startedAt:readStartedAt;
      let read;
      try{
        read=await native.readLocal({metrics:scopes,...(includeSwimming?{includeSwimming:true}:{}),...(sweep?{workoutHistoryDays:sweep.days,
          ...(sweep.cursor?{workoutCursor:sweep.cursor}:{})}:{})});
      }catch(error){
        assertCurrent(expected,version,signal);
        const reason={M26_HEALTH_PERMISSION_REQUIRED:'android-permission-required',
          M26_HEALTH_CONNECT_UPDATE_REQUIRED:'health-connect-update-required',
          M26_HEALTH_CONNECT_UNAVAILABLE:'health-connect-unavailable'};
        if(Object.hasOwn(reason,error?.message)){
          resetWorkoutSweep();return Object.freeze({skipped:reason[error.message]});
        }
        if(!signal?.aborted&&version===generation&&sweep&&workoutSweep===sweep){
          if(error?.message==='M26_HEALTH_V46_CURSOR_INVALID'||(sweep.cursor&&++sweep.failures>=2))
            resetWorkoutSweep();
        }
        throw error;
      }
      assertCurrent(expected,version,signal);
      if(read.ownerId!==expected.ownerId||read.clientId!==expected.clientId
        ||read.provider!=='health_connect'||read.persisted!==false)
        throw new Error('M26_V46_PROD_NATIVE_OWNER_MISMATCH');
      const granted=read.metrics.filter(x=>scopes.includes(x));
      if(!granted.length){resetWorkoutSweep();return Object.freeze({skipped:'android-permission-required'});}
      const missingPermissions=scopes.filter(metric=>!granted.includes(metric));
      const permissionCoverage=missingPermissions.length?{missingPermissions:Object.freeze(missingPermissions)}:{};
      // Never store pulse fields under an exercise-only scope even if the
      // phone still carries an old OS heart rate permission.
      const pulseEnabled=granted.includes('generalHeartRate');
      const exEnabled=granted.includes('exerciseSessions');
      // The native continuation already binds its effective OS permissions.
      // A completed seven-day sweep must also be retired if workout pulse
      // permission changes between snapshots, so newly authorized older
      // workouts are replayed within the existing thirty-day bound.
      if(exEnabled&&sweep?.days===7&&sweep.pulseEnabled!==undefined
        &&sweep.pulseEnabled!==pulseEnabled){
        resetWorkoutSweep();throw new Error('M26_HEALTH_V46_CURSOR_INVALID');
      }
      const rows={
        schema:'iberfit.connected360.v46.ingest.v1',
        heartRateDaily:pulseEnabled?read.envelope.heartRateDaily:[],
        exerciseEvidence:exEnabled?read.envelope.exerciseEvidence.map(x=>{
          if(pulseEnabled)return x;
          const {heartRateSamples,avgBpm,minBpm,maxBpm,...clean}=x;
          return clean;
        }):[],
      };
      if(!includeSwimming&&rows.exerciseEvidence.some(x=>x.sport==='swimming'))
        throw new Error('M26_V52_SWIMMING_NOT_ENABLED');
      const dailyHealth=read.envelope.dailyHealth||[];
      const page=exEnabled&&sweep?read.workoutPage:null;
      // Continuation only exists after the first page (including daily metrics)
      // was acknowledged. Do not send repeated daily rows from a later page.
      if(sweep?.cursor&&page&&(rows.heartRateDaily.length||dailyHealth.length))
        throw new Error('M26_V46_PROD_HISTORY_DAILY_REPEAT');
      if(!exEnabled)resetWorkoutSweep();
      if(page&&(![7,30].includes(page.days)||page.days!==sweep.days||
        !Object.hasOwn(page,'nextCursor')||(page.nextCursor!==null&&
          (typeof page.nextCursor!=='string'||!UUID.test(page.nextCursor))))){
        // Do not pin a continuation to a malformed page forever.
        resetWorkoutSweep();throw new Error('M26_V46_PROD_HISTORY_RESPONSE_INVALID');
      }
      // Reject both immediate and non-adjacent loops before any write.
      // The server retains earlier acknowledged rows for idempotent replay.
      if(page?.nextCursor&&sweep.seen.has(page.nextCursor)){
        resetWorkoutSweep();throw new Error('M26_HEALTH_V46_CURSOR_INVALID');
      }
      if(sweep?.cursor&&exEnabled&&!page){resetWorkoutSweep();throw new Error('M26_HEALTH_V46_CURSOR_INVALID');}
      if(!rows.heartRateDaily.length&&!rows.exerciseEvidence.length&&!dailyHealth.length&&!page)
        return Object.freeze({skipped:'no-recent-observations',...permissionCoverage});
      const fresh=await transport.connected360ProductionAuthorizationStatus(
        await getTokenFor(expected,version,signal)
      );
      assertCurrent(expected,version,signal);
      if(fresh.authorized!==true||fresh.grantId!==status.grantId
        ||fresh.revocationCursor!==status.revocationCursor
        ||granted.some(x=>!fresh.scopes?.includes(x)))
        throw new Error('M26_V46_PROD_CONSENT_REVOKED');
      const results=[];
      if(rows.heartRateDaily.length||rows.exerciseEvidence.length){
        const receipt=await transport.importConnected360Production(
          await getTokenFor(expected,version,signal),status.grantId,rows
        );
        assertCurrent(expected,version,signal);
        // A native continuation is never advanced by a missing/partial ACK.
        if(page&&!fullReceipt(receipt,rows.heartRateDaily.length+rows.exerciseEvidence.length))
          throw new Error('M26_V46_PROD_HISTORY_ACK_INVALID');
        results.push(receipt);
        // Retire owner summaries as soon as a durable acknowledgement arrives,
        // even if the next category or app refresh subsequently fails.
        if(receipt?.ok===true&&receipt.persisted===true)onPersisted();
      }
      if(dailyHealth.length){
        if(typeof transport.importConnected360DailyProduction!=='function')
          throw new Error('M26_V47_DAILY_IMPORT_UNAVAILABLE');
        const receipt=await transport.importConnected360DailyProduction(
          await getTokenFor(expected,version,signal),status.grantId,dailyHealth
        );
        assertCurrent(expected,version,signal);
        if(page&&!fullReceipt(receipt,dailyHealth.length))
          throw new Error('M26_V46_PROD_HISTORY_ACK_INVALID');
        results.push(receipt);
        if(receipt?.ok===true&&receipt.persisted===true)onPersisted();
      }
      // Empty pages can advance after the fresh grant check without a write.
      // For nonempty pages, the existing transport already verifies all ACKs.
      assertCurrent(expected,version,signal);
      if(page&&workoutSweep===sweep)workoutSweep={key:sweepKey,
        days:page.nextCursor===null?7:sweep.days,cursor:page.nextCursor,failures:0,pulseEnabled,
        startedAt:page.nextCursor===null?null:snapshotStartedAt,
        cursorIssuedAt:page.nextCursor===null?null:readStartedAt,
        coveredThrough:page.nextCursor===null?snapshotStartedAt:sweep.coveredThrough,
        seen:page.nextCursor===null?new Set():new Set([...sweep.seen,page.nextCursor])};
      if(!results.length)return Object.freeze({skipped:'no-recent-observations',workoutHistoryPending:Boolean(page?.nextCursor),...permissionCoverage});
      lastSuccess=now();
      // A replayed workout-only page with zero changes does not require
      // rehydrating the entire app. The visible summary has its own owner-fenced read.
      const unchangedContinuation=Boolean(page&&sweep?.cursor)&&results.every(r=>r.inserted===0&&r.updated===0);
      if(!unchangedContinuation)await refreshState({reason:'connected360-prod-foreground'});
      assertCurrent(expected,version,signal);
      return Object.freeze({ok:true,automatic:true,workoutHistoryPending:Boolean(page?.nextCursor),
        inserted:results.reduce((n,r)=>n+r.inserted,0),
        updated:results.reduce((n,r)=>n+r.updated,0),
        unchanged:results.reduce((n,r)=>n+r.unchanged,0),
        metrics:Object.freeze([...granted]),...permissionCoverage});
    })();
    inflight={generation,promise:operation};
    try{return await operation;}finally{if(inflight?.promise===operation)inflight=null;}
  }
  function invalidate(){
    generation+=1;
    // A resumed foreground request must not reuse the obsolete promise.
    inflight=null;
    native.invalidate?.();
  }
  function destroy(){if(dead)return;dead=true;resetWorkoutSweep();invalidate();native.destroy?.();}
  return Object.freeze({availability,authorize,sync,invalidate,destroy,
    get lastSuccess(){return lastSuccess;}});
}
