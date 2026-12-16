// Debug Canary only. Native owns the GPS computation; only segment aggregates
// cross the bridge. No account IDs, coordinates or reusable credentials.
const CHANNEL='IBERFIT_CONNECTED360_FREE_GPS_QA';
const SCHEMA='iberfit.free-activity.gps.qa.v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const STATES=new Set(['acquiring','tracking','weak','denied','unavailable','stopped']);
export function createFreeActivityNativeGps({scope=globalThis,activity,identity,getIdentity,onStatus=()=>{},onUpdate=()=>{},newId=()=>scope.crypto.randomUUID(),timeoutMs=5000,closeTimeoutMs=1500}={}){
  const channel=scope?.[CHANNEL];
  if(!['postMessage','addEventListener','removeEventListener'].every(k=>typeof channel?.[k]==='function'))return null;
  if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>10000||!Number.isInteger(closeTimeoutMs)||closeTimeoutMs<100||closeTimeoutMs>3000)throw Error('M26_FREE_GPS_CONFIG');
  const same=()=>{const a=getIdentity();return a?.role==='client'&&identity?.role==='client'&&a.ownerId===identity.ownerId&&a.clientId===identity.clientId;};
  let lease=null;
  const status=s=>{try{onStatus(s);}catch{}};
  function send(l,action){channel.postMessage(JSON.stringify({schema:SCHEMA,action,segmentId:l.id,...(action==='start'?{sport:l.sport}:{})}));}
  function release(l,result,abort){if(lease!==l)return;lease=null;scope.clearTimeout(l.timer);channel.removeEventListener('message',receive);if(abort)try{send(l,'stop');}catch{}l.resolve?.(result);}
  function stop(){const l=lease;if(l)release(l,false,true);}
  function expire(l){if(lease!==l)return;stop();status('unavailable');}
  function apply(l,m,final=false){try{return activity.nativeLocationSummary({...identity,activityId:l.activityId,segmentId:l.id,elapsedMs:m.elapsedMs,meters:m.meters,movements:m.movements},{final});}catch{stop();return false;}}
  function receive(event){const l=lease;if(!l)return;if(!same()||scope[CHANNEL]!==channel){stop();return;}
    if(typeof event?.data!=='string'||event.data.length>512)return;
    let m;try{m=JSON.parse(event.data);}catch{return;}
    if(m?.schema!==SCHEMA||m.segmentId!==l.id)return;
    if(l.closing){
      if(m.type!=='closed')return;
      const accepted=m.status==='confirmed'&&l.ack&&apply(l,m,true);
      release(l,accepted,!accepted);status(accepted?'stopped':'unavailable');try{onUpdate();}catch{}return;
    }
    if(m.type==='ack'&&!l.ack){if(m.status!=='started'){stop();status(m.status==='denied'?'denied':'unavailable');return;}l.ack=true;scope.clearTimeout(l.timer);l.timer=scope.setTimeout(()=>expire(l),timeoutMs);status('acquiring');return;}
    if(m.type!=='summary'||!l.ack||!STATES.has(m.state))return;
    if(!apply(l,m))return;
    scope.clearTimeout(l.timer);l.timer=scope.setTimeout(()=>expire(l),timeoutMs);status(m.state);try{onUpdate();}catch{}
    if(['denied','unavailable','stopped'].includes(m.state))stop();
  }
  function start(){if(lease||!same()||scope[CHANNEL]!==channel)return false;
    const s=activity.snapshot(),id=newId();if(!UUID.test(id||'')||!['running','walking','cycling'].includes(s.sport)||!activity.beginNativeLocation(id))return false;
    const l={id,sport:s.sport,activityId:s.id,ack:false,timer:null,closing:false,promise:null,resolve:null};lease=l;
    try{channel.addEventListener('message',receive);l.timer=scope.setTimeout(()=>expire(l),timeoutMs);status('acquiring');send(l,'start');return true;}catch{stop();status('unavailable');return false;}
  }
  function close(){const l=lease;if(!l)return Promise.resolve(false);if(l.closing)return l.promise;
    if(!same()||scope[CHANNEL]!==channel||!l.ack){stop();return Promise.resolve(false);}
    try{if(!activity.beginNativeLocationClose(l.id)){stop();return Promise.resolve(false);}}catch{stop();return Promise.resolve(false);}
    l.closing=true;scope.clearTimeout(l.timer);l.promise=new Promise(resolve=>{l.resolve=resolve;});
    try{l.timer=scope.setTimeout(()=>expire(l),closeTimeoutMs);send(l,'close');}catch{stop();}return l.promise;
  }
  return Object.freeze({start,stop,close,get active(){return lease!==null;}});
}
