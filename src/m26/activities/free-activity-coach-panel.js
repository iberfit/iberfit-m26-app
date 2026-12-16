import {createFreeActivityCoachReader} from './free-activity-coach-reader.js';
const sports=Object.freeze({strength:'Fuerza',running:'Carrera',walking:'Caminata',cycling:'Ciclismo',swimming:'Natación',hiit:'HIIT',mobility:'Movilidad',other:'Otra actividad'});
const date=new Intl.DateTimeFormat('es-CL',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Santiago'});
const km=new Intl.NumberFormat('es-CL',{maximumFractionDigits:2});
const rangeDate=new Intl.DateTimeFormat('es-CL',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Santiago'});
const speedNumber=new Intl.NumberFormat('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1});
// Derived only from already authorized row fields. Partial GPS and unknown
// distance or duration never yield pace/speed. No biometric projection.
export function freeActivityCoachRecordedRate(row){
  if(!['running','walking','cycling'].includes(row?.sport)||row.gpsPartial!==false||!Number.isFinite(row.distanceMeters)||row.distanceMeters<100||!Number.isSafeInteger(row.activeMs)||row.activeMs<1000)return null;
  if(row.sport==='cycling')return `Velocidad media registrada: ${speedNumber.format(row.distanceMeters/row.activeMs*3600)} km/h`;
  const seconds=Math.round(row.activeMs/row.distanceMeters);
  if(seconds<1)return null;
  return `Ritmo medio registrado: ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} min/km`;
}
function duration(ms){const seconds=Math.floor(ms/1000),h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;return [h?`${h} h`:'',m?`${m} min`:'',s||!h&&!m?`${s} s`:''].filter(Boolean).join(' ');}
// Opt-in host for QA, mounted by the session-bound sharing route.
// No biometric values, client identifiers, coordinates or raw payload in DOM.
export function createFreeActivityCoachPanel({root,getScope,subscribeScope,read,scope=globalThis,timeoutMs,includeOverview=false}={}){
  if(!root?.ownerDocument||!scope?.document?.addEventListener||!scope?.addEventListener)throw Error('M26_FREE_COACH_PANEL_CONFIG');
  const doc=root.ownerDocument;
  const element=(tag,text)=>{const x=doc.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
  const section=element('section');section.className='m26-free-coach-history';section.setAttribute('aria-label','Entrenamientos libres compartidos');
  const h=element('h3','Entrenamientos libres');const intro=element('p','Actividades registradas por el cliente y compartidas contigo. No forman parte de la planificación.');
  const status=element('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const overview=element('section');overview.className='m26-free-coach-overview';overview.hidden=true;overview.setAttribute('aria-label','Resumen de los últimos 28 días');const list=element('ul');const controls=element('div');const open=element('button','Consultar actividades');const more=element('button','Ver anteriores');const close=element('button','Cerrar consulta');
  for(const b of [open,more,close])b.type='button';controls.append(open,more,close);section.append(h,intro,status,overview,list,controls);
  function render(v){list.replaceChildren();overview.replaceChildren();overview.hidden=!v.overview;
    if(v.overview){const o=v.overview;overview.append(element('h4','Últimos 28 días'),element('strong',`${o.count} ${o.count===1?'actividad':'actividades'} · ${duration(o.activeMs)}`),element('p',`${rangeDate.format(new Date(o.fromMs))} – ${rangeDate.format(new Date(o.toMs))} · hora de Chile`),element('p','Suma de registros compartidos, no del total de actividad física ni de sesiones prescritas. Pueden existir actividades solapadas.'));if(o.sports.length){const groups=element('dl');for(const item of [...o.sports].sort((a,b)=>b.count-a.count||b.activeMs-a.activeMs||a.sport.localeCompare(b.sport))){groups.append(element('dt',sports[item.sport]),element('dd',`${item.count} · ${duration(item.activeMs)}`));}overview.append(groups);}else overview.append(element('p','Sin actividades compartidas en este período.'));}
    const texts={idle:'Consulta bajo demanda.',loading:'Consultando actividades…',unavailable:'Consulta no disponible o sin autorización vigente.',error:'No se pudo confirmar la consulta. Puedes volver a intentarlo.',expired:'Consulta caducada. Vuelve a consultar para confirmar el acceso.',empty:'No hay actividades compartidas en esta página.',ready:!includeOverview||v.overview?'Actividades compartidas · información registrada por el cliente.':'Actividades compartidas · página de historial. Vuelve al inicio para consultar nuevamente el resumen.'};status.textContent=texts[v.status];section.setAttribute('aria-busy',String(v.status==='loading'));open.disabled=v.status==='loading';open.textContent=v.status==='error'?'Reintentar consulta':v.status==='ready'?'Volver al inicio':'Consultar actividades';more.hidden=!v.more;close.hidden=['idle','unavailable','expired'].includes(v.status);
    for(const row of v.rows){const li=element('li');li.append(element('strong',sports[row.sport]),element('p',`${date.format(new Date(row.endedAt))} · ${duration(row.activeMs)}`));if(['running','walking','cycling'].includes(row.sport)){li.append(element('p',row.distanceMeters===null?'Distancia no registrada':`${km.format(row.distanceMeters/1000)} km${row.gpsPartial?' · registro parcial':''}`));if(row.distanceMeters===null&&row.gpsPartial)li.append(element('p','Registro GPS parcial'));const rate=freeActivityCoachRecordedRate(row);if(rate)li.append(element('p',rate));}list.append(li);}}
  let hidden=scope.document.visibilityState!=='visible';
  const reader=createFreeActivityCoachReader({getScope:()=>hidden?null:getScope(),subscribeScope,read,onState:render,timeoutMs,includeOverview});
  const visibility=()=>{hidden=scope.document.visibilityState!=='visible';reader.invalidate();};const pagehide=()=>{hidden=true;reader.invalidate();};const pageshow=()=>{visibility();};
  open.addEventListener('click',()=>void reader.open());more.addEventListener('click',()=>void reader.next());close.addEventListener('click',reader.close);
  scope.document.addEventListener('visibilitychange',visibility);scope.addEventListener('pagehide',pagehide);scope.addEventListener('pageshow',pageshow);
  root.append(section);reader.invalidate();return Object.freeze({open:()=>reader.open(),destroy(){reader.destroy();scope.document.removeEventListener('visibilitychange',visibility);scope.removeEventListener('pagehide',pagehide);scope.removeEventListener('pageshow',pageshow);section.remove();}});
}
