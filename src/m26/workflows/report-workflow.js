import {buildPeriodProgressEvidence} from '../engagement/progress-hub.js';
import {reportCivilDate,isWithinCivilPeriod,parseDateValue,observedCivilDayRuns} from '../domain/civil-date.js';
import {resolveSantiagoLocalInstant} from '../domain/dated-training-occurrences.js';
import {openEvolutionReportPreview,narrativeText} from './evolution-report-document.js';
import {buildPrivateReportDetail,buildStrengthHistoryIndex,strengthPeriodEvidence} from './report-private-detail.js';
import {buildTrainingCalendarEvidence,readDatedTrends,buildWellbeingBundle,WELLBEING_BUNDLE_LABEL,wellbeingBundleDescription} from './report-trend-contract.js';
import {buildReportCycleObjective,cycleObjectiveEvidence,cycleMeasuredGoalEvidence,cycleGoalReviewEvidence} from './report-cycle-objective.js';
import {buildReassessmentReview,reassessmentReviewEvidence} from './report-reassessment-evidence.js';
import {PROFESSIONAL_REPORT_SELECTION_MARKER,PROFESSIONAL_REPORT_TYPES,professionalReportSelectionSnapshot,professionalReportSelectionRows,professionalReassessmentSelectionPreview,buildProfessionalReassessmentDraftPreview,clearProfessionalReportSelection} from '../domain/professional-followup.js';
import {createM26Id} from '../platform/id.js';
import {confirmedSessionExecutionsForClient,sessionExecutionId,sessionExecutionCompletionDate} from '../domain/session-execution-truth.js';
import {IRI_INITIAL_DIAGNOSTIC_KIND,selectInitialIriBaseline,initialIriMeasurementDate} from './iri-2-longitudinal.js';
import {evidenceNumber} from '../domain/evidence-signal.js';
import {buildPostSessionSportEvidence,periodSportEvidence} from './report-sport-evidence.js';
import {buildPlanExecutionSummary} from '../engagement/progress-engine.js';

const SAFE_ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const DAY_MS=86_400_000;
const PREMIUM_TYPES=new Set(['iri','post-session','weekly','monthly','reassessment','quarterly','year-in-iberfit']);
export const PREMIUM_REPORT_MODEL_VERSION='iri2-premium-report-v1';
export const PREMIUM_REPORT_TYPES=Object.freeze([
  Object.freeze({id:'iri',label:'Diagnóstico IRI',cadence:'evaluación'}),
  Object.freeze({id:'post-session',label:'Informe post-sesión',cadence:'sesión'}),
  Object.freeze({id:'weekly',label:'Resumen semanal de entrenamiento',cadence:'semanal'}),
  Object.freeze({id:'monthly',label:'Informe mensual',cadence:'mensual'}),
  Object.freeze({id:'reassessment',label:'Informe de reevaluación',cadence:'reevaluación'}),
  Object.freeze({id:'quarterly',label:'Informe trimestral',cadence:'trimestral'}),
  Object.freeze({id:'year-in-iberfit',label:'Tu año en IBERFIT',cadence:'anual'}),
]);

function cleanText(value,max){return String(value||'').trim().replace(/\s+/g,' ').slice(0,max);}
function safeId(value){const id=String(value||'').trim();return SAFE_ID.test(id)?id:null;}
function validDate(value){const text=String(value||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return null;const date=new Date(`${text}T00:00:00Z`);if(!Number.isFinite(date.getTime()))return null;return date.toISOString().slice(0,10)===text?text:null;}
function reportType(value){const type=String(value||'').trim();return PREMIUM_TYPES.has(type)?type:null;}
function evidenceRows(value){return Object.freeze((Array.isArray(value)?value:[]).slice(0,12).map((item)=>Object.freeze({label:cleanText(item?.label,120),text:cleanText(item?.text,500),source:cleanText(item?.source,120),quality:cleanText(item?.quality,80)})).filter((item)=>item.label&&item.text&&item.source));}
function recordBody(record={}){return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:record||{};}
function recordValue(record,...keys){const source=recordBody(record);for(const key of keys){const candidate=record?.[key]??source?.[key];if(candidate!==undefined&&candidate!==null&&candidate!=='')return candidate;}return null;}
function clientOf(record){return String(recordValue(record,'clientId','client_id')||'').trim();}
function recordsForClient(state,key,clientId){return (state?.collections?.[key]||[]).filter((record)=>clientOf(record)===String(clientId||''));}
function civil(value){const match=String(value||'').trim().match(/^(\d{4}-\d{2}-\d{2})/);if(!match)return null;const date=new Date(`${match[1]}T00:00:00Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===match[1]?match[1]:null;}
function recordDate(record){return civil(recordValue(record,'completedAt','completed_at','executedAt','executed_at','assessmentDate','assessment_date','evaluatedAt','evaluated_at','startAt','start_at','scheduledAt','scheduled_at','date','createdAt','created_at'));}
function timestamp(date){return date?new Date(`${date}T00:00:00Z`).getTime():NaN;}
// A database row creation/plan date is not evidence that a workout happened.
// The canonic execution table may store its actual date inside summary.completedAt.
function executionDate(record){return reportCivilDate(sessionExecutionCompletionDate(record));}
function sortNewest(records,dateOf=recordDate){return [...records].sort((a,b)=>(timestamp(dateOf(b))||0)-(timestamp(dateOf(a))||0));}
function uniqueConfirmedExecutions(records){const seen=new Set();return records.map(record=>({record,day:timestamp(executionDate(record))||0,instant:parseDateValue(sessionExecutionCompletionDate(record))?.getTime()||0})).sort((a,b)=>b.day-a.day||b.instant-a.instant).filter(({record})=>{const id=sessionExecutionId(record);if(!id)return true;if(seen.has(id))return false;seen.add(id);return true;}).map(({record})=>record);}
function dateOffset(endDate,days){const time=timestamp(endDate);if(!Number.isFinite(time))return null;return new Date(time-(Math.max(1,days)-1)*DAY_MS).toISOString().slice(0,10);}
function inWindow(record,start,end){const date=executionDate(record);return Boolean(date&&date>=start&&date<=end);}
function objectiveMeasurement(candidate){if(candidate===null||candidate===undefined||candidate==='')return false;if(Array.isArray(candidate))return candidate.some(objectiveMeasurement);if(typeof candidate==='object')return Object.values(candidate).some(objectiveMeasurement);if(typeof candidate==='number')return Number.isFinite(candidate);if(typeof candidate==='string')return evidenceNumber(candidate)!==null;return false;}
function iriCoverage(record){if(!record)return 0;const finalHr=recordValue(record,'stepFinalHr','step_final_hr'),oneMinuteHr=recordValue(record,'stepOneMinuteHr','step_one_minute_hr');const cardio=evidenceNumber(finalHr,{min:1,max:300})!==null&&evidenceNumber(oneMinuteHr,{min:1,max:300})!==null;const composition=objectiveMeasurement(recordValue(record,'bodyComposition','body_composition'));const strength=objectiveMeasurement(recordValue(record,'strengthPatterns','strength_patterns'));return [cardio,composition,strength].filter(Boolean).length;}
function evidence(label,value,source,quality='confirmada'){return Object.freeze({label,text:cleanText(value,500),source,quality});}
function normalizedRevision(value){if(value===null||value===undefined||value==='')return null;const revision=Number(value);return Number.isInteger(revision)&&revision>=0?revision:null;}
function confirmedActivitySeries(executions,start,end,spanDays){
  if(!start||!end||!Number.isInteger(spanDays)||spanDays<1)return Object.freeze([]);
  const last=timestamp(end),firstDate=timestamp(start);
  if(!Number.isFinite(last)||!Number.isFinite(firstDate)||last<firstDate)return Object.freeze([]);
  const counts=new Map();
  for(const record of executions){const date=executionDate(record);if(!date||date<start||date>end)continue;const bucket=Math.floor((timestamp(date)-firstDate)/(spanDays*DAY_MS));counts.set(bucket,(counts.get(bucket)||0)+1);}
  const buckets=[];
  for(let since=firstDate;since<=last;since+=spanDays*DAY_MS){
    const until=Math.min(last,since+(spanDays-1)*DAY_MS);
    const fromDate=new Date(since).toISOString().slice(0,10);
    const toDate=new Date(until).toISOString().slice(0,10);
    buckets.push(Object.freeze({
      from:fromDate,to:toDate,
      count:counts.get(buckets.length)||0,
    }));
  }
  return Object.freeze(buckets);
}
function reportModel({id,label,ready,reason,periodStart,periodEnd,title,summary,conclusions,recommendations,evidence=[],assessmentId=null,assessmentRevision=null,sourceType=null,sourceId=null,activitySeries=[]}){return Object.freeze({id,label,status:ready?'ready':'insufficient-data',ready:Boolean(ready),reason:ready?null:cleanText(reason,500),periodStart:periodStart||null,periodEnd:periodEnd||null,title:cleanText(title,140),summary:narrativeText(summary,2500),conclusions:narrativeText(conclusions,2500),recommendations:narrativeText(recommendations,2500),evidence:Object.freeze(evidence),assessmentId:assessmentId?String(assessmentId):null,assessmentRevision:normalizedRevision(assessmentRevision),sourceType,sourceId,activitySeries:Object.freeze(activitySeries),coachComment:'',coachCommentLabel:'Comentario del entrenador',dataPolicy:'canonical-only'});}
function iriId(record){return recordValue(record,'id');}
function sessionLabel(record){return cleanText(recordValue(record,'title','name','nombre')||'Sesión IBERFIT',120);}
function trimTrailingPeriods(value){let end=value.length;while(end>0&&value.charCodeAt(end-1)===46)end--;return value.slice(0,end);}
function narrative(parts){return parts.filter(Boolean).join(' ');}
function elitePeriodEvidence(rows,signals,sessions,start,clientId,objective,strength=null,plan=null,end=null){
  const days=[...new Set(sessions.map(executionDate).filter(Boolean))].sort((a,b)=>a<b?-1:a>b?1:0);
  const weeks=[...new Set(days.map(d=>Math.floor((timestamp(d)-timestamp(start))/(7*DAY_MS))))].sort((a,b)=>a-b);
  let longest=0,run=0,previous=-2;for(const w of weeks){run=w===previous+1?run+1:1;longest=Math.max(run,longest);previous=w;}
  const result=[...rows];
  const strengthAt=result.findIndex(row=>row.label==='Fuerza'&&row.source==='sessionExecutions');
  if(strength&&strengthAt>=0){const existing=result[strengthAt],combined=existing.text+'. '+strength.text;if(combined.length<=500)result[strengthAt]=Object.freeze({...existing,text:combined});}
  const annual=rows.some(row=>row.label==='Sesiones del último año');
  const calendar=annual&&days.length?buildTrainingCalendarEvidence(days,start,new Date(timestamp(start)+364*DAY_MS).toISOString().slice(0,10)):null;
  if(calendar&&result.length<12)result.push(calendar);
  else if(days.length&&result.length<12){
    const dailyRun=observedCivilDayRuns(days).reduce((best,run)=>!best||run.days>best.days?run:best,null);
    const dailyText=dailyRun&&dailyRun.days>=5?' Secuencia observada: '+dailyRun.days+' días consecutivos con entrenamiento confirmado ('+dailyRun.periodStart+' a '+dailyRun.periodEnd+'). Revisar recuperación; los registros no demuestran ausencia de descanso.':'';
    result.push(evidence('Hitos de continuidad',weeks.length+' bloques semanales con entrenamiento confirmado; '+longest+' consecutivos. Primer día: '+days[0]+'; último: '+days.at(-1)+'. Bloques de hasta 7 días desde el inicio del periodo; el último puede ser parcial.'+dailyText,'sessionExecutions'));
  }
  const rawTrends=signals[0]?.trends??[];
  const bundle=end?buildWellbeingBundle(rawTrends,start,end):null;
  const trends=bundle?[bundle,...rawTrends.filter(row=>row.source!=='checkins')]:rawTrends;
  const sports=periodSportEvidence(sessions,{clientId});
  // Base evidence, calendar and at least one observed trend retain priority.
  // Objective is optional within the existing signed twelve-row contract.
  const goal=cycleObjectiveEvidence(objective),measuredGoal=cycleMeasuredGoalEvidence(objective),goalReview=cycleGoalReviewEvidence(objective);
  const optional=[...(goal?[goal]:[]),...(goalReview?[goalReview]:[]),...(measuredGoal?[measuredGoal]:[]),...(strength&&strengthAt<0?[strength]:[]),...(plan&&!result.some(row=>row.label==='Plan frente a ejecución')?[plan]:[]),...sports];
  const reserve=Math.min(trends.length,Math.max(0,12-result.length));
  const selected=optional.slice(0,Math.max(0,12-result.length-reserve));
  result.push(...selected,...trends.slice(0,Math.max(0,12-result.length-selected.length)));
  if(selected.length<optional.length||trends.some(row=>!result.includes(row))){
    const index=result.findIndex(row=>row.label==='Periodo anterior equivalente');
    if(index>=0){const row=result[index],notice=' El documento sintetiza las señales disponibles; el detalle profesional conserva el contexto adicional.';if(row.text.length+notice.length<=500)result[index]=Object.freeze({...row,text:row.text+notice});}
  }
  return result;
}
// Evidence-driven editorial prompts for review, never automatic prescriptions.
function periodEditorial(sessions,signals,comparisonRow,start,end){
  const days=new Set(sessions.map(executionDate).filter(Boolean)).size;
  const latest=sessions[0],byId=new Set(signals.map(row=>row.id));
  const consistency=signals.find(r=>r.id==='consistency'),volume=signals.find(r=>r.id==='volume')||signals.find(r=>r.id==='strength-volume');
  const wellbeing=readDatedTrends(signals[0]?.trends??[],start,end).filter(t=>t.unit==='/10').sort((a,b)=>b.total-a.total||a.label.localeCompare(b.label))[0];
  const fmt=n=>n.toLocaleString('es-CL',{maximumFractionDigits:2});
  const prompts=[
    byId.has('consistency')?'Revisar las citas cumplidas y las pendientes de aclaración, sin equiparar entrenamiento autónomo con una ausencia.':'Acordar una frecuencia sostenible y registrar los compromisos programados antes de valorar la adherencia.',
    byId.has('strength')||volume?'Contrastar las exposiciones comparables con la técnica y el esfuerzo antes de decidir cambios de carga.':'Conservar las variantes, unidades y condiciones de los ejercicios para que la próxima comparación sea interpretable.',
    byId.has('wellbeing')?'Conversar sobre los registros de bienestar y su contexto antes de ajustar el siguiente bloque.':'Completar el seguimiento de bienestar cuando sea pertinente para interpretar el entrenamiento.',
  ];
  return Object.freeze({
    context:latest?`Entrenamiento confirmado en ${days} día${days===1?'':'s'} distintos. Última sesión: ${sessionLabel(latest)} (${executionDate(latest)}).`:'',
    conclusions:narrative([
      consistency?trimTrailingPeriods(consistency.evidence)+'. Esta es la referencia para conversar sobre el compromiso acordado.':`Se registran entrenamientos en ${days} día${days===1?'':'s'} distintos. Sin un plan comparable no se puede cuantificar la adherencia.`,
      volume?trimTrailingPeriods(volume.evidence)+'. Conviene contrastar estos grupos con la planificación y el esfuerzo.':byId.has('strength')?'Hay ejercicios con exposiciones comparables; revisar técnica, carga y esfuerzo antes de interpretar cambios de rendimiento.':'Todavía no hay una base comparable suficiente para interpretar cambios de rendimiento.',
      wellbeing?`${wellbeing.label}: ${fmt(wellbeing.points[0].value)}/10 el ${wellbeing.points[0].date} y ${fmt(wellbeing.points.at(-1).value)}/10 el ${wellbeing.points.at(-1).date} (medias diarias; ${wellbeing.total} días con medición). Son respuestas registradas, no una explicación causal ni una valoración clínica.`:byId.has('wellbeing')?'Los registros de bienestar ayudan a contextualizar la recuperación y la siguiente etapa.':'',
      comparisonRow?.text?trimTrailingPeriods(comparisonRow.text)+'.':'No hay una comparación histórica documentada.'
    ]),
    recommendations:narrative(prompts),
    evidence:latest?[evidence('Días con entrenamiento confirmado',String(days),'sessionExecutions'),evidence('Última sesión confirmada',`${sessionLabel(latest)} · ${executionDate(latest)}`,'sessionExecutions')]:[],
  });
}

export function buildPremiumReportPortfolio(state,clientId,{now=new Date()}={}){
  if(!clientId)return Object.freeze([]);
  const end=reportCivilDate(new Date(now));
  if(!end)throw new Error('M26_REPORT_NOW_INVALID');
  const executions=uniqueConfirmedExecutions(confirmedSessionExecutionsForClient(state,clientId,{requireCompleted:true,requireDate:false})).filter(record=>isWithinCivilPeriod(sessionExecutionCompletionDate(record),'0001-01-01',end,now));
  // The first confirmed initial assessment is the diagnostic baseline.
  // A more recent assessment of type "inicial" must not silently replace it.
  const latestIri=selectInitialIriBaseline(state?.collections?.iriAssessments,clientId,{now});
  const latestExecution=executions[0]||null;
  const latestIriDate=reportCivilDate(initialIriMeasurementDate(latestIri));
  const latestSessionDate=executionDate(latestExecution);
  const assessmentId=iriId(latestIri);
  const assessmentRevision=normalizedRevision(recordValue(latestIri,'revision'));
  const coverage=iriCoverage(latestIri);
  const weeklyStart=dateOffset(end,7);
  const monthlyStart=dateOffset(end,30);
  const quarterlyStart=dateOffset(end,90);
  const yearlyStart=dateOffset(end,365);
  const weeklySessions=executions.filter((record)=>inWindow(record,weeklyStart,end));
  const monthlySessions=executions.filter((record)=>inWindow(record,monthlyStart,end));
  const quarterlySessions=executions.filter((record)=>inWindow(record,quarterlyStart,end));
  const yearlySessions=executions.filter((record)=>inWindow(record,yearlyStart,end));
  // Each report consumes its own bounded evidence; a 28-day dashboard is
  // not a source for a 30-, 90- or 365-day document.
  const evidenceFor=(days,sessions)=>sessions.length?buildPeriodProgressEvidence(state,clientId,{now,days})
    .filter(pillar=>pillar.status!=='insufficient'&&pillar.id!=='activity'&&pillar.source!=='wearableDailySummaries'):[];
  const strengthHistory=executions.length?buildStrengthHistoryIndex(state,clientId,{now}):[];
  const strengthFor=start=>strengthPeriodEvidence(strengthHistory,start,end);
  const planFor=(days,sessions)=>{
    if(!sessions.length)return null;
    const plan=buildPlanExecutionSummary(state,clientId,{now,days,civilPeriod:true,requireSnapshot:true});
    return plan?.comparedSessions>0?evidence('Plan frente a ejecución',plan.summary+' · '+plan.unresolvedPlannedSets+' series previstas sin resolución · '+plan.unmatchedExecutions+' sin prescripción comparable · '+plan.coordinateSessions+' con correspondencia revisada · '+plan.unverifiedSessions+' con recuento descriptivo · '+plan.unlinkedRecordedSets+' registros sin vínculo · '+plan.excludedRows+' excluidos. No acredita logro del objetivo.','sessionExecutions',plan.quality):null;
  };
  const weeklyEvidence=evidenceFor(7,weeklySessions);
  const monthlyEvidence=evidenceFor(30,monthlySessions);
  const quarterlyEvidence=evidenceFor(90,quarterlySessions);
  const yearlyEvidence=evidenceFor(365,yearlySessions);
  function comparison(start,days,current){
    const priorEnd=dateOffset(start,2),priorStart=dateOffset(priorEnd,days);
    const previous=executions.filter(record=>inWindow(record,priorStart,priorEnd)).length;
    const cutoff=' Comparación del historial disponible; el día de corte puede estar aún en curso.';
    if(!previous)return evidence('Periodo anterior equivalente',`${priorStart} a ${priorEnd}: sin ejecuciones confirmadas en los registros disponibles; no se puede afirmar inactividad ni calcular variación.${cutoff}`,'sessionExecutions','limitada');
    const delta=current-previous;
    return evidence('Periodo anterior equivalente',`${priorStart} a ${priorEnd}: ${previous} ${previous===1?'sesión confirmada':'sesiones confirmadas'}; periodo actual: ${current} (${delta>0?'+':''}${delta}). Diferencia de registros, no de rendimiento ni de adherencia.${cutoff}`,'sessionExecutions');
  }
  const monthlyComparison=comparison(monthlyStart,30,monthlySessions.length);
  const quarterlyComparison=comparison(quarterlyStart,90,quarterlySessions.length);
  const yearlyComparison=comparison(yearlyStart,365,yearlySessions.length);
  const monthlyEditorial=periodEditorial(monthlySessions,monthlyEvidence,monthlyComparison,monthlyStart,end);
  const quarterlyEditorial=periodEditorial(quarterlySessions,quarterlyEvidence,quarterlyComparison,quarterlyStart,end);
  const yearlyEditorial=periodEditorial(yearlySessions,yearlyEvidence,yearlyComparison,yearlyStart,end);
  const datedHistory=executions.map(executionDate).filter(Boolean).sort();
  const historyDays=datedHistory.length?Math.floor((timestamp(end)-timestamp(datedHistory[0]))/DAY_MS)+1:0;
  // A confirmed shell without measured domains is not a releasable IRI diagnosis.
  const iriReady=Boolean(latestIri&&latestIriDate&&coverage>0);
  const iriReport=reportModel({id:'iri',label:'Diagnóstico IRI',ready:iriReady,reason:'Se necesita una evaluación IRI inicial confirmada con alguna medición objetiva registrada para generar este documento.',periodStart:latestIriDate,periodEnd:latestIriDate,assessmentId,assessmentRevision,sourceType:'iri_assessment',sourceId:assessmentId||null,title:'Diagnóstico IRI',summary:iriReady?`Evaluación IRI confirmada el ${latestIriDate}, con evidencia objetiva registrada en ${coverage} de 3 dominios.`:'',conclusions:iriReady?'El informe conserva únicamente los dominios medidos y mantiene como no evaluado cualquier dominio sin evidencia confirmada.':'',recommendations:iriReady?'Revisar el diagnóstico IRI confirmado y definir los próximos pasos de entrenamiento según los resultados registrados.':'',evidence:iriReady?[evidence('Cobertura objetiva',`${coverage} de 3 dominios registrados`,'iriAssessments')]:[]});
  const postReady=Boolean(latestExecution&&latestSessionDate&&sessionExecutionId(latestExecution));
  const postMetrics=postReady?buildPostSessionSportEvidence(latestExecution,{clientId}):[];
  const postReport=reportModel({id:'post-session',label:'Informe post-sesión',ready:postReady,reason:'Se necesita al menos una ejecución de sesión confirmada e identificable.',periodStart:latestSessionDate,periodEnd:latestSessionDate,sourceType:'session_execution',sourceId:latestExecution?sessionExecutionId(latestExecution):null,title:latestExecution?`Post-sesión · ${sessionLabel(latestExecution)}`:'Informe post-sesión',summary:postReady?`Sesión confirmada el ${latestSessionDate}: ${sessionLabel(latestExecution)}. El documento se limita a la evidencia registrada en la ejecución.${postMetrics.length?' Datos realizados: '+postMetrics.slice(0,3).map(row=>`${row.label}: ${row.text}`).join('; ')+'.':''}`:'',conclusions:postReady?(postMetrics.length?`Se dispone de ${postMetrics.length} ${postMetrics.length===1?'registro de evidencia':'registros de evidencia'} de esta ejecución. Son resultados observados, no objetivos prescritos ni una valoración automática del rendimiento.`:'La sesión está confirmada, pero no hay resultados deportivos suficientemente registrados para valorar su desempeño.'):'',recommendations:postReady?(postMetrics.length?'Contrastar los resultados registrados con el objetivo de la sesión y el esfuerzo percibido. Acordar el siguiente paso y dejar constancia de cualquier ajuste.':'Revisar con el cliente qué pudo completar y completar los registros que falten sin inventar mediciones.'):'',evidence:postReady?[evidence('Sesión confirmada',`${sessionLabel(latestExecution)} · ${latestSessionDate}`,'sessionExecutions'),...postMetrics]:[]});

  // An observed Health Connect activity is never a confirmed IBERFIT execution.
  // The weekly summary deliberately uses only canonical completed sessions.
  const weeklyDays=new Set(weeklySessions.map(executionDate).filter(Boolean)).size;
  const weeklyReady=weeklySessions.length>0;
  // Compare only verified plans explicitly owned by this client.
  const weeklyPlan=weeklyReady?buildPlanExecutionSummary({
    ...state,collections:{...state.collections,
      sessions:recordsForClient(state,'sessions',clientId)},
  },clientId,{now,days:7,civilPeriod:true}):null;
  const comparableWeeklyPlan=weeklyPlan?.comparedSessions>0?weeklyPlan:null;
  const weeklyReport=reportModel({
    id:'weekly',label:'Resumen semanal de entrenamiento',ready:weeklyReady,
    reason:'Se necesita al menos una sesión IBERFIT finalizada y confirmada durante los últimos 7 días.',
    periodStart:weeklyStart,periodEnd:end,sourceType:'session_execution_period',activitySeries:weeklyReady?confirmedActivitySeries(weeklySessions,weeklyStart,end,1):[],
    title:'Resumen semanal de entrenamiento',
    summary:weeklyReady?`En los últimos 7 días se han confirmado ${weeklySessions.length} ${weeklySessions.length===1?'sesión':'sesiones'} de entrenamiento en ${weeklyDays} día${weeklyDays===1?'':'s'}.${comparableWeeklyPlan?' Plan frente a ejecución: '+comparableWeeklyPlan.summary+'.':''}`:'',
    conclusions:weeklyReady?narrative([comparison(weeklyStart,7,weeklySessions.length).text,comparableWeeklyPlan?'Las diferencias entre plan y ejecución necesitan interpretación profesional, no una calificación automática.':'No hay una prescripción publicada suficientemente comparable para valorar el cumplimiento de las series.','Las actividades detectadas por un dispositivo no se consideran sesiones confirmadas.']):'',
    recommendations:weeklyReady?(comparableWeeklyPlan?'Revisar las series registradas, omitidas y los ajustes explícitos junto con el esfuerzo percibido antes de acordar el siguiente bloque.':'Revisar los resultados de la semana y acordar fechas, objetivos y criterios de registro para la siguiente.'):'',
    evidence:weeklyReady?elitePeriodEvidence([
      evidence('Sesiones confirmadas',String(weeklySessions.length),'sessionExecutions'),
      evidence('Días con entrenamiento confirmado',String(weeklyDays),'sessionExecutions'),
      evidence('Última sesión confirmada',`${sessionLabel(weeklySessions[0])} · ${executionDate(weeklySessions[0])}`,'sessionExecutions'),
      comparison(weeklyStart,7,weeklySessions.length),
      ...(comparableWeeklyPlan?[evidence('Plan frente a ejecución',comparableWeeklyPlan.summary,'sessionExecutions',comparableWeeklyPlan.quality)]:[]),
    ],weeklyEvidence,weeklySessions,weeklyStart,clientId,buildReportCycleObjective(state,clientId,{start:weeklyStart,end,now}),strengthFor(weeklyStart),null,end):[],
  });
  const monthlyReady=Boolean(monthlySessions.length>0&&monthlyEvidence.length>0);
  const monthlyReport=reportModel({id:'monthly',label:'Informe mensual',ready:monthlyReady,reason:'Se necesita al menos una sesión confirmada y una señal independiente de seguimiento registrada; los datos del dispositivo son solo contexto.',periodStart:monthlyStart,periodEnd:end,sourceType:'session_execution_period',activitySeries:monthlyReady?confirmedActivitySeries(monthlySessions,monthlyStart,end,7):[],title:'Informe mensual IBERFIT',summary:monthlyReady?`En los últimos 30 días constan ${monthlySessions.length} ${monthlySessions.length===1?'sesión ejecutada':'sesiones ejecutadas'} y ${monthlyEvidence.length} área${monthlyEvidence.length===1?'':'s'} de seguimiento no derivada${monthlyEvidence.length===1?'':'s'} de dispositivos, dentro del periodo indicado. ${monthlyEditorial.context}`:'',conclusions:monthlyReady?monthlyEditorial.conclusions:'',recommendations:monthlyReady?monthlyEditorial.recommendations:'',evidence:monthlyReady?elitePeriodEvidence([evidence('Sesiones ejecutadas',String(monthlySessions.length),'sessionExecutions'),...monthlyEditorial.evidence,monthlyComparison,...monthlyEvidence.slice(0,4).map((pillar)=>evidence(pillar.label,pillar.evidence,pillar.source,pillar.quality))],monthlyEvidence,monthlySessions,monthlyStart,clientId,buildReportCycleObjective(state,clientId,{start:monthlyStart,end,now}),strengthFor(monthlyStart),planFor(30,monthlySessions),end):[]});
  // A second initial IRI is not a follow-up measurement. Until the canonical
  // evolution-followup source and protocol comparator are wired end-to-end,
  // do not offer an invented reassessment based on assessment recency.
  const reassessmentReview=buildReassessmentReview(state,clientId,{now});
  const reviewRows=reassessmentReviewEvidence(reassessmentReview);
  const reassessmentReport=Object.freeze({...reportModel({
    id:'reassessment',label:'Informe de reevaluación',ready:false,
    reason:reviewRows.length?'Hay mediciones de seguimiento comparables para revisión profesional. La emisión oficial de este documento aún no está habilitada.':'Se necesitan mediciones de seguimiento confirmadas, fechadas y comparables por protocolo. Dos diagnósticos IRI iniciales no constituyen una reevaluación.',
    periodStart:null,periodEnd:null,title:'Reevaluación IBERFIT',
    summary:'',conclusions:'',recommendations:'',evidence:[],
  }),reviewEvidence:Object.freeze(reviewRows)});
  const quarterlyReady=Boolean(quarterlySessions.length>0&&quarterlyEvidence.length>=2);
  const quarterlyReport=reportModel({id:'quarterly',label:'Informe trimestral',ready:quarterlyReady,reason:'Se necesita al menos una sesión confirmada y dos áreas independientes del seguimiento con evidencia válida, sin utilizar dispositivos como prueba de progreso.',periodStart:quarterlyStart,periodEnd:end,sourceType:'session_execution_period',activitySeries:quarterlyReady?confirmedActivitySeries(quarterlySessions,quarterlyStart,end,30):[],title:'Informe trimestral IBERFIT',summary:quarterlyReady?`En la ventana de 90 días constan ${quarterlySessions.length} sesiones ejecutadas y ${quarterlyEvidence.length} áreas de seguimiento con registros válidos distintos de los wearables. ${quarterlyEditorial.context}`:'',conclusions:quarterlyReady?quarterlyEditorial.conclusions:'',recommendations:quarterlyReady?quarterlyEditorial.recommendations:'',evidence:quarterlyReady?elitePeriodEvidence([evidence('Sesiones ejecutadas',String(quarterlySessions.length),'sessionExecutions'),...quarterlyEditorial.evidence,quarterlyComparison,...quarterlyEvidence.slice(0,5).map((pillar)=>evidence(pillar.label,pillar.evidence,pillar.source,pillar.quality))],quarterlyEvidence,quarterlySessions,quarterlyStart,clientId,buildReportCycleObjective(state,clientId,{start:quarterlyStart,end,now}),strengthFor(quarterlyStart),planFor(90,quarterlySessions),end):[]});
  const yearReady=Boolean(historyDays>=300&&yearlySessions.length>0&&yearlyEvidence.length>0);
  const yearReport=reportModel({id:'year-in-iberfit',label:'Tu año en IBERFIT',ready:yearReady,reason:'Se necesitan al menos 300 días de historial de entrenamiento confirmado, una sesión ejecutada en el último año y al menos una señal independiente de seguimiento no derivada de dispositivos.',periodStart:yearlyStart,periodEnd:end,sourceType:'session_execution_period',activitySeries:yearReady?confirmedActivitySeries(yearlySessions,yearlyStart,end,31):[],title:'Tu año en IBERFIT',summary:yearReady?`El historial canónico cubre ${historyDays} días y registra ${yearlySessions.length} sesiones ejecutadas en los últimos 365 días. ${yearlyEditorial.context}`:'',conclusions:yearReady?yearlyEditorial.conclusions:'',recommendations:yearReady?yearlyEditorial.recommendations:'',evidence:yearReady?elitePeriodEvidence([evidence('Historial disponible',`${historyDays} días`,'canonical-store'),evidence('Sesiones del último año',String(yearlySessions.length),'sessionExecutions'),...yearlyEditorial.evidence,yearlyComparison,...yearlyEvidence.slice(0,4).map((pillar)=>evidence(pillar.label,pillar.evidence,pillar.source,pillar.quality))],yearlyEvidence,yearlySessions,yearlyStart,clientId,buildReportCycleObjective(state,clientId,{start:yearlyStart,end,now}),strengthFor(yearlyStart),planFor(365,yearlySessions),end):[]});
  return Object.freeze([iriReport,postReport,weeklyReport,monthlyReport,reassessmentReport,quarterlyReport,yearReport]);
}

export function premiumReportByType(state,clientId,type,options={}){return buildPremiumReportPortfolio(state,clientId,options).find((report)=>report.id===String(type||''))||null;}
// Explicit document workflow: reuse the complete weekly evidence builder at
// the last instant of a closed Santiago civil day, not a shortened UI range.
// The ordinary weekly portfolio keeps its existing current-day semantics.
export function closedWeeklyReportCandidate(state,clientId,{now=new Date(),periodEnd=null}={}){
 const today=reportCivilDate(now),end=periodEnd??dateOffset(today,2);
 if(!today||!validDate(end)||end>=today)return null;
 try{
  const lastMinute=resolveSantiagoLocalInstant(end,'23:59',{disambiguation:'later'});
  return premiumReportByType(state,clientId,'weekly',{now:new Date(Date.parse(lastMinute)+59_999)});
 }catch{return null;}
}
function editorReportCandidate(form,context,type,{now=new Date(),fallback=null}={}){
 if(!type)return null;
 const end=reportFormValue(form,'periodEnd');
 // A recovered historical weekly draft is eligible only if the exact
 // regenerated evidence signature and dates also pass the existing fences.
 if(type==='weekly'&&validDate(end)&&end<reportCivilDate(now))return closedWeeklyReportCandidate(context.state,context.clientId,{now,periodEnd:end});
 return fallback??premiumReportByType(context.state,context.clientId,type,{now});
}

export function premiumReportUiCandidates(state,role,clientId,options={}){const normalizedRole=String(role||'').trim().toLowerCase();if(!['coach','admin'].includes(normalizedRole)||!clientId)return Object.freeze([]);return buildPremiumReportPortfolio(state,clientId,options);}

function premiumEvidenceSignature(candidate){return JSON.stringify({modelVersion:PREMIUM_REPORT_MODEL_VERSION,id:candidate?.id||null,assessmentId:candidate?.id==='iri'?(candidate?.assessmentId||null):null,assessmentRevision:candidate?.id==='iri'?normalizedRevision(candidate?.assessmentRevision):null,sourceType:candidate?.sourceType||null,sourceId:candidate?.sourceId||null,periodStart:candidate?.periodStart||null,periodEnd:candidate?.periodEnd||null,evidence:(candidate?.evidence||[]).map((row)=>[row.label,row.text,row.source,row.quality]),activitySeries:(candidate?.activitySeries||[]).map(row=>[row.from,row.to,row.count])});}
function premiumPortfolioSignature(portfolio){return JSON.stringify((portfolio||[]).map((candidate)=>[candidate.id,candidate.ready,candidate.periodStart,candidate.periodEnd,candidate.reason,premiumEvidenceSignature(candidate),candidate.reviewEvidence??[]]));}
const PREMIUM_REPORT_UI_STYLE_ID='m26-premium-report-ui-style';
function browserReportContext(scope=globalThis){const app=scope?.__IBERFIT_M26_APP__;const state=app?.getRenderSnapshot?.()||app?.getState?.()||null;const role=String(state?.identity?.role||'').trim().toLowerCase();const clientId=role==='client'?state?.identity?.clientId:state?.selectedClientId;return {state,role,clientId:String(clientId||'').trim()};}
function reportFormValue(form,name){return String(form?.elements?.namedItem?.(name)?.value||'').trim();}
function setReportFormValue(form,name,value){const field=form?.elements?.namedItem?.(name);if(!field)return false;field.value=value==null?'':String(value);const EventCtor=form?.ownerDocument?.defaultView?.Event||globalThis.Event;if(typeof EventCtor==='function')field.dispatchEvent?.(new EventCtor('input',{bubbles:true}));return true;}
// One explicit editor selection, scoped to the exact form, draft identity,
// base evidence signature and live session selection token. A saved draft
// with the marker but no in-memory selection is intentionally not approvable.
const gxEditorSelection=new WeakMap();
function gxMarked(signature){return signature.endsWith(PROFESSIONAL_REPORT_SELECTION_MARKER);}
function gxBaseSignature(signature){return gxMarked(signature)?signature.slice(0,-PROFESSIONAL_REPORT_SELECTION_MARKER.length):signature;}
function gxEditorCandidate(form,root,context,candidate){
 const signature=reportFormValue(form,'premiumEvidenceSignature');
 if(!gxMarked(signature))return candidate;
 const selected=gxEditorSelection.get(form),snapshot=professionalReportSelectionSnapshot(root,context.clientId);
 if(context.role!=='coach'||!selected||!snapshot||selected.token!==snapshot.token||selected.clientId!==context.clientId||selected.draftId!==reportFormValue(form,'entityId')||selected.baseSignature!==gxBaseSignature(signature)||selected.baseSignature!==premiumEvidenceSignature(candidate))throw Error('M26_REPORT_DRAFT_INVALID:professional-selection-stale');
 return professionalReportSelectionRows(candidate,snapshot,selected.sources);
}
function gxResetReview(form){const review=form.elements?.namedItem?.('reviewAccepted');if(review)review.checked=false;}
function gxResetEditorSelection(form){gxEditorSelection.delete(form);gxResetReview(form);setReportFormValue(form,'premiumEvidenceSignature',gxBaseSignature(reportFormValue(form,'premiumEvidenceSignature')));}
function gxEditorState(form,root,context,candidate){
 const signature=reportFormValue(form,'premiumEvidenceSignature'),base=gxBaseSignature(signature),marked=gxMarked(signature);
 const snapshot=professionalReportSelectionSnapshot(root,context.clientId);
 const eligible=context.role==='coach'&&candidate?.ready&&PROFESSIONAL_REPORT_TYPES.includes(candidate.id)&&base===premiumEvidenceSignature(candidate)&&reportFormValue(form,'periodStart')===candidate.periodStart&&reportFormValue(form,'periodEnd')===candidate.periodEnd;
 let selected=[],stale=false;
 if(marked){try{gxEditorCandidate(form,root,context,candidate);selected=gxEditorSelection.get(form).sources;}catch{stale=true;}}
 return {eligible,marked,stale,snapshot,selected,base,capacity:eligible?Math.max(0,12-candidate.evidence.length):0,items:eligible?(snapshot?.items??[]).filter(x=>x.periodEnd>=candidate.periodStart&&x.periodEnd<=candidate.periodEnd):[]};
}
function gxRenderEditorSelection(form,root,context,candidate,document){
 const state=gxEditorState(form,root,context,candidate);
 let host=form.querySelector?.('[data-gx-report-selection]');
 syncPremiumReportApprovalButton(form);
 if(state.stale){const approve=form.querySelector?.('[data-workflow-action="approve-report"]');if(approve){approve.disabled=true;approve.setAttribute?.('aria-disabled','true');approve.setAttribute?.('title','Retira o recupera la selección profesional antes de aprobar.');}}
 if(!state.marked&&(!state.eligible||!state.items.length)){host?.remove?.();return;}
 if(!host){host=document.createElement('section');host.dataset.gxReportSelection='true';host.className='m26-panel m26-panel-soft';form.append(host);}
 const key=JSON.stringify([context.clientId,state.eligible,state.marked,state.stale,state.capacity,state.selected,state.items.map(x=>x.row)]);
 if(host.dataset.gxSelectionRenderKey===key)return;host.dataset.gxSelectionRenderKey=key;host.replaceChildren();
 host.append(createTextElement(document,'h3','Evidencias profesionales revisadas'),createTextElement(document,'p','Selecciona las mediciones contrastadas desde el expediente. Se conservan solo durante esta sesión y el servidor vuelve a comprobarlas al aprobar y publicar. No sustituyen el diagnóstico inicial.'));
 if(state.stale)host.append(createTextElement(document,'p','La selección anterior ya no está disponible. Retírala expresamente del borrador y vuelve a seleccionar las evidencias que correspondan.'));
 else if(state.eligible){host.append(createTextElement(document,'p',state.selected.length+' de '+state.capacity+' espacios adicionales utilizados. Se mantienen todas las evidencias originales.'));
  for(const item of state.items){const active=state.selected.includes(item.row.source),button=document.createElement('button');button.type='button';button.dataset.gxReportEvidence=item.row.source;button.textContent=active?'Quitar del informe':'Añadir al informe';button.setAttribute('aria-pressed',String(active));button.disabled=!active&&state.selected.length>=state.capacity;const line=document.createElement('div');line.append(createTextElement(document,'p',item.row.label+' · '+item.row.text),button);host.append(line);}
 }
 if(state.marked){const reset=document.createElement('button');reset.type='button';reset.dataset.gxReportReset='true';reset.textContent='Retirar selección profesional de este borrador';host.append(reset);}
 if(state.snapshot?.items?.length){const clear=document.createElement('button');clear.type='button';clear.dataset.gxReportClear='true';clear.textContent='Limpiar evidencias disponibles de esta sesión';host.append(clear);}
}
function gxToggleEditorSelection(form,root,context,candidate,source){
 const state=gxEditorState(form,root,context,candidate);if(!state.eligible||state.stale||!state.snapshot?.token||!state.items.some(x=>x.row.source===source))return false;
 const sources=state.selected.includes(source)?state.selected.filter(x=>x!==source):[...state.selected,source];
 if(!sources.length){gxResetEditorSelection(form);return true;}
 professionalReportSelectionRows(candidate,state.snapshot,sources);
 let draftId=reportFormValue(form,'entityId');if(!draftId){draftId=createM26Id();setReportFormValue(form,'entityId',draftId);}
 gxEditorSelection.set(form,Object.freeze({token:state.snapshot.token,clientId:context.clientId,draftId,baseSignature:state.base,sources:Object.freeze(sources)}));
 gxResetReview(form);setReportFormValue(form,'premiumEvidenceSignature',state.base+PROFESSIONAL_REPORT_SELECTION_MARKER);return true;
}

function premiumMetadataFromActiveEditor(draft,scope=globalThis){
  const document=scope?.document;if(!document?.querySelector)return null;const form=document.querySelector('[data-workflow-form="report-approval"]');if(!form)return null;
  const type=reportType(reportFormValue(form,'reportType'));if(!type)return null;
  const context=browserReportContext(scope);if(!context.state||!['coach','admin'].includes(context.role)||context.clientId!==String(draft?.clientId||'')){if(gxMarked(reportFormValue(form,'premiumEvidenceSignature')))throw Error('M26_REPORT_DRAFT_INVALID:professional-selection-stale');return null;}
  const candidate=editorReportCandidate(form,context,type);const expectedSignature=reportFormValue(form,'premiumEvidenceSignature');const evidenceSignature=premiumEvidenceSignature(candidate);
  const sameEvidence=Boolean(candidate?.ready&&(candidate.assessmentId||'')===String(draft?.assessmentId||'')&&candidate.periodStart===String(draft?.periodStart||'')&&candidate.periodEnd===String(draft?.periodEnd||'')&&expectedSignature&&evidenceSignature===gxBaseSignature(expectedSignature));
  if(!sameEvidence)throw new Error('M26_REPORT_DRAFT_INVALID:premium-evidence-stale');
  const selected=gxEditorCandidate(form,form.closest?.('#app')??document.querySelector('#app'),context,candidate);
  return {reportType:type,coachComment:reportFormValue(form,'coachComment'),evidence:selected.evidence,reportModelVersion:PREMIUM_REPORT_MODEL_VERSION,evidenceSignature:premiumEvidenceSignature(selected),sourceAssessmentId:type==='iri'?candidate.assessmentId:null,sourceAssessmentRevision:type==='iri'?candidate.assessmentRevision:null,sourceType:candidate.sourceType,sourceId:candidate.sourceId,activitySeries:candidate.activitySeries};
}
function ensurePremiumReportStyles(document){
  return Boolean(document?.head);
}
function createTextElement(document,tag,text,className=''){const node=document.createElement(tag);if(className)node.className=className;node.textContent=String(text||'');return node;}
function ensureHiddenField(form,document,name){if(form?.elements?.namedItem?.(name))return;const hidden=document.createElement('input');hidden.type='hidden';hidden.name=name;hidden.value='';form.append(hidden);}
export function syncPremiumReportApprovalButton(form){
  const approve=form?.querySelector?.('[data-workflow-action="approve-report"]');
  if(!approve)return false;
  const type=reportFormValue(form,'reportType');
  const linkedIri=Boolean(reportFormValue(form,'assessmentId'));
  const hasEvidenceSignature=Boolean(reportFormValue(form,'premiumEvidenceSignature'));
  const training=['post-session','weekly','monthly','quarterly','year-in-iberfit'].includes(type);
  // UI eligibility is never a replacement for the canonical approval gate.
  const eligible=(training&&hasEvidenceSignature)||
    (linkedIri&&(type===''||type==='iri'));
  approve.disabled=!eligible;
  if(eligible){
    approve.removeAttribute?.('aria-disabled');
    approve.removeAttribute?.('title');
  }else{
    approve.setAttribute?.('aria-disabled','true');
    approve.setAttribute?.('title',training?
      'Selecciona de nuevo el formato para confirmar la evidencia antes de aprobar.':
      'Selecciona primero un informe de entrenamiento con evidencia confirmada');
  }
  return eligible;
}
function ensurePremiumEditorFields(form,document){
  ensureHiddenField(form,document,'reportType');ensureHiddenField(form,document,'premiumEvidenceSignature');
  syncPremiumReportApprovalButton(form);
  if(!form?.elements?.namedItem?.('coachComment')){const label=document.createElement('label');label.className='m26-premium-coach-comment';label.append(createTextElement(document,'span','Nota privada del entrenador'));const textarea=document.createElement('textarea');textarea.name='coachComment';textarea.maxLength=2500;textarea.placeholder='Nota privada de trabajo del entrenador. Para comunicar una interpretación al cliente, utiliza Conclusiones o Próximos pasos.';label.append(textarea);const approve=form.querySelector?.('[data-workflow-action="approve-report"]');if(approve)approve.before(label);else form.append(label);}
  if(!form.querySelector?.('[data-m44-report-preview]')){
    const button=document.createElement('button');button.type='button';
    button.dataset.m44ReportPreview='internal';button.textContent='Informe técnico interno · A4';
    button.setAttribute('aria-label','Abrir vista previa privada del informe de evolución en formato A4');
    const actions=form.querySelector?.('.m26-inline-actions');
    if(actions)actions.append(button);else form.append(button);
  }
  if(!form.querySelector?.('[data-m44-report-preview="client"]')){
    const button=document.createElement('button');button.type='button';button.dataset.m44ReportPreview='client';button.textContent='Vista del cliente · A4';
    button.setAttribute('aria-label','Previsualizar el informe del cliente sin notas privadas ni anexo técnico');
    const actions=form.querySelector?.('.m26-inline-actions');if(actions)actions.append(button);else form.append(button);
  }
}
function renderPremiumReportCards(host,portfolio,document,reassessmentSelection=null){
  host.replaceChildren();const intro=document.createElement('div');intro.className='m26-panel-heading';const copy=document.createElement('div');copy.append(createTextElement(document,'p','Informes automáticos','m26-eyebrow'),createTextElement(document,'h2','Preparar desde evidencia real'),createTextElement(document,'p','Selecciona un formato disponible. IBERFIT prepara únicamente datos confirmados; el entrenador revisa y aprueba antes de cualquier publicación.'));intro.append(copy);host.append(intro);
  const availability=portfolio.filter(candidate=>candidate.ready).length;copy.append(createTextElement(document,'p',`${availability} de ${portfolio.length} informes disponibles para revisar. Los demás explican qué evidencia falta.`,'m26-premium-report-availability'));const grid=document.createElement('div');grid.className='m26-premium-report-grid';
  for(const candidate of portfolio){const card=document.createElement('article');card.className='m26-premium-report-card';card.dataset.ready=candidate.ready?'true':'false';card.append(createTextElement(document,'span',candidate.ready?'Listo para revisar':candidate.reviewEvidence?.length?'Revisión profesional disponible':'Datos insuficientes','m26-premium-report-state'),createTextElement(document,'h3',candidate.label));const period=candidate.periodStart&&candidate.periodEnd?`${candidate.periodStart} → ${candidate.periodEnd}`:candidate.reason;card.append(createTextElement(document,'p',period||'Sin periodo disponible'));if(candidate.ready&&candidate.evidence.length){const list=document.createElement('ul');list.className='m26-premium-report-evidence';for(const row of candidate.evidence.slice(0,3))list.append(createTextElement(document,'li',row.label+': '+(row.label===WELLBEING_BUNDLE_LABEL?wellbeingBundleDescription(candidate.evidence,candidate.periodStart,candidate.periodEnd):row.text)));card.append(list);}if(candidate.ready){const button=document.createElement('button');button.type='button';button.dataset.premiumReportType=candidate.id;button.textContent='Preparar borrador';card.append(button);}else{card.append(createTextElement(document,'p',candidate.reason||'Todavía no hay evidencia suficiente.'));if(candidate.reviewEvidence?.length){const details=document.createElement('details');details.append(createTextElement(document,'summary','Mediciones comparables para revisión'));const list=document.createElement('ul');for(const row of candidate.reviewEvidence)list.append(createTextElement(document,'li',row.label+': '+row.text));details.append(list);card.append(details);}
    if(candidate.id==='reassessment'&&reassessmentSelection?.comparisonCount){
      const details=document.createElement('details');details.dataset.gxReassessmentReview='true';
      details.append(createTextElement(document,'summary','Comparaciones profesionales contrastadas ('+reassessmentSelection.comparisonCount+')'));
      details.append(createTextElement(document,'p','Selección temporal de esta sesión. Cada comparación conserva sus propias fechas. No constituye un informe aprobado ni publicado.'));
      if(reassessmentSelection.ambiguousMetrics)details.append(createTextElement(document,'p','Hay más de una comparación para el mismo indicador y lado. Selecciona explícitamente la evidencia antes de una futura emisión oficial.'));
      const list=document.createElement('ul');
      for(const row of reassessmentSelection.rows){
        const li=document.createElement('li'),label=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';check.dataset.gxReassessmentSource=row.source;
        label.append(check,document.createTextNode(' '+row.label+': '+row.text));li.append(label);list.append(li);
      }
      details.append(list);
      const button=document.createElement('button');button.type='button';button.dataset.gxReassessmentPreview='true';
      button.textContent='Previsualizar selección A4 privada';details.append(button);card.append(details);
    }
  }grid.append(card);}
  host.append(grid);
}
function prefillPremiumReport(form,candidate){
  // Switching candidates always starts a new report identity; never reuse an older report ID.
  gxEditorSelection.delete(form);
  setReportFormValue(form,'entityId','');
  setReportFormValue(form,'reportType',candidate.id);setReportFormValue(form,'premiumEvidenceSignature',premiumEvidenceSignature(candidate));setReportFormValue(form,'assessmentId',candidate.assessmentId);setReportFormValue(form,'title',candidate.title);setReportFormValue(form,'periodStart',candidate.periodStart);setReportFormValue(form,'periodEnd',candidate.periodEnd);setReportFormValue(form,'summary',candidate.summary);setReportFormValue(form,'conclusions',candidate.conclusions);setReportFormValue(form,'recommendations',candidate.recommendations);setReportFormValue(form,'coachComment','');const review=form.elements?.namedItem?.('reviewAccepted');if(review)review.checked=false;const status=form.ownerDocument?.querySelector?.('[data-workflow-status="report"]');if(status){status.textContent=`${candidate.label} preparado con evidencia canónica. Revisa el contenido y añade tu comentario antes de aprobar.`;status.dataset.status='info';}syncPremiumReportApprovalButton(form);form.scrollIntoView?.({behavior:'smooth',block:'start'});form.querySelector?.('[name="summary"]')?.focus?.({preventScroll:true});
}
export function premiumReportNeedsRefresh(records=[]){
  // Child mutations inside the generated cards or the report status cannot
  // change canonical evidence. Structural changes elsewhere still refresh.
  return records.some(record=>!record.target?.closest?.('[data-premium-report-candidates],[data-workflow-status="report"],[data-gx-report-selection]'));
}
export function installPremiumReportUi({scope=globalThis,root=scope?.document?.querySelector?.('#app')}={}){
  const document=scope?.document;if(!document?.createElement||!root?.addEventListener||typeof scope.MutationObserver!=='function')return null;if(scope.__IBERFIT_M26_PREMIUM_REPORT_UI__)return scope.__IBERFIT_M26_PREMIUM_REPORT_UI__;ensurePremiumReportStyles(document);let destroyed=false,selectionVersion=0;
  function enhance(){
    if(destroyed)return false;const form=root.querySelector?.('[data-workflow-form="report-approval"]');if(!form)return false;const context=browserReportContext(scope);
    if(!context.state||!['coach','admin'].includes(context.role)||!context.clientId){root.querySelector?.('[data-premium-report-candidates]')?.remove?.();form.querySelector?.('[data-gx-report-selection]')?.remove?.();return false;}
    ensurePremiumEditorFields(form,document);let host=root.querySelector?.('[data-premium-report-candidates]');if(!host){host=document.createElement('section');host.className='m26-panel m26-panel-soft';host.dataset.premiumReportCandidates='true';form.before(host);}
    const portfolio=premiumReportUiCandidates(context.state,context.role,context.clientId,{now:new Date()});const reassessmentSelection=context.role==='coach'?professionalReassessmentSelectionPreview(root,context.clientId):null;const signature=JSON.stringify([context.role,context.clientId,premiumPortfolioSignature(portfolio),reassessmentSelection]);if(host.dataset.premiumReportSignature!==signature){renderPremiumReportCards(host,portfolio,document,reassessmentSelection);host.dataset.premiumReportSignature=signature;}const selectedType=reportType(reportFormValue(form,'reportType'));gxRenderEditorSelection(form,root,context,editorReportCandidate(form,context,selectedType,{fallback:portfolio.find(x=>x.id===selectedType)}),document);return true;
  }
  async function onClick(event){
    const reassessment=event.target?.closest?.('[data-gx-reassessment-preview]');
    if(reassessment&&root.contains?.(reassessment)){
      event.preventDefault?.();
      const context=browserReportContext(scope),details=reassessment.closest?.('[data-gx-reassessment-review]');
      const status=root.querySelector?.('[data-workflow-status="report"]');
      const message=(text,tone='error')=>{if(status){status.textContent=text;status.dataset.status=tone;}};
      if(context.role!=='coach'||!context.clientId||!details)return;
      try{
        const sources=[...details.querySelectorAll('[data-gx-reassessment-source]:checked')].map(x=>x.dataset.gxReassessmentSource);
        const report=buildProfessionalReassessmentDraftPreview(root,context.clientId,sources);
        const client=(context.state?.collections?.clients||[]).find(item=>String(recordValue(item,'id')||'')===context.clientId);
        const actor=context.state.identity||{};
        openEvolutionReportPreview({report,clientName:cleanText(recordValue(client,'displayName','fullName','name','nombre')||'Cliente IBERFIT',130),
          coachName:cleanText(actor.fullName||actor.name||'Equipo IBERFIT',130),publicationStatus:'draft',audience:'internal',scope});
        message('Vista previa privada de reevaluación abierta. No se ha emitido ni publicado ningún documento.','info');
      }catch(error){
        message(error?.message==='M44_REPORT_PREVIEW_POPUP_BLOCKED'?'Permite ventanas de IBERFIT para abrir la vista previa.':'Selecciona comparaciones vigentes, una por indicador y lado, dentro de un periodo de hasta 366 días.');
      }
      return;
    }
    const professional=event.target?.closest?.('[data-gx-report-evidence],[data-gx-report-reset],[data-gx-report-clear]');
    if(professional&&root.contains?.(professional)){
      event.preventDefault?.();const form=professional.closest?.('[data-workflow-form="report-approval"]');const context=browserReportContext(scope);
      if(!form||context.role!=='coach'||!context.clientId)return;
      const type=reportType(reportFormValue(form,'reportType')),candidate=editorReportCandidate(form,context,type);
      try{
        if(professional.dataset.gxReportReset)gxResetEditorSelection(form);
        else if(professional.dataset.gxReportClear){clearProfessionalReportSelection(root);gxResetReview(form);}
        else gxToggleEditorSelection(form,root,context,candidate,professional.dataset.gxReportEvidence);
      }catch{const status=root.querySelector?.('[data-workflow-status="report"]');if(status){status.textContent='No se pudo incorporar la evidencia. Comprueba la selección y el periodo.';status.dataset.status='error';}}
      enhance();return;
    }
    const preview=event.target?.closest?.('[data-m44-report-preview]');
    if(preview&&root.contains?.(preview)){
      event.preventDefault?.();
      const form=preview.closest?.('[data-workflow-form="report-approval"]');
      const context=browserReportContext(scope);
      const message=(detail,tone='error')=>{
        const target=root.querySelector?.('[data-workflow-status="report"]');
        if(target){target.textContent=detail;target.dataset.status=tone;}
      };
      if(!form||!context.state||!['coach','admin'].includes(context.role)||!context.clientId){
        message('No tienes acceso a la previsualización de este expediente.');return;
      }
      const type=reportType(reportFormValue(form,'reportType'));
      if(!type||type==='iri'||type==='reassessment'){
        message('Elige primero un informe de entrenamiento con evidencia confirmada. El IRI y la reevaluación tienen circuitos propios.','info');return;
      }
      const candidate=editorReportCandidate(form,context,type);
      if(!candidate?.ready||!candidate.evidence?.length){
        message('No existe evidencia suficiente para preparar este informe.');return;
      }
      if(gxBaseSignature(reportFormValue(form,'premiumEvidenceSignature'))!==premiumEvidenceSignature(candidate)
        ||reportFormValue(form,'periodStart')!==candidate.periodStart
        ||reportFormValue(form,'periodEnd')!==candidate.periodEnd){
        message('La evidencia o la ventana han cambiado. Selecciona de nuevo el formato antes de crear la vista previa.');return;
      }
      const client=(context.state?.collections?.clients||[]).find(item=>
        String(recordValue(item,'id')||'')===context.clientId);
      const clientName=cleanText(recordValue(client,'displayName','fullName','name','nombre')||'Cliente IBERFIT',130);
      const actor=context.state.identity||{};
      const coachName=cleanText(actor.fullName||actor.name||'Equipo IBERFIT',130);
      let selected;try{selected=gxEditorCandidate(form,root,context,candidate);}catch{message('La selección profesional ya no está disponible. Retírala y vuelve a seleccionar las evidencias antes de continuar.');return;}
      const edited={
        ...selected,
        title:reportFormValue(form,'title'),
        summary:reportFormValue(form,'summary'),
        conclusions:reportFormValue(form,'conclusions'),
        recommendations:reportFormValue(form,'recommendations'),
        coachComment:reportFormValue(form,'coachComment'),
      };
      try{
        // Open synchronously from the user gesture. No command, remote write or publish.
        const audience=preview.dataset.m44ReportPreview==='client'?'client':'internal';
        const technicalDetail=audience==='internal'?buildPrivateReportDetail(context.state,context.clientId,candidate,{now:new Date()}):null;
        // A client copy never receives the private note or the technical payload.
        const viewReport=audience==='client'?{...edited,coachComment:''}:edited;
        openEvolutionReportPreview({report:viewReport,clientName,coachName,audience,technicalDetail,scope});
        message('Vista previa privada abierta. No se ha aprobado ni publicado nada.','info');
      }catch(error){
        message(error?.message==='M44_REPORT_PREVIEW_POPUP_BLOCKED'
          ?'El navegador ha bloqueado la ventana. Permite ventanas de IBERFIT para previsualizar el informe.'
          :'No fue posible preparar la vista previa A4. Conservamos el borrador sin cambios.');
      }
      return;
    }
    const button=event.target?.closest?.('[data-premium-report-type]');
    if(!button||!root.contains?.(button))return;
    const form=root.querySelector?.('[data-workflow-form="report-approval"]');
    if(!form)return;
    const context=browserReportContext(scope);
    if(!context.state||!['coach','admin'].includes(context.role))return;
    const closed=button.dataset.documentClosedWeek==='true'&&button.dataset.premiumReportType==='weekly';
    if(closed&&context.role!=='coach')return;
    const candidate=closed?closedWeeklyReportCandidate(context.state,context.clientId):premiumReportByType(context.state,context.clientId,button.dataset.premiumReportType,{now:new Date()});
    if(!candidate?.ready){if(closed){const status=root.querySelector?.('[data-workflow-status="report"]');if(status){status.textContent='No hay sesiones confirmadas en la última semana cerrada.';status.dataset.status='info';}}return;}
    const selection=++selectionVersion;
    const pending={wait:null},EventType=scope.CustomEvent||globalThis.CustomEvent;
    if(typeof EventType==='function')root.dispatchEvent(new EventType('m26:report-before-switch',{detail:pending}));
    try{if(pending.wait)await pending.wait;}
    catch{
      const status=root.querySelector?.('[data-workflow-status="report"]');
      if(status){status.textContent='No pudimos conservar el informe anterior. Comprueba el almacenamiento antes de cambiar de formato.';status.dataset.status='error';}
      return;
    }
    const current=browserReportContext(scope);
    if(destroyed||selection!==selectionVersion||pending.isCurrent?.()===false||!root.contains?.(form)||current.clientId!==context.clientId||current.role!==context.role)return;
    const fresh=closed?closedWeeklyReportCandidate(current.state,current.clientId):premiumReportByType(current.state,current.clientId,candidate.id,{now:new Date()});
    if(!fresh?.ready||premiumEvidenceSignature(fresh)!==premiumEvidenceSignature(candidate)){
      const status=root.querySelector?.('[data-workflow-status="report"]');
      if(status){status.textContent='La evidencia ha cambiado. Selecciona nuevamente el formato.';status.dataset.status='info';}
      return;
    }
    prefillPremiumReport(form,fresh);
    gxRenderEditorSelection(form,root,current,fresh,document);
  }
  // Own card/status changes cannot invalidate the portfolio. Coalesce external
  // mutations into one refresh, while clicks and approval always use fresh data.
  let scheduled=false;
  const schedule=()=>{if(destroyed||scheduled)return;scheduled=true;const run=()=>{scheduled=false;if(!destroyed)enhance();};if(typeof scope.queueMicrotask==='function')scope.queueMicrotask(run);else void Promise.resolve().then(run).catch(()=>{});};
  const observer=new scope.MutationObserver(records=>{if(premiumReportNeedsRefresh(records))schedule();});
  observer.observe(root,{childList:true,subtree:true});root.addEventListener('click',onClick);
  const startupTimers=[0,250,1000,2500].map(delay=>scope.setTimeout?.(schedule,delay));
  const api=Object.freeze({refresh:enhance,destroy(){destroyed=true;observer.disconnect();for(const timer of startupTimers)if(timer!=null)scope.clearTimeout?.(timer);root.removeEventListener('click',onClick);if(scope.__IBERFIT_M26_PREMIUM_REPORT_UI__===api)scope.__IBERFIT_M26_PREMIUM_REPORT_UI__=null;}});scope.__IBERFIT_M26_PREMIUM_REPORT_UI__=api;return api;
}
if(typeof globalThis.document!=='undefined'&&typeof globalThis.MutationObserver==='function')globalThis.queueMicrotask?.(()=>{try{installPremiumReportUi();}catch{}});

export function validateReportDraft(draft={}){
  const errors=[];
  if(!safeId(draft.clientId))errors.push('clientId');
  // Only the IRI diagnosis and untyped legacy reports require the initial assessment.
  const type=reportType(draft.reportType);
  if((type==='iri'||draft.reportType==null)&&!safeId(draft.assessmentId))errors.push('assessmentId');
  if(!cleanText(draft.title,140))errors.push('title');
  if(!validDate(draft.periodStart))errors.push('periodStart');
  if(!validDate(draft.periodEnd))errors.push('periodEnd');
  if(draft.periodStart&&draft.periodEnd&&new Date(`${draft.periodEnd}T00:00:00Z`)<new Date(`${draft.periodStart}T00:00:00Z`))errors.push('chronology');
  if(!cleanText(draft.summary,2500))errors.push('summary');
  if(!cleanText(draft.conclusions,2500))errors.push('conclusions');
  if(!cleanText(draft.recommendations,2500))errors.push('recommendations');
  if(draft.reportType!=null&&!reportType(draft.reportType))errors.push('reportType');
  // Review consent for Connected360 is not consent to an official report.
  // Inspect the complete input before evidenceRows can clip or clean it.
  if(Array.isArray(draft.evidence)&&draft.evidence.some(row=>typeof row?.source==='string'&&row.source.trim().toLowerCase().startsWith('connected360:')))errors.push('device-publication-not-authorized');
  // The current reassessment workflow is a private preview only. A direct
  // command must not bypass the unavailable official approval surface.
  if(type==='reassessment')errors.push('reassessment-preview-only');
  if(draft.reviewAccepted!==true)errors.push('reviewAccepted');
  return {ok:errors.length===0,errors:[...new Set(errors)]};
}
export function normalizeReportDraft(draft={}){
  const check=validateReportDraft(draft);
  if(!check.ok){
    const error=new Error(`M26_REPORT_DRAFT_INVALID:${check.errors.join(',')}`);
    if(check.errors.includes('device-publication-not-authorized'))error.userMessage='La consulta de actividad compartida no autoriza su publicación. Conserva el borrador y revisa las evidencias.';
    else if(check.errors.includes('reassessment-preview-only'))error.userMessage='La reevaluación está disponible como vista previa privada. La emisión oficial requiere certificación adicional.';
    throw error;
  }
  const reportNarrative=value=>reportType(draft.reportType)==='iri'||draft.reportType==null?cleanText(value,2500):narrativeText(value,2500);
  const normalized={id:safeId(draft.id)||createM26Id(),clientId:safeId(draft.clientId),assessmentId:reportType(draft.reportType)==='iri'||draft.reportType==null?safeId(draft.assessmentId):null,title:cleanText(draft.title,140),periodStart:draft.periodStart,periodEnd:draft.periodEnd,summary:reportNarrative(draft.summary),conclusions:reportNarrative(draft.conclusions),recommendations:reportNarrative(draft.recommendations),format:'a4-premium',visibility:'coach',singleReport:true,status:'aprobado',visibleToClient:false};
  const type=reportType(draft.reportType);if(type)normalized.reportType=type;
  const coachComment=reportNarrative(draft.coachComment);if(coachComment)normalized.coachComment=coachComment;
  const evidence=evidenceRows(draft.evidence);if(evidence.length)normalized.evidence=evidence;
  if(type){
    normalized.dataPolicy='canonical-only';
    normalized.reviewAccepted=true;
    normalized.reportModelVersion=PREMIUM_REPORT_MODEL_VERSION;
    if(type==='iri'){
      normalized.sourceAssessmentId=normalized.assessmentId;
      normalized.sourceAssessmentRevision=normalizedRevision(draft.sourceAssessmentRevision??draft.assessmentRevision);
      normalized.sourceType='iri_assessment';
      normalized.sourceId=normalized.assessmentId;
    }else if(type==='post-session'){
      normalized.sourceType='session_execution';
      normalized.sourceId=safeId(draft.sourceId);
    }else if(['weekly','monthly','quarterly','year-in-iberfit'].includes(type)){
      normalized.sourceType='session_execution_period';
      normalized.sourceId=null;
    }
    if(type!=='iri'&&Array.isArray(draft.activitySeries)){
      const series=draft.activitySeries;
      if(series.length>13||series.some((row,index)=>!validDate(row?.from)||!validDate(row?.to)||row.from>row.to||row.from<normalized.periodStart||row.to>normalized.periodEnd||!Number.isSafeInteger(row?.count)||row.count<0||(index>0&&series[index-1].to>=row.from)))
        throw new Error('M44_REPORT_ACTIVITY_SERIES_INVALID');
      normalized.activitySeries=series.map(row=>({from:row.from,to:row.to,count:row.count}));
    }
    normalized.evidenceSignature=premiumEvidenceSignature({id:type,assessmentId:normalized.sourceAssessmentId,assessmentRevision:normalized.sourceAssessmentRevision,sourceType:normalized.sourceType,sourceId:normalized.sourceId,periodStart:normalized.periodStart,periodEnd:normalized.periodEnd,evidence,activitySeries:normalized.activitySeries});
  }
  return Object.freeze(normalized);
}
export function buildApproveReportDraftCommand(draft,baseRevision=0){const browserMetadata=premiumMetadataFromActiveEditor(draft);const normalized=normalizeReportDraft(browserMetadata?{...draft,...browserMetadata}:draft);return {type:'INFORME_APROBAR',entityType:'report',entityId:normalized.id,clientId:normalized.clientId,baseRevision:Number.isInteger(Number(baseRevision))&&Number(baseRevision)>=0?Number(baseRevision):0,payload:{patch:structuredClone(normalized)}};}
