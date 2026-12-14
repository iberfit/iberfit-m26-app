import {IBERFIT_UI_LOCALE} from '../ui/castellano.js';
import {sessionVisibilityLevel} from '../rc39/session-policy.js';
import {
  formatIberfitDate,
  parseDateValue,
  parseCivilDate,
} from '../domain/civil-date.js';

const ENTITY_ALIASES=Object.freeze({
  session:'session',sesion:'session',
  planning:'planning',plan:'planning',cycle:'planning',
  report:'report',informe:'report',
});
const MAX_BLOCKS=80;
const MAX_SECTION_TEXT=2500;
const GROUP_NAMES=Object.freeze({biserie:'Biserie',triserie:'Triserie',circuito:'Circuito',amrap:'AMRAP',tabata:'Tabata'});

function bodyOf(record){return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:{};}
function field(record,...keys){const body=bodyOf(record);for(const key of keys){const value=record?.[key]??body?.[key];if(value!==undefined&&value!==null&&value!=='')return value;}return null;}
function clean(value,max=600){return String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);}
function reportNarrative(value){return String(value??'').slice(0,MAX_SECTION_TEXT).replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,' ').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{2,}/g,'\n\n').trim();}
function boundedNumber(value,{min=0,max=100000,integer=false}={}){if((typeof value!=='number'&&typeof value!=='string')||(typeof value==='string'&&!value.trim()))return null;const parsed=Number(value);if(!Number.isFinite(parsed)||parsed<min||parsed>max)return null;return integer?Math.round(parsed):parsed;}
function dateValue(value){return parseDateValue(value);}
function dateLabel(value){return formatIberfitDate(value,{locale:IBERFIT_UI_LOCALE,includeTime:false});}
function entityOf(entity){return ENTITY_ALIASES[String(entity||'').trim().toLowerCase()]||null;}
function safeBlocks(record){
  const blocks=field(record,'blocks','bloques');
  if(!Array.isArray(blocks))return [];
  return blocks.slice(0,MAX_BLOCKS).map((block,index)=>{
    const groupName=GROUP_NAMES[String(block?.type||'').trim().toLowerCase()]||null;
    const count=groupName&&Array.isArray(block?.exerciseIds)?Math.min(12,block.exerciseIds.length):null;
    return Object.freeze({
      order:index+1,
      name:clean(block?.name||block?.title||block?.exerciseName||block?.exercise_name||(groupName?groupName+(count?` · ${count} ejercicios`:''):'Ejercicio'),120),
      sets:boundedNumber(block?.sets??block?.series,{min:1,max:100,integer:true}),
      rounds:groupName?boundedNumber(block?.rounds??block?.rondas,{min:1,max:100,integer:true}):null,
      reps:clean(block?.reps??block?.repetitions??block?.repeticiones??'',40),
      restSeconds:boundedNumber(block?.restSeconds??block?.rest_seconds??block?.descanso,{min:0,max:3600,integer:true}),
    });
  });
}
function dateRange(record){const start=dateLabel(field(record,'startDate','start_date','periodStart','period_start'));const end=dateLabel(field(record,'endDate','end_date','periodEnd','period_end'));return start&&end?`${start} – ${end}`:start||end||null;}
function immutableSections(sections){return Object.freeze(sections.map((section)=>Object.freeze({...section,items:section.items?Object.freeze(section.items):undefined})));}

const REPORT_TYPE_LABELS=Object.freeze({
  'post-session':'Informe de sesión',weekly:'Informe semanal',monthly:'Informe mensual',
  quarterly:'Informe trimestral','year-in-iberfit':'Tu año en IBERFIT',
});

// Read only the already validated public document. Mirror the PDF count
// evidence rules; conflicting counts are not measurements and are omitted.
export function publishedReportSummaryFacts(document){
  if(document?.ready!==true||!Array.isArray(document.evidence))return Object.freeze([]);
  const rows=document.evidence;
  const counts=(labels,source)=>{
    const candidates=rows.filter(row=>labels.includes(row.label)&&row.source===source);
    if(!candidates.length||candidates.some(row=>typeof row.text!=='string'||!/^\d+$/u.test(row.text)||!Number.isSafeInteger(Number(row.text))))return null;
    return candidates.every(row=>Number(row.text)===Number(candidates[0].text))?Number(candidates[0].text):null;
  };
  const sessions=counts(['Sesiones confirmadas','Sesiones IBERFIT confirmadas','Sesiones ejecutadas','Sesiones del último año'],'sessionExecutions');
  const days=counts(['Días con entrenamiento confirmado'],'sessionExecutions');
  const facts=[];
  const fmt=new Intl.NumberFormat('es-CL',{maximumFractionDigits:1});
  if(sessions!==null)facts.push(Object.freeze({label:'Sesiones confirmadas',value:fmt.format(sessions)}));
  const booked=rows.filter(row=>row.label==='Constancia'&&row.source==='appointments+sessionExecutions');
  const matches=booked.map(row=>typeof row.text==='string'?row.text.match(/^(\d+) de (\d+) citas programadas cumplidas/u):null);
  if(matches.length&&matches.every(match=>match&&Number.isSafeInteger(Number(match[1]))&&Number.isSafeInteger(Number(match[2]))&&Number(match[2])>0&&Number(match[1])<=Number(match[2])&&match[1]===matches[0][1]&&match[2]===matches[0][2])){
    const [,done,total]=matches[0];
    facts.push(Object.freeze({label:'Citas cumplidas',value:fmt.format(Number(done))+' / '+fmt.format(Number(total))}));
  }else if(days!==null)facts.push(Object.freeze({label:'Días con entrenamiento',value:fmt.format(days)}));
  return Object.freeze(facts);
}

/**
 * Proyección explícita de contenido visible. Solo admite campos enumerados aquí;
 * cualquier nota interna, auditoría, autor, coste o metadato desconocido queda fuera.
 */
export function clientContentView(entity,record={},{previewForPublication=false}={}){
  const kind=entityOf(entity);if(!kind)throw new Error('M26_CLIENT_CONTENT_ENTITY_INVALID');
  const id=clean(field(record,'id','entityId','entity_id'),160)||null;
  const title=clean(field(record,'title','titulo','name','nombre'),160)||(kind==='planning'?'Plan IBERFIT':kind==='session'?'Sesión IBERFIT':'Informe IBERFIT');
  if(kind==='planning')return Object.freeze({
    entity:kind,id,title,eyebrow:'Tu plan',
    summary:clean(field(record,'goal','objective','objetivo','summary','resumen'),500)||'Planificación preparada por tu entrenador.',
    dateRange:dateRange(record),facts:Object.freeze([]),sections:Object.freeze([]),actionLabel:'Consultar el plan',
  });
  if(kind==='session'){
    // Coach previews simulate publication, but never override a supervised delivery.
    const visibility=sessionVisibilityLevel(previewForPublication?{...record,visibleToClient:true}:record);
    const blocks=visibility==='full'?safeBlocks(record):[];
    const duration=boundedNumber(field(record,'durationMinutes','duration_minutes','duracionMinutos','duration'),{min:1,max:1440,integer:true});
    const facts=[];if(duration!==null)facts.push(`${duration} min`);if(blocks.length)facts.push(`${blocks.length} ${blocks.length===1?'bloque':'bloques'}`);
    const sections=blocks.length?[{
      title:'Contenido de la sesión',
      items:blocks.map((block)=>{const detail=[block.sets!==null?`${block.sets} series`:null,block.rounds!==null?`${block.rounds} rondas`:null,block.reps||null,block.restSeconds!==null?`${block.restSeconds} s de descanso`:null].filter(Boolean).join(' · ');return Object.freeze({title:block.name,detail});}),
    }]:[];
    return Object.freeze({
      entity:kind,id,title,eyebrow:'Sesión preparada',
      summary:clean(field(record,'objective','goal','objetivo','summary','resumen'),500)||(visibility==='summary_only'?'Esta sesión la dirige tu Coach. El registro del entrenamiento lo realiza el entrenador.':'Sigue las indicaciones y registra cada serie durante la sesión.'),
      dateRange:dateRange(record),facts:Object.freeze(facts),sections:immutableSections(sections),actionLabel:visibility==='summary_only'?'Ver información de la sesión':'Ver detalles de la sesión',
    });
  }
  // Published reports use a separate whitelisted, client-safe projection.
  // The full canonical report and private coach notes remain hidden by RLS.
  const publishedContent=record?.content&&typeof record.content==='object'&&!Array.isArray(record.content)
    ?record.content:bodyOf(record)?.content&&typeof bodyOf(record).content==='object'
      ?bodyOf(record).content:{};
  const publicReportValue=(...keys)=>{
    const value=field(record,...keys);
    if(value!==null)return value;
    for(const key of keys){
      if(publishedContent[key]!==undefined&&publishedContent[key]!==null&&publishedContent[key]!=='')
        return publishedContent[key];
    }
    return null;
  };
  const summary=clean(publicReportValue('summary','resumen'),MAX_SECTION_TEXT)||'Informe de evolución preparado por tu entrenador.';
  const sections=[
    ['Conclusiones',publicReportValue('conclusions','conclusiones')],
    ['Próximos pasos',publicReportValue('recommendations','recomendaciones','nextSteps','next_steps')],
  ].map(([sectionTitle,value])=>({title:sectionTitle,text:clean(value,MAX_SECTION_TEXT)})).filter((section)=>section.text);
  const reportType=clean(publicReportValue('reportType','report_type'),50);
  const status=String(field(record,'status','estado')||'').trim().toLowerCase();
  const audience=String(field(record,'audience','visibility')||'').trim().toLowerCase();
  const available=['publicado','published'].includes(status)&&audience==='cliente'
    &&['post-session','weekly','monthly','quarterly','year-in-iberfit'].includes(reportType);
  const evidence=publicReportValue('evidence'),activitySeries=publicReportValue('activitySeries');
  const periodStart=parseCivilDate(publicReportValue('periodStart','period_start'))?.iso;
  const periodEnd=parseCivilDate(publicReportValue('periodEnd','period_end'))?.iso;
  const series=activitySeries??[];
  const validSeries=Array.isArray(series)&&series.length<=13&&series.every((row,index)=>
    parseCivilDate(row?.from)&&parseCivilDate(row?.to)&&row.from>=periodStart&&row.to<=periodEnd&&
    row.from<=row.to&&Number.isSafeInteger(row.count)&&row.count>=0&&(!index||series[index-1].to<row.from));
  const validEvidence=Array.isArray(evidence)&&evidence.length>0&&evidence.length<=12&&evidence.every(row=>
    clean(row?.label,120)&&clean(row?.text,500)&&clean(row?.source,120));
  const reportDocument=available&&periodStart&&periodEnd&&periodStart<=periodEnd&&validEvidence&&validSeries?Object.freeze({
    id:reportType,ready:true,title,summary:reportNarrative(publicReportValue('summary','resumen'))||summary,
    conclusions:reportNarrative(publicReportValue('conclusions')),
    recommendations:reportNarrative(publicReportValue('recommendations')),
    periodStart,
    periodEnd,
    evidence:Object.freeze(evidence.slice(0,12).map(row=>Object.freeze({
      label:clean(row?.label,120),text:clean(row?.text,500),
      source:clean(row?.source,120),quality:clean(row?.quality,60),
    }))),
    activitySeries:Object.freeze(series.map(row=>Object.freeze({
      from:row.from,to:row.to,count:row.count,
    }))),
    sourceType:reportType==='post-session'?'session_execution':'session_execution_period',
  }):null;
  return Object.freeze({
    entity:kind,id,title,eyebrow:reportDocument?REPORT_TYPE_LABELS[reportType]:'Tu informe',summary,
    dateRange:periodStart&&periodEnd&&periodStart<=periodEnd?dateLabel(periodStart)+' – '+dateLabel(periodEnd):dateRange(record),
    reportPeriodEnd:periodStart&&periodEnd&&periodStart<=periodEnd?periodEnd:null,
    reportFacts:publishedReportSummaryFacts(reportDocument),
    facts:Object.freeze([]),reportDocument,
    sections:immutableSections(sections),actionLabel:'Leer conclusiones y próximos pasos',
  });
}

export const __clientContentInternals=Object.freeze({bodyOf,field,clean,boundedNumber,dateValue,dateLabel,entityOf,safeBlocks,dateRange});
