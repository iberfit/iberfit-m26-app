import './echarts-element.js';
import {observedMetricPoints,observationAt,observationIndexForDate} from './observation-explorer.js';
import {iberfitSurfaceTranslate} from '../ui/i18n-surface.js';
import {longitudinalMetricTrust,renderDataTrustStrip} from './data-trust.js';
import {renderGuidanceTrigger} from '../guidance/contextual-guidance.js';
import {finiteOptionalNumber} from '../domain/optional-number.js';
import {adherenceDecisionContext} from '../engagement/progress-continuity.js';
import {deriveAdherenceTrajectoryFromSummaries} from '../engagement/adherence-engine.js';

const CLIENT_METRICS=Object.freeze([
  'steps',
  'sleepMinutes',
  'restingHeartRate',
  'hrvMs',
]);

// A recent, finite observation can justify promoting the existing explorer.
 // Empty series and missing values stay in the optional full detail.
export function clientHasLongitudinalObservations(aggregate){
  if(!aggregate?.windows?.d28||!aggregate?.windows?.d90)return false;
  return CLIENT_METRICS.some(key=>{
    const points=aggregate.windows.d28.metrics?.[key]?.points;
    return Array.isArray(points)&&points.some(point=>point&&typeof point.value==='number'&&Number.isFinite(point.value));
  });
}

const COACH_METRICS=Object.freeze([
  'steps',
  'activeMinutes',
  'sleepMinutes',
  'restingHeartRate',
  'hrvMs',
  'activeEnergyKcal',
  'workoutMinutes',
]);

const FALLBACK_META=Object.freeze({
  steps:Object.freeze({label:'Pasos',unit:'pasos'}),
  activeMinutes:Object.freeze({label:'Minutos activos',unit:'min'}),
  sleepMinutes:Object.freeze({label:'Sueño',unit:'min'}),
  restingHeartRate:Object.freeze({label:'FC en reposo',unit:'lpm'}),
  hrvMs:Object.freeze({label:'VFC',unit:'ms'}),
  activeEnergyKcal:Object.freeze({label:'Energía activa',unit:'kcal'}),
  workoutMinutes:Object.freeze({label:'Ejercicio',unit:'min'}),
});

function escapeHtml(value){
  return String(value??'')
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;')
    .replaceAll('>','&gt;')
    .replaceAll('"','&quot;')
    .replaceAll("'",'&#39;');
}

function finite(value){
  return finiteOptionalNumber(value);
}

function roleKey(role){
  const key=String(role||'client').trim().toLowerCase();
  return ['coach','admin'].includes(key)?key:'client';
}

function percent(value,digits=0){
  const number=finite(value);
  if(number===null)return '—';
  return `${(number*100).toFixed(digits)} %`;
}

function numberText(value,digits=1){
  const number=finite(value);
  if(number===null)return '—';
  return new Intl.NumberFormat(
    'es-CL',
    {
      maximumFractionDigits:digits,
      minimumFractionDigits:0,
    }
  ).format(number);
}

function valueText(value,unit,digits=1){
  const number=finite(value);
  return number===null
    ?'—'
    :`${numberText(number,digits)}${unit?` ${unit}`:''}`;
}

function rangeText(metric,unit){
  const minimum=finite(metric?.min);
  const maximum=finite(metric?.max);
  if(minimum===null||maximum===null||minimum>maximum||metric?.comparable===false)return '—';
  return `${valueText(minimum,unit,1)} – ${valueText(maximum,unit,1)}`;
}

function dataDaysText(metric){
  const days=metric?.daysWithData;
  const total=metric?.days;
  if(!Number.isSafeInteger(days)||days<0)return '—';
  if(Number.isSafeInteger(total)&&total>0)return days<=total?`${days} / ${total}`:'—';
  return String(days);
}

// References are fixed at 28 days, not goals. Only compare measurement
// windows with a known common provider and, for HRV, the same known method.
export function evolutionReferenceCompatible(metric,reference){
  const usable=value=>value?.comparable!==false&&Number.isSafeInteger(value?.daysWithData)&&value.daysWithData>0&&
    Array.isArray(value.providers)&&value.providers.length===1&&typeof value.providers[0]==='string'&&Boolean(value.providers[0]);
  if(!usable(metric)||!usable(reference)||metric.providers[0]!==reference.providers[0]||metric.key!==reference.key)return false;
  return metric.key!=='hrvMs'||(['rmssd','sdnn'].includes(metric.vfcMethod)&&metric.vfcMethod===reference.vfcMethod);
}
function chartReferenceAttributes({d28,comparison,professional=false}={}){
  const reference=evolutionReferenceCompatible(d28,d28)?finite(d28?.average):null;
  const baseline=reference!==null&&professional&&comparison?.comparable
    ?finite(comparison?.baselineAverage)
    :null;
  return [
    reference===null?'':` data-reference-value="${escapeHtml(reference)}" data-reference-label="Media 28 días"`,
    baseline===null?'':` data-comparison-value="${escapeHtml(baseline)}" data-comparison-label="28 días previos"`,
  ].join('');
}

function metricMeta(metric,key){
  return Object.freeze({
    label:metric?.label||FALLBACK_META[key]?.label||key,
    unit:metric?.unit||FALLBACK_META[key]?.unit||'',
  });
}

function signed(value,unit){
  const number=finite(value);
  if(number===null)return '—';
  const prefix=number>0?'+':'';
  return `${prefix}${numberText(number,1)}${unit?` ${unit}`:''}`;
}

function changeCopy(comparison,unit){
  if(!comparison?.comparable){
    return comparison?.reason?.includes('vfc')
      ||comparison?.reason?.includes('mixed')
      ?'No comparable: el método de VFC no es homogéneo.'
      :'Sin datos comparables suficientes.';
  }

  const percentChange=finite(comparison.percentChange);
  const suffix=percentChange===null
    ?''
    :` (${percentChange>0?'+':''}${numberText(percentChange,1)} %)`;

  return `Cambio vs. 28 días previos: ${signed(
    comparison.absoluteChange,
    unit
  )}${suffix}.`;
}

function trendCopy(trend,unit){
  if(!trend?.available){
    return trend?.reason?.includes('vfc')
      ||trend?.reason==='mixed_vfc_methods'
      ?'Tendencia no comparable por método de VFC.'
      :'Tendencia pendiente de cobertura suficiente.';
  }

  const direction=({
    increasing:'Sube',
    decreasing:'Baja',
    flat:'Estable',
  })[trend.direction]||'Cambio';

  return `${direction}: ${signed(
    trend.slopePerWeek,
    unit
  )} por semana · regresión lineal de ${trend.sampleDays} días con datos.`;
}

function vfcMethodCopy(metric){
  if(metric?.key!=='hrvMs')return '';
  if(metric.comparable&&metric.vfcMethod){
    return `Método: ${String(metric.vfcMethod).toUpperCase()}.`;
  }
  return 'Método de VFC no homogéneo: no se fuerza una comparación.';
}

function providerCopy(metric){
  const providers=Array.isArray(metric?.providers)
    ?metric.providers
    :[];
  if(!providers.length)return 'Sin procedencia disponible.';
  return `Procedencia: ${providers.join(', ')}.`;
}

function metricNextStepCopy(comparison,key){
  if(key==='hrvMs'&&!comparison?.comparable){
    return 'Siguiente paso: mantén un método de VFC homogéneo y reúne más días comparables antes de interpretarla.';
  }
  if(comparison?.comparable){
    return 'Siguiente paso: mantén el registro y revisa este cambio con tu entrenador junto al resto del contexto.';
  }
  return 'Siguiente paso: reúne más días confirmados para construir una comparación fiable.';
}

function chartPayload(points){
  return escapeHtml(
    JSON.stringify(
      (Array.isArray(points)?points:[])
        .filter((point)=>finite(point?.value)!==null)
        .map((point)=>({
          date:point.date,
          value:point.value,
        }))
    )
  );
}

function fallbackTable(metric,meta){
  const points=Array.isArray(metric?.points)
    ?metric.points
    :[];

  if(!points.length){
    return '<p class="m26-empty-copy" data-m26-period-table tabindex="-1">Sin días con datos en este periodo.</p>';
  }

  return `<details class="m26-data-fallback" data-m26-period-table><summary>Ver datos del gráfico</summary><div class="m26-data-table-wrap" role="region" tabindex="0" aria-label="${escapeHtml(meta.label)}"><table><thead><tr><th scope="col">Fecha</th><th scope="col">${escapeHtml(meta.label)}</th><th scope="col">Calidad</th></tr></thead><tbody>${points.map((point)=>`<tr><td>${escapeHtml(point.date)}</td><td>${escapeHtml(valueText(point.value,meta.unit,1))}</td><td>${escapeHtml(point.quality||'—')}</td></tr>`).join('')}</tbody></table></div></details>`;
}

const EVOLUTION_PERIOD_DAYS=Object.freeze([7,28,90,365]);
// The selected reading is a presentation of one authorized window, not a
// forecast, a clinical score, or an extrapolation of incomplete records.
export function evolutionPeriodReading(metric,days,unit=''){
  const validPeriod=Number.isSafeInteger(days)&&days>0;
  const observed=validPeriod&&Number.isSafeInteger(metric?.daysWithData)&&metric.daysWithData>=0&&metric.daysWithData<=days
    ?metric.daysWithData:null;
  const hasData=observed!==null&&observed>0;
  const coverageRatio=observed===null?null:observed/days;
  const coverage=coverageRatio===null?'—':percent(coverageRatio);
  const comparable=hasData&&metric?.comparable!==false;
  return {
    coverage,coverageRatio,daysWithData:observed===null?'—':String(observed)+' / '+days,
    average:comparable?valueText(metric.average,unit,1):'—',
    range:comparable?rangeText(metric,unit):'—',
    latest:hasData?valueText(metric.latest,unit,1):'—',
    latestDate:hasData&&metric.latestDate?metric.latestDate:'—',
    dates:metric?.startDate&&metric?.endDate?metric.startDate+' – '+metric.endDate:'—',
    context:observed===null?'Cobertura no disponible.':!hasData?'Sin días con datos en este periodo.':!comparable?'Método no comparable en este periodo.':'La media corresponde solo a los días con datos.'
  };
}
export function evolutionPeriodStatus(metric,days){
  const reading=evolutionPeriodReading(metric,days);
  if(!Number.isSafeInteger(days)||days<=0)return 'Cobertura no disponible.';
  const count=reading.coverageRatio===null?null:metric.daysWithData;
  return 'Ventana del gráfico: '+days+' días · '+(count===null?'Cobertura no disponible.':count+
    (count===1?' día con dato':' días con dato')+', '+percent(reading.coverageRatio)+' de cobertura.');
}
function renderPeriodReading(metric,days,unit){
  const reading=evolutionPeriodReading(metric,days,unit);
  const val=key=>escapeHtml(reading[key]);
  return `<section class="m26-period-story" data-m26-period-reading><p class="m26-eyebrow">Lectura del periodo</p><p class="m26-period-story-dates" data-period-reading="dates">${val('dates')}</p><div class="m26-period-story-lead"><strong data-period-reading="daysWithData">${val('daysWithData')}</strong><div><span>Días con datos</span><small data-period-reading="coverage">${val('coverage')}</small></div></div><meter class="m26-period-coverage" data-period-coverage min="0" max="1" value="${reading.coverageRatio??0}" aria-hidden="true"${reading.coverageRatio===null?' hidden':''}></meter><p class="m26-period-coverage-note">Cobertura de registros, no adherencia al entrenamiento.</p><dl class="m26-period-story-metrics"><div><dt>Último dato</dt><dd><span data-period-reading="latest">${val('latest')}</span><small data-period-reading="latestDate">${val('latestDate')}</small></dd></div><div><dt>Media del periodo</dt><dd data-period-reading="average">${val('average')}</dd></div><div><dt>Rango del periodo</dt><dd data-period-reading="range">${val('range')}</dd></div></dl><p class="m26-data-footnote" data-period-reading="context">${val('context')}</p></section>`;
}
function refreshPeriodReading(card,snapshot,days,unit){
  const reading=evolutionPeriodReading(snapshot,days,unit);
  const meter=card.querySelector?.('[data-period-coverage]');
  if(meter){
    meter.hidden=reading.coverageRatio===null;
    meter.value=reading.coverageRatio??0;
  }
  for(const [key,value] of Object.entries(reading)){
    if(key==='coverageRatio')continue;
    const node=card.querySelector?.('[data-period-reading="'+key+'"]');
    if(node&&node.textContent!==value)node.textContent=value;
  }
}
function periodSeriesForMetric(aggregate,key){
  const values=Object.fromEntries(EVOLUTION_PERIOD_DAYS.map((days)=>{
    const metric=aggregate?.windows?.[`d${days}`]?.metrics?.[key];
    return [days,{
      points:(metric?.points||[]).map(({date,value,quality})=>({date,value,quality})),
      daysWithData:metric?.daysWithData??null,
      coverage:metric?.coverage??null,
      average:metric?.average??null,
      min:metric?.min??null,
      max:metric?.max??null,
      latest:metric?.latest??null,
      latestDate:metric?.latestDate??null,
      comparable:metric?.comparable??false,
      key,
      providers:metric?.providers??[],
      vfcMethod:metric?.vfcMethod??null,
      comparabilityReason:metric?.comparabilityReason??null,
      startDate:metric?.startDate??null,
      endDate:metric?.endDate??null,
    }];
  }));
  return escapeHtml(JSON.stringify(values));
}
function observationCopy(reading,unit){
  return reading?reading.point.date+' · '+valueText(reading.point.value,unit,1):iberfitSurfaceTranslate('Sin observaciones disponibles.');
}
function renderObservationExplorer(metric,unit,meta){
  const points=observedMetricPoints(metric.points,metric);
  const reading=observationAt(points);
  const copy=observationCopy(reading,unit);
  return `<section class="m26-observation-explorer" data-m26-observation-explorer${reading?'':' hidden'}><label><span>${escapeHtml(iberfitSurfaceTranslate('Explorar registros de'))} ${escapeHtml(iberfitSurfaceTranslate(meta.label))}</span><input type="range" min="0" max="${Math.max(0,points.length-1)}" step="1" value="${reading?.index??0}" aria-valuetext="${escapeHtml(copy)}" data-m26-observation-slider${points.length<2?' disabled':''}></label><div class="m26-observation-readout"><strong data-m26-observation-value>${escapeHtml(reading?valueText(reading.point.value,unit,1):'—')}</strong><span><time data-m26-observation-date datetime="${escapeHtml(reading?.point.date||'')}">${escapeHtml(reading?.point.date||'—')}</time><small data-m26-observation-quality>${escapeHtml(reading?.point.quality||'—')}</small></span></div><p class="m26-data-footnote"><span data-m26-observation-position>${reading?reading.index+1+' / '+reading.count:'—'}</span> · ${escapeHtml(iberfitSurfaceTranslate('Solo días con un registro válido. Los días sin datos no se rellenan.'))}</p></section>`;
}
const observationCache=new WeakMap();
function refreshObservationExplorer(card,snapshot,unit){
  const host=card.querySelector?.('[data-m26-observation-explorer]');
  const slider=host?.querySelector?.('[data-m26-observation-slider]');
  if(!slider)return;
  const points=observedMetricPoints(snapshot.points,snapshot);
  const preferred=host.querySelector?.('[data-m26-observation-date]')?.getAttribute?.('datetime');
  observationCache.set(card,{points,unit});
  host.hidden=!points.length;
  slider.max=String(Math.max(0,points.length-1));
  slider.disabled=points.length<2;
  slider.value=String(observationIndexForDate(points,preferred));
  updateObservationExplorer(card,slider);
}
function updateObservationExplorer(card,slider){
  let cached=observationCache.get(card);
  if(!cached){
    const period=card.dataset?.currentPeriod??card.dataset?.m26CurrentPeriod;
    let snapshot;
    try{snapshot=JSON.parse(card.getAttribute('data-m26-period-series')||'{}')[period];}catch{return;}
    if(!snapshot)return;
    cached={points:observedMetricPoints(snapshot.points,snapshot),unit:card.querySelector?.('m26-echart')?.getAttribute('data-unit')||''};
    observationCache.set(card,cached);
  }
  const reading=observationAt(cached.points,Number(slider.value));
  const host=slider.closest?.('[data-m26-observation-explorer]');
  if(!host)return;
  const set=(selector,value)=>{const node=host.querySelector(selector);if(node)node.textContent=value;};
  const date=reading?.point.date||'';
  set('[data-m26-observation-value]',reading?valueText(reading.point.value,cached.unit,1):'—');
  set('[data-m26-observation-date]',date||'—');
  host.querySelector('[data-m26-observation-date]')?.setAttribute('datetime',date);
  set('[data-m26-observation-quality]',reading?.point.quality||'—');
  set('[data-m26-observation-position]',reading?reading.index+1+' / '+reading.count:'—');
  slider.setAttribute('aria-valuetext',observationCopy(reading,cached.unit));
}
function metricCard(aggregate,key,role){
  const professional=role!=='client';
  const chartWindow=professional
    ?aggregate?.windows?.d90
    :aggregate?.windows?.d28;
  const metric=chartWindow?.metrics?.[key];
  if(!metric)return '';

  const meta=metricMeta(metric,key);
  const comparison=aggregate?.baseline?.metrics?.[key];
  const trend=aggregate?.trends?.metrics?.[key];
  const d7=aggregate?.windows?.d7?.metrics?.[key];
  const d28=aggregate?.windows?.d28?.metrics?.[key];
  const d90=aggregate?.windows?.d90?.metrics?.[key];
  const trust=longitudinalMetricTrust(metric,aggregate?.dataTrust);
  const trustStrip=renderDataTrustStrip(trust,{role,compact:!professional});
  const metricGuidance=key==='hrvMs'?renderGuidanceTrigger('vfc',{label:'Ayuda sobre VFC'}):'';
  const latestDate=metric?.latestDate||'';
  const references=chartReferenceAttributes({
    d28,
    comparison,
    professional,
  });

  const clientSummary=`
    <p class="m26-data-footnote">Comparación de referencia · independiente del periodo del gráfico.</p>
    <details class="m26-period-reference"><summary>Comparativa de referencia · 28 días</summary><p><strong>Rango 28 días:</strong> ${escapeHtml(d28?.comparable===false?'—':rangeText(d28,meta.unit))}</p></details>
    <p>${escapeHtml(changeCopy(comparison,meta.unit))}</p>
    <p class="m26-data-next-step"><small>${escapeHtml(metricNextStepCopy(comparison,key))}</small></p>
  `;

  const coachSummary=`
    <div class="m26-data-kpis m26-data-kpis-pro">
      <div><span>7 días</span><strong>${escapeHtml(valueText(d7?.comparable===false?null:d7?.average,meta.unit,1))}</strong><small>${escapeHtml(percent(d7?.coverage))} cobertura</small></div>
      <div><span>28 días</span><strong>${escapeHtml(valueText(d28?.comparable===false?null:d28?.average,meta.unit,1))}</strong><small>${escapeHtml(percent(d28?.coverage))} cobertura</small></div>
      <div><span>90 días</span><strong>${escapeHtml(valueText(d90?.comparable===false?null:d90?.average,meta.unit,1))}</strong><small>${escapeHtml(percent(d90?.coverage))} cobertura</small></div>
    </div>
    <p class="m26-eyebrow">Referencia profesional · 90 días</p>
    <div class="m26-data-snapshot" aria-label="Resumen del periodo">
      <span><small>Último</small><strong>${escapeHtml(valueText(metric?.latest,meta.unit,1))}</strong><small>${escapeHtml(latestDate||'Sin fecha')}</small></span>
      <span><small>Rango 90 días</small><strong>${escapeHtml(rangeText(d90,meta.unit))}</strong></span>
      <span><small>Días con dato</small><strong>${escapeHtml(dataDaysText(d90))}</strong></span>
    </div>
    <p class="m26-data-footnote">Comparación y tendencia de referencia · independientes del periodo del gráfico.</p>
    <p>${escapeHtml(changeCopy(comparison,meta.unit))}</p>
    <p>${escapeHtml(trendCopy(trend,meta.unit))}</p>
    <p>${escapeHtml(providerCopy(metric))} ${escapeHtml(vfcMethodCopy(metric))}</p>
  `;

  const defaultPeriod=professional?90:28;
  const referenceCompatible=evolutionReferenceCompatible(metric,d28);
  return `<article class="m26-panel m26-data-metric-card" data-metric="${escapeHtml(key)}" data-m26-period-series="${periodSeriesForMetric(aggregate,key)}" data-m26-current-period="${defaultPeriod}"><div class="m26-panel-heading"><div><p class="m26-eyebrow">${professional?'Comparativa longitudinal':'Evolución'}</p><div class="m26-guidance-inline"><h3>${escapeHtml(meta.label)}</h3>${metricGuidance}</div></div><span class="m26-chip" data-m26-visible-period-chip>${professional?'90 días':'28 días'}</span></div>${renderPeriodReading(metric,defaultPeriod,meta.unit)}<div data-m26-period-trust data-trust-role="${escapeHtml(role)}" data-trust-source="${escapeHtml(aggregate?.dataTrust?.wearableSourceCollection||'longitudinal')}">${trustStrip}</div>${professional?coachSummary:clientSummary}<m26-echart role="group" class="m26-echart" data-label="${escapeHtml(meta.label)}" data-unit="${escapeHtml(meta.unit)}" data-points="${chartPayload(metric.points)}" data-calendar-start="${escapeHtml(metric.startDate)}" data-calendar-end="${escapeHtml(metric.endDate)}"${references}${referenceCompatible?'':' data-reference-suppressed="true"'} aria-label="${escapeHtml(`${meta.label}, evolución de ${professional?'90':'28'} días${referenceCompatible&&finite(d28?.average)!==null?' con media de 28 días':''}${referenceCompatible&&professional&&comparison?.comparable?' y baseline previo':''}`)}"></m26-echart><p class="m26-data-next-step"><small>Los huecos del gráfico representan días sin registro, no valores cero.</small></p><p class="m26-data-next-step" data-m26-visible-period-label role="status">${escapeHtml(evolutionPeriodStatus(metric,defaultPeriod))}</p>${renderObservationExplorer(metric,meta.unit,meta)}${fallbackTable(metric,meta)}</article>`;
}

function adherencePanel(aggregate,role){
  const adherence=aggregate?.adherence||{};
  const trajectory=deriveAdherenceTrajectoryFromSummaries({
    d7:aggregate?.progress?.d7,
    d28:aggregate?.progress?.d28,
    d90:aggregate?.progress?.d90,
  });
  const hasPending=[7,28,90].some(days=>adherenceDecisionContext(aggregate?.progress?.['d'+days],{allowLegacy:true}).uncertain);
  const pending=hasPending?`<p class="m26-data-next-step"><small>${role==='client'?'Hay citas pendientes de verificar. Los porcentajes muestran el cumplimiento registrado, no una valoración de tu esfuerzo.':'Hay citas o evidencias pendientes de verificar. Los porcentajes son descriptivos; no acreditan una tendencia.'}</small></p>`:'';
  const snapshot=`<div class="m26-data-snapshot" aria-label="Trayectoria de adherencia de 7, 28 y 90 días"><span><small>7 días</small><strong>${escapeHtml(percent(adherence.d7))}</strong></span><span><small>28 días</small><strong>${escapeHtml(percent(adherence.d28))}</strong></span><span><small>90 días</small><strong>${escapeHtml(percent(adherence.d90))}</strong></span></div>`;
  if(role==='client'){
    return `<section class="m26-panel m26-data-adherence" data-adherence-trajectory="${escapeHtml(trajectory.status)}"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Constancia</p><h3>${escapeHtml(trajectory.label)}</h3></div><span class="m26-chip">7 · 28 · 90</span></div>${snapshot}${pending}<p>${escapeHtml(trajectory.clientMessage)}</p><p class="m26-data-next-step"><small>Estas ventanas se solapan y sirven para entender continuidad, no para juzgar ni compensar sesiones.</small></p></section>`;
  }

  const change=adherenceDecisionContext(aggregate?.progress?.d28,{allowLegacy:true}).uncertain?null:finite(adherence.change28VsPrevious28);
  return `<section class="m26-panel m26-data-adherence" data-adherence-trajectory="${escapeHtml(trajectory.status)}"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Adherencia</p><h3>${escapeHtml(trajectory.label)}</h3></div><span class="m26-chip">evidencia ${escapeHtml(trajectory.evidence)}</span></div>${snapshot}${pending}<p>Baseline 28 días previos: ${escapeHtml(percent(adherence.baseline28))}${change===null?'':` · cambio ${escapeHtml(`${change>0?'+':''}${numberText(change*100,1)} pp`)}`}.</p><p><strong>Siguiente decisión:</strong> ${escapeHtml(trajectory.coachAction)}</p><p class="m26-data-next-step"><small>7/28/90 son ventanas solapadas: señalan cambios temporales, no explican su causa ni modifican el plan automáticamente.</small></p></section>`;
}

function trustPanel(aggregate,role){
  const trust=aggregate?.dataTrust||{};
  const professional=role!=='client';

  if(!professional){
    return `<section class="m26-panel m26-panel-soft m26-data-trust"><p class="m26-eyebrow">Confianza del dato</p><h3>Qué estás viendo</h3><p>IBERFIT muestra tendencias con los días realmente disponibles. Los días sin dato no se inventan ni se convierten en cero.</p><p>Si una métrica no es comparable, se indica expresamente.</p></section>`;
  }

  return `<section class="m26-panel m26-panel-soft m26-data-trust"><p class="m26-eyebrow">Confianza y método</p><h3>Lectura profesional trazable</h3><dl><div><dt>Fuente</dt><dd>${escapeHtml(trust.wearableSourceCollection||'—')}</dd></div><div><dt>Baseline</dt><dd>28 días actuales vs. 28 inmediatamente previos</dd></div><div><dt>Tendencia</dt><dd>Regresión lineal de medias diarias · 90 días</dd></div><div><dt>Multifuente</dt><dd>Media diaria por proveedor antes de la tendencia</dd></div><div><dt>Datos faltantes</dt><dd>No imputados · cobertura visible</dd></div><div><dt>VFC</dt><dd>Mismo método conocido obligatorio para comparar</dd></div></dl></section>`;
}


// Functional360: metric consultation works exclusively on the already-authorized
// longitudinal aggregate. No new Supabase read, sensor access or persistent cache.
export function applyEvolutionMetricSelection(cards,requested=''){
  const items=Array.from(cards||[]).filter((card)=>card&&typeof card==='object');
  const valid=items.map((card)=>String(card.dataset?.metric||'')).filter(Boolean);
  const chosen=requested==='all'?'all'
    :valid.includes(String(requested||''))?String(requested)
      :(valid[0]||null);
  for(const card of items){
    const show=chosen==='all'||card.dataset?.metric===chosen;
    if(card.hidden!==!show)card.hidden=!show;
  }
  // The chosen chart occupies the full analysis area. Keep all cards in DOM.
  const grid=items[0]?.closest?.('.m26-data-grid');
  if(grid?.dataset&&grid.dataset.metricSelection!==chosen)grid.dataset.metricSelection=chosen||'all';
  return chosen;
}

function renderSelectedPeriodTable(card,points,label,unit){
  const doc=card?.ownerDocument||globalThis.document;
  if(typeof doc?.createElement!=='function')return;
  // Only the metric's own fallback, not nested empty messages in trust or guidance.
  const old=card.querySelector?.(':scope > [data-m26-period-table]');
  if(!old)return;
  if(old.tagName==='DETAILS'&&card.dataset)card.dataset.periodTableWasOpen=String(old.open===true);
  if(!points.length){
    if(old.tagName!=='DETAILS')return;
    const hadFocus=old.contains?.(doc.activeElement);
    const empty=doc.createElement('p');
    empty.className='m26-empty-copy';
    empty.setAttribute('data-m26-period-table','');
    empty.tabIndex=-1;
    empty.textContent='Sin días con datos en este periodo.';
    old.replaceWith(empty);
    if(hadFocus)empty.focus?.({preventScroll:true});
    return;
  }
  const existing=old.tagName==='DETAILS'?old:null;
  const details=existing||doc.createElement('details');
  details.className='m26-data-fallback';
  details.setAttribute('data-m26-period-table','');
  if(!existing){
    details.open=card.dataset?.periodTableWasOpen==='true';
    const summary=doc.createElement('summary');
    summary.textContent='Ver datos del gráfico';
    details.appendChild(summary);
  }
  const wrap=doc.createElement('div');
  wrap.className='m26-data-table-wrap';
  wrap.setAttribute('role','region');
  wrap.setAttribute('aria-label',label);
  wrap.tabIndex=0;
  const table=doc.createElement('table');
  const thead=doc.createElement('thead');
  const header=doc.createElement('tr');
  for(const name of ['Fecha',label,'Calidad']){
    const th=doc.createElement('th');
    th.scope='col';
    th.textContent=name;
    header.appendChild(th);
  }
  thead.appendChild(header);
  table.appendChild(thead);
  const tbody=doc.createElement('tbody');
  for(const point of points){
    const tr=doc.createElement('tr');
    for(const text of [point.date,valueText(point.value,unit,1),point.quality||'—']){
      const td=doc.createElement('td');
      td.textContent=String(text||'');
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  const previousWrap=existing?.querySelector('.m26-data-table-wrap');
  const focusedInTable=previousWrap?.contains?.(doc.activeElement);
  const focusedEmpty=!existing&&old===doc.activeElement;
  if(previousWrap){
    const scrollLeft=previousWrap.scrollLeft;
    previousWrap.replaceWith(wrap);
    wrap.scrollLeft=scrollLeft;
  }else details.appendChild(wrap);
  if(!existing)old.replaceWith(details);
  if(focusedInTable)wrap.focus?.({preventScroll:true});
  else if(focusedEmpty)details.querySelector?.('summary')?.focus?.({preventScroll:true});
}
export function applyEvolutionPeriodSelection(cards,requested){
  const days=Number(requested);
  const chosen=EVOLUTION_PERIOD_DAYS.includes(days)?days:28;
  for(const card of Array.from(cards||[])){
    if((card?.dataset?.currentPeriod??card?.dataset?.m26CurrentPeriod)===String(chosen))continue;
    let snapshot=null,reference=null;
    try{
      const payload=JSON.parse(card?.getAttribute?.('data-m26-period-series')||'{}');
      snapshot=payload?.[chosen]||null;
      reference=payload?.[28]||null;
    }catch{snapshot=null;reference=null;}
    if(!snapshot||!Array.isArray(snapshot.points))continue;
    const chart=card.querySelector?.('m26-echart');
    if(!chart||typeof chart.cloneNode!=='function')continue;
    const label=String(chart.getAttribute('data-label')||'Métrica');
    // Legacy in-memory presentation fixtures have no metric key. Real payloads
    // always carry a key and must pass the explicit reference context fence.
    const suppress=typeof snapshot.key==='string'
      ?!evolutionReferenceCompatible(snapshot,reference):snapshot.comparable===false;
    if(suppress)chart.setAttribute?.('data-reference-suppressed','true');
    else chart.removeAttribute?.('data-reference-suppressed');
    const description=label+', evolución de '+chosen+' días con datos realmente registrados'+
      (suppress||finite(chart.getAttribute('data-reference-value'))===null?'':' · referencia: '+String(chart.getAttribute('data-reference-label')||'Media 28 días'))+
      (suppress||finite(chart.getAttribute('data-comparison-value'))===null?'':' · comparación: '+String(chart.getAttribute('data-comparison-label')||'28 días previos'));
    // Both the ready instance and its lifecycle fallback use the new window.
    if(typeof snapshot.startDate==='string'&&typeof snapshot.endDate==='string'){
      chart.setAttribute('data-calendar-start',snapshot.startDate);
      chart.setAttribute('data-calendar-end',snapshot.endDate);
    }else{
      chart.removeAttribute?.('data-calendar-start');
      chart.removeAttribute?.('data-calendar-end');
    }
    if(chart.updateSeries?.(snapshot.points,description)!==true){
      const replacement=chart.cloneNode(false);
      replacement.setAttribute('data-points',JSON.stringify(snapshot.points));
      replacement.setAttribute('aria-label',description);
      chart.replaceWith(replacement);
    }
    const chip=card.querySelector?.('[data-m26-visible-period-chip]');
    if(chip)chip.textContent=chosen+' días';
    renderSelectedPeriodTable(card,snapshot.points,
      String(chart.getAttribute('data-label')||'Métrica'),
      String(chart.getAttribute('data-unit')||''));
    const status=card.querySelector?.('[data-m26-visible-period-label]');
    if(status){
      status.textContent=evolutionPeriodStatus(snapshot,chosen);
    }
    refreshPeriodReading(card,snapshot,chosen,String(chart.getAttribute('data-unit')||''));
    refreshObservationExplorer(card,snapshot,String(chart.getAttribute('data-unit')||''));
    const trustHost=card.querySelector?.('[data-m26-period-trust]');
    if(trustHost&&typeof snapshot.key==='string'){
      const role=roleKey(trustHost.dataset?.trustRole);
      const trust=longitudinalMetricTrust(snapshot,{wearableSourceCollection:trustHost.dataset?.trustSource});
      trustHost.innerHTML=renderDataTrustStrip(trust,{role,compact:role==='client'});
    }
    card.dataset.currentPeriod=String(chosen);
    if(card.dataset.m26CurrentPeriod!==undefined)card.dataset.m26CurrentPeriod=String(chosen);
  }
  return chosen;
}

// Story uses only the already authorized canonical summaries. A rolling
// workout window and calendar device window are separate evidence sources.
export function evolutionStorySnapshot(aggregate,days){
  if(!EVOLUTION_PERIOD_DAYS.includes(days))return null;
  const summary=aggregate?.progress?.['d'+days];
  const device=aggregate?.windows?.['d'+days];
  const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
  const scoped=summary?.days===days&&typeof aggregate?.clientId==='string'&&summary.clientId===aggregate.clientId;
  const observed=device?.days===days?count(device.daysWithAnyData):null;
  const workouts=scoped?count(summary.confirmedWorkoutExecutions):null;
  const checkins=scoped?count(summary.checkins):null;
  const pending=scoped?count(summary.pendingConfirmationWorkouts):null;
  return Object.freeze({
    days,workouts,checkins,pending,
    deviceDays:observed!==null&&observed<=days?observed:null,
    trainingStartAt:scoped&&typeof summary.startAt==='string'?summary.startAt:null,
    trainingEndAt:scoped&&typeof summary.endAt==='string'?summary.endAt:null,
    startDate:typeof device?.startDate==='string'?device.startDate:null,
    endDate:typeof device?.endDate==='string'?device.endDate:null,
  });
}
function storyCount(value){return Number.isSafeInteger(value)&&value>=0?String(value):'—';}
function renderEvolutionStoryPanel(snapshot){
  if(!snapshot)return '';
  const hasTraining=snapshot.workouts>0||snapshot.checkins>0||snapshot.pending>0;
  const hasDevice=snapshot.deviceDays>0;
  const title=hasTraining||hasDevice?'Cada registro cuenta':'Tus registros en este periodo';
  return `<div class="m26-evolution-story-content"><p class="m26-eyebrow">Tu historia en IBERFIT</p><h3>${title}</h3><p class="m26-evolution-story-window">${snapshot.days} días</p>${snapshot.trainingStartAt&&snapshot.trainingEndAt?`<p class="m26-evolution-training-window"><span>Entrenamiento y bienestar · periodo móvil</span><small>${escapeHtml(snapshot.trainingStartAt.slice(0,10))} – ${escapeHtml(snapshot.trainingEndAt.slice(0,10))} (UTC)</small></p>`:''}<div class="m26-evolution-story-chapters"><section><h4>Entrenamiento IBERFIT</h4><strong>${storyCount(snapshot.workouts)}</strong><p>Entrenamientos confirmados disponibles</p>${snapshot.pending>0?`<p class="m26-data-footnote">${escapeHtml(snapshot.pending)} · Pendientes de confirmación</p>`:''}</section><section><h4>Bienestar</h4><strong>${storyCount(snapshot.checkins)}</strong><p>Registros de bienestar confirmados</p></section><section><h4>Actividad de dispositivos</h4><strong>${snapshot.deviceDays===null?'—':escapeHtml(snapshot.deviceDays+' / '+snapshot.days)}</strong><p>Días con datos de dispositivos</p><small>${escapeHtml(snapshot.startDate||'—')} – ${escapeHtml(snapshot.endDate||'—')}</small></section></div><p class="m26-data-footnote">${snapshot.workouts===null&&snapshot.checkins===null?'No hay un resumen de entrenamiento disponible para este periodo.':'Se muestran los registros confirmados disponibles, no un historial necesariamente completo.'}</p><p class="m26-data-footnote">Los registros de dispositivos no se suman a los entrenamientos confirmados.</p></div>`;
}
function renderEvolutionStory(aggregate,days){
  const snapshots=Object.fromEntries(EVOLUTION_PERIOD_DAYS.map(period=>[period,evolutionStorySnapshot(aggregate,period)]));
  return '<section class="m26-panel m26-evolution-story" data-m26-evolution-story data-story-snapshots="'+escapeHtml(JSON.stringify(snapshots))+'">'+renderEvolutionStoryPanel(snapshots[days])+'</section>';
}
function refreshEvolutionStory(host,days){
  if(!host)return;
  let snapshot;
  try{snapshot=JSON.parse(host.getAttribute('data-story-snapshots')||'{}')[days];}catch{return;}
  if(snapshot?.days!==days)return;
  host.innerHTML=renderEvolutionStoryPanel(snapshot);
}
function registerEvolutionMetricExplorer(){
  const registry=globalThis.customElements;
  const Base=globalThis.HTMLElement;
  if(!registry||typeof registry.define!=='function'||typeof Base!=='function'
    ||registry.get?.('m26-evolution-explorer'))return false;
  registry.define('m26-evolution-explorer',class extends Base{
    #select=null;
    #periodSelect=null;
    #change=null;
    #periodChange=null;
    #pointInput=null;
    connectedCallback(){
      this.#select=this.querySelector?.('[data-m26-evolution-metric]')||null;
      if(!this.#select)return;
      const cards=this.querySelectorAll?.('[data-metric]')||[];
      this.#change=()=>{
        const chosen=applyEvolutionMetricSelection(cards,this.#select.value);
        if(chosen&&this.#select.value!==chosen)this.#select.value=chosen;
        const status=this.querySelector?.('[data-m26-evolution-query-status]');
        if(status)status.textContent=chosen==='all'
          ?'Mostrando todas las métricas.'
          :'Mostrando '+String(this.#select.selectedOptions?.[0]?.textContent||'la métrica seleccionada')+'.';
      };
      this.#select.addEventListener?.('change',this.#change);
      this.#periodSelect=this.querySelector?.('[data-m26-evolution-period]')||null;
      this.#periodChange=()=>{
        const period=applyEvolutionPeriodSelection(cards,this.#periodSelect?.value);
        refreshEvolutionStory(this.querySelector?.('[data-m26-evolution-story]'),period);
        if(this.#periodSelect&&String(period)!==this.#periodSelect.value)
          this.#periodSelect.value=String(period);
      };
      this.#periodSelect?.addEventListener?.('change',this.#periodChange);
      this.#pointInput=event=>{
        const slider=event.target?.closest?.('[data-m26-observation-slider]');
        const card=slider?.closest?.('[data-metric]');
        if(card&&this.contains(card))updateObservationExplorer(card,slider);
      };
      this.addEventListener('input',this.#pointInput);
      this.#change();
      this.#periodChange();
    }
    disconnectedCallback(){
      if(this.#select&&this.#change)this.#select.removeEventListener?.('change',this.#change);
      this.#periodSelect?.removeEventListener?.('change',this.#periodChange);
      this.removeEventListener('input',this.#pointInput);
      this.#pointInput=null;
      this.#periodSelect=null;
      this.#periodChange=null;
      this.#select=null;
      this.#change=null;
    }
  });
  return true;
}
registerEvolutionMetricExplorer();

function renderEvolutionMetricExplorer(aggregate,metrics,role){
  const professional=role!=='client';
  const window=professional?aggregate?.windows?.d90:aggregate?.windows?.d28;
  const available=metrics.filter((key)=>Boolean(window?.metrics?.[key]));
  if(!available.length)return '';
  const preferred=available.find(key=>Array.isArray(window.metrics[key]?.points)
    &&window.metrics[key].points.some(point=>point&&typeof point.value==='number'&&Number.isFinite(point.value)))||available[0];
  const options=available.map((key)=>
    '<option value="'+escapeHtml(key)+'"'+(key===preferred?' selected':'')+'>'+
    escapeHtml(metricMeta(window.metrics[key],key).label)+'</option>'
  ).join('');
  const select='<div class="m26-panel m26-panel-soft m26-evolution-query" data-m26-evolution-query>'+
    '<label for="m26-evolution-metric-query">Consultar evolución de</label>'+
    '<select id="m26-evolution-metric-query" data-m26-evolution-metric aria-label="Elegir métrica para consultar su evolución">'+
    options+'<option value="all">Todas las métricas</option></select>'+
    '<label for="m26-evolution-period-query">Periodo del gráfico</label>'+
    '<select id="m26-evolution-period-query" data-m26-evolution-period aria-label="Periodo de la evolución">'+
    EVOLUTION_PERIOD_DAYS.map((days)=>'<option value="'+days+'"'+
      (days===(professional?90:28)?' selected':'')+'>'+days+' días</option>').join('')+
    '</select>'+
    '<p data-m26-evolution-query-status role="status" aria-live="polite">'+
    'Selecciona una métrica. Para ver el conjunto completo, elige Todas las métricas.</p></div>';
  const grid='<div class="'+(professional
    ?'m26-data-grid m26-data-grid-professional':'m26-data-grid')+'">'+
    available.map((key)=>metricCard(aggregate,key,role)).join('')+'</div>';
  // If custom elements are unavailable, native HTML retains every card and table.
  return '<m26-evolution-explorer data-m26-evolution-explorer>'+
    select+(professional?'':renderEvolutionStory(aggregate,28))+grid+'</m26-evolution-explorer>';
}

export function renderLongitudinalDataExperience(
  aggregate,
  {role='client'}={}
){
  if(!aggregate?.windows?.d28||!aggregate?.windows?.d90){
    return '';
  }

  const normalizedRole=roleKey(role);
  const professional=normalizedRole!=='client';
  const metrics=professional?COACH_METRICS:CLIENT_METRICS;

  return `<section class="m26-stack m26-data-experience" data-role-density="${professional?'professional':'simple'}"><section class="m26-panel m26-panel-hero m26-data-hero"><p class="m26-eyebrow">Datos y evolución</p><h2>${professional?'Análisis longitudinal':'Tu evolución'}</h2><p>${professional?'Comparativas 7/28/90 días, baseline, tendencia, cobertura y procedencia para apoyar una decisión profesional.':'Una lectura sencilla de tus últimas semanas: cada tarjeta explica el cambio disponible y el siguiente paso sin rellenar días que faltan.'}</p></section>${adherencePanel(aggregate,normalizedRole)}${renderEvolutionMetricExplorer(aggregate,metrics,normalizedRole)}${trustPanel(aggregate,normalizedRole)}<p class="m26-notice m26-data-decision-rule">Dato → contexto → entrenador decide. Las tendencias no cambian automáticamente tu entrenamiento ni constituyen una clasificación clínica.</p></section>`;
}

export const __longitudinalUiInternals=Object.freeze({
  roleKey,
  percent,
  numberText,
  changeCopy,
  trendCopy,
  fallbackTable,
  metricCard,
  metricNextStepCopy,
  rangeText,
  dataDaysText,
  chartReferenceAttributes,
  adherencePanel,
});
