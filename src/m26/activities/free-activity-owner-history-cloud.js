import {prepareFreeActivitySyncPage} from './free-activity-history-sync.js';
// Integration seam for the original Client history. No write or deletion of
// the local encrypted archive. Cloud and local copies deduplicate by the exact
// original activity ID and digest; mismatched copies remain quarantined.
const REF='gjztkdwfmunnzhtvxrsu';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const hex=/^[a-f0-9]{64}$/u;
const exact=(x,ks)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const ts=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const check=x=>{if(!x)throw Error('CAPTURE_HISTORY_INTEGRITY')};
const id=x=>typeof x==='string'&&uuid.test(x);
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const number=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const sources=new Set(['apple_health','ble_direct','wear_os_health_services']);
const fields=['schema','activityId','clientId','origin','sport','startedAt','endedAt','activeMs','distanceMeters','gpsPartial','heartRate','strength'];
const cmp=(a,b)=>b.endedAt-a.endedAt||(a.activityId<b.activityId?-1:a.activityId>b.activityId?1:0);
const identity=s=>s?.role==='client'&&s.project===REF&&id(s.account)&&id(s.client);
const after=(s,c)=>c===null||cmp(s,c)>0;
const freeze=v=>{if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v)}return v};
const digest=async(s,crypto)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
function summaryShape(s,owner){
 check(exact(s,fields)&&s.schema==='iberfit.free-activity.owner-summary.v1'&&s.origin==='self-recorded'&&id(s.activityId)&&s.clientId===owner.client&&
  ['strength','running','walking','cycling','swimming','hiit','mobility','other'].includes(s.sport)&&ts(s.startedAt)&&ts(s.endedAt)&&s.endedAt>=s.startedAt&&
  Number.isSafeInteger(s.activeMs)&&s.activeMs>=0&&s.activeMs<=86400000&&typeof s.gpsPartial==='boolean'&&
  (s.distanceMeters===null||typeof s.distanceMeters==='number'&&Number.isFinite(s.distanceMeters)&&s.distanceMeters>=0&&s.distanceMeters<=3100000));
 // Match the canonical server constraints before any value is used by the UI.
 if(!['running','walking','cycling'].includes(s.sport))check(s.distanceMeters===null&&!s.gpsPartial);
 if(s.heartRate!==null){
   const h=s.heartRate;check(exact(h,['sampleCount','meanBpm','minBpm','maxBpm','sourceCounts'])&&integer(h.sampleCount,1,200000)&&
    integer(h.minBpm,25,240)&&integer(h.maxBpm,h.minBpm,240)&&number(h.meanBpm,h.minBpm,h.maxBpm)&&h.sourceCounts&&
    typeof h.sourceCounts==='object'&&!Array.isArray(h.sourceCounts));
   const counts=Object.entries(h.sourceCounts);check(counts.every(([k,v])=>sources.has(k)&&integer(v,1,h.sampleCount))&&counts.reduce((n,[,v])=>n+v,0)===h.sampleCount);
 }
 if(s.sport==='strength'){
   const x=s.strength;check(exact(x,['exerciseCount','setCount','repetitions','loadedSetCount','recordedVolumeKg'])&&integer(x.setCount,0,500)&&
    integer(x.exerciseCount,x.setCount===0?0:1,x.setCount)&&integer(x.repetitions,x.setCount,x.setCount*200)&&integer(x.loadedSetCount,0,x.setCount)&&
    (x.loadedSetCount===0?x.recordedVolumeKg===null:number(x.recordedVolumeKg,0,x.loadedSetCount*200000)));
 }else check(s.strength===null);
 return s;
}
async function validateRow(row,owner,crypto){
 check(exact(row,['activityId','digest','canonical'])&&id(row.activityId)&&typeof row.digest==='string'&&hex.test(row.digest)&&typeof row.canonical==='string'&&row.canonical.length<=4096);
 const s=summaryShape(JSON.parse(row.canonical),owner);check(s.activityId===row.activityId&&JSON.stringify(s)===row.canonical);
 const expected=await digest('["IBERFIT|free-activity-owner-summary|v1","'+owner.project+'","'+owner.account+'",'+row.canonical+']',crypto);
 check(expected===row.digest);return Object.freeze({activityId:row.activityId,digest:row.digest,summary:freeze(s)});
}
export async function verifyOwnerHistoryPage(page,{owner,revision,cursor=null,limit=10,cryptoImpl=globalThis.crypto}={}){
 check(identity(owner)&&Number.isInteger(revision)&&revision>=1&&revision<=2147483647&&Number.isInteger(limit)&&limit>=1&&limit<=10&&cryptoImpl?.subtle);
 check(cursor===null||exact(cursor,['endedAt','activityId'])&&ts(cursor.endedAt)&&id(cursor.activityId));
 check(exact(page,['schema','project','account','client','revision','rows','next'])&&page.schema==='iberfit.free-activity.owner-history-page.v1'&&page.project===owner.project&&page.account===owner.account&&page.client===owner.client&&page.revision===revision&&Array.isArray(page.rows)&&page.rows.length<=limit);
 const entries=await Promise.all(page.rows.map(r=>validateRow(r,owner,cryptoImpl))),seen=new Set();
 for(let i=0;i<entries.length;i++){const x=entries[i];check(!seen.has(x.activityId)&&after(x.summary,cursor)&&(i===0||cmp(entries[i-1].summary,x.summary)<0));seen.add(x.activityId)}
 if(page.next!==null){check(entries.length===limit&&exact(page.next,['endedAt','activityId']));const last=entries.at(-1).summary;check(page.next.endedAt===last.endedAt&&page.next.activityId===last.activityId)}
 return Object.freeze({rows:Object.freeze(entries),next:page.next===null?null:Object.freeze({...page.next})});
}
// Local input is the original prepareFreeActivitySyncPage row form.
// No duplicate totals, no invented missing values, no overwrites.
export async function mergeOwnerHistory({owner,local=[],remote=[],cryptoImpl=globalThis.crypto}={}){
 check(identity(owner)&&Array.isArray(local)&&Array.isArray(remote)&&local.length<=500&&remote.length<=500&&cryptoImpl?.subtle);
 const entries=new Map(),conflicts=new Set();
 for(const [rows,source] of [[local,'local'],[remote,'remote']]){
  const seen=new Set();
  for(const r of rows){
   check(exact(r,['activityId','digest','summary'])&&!seen.has(r.activityId));seen.add(r.activityId);
   const x=await validateRow({activityId:r.activityId,digest:r.digest,canonical:JSON.stringify(r.summary)},owner,cryptoImpl);
   if(conflicts.has(x.activityId))continue;
   const old=entries.get(x.activityId);
   if(old&&old.digest!==x.digest){entries.delete(x.activityId);conflicts.add(x.activityId);continue}
   entries.set(x.activityId,Object.freeze({...x,source:old?'confirmed':source}));
  }
 }
 return Object.freeze({rows:Object.freeze([...entries.values()].sort((a,b)=>cmp(a.summary,b.summary))),conflicts:Object.freeze([...conflicts].sort((a, b) => a.localeCompare(b)))});
}
// Compare only local archive rows whose IDs occur in this bounded page.
// Keep the original local archive intact; a mismatched remote copy is never
// mixed into the visible timeline or used for evolution totals.
export async function reconcileOwnerHistoryPage({owner,identity:actor,checkpoints,page,cryptoImpl=globalThis.crypto}={}){
 check(identity(owner)&&actor?.role==='client'&&actor.ownerId===owner.account&&actor.clientId===owner.client&&
  Array.isArray(checkpoints)&&Array.isArray(page?.rows)&&page.rows.length<=10);
 const ids=new Set(page.rows.map(r=>r.activityId));
 check(ids.size===page.rows.length);
 const matching=checkpoints.filter(cp=>ids.has(cp.id));
 check(matching.length<=10);
 const local=await prepareFreeActivitySyncPage({checkpoints:matching,identity:actor,projectRef:owner.project,limit:10,cryptoImpl});
 const result=await mergeOwnerHistory({owner,local:local.rows,remote:page.rows,cryptoImpl});
 return Object.freeze({rows:Object.freeze(result.rows.filter(r=>r.source==='remote').map(r=>r.summary)),
  confirmed:Object.freeze(result.rows.filter(r=>r.source==='confirmed').map(r=>r.activityId)),conflicts:result.conflicts});
}
// Called only by the existing authenticated Client view. One explicit page,
// no polling, no storage or access token persisted. Recheck account/consent
// on return, including after digest validation. Do not feed totals from a
// partial page as complete longitudinal history.
export function createOwnerHistorySource({enabled=false,apiKey,origin,getSession,getConsent,fetchImpl=globalThis.fetch,cryptoImpl=globalThis.crypto,timeoutMs=12000}={}){
 check(enabled===true&&origin==='https://m26-canary.iberfit.cl'&&typeof apiKey==='string'&&apiKey.length>0&&apiKey.length<=8192&&typeof getSession==='function'&&typeof getConsent==='function'&&typeof fetchImpl==='function'&&Number.isInteger(timeoutMs)&&timeoutMs>=100&&timeoutMs<=15000);
 let busy=false,retired=false,cancel=null;
 const retire=()=>{retired=true;cancel?.()};
 function authority(){
  const s=getSession(),c=getConsent();
  check(!retired&&identity(s)&&id(s.session)&&typeof s.token==='string'&&s.token.length>0&&s.token.length<=8192&&c?.allowed===true&&c.account===s.account&&c.client===s.client&&Number.isInteger(c.revision)&&c.revision>=1&&c.revision<=2147483647);
  return {project:s.project,account:s.account,client:s.client,session:s.session,role:s.role,token:s.token,revision:c.revision};
 }
 async function page({cursor=null,limit=10}={}){
  check(!busy&&!retired&&Number.isInteger(limit)&&limit>=1&&limit<=10&&(cursor===null||exact(cursor,['endedAt','activityId'])&&ts(cursor.endedAt)&&id(cursor.activityId)));
  const a=authority(),stable=()=>{const b=authority();check(['project','account','client','session','revision'].every(k=>b[k]===a[k]))};
  const ctrl=new AbortController();cancel=()=>ctrl.abort();busy=true;
  let timer;const deadline=new Promise((_,reject)=>{ctrl.signal.addEventListener('abort',()=>reject(Error('CAPTURE_HISTORY_TIMEOUT')),{once:true});timer=setTimeout(cancel,timeoutMs)});
  const work=(async()=>{
   stable();
   const r=await fetchImpl('https://'+REF+'.supabase.co/functions/v1/iberfit-capture-broker-v1',{method:'POST',headers:{apikey:apiKey,authorization:'Bearer '+a.token,'content-type':'application/json'},
    body:JSON.stringify({operation:'owner-history',payload:{client:a.client,cursor,limit}}),redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:ctrl.signal});
   check(r.ok&&!ctrl.signal.aborted&&r.body?.getReader);const reader=r.body.getReader();let size=0;const parts=[];
   const stop=()=>{void reader.cancel().catch(()=>{})};ctrl.signal.addEventListener('abort',stop,{once:true});
   try{while(true){const {done,value}=await reader.read();check(!ctrl.signal.aborted);if(done)break;size+=value.byteLength;check(size<=16000);parts.push(value)}}
   finally{ctrl.signal.removeEventListener('abort',stop);stop()}
   const raw=new Uint8Array(size);let off=0;for(const p of parts){raw.set(p,off);off+=p.byteLength}
   const verified=await verifyOwnerHistoryPage(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)),{owner:a,revision:a.revision,cursor,limit,cryptoImpl});
   stable();check(!ctrl.signal.aborted);return verified;
  })();
  void work.then(()=>{busy=false},()=>{busy=false}).catch(()=>{});
  try{return await Promise.race([work,deadline])}finally{clearTimeout(timer);cancel=null;ctrl.abort()}
 }
 return Object.freeze({page,retire});
}
