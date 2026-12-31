// A keyboard/touch reading of already-authorized observations. No new
// persistence, estimates, chart-library dependency or data fetch.
const DAY=/^\d{4}-\d{2}-\d{2}$/u;
function validDate(value){
  if(typeof value!=='string'||!DAY.test(value))return false;
  const time=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value;
}
export function observedMetricPoints(points,{startDate,endDate}={}){
  if(!Array.isArray(points))return [];
  const ordered=new Map(),ambiguous=new Set();
  for(const point of points){
    if(!validDate(point?.date)||typeof point.value!=='number'||!Number.isFinite(point.value))continue;
    if(validDate(startDate)&&point.date<startDate||validDate(endDate)&&point.date>endDate)continue;
    if(ordered.has(point.date)){ambiguous.add(point.date);continue;}
    ordered.set(point.date,{date:point.date,value:point.value,quality:typeof point.quality==='string'?point.quality.slice(0,100):''});
  }
  return [...ordered.values()].filter(point=>!ambiguous.has(point.date)).sort((a,b)=>a.date.localeCompare(b.date));
}
export function observationAt(points,requestedIndex){
  if(!points?.length)return null;
  const index=Number.isSafeInteger(requestedIndex)?Math.min(points.length-1,Math.max(0,requestedIndex)):points.length-1;
  return {index,point:points[index],count:points.length};
}
export function observationIndexForDate(points,date){
  const index=points.findIndex(point=>point.date===date);
  return index>=0?index:Math.max(0,points.length-1);
}
