// IBERFIT U63 · bounded, owner-scoped daily context; no extra requests or medical scoring.
import {animateM26Node,cancelM26NodeAnimation} from '../motion/motion-controller.js';
import {formatSleepDuration} from '../wearables/duration-format.js';
import {parseCivilDate,parseDateValue,reportCivilDate,isWithinCivilPeriod} from '../domain/civil-date.js';
import {wearableProviderDefinition} from '../wearables/contracts.js';

const CHECKIN_FIELDS=Object.freeze([
  ['energy','Energía'],['sleep','Sueño percibido'],['stress','Estrés'],
  ['pain','Dolor'],['fatigue','Fatiga'],['motivation','Motivación'],
]);
const ACTIVITY_FIELDS=Object.freeze([
  ['steps','Pasos',0,200000],['activeMinutes','Actividad',0,1440],
  ['sleepMinutes','Sueño registrado',0,1440],
  ['workoutMinutes','Deporte',0,1440],
]);
function civilDate(value){return parseCivilDate(value)?.iso??null;}
function chileDate(value){return reportCivilDate(value);}
function ageDays(day,today){
  if(!day||!today)return null;
  return Math.round((Date.parse(today+'T12:00:00Z')-Date.parse(day+'T12:00:00Z'))/86400000);
}
function value(value,min,max){
  return typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:null;
}
function sourceLabel(provider){
  const definition=wearableProviderDefinition(provider);
  if(!definition)return 'Origen no identificado';
  // HealthKit/Health Connect identify an authorized data channel, not the
  // physical watch or phone that actually measured the observation.
  if(definition.key==='apple_health')return 'Salud de Apple (HealthKit)';
  if(definition.key==='health_connect')return 'Health Connect';
  return definition.label;
}
function metricRows(rows){
  const onDay=rows;
  const metrics={},provenance={};let ambiguous=false;
  for(const [key,,min,max] of ACTIVITY_FIELDS){
    const measured=onDay.map(row=>({row,number:value(row.metrics?.[key],min,max)}))
      .filter(item=>item.number!==null);
    const values=[...new Set(measured.map(item=>item.number))];
    metrics[key]=values.length===1?values[0]:null;
    if(values.length>1)ambiguous=true;
    // Equal measurements may be shown once, but must retain their sources.
    if(metrics[key]!==null)provenance[key]=Object.freeze([...new Set(measured.map(item=>sourceLabel(item.row.provider)))].sort((a,b)=>a<b?-1:a>b?1:0));
  }
  return {metrics:Object.freeze(metrics),provenance:Object.freeze(provenance),ambiguous};
}
// Rolling aggregates must describe this exact frame; dated individual
// observations are checked separately. Preserve undated legacy summaries.
function hasCurrentTrainingWindow(progress,now){
  if(!progress||(progress.days!=null&&progress.days!==28))return false;
  if(progress.startAt==null&&progress.endAt==null)return true;
  const end=parseDateValue(now);
  if(!end)return false;
  const start=new Date(end.getTime());
  start.setUTCDate(start.getUTCDate()-28);
  return progress.startAt===start.toISOString()&&progress.endAt===end.toISOString();
}
/** Inputs are already authorized in route-view-model; double-fence clientId. */
export function buildClientDayContext({clientId,progress=null,wearables=null,now=new Date()}={}){
  const id=String(clientId||'').trim();
  if(!id)throw new Error('M26_DAY_CONTEXT_CLIENT_REQUIRED');
  const today=chileDate(now);
  if(!today)throw new Error('M26_DAY_CONTEXT_DATE_REQUIRED');
  const scopedProgress=String(progress?.clientId||'')===id?progress:null;
  const currentWindow=hasCurrentTrainingWindow(scopedProgress,now);
  const checkinAt=scopedProgress?.latestCheckinAt;
  const checkinDay=isWithinCivilPeriod(checkinAt,'0001-01-01',today,now)?chileDate(checkinAt):null;
  const checkinAge=ageDays(checkinDay,today);
  const checkinCurrent=checkinAge!==null&&checkinAge>=0&&checkinAge<=6;
  const feelings=Object.fromEntries(CHECKIN_FIELDS.map(([key])=>[
    key,checkinCurrent?value(scopedProgress?.latestCheckin?.[key],0,10):null,
  ]));
  const availableFeelings=Object.values(feelings).some(item=>item!==null);
  const records=(Array.isArray(wearables?.dailyRecords)?wearables.dailyRecords:[])
    .filter(row=>row&&String(row.clientId||'')===id&&civilDate(row.date)===row.date)
    .filter(row=>{const days=ageDays(row.date,today);return days!==null&&days>=0&&days<=6;});
  // A newer, validly dated but empty sync row must not erase earlier measured
  // evidence. Never average conflicting providers or turn missing values into 0.
  const byDay=new Map();
  for(const row of records){
    if(!byDay.has(row.date))byDay.set(row.date,[]);
    byDay.get(row.date).push(row);
  }
  const dates=[...byDay.keys()].sort((a,b)=>b.localeCompare(a));
  const dated=dates.map(date=>({date,...metricRows(byDay.get(date))}));
  const newest=dated[0]||null;
  const lastValid=dated.find(row=>Object.values(row.metrics).some(item=>item!==null))||null;
  const lastDay=lastValid?.date||newest?.date||null;
  const day=lastValid||newest||{metrics:Object.fromEntries(
    ACTIVITY_FIELDS.map(([key])=>[key,null])),ambiguous:false};
  const observed=Boolean(lastValid);
  // Keep the newest day's disagreement visible even if the latest usable
  // measurement came from an earlier day.
  const ambiguous=Boolean(newest?.ambiguous||day.ambiguous);
  // Historical rows are date markers, not claims of current measured values.
  // One pass over history, with no copy or sort of the archive.
  let historical=null;
  for(const row of (Array.isArray(wearables?.historicalRecords)?wearables.historicalRecords:[])){
    if(!row||String(row.clientId||'')!==id||civilDate(row.date)!==row.date)continue;
    const days=ageDays(row.date,today);
    if(days===null||days<7||historical!==null&&row.date<=historical)continue;
    historical=row.date;
  }
  const executionAt=scopedProgress?.lastExecutionAt;
  const lastTraining=isWithinCivilPeriod(executionAt,'0001-01-01',today,now)?chileDate(executionAt):null;
  const lastTrainingAge=ageDays(lastTraining,today);
  const canonicalCount=scopedProgress?.confirmedWorkoutExecutions;
  const countSource=canonicalCount===undefined?'legacy-activity':'confirmed-execution';
  const count=canonicalCount===undefined?scopedProgress?.completedSessions:canonicalCount;
  const confirmedSessions=currentWindow&&Number.isSafeInteger(count)&&count>=0?count:null;
  const volumeTrend=currentWindow?value(scopedProgress?.volumeDelta,-100,10000):null;
  return Object.freeze({
    asOf:today,
    wellbeing:Object.freeze({
      date:checkinDay&&checkinAge>=0?checkinDay:null,
      status:availableFeelings?(checkinAge===0?'today':'recent'):'missing',
      metrics:Object.freeze(feelings),
    }),
    movement:Object.freeze({
      date:lastDay||historical,
      status:observed?(lastDay===today?'today':'recent'):'missing',
      latestObservationDate:newest?.date||null,
      latestObservationStatus:newest?(Object.values(newest.metrics).some(item=>item!==null)?'measured':newest.ambiguous?'conflicting':'empty'):null,
      metrics:day.metrics,provenance:day.provenance||Object.freeze({}),ambiguous,
    }),
    training:Object.freeze({
      completed28:confirmedSessions,
      countSource,
      lastDate:lastTrainingAge!==null&&lastTrainingAge>=0&&lastTrainingAge<=28?lastTraining:null,
      volumeDelta:volumeTrend,
    }),
  });
}
function esc(text){return String(text??'').replaceAll('&','&amp;')
  .replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  .replaceAll("'",'&#039;');}
function dateLabel(date){return civilDate(date)?date.slice(8,10)+'/'+date.slice(5,7)+'/'+date.slice(0,4):'Fecha no disponible';}
function metric(label,display,sources=[]){return '<div class="m26-client-day-metric"><dt>'+esc(label)
  +'</dt><dd>'+esc(display)+'</dd>'
  +(sources.length?'<dd class="m26-client-day-source">'+esc(sources.join(' · '))+'</dd>':'')+'</div>';}
export function deriveClientDayNextAction(snapshot){
  if(!snapshot||snapshot.wellbeing?.status!=='today')
    return Object.freeze({area:'actividad',label:'Registrar cómo estoy',
      detail:'Tu registro de bienestar es voluntario y aporta contexto.'});
  return Object.freeze({area:'progreso',label:'Ver mi evolución',
    detail:'Tu bienestar confirmado es contexto, no un diagnóstico automático.'});
}
export function renderClientDayContext(snapshot,{heroArea=null}={}){
  if(!snapshot)return '';
  const wellbeing=snapshot.wellbeing||{};
  const movement=snapshot.movement||{};
  const training=snapshot.training||{};
  const next=deriveClientDayNextAction(snapshot);
  const feelingData=CHECKIN_FIELDS.filter(([key])=>value(wellbeing.metrics?.[key],0,10)!==null);
  const activityData=ACTIVITY_FIELDS.filter(([key,,min,max])=>value(movement.metrics?.[key],min,max)!==null);
  const wellbeingAge=ageDays(wellbeing.date,snapshot.asOf);
  const wellbeingCopy=wellbeing.status==='today'?'Tu registro de hoy'
    :wellbeing.status==='recent'?'Último registro: '+dateLabel(wellbeing.date)
    :wellbeing.date&&wellbeingAge!==null&&wellbeingAge>6
      ?'Sin registro de bienestar en los últimos 7 días'
      :wellbeing.date?'Registro del '+dateLabel(wellbeing.date)+' sin valores comparables'
        :'Sin registro de bienestar en los últimos 7 días';
  const historicalWellbeing=wellbeing.status==='missing'&&wellbeingAge!==null&&wellbeingAge>6
    ?'<p><span>Último registro anterior</span>: '+esc(dateLabel(wellbeing.date))+'</p>':'';
  const activityAge=ageDays(movement.date,snapshot.asOf);
  const activityCopy=movement.status==='today'?'Mediciones del día de hoy'
    :movement.status==='recent'?'Último día con datos: '+dateLabel(movement.date)
      :movement.date&&activityAge!==null&&activityAge>=0&&activityAge<=6
        ?'Datos del '+dateLabel(movement.date)+' sin valores comparables'
        :movement.date?'Datos históricos del '+dateLabel(movement.date)+'; no son de hoy'
          :'Sin datos recientes de dispositivos';
  const fallbackDate=movement.latestObservationDate;
  const hasEarlierMeasurement=movement.status==='recent'&&civilDate(fallbackDate)===fallbackDate&&fallbackDate>movement.date;
  const movementFallback=hasEarlierMeasurement&&['empty','conflicting'].includes(movement.latestObservationStatus)
    ?'<p class="m26-client-day-empty"><span>Datos más recientes sin mediciones comparables</span>: '+esc(dateLabel(fallbackDate))+'</p>':'';
  const activityMetrics=activityData.map(([key,label])=>{
    const n=movement.metrics[key];
    return metric(label,key==='steps'?Math.round(n).toLocaleString('es-CL')
      :key==='sleepMinutes'?formatSleepDuration(n):Math.round(n)+' min',movement.provenance?.[key]||[]);
  }).join('');
  const feelingMetrics=feelingData.map(([key,label])=>
    metric(label,wellbeing.metrics[key]+' / 10')).join('');
  const lastTraining=training.lastDate?'Última sesión: '+dateLabel(training.lastDate)
    :'Sin fecha reciente confirmada';
  const trainingMetrics=Number.isSafeInteger(training.completed28)?metric(training.countSource==='legacy-activity'?'Actividad registrada · 28 días':'Sesiones confirmadas · 28 días',training.completed28):'';
  const trend=Number.isFinite(training.volumeDelta)
    ?metric('Volumen comparable', (training.volumeDelta>0?'+':'')+training.volumeDelta+' %')
    :'';
  const alternateArea=next.area==='progreso'?'actividad':'progreso';
  const actions=(next.area!==heroArea?'<button type="button"'+(heroArea?'':' class="m26-primary-action"')+' data-m26-area="'+esc(next.area)+'">'+esc(next.label)+'</button>':'')
    +(alternateArea!==heroArea?'<button type="button" data-m26-area="'+alternateArea+'">'+(next.area==='progreso'?'Mi bienestar y actividad':'Ver evolución')+'</button>':'');
  return '<section class="m26-client-day-context" data-m26-client-day-context aria-labelledby="m26-client-day-heading">'
    +'<header class="m26-client-day-heading"><div><p class="m26-eyebrow">TU VIDA ACTIVA</p>'
    +'<h2 id="m26-client-day-heading">Tu día, con perspectiva</h2>'
    +'<p>Lo que has registrado, lo que sabemos y lo que todavía no sabemos.</p></div>'
    +'<small>Sin puntuaciones automáticas de salud</small></header>'
    +'<div class="m26-client-day-grid">'
    +'<article class="m26-client-day-column"><h3>Cómo te sientes</h3><p>'+esc(wellbeingCopy)+'</p>'
    +(feelingMetrics?'<dl class="m26-client-day-metrics">'+feelingMetrics+'</dl>'
      :'<p class="m26-client-day-empty">Tu percepción importa tanto como las métricas.</p>')+historicalWellbeing+'</article>'
    +'<article class="m26-client-day-column"><h3>Tu movimiento</h3><p>'+esc(activityCopy)+'</p>'
    +(activityMetrics?'<dl class="m26-client-day-metrics">'+activityMetrics+'</dl>'
      :'<p class="m26-client-day-empty">Puedes seguir entrenando sin conectar un reloj.</p>')+movementFallback
    +(movement.ambiguous?'<small>Hay valores diferentes entre fuentes. Revisa el detalle antes de compararlos.</small>':'')+'</article>'
    +'<article class="m26-client-day-column"><h3>Tu forma, con datos</h3><p>'+esc(lastTraining)+'</p>'
    +(trainingMetrics||trend?'<dl class="m26-client-day-metrics">'+trainingMetrics+trend+'</dl>'
      :'<p class="m26-client-day-empty">Tu evolución aparecerá con entrenamientos confirmados.</p>')+'</article>'
    +'</div><footer class="m26-client-day-footer"><div class="m26-client-day-footer-copy"><p class="m26-client-day-next">'+esc(next.detail)+'</p>'
    +'<p>Bienestar percibido, actividad y entrenamiento son fuentes distintas; no cambian tu plan por sí solas.</p></div>'
    +(actions?'<nav aria-label="Explorar tu día">'+actions+'</nav>':'')+'</footer></section>';
}


export function selectClientWeekDay(root,button,{animate=false}={}){
  if(!root||!button||!root.contains?.(button)||button.disabled||
    button.getAttribute?.('data-week-day-select')===null||
    !/^\d{4}-\d{2}-\d{2}$/u.test(button.getAttribute('data-week-day-select')||''))return false;
  const controls=[...root.querySelectorAll('[data-week-day-select]')];
  if(!controls.includes(button))return false;
  const readout=root.querySelector('[data-week-day-readout]');
  if(!readout)return false;
  const summary=button.getAttribute('data-week-day-summary');
  if(!summary)return false;
  const changed=button.getAttribute('aria-pressed')!=='true';
  for(const control of controls)control.setAttribute('aria-pressed',String(control===button));
  readout.textContent=summary;
  if(changed&&animate)animateM26Node(readout,'status');
  return true;
}
export function registerClientWeekExplorer(registry=globalThis.customElements,Base=globalThis.HTMLElement){
  if(!registry||!Base||registry.get('m26-client-week-explorer'))return false;
  registry.define('m26-client-week-explorer',class extends Base{
    connectedCallback(){
      if(this.onWeekClick)return;
      this.onWeekClick=event=>{
        const button=event.target?.closest?.('[data-week-day-select]');
        if(button)selectClientWeekDay(this,button,{animate:true});
      };
      this.addEventListener('click',this.onWeekClick);
      const chosen=this.querySelector('[data-week-day-select][aria-pressed="true"]')||this.querySelector('[data-week-day-select]');
      if(chosen)selectClientWeekDay(this,chosen);
    }
    disconnectedCallback(){
      this.removeEventListener('click',this.onWeekClick);
      this.onWeekClick=null;
      cancelM26NodeAnimation(this.querySelector('[data-week-day-readout]'));
    }
  });
  return true;
}
registerClientWeekExplorer();
