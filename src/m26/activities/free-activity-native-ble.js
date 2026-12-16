// Debug Canary only. Separate from historical Health Connect and the planned
// session telemetry transport. An opaque per-segment ID is the only identifier
// sent to Android; account/client IDs, sensor addresses and raw RR never cross.
const CHANNEL='IBERFIT_CONNECTED360_FREE_BLE_QA';
const SCHEMA='iberfit.free-activity.ble.qa.v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export function createFreeActivityNativeBleBridge({scope=globalThis,timeoutMs=3000,newId=()=>scope.crypto.randomUUID()}={}){
  const channel=scope?.[CHANNEL];
  if(!['postMessage','addEventListener','removeEventListener'].every(k=>typeof channel?.[k]==='function'))return null;
  if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>10000)throw Error('M26_FREE_BLE_CONFIG');
  let lease=null,disposed=false,listening=false;const listeners=new Set();
  const send=(action,segmentId)=>channel.postMessage(JSON.stringify({schema:SCHEMA,action,segmentId}));
  function detach(){if(listening){channel.removeEventListener('message',receive);listening=false;}}
  function finish(l,error=null){if(lease!==l)return;lease=null;scope.clearTimeout(l.timer);detach();if(!l.accepted)l.reject(error||Error('M26_FREE_BLE_STOPPED'));}
  function cancel(l,error){if(lease!==l)return;finish(l,error);try{send('stop',l.segmentId);}catch{}}
  function receive(event){const l=lease;if(disposed||!l||scope[CHANNEL]!==channel)return;const raw=event?.data;if(typeof raw!=='string'||raw.length>1024)return;
    let m;try{m=JSON.parse(raw);}catch{return;}
    if(m?.schema!==SCHEMA||m.segmentId!==l.segmentId)return;
    if(m.type==='ack'&&!l.accepted){if(m.status!=='started'){cancel(l,Error('M26_FREE_BLE_UNAVAILABLE'));return;}l.accepted=true;scope.clearTimeout(l.timer);l.resolve({provider:'ble_direct',transport:'android-qa'});return;}
    if(m.type!=='sample'||!l.accepted||typeof m.bpm!=='number'||!Number.isFinite(m.bpm)||typeof m.recordedAt!=='string'||m.quality!=='alta')return;
    const sample=Object.freeze({executionId:l.executionId,provider:'ble_direct',heartRateBpm:m.bpm,quality:m.quality,recordedAt:m.recordedAt});
    for(const fn of listeners){try{fn(sample);}catch{}}
  }
  function start({executionId,metrics}={}){if(disposed||lease||scope[CHANNEL]!==channel||!UUID.test(executionId||'')||!Array.isArray(metrics)||metrics.length!==1||metrics[0]!=='heartRateBpm')return Promise.reject(Error('M26_FREE_BLE_START_INVALID'));
    const segmentId=newId();if(!UUID.test(segmentId||''))return Promise.reject(Error('M26_FREE_BLE_SEGMENT_INVALID'));
    return new Promise((resolve,reject)=>{const l={executionId,segmentId,resolve,reject,accepted:false,timer:null};lease=l;
      try{channel.addEventListener('message',receive);listening=true;l.timer=scope.setTimeout(()=>cancel(l,Error('M26_FREE_BLE_TIMEOUT')),timeoutMs);send('start',segmentId);}catch(error){cancel(l,error);}});
  }
  function stop({executionId}={}){if(!lease||lease.executionId!==executionId)return Promise.resolve(false);cancel(lease,Error('M26_FREE_BLE_STOPPED'));return Promise.resolve(true);}
  return Object.freeze({start,stop,subscribe(fn){if(disposed||typeof fn!=='function')throw Error('M26_FREE_BLE_SUBSCRIPTION_INVALID');listeners.add(fn);return ()=>listeners.delete(fn);},destroy(){disposed=true;if(lease)cancel(lease,Error('M26_FREE_BLE_DESTROYED'));listeners.clear();detach();}});
}
