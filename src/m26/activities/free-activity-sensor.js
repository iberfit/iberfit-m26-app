// Adapter for the already existing native telemetry protocol. No synthetic
// pulse, no Health Connect historical samples, no implicit native activation.
// The host must provide the authorized transport and exclusive capture lease.
const PROVIDERS=new Set(['ble_direct','wear_os_health_services','apple_health']);
export function createFreeActivitySensor({bridge,activity,identity,getIdentity,clock,wallClock,onSample=()=>{}}={}){
  if(!['start','subscribe','stop'].every(k=>typeof bridge?.[k]==='function')||typeof activity?.heartRate!=='function'||typeof getIdentity!=='function'||typeof clock!=='function'||typeof wallClock!=='function')throw Error('M26_FREE_SENSOR_CONFIG');
  const owner=Object.freeze({...identity}),id=activity.snapshot().id;
  let live=false,started=false,unsubscribe=null,disposed=false,generation=0,lastRecorded=-1,segmentStart=0,tail=Promise.resolve();
  const owned=()=>{const actor=getIdentity();return actor?.role==='client'&&actor.ownerId===owner.ownerId&&actor.clientId===owner.clientId;};
  function receive(sample,lease){if(!live||disposed||lease!==generation||!owned()||sample?.executionId!==id||!PROVIDERS.has(sample.provider)||!['alta','media'].includes(sample.quality)||typeof sample.heartRateBpm!=='number'||!Number.isFinite(sample.heartRateBpm))return false;
    const recorded=typeof sample.recordedAt==='string'?Date.parse(sample.recordedAt):NaN,now=wallClock(),mono=clock();
    if(!Number.isFinite(recorded)||!Number.isFinite(now)||!Number.isFinite(mono)||recorded<segmentStart||recorded<=lastRecorded||recorded>now||now-recorded>15000)return false;
    try{const accepted=activity.heartRate({...owner,activityId:id,provider:sample.provider,bpm:sample.heartRateBpm,quality:sample.quality,at:mono-(now-recorded)});if(accepted){lastRecorded=recorded;try{onSample();}catch{}}return accepted;}catch{return false;}}
  function detach(){live=false;generation++;const remove=unsubscribe;unsubscribe=null;try{remove?.();}catch{}}
  function enqueue(fn){const next=tail.then(fn,fn);tail=next.catch(()=>{});return next;}
  function start(){if(disposed||!owned()||live||started)return Promise.resolve(false);live=true;segmentStart=wallClock();const lease=++generation;
    return enqueue(async()=>{if(!live||disposed||lease!==generation||!owned())return false;try{unsubscribe=bridge.subscribe(sample=>receive(sample,lease));started=true;await bridge.start({executionId:id,clientId:owner.clientId,metrics:['heartRateBpm']});if(live&&lease===generation&&!owned()){detach();await bridge.stop({executionId:id,reason:'owner-changed'});started=false;return false;}return live&&lease===generation&&owned();}catch(error){detach();if(started){try{await bridge.stop({executionId:id,reason:'start-failed'});started=false;}catch{}}throw error;}});}
  function stop(){detach();return enqueue(async()=>{if(!started)return false;await bridge.stop({executionId:id,reason:'free-activity-segment-ended'});started=false;return true;});}
  return Object.freeze({start,stop,destroy(){disposed=true;return stop();}});
}
