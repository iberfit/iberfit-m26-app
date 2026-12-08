import {civilDateInTimeZone,parseCivilDate} from '../domain/civil-date.js';
export const LEAD_STATES=Object.freeze({new:'Nuevo',contacted:'Contactado',qualified:'Cualificado',evaluation:'Evaluación',won:'Ganado',lost:'Perdido'});
function instant(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)||!parseCivilDate(value.slice(0,10)))return null;
 const n=Date.parse(value);return Number.isFinite(n)?n:null;
}
export function leadFollowup(leads=[],{now=null,timeZone='America/Santiago'}={}){
 const cutoff=instant(now),today=cutoff===null?null:civilDateInTimeZone(cutoff,timeZone);
 const entries=(Array.isArray(leads)?leads:[]).map((lead,index)=>{
  const state=String(lead?.status??'').trim().toLowerCase();
  const date=instant(lead?.nextActionAt);
  const known=Object.hasOwn(LEAD_STATES,state),closed=state==='won'||state==='lost';
  const kind=!known?'review':closed?'closed':lead?.nextActionAt&&date===null?'review':date===null?'unscheduled':cutoff===null?'unverified':date<cutoff?'overdue':civilDateInTimeZone(date,timeZone)===today?'today':'future';
  return {lead,state,date,kind,index};
 });
 const rank={overdue:0,today:1,review:2,unscheduled:3,unverified:4,future:5,closed:6};
 return entries.sort((a,b)=>rank[a.kind]-rank[b.kind]||(a.date??Infinity)-(b.date??Infinity)||a.index-b.index);
}
// Keep the original exact timestamp unless the operator explicitly replaces
// or removes it. A newly chosen wall-clock time uses the device timezone;
// reject invalid dates, DST gaps and ambiguous repeated local times.
export function resolveLeadNextAction({mode='keep',current=null,local=''}={}){
 if(mode==='keep')return current==null||current===''?'':instant(current)!==null?current:null;
 if(mode==='remove')return local===''?'':null;
 if(mode!=='replace'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(local)||!parseCivilDate(local.slice(0,10)))return null;
 const date=new Date(local),ms=date.getTime();
 const format=d=>String(d.getFullYear()).padStart(4,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+'T'+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
 if(!Number.isFinite(ms)||format(date)!==local)return null;
 // Compare offsets on adjacent dates; a repeated time may have two instants.
 for(const delta of [-86400000,86400000]){
  const other=new Date(ms+delta),shift=(other.getTimezoneOffset()-date.getTimezoneOffset())*60000;
  if(shift&&format(new Date(ms+shift))===local)return null;
 }
 return date.toISOString();
}
