import {
  adherenceSignal,
  buildExerciseLongitudinalProgress,
  buildProgressTimeline,
  computeProgressSummary,
  recordedVolumeCoverageLabel,
  deriveAdherenceAlerts,
} from '../engagement/index.js';
import {formatIberfitDate} from '../domain/civil-date.js';
import {finiteOptionalNumber} from '../domain/optional-number.js';
import {IBERFIT_UI_LOCALE} from './castellano.js';
import {clientHealthSummary} from '../modules/domain-selectors.js';
import {deriveClientExperience,experienceNextAction} from '../experience/client-experience.js';

const STYLE_ID='m27-cliente-360-core-styles';

const CLIENTE_360_CSS=`
.m26-cliente-360-activo [data-client-bottom-nav-route="progreso"] > .m26-route > .m26-route-intro::before{display:none!important;content:none!important}
.m26-cliente-360-activo .m26-client-bottom-nav-item[data-m26-area="progreso"] .m26-client-bottom-nav-label{font-size:.66rem!important;font-weight:620!important;letter-spacing:-.025em!important}
.m26-cliente-360-activo .m26-client-bottom-nav-item[data-m26-area="progreso"] .m26-client-bottom-nav-label::after{display:none!important;content:none!important}
.m27-cliente-360{display:grid;gap:.9rem;padding:1.05rem;border:1px solid rgba(216,185,111,.18);border-radius:1.2rem;background:linear-gradient(145deg,rgba(12,45,31,.94),rgba(6,26,17,.96));box-shadow:0 20px 48px rgba(0,0,0,.16)}
.m27-cliente-360-header{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;padding:.15rem .1rem .3rem}
.m27-cliente-360-identidad{display:grid;gap:.2rem;min-width:0}
.m27-cliente-360-identidad>span{color:#d8b96f;font-size:.66rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase}
.m27-cliente-360-identidad h3{margin:0;color:#f8f2e7;font-size:clamp(1.25rem,3vw,1.8rem);letter-spacing:-.03em}
.m27-cliente-360-identidad p{margin:0;color:#bdb6aa;font-size:.82rem;line-height:1.45}
.m27-cliente-360-senal{display:grid;gap:.16rem;min-width:10rem;padding:.62rem .75rem;border:1px solid rgba(216,185,111,.14);border-radius:.85rem;background:rgba(255,255,255,.025);text-align:right}
.m27-cliente-360-senal span{color:#a9a397;font-size:.64rem;text-transform:uppercase;letter-spacing:.09em}
.m27-cliente-360-senal strong{color:#f3e8cf;font-size:.82rem}
.m30-cliente-360-now{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.9rem;padding:.92rem 1rem;border:1px solid rgba(216,185,111,.24);border-radius:1rem;background:radial-gradient(circle at 92% 0%,rgba(216,185,111,.10),transparent 13rem),rgba(255,255,255,.028);box-shadow:inset 0 1px rgba(255,255,255,.03)}
.m30-cliente-360-now-copy{display:grid;gap:.2rem;min-width:0}
.m30-cliente-360-now-copy>span{color:#d8b96f;font-size:.62rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase}
.m30-cliente-360-now-copy h4{margin:0;color:#f8f2e7;font-size:clamp(1rem,2.3vw,1.35rem);letter-spacing:-.025em}
.m30-cliente-360-now-copy p{max-width:64ch;margin:0;color:#aaa397;font-size:.72rem;line-height:1.5}
.m30-cliente-360-why{display:flex;align-items:center;gap:.38rem;margin-top:.15rem;color:#bdb6aa;font-size:.66rem;line-height:1.4}
.m30-cliente-360-why>strong{color:#e6d7b7;font-weight:700}
.m30-cliente-360-now>button{min-height:2.8rem;white-space:nowrap}
.m29-proof{display:grid;gap:.78rem;padding:.95rem;border:1px solid rgba(216,185,111,.2);border-radius:1rem;background:linear-gradient(145deg,rgba(216,185,111,.075),rgba(255,255,255,.018))}
.m29-proof-head{display:flex;align-items:flex-end;justify-content:space-between;gap:1rem}
.m29-proof-head>div{display:grid;gap:.18rem}
.m29-proof-kicker{color:#d8b96f;font-size:.62rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
.m29-proof-head h4{margin:0;color:#f8f2e7;font-size:clamp(1rem,2.2vw,1.28rem);letter-spacing:-.025em}
.m29-proof-head p{max-width:38rem;margin:0;color:#a9a397;font-size:.7rem;line-height:1.45;text-align:right}
.m29-proof-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.58rem}
.m29-proof-card{display:grid;gap:.44rem;min-width:0;padding:.76rem;border:1px solid rgba(216,185,111,.13);border-radius:.82rem;background:rgba(0,0,0,.1)}
.m29-proof-card>span{color:#a9a397;font-size:.61rem;font-weight:750;letter-spacing:.055em;text-transform:uppercase}
.m29-proof-card h5{margin:0;color:#f3e8cf;font-size:.86rem;line-height:1.3}
.m29-proof-metric{display:flex;align-items:flex-end;justify-content:space-between;gap:.65rem}
.m29-proof-metric strong{color:#f8f2e7;font-size:1.08rem;letter-spacing:-.025em}
.m29-proof-trend{color:#d8b96f;font-size:.66rem;font-weight:750;text-align:right}
.m29-proof-chart{display:block;width:100%;height:2.5rem;overflow:visible}
.m29-proof-chart polyline{fill:none;stroke:#d8b96f;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.m29-proof-chart circle{fill:#f1dfab;stroke:#0a2a1d;stroke-width:1.5;vector-effect:non-scaling-stroke}
.m29-proof-meta{display:grid;gap:.12rem;color:#969087;font-size:.64rem;line-height:1.4}
.m29-proof-next{margin:.08rem 0 0;padding:.5rem .58rem;border-left:2px solid rgba(216,185,111,.5);border-radius:.3rem;color:#b8b0a2;background:rgba(216,185,111,.035);font-size:.65rem;line-height:1.42}
.m29-proof-baseline{margin:0;padding:.8rem;border-radius:.75rem;background:rgba(0,0,0,.1);color:#a9a397;font-size:.72rem;line-height:1.5}
.m27-cliente-360-verificacion{display:grid;gap:.55rem;padding:.75rem .85rem;border-top:1px solid rgba(216,185,111,.18);border-bottom:1px solid rgba(216,185,111,.12)}
.m27-cliente-360-verificacion h4{margin:0;color:#eee3cb;font-size:.8rem;font-weight:650}
.m27-cliente-360-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.68rem}
.m27-cliente-360-card{display:grid;align-content:start;gap:.25rem;min-height:7rem;padding:.82rem;border:1px solid rgba(216,185,111,.11);border-radius:.9rem;background:rgba(255,255,255,.022)}
.m27-cliente-360-card span{color:#aaa397;font-size:.65rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase}
.m27-cliente-360-card strong{color:#f8f2e7;font-size:clamp(1.05rem,2.4vw,1.45rem);line-height:1.1;letter-spacing:-.025em}
.m27-cliente-360-card small{color:#9f998f;font-size:.68rem;line-height:1.38}
.m27-cliente-360-contexto{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.68rem}
.m27-cliente-360-contexto>article{display:grid;gap:.5rem;padding:.86rem;border:1px solid rgba(216,185,111,.1);border-radius:.9rem;background:rgba(0,0,0,.09)}
.m27-cliente-360-contexto h4{margin:0;color:#eee3cb;font-size:.83rem}
.m27-cliente-360-mini{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.45rem}
.m27-cliente-360-mini>div{display:grid;gap:.1rem;padding:.52rem;border-radius:.65rem;background:rgba(255,255,255,.025)}
.m27-cliente-360-mini span{color:#918c83;font-size:.61rem}
.m27-cliente-360-mini strong{color:#e9dfca;font-size:.79rem}
.m27-cliente-360-timeline{display:grid;gap:.72rem;padding:.92rem;border:1px solid rgba(216,185,111,.11);border-radius:.95rem;background:rgba(0,0,0,.1)}
.m27-cliente-360-timeline-head{display:flex;align-items:flex-end;justify-content:space-between;gap:1rem}
.m27-cliente-360-timeline-head h4{margin:0;color:#eee3cb;font-size:.9rem}
.m27-cliente-360-timeline-head p{margin:0;color:#918c83;font-size:.67rem;text-align:right}
.m27-cliente-360-timeline ol{position:relative;display:grid;gap:.1rem;margin:0;padding:0;list-style:none}
.m27-cliente-360-timeline ol::before{content:'';position:absolute;left:.47rem;top:.65rem;bottom:.65rem;width:1px;background:rgba(216,185,111,.16)}
.m27-cliente-360-timeline li{position:relative;display:grid;grid-template-columns:1rem minmax(0,1fr);gap:.68rem;padding:.58rem 0}
.m27-cliente-360-timeline-dot{position:relative;z-index:1;width:.72rem;height:.72rem;margin-top:.26rem;border:2px solid #0a2a1d;border-radius:50%;background:#d8b96f;box-shadow:0 0 0 1px rgba(216,185,111,.3)}
.m27-cliente-360-timeline-dot.is-iri{background:#f1dfab}
.m27-cliente-360-timeline-dot.is-checkin{background:#9fc4ad}
.m27-cliente-360-timeline-copy{display:grid;gap:.14rem;min-width:0}
.m27-cliente-360-timeline-meta{display:flex;align-items:center;justify-content:space-between;gap:.75rem}
.m27-cliente-360-timeline-meta span{color:#d8b96f;font-size:.61rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase}
.m27-cliente-360-timeline-meta time{color:#8f8a81;font-size:.62rem;white-space:nowrap}
.m27-cliente-360-timeline-copy strong{color:#e9dfca;font-size:.78rem;line-height:1.3}
.m27-cliente-360-timeline-copy small{color:#9f998f;font-size:.67rem;line-height:1.4}
.m27-cliente-360-timeline-empty{margin:0;padding:.78rem;border-radius:.7rem;color:#9f998f;background:rgba(255,255,255,.025);font-size:.72rem;line-height:1.45}
.m27-cliente-360-actions{display:flex;gap:.5rem;flex-wrap:wrap;padding-top:.1rem}
.m27-cliente-360-actions button{min-height:2.45rem;padding:.48rem .72rem;border:1px solid rgba(216,185,111,.16);border-radius:.72rem;color:#e9dfca;background:rgba(216,185,111,.045);font:inherit;font-size:.75rem;font-weight:700;cursor:pointer}
.m27-cliente-360-actions button:hover{border-color:rgba(216,185,111,.4);background:rgba(216,185,111,.09)}
.m27-cliente-360-note{margin:0;padding:.68rem .75rem;border-left:3px solid rgba(216,185,111,.55);color:#aca69a;background:rgba(216,185,111,.035);font-size:.69rem;line-height:1.45}
@media (max-width:960px){.m29-proof-grid{grid-template-columns:1fr}.m27-cliente-360-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.m27-cliente-360-contexto{grid-template-columns:1fr}}
@media (max-width:560px){.m30-cliente-360-now{grid-template-columns:1fr;padding:.8rem}.m30-cliente-360-now>button{width:100%}.m27-cliente-360{padding:.85rem}.m27-cliente-360-header,.m29-proof-head{display:grid}.m27-cliente-360-senal{text-align:left;min-width:0}.m29-proof-head p{text-align:left}.m27-cliente-360-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.m27-cliente-360-mini{grid-template-columns:1fr}.m27-cliente-360-timeline-head{display:grid;gap:.2rem}.m27-cliente-360-timeline-head p{text-align:left}.m27-cliente-360-timeline-meta{align-items:flex-start;flex-direction:column;gap:.1rem}.m27-cliente-360-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.m27-cliente-360-actions button{width:100%}}
@media (max-width:360px){.m27-cliente-360-grid,.m27-cliente-360-actions{grid-template-columns:1fr}}
`;

function installStyles(document){
  return true;
}

function createElement(document,tag,className,text){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==undefined&&text!==null)node.textContent=String(text);
  return node;
}

function percent(value){
  return Number.isFinite(value)?`${Math.round(value*100)}%`:'Sin dato';
}

function number(value,suffix=''){
  return Number.isFinite(value)?`${value}${suffix}`:'Sin dato';
}

function dateLabel(value){
  return formatIberfitDate(value,{locale:IBERFIT_UI_LOCALE,includeTime:false})||'Sin fecha';
}

function clientIdFor(viewModel,state){
  return viewModel?.identity?.role==='client'
    ?String(state?.identity?.clientId||'').trim()
    :String(state?.selectedClientId||'').trim();
}

function card(document,label,value,note){
  const item=createElement(document,'article','m27-cliente-360-card');
  item.append(
    createElement(document,'span','',label),
    createElement(document,'strong','',value),
    createElement(document,'small','',note),
  );
  return item;
}

function mini(document,label,value){
  const item=createElement(document,'div');
  item.append(
    createElement(document,'span','',label),
    createElement(document,'strong','',value),
  );
  return item;
}

function action(document,label,area){
  const button=createElement(document,'button','',label);
  button.type='button';
  button.setAttribute('data-m26-area',area);
  return button;
}

function wearableMetric(summary,key,suffix=''){
  return number(finiteOptionalNumber(summary?.wearable?.metrics?.[key]),suffix);
}

function wellbeingValue(summary,key){
  return number(finiteOptionalNumber(summary?.checkinAverage?.[key]),'/10');
}

// RC74_17_PROOF_OF_PROGRESS_BEGIN
const PROOF_METRICS=Object.freeze([
  Object.freeze({key:'maxLoadKg',label:'Carga registrada',suffix:' kg',trendKey:'loadTrend'}),
  Object.freeze({key:'bestReps',label:'Mejor serie',suffix:' reps',trendKey:'repsTrend'}),
  Object.freeze({key:'volumeKgReps',label:'Volumen comparable',suffix:' kg·rep',trendKey:'volumeTrend'}),
]);

function proofMetric(exercise){
  const history=Array.isArray(exercise?.history)?exercise.history:[];
  for(const definition of PROOF_METRICS){
    const readings=history
      .map((point)=>({at:point?.at,value:finiteOptionalNumber(point?.[definition.key]),
        key:point?.comparisonKey,complete:point?.comparisonContextComplete===true,
        volumeComplete:point?.volumeCoverage?.complete===true,setCount:point?.setCount,
        loadSets:point?.knownLoadSets,repsSets:point?.measuredRepsSets}))
      .filter((point)=>point.at&&Number.isFinite(point.value));
    const latest=readings.at(-1);
    if(!latest?.key||!latest.complete||!Number.isSafeInteger(latest.setCount)||latest.setCount<1)continue;
    const points=[];
    for(let i=readings.length-1;i>=0;i--){
      const point=readings[i];
      if(!point.complete||point.key!==latest.key||
        (definition.key==='maxLoadKg'&&point.loadSets!==point.setCount)||
        (definition.key==='bestReps'&&point.repsSets!==point.setCount)||
        (definition.key==='volumeKgReps'&&(!point.volumeComplete||point.setCount!==latest.setCount))||
        (points.length&&point.at>=points[0].at))break;
      points.unshift(Object.freeze({at:point.at,value:point.value}));
      if(points.length===8)break;
    }
    const trend=exercise?.[definition.trendKey];
    if(points.length>=2&&trend?.direction&&trend.direction!=='indeterminate'){
      return Object.freeze({...definition,points:Object.freeze(points),trend});
    }
  }
  return null;
}

function proofValue(value,suffix=''){
  if(!Number.isFinite(value))return 'Sin dato comparable';
  const rounded=Math.round(value*10)/10;
  return `${rounded}${suffix}`;
}

function proofSparkline(document,exerciseName,metric){
  if(!metric||metric.points.length<2)return null;
  const namespace='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(namespace,'svg');
  svg.setAttribute('class','m29-proof-chart');
  svg.setAttribute('viewBox','0 0 100 34');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label',`Evolución confirmada de ${metric.label.toLowerCase()} en ${exerciseName}`);
  const values=metric.points.map((point)=>point.value);
  const min=Math.min(...values);
  const max=Math.max(...values);
  const span=Math.max(1,max-min);
  const coordinates=metric.points.map((point,index)=>{
    const x=metric.points.length===1?0:(index/(metric.points.length-1))*100;
    const y=min===max?17:30-((point.value-min)/span)*26;
    return `${Math.round(x*10)/10},${Math.round(y*10)/10}`;
  }).join(' ');
  const line=document.createElementNS(namespace,'polyline');
  line.setAttribute('points',coordinates);
  svg.append(line);
  const last=coordinates.split(' ').at(-1)?.split(',')||[];
  if(last.length===2){
    const dot=document.createElementNS(namespace,'circle');
    dot.setAttribute('cx',last[0]);
    dot.setAttribute('cy',last[1]);
    dot.setAttribute('r','2.4');
    svg.append(dot);
  }
  return svg;
}

function proofEffortContext(exercise){
  const latest=exercise?.latest||{};
  const parts=[];
  if(Number.isFinite(latest.averageRpe))parts.push(`RPE ${latest.averageRpe}`);
  if(Number.isFinite(latest.averageRir))parts.push(`RIR ${latest.averageRir}`);
  return parts.length?`Esfuerzo último: ${parts.join(' · ')}`:'Esfuerzo sin dato comparable';
}

function proofNextStep(exercise){
  const sessions=Number(exercise?.sessions);
  return Number.isFinite(sessions)&&sessions<3
    ?'Siguiente paso: registra otra exposición confirmada con la misma señal para reforzar la comparación.'
    :'Siguiente paso: mantén el mismo tipo de registro en próximas sesiones y revisa la tendencia con tu entrenador.';
}

function proofCard(document,entry){
  const {exercise,metric}=entry;
  const cardNode=createElement(document,'article','m29-proof-card');
  cardNode.setAttribute('data-m29-proof-exercise',String(exercise.exerciseId||''));
  const latest=metric.points.at(-1);
  const metricRow=createElement(document,'div','m29-proof-metric');
  metricRow.append(
    createElement(document,'strong','',proofValue(latest?.value,metric.suffix)),
    createElement(document,'span','m29-proof-trend',`${metric.trend.label} vs. exposición anterior`),
  );
  cardNode.append(
    createElement(document,'span','',metric.label),
    createElement(document,'h5','',exercise.exerciseName||'Ejercicio IBERFIT'),
    metricRow,
  );
  const chart=proofSparkline(document,exercise.exerciseName||'ejercicio',metric);
  if(chart)cardNode.append(chart);
  const meta=createElement(document,'div','m29-proof-meta');
  meta.append(
    createElement(document,'small','',`${exercise.sessions} exposiciones confirmadas · calidad ${exercise.dataQuality}`),
    createElement(document,'small','',`${proofEffortContext(exercise)} · ${dateLabel(exercise.lastAt)}`),
    createElement(document,'small','',`Última medición comparable · ${dateLabel(latest?.at)}`),
  );
  cardNode.append(meta,createElement(document,'p','m29-proof-next',proofNextStep(exercise)));
  return cardNode;
}

function proofOfProgressSection(document,longitudinal,role){
  const section=createElement(document,'section','m29-proof');
  section.setAttribute('data-m29-proof','true');
  section.setAttribute('aria-label',role==='client'?'Tu progreso confirmado':'Evidencia de progreso del cliente');
  const entries=(longitudinal?.exercises||[])
    .map((exercise)=>({exercise,metric:proofMetric(exercise)}))
    .filter((entry)=>entry.metric)
    .slice(0,3);
  const head=createElement(document,'div','m29-proof-head');
  const titles=createElement(document,'div');
  titles.append(
    createElement(document,'span','m29-proof-kicker','Prueba de progreso'),
    createElement(document,'h4','',entries.length
      ?`${entries.length} ejercicio${entries.length===1?'':'s'} con evolución comparable`
      :'Construyendo tu línea base'),
  );
  head.append(
    titles,
    createElement(document,'p','',role==='client'
      ?'IBERFIT compara exposiciones confirmadas del mismo ejercicio. Muestra qué cambió sin convertirlo en una puntuación global ni atribuir causas.'
      :'Comparación longitudinal confirmada por ejercicio. La evidencia describe cambios observados; el entrenador conserva la interpretación y la decisión.'),
  );
  section.append(head);
  if(!entries.length){
    section.append(createElement(document,'p','m29-proof-baseline','Necesitamos dos exposiciones confirmadas con variante, material, lateralidad y base de carga registrados y compatibles. El historial sigue disponible sin convertir datos ausentes en cero. Siguiente paso: registra otra exposición confirmada con la misma señal y su contexto.'));
    return section;
  }
  const grid=createElement(document,'div','m29-proof-grid');
  for(const entry of entries)grid.append(proofCard(document,entry));
  section.append(grid);
  return section;
}
// RC74_17_PROOF_OF_PROGRESS_END

function timelineKindLabel(kind){
  return ({execution:'Sesión',iri:'IRI',checkin:'Bienestar'})[kind]||'Seguimiento';
}

function timelineItem(document,row){
  const item=createElement(document,'li');
  const dot=createElement(document,'span',`m27-cliente-360-timeline-dot is-${String(row?.kind||'seguimiento')}`);
  dot.setAttribute('aria-hidden','true');
  const copy=createElement(document,'div','m27-cliente-360-timeline-copy');
  const meta=createElement(document,'div','m27-cliente-360-timeline-meta');
  const kind=createElement(document,'span','',timelineKindLabel(row?.kind));
  const time=createElement(document,'time','',dateLabel(row?.date));
  if(row?.date)time.setAttribute('datetime',String(row.date));
  meta.append(kind,time);
  copy.append(
    meta,
    createElement(document,'strong','',row?.title||'Seguimiento IBERFIT'),
    createElement(document,'small','',row?.detail||'Dato confirmado'),
  );
  item.append(dot,copy);
  return item;
}

function timelineSection(document,rows=[]){
  const section=createElement(document,'section','m27-cliente-360-timeline');
  section.setAttribute('aria-label','Evolución reciente del cliente');
  const head=createElement(document,'div','m27-cliente-360-timeline-head');
  const title=createElement(document,'h4','','Evolución reciente');
  const caption=createElement(document,'p','',rows.length?'Últimos 90 días · solo datos confirmados':'Últimos 90 días');
  head.append(title,caption);
  section.append(head);
  if(!rows.length){
    section.append(createElement(document,'p','m27-cliente-360-timeline-empty','Todavía no hay suficientes hitos confirmados para construir el historial longitudinal.'));
    return section;
  }
  const list=createElement(document,'ol');
  for(const row of rows)list.append(timelineItem(document,row));
  section.append(list);
  return section;
}

export function enhanceCliente360({root,viewModel,state,now=new Date()}={}){
  const role=String(viewModel?.identity?.role||'');
  const active=
    viewModel?.mode==='authenticated'&&
    viewModel?.activeArea==='progreso'&&
    role==='coach';

  root?.classList?.toggle?.('m26-cliente-360-activo',active);
  if(!active||!root?.querySelector||!state)return false;

  const document=root.ownerDocument;
  installStyles(document);

  const route=root.querySelector('[data-client-bottom-nav-route="progreso"] > .m26-route')
    ||root.querySelector('#m26-main .m26-route');
  if(!route)return false;

  const clientId=clientIdFor(viewModel,state);
  if(!clientId)return false;

  const summary=computeProgressSummary(state,clientId,{now});
  if(!summary)return false;

  const alerts=deriveAdherenceAlerts(state,clientId,{now});
  const signal=adherenceSignal(alerts);
  const timeline=buildProgressTimeline(state,clientId,{now,days:90,limit:12});
  const longitudinal=buildExerciseLongitudinalProgress(state,clientId,{limitPerExercise:12});
  const client=viewModel.selectedClient||{};
  const clientName=String(client.name||'Cliente IBERFIT').trim();
  const modality=String(client.modality||'Modalidad no informada').trim();
  const status=String(client.status||'Estado por definir').trim();

  const intro=route.querySelector('.m26-route-intro');
  if(intro){
    const eyebrow=intro.querySelector('.m26-eyebrow');
    const title=intro.querySelector('h2');
    const copy=intro.querySelector('p:last-child');
    if(eyebrow)eyebrow.textContent='IBERFIT · Cliente 360';
    if(title)title.textContent=clientName;
    if(copy)copy.textContent=viewModel.identity.role==='client'
      ?'Tu evolución reunida en una sola vista: entrenamiento, recuperación, IRI, actividad y calidad del dato.'
      :'Vista integral del cliente con entrenamiento, recuperación, IRI, actividad y calidad del dato confirmados.';
  }

  const bottomLabel=root.querySelector('.m26-client-bottom-nav-item[data-m26-area="progreso"] .m26-client-bottom-nav-label');
  if(bottomLabel)bottomLabel.textContent='Cliente 360';

  const previous=route.querySelector('[data-m27-cliente-360]');
  previous?.remove?.();

  const section=createElement(document,'section','m27-cliente-360');
  section.setAttribute('data-m27-cliente-360','true');
  section.setAttribute('aria-label','Resumen Cliente 360');

  const header=createElement(document,'header','m27-cliente-360-header');
  const identity=createElement(document,'div','m27-cliente-360-identidad');
  identity.append(
    createElement(document,'span','','Cliente 360'),
    createElement(document,'h3','',clientName),
    createElement(document,'p','',`${modality} · ${status} · ventana de ${summary.days} días`),
  );
  const signalBox=createElement(document,'div','m27-cliente-360-senal');
  signalBox.append(
    createElement(document,'span','','Señal de seguimiento'),
    createElement(document,'strong','',signal?.label||'Seguimiento disponible'),
  );
  header.append(identity,signalBox);

  const topAlert=alerts[0]||null;
  const journeySummary=clientHealthSummary(state,clientId,now);
  const journey=deriveClientExperience(journeySummary||{});
  const nextAction=experienceNextAction(journey,{role:String(viewModel.identity.role||'client')});
  const nowPanel=createElement(document,'section','m30-cliente-360-now');
  nowPanel.setAttribute('data-m30-cliente-360-now','true');
  nowPanel.setAttribute('aria-label',viewModel.identity.role==='client'?'Tu siguiente paso':'Siguiente decisión');
  const nowCopy=createElement(document,'div','m30-cliente-360-now-copy');
  nowCopy.append(
    createElement(document,'span','',viewModel.identity.role==='client'?'Ahora':'Siguiente decisión'),
    createElement(document,'h4','',nextAction?.label||'Seguimiento disponible'),
    createElement(
      document,
      'p',
      '',
      nextAction?.reason||
      (viewModel.identity.role==='client'
        ?'Revisa tu evolución confirmada y continúa desde los accesos disponibles.'
        :'La vista reúne evidencia confirmada para decidir el siguiente paso sin automatizar el criterio.')
    ),
  );
  const why=createElement(document,'div','m30-cliente-360-why');
  why.append(
    createElement(document,'span','',topAlert?'Por qué ahora':'Contexto'),
    createElement(document,'strong','',topAlert?.title||signal?.label||'Datos confirmados disponibles'),
  );
  nowCopy.append(why);
  nowPanel.append(nowCopy);
  if(nextAction){
    const nowAction=action(document,nextAction.label,nextAction.area);
    nowAction.classList.add('m26-primary-action');
    nowPanel.append(nowAction);
  }

  const proof=proofOfProgressSection(document,longitudinal,String(viewModel.identity.role||''));

  const grid=createElement(document,'div','m27-cliente-360-grid');
  grid.append(
    card(document,'Adherencia',percent(summary.adherence),`${summary.scheduledCompletedSessions} de ${summary.plannedSessions} citas cumplidas`),
    card(document,'Esfuerzo medio',number(summary.averageRpe),'RPE de ejecuciones confirmadas'),
    card(document,'Volumen medio',number(summary.volume),recordedVolumeCoverageLabel(summary)),
    card(document,'Tendencia de volumen',Number.isFinite(summary.volumeDelta)?`${summary.volumeDelta>0?'+':''}${summary.volumeDelta}%`:'Sin comparación','Grupos cronológicos del mismo periodo'),
    card(document,'Evaluación IRI',summary.iriCurrent===null?'Sin evaluación comparable':`${summary.iriCurrent} de 3 dominios`,`${summary.iriAssessmentCount} evaluación${summary.iriAssessmentCount===1?'':'es'} en el historial`),
    card(document,'Bienestar',summary.checkins?`${summary.checkins} registro${summary.checkins===1?'':'s'}`:'Sin registros',summary.latestCheckinAt?`Último: ${dateLabel(summary.latestCheckinAt)}`:'Sin registro confirmado'),
    card(document,'Dispositivos',summary.wearable?.daysWithData?`${summary.wearable.daysWithData} día${summary.wearable.daysWithData===1?'':'s'} con datos`:'Sin datos',summary.wearable?.freshness==='reciente'?'Datos recientes':'No se inventan datos ausentes'),
    card(document,'Calidad del dato',String(summary.dataQuality||'limitada'),summary.unconfirmedExecutions?`${summary.unconfirmedExecutions} sesión${summary.unconfirmedExecutions===1?'':'es'} fuera del cálculo hasta confirmar`:'Solo información confirmada'),
  );

  // Profesional: tres hechos diferentes, calculados desde el mismo snapshot.
  // No etiquetar como inasistencia una confirmación técnica pendiente.
  const verification=createElement(document,'section','m27-cliente-360-verificacion');
  verification.setAttribute('aria-label','Evidencia de entrenamiento');
  verification.append(createElement(document,'h4','','Estado de entrenamientos · 28 días'));
  const verificationCounts=createElement(document,'div','m27-cliente-360-mini');
  verificationCounts.append(
    mini(document,'Entrenamientos confirmados',String(summary.confirmedWorkoutExecutions)),
    mini(document,'Pendientes de confirmación',String(summary.pendingConfirmationWorkouts)),
    mini(document,'Ausencias registradas',String(summary.explicitlyMissedAppointments)),
  );
  verification.append(verificationCounts);
  const context=createElement(document,'div','m27-cliente-360-contexto');
  const wellbeing=createElement(document,'article');
  wellbeing.append(createElement(document,'h4','','Recuperación y bienestar'));
  const wellbeingMini=createElement(document,'div','m27-cliente-360-mini');
  wellbeingMini.append(
    mini(document,'Energía',wellbeingValue(summary,'energy')),
    mini(document,'Sueño',wellbeingValue(summary,'sleep')),
    mini(document,'Estrés',wellbeingValue(summary,'stress')),
    mini(document,'Dolor',wellbeingValue(summary,'pain')),
    mini(document,'Fatiga',wellbeingValue(summary,'fatigue')),
    mini(document,'Motivación',wellbeingValue(summary,'motivation')),
  );
  wellbeing.append(wellbeingMini);

  const devices=createElement(document,'article');
  devices.append(createElement(document,'h4','','Actividad de dispositivos'));
  const deviceMini=createElement(document,'div','m27-cliente-360-mini');
  deviceMini.append(
    mini(document,'Pasos',wearableMetric(summary,'steps')),
    mini(document,'Minutos activos',wearableMetric(summary,'activeMinutes',' min')),
    mini(document,'FC en reposo',wearableMetric(summary,'restingHeartRate',' lpm')),
  );
  devices.append(deviceMini);
  context.append(wellbeing,devices);

  const evolution=timelineSection(document,timeline);

  const actions=createElement(document,'div','m27-cliente-360-actions');
  actions.append(
    action(document,'Ver planificación','planificacion'),
    action(document,'Abrir sesiones','sesion'),
    action(document,'Registrar bienestar','actividad'),
    action(document,'Revisar IRI','iri'),
    action(document,'Consultar informes','informes'),
  );

  const note=createElement(
    document,
    'p',
    'm27-cliente-360-note',
    'Cliente 360 no crea una puntuación global ni atribuye causas. Cada área conserva su significado y solo utiliza datos confirmados; el entrenador interpreta el contexto y decide.',
  );

  section.append(header,nowPanel,proof,verification,grid,context,evolution,actions,note);
  if(intro?.nextSibling)route.insertBefore(section,intro.nextSibling);
  else route.prepend(section);
  return true;
}

export const __client360Internals=Object.freeze({
  wearableMetric,
  wellbeingValue,
  proofMetric,
});
