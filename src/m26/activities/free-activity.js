// CONNECTED & LIVE 360: independent, client-owned activity capture domain.
// No planned-session mutations, network, browser storage, sensor permissions or
// synthetic measurements. All samples must be correlated by the trusted adapter.
export const FREE_ACTIVITY_SPORTS=Object.freeze(['strength','running','walking','cycling','swimming','hiit','mobility','other']);
const SOURCES=new Set(['wear_os_health_services','apple_health','ble_direct']);
// Existing v1 checkpoints have a single source; newer checkpoints preserve
// counts by source so a failover never masquerades as one sensor's history.
function sourceCounts(value){
  if(value.hrSourceCounts===undefined){
    if(value.hrCount===0)return {};
    if(!SOURCES.has(value.hrSource))fail('CHECKPOINT_INVALID');
    return {[value.hrSource]:value.hrCount};
  }
  const input=value.hrSourceCounts;
  if(!input||typeof input!=='object'||Array.isArray(input))fail('CHECKPOINT_INVALID');
  const entries=Object.entries(input);
  if(entries.some(([key,count])=>!SOURCES.has(key)||!Number.isSafeInteger(count)||count<=0)||
    entries.reduce((total,[,count])=>total+count,0)!==value.hrCount||
    (entries.length===0?null:entries.length===1?entries[0][0]:'mixed')!==value.hrSource)fail('CHECKPOINT_INVALID');
  return Object.fromEntries(entries.sort(([a],[b])=>a.localeCompare(b)));
}
const GPS_SPEED=Object.freeze({running:12,walking:4,cycling:35}); // m/s, outlier filter, not a performance target.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const MAX_ACTIVE_MS=24*60*60*1000;
const MAX_SETS=500;
const MAX_HR_SAMPLES=200000;
const MAX_DISTANCE=3_100_000;
const HR_FRESH_MS=15000;
const fail=code=>{throw Error('M26_FREE_ACTIVITY_'+code);};
const number=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const validTime=x=>Number.isSafeInteger(x)&&x>=0;
const scopeOf=x=>{
  if(x?.role!=='client'||!UUID.test(x?.ownerId||'')||!UUID.test(x?.clientId||''))fail('OWNER_REQUIRED');
  return Object.freeze({role:'client',ownerId:x.ownerId,clientId:x.clientId});
};
const sameOwner=(a,b)=>b?.role==='client'&&a.ownerId===b.ownerId&&a.clientId===b.clientId;
const setValid=({exerciseId,reps,loadKg=null,rpe=null,rir=null}={})=>
  typeof exerciseId==='string'&&/^[a-zA-Z0-9._:-]{1,120}$/u.test(exerciseId)&&Number.isInteger(reps)&&reps>=1&&reps<=200&&
  (loadKg===null||number(loadKg,0,1000))&&(rpe===null||number(rpe,0,10))&&(rir===null||(Number.isInteger(rir)&&rir>=0&&rir<=20));
// A checkpoint contains aggregate measurements only, never route coordinates,
// sensor addresses, raw samples or a reusable authentication credential.
export function validateFreeActivityCheckpoint(value,identity){
  const owner=scopeOf(identity);
  if(!value||value.schema!=='iberfit.free-activity.checkpoint.v1'||!sameOwner(owner,value)||
    !UUID.test(value.id||'')||!FREE_ACTIVITY_SPORTS.includes(value.sport)||
    !['active','paused','finished'].includes(value.phase)||typeof value.trackLocation!=='boolean'||
    (value.trackLocation&&!Object.hasOwn(GPS_SPEED,value.sport))||
    !validTime(value.startedAt)||!validTime(value.capturedAt)||value.capturedAt<value.startedAt||
    !number(value.activeMs,0,MAX_ACTIVE_MS)||
    (value.phase==='finished'?(!validTime(value.endedAt)||value.endedAt<value.startedAt||value.endedAt>value.capturedAt):value.endedAt!==null)||
    !number(value.distance,0,MAX_DISTANCE)||!Number.isSafeInteger(value.gpsSegments)||value.gpsSegments<0||
    (!value.trackLocation&&(value.distance!==0||value.gpsSegments!==0||value.gpsClosureIncomplete===true))||
    (value.gpsClosureIncomplete!==undefined&&typeof value.gpsClosureIncomplete!=='boolean')||
    ((value.distance===0)!==(value.gpsSegments===0))||
    !Number.isInteger(value.hrCount)||value.hrCount<0||value.hrCount>MAX_HR_SAMPLES||
    !Number.isSafeInteger(value.hrSum)||
    (value.hrCount===0?(value.hrSum!==0||value.hrMin!==null||value.hrMax!==null||value.hrSource!==null):
      ((!SOURCES.has(value.hrSource)&&value.hrSource!=='mixed')||!Number.isInteger(value.hrMin)||!Number.isInteger(value.hrMax)||
       !number(value.hrMin,25,240)||!number(value.hrMax,value.hrMin,240)||
       !number(value.hrSum,value.hrCount*value.hrMin,value.hrCount*value.hrMax)))||
    !Array.isArray(value.sets)||value.sets.length>MAX_SETS||
    (value.sport!=='strength'&&value.sets.length>0)||value.sets.some(s=>!s||!setValid(s)))fail('CHECKPOINT_INVALID');
  // Explicit whitelist: even a malformed producer cannot persist raw telemetry.
  return Object.freeze({schema:value.schema,...owner,id:value.id,sport:value.sport,phase:value.phase,
    trackLocation:value.trackLocation,startedAt:value.startedAt,capturedAt:value.capturedAt,endedAt:value.endedAt,
    activeMs:value.activeMs,distance:value.distance,gpsSegments:value.gpsSegments,gpsClosureIncomplete:value.gpsClosureIncomplete===true,hrCount:value.hrCount,
    hrSum:value.hrSum,hrMin:value.hrMin,hrMax:value.hrMax,hrSource:value.hrSource,hrSourceCounts:Object.freeze(sourceCounts(value)),
    sets:Object.freeze(value.sets.map(({exerciseId,reps,loadKg=null,rpe=null,rir=null})=>Object.freeze({exerciseId,reps,loadKg,rpe,rir})))});
}
const radians=x=>x*Math.PI/180;
function distanceMeters(a,b){
  const h=Math.sin(radians(b.lat-a.lat)/2)**2+Math.cos(radians(a.lat))*Math.cos(radians(b.lat))*Math.sin(radians(b.lon-a.lon)/2)**2;
  return 6371008.8*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
/**
 * One in-memory capture lease. Monotonic clock is injected (performance.now in
 * the eventual host), wall clock is for start/end dates only. No raw route or
 * biometric history is silently persisted. A separate authenticated durable
 * repository must acknowledge a summary before a UI calls it saved.
 */
export function createFreeActivity({id,sport,identity,getIdentity,clock,wallClock,trackLocation=false,recovery=null}={}){
  const owner=scopeOf(identity);
  if(!UUID.test(id||'')||!FREE_ACTIVITY_SPORTS.includes(sport)||typeof getIdentity!=='function'||typeof clock!=='function'||typeof wallClock!=='function')fail('CONFIG_INVALID');
  if(typeof trackLocation!=='boolean'||(trackLocation&&!Object.hasOwn(GPS_SPEED,sport)))fail('LOCATION_NOT_SUPPORTED');
  let phase='ready',startedAt=null,endedAt=null,activeSince=null,accumulated=0,lastClock=-1;
  let anchor=null,lastGpsAt=-1,lastHrAt=-1,pulse=null,hrSum=0,hrCount=0,hrMin=null,hrMax=null,hrSource=null,liveHrSource=null,hrSourceCounts={},distance=0,gpsSegments=0;
  // Native summaries are cumulative per capture segment. Never combine them
  // with browser fixes in that segment, even after a failed native start.
  let locationSource=null,nativeSegment=null,closingAt=null,gpsClosureIncomplete=false;
  const sets=[];
  if(recovery!==null){
    const saved=validateFreeActivityCheckpoint(recovery,owner);
    if(saved.id!==id||saved.sport!==sport||saved.trackLocation!==trackLocation)fail('CHECKPOINT_SCOPE');
    // No elapsed time or signal is invented during process death. A restored
    // active capture requires explicit resume, with a fresh monotonic clock.
    phase=saved.phase==='finished'?'finished':'paused';startedAt=saved.startedAt;endedAt=saved.endedAt;
    accumulated=saved.activeMs;distance=saved.distance;gpsSegments=saved.gpsSegments;
    gpsClosureIncomplete=saved.gpsClosureIncomplete||(saved.trackLocation&&saved.phase==='active');
    hrCount=saved.hrCount;hrSum=saved.hrSum;hrMin=saved.hrMin;hrMax=saved.hrMax;hrSource=saved.hrSource;hrSourceCounts={...saved.hrSourceCounts};
    sets.push(...saved.sets);
  }
  const owned=()=>{if(!sameOwner(owner,getIdentity())){retire();fail('OWNER_CHANGED');}};
  function retire(){locationSource=null;nativeSegment=null;closingAt=null;gpsClosureIncomplete=false;phase='retired';anchor=null;pulse=null;hrCount=0;hrSum=0;hrMin=null;hrMax=null;hrSource=null;liveHrSource=null;hrSourceCounts={};distance=0;gpsSegments=0;sets.length=0;startedAt=null;endedAt=null;accumulated=0;activeSince=null;}
  const currentTime=()=>{
    owned();if(phase==='retired')fail('RETIRED');
    const t=clock();if(!number(t,0,Number.MAX_SAFE_INTEGER)||t<lastClock)fail('CLOCK_INVALID');
    lastClock=t;return t;
  };
  const wall=()=>{const t=wallClock();if(!validTime(t)||t>8640000000000000)fail('WALL_CLOCK_INVALID');return t;};
  const elapsed=t=>accumulated+(activeSince===null?0:(closingAt??t)-activeSince);
  const runningTime=t=>Math.min(MAX_ACTIVE_MS,elapsed(t));
  const stopSegment=t=>{accumulated=runningTime(t);activeSince=null;anchor=null;pulse=null;liveHrSource=null;locationSource=null;nativeSegment=null;closingAt=null;};
  function start(){const t=currentTime();if(phase!=='ready')fail('TRANSITION_INVALID');startedAt=wall();activeSince=t;phase='active';return snapshotAt(t);}
  function pause(){const t=currentTime();if(phase!=='active')fail('TRANSITION_INVALID');stopSegment(t);phase='paused';return snapshotAt(t);}
  function resume(){const t=currentTime();if(phase!=='paused')fail('TRANSITION_INVALID');if(accumulated>=MAX_ACTIVE_MS)fail('DURATION_LIMIT');activeSince=t;phase='active';return snapshotAt(t);}
  function finish(){const t=currentTime();if(!['active','paused'].includes(phase))fail('TRANSITION_INVALID');const end=wall();if(end<startedAt)fail('WALL_CLOCK_INVALID');stopSegment(t);endedAt=end;phase='finished';return snapshotAt(t);}
  // A sensor callback has the current capture ID and owner. Historical or
  // uncorrelated data is never interpreted as live telemetry.
  const sampleAllowed=(s,t)=>phase==='active'&&closingAt===null&&elapsed(t)<MAX_ACTIVE_MS&&s?.activityId===id&&sameOwner(owner,s)&&number(s.at,activeSince,t);
  function heartRate(sample){
    const t=currentTime();if(hrCount>=MAX_HR_SAMPLES||!sampleAllowed(sample,t)||!SOURCES.has(sample.provider)||!number(sample.bpm,25,240)||sample.at<=lastHrAt||t-sample.at>HR_FRESH_MS||!['alta','media'].includes(sample.quality))return false;
    // Keep an exclusive live source while fresh. A trusted alternate may
    // replace it only after the previous signal expires or a new segment starts.
    if(liveHrSource!==null&&sample.provider!==liveHrSource&&sample.at-lastHrAt<=HR_FRESH_MS)return false;
    liveHrSource=sample.provider;hrSourceCounts[sample.provider]=(hrSourceCounts[sample.provider]||0)+1;
    hrSource=Object.keys(hrSourceCounts).length===1?sample.provider:'mixed';lastHrAt=sample.at;const bpm=Math.round(sample.bpm);pulse={bpm,at:sample.at};hrCount++;hrSum+=bpm;hrMin=hrMin===null?bpm:Math.min(hrMin,bpm);hrMax=hrMax===null?bpm:Math.max(hrMax,bpm);return true;
  }
  function location(sample){
    const t=currentTime();if(locationSource==='native'||!trackLocation||!sampleAllowed(sample,t)||sample.at<=lastGpsAt||t-sample.at>15000||!number(sample.lat,-90,90)||!number(sample.lon,-180,180)||!number(sample.accuracy,0,40))return false;
    locationSource='browser';lastGpsAt=sample.at;
    const point={lat:sample.lat,lon:sample.lon,accuracy:sample.accuracy,at:sample.at};
    if(anchor===null||point.at-anchor.at>30000){anchor=point;return true;} // no interpolation over lost GPS or pauses.
    const delta=distanceMeters(anchor,point);const seconds=(point.at-anchor.at)/1000;
    if(delta>GPS_SPEED[sport]*seconds+Math.max(anchor.accuracy,point.accuracy))return false;
    if(delta<Math.max(3,anchor.accuracy,point.accuracy))return false; // suppress stationary jitter.
    if(distance+delta>MAX_DISTANCE)return false;
    distance+=delta;gpsSegments++;anchor=point;return true;
  }
  function beginNativeLocation(segmentId){
    const t=currentTime();if(!trackLocation||phase!=='active'||elapsed(t)>=MAX_ACTIVE_MS||locationSource!==null||!UUID.test(segmentId||''))return false;
    locationSource='native';nativeSegment={id:segmentId,meters:0,movements:0,elapsedMs:-1,closed:false};return true;
  }
  function beginNativeLocationClose(segmentId){
    const t=currentTime();if(phase!=='active'||nativeSegment?.id!==segmentId||closingAt!==null)return false;
    closingAt=t;pulse=null;return true;
  }
  function nativeLocationSummary(sample,{final=false}={}){
    const t=currentTime(),n=nativeSegment;
    if(!n||n.closed||locationSource!=='native'||!trackLocation||phase!=='active'||(closingAt!==null)!==final||(final?elapsed(t)>MAX_ACTIVE_MS:elapsed(t)>=MAX_ACTIVE_MS)||
      !sameOwner(owner,sample)||sample.activityId!==id||sample.segmentId!==n.id||
      !validTime(sample.elapsedMs)||sample.elapsedMs<n.elapsedMs||sample.elapsedMs>(closingAt??t)-activeSince+1000||
      !number(sample.meters,n.meters,MAX_DISTANCE)||!Number.isSafeInteger(sample.movements)||sample.movements<n.movements||
      sample.movements>Math.ceil(sample.elapsedMs/1000)+1||
      (sample.meters===0)!==(sample.movements===0))return false;
    if(sample.elapsedMs===n.elapsedMs){if(!final||sample.meters!==n.meters||sample.movements!==n.movements)return false;n.closed=true;return true;}
    const delta=sample.meters-n.meters, moves=sample.movements-n.movements;
    if((delta===0)!==(moves===0)||distance+delta>MAX_DISTANCE||
      sample.meters>GPS_SPEED[sport]*sample.elapsedMs/1000||
      !Number.isSafeInteger(gpsSegments+moves))return false;
    distance+=delta;gpsSegments+=moves;n.meters=sample.meters;n.movements=sample.movements;n.elapsedMs=sample.elapsedMs;n.closed=final;
    return true;
  }
  function markLocationIncomplete(){currentTime();if(!trackLocation||!['active','paused'].includes(phase))return false;gpsClosureIncomplete=true;return true;}
  function addStrengthSet({exerciseId,reps,loadKg=null,rpe=null,rir=null}={}){
    const t=currentTime();if(phase!=='active'||closingAt!==null||elapsed(t)>=MAX_ACTIVE_MS||sport!=='strength')fail('SET_UNAVAILABLE');
    if(sets.length>=MAX_SETS||!setValid({exerciseId,reps,loadKg,rpe,rir}))fail('SET_INVALID');
    sets.push(Object.freeze({exerciseId,reps,loadKg,rpe,rir}));return sets.length;
  }
  function snapshotAt(t){
    return Object.freeze({id,sport,origin:'self-recorded',status:phase,startedAt,endedAt,activeMs:runningTime(t),durationLimitReached:elapsed(t)>=MAX_ACTIVE_MS,
      distanceMeters:gpsSegments?Math.round(distance):null,gpsClosureIncomplete,
      heartRateBpm:phase==='active'&&pulse&&t-pulse.at<=HR_FRESH_MS?pulse.bpm:null,
      heartRateAverage:hrCount?Math.round(hrSum/hrCount):null,heartRateMin:hrMin,heartRateMax:hrMax,heartRateSamples:hrCount,heartRateSource:hrSource,heartRateSourceCounts:Object.freeze({...hrSourceCounts}),
      heartRateLiveSource:phase==='active'&&pulse&&t-pulse.at<=HR_FRESH_MS?liveHrSource:null,
      sets:Object.freeze([...sets]),persistence:'not-saved'});
  }
  function checkpoint(){const t=currentTime();if(!['active','paused','finished'].includes(phase))fail('CHECKPOINT_UNAVAILABLE');
    return validateFreeActivityCheckpoint({schema:'iberfit.free-activity.checkpoint.v1',...owner,id,sport,phase,trackLocation,
      startedAt,endedAt,capturedAt:wall(),activeMs:runningTime(t),distance,gpsSegments,gpsClosureIncomplete:gpsClosureIncomplete||closingAt!==null,hrCount,hrSum,hrMin,hrMax,hrSource,hrSourceCounts,sets},owner);
  }
  return Object.freeze({start,pause,resume,finish,heartRate,location,beginNativeLocation,beginNativeLocationClose,nativeLocationSummary,markLocationIncomplete,addStrengthSet,checkpoint,snapshot:()=>snapshotAt(currentTime()),retire});
}
