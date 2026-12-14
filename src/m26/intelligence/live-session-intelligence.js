import {executionResultForStep,skippedSetForStep} from '../workflows/session-execution.js';
import {observedSet} from '../domain/evidence-signal.js';

export const LIVE_SESSION_INTELLIGENCE_SCHEMA_VERSION=
  'iberfit.live-session-intelligence.v1';

export const LIVE_SESSION_RECOVERY_WINDOW_MS=60*1000;
export const LIVE_SESSION_TIMELINE_MAX_POINTS=72;
export const LIVE_SESSION_CURRENT_READING_MAX_AGE_MS=30*1000;

const CANONICAL_SCHEMA='iberfit.telemetry.v1';
const NON_INTERPRETABLE_CODES=new Set([
  'acquiring',
  'poor_contact',
  'stale',
  'out_of_range',
  'disconnected',
  'unsupported',
]);

function finite(value){
  const number=Number(value);
  return Number.isFinite(number)?number:null;
}
function round1(value){
  const number=finite(value);
  return number===null?null:Math.round(number*10)/10;
}
function safeTime(value){
  const time=value?new Date(value).getTime():NaN;
  return Number.isFinite(time)?time:null;
}
function deepFreeze(value){
  if(!value||typeof value!=='object'||Object.isFrozen(value))return value;
  for(const child of Object.values(value))deepFreeze(child);
  return Object.freeze(value);
}
function validHeartRate(value){
  // Null, blanks and zero are not heart-rate measurements. Preserve raw events;
  // only valid positive readings can contribute to derived observations.
  if(value===null||value===undefined||typeof value==='boolean'||(typeof value==='string'&&!value.trim()))return null;
  const number=Number(value);
  return Number.isFinite(number)&&number>0?number:null;
}
function roundedHeartRate(value){
  const number=validHeartRate(value);
  return number===null?null:Math.round(number*10)/10;
}
function recentLiveReading(live,overall,rawEvents,nowMs){
  // Keep historical aggregates intact, but never revive a prior valid sample
  // after the sensor supplied a newer rejected/disconnected observation.
  const latestRaw=rawEvents.at(-1)||null;
  const rawAt=safeTime(latestRaw?.recordedAt||latestRaw?.receivedAt);
  const validAt=safeTime(overall.latestAt);
  const directAt=safeTime(live?.latestAt);
  const directBpm=roundedHeartRate(live?.heartRateBpm);
  const directNewest=directAt!==null&&(validAt===null||directAt>validAt)&&
    (rawAt===null||directAt>rawAt);
  const lastBpm=directNewest?directBpm:(overall.latestBpm??directBpm);
  const sourceAt=directNewest?directAt:(validAt??directAt);
  const latestRawInvalid=rawAt!==null&&
    (validAt===null||rawAt>validAt)&&
    (directAt===null||rawAt>=directAt)&&
    !isInterpretableEvent(latestRaw);
  const ageMs=sourceAt===null?null:nowMs-sourceAt;
  const connected=String(live?.status||'').trim().toLowerCase()==='connected';
  const fresh=connected&&!latestRawInvalid&&lastBpm!==null&&ageMs!==null&&
    ageMs>=-5000&&ageMs<=LIVE_SESSION_CURRENT_READING_MAX_AGE_MS;
  return deepFreeze({
    currentBpm:fresh?lastBpm:null,
    lastBpm,
    lastAt:sourceAt===null?null:new Date(sourceAt).toISOString(),
    ageSeconds:ageMs!==null&&ageMs>=0?Math.floor(ageMs/1000):null,
    state:fresh?'current':!connected?'not-connected':latestRawInvalid?'signal-invalid':
      lastBpm===null?'no-reading':ageMs===null?'undated':'stale',
  });
}
function eventHeartRate(event){
  return validHeartRate(event?.raw?.heartRateBpm);
}
function isRawHeartRateEvent(event){
  return Boolean(
    event&&event.schemaVersion===CANONICAL_SCHEMA&&
    event.eventType==='heart_rate_sample'&&
    safeTime(event.recordedAt||event.receivedAt)!==null
  );
}
function isCanonicalHeartRateEvent(event){
  return isRawHeartRateEvent(event)&&eventHeartRate(event)!==null;
}
function isInterpretableEvent(event){
  if(!isCanonicalHeartRateEvent(event))return false;
  const code=String(event?.quality?.code||'').trim().toLowerCase();
  return !NON_INTERPRETABLE_CODES.has(code);
}
function sortedEvents(execution){
  const events=Array.isArray(execution?.liveTelemetry?.timeline?.events)
    ?execution.liveTelemetry.timeline.events
    :[];
  return [...events]
    .filter(isRawHeartRateEvent)
    .sort((a,b)=>
      safeTime(a.recordedAt||a.receivedAt)-
      safeTime(b.recordedAt||b.receivedAt)
    );
}
function stats(events=[]){
  const values=events
    .map(eventHeartRate)
    .filter((value)=>value!==null);
  if(!values.length){
    return deepFreeze({
      sampleCount:0,
      averageBpm:null,
      minBpm:null,
      maxBpm:null,
      firstBpm:null,
      latestBpm:null,
      firstAt:null,
      latestAt:null,
    });
  }
  const sum=values.reduce((total,value)=>total+value,0);
  return deepFreeze({
    sampleCount:values.length,
    averageBpm:round1(sum/values.length),
    minBpm:Math.min(...values),
    maxBpm:Math.max(...values),
    firstBpm:values[0],
    latestBpm:values.at(-1),
    firstAt:events[0]?.recordedAt||events[0]?.receivedAt||null,
    latestAt:events.at(-1)?.recordedAt||events.at(-1)?.receivedAt||null,
  });
}
function observedSetNumber(value){
  if(value===null||value===undefined||typeof value==='boolean'||(typeof value==='string'&&!value.trim()))return null;
  const number=Number(value);
  return Number.isSafeInteger(number)&&number>=1?number:null;
}
function boundedPoints(events,maxPoints){
  const safeMax=Math.max(
    2,
    Math.min(
      240,
      Number.isInteger(Number(maxPoints))
        ?Number(maxPoints)
        :LIVE_SESSION_TIMELINE_MAX_POINTS
    )
  );
  if(!events.length)return [];
  const selected=[];
  if(events.length<=safeMax){
    selected.push(...events);
  }else{
    const used=new Set();
    for(let index=0;index<safeMax;index+=1){
      const sourceIndex=Math.round(
        index*(events.length-1)/(safeMax-1)
      );
      if(used.has(sourceIndex))continue;
      used.add(sourceIndex);
      selected.push(events[sourceIndex]);
    }
  }
  return selected.map((event)=>deepFreeze({
    at:event.recordedAt||event.receivedAt,
    bpm:round1(eventHeartRate(event)),
    phase:event?.context?.phase||null,
    blockId:event?.context?.blockId||null,
    exerciseId:event?.context?.exerciseId||null,
    setNumber:observedSetNumber(event?.context?.setNumber),
    qualityGrade:event?.quality?.grade||'limitada',
    qualityCode:event?.quality?.code||null,
    interpretable:isInterpretableEvent(event),
  }));
}
function groupedWorkResponses(events){
  const groups=new Map();
  for(const event of events){
    if(event?.context?.phase!=='work')continue;
    const blockId=event?.context?.blockId||null;
    const exerciseId=event?.context?.exerciseId||null;
    const key=`${blockId||''}|${exerciseId||''}`;
    if(!groups.has(key)){
      groups.set(key,{blockId,exerciseId,events:[]});
    }
    groups.get(key).events.push(event);
  }
  return [...groups.values()]
    .map((group)=>{
      const summary=stats(group.events);
      return deepFreeze({
        blockId:group.blockId,
        exerciseId:group.exerciseId,
        ...summary,
      });
    })
    .sort((a,b)=>
      (safeTime(a.latestAt)||0)-(safeTime(b.latestAt)||0)
    );
}
function restSegments(events,recoveryWindowMs){
  const segments=[];
  let current=null;
  for(const event of events){
    // Even a rejected sample can establish a phase boundary; it cannot
    // contribute a measured value. Never join two separate rest periods.
    if(event?.context?.phase!=='rest'){current=null;continue;}
    const at=safeTime(event.recordedAt||event.receivedAt);
    const blockId=event?.context?.blockId||null;
    const exerciseId=event?.context?.exerciseId||null;
    const setNumber=observedSetNumber(event?.context?.setNumber);
    const key=JSON.stringify([blockId,exerciseId,setNumber]);
    if(!isInterpretableEvent(event)){
      if(current?.key!==key)current=null;
      continue;
    }
    const gap=current&&at!==null
      ?at-current.lastAt
      :null;
    if(
      !current||
      current.key!==key||
      gap===null||
      gap>recoveryWindowMs+30000
    ){
      current={
        key,
        blockId,
        exerciseId,
        setNumber,
        events:[],
        lastAt:at,
      };
      segments.push(current);
    }
    current.events.push(event);
    current.lastAt=at;
  }
  return segments;
}
function recoverySummaries(events,recoveryWindowMs){
  return restSegments(events,recoveryWindowMs)
    .map((segment)=>{
      const first=segment.events[0];
      const startAt=safeTime(first?.recordedAt||first?.receivedAt);
      const within=segment.events.filter((event)=>{
        const at=safeTime(event.recordedAt||event.receivedAt);
        return at!==null&&startAt!==null&&at<=startAt+recoveryWindowMs;
      });
      const latest=within.at(-1)||first;
      const latestAt=safeTime(latest?.recordedAt||latest?.receivedAt);
      const startBpm=eventHeartRate(first);
      const latestBpm=eventHeartRate(latest);
      const elapsedSeconds=
        startAt!==null&&latestAt!==null
          ?Math.max(0,Math.round((latestAt-startAt)/1000))
          :0;
      const available=within.length>=2&&elapsedSeconds>0;
      const dropBpm=available
        ?round1(startBpm-latestBpm)
        :null;
      const changeBpm=available
        ?round1(latestBpm-startBpm)
        :null;
      return deepFreeze({
        available,
        blockId:segment.blockId,
        exerciseId:segment.exerciseId,
        setNumber:segment.setNumber,
        startAt:first?.recordedAt||first?.receivedAt||null,
        latestAt:latest?.recordedAt||latest?.receivedAt||null,
        startBpm:round1(startBpm),
        latestBpm:round1(latestBpm),
        elapsedSeconds,
        sampleCount:within.length,
        dropBpm,
        changeBpm,
        direction:
          !available||changeBpm===0
            ?'flat'
            :changeBpm<0
              ?'down'
              :'up',
        method:'first_rest_sample_minus_latest_within_60s',
      });
    })
    .sort((a,b)=>
      (safeTime(a.latestAt)||0)-(safeTime(b.latestAt)||0)
    );
}
function observedEffort(value,min,max){
  // Historical/imported results can lack an observed RPE/RIR. An empty value
  // must not silently become a fictitious zero in the Coach's live summary.
  if(value===null||value===undefined||typeof value==='boolean'||
     (typeof value==='string'&&!value.trim()))return null;
  const number=Number(value);
  return Number.isFinite(number)&&number>=min&&number<=max?number:null;
}
function setCorrelations(execution,events){
  // Index once: a long guided session may contain many recorded sets.
  // Avoid rescanning the entire heart-rate timeline for every result.
  const eventGroups=new Map();
  for(const event of events){
    if(event?.context?.phase!=='work'||!event?.context?.exerciseId)continue;
    const setNumber=observedSetNumber(event?.context?.setNumber);
    if(!Number.isInteger(setNumber)||setNumber<1)continue;
    const key=JSON.stringify([event.context.exerciseId,setNumber]);
    if(!eventGroups.has(key))eventGroups.set(key,[]);
    eventGroups.get(key).push(event);
  }
  const queue=Array.isArray(execution?.queue)?execution.queue:[];
  const stored=execution?.results&&typeof execution.results==='object'&&!Array.isArray(execution.results)
    ?Object.values(execution.results)
    :[];
  const rows=stored.flatMap((result)=>{
    const setNumber=observedSetNumber(result?.setNumber);
    if(!observedSet(result)||!result?.exerciseId||!Number.isInteger(setNumber)||setNumber<1||setNumber>100)return [];
    // Resolve legacy and scoped entries using the execution engine's own
    // lookup rules: two blocks can prescribe the same exercise and set number.
    const compatible=queue.filter((item)=>
      item?.exerciseId===result.exerciseId&&Number(item.sets)>=setNumber
    );
    const linked=compatible.filter((item)=>
      executionResultForStep(execution,{...item,setNumber},setNumber)===result
    );
    if(queue.length&&linked.length!==1)return []; // unassigned/ambiguous rows
    const blockId=linked[0]?.blockId||result.blockId||null;
    if(skippedSetForStep(execution,{exerciseId:result.exerciseId,blockId,setNumber},setNumber))return [];
    return [{result,setNumber,blockId,occurrences:compatible.length}];
  }).sort((a,b)=>
    (safeTime(a.result.completedAt)||0)-(safeTime(b.result.completedAt)||0)
  );
  return rows.map(({result,setNumber,blockId,occurrences})=>{
    const candidates=eventGroups.get(JSON.stringify([result.exerciseId,setNumber]))||[];
    const observedBlocks=new Set(candidates.map((event)=>event?.context?.blockId||null));
    // A missing legacy block is safe only when all candidate events refer to
    // a single block and the execution does not repeat that exercise/series.
    const matching=blockId
      ?candidates.filter((event)=>
        event?.context?.blockId===blockId||
        (!event?.context?.blockId&&occurrences===1&&observedBlocks.size===1)
      )
      :occurrences>1||observedBlocks.size>1
        ?[]
        :candidates;
    return deepFreeze({
      blockId,
      exerciseId:result.exerciseId,
      setNumber,
      completedAt:result.completedAt||null,
      rpe:observedEffort(result.rpe,1,10),
      rir:observedEffort(result.rir,0,10),
      heartRate:stats(matching),
      joinMethod:blockId?'blockId+exerciseId+setNumber':'exerciseId+setNumber',
    });
  });
}
function qualitySummary(events){
  const counts={alta:0,media:0,limitada:0};
  let excludedFromDerived=0;
  for(const event of events){
    const grade=String(event?.quality?.grade||'limitada');
    counts[grade]=(counts[grade]||0)+1;
    if(!isInterpretableEvent(event))excludedFromDerived+=1;
  }
  return deepFreeze({
    totalEvents:events.length,
    alta:Number(counts.alta||0),
    media:Number(counts.media||0),
    limitada:Number(counts.limitada||0),
    excludedFromDerived,
    latestGrade:events.at(-1)?.quality?.grade||null,
    latestCode:events.at(-1)?.quality?.code||null,
  });
}

export function deriveLiveSessionIntelligence(
  execution,
  {
    maxTimelinePoints=LIVE_SESSION_TIMELINE_MAX_POINTS,
    recoveryWindowMs=LIVE_SESSION_RECOVERY_WINDOW_MS,
    nowMs=Date.now(),
  }={}
){
  const rawEvents=sortedEvents(execution);
  const interpretable=rawEvents.filter(isInterpretableEvent);
  const overall=stats(interpretable);
  const responses=groupedWorkResponses(interpretable);
  const recoveries=recoverySummaries(
    rawEvents,
    Math.max(
      5000,
      Math.min(
        5*60*1000,
        Number(recoveryWindowMs)||LIVE_SESSION_RECOVERY_WINDOW_MS
      )
    )
  );
  const correlations=setCorrelations(execution,interpretable);
  const latest=interpretable.at(-1)||null;
  const live=execution?.liveTelemetry||{};
  const clock=Number.isFinite(Number(nowMs))?Number(nowMs):Date.now();
  const liveReading=recentLiveReading(live,overall,rawEvents,clock);

  return deepFreeze({
    schemaVersion:LIVE_SESSION_INTELLIGENCE_SCHEMA_VERSION,
    liveReading,
    available:Boolean(interpretable.length||validHeartRate(live.heartRateBpm)!==null||validHeartRate(live.averageHeartRateBpm)!==null),
    rawEventCount:rawEvents.length,
    interpretableEventCount:interpretable.length,
    currentHeartRateBpm:
      overall.latestBpm??
      roundedHeartRate(live.heartRateBpm),
    averageHeartRateBpm:
      overall.averageBpm??
      roundedHeartRate(live.averageHeartRateBpm),
    maxHeartRateBpm:
      overall.maxBpm??
      roundedHeartRate(live.maxHeartRateBpm),
    minHeartRateBpm:
      overall.minBpm??
      roundedHeartRate(live.minHeartRateBpm),
    latestAt:
      overall.latestAt||
      live.latestAt||
      null,
    source:deepFreeze({
      provider:
        latest?.source?.provider||
        live.provider||
        null,
      providerLabel:live.providerLabel||null,
      deviceType:latest?.source?.deviceType||null,
      transport:latest?.source?.transport||null,
    }),
    quality:qualitySummary(rawEvents),
    timeline:deepFreeze({
      points:boundedPoints(interpretable,maxTimelinePoints),
      rawEventCount:rawEvents.length,
      interpretableEventCount:interpretable.length,
    }),
    responseByBlockExercise:responses,
    latestResponse:responses.at(-1)||null,
    recoveryDuringRest:recoveries,
    latestRecovery:recoveries.at(-1)||null,
    setCorrelations:correlations,
    latestSetCorrelation:correlations.at(-1)||null,
    methodology:deepFreeze({
      heartRate:
        'media, mínimo y máximo sobre eventos canónicos interpretables retenidos en el timeline local',
      qualityFilter:
        'acquiring, poor_contact, stale, out_of_range, disconnected y unsupported se conservan en raw pero se excluyen de métricas derivadas',
      recovery:
        'primer valor del descanso menos el último valor disponible dentro de los primeros 60 segundos; sin clasificación clínica',
      rpeRirCorrelation:
        'unión por bloque, ejercicio y serie; no se atribuyen muestras cuando el origen es ambiguo',
    }),
    decisionPolicy:deepFreeze({
      automaticPrescriptionChanges:false,
      clinicalClassification:false,
      coachDecisionRequired:true,
      rule:'dato → contexto → entrenador decide',
    }),
  });
}

export const __liveSessionIntelligenceInternals=deepFreeze({
  isCanonicalHeartRateEvent,
  isInterpretableEvent,
  stats,
  boundedPoints,
  groupedWorkResponses,
  recoverySummaries,
  setCorrelations,
});