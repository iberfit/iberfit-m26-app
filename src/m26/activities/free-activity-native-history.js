// Local DEBUG bridge contract, not a source of identity or device attestation.
// A trusted native adapter must supply an owner-scoped page under current authority.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const REF=/^[a-z0-9]{20}$/u;
const SPEED=Object.freeze({walking:4,running:12,cycling:35});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const uuid=v=>typeof v==='string'&&UUID.test(v);
const round=n=>Math.round(n*100)/100;
const fail=reason=>{throw Error('M26_NATIVE_HISTORY_'+reason);};
export function projectNativeActivityPage(text,{identity,projectRef}={}){
  if(identity?.role!=='client'||!uuid(identity.ownerId)||!uuid(identity.clientId)||typeof projectRef!=='string'||!REF.test(projectRef)||typeof text!=='string'||text.length>24000)fail('CONFIG');
  let page;try{page=JSON.parse(text);}catch{fail('JSON');}
  if(!exact(page,['schema','projectRef','ownerId','clientId','entries','next'])||page.schema!=='iberfit.native-activity-page.v1'||page.projectRef!==projectRef||page.ownerId!==identity.ownerId||page.clientId!==identity.clientId||!Array.isArray(page.entries)||page.entries.length>10||!(page.next===null||typeof page.next==='string'&&/^athletic-catalog-v1-[0-9a-f]{64}-[0-9a-f]{64}$/u.test(page.next))||(page.next!==null&&page.entries.length===0))fail('SCOPE');
  const seen=new Set(),summaries=[],retained=[];
  for(const e of page.entries){
    if(!exact(e,['activityId','record'])||!uuid(e.activityId)||seen.has(e.activityId))fail('ENTRY');seen.add(e.activityId);
    if(e.record===null){retained.push(Object.freeze({activityId:e.activityId,reason:'pending-record'}));continue;}
    const r=e.record,h=r?.pulse;
    if(!exact(r,['sport','startedAt','endedAt','activeMs','meters','fixes','partial','pulse'])||!Object.hasOwn(SPEED,r.sport)||!integer(r.startedAt,1,8640000000000000)||!integer(r.activeMs,0,21600000)||!(r.endedAt===null||integer(r.endedAt,r.startedAt+r.activeMs,8640000000000000))||typeof r.meters!=='number'||!Number.isFinite(r.meters)||r.meters<0||r.meters>SPEED[r.sport]*(r.activeMs/1000+30)||!integer(r.fixes,0,100000)||(r.meters>0&&r.fixes<2)||typeof r.partial!=='boolean')fail('METRIC');
    if(!exact(h,['count','sum','min','max','bleCount','wearCount'])||!integer(h.count,0,21601)||!integer(h.bleCount,0,h.count)||!integer(h.wearCount,0,h.count-h.bleCount)||!(h.count===0?h.sum===0&&h.min===0&&h.max===0:integer(h.min,25,240)&&integer(h.max,h.min,240)&&(h.count===1?h.min===h.max&&h.sum===h.min:integer(h.sum,h.min*(h.count-1)+h.max,h.max*(h.count-1)+h.min))))fail('PULSE');
    // Preserve legacy files; never fabricate a wall-clock end or attribute an unknown sample.
    const reason=r.endedAt===null?'missing-end':h.count!==h.bleCount+h.wearCount?'unknown-pulse-source':null;
    if(reason){retained.push(Object.freeze({activityId:e.activityId,reason}));continue;}
    const sourceCounts=Object.freeze({...h.bleCount&&{ble_direct:h.bleCount},...h.wearCount&&{wear_os_health_services:h.wearCount}});
    // Native QA GPS coverage is not yet certified (even a non-partial flag does not prove it).
    // Keep observed positive distance, but exclude it from complete-distance/pace totals.
    summaries.push(Object.freeze({schema:'iberfit.free-activity.owner-summary.v1',activityId:e.activityId,clientId:identity.clientId,origin:'self-recorded',sport:r.sport,startedAt:r.startedAt,endedAt:r.endedAt,activeMs:r.activeMs,distanceMeters:r.meters>0?round(r.meters):null,gpsPartial:true,heartRate:h.count?Object.freeze({sampleCount:h.count,meanBpm:round(h.sum/h.count),minBpm:h.min,maxBpm:h.max,sourceCounts}):null,strength:null}));
  }
  return Object.freeze({summaries:Object.freeze(summaries),retained:Object.freeze(retained),next:page.next});
}
