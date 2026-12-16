import {freeActivityOwnerSummary} from './free-activity-history-sync.js';
import {connected360ActivitySource} from '../wearables/v46-production-summary.js';

// Read-only QA composition. The host must supply owner-authorized observations
// from the existing provider validators; a file is never proof of device identity.
export const UNIVERSAL_ACTIVITY_FILE_SCHEMA='iberfit.activity-preview.v1';
const providers=new Set(['apple_health','health_connect','samsung_health','strava','garmin_connect','polar','fitbit','oura','normalized_file']);
const sports=new Set(['running','interval_running','walking','cycling','swimming','strength','hiit','mobility','other']);
export const UNIVERSAL_SPORT_LABELS=Object.freeze({running:'Carrera',interval_running:'Carrera por intervalos',walking:'Caminata',cycling:'Ciclismo',swimming:'Natación',strength:'Fuerza',hiit:'HIIT',mobility:'Movilidad',other:'Otro entrenamiento'});
export const UNIVERSAL_PROVIDER_LABELS=Object.freeze({iberfit:'IBERFIT',apple_health:'Apple Salud',health_connect:'Health Connect',samsung_health:'Samsung Health',strava:'Strava',garmin_connect:'Garmin Connect',polar:'Polar',fitbit:'Fitbit',oura:'Oura',normalized_file:'Archivo normalizado'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const key=/^[A-Za-z0-9_-]{1,128}$/u;
const exact=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const fail=code=>{throw Error('M26_UNIVERSAL_PREVIEW_'+code);};
const validIdentity=x=>x?.role==='client'&&uuid.test(x.ownerId||'')&&uuid.test(x.clientId||'');
const same=(a,b)=>validIdentity(b)&&a.ownerId===b.ownerId&&a.clientId===b.clientId;
const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const iso=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(v))fail('DATE');const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)fail('DATE');return n;};
function interval({start,end,active,distance},now,maxDistance=500000){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>now||end-start>86400000||
    (active!==null&&!finite(active,0,(end-start)/1000+1))||(distance!==null&&!finite(distance,0,maxDistance)))fail('METRIC');
  return {start,end,activeSeconds:active,elapsedSeconds:(end-start)/1000,distanceMeters:distance};
}
const fields=['recordKey','sport','startedAt','endedAt','activeSeconds','distanceMeters'];
export function parseUniversalActivityFile(text,{now=Date.now()}={}){
  if(typeof text!=='string'||text.length>512000||new TextEncoder().encode(text).length>512000||!Number.isSafeInteger(now))fail('SIZE');
  let doc;try{doc=JSON.parse(text);}catch{fail('JSON');}
  if(!exact(doc,['schema','provider','records'])||doc.schema!==UNIVERSAL_ACTIVITY_FILE_SCHEMA||!providers.has(doc.provider)||!Array.isArray(doc.records)||doc.records.length>500)fail('SCHEMA');
  const seen=new Map();
  for(const r of doc.records){
    if(!exact(r,fields)||!key.test(r.recordKey||'')||typeof r.recordKey!=='string'||!sports.has(r.sport))fail('ROW');
    const row={provider:doc.provider,origin:'file',sport:r.sport,...interval({start:iso(r.startedAt),end:iso(r.endedAt),active:r.activeSeconds,distance:r.distanceMeters},now)};
    const fingerprint=JSON.stringify(row);
    if(seen.has(r.recordKey)){if(seen.get(r.recordKey).fingerprint!==fingerprint)fail('CONFLICT');continue;}
    seen.set(r.recordKey,{fingerprint,row:Object.freeze(row)});
  }
  // Keys are used only in this parse, never rendered or persisted. A second
  // file replaces the preview; it is not an incremental import.
  return Object.freeze({provider:doc.provider,rows:Object.freeze([...seen.values()].map(x=>x.row)),replayed:doc.records.length-seen.size});
}
function ownRow(r,now){
  // Clock corrections can make a checkpoint's wall-time inconsistent with
  // its monotonic active duration. Keep original data; omit it from preview.
  return Object.freeze({provider:'iberfit',origin:'own',sport:r.sport,gpsPartial:r.gpsPartial,heartRate:r.heartRate,strength:r.strength,...interval({start:r.startedAt,end:r.endedAt,active:r.activeMs/1000,distance:r.distanceMeters},now,3100000)});
}
function providerRow(r,now){
  const provider=connected360ActivitySource(r),sport=Object.keys(UNIVERSAL_SPORT_LABELS).find(s=>UNIVERSAL_SPORT_LABELS[s]===r?.label);
  if(r?.source!=='imported'||!['apple_health','health_connect'].includes(provider)||r.authorizationState!=='current'||!sport)fail('OBSERVATION');
  const m=r.measurements,start=r.orderAt;
  if(!finite(m?.elapsedSeconds,0.001,86400))fail('OBSERVATION');
  return Object.freeze({provider,origin:'authorized-view',sport,...interval({start,end:start+Math.round(m.elapsedSeconds*1000),active:provider==='apple_health'?m.activeSeconds??null:null,distance:m.distanceMeters??null},now)});
}
export function composeUniversalActivityPreview({identity,checkpoints=[],observations=[],file=null,now=Date.now()}={}){
  if(!validIdentity(identity)||!Number.isSafeInteger(now)||!Array.isArray(checkpoints)||checkpoints.length>500||!Array.isArray(observations)||observations.length>40||file!==null&&typeof file!=='string')fail('SCOPE');
  const seen=new Map(),rows=[];let omittedOwn=0,omittedObservations=0;
  for(const cp of checkpoints){
    // Identity and checkpoint validation errors fail the entire owner view.
    const s=freeActivityOwnerSummary(cp,identity);const fingerprint=JSON.stringify(s);if(seen.has(s.activityId)){if(seen.get(s.activityId)!==fingerprint)fail('CONFLICT');continue;}seen.set(s.activityId,fingerprint);
    try{rows.push(ownRow(s,now));}catch(e){if(e.message!=='M26_UNIVERSAL_PREVIEW_METRIC')throw e;omittedOwn++;}
  }
  // A retained or unknown permission must not enter the candidate preview.
  for(const r of observations){if(r?.authorizationState!=='current'){omittedObservations++;continue;}rows.push(providerRow(r,now));}
  const parsed=file===null?null:parseUniversalActivityFile(file,{now});if(parsed)rows.push(...parsed.rows);
  rows.sort((a,b)=>b.start-a.start||b.end-a.end||a.provider.localeCompare(b.provider)||a.origin.localeCompare(b.origin)||a.sport.localeCompare(b.sport));
  const overlaps=new Set();
  // Only warn, never merge or choose between potentially distinct sessions.
  // Half-open intervals; touching boundaries are not an overlap.
  for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++)if(rows[i].start<rows[j].end&&rows[j].start<rows[i].end){overlaps.add(i);overlaps.add(j);}
  return Object.freeze({rows:Object.freeze(rows.map((r,i)=>Object.freeze({...r,overlap:overlaps.has(i)}))),
    asOf:now,omittedOwn,omittedObservations,replayed:parsed?.replayed??0,overlapCount:overlaps.size,coverage:'partial',combinedTotals:null,deviceVerified:false,persisted:false});
}

// One owner-scoped lease, no file data outlives visibility or a scope change.
// Host must notify scope changes synchronously and destroy on navigation.
export function createUniversalActivityPreview({identity,getIdentity,readCheckpoints,readObservations=async()=>[],clock=()=>Date.now(),onState=()=>{},timeoutMs=10000}={}){
  if(!validIdentity(identity)||typeof getIdentity!=='function'||typeof readCheckpoints!=='function'||typeof readObservations!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)fail('CONFIG');
  const owner=Object.freeze({role:'client',ownerId:identity.ownerId,clientId:identity.clientId});let generation=0,dead=false,cancel=null;
  const emit=(state,result=null)=>{try{onState(Object.freeze({state,result}));}catch{}};
  const clear=()=>{generation++;cancel?.();cancel=null;emit('empty');};
  const live=n=>!dead&&n===generation&&same(owner,getIdentity());
  return Object.freeze({async load(file=null){
    const n=++generation;cancel?.();cancel=null;if(!live(n)){emit('empty');return null;}emit('loading');
    let timer;const deadline=new Promise((_,reject)=>{cancel=()=>reject(Error('M26_UNIVERSAL_PREVIEW_CANCELLED'));timer=setTimeout(()=>reject(Error('M26_UNIVERSAL_PREVIEW_TIMEOUT')),timeoutMs);});
    void deadline.catch(()=>{});const bounded=p=>Promise.race([p,deadline]);
    try{
      if(file!==null&&(typeof file.text!=='function'||!Number.isSafeInteger(file.size)||file.size<0||file.size>512000))fail('SIZE');
      const text=file===null?null:await bounded(file.text());if(!live(n))return null;
      if(file!==null)parseUniversalActivityFile(text,{now:clock()});
      const checkpoints=await bounded(readCheckpoints());if(!live(n))return null;
      const observations=await bounded(readObservations());if(!live(n))return null;
      const result=composeUniversalActivityPreview({identity:owner,checkpoints,observations,file:text,now:clock()});if(!live(n))return null;
      emit('ready',result);return result;
    }catch{if(live(n))emit('error');return null;}
    finally{clearTimeout(timer);if(n===generation)cancel=null;if(!dead&&n===generation&&!same(owner,getIdentity()))clear();}
  },clear,scopeChanged(){clear();},destroy(){dead=true;clear();}});
}
