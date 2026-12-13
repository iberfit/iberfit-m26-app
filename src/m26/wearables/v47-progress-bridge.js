// Read-only projection of owner-scoped Connected360 V47 records into the
// existing progress model. Never rewrites the IRI baseline or a session outcome.
import {normalizeWearableDailyRecord} from './normalization.js';
const CATEGORIES=Object.freeze(['steps','sleepMinutes','restingHeartRate']);
const DAY=/^\d{4}-\d{2}-\d{2}$/u;
const LIMITS=Object.freeze({steps:[0,200000,true],sleepMinutes:[0,1440,true],
  restingHeartRate:[25,240,false]});
function validMetric(name,value){
  if(typeof value!=='number'||!Number.isFinite(value))return false;
  const [min,max,integer]=LIMITS[name];
  return value>=min&&value<=max&&(!integer||Number.isInteger(value));
}
function validDate(raw){
  if(typeof raw!=='string'||!DAY.test(raw))return false;
  const date=new Date(raw+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===raw;
}
// Match the fields that the daily normalizer can flatten into the record.
// A missing or conflicting owner is not suitable for a private projection.
function ownerOf(raw){
  let owner=null;
  for(const part of [raw,raw?.body,raw?.metrics,raw?.data,raw?.summary,raw?.totals]){
    if(!part||typeof part!=='object'||Array.isArray(part))continue;
    for(const key of ['clientId','client_id']){
      const value=part[key];
      if(value==null||value==='')continue;
      if(typeof value!=='string'||!value.trim()||value.trim()!==value||(owner!==null&&owner!==value))return null;
      owner=value;
    }
  }
  return owner;
}
function findDay(rows,clientId,date){
  return rows.findIndex(item=>{
    if(ownerOf(item)!==clientId)return false;
    const source=item?.body&&typeof item.body==='object'?item.body:item;
    return String(source?.date||'')===date&&
      String(source?.provider||source?.source||'')==='health_connect';
  });
}
function validObservation(row,clientId){
  if(!row||typeof row!=='object'||Array.isArray(row)||!validDate(row.date)
    ||(row.clientId!=null&&row.clientId!==clientId)
    ||(row.client_id!=null&&row.client_id!==clientId)
    ||(row.sourceVerified!==false&&row.sourceVerified!=null))return false;
  const at=Date.parse(row.acquiredAt);
  if(!Number.isFinite(at))return false;
  let found=false;
  for(const k of CATEGORIES){
    if(row[k]==null)continue;
    if(!validMetric(k,row[k]))return false;
    found=true;
  }
  return found;
}
/**
 * Only client-owned, OS-observed values are projected. A missing category never
 * erases a historical V44 value or creates a fabricated zero. No remote writes.
 */
export function mergeV47DailyIntoClientProgress({
  existing=[],dailyHealth=[],clientId,
}={}){
  if(typeof clientId!=='string'||!clientId||clientId.trim()!==clientId)return [];
  // Fence all exits, including revoked, missing or rejected fresh evidence.
  // This is a view-only filter; the underlying historical archive is untouched.
  const base=Array.isArray(existing)?existing.filter(item=>ownerOf(item)===clientId):[];
  if(!Array.isArray(dailyHealth)||dailyHealth.length>7||!dailyHealth.length)return base;
  if(dailyHealth.some(row=>!validObservation(row,clientId)))return base;
  const unique=new Set();
  for(const row of dailyHealth){if(unique.has(row.date))return base;unique.add(row.date);}
  const result=base;
  for(const row of dailyHealth){
    const attrs={clientId,provider:'health_connect',date:row.date,
      sourceUpdatedAt:new Date(row.acquiredAt).toISOString(),quality:'limitada'};
    for(const k of CATEGORIES){if(row[k]!=null)attrs[k]=row[k];}
    const observed=normalizeWearableDailyRecord(attrs);
    if(!observed.ok)continue;
    const index=findDay(result,clientId,row.date);
    if(index===-1){result.push(observed.value);continue;}
    const original=normalizeWearableDailyRecord(result[index],{clientId});
    if(!original.ok){result[index]=observed.value;continue;}
    const current=original.value;
    const metrics={...current.metrics};
    const newer=Date.parse(observed.value.sourceUpdatedAt)>Date.parse(current.sourceUpdatedAt);
    // A delayed response cannot overwrite an already measured newer value.
    // Older evidence for the same civil day may fill a genuinely absent
    // category, but does not refresh the row's acquisition timestamp.
    let changed=false;
    for(const k of CATEGORIES){
      if(row[k]!=null&&(newer||metrics[k]==null)&&metrics[k]!==observed.value.metrics[k]){
        metrics[k]=observed.value.metrics[k];changed=true;
      }
    }
    if(!changed&&!newer)continue;
    result[index]=Object.freeze({...current,
      metrics:Object.freeze(metrics),
      sourceUpdatedAt:newer?observed.value.sourceUpdatedAt:current.sourceUpdatedAt,
      quality:'limitada',
    });
  }
  return result;
}
