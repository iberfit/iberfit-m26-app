import {finiteOptionalNumber} from '../domain/optional-number.js';

export const QUALITY_RUNTIME_OBSERVABILITY_SCHEMA_VERSION='iberfit.quality-runtime-observability.v1';

const DEFAULT_LIMIT=32;
const COACH_ACK_OPERATIONS=Object.freeze(['training_start','session_publish','set_complete','training_finish']);
const DIAGNOSTIC_CODE=/^M26_[A-Z0-9_:-]{2,120}$/u;

function finite(value){
  return finiteOptionalNumber(value);
}

function rounded(value,digits=2){
  const number=finite(value);
  if(number===null)return null;
  const factor=10**Math.max(0,Math.min(4,Number(digits)||0));
  return Math.round(number*factor)/factor;
}

function safeStage(value){
  return String(value||'operation')
    .replace(/[^a-z0-9_-]+/giu,'-')
    .replace(/^-+|-+$/gu,'')
    .slice(0,60)||'operation';
}

function safeDiagnostic(detail={}){
  const code=String(detail?.code||'');
  const status=Number.isInteger(detail?.status)&&detail.status>=100&&detail.status<=599
    ?detail.status
    :null;
  return Object.freeze({
    stage:safeStage(detail?.stage),
    code:DIAGNOSTIC_CODE.test(code)?code:'M26_DIAGNOSTIC_INVALID',
    status,
  });
}

function deepFreeze(value){
  if(!value||typeof value!=='object'||Object.isFrozen(value))return value;
  for(const child of Object.values(value))deepFreeze(child);
  return Object.freeze(value);
}

export function createQualityRuntimeObservability({
  scope=globalThis,
  limit=DEFAULT_LIMIT,
  PerformanceObserverImpl=scope?.PerformanceObserver,
}={}){
  const cap=Math.max(1,Math.min(128,Math.trunc(Number(limit)||DEFAULT_LIMIT)));
  const diagnostics=[];
  const coachAckSamples=new Map(COACH_ACK_OPERATIONS.map(operation=>[operation,[]]));
  const observers=[];
  let started=false;
  let generation=0;
  const previouslyObserved=new Set();
  const activeObservers=new Set();
  let errorDiagnostics=0;
  let degradedDiagnostics=0;
  let fcpMs=null;
  let lcpMs=null;
  let cls=0;
  let clsWindowStart=null;
  let clsLastAt=-1;
  let clsWindowValue=0;
  let interactionLatencyMaxMs=null;
  let longFrameCount=0;
  let longFrameMaxMs=null;
  let longFrameEntryType=null;
  let runtimeErrorCount=0;
  let resourceErrorCount=0;
  let unhandledRejectionCount=0;
  let securityPolicyViolationCount=0;

  function pushDiagnostic(detail){
    if(detail?.severity==='degraded')degradedDiagnostics+=1;
    else errorDiagnostics+=1;
    diagnostics.push(safeDiagnostic(detail));
    if(diagnostics.length>cap)diagnostics.splice(0,diagnostics.length-cap);
  }

  function boundedDiagnostic(event){
    pushDiagnostic(event?.detail);
  }

  function captureRuntimeError(event){
    const resourceFailure=Boolean(
      event?.target
      &&event.target!==scope
      &&event?.error==null
    );
    if(resourceFailure){
      resourceErrorCount+=1;
      pushDiagnostic({
        stage:'runtime',
        code:'M26_RUNTIME_RESOURCE_ERROR',
      });
      return;
    }
    runtimeErrorCount+=1;
    pushDiagnostic({
      stage:'runtime',
      code:'M26_RUNTIME_ERROR',
    });
  }

  function captureUnhandledRejection(){
    unhandledRejectionCount+=1;
    pushDiagnostic({
      stage:'runtime',
      code:'M26_UNHANDLED_REJECTION',
    });
  }

  function captureSecurityPolicyViolation(){
    securityPolicyViolationCount+=1;
    pushDiagnostic({
      stage:'security',
      code:'M26_SECURITY_POLICY_VIOLATION',
    });
  }

  function observe(type,callback,options={}){
    if(typeof PerformanceObserverImpl!=='function')return false;
    let observer;
    const observerGeneration=generation;
    try{
      observer=new PerformanceObserverImpl((list)=>{
        if(!started||observerGeneration!==generation)return;
        callback(list?.getEntries?.()||[]);
      });
      observer.observe({type,buffered:!previouslyObserved.has(type),...options});
      previouslyObserved.add(type);
      activeObservers.add(type);
      observers.push(observer);
      return true;
    }catch{
      try{observer?.disconnect?.();}catch{}
      return false;
    }
  }

  function recordLongFrames(entries,type){
    for(const entry of entries){
      const value=finite(entry?.duration);
      if(value===null||value<0)continue;
      longFrameCount+=1;
      longFrameEntryType=type;
      const duration=rounded(value,2);
      longFrameMaxMs=longFrameMaxMs===null
        ?duration
        :Math.max(longFrameMaxMs,duration);
    }
  }

  function start(){
    if(started)return api;
    started=true;
    generation+=1;
    scope?.addEventListener?.('m26:diagnostic',boundedDiagnostic);
    scope?.addEventListener?.('error',captureRuntimeError,true);
    scope?.addEventListener?.('unhandledrejection',captureUnhandledRejection);
    scope?.addEventListener?.(
      'securitypolicyviolation',
      captureSecurityPolicyViolation
    );

    observe('paint',(entries)=>{
      for(const entry of entries){
        if(entry?.name!=='first-contentful-paint')continue;
        const value=finite(entry?.startTime);
        if(value!==null)fcpMs=rounded(value,2);
      }
    });

    observe('largest-contentful-paint',(entries)=>{
      for(const entry of entries){
        const value=finite(entry?.startTime);
        if(value!==null)lcpMs=rounded(value,2);
      }
    });

    observe('layout-shift',(entries)=>{
      for(const entry of entries){
        if(entry?.hadRecentInput===true)continue;
        const value=entry?.value;
        const at=entry?.startTime;
        if(!Number.isFinite(value)||value<0||!Number.isFinite(at)||at<0)continue;
        // PerformanceObserver delivers entries in chronological order. Ignore
        // malformed or stale entries rather than merging unrelated windows.
        if(at<clsLastAt)continue;
        if(clsWindowStart===null||at-clsLastAt>=1000||at-clsWindowStart>=5000){
          clsWindowStart=at;
          clsWindowValue=0;
        }
        clsLastAt=at;
        clsWindowValue+=value;
        cls=Math.max(cls,clsWindowValue);
      }
    });

    observe('event',(entries)=>{
      for(const entry of entries){
        const interactionId=finite(entry?.interactionId);
        if(interactionId===null||interactionId<=0)continue;
        const value=finite(entry?.duration);
        if(value===null||value<0)continue;
        interactionLatencyMaxMs=interactionLatencyMaxMs===null
          ?rounded(value,2)
          :Math.max(interactionLatencyMaxMs,rounded(value,2));
      }
    },{durationThreshold:40});

    const loafObserved=observe(
      'long-animation-frame',
      (entries)=>recordLongFrames(entries,'long-animation-frame')
    );
    if(!loafObserved){
      observe(
        'longtask',
        (entries)=>recordLongFrames(entries,'longtask')
      );
    }

    return api;
  }

  // Same local runtime observer; no storage, transport, identifiers or raw events.
  function recordCoachOperationTiming(operation,elapsedMs){
    if(!started||!coachAckSamples.has(operation)||typeof elapsedMs!=='number'||
       !Number.isFinite(elapsedMs)||elapsedMs<0||elapsedMs>3_600_000)return false;
    const samples=coachAckSamples.get(operation);
    samples.push(Math.round(elapsedMs*100)/100);
    if(samples.length>cap)samples.shift();
    return true;
  }
  function coachAckTimingSnapshot(){
    const operations={};
    for(const [operation,samples] of coachAckSamples){
      const sorted=[...samples].sort((a,b)=>a-b),n=sorted.length;
      const medianMs=n?(n%2?sorted[(n-1)/2]:(sorted[n/2-1]+sorted[n/2])/2):null;
      operations[operation]={samples:n,medianMs:medianMs===null?null:rounded(medianMs,2)};
    }
    return {measurement:'controller-accepted-to-observed-fresh-server-ack',aggregation:'bounded-local-median',storage:'memory-only',
      transport:'none',includesLocalDurability:false,includesVisualReadiness:false,
      maxSamplesPerOperation:cap,operations};
  }
  function snapshot(){
    return deepFreeze({
      schemaVersion:QUALITY_RUNTIME_OBSERVABILITY_SCHEMA_VERSION,
      storage:'memory-only',
      transport:'none',
      measurement:'field-local-session',
      aggregation:'none',
      identityIncluded:false,
      healthDataIncluded:false,
      runtimeErrorDetailsIncluded:false,
      urlIncluded:false,
      stackIncluded:false,
      fieldP75Claimed:false,
      inpClaimed:false,
      metrics:{
        fcpMs,
        lcpMs,
        cls:Math.round(cls*1e6)/1e6,
        interactionLatencyMaxMs,
        interactionLatencyLabel:'candidate-not-inp',
        longFrameCount,
        longFrameMaxMs,
        longFrameEntryType,
        runtimeErrorCount,
        resourceErrorCount,
        unhandledRejectionCount,
        securityPolicyViolationCount,
      },
      health:{
        active:started&&typeof scope?.addEventListener==='function',
        errorDiagnostics,
        degradedDiagnostics,
        observerTypes:[...activeObservers],
      },
      diagnostics:[...diagnostics],
      coachAckTiming:coachAckTimingSnapshot(),
    });
  }

  function destroy(){
    if(started){
      scope?.removeEventListener?.('m26:diagnostic',boundedDiagnostic);
      scope?.removeEventListener?.('error',captureRuntimeError,true);
      scope?.removeEventListener?.(
        'unhandledrejection',
        captureUnhandledRejection
      );
      scope?.removeEventListener?.(
        'securitypolicyviolation',
        captureSecurityPolicyViolation
      );
      started=false;
      generation+=1;
      activeObservers.clear();
      for(const samples of coachAckSamples.values())samples.length=0;
    }
    for(const observer of observers.splice(0)){
      try{observer?.disconnect?.();}catch{}
    }
  }

  const api=Object.freeze({start,snapshot,destroy,recordCoachOperationTiming});
  return api;
}

export function installQualityRuntimeObservability(options={}){
  return createQualityRuntimeObservability(options).start();
}

// Local observations only: never infer server availability or export raw details.
export function readLocalSystemHealth(scope=globalThis){
  let connection='unknown';
  try{
    if(scope?.navigator?.onLine===false)connection='offline';
    else if(scope?.navigator?.onLine===true)connection='online';
  }catch{}
  const unavailable=()=>Object.freeze({scope:'local-device',state:'unavailable',connection,errors:null,degraded:null});
  try{
    const snapshot=scope?.__IBERFIT_M26_QUALITY_OBSERVABILITY__?.snapshot?.();
    if(snapshot?.schemaVersion!==QUALITY_RUNTIME_OBSERVABILITY_SCHEMA_VERSION||snapshot.health?.active!==true)return unavailable();
    const {errorDiagnostics:errors,degradedDiagnostics:degraded}=snapshot.health;
    if(!Number.isSafeInteger(errors)||errors<0||!Number.isSafeInteger(degraded)||degraded<0)return unavailable();
    return Object.freeze({scope:'local-device',state:errors>0?'attention':degraded>0?'degraded':'no-observed-incidents',connection,errors,degraded});
  }catch{return unavailable();}
}
