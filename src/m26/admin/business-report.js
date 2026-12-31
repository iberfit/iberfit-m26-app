// IBERFIT internal management report: aggregate projection only, no names,
// identifiers, health data, private notes or additional backend access.
import {adminCan,ADMIN_CAPABILITIES as C} from './permission-policy.js';
import {adminCollection} from './admin-state.js';
import {coachCapacityEvidence,coachLoadDisplayEvidence} from './command-center.js';
import {buildCoachWeeklyCapacity,coachCapacityWeek} from './coach-capacity.js';
import {parseCivilDate} from '../domain/civil-date.js';
import {deriveAdminOperationsTriage} from './operation-triage.js';
import {trainingServiceEvidence} from '../domain/training-service.js';
const count=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
const esc=v=>String(v??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const row=(label,value,note='')=>Object.freeze({label,value:count(value),note});
const numericMetric=(value)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
// Preserve backend values without guessing their scale or interpreting
// the current visible client roster as a historical cohort.
export function businessOverview(report){
 if(!report)return Object.freeze({});
 return report.overview||Object.freeze({});
}
function weeklyTeamRows(state,unique,duplicates,validTime){
 const admin=state.admin;
 const week=validTime?coachCapacityWeek(validTime,admin.organization?.timezone||'America/Santiago'):null;
 const availability=state.collections?.coachAvailability,appointments=state.collections?.appointments;
 const sourceReady=Boolean(week&&Array.isArray(availability)&&Array.isArray(appointments));
 const models=sourceReady?[...unique.keys()].filter(id=>!duplicates.has(id)).map(coachId=>
  buildCoachWeeklyCapacity({coachId,availability,appointments,now:validTime,timeZone:week.timeZone})):null;
 const measured=models?.filter(model=>model?.validSlots===true&&model.capacityMinutes>0)||[];
 const evidence=measured.map(weeklyCapacity=>coachLoadDisplayEvidence({weeklyCapacity}));
 const measuredMinutes=key=>{
  if(!measured.length||measured.some(m=>!Number.isFinite(m[key])||m[key]<0))return null;
  const sum=Math.round(measured.reduce((total,m)=>total+m[key],0));
  return Number.isSafeInteger(sum)?sum:null;
 };
 return [{title:'Ocupación semanal · agenda visible',rows:[
  row('Entrenadores con capacidad semanal configurada',models?measured.length:null),
  row('Sin capacidad semanal cuantificable',models?models.length-measured.length:null),
  row('Entre 85% y menos de 100% de ocupación identificada',models?evidence.filter(x=>x.status==='near').length:null),
  row('Al 100% o superior de ocupación identificada',models?evidence.filter(x=>x.status==='full').length:null),
  row('Con citas identificadas en días sin horario',models?models.filter(m=>m?.validSlots===true&&m.days.some(d=>d.minutes===0&&d.occupiedMinutes>0)).length:null),
  row('Entrenadores con citas fuera de tramos configurados',measured.length?measured.filter(m=>m.outsideScheduleMinutes>0).length:null,'Solo agenda visible con horario verificable.'),
  row('Entrenadores con tiempo sin clasificación horaria',measured.length?measured.filter(m=>m.scheduleUnclassifiedMinutes>0).length:null),
  row('Entrenadores con citas coincidentes',models?models.filter(m=>m?.overlapMinutes>0).length:null,'No confirma una doble reserva ni modifica la agenda.')
 ],note:week?'Semana '+week.from+' a '+week.through+' · No certifica huecos libres ni horas trabajadas.':'Sin fecha de corte válida no se calcula la ocupación semanal.'},{title:'Tiempo operativo · agenda visible',note:'Perfiles con horario cuantificable; las citas visibles no certifican horas trabajadas.',rows:[
  row('Capacidad semanal configurada · minutos',measuredMinutes('capacityMinutes'),'Suma de perfiles con horario cuantificable. No son horas trabajadas.'),
  row('Citas dentro de horario · minutos identificados',measuredMinutes('insideScheduleMinutes'),'Solo tramos clasificados de esos perfiles; no certifica cobertura completa.'),
  row('Citas fuera de horario · minutos identificados',measuredMinutes('outsideScheduleMinutes')),
  row('Tiempo de citas sin clasificación horaria · minutos',measuredMinutes('scheduleUnclassifiedMinutes')),
]}];
}
export function buildBusinessReport(state,clients=[]){
 const admin=state?.admin;
 if(state?.identity?.role!=='admin'||!adminCan(admin,C.ANALYTICS_READ))return null;
 const rawTime=admin.serverTime,instant=typeof rawTime==='string'&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/u.test(rawTime)&&parseCivilDate(rawTime.slice(0,10))?new Date(rawTime):null;
 const validTime=instant&&Number.isFinite(instant.getTime())?instant:null;
 const groups=[];
 const total=count(admin.analytics?.activeClients);
 const overview={activeClients:total,evaluatedWithoutTraining:null,averageAdherence:numericMetric(admin.analytics?.averageAdherence),churn30d:numericMetric(admin.analytics?.churn30d),conversionRate:numericMetric(admin.analytics?.conversionRate)};
 groups.push({title:'Servicio · dato del backend',rows:[row('Clientes activos',total,'Indicador recibido de analítica; no se sustituye por un cero local.')]});
 if(adminCan(admin,C.CLIENT_LIFECYCLE_READ)){
  const byId=new Map(),conflicts=new Set();
  for(const c of Array.isArray(clients)?clients:[]){
   const id=typeof c?.id==='string'?c.id.trim():'';
   if(!id)continue;
   if(byId.has(id)){conflicts.add(id);continue;}byId.set(id,c);
  }
  const visible=[...byId].filter(([id])=>!conflicts.has(id)).map(([,c])=>c);
  const serviceRecords=visible.map(client=>({client,status:trainingServiceEvidence(client)}));
  const active=serviceRecords.filter(row=>row.status==='active').map(row=>row.client);
  const paused=serviceRecords.filter(row=>row.status==='paused').map(row=>row.client);
  const noTraining=serviceRecords.filter(row=>['none','ended'].includes(row.status)).map(row=>row.client);
  const unknown=serviceRecords.filter(row=>row.status===null).length;
  overview.evaluatedWithoutTraining=noTraining.filter(c=>c.experience?.readiness?.iriConfirmed===true).length;
  const rs=[row('Expedientes visibles sin duplicados',visible.length),row('En entrenamiento activo',active.length),row('En pausa',paused.length),row('Evaluados sin entrenamiento activo',overview.evaluatedWithoutTraining),row('Duplicados excluidos',conflicts.size),row('Estado de servicio sin verificar',unknown,'No se presume entrenamiento activo cuando el estado falta o es contradictorio.')];
  if(adminCan(admin,C.ASSIGNMENT_READ))rs.push(
    row('Activos sin Coach en registros visibles',active.filter(c=>Array.isArray(c.assignments)&&!c.assignments.length).length),
    row('Activos con asignación sin verificar',active.filter(c=>!Array.isArray(c.assignments)).length)
  );
  for(const [stage,label] of [['onboarding','Altas en incorporación'],['evaluation','En etapa de evaluación'],['planning','En etapa de planificación'],['scheduling','En etapa de programación']])rs.push(row(label,active.filter(c=>c.experience?.stage===stage).length));
  rs.push(row('Activos sin etapa informada',active.filter(c=>!c.experience?.stage).length));
  groups.push({title:'Recorrido y cobertura · expedientes visibles',rows:rs});
 }
 if(adminCan(admin,C.ASSIGNMENT_READ)){
  const coaches=adminCollection(state,'coachProfiles');
  const unique=new Map(),duplicates=new Set();
  for(const c of coaches){const id=String(c.userId||c.id||'').trim();if(!id)continue;if(unique.has(id))duplicates.add(id);else unique.set(id,c);}
  const capacity=[...unique].filter(([id])=>!duplicates.has(id)).map(([,c])=>coachCapacityEvidence(c));
  const known=capacity.filter(c=>c.loadRatio!==null);
  groups.push({title:'Capacidad del equipo · registros anteriores',note:'Horas asignadas de registro anterior; no equivalen a la ocupación semanal.',rows:[row('Perfiles Coach sin duplicados',capacity.length),row('Capacidad cuantificable',known.length),row('Sin capacidad cuantificable',capacity.length-known.length),row('Entre 85% y menos de 100%',known.filter(c=>c.loadRatio>=.85&&c.loadRatio<1).length),row('Al 100% o superior',known.filter(c=>c.loadRatio>=1).length)]});
  if(adminCan(admin,C.APPOINTMENT_MANAGE_GLOBAL))groups.push(...weeklyTeamRows(state,unique,duplicates,validTime));
 }
 if(adminCan(admin,C.OPERATION_READ)){
  const t=deriveAdminOperationsTriage({tasks:adminCollection(state,'operationalTasks'),now:validTime||new Date(),timeZone:admin.organization?.timezone||'America/Santiago'});
  groups.push({title:'Control operativo · registros visibles',rows:[row('Incidencias abiertas verificadas',t.open.length),row('Prioridad alta o crítica',t.open.filter(x=>x.priorityRank<=1).length),row('Vencidas',validTime?t.open.filter(x=>x.overdue).length:null,'Sin fecha de corte del servidor no se calcula vencimiento.'),row('Pendientes de verificación',t.unverifiedCount)]});
 }
 return Object.freeze({asOf:validTime?validTime.toISOString():null,overview:Object.freeze(overview),groups:Object.freeze(groups.map(g=>Object.freeze({...g,rows:Object.freeze(g.rows)}))),scope:'Registros visibles según permisos; no certifica cobertura de toda la organización.'});
}
export function renderBusinessReportContent(report){
 if(!report)return '';
 const table=report.groups.map(g=>'<section class="m26-business-group"><h3>'+esc(g.title)+'</h3>'+(g.note?'<p class="m26-business-scope">'+esc(g.note)+'</p>':'')+'<dl>'+g.rows.map(r=>'<div><dt>'+esc(r.label)+(r.note?'<small>'+esc(r.note)+'</small>':'')+'</dt><dd>'+esc(r.value===null?'Sin datos':r.value)+'</dd></div>').join('')+'</dl></section>').join('');
 return '<p class="m26-business-scope">'+esc(report.scope)+' Fecha de corte del servidor: '+esc(report.asOf??'no disponible')+'.</p>'+table+'<p class="m26-business-scope">Los estados operativos no equivalen a abandono, impago, resultados de salud ni tasas históricas. No contiene expedientes individuales.</p><section class="m26-business-group"><h3>Indicadores económicos e históricos</h3><p class="m26-business-scope">Ingresos, facturación, rentabilidad y renovaciones requieren registros financieros y de contratación verificables. La retención y la conversión históricas requieren períodos y cohortes confirmados. Este informe no los estima a partir de estados actuales.</p></section>';
}
export function buildBusinessReportHtml(report){
 if(!report)throw Error('M26_BUSINESS_REPORT_FORBIDDEN');
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>IBERFIT · Informe de dirección</title><meta name="robots" content="noindex,nofollow,noarchive"><link rel="stylesheet" href="/m26/business-report.css?v=elite-1"></head><body><button id="print" type="button">Imprimir / guardar PDF</button><header><p>IBERFIT · USO INTERNO</p><h1>Informe de dirección</h1>Gestión del servicio y capacidad operativa</header>'+renderBusinessReportContent(report)+'<footer>IBERFIT · Informe agregado de consulta interna, no archivado ni firmado.</footer></body></html>';
}
export function openBusinessReport(report,scope=globalThis){
 const origin=scope.location?.origin;
 if(!origin||!/^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin))throw Error('M26_BUSINESS_REPORT_ORIGIN_INVALID');
 const html=buildBusinessReportHtml(report).replace('href="/m26/business-report.css','href="'+origin+'/m26/business-report.css');
 const w=scope.open?.('about:blank','_blank');
 if(!w)throw Error('M26_BUSINESS_REPORT_POPUP_BLOCKED');
 try{
  w.opener=null;
  // Parse the escaped, internally generated report in an inert document and
  // import its DOM into the user-opened window; never stream executable HTML.
  const parsed=new scope.DOMParser().parseFromString(html,'text/html');
  const doc=w.document;
  const root=doc.importNode(parsed.documentElement,true);
  if(!root.querySelector('#print'))throw Error('M26_BUSINESS_REPORT_PRINT_CONTROL_MISSING');
  const doctype=doc.implementation.createDocumentType('html','','');
  doc.replaceChildren(doctype,root);
  doc.getElementById('print').addEventListener('click',()=>w.print());
  return true;
 }catch(e){w.close?.();throw e;}
}
