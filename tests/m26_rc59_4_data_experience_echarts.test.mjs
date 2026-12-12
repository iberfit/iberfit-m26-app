import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

import {
  buildLongitudinalLineOption,
  ECHARTS_DATA_EXPERIENCE_VERSION,
  __echartsElementInternals,
} from '../src/m26/data-experience/echarts-element.js';
import {
  renderLongitudinalDataExperience,
  applyEvolutionMetricSelection,
  applyEvolutionPeriodSelection,
  evolutionPeriodReading,
  evolutionReferenceCompatible,
  evolutionStorySnapshot,
} from '../src/m26/data-experience/longitudinal-ui.js';
import {
  buildLongitudinalAggregation,
} from '../src/m26/intelligence/longitudinal-aggregation.js';

const read=(path)=>fs.readFileSync(path,'utf8').replace(/\r\n/g,'\n');

function gitBlobSha1(path){
  const bytes=fs.readFileSync(path);
  return crypto
    .createHash('sha1')
    .update(Buffer.from(`blob ${bytes.length}\0`))
    .update(bytes)
    .digest('hex');
}

const NOW=new Date('2026-08-16T12:00:00.000Z');
const CLIENT='CLIENT-RC594';

function day(offset){
  const date=new Date(NOW);
  date.setUTCDate(date.getUTCDate()-offset);
  return date.toISOString().slice(0,10);
}

function record(offset,{
  provider='health_connect',
  hrvMs=48,
  vfcMethod='rmssd',
}={}){
  return {
    clientId:CLIENT,
    provider,
    date:day(offset),
    steps:8000-offset*5,
    activeMinutes:45,
    sleepMinutes:440,
    restingHeartRate:59,
    hrvMs,
    vfcMethod,
    activeEnergyKcal:480,
    workoutMinutes:38,
    quality:'alta',
    sourceUpdatedAt:`${day(offset)}T23:00:00.000Z`,
  };
}

function stateFixture(){
  return {
    collections:{
      wearableDailySummaries:Array.from(
        {length:90},
        (_,offset)=>record(offset)
      ),
      appointments:[
        {
          id:'A-1',
          clientId:CLIENT,
          scheduledAt:`${day(3)}T10:00:00.000Z`,
          status:'completed',
        },
      ],
      sessionExecutions:[],
      checkins:[],
      iriAssessments:[],
    },
  };
}

test('RC59.4 opción ECharts activa ARIA y mantiene una serie lineal ordinaria',()=>{
  const option=buildLongitudinalLineOption({
    points:[
      {date:'2026-08-15',value:7000},
      {date:'2026-08-16',value:8000},
    ],
    label:'Pasos',
    unit:'pasos',
  });

  assert.equal(ECHARTS_DATA_EXPERIENCE_VERSION,'6.1.0');
  assert.equal(option.aria.enabled,true);
  assert.equal(option.series.length,1);
  assert.equal(option.series[0].type,'line');
  assert.equal(option.series[0].connectNulls,false);
  assert.deepEqual(option.xAxis.data,['2026-08-15','2026-08-16']);
  assert.deepEqual(option.series[0].data,[7000,8000]);
});

test('RC59.4 renderer usa SVG, carga diferida, resize, dispose y movimiento reducido',()=>{
  const source=read('src/m26/data-experience/echarts-element.js');

  assert.match(source,/\{renderer:'svg'\}/u);
  assert.match(source,/IntersectionObserver/u);
  assert.match(source,/rootMargin:'240px 0px'/u);
  assert.match(source,/ResizeObserver/u);
  assert.match(source,/\.dispose\?\.\(\)/u);
  assert.match(source,/prefers-reduced-motion: reduce/u);
  assert.match(source,/data-chart-state','unavailable'/u);
  assert.match(
    source,
    /Gráfico no disponible\. Los mismos datos siguen disponibles en la tabla/u
  );
});

test('RC59.4 contiene fallos tardíos del motor gráfico sin romper la superficie',()=>{
  const source=read('src/m26/data-experience/echarts-element.js');
  let completed=false;

  assert.equal(
    __echartsElementInternals.safeChartOperation(()=>{
      completed=true;
    }),
    true
  );
  assert.equal(completed,true);
  assert.equal(
    __echartsElementInternals.safeChartOperation(()=>{
      throw new Error('resize failed');
    }),
    false
  );

  assert.match(source,/safeChartOperation/u);
  assert.match(source,/#renderUnavailable\(\)/u);
  assert.match(
    source,
    /if\(\s*!resized[\s\S]*lifecycleVersion===this\.#lifecycleVersion[\s\S]*\)\{\s*this\.#renderUnavailable\(\);/u
  );
  assert.match(
    source,
    /if\(!scheduled\)[\s\S]*this\.#renderUnavailable\(\)/u
  );
  assert.match(
    source,
    /this\.#intersectionObserver=null;[\s\S]*void this\.#start\(lifecycleVersion\)/u
  );
  assert.match(
    source,
    /catch\{[\s\S]*this\.#renderUnavailable\(\);\s*\}/u
  );
  assert.match(source,/#lifecycleVersion=0/u);
  assert.match(
    source,
    /const lifecycleVersion=\+\+this\.#lifecycleVersion/u
  );
  assert.match(
    source,
    /const echarts=await loadEchartsModule\(\);[\s\S]*lifecycleVersion!==this\.#lifecycleVersion/u
  );
  assert.match(
    source,
    /chart!==this\.#chart/u
  );
});

test('RC59.4 Cliente recibe lectura simple de 28 días y no densidad profesional',()=>{
  const aggregate=buildLongitudinalAggregation(
    stateFixture(),
    CLIENT,
    {now:NOW}
  );

  const html=renderLongitudinalDataExperience(
    aggregate,
    {role:'client'}
  );

  assert.match(html,/data-role-density="simple"/u);
  assert.match(html,/Tu evolución/u);
  assert.match(html,/Media 28 días/u);
  assert.match(html,/Cobertura/u);
  assert.match(html,/Ver datos del gráfico/u);
  assert.doesNotMatch(html,/7 días<\/span>/u);
  assert.doesNotMatch(html,/Regresión lineal de medias diarias/u);
});

test('RC59.4 Coach recibe 7 28 90 baseline tendencia procedencia y método',()=>{
  const aggregate=buildLongitudinalAggregation(
    stateFixture(),
    CLIENT,
    {now:NOW}
  );

  const html=renderLongitudinalDataExperience(
    aggregate,
    {role:'coach'}
  );

  assert.match(html,/data-role-density="professional"/u);
  assert.match(html,/Análisis longitudinal/u);
  assert.match(html,/7 días/u);
  assert.match(html,/28 días/u);
  assert.match(html,/90 días/u);
  assert.match(html,/Cambio vs\. 28 días previos/u);
  assert.match(html,/regresión lineal/u);
  assert.match(html,/Procedencia:/u);
  assert.match(html,/Confianza y método/u);
});

test('RC59.4 VFC mixta muestra no comparable y no fabrica tendencia',()=>{
  const state=stateFixture();
  state.collections.wearableDailySummaries.push(
    record(2,{
      provider:'apple_health',
      hrvMs:70,
      vfcMethod:'sdnn',
    })
  );

  const aggregate=buildLongitudinalAggregation(
    state,
    CLIENT,
    {now:NOW}
  );
  const html=renderLongitudinalDataExperience(
    aggregate,
    {role:'coach'}
  );

  assert.match(
    html,
    /No comparable: el método de VFC no es homogéneo/u
  );
  assert.match(
    html,
    /Tendencia no comparable por método de VFC/u
  );
  assert.doesNotMatch(html,/mejora|empeora/iu);
});

test('RC59.4 fallback tabular conserva fecha valor y calidad sin datos crudos',()=>{
  const aggregate=buildLongitudinalAggregation(
    stateFixture(),
    CLIENT,
    {now:NOW}
  );
  const html=renderLongitudinalDataExperience(
    aggregate,
    {role:'coach'}
  );

  assert.match(html,/<table>/u);
  assert.match(html,/<th scope="col">Fecha<\/th>/u);
  assert.match(html,/<th scope="col">Calidad<\/th>/u);
  assert.match(html,/alta/u);
  assert.doesNotMatch(html,/CLIENT-RC594/u);
  assert.doesNotMatch(html,/rawHeartRate|rrIntervals|token/iu);
});

test('RC59.4 UI consume agregado longitudinal y no consulta sensores ni wearables',()=>{
  const ui=read('src/m26/data-experience/longitudinal-ui.js');
  const routeVm=read('src/m26/modules/route-view-model.js');
  const routeRender=read('src/m26/modules/route-render.js');

  assert.doesNotMatch(ui,/\/wearables\/|\/telemetry\//u);
  assert.match(routeVm,/buildLongitudinalAggregation/u);
  assert.match(routeVm,/\blongitudinal,/u);
  assert.match(routeRender,/renderLongitudinalDataExperience/u);
  assert.match(
    routeRender,
    /renderLongitudinalDataExperience\(vm\.longitudinal,\{role:vm\.role,decisionPlacement:clientRole\?'none':undefined\}\)/u
  );
});

test('RC59.4 vendor ECharts está fijado al blob oficial y conserva licencias',()=>{
  const files={
    js:'public/m26/vendor/echarts-6.1.0.esm.min.js',
    license:'public/m26/vendor/echarts-6.1.0.LICENSE.txt',
    notice:'public/m26/vendor/echarts-6.1.0.NOTICE.txt',
    d3:'public/m26/vendor/echarts-6.1.0.LICENSE-d3.txt',
  };

  for(const path of Object.values(files)){
    assert.equal(fs.existsSync(path),true);
  }

  assert.equal(
    gitBlobSha1(files.js),
    'b29a5c8de6871ef2599b4ca3c81f75b7bb45f555'
  );
  assert.equal(
    gitBlobSha1(files.license),
    'c633765305b658c2b42837d2b72071d73c0379c5'
  );
  assert.equal(
    gitBlobSha1(files.notice),
    'c6a6e5e43b0d3cf6524297b9fa0c346f96b70602'
  );
  assert.equal(
    gitBlobSha1(files.d3),
    '721bd22ece6587a9408eda1b6a3949c425b5624a'
  );

  assert.ok(fs.statSync(files.js).size>500_000);
  assert.match(read(files.license),/Apache License/u);
  assert.match(read(files.notice),/Apache ECharts/u);
});

test('RC59.4 runtime usa vendor same-origin sin CDN y APP_SHELL lo preserva',()=>{
  const element=read('src/m26/data-experience/echarts-element.js');
  const sw=read('public/m26/sw.js');

  assert.match(
    element,
    /ECHARTS_VENDOR_URL='\/m26\/vendor\/echarts-6\.1\.0\.esm\.min\.js'/u
  );
  assert.doesNotMatch(
    element,
    /cdn\.jsdelivr|unpkg|cdnjs|esm\.sh/iu
  );

  assert.match(
    sw,
    /"\/m26\/vendor\/echarts-6\.1\.0\.esm\.min\.js"/u
  );
  assert.match(
    sw,
    /"\/src\/m26\/data-experience\/echarts-element\.js"/u
  );
  assert.match(
    sw,
    /"\/src\/m26\/data-experience\/longitudinal-ui\.js"/u
  );
  assert.match(
    sw,
    /Historical compatibility markers retained[^\n]*m26-rc59-4/u
  );
  assert.match(
    sw,
    /Historical compatibility markers retained[^\n]*m26-rc59-4/u
  );
});

test('RC59.4 mantiene fallback accesible y política no clínica',()=>{
  const aggregate=buildLongitudinalAggregation(
    stateFixture(),
    CLIENT,
    {now:NOW}
  );
  const html=renderLongitudinalDataExperience(
    aggregate,
    {role:'client'}
  );

  assert.match(html,/Dato → contexto → entrenador decide/u);
  assert.match(html,/no cambian automáticamente/u);
  assert.match(html,/ni constituyen una clasificación clínica/u);
  assert.match(html,/Ver datos del gráfico/u);
});

test('RC59.4 cierra Data Experience y conserva el siguiente rail de retos',()=>{
  const roadmap=read('docs/ROADMAP_RC58_RC64_PREMIUM.md');

  assert.match(
    roadmap,
    /RC59_4=CLOSED_DATA_EXPERIENCE_ECHARTS/u
  );
  assert.match(
    roadmap,
    /RC59_5=(?:IN_PROGRESS|CLOSED)_CHALLENGE_METRICS_FOUNDATION/u
  );
  assert.match(
    roadmap,
    /RC59_2_HEALTH_CONNECT_PHYSICAL_E2E=PENDING_ANDROID_DEVICE/u
  );
});
test('Premium Report Parity queda fijado como gate transversal al nivel IRI',()=>{
  const roadmap=read('docs/ROADMAP_RC58_RC64_PREMIUM.md');
  const spec=read('docs/product/PREMIUM_REPORT_PARITY.md');
  const workflow=read('src/m26/workflows/report-workflow.js');
  const iri=read('src/m26/workflows/iri-report-document.js');

  assert.match(
    roadmap,
    /PREMIUM_REPORT_PARITY=REQUIRED_ALL_FORMAL_REPORTS_IRI_LEVEL/u
  );
  assert.match(spec,/Reference standard: IRI Premium/u);
  assert.match(spec,/periodic progress report/u);
  assert.match(spec,/cycle closeout report/u);
  assert.match(spec,/longitudinal 7 \/ 28 \/ 90-day report/u);
  assert.match(spec,/activity \/ device-data report/u);
  assert.match(spec,/A4\/PDF-grade output/u);
  assert.match(workflow,/format:'a4-premium'/u);
  assert.match(iri,/m26-premium-report-v3/u);
});
test('Functional360 consulta métricas Cliente con selector nativo sin nueva petición remota',()=>{
  const aggregate=buildLongitudinalAggregation(stateFixture(),CLIENT,{now:NOW});
  const html=renderLongitudinalDataExperience(aggregate,{role:'client'});
  assert.match(html,/<m26-evolution-explorer\b/u);
  assert.match(html,/data-m26-evolution-metric/u);
  assert.match(html,/Consultar evolución de/u);
  assert.match(html,/<option value="steps" selected>Pasos<\/option>/u);
  assert.match(html,/<option value="sleepMinutes">Sueño<\/option>/u);
  assert.match(html,/<option value="restingHeartRate">FC en reposo<\/option>/u);
  assert.match(html,/<option value="hrvMs">VFC · Variabilidad de la frecuencia cardíaca<\/option>/u);
  assert.match(html,/<option value="all">Todas las métricas<\/option>/u);
  assert.equal((html.match(/<article class="m26-panel m26-data-metric-card"/gu)||[]).length,4);
  assert.match(html,/data-m26-evolution-query-status role="status" aria-live="polite"/u);
  assert.doesNotMatch(html,/CLIENT-RC594/u);
});

test('Functional360 Coach mantiene siete métricas, tablas y comparativa sin nueva consulta',()=>{
  const aggregate=buildLongitudinalAggregation(stateFixture(),CLIENT,{now:NOW});
  const html=renderLongitudinalDataExperience(aggregate,{role:'coach'});
  for(const key of ['steps','activeMinutes','sleepMinutes','restingHeartRate','hrvMs','activeEnergyKcal','workoutMinutes']){
    assert.match(html,new RegExp('<option value="'+key+'"','u'));
  }
  assert.equal((html.match(/<article class="m26-panel m26-data-metric-card"/gu)||[]).length,7);
  assert.match(html,/Ver datos del gráfico/u);
  assert.match(html,/Confianza y método/u);
});

test('Functional360 selección reversible, valor inválido fail-soft y sin métricas eliminadas',()=>{
  const cards=['steps','sleepMinutes','hrvMs'].map(metric=>({
    dataset:{metric},style:{display:''},hidden:false,
  }));
  assert.equal(applyEvolutionMetricSelection(cards,'sleepMinutes'),'sleepMinutes');
  assert.deepEqual(cards.map(card=>card.hidden),[true,false,true]);
  assert.equal(applyEvolutionMetricSelection(cards,'all'),'all');
  assert.deepEqual(cards.map(card=>card.hidden),[false,false,false]);
  assert.equal(applyEvolutionMetricSelection(cards,'nonexistent'),'steps');
  assert.deepEqual(cards.map(card=>card.hidden),[false,true,true]);
  assert.equal(applyEvolutionMetricSelection([], 'steps'),null);
  assert.equal(applyEvolutionMetricSelection(cards,'hrvMs'),'hrvMs');
  assert.deepEqual(cards.map(card=>card.hidden),[true,true,false]);
});

test('Functional360 consulta exclusivamente colección autorizada sin lecturas extra a Supabase',()=>{
  const source=read('src/m26/data-experience/longitudinal-ui.js');
  const start=source.indexOf('// Functional360: metric consultation');
  const end=source.indexOf('export function renderLongitudinalDataExperience(',start);
  assert.ok(start>=0&&end>start);
  const feature=source.slice(start,end);
  assert.doesNotMatch(feature,/\bfetch\(|\.rpc\(|\bsupabase\.\s*from\(|indexedDB|localStorage|service_role|setInterval/u);
  assert.match(feature,/applyEvolutionMetricSelection/u);
  assert.match(feature,/disconnectedCallback\(\)/u);
  assert.match(feature,/get\?\.\('m26-evolution-explorer'\)/u);
});

test('Functional360 strict CSP: CSS autorizado oculta tarjetas sin estilos inline',()=>{
  const ui=read('src/m26/data-experience/longitudinal-ui.js');
  const css=read('src/m26/design/primitives.css');
  assert.doesNotMatch(ui,/card\.style\.|<m26-evolution-explorer[^>]*style=/u);
  assert.match(css,/m26-evolution-explorer \.m26-data-metric-card\[hidden\]/u);
  assert.match(css,/m26-evolution-explorer \{/u);
});


test('SIGNATURE period selection reuses ready charts, synchronizes badge and keeps fixed references explicit',()=>{
  const points=[{date:'2026-08-16',value:7000,quality:'alta'}];
  const attrs={'data-label':'Pasos','data-unit':'pasos','data-reference-value':'6500','data-reference-label':'Media 28 días'};
  let calls=0,clones=0;
  const chart={
    getAttribute(name){return attrs[name]??null;},
    cloneNode(){clones++;throw Error('ready chart must not be replaced');},
    updateSeries(next,description){
      calls++;
      assert.deepEqual(next,points);
      assert.match(description,/7 días.*Media 28 días/u);
      return true;
    },
  };
  const status={},chip={},meter={hidden:true,value:0};
  const card={dataset:{currentPeriod:'28'},getAttribute(){return JSON.stringify({7:{points,daysWithData:1,coverage:1/7}});},
    querySelector(selector){return {'m26-echart':chart,'[data-m26-visible-period-label]':status,'[data-m26-visible-period-chip]':chip,'[data-period-coverage]':meter}[selector]||null;}};
  assert.equal(applyEvolutionPeriodSelection([card],7),7);
  assert.equal(card.dataset.currentPeriod,'7');
  assert.equal(chip.textContent,'7 días');
  assert.equal(meter.hidden,false);
  assert.equal(meter.value,1/7);
  assert.match(status.textContent,/7 días · 1 día con dato, 14 % de cobertura/u);
  assert.equal(calls,1);
  assert.equal(clones,0);
  applyEvolutionPeriodSelection([card],7);
  assert.equal(calls,1,'same period is a no-op');
});

test('SIGNATURE period selection retains lifecycle replacement fallback for non-ready charts',()=>{
  const attrs={},replacement={setAttribute(name,value){attrs[name]=value;}};
  let replaced=0;
  const chart={getAttribute(name){return name==='data-label'?'Pasos':null;},
    updateSeries(){return false;},cloneNode(){return replacement;},
    replaceWith(node){assert.equal(node,replacement);replaced++;}};
  const card={dataset:{currentPeriod:'28'},getAttribute(){return JSON.stringify({7:{points:[],daysWithData:0}});},
    querySelector(selector){return selector==='m26-echart'?chart:null;}};
  applyEvolutionPeriodSelection([card],7);
  assert.equal(replaced,1);
  assert.equal(attrs['data-points'],'[]');
  assert.match(attrs['aria-label'],/7 días/u);
  assert.equal(card.dataset.currentPeriod,'7');
});


test('SIGNATURE daily chart preserves real calendar gaps and genuine zero values',()=>{
  const option=buildLongitudinalLineOption({
    points:[{date:'2026-08-14',value:0},{date:'2026-08-16',value:7000}],
    calendarStart:'2026-08-13',calendarEnd:'2026-08-17',
  });
  assert.deepEqual(option.xAxis.data,['2026-08-13','2026-08-14','2026-08-15','2026-08-16','2026-08-17']);
  assert.deepEqual(option.series[0].data,[null,0,null,7000,null]);
  assert.equal(option.series[0].connectNulls,false);
  assert.equal(option.series[0].smooth,false);
  assert.equal(option.series[0].showSymbol,true);
  assert.deepEqual(option.series[0].markPoint.data[0].coord,['2026-08-16',7000]);
});

test('SIGNATURE calendar windows are bounded, civil-date correct and reject contradictory daily points',()=>{
  const leap=buildLongitudinalLineOption({points:[{date:'2024-02-29',value:2}],calendarStart:'2024-02-28',calendarEnd:'2024-03-01'});
  assert.deepEqual(leap.xAxis.data,['2024-02-28','2024-02-29','2024-03-01']);
  assert.deepEqual(leap.series[0].data,[null,2,null]);
  for(const [start,end] of [['2026-02-30','2026-03-01'],['2026-08-17','2026-08-16'],['2025-01-01','2026-01-01']]){
    assert.throws(()=>buildLongitudinalLineOption({calendarStart:start,calendarEnd:end}),/M26_ECHART_CALENDAR_RANGE_INVALID/u);
  }
  const day={date:'2026-08-16',value:2};
  for(const points of [[day,day],[{date:'2026-08-14',value:1}],[{label:'invalid',value:1}]]){
    assert.throws(()=>buildLongitudinalLineOption({points,calendarStart:'2026-08-15',calendarEnd:'2026-08-17'}),/M26_ECHART_CALENDAR_POINT_INVALID/u);
  }
  const annual=buildLongitudinalLineOption({points:[day],calendarStart:'2026-01-01',calendarEnd:'2026-12-31'});
  assert.equal(annual.series[0].data.length,365);
  assert.equal(annual.series[0].data.filter(v=>v!==null).length,1);
});

test('SIGNATURE daily windows are wired to the authorized aggregate and explain gaps',()=>{
  const aggregate=buildLongitudinalAggregation(stateFixture(),CLIENT,{now:NOW});
  const html=renderLongitudinalDataExperience(aggregate,{role:'client'});
  assert.match(html,/data-calendar-start="2026-07-20" data-calendar-end="2026-08-16"/u);
  assert.match(html,/Los huecos del gráfico representan días sin registro, no valores cero/u);
});

test('SIGNATURE selected period reading never extrapolates annual or mixed-method evidence',()=>{
  const aggregate=buildLongitudinalAggregation(stateFixture(),CLIENT,{now:NOW});
  const week=evolutionPeriodReading(aggregate.windows.d7.metrics.steps,7,'pasos');
  const year=evolutionPeriodReading(aggregate.windows.d365.metrics.steps,365,'pasos');
  assert.equal(week.daysWithData,'7 / 7');
  assert.equal(week.coverage,'100 %');
  assert.equal(week.coverageRatio,1);
  assert.equal(year.coverageRatio,90/365);
  assert.equal(evolutionPeriodReading({daysWithData:null},7).coverageRatio,null);
  assert.equal(evolutionPeriodReading({daysWithData:8},7).coverageRatio,null);
  assert.equal(year.daysWithData,'90 / 365');
  assert.equal(year.coverage,'25 %');
  assert.notEqual(week.average,year.average);
  const empty=evolutionPeriodReading({daysWithData:0,average:0,latest:0,min:0,max:0},7,'pasos');
  assert.equal(empty.average,'—');assert.equal(empty.latest,'—');assert.equal(empty.coverage,'0 %');
  assert.equal(empty.coverageRatio,0);
  assert.match(renderLongitudinalDataExperience(aggregate,{role:'client'}),/data-period-coverage min="0" max="1"/u);
  const zero=evolutionPeriodReading({daysWithData:1,average:0,latest:0,min:0,max:0,comparable:true},7,'pasos');
  assert.equal(zero.average,'0 pasos');assert.equal(zero.latest,'0 pasos');
  const mixed=evolutionPeriodReading({daysWithData:2,average:45,latest:42,min:42,max:48,comparable:false},7,'ms');
  assert.equal(mixed.average,'—');assert.equal(mixed.range,'—');assert.equal(mixed.latest,'42 ms');
  assert.match(renderLongitudinalDataExperience(aggregate,{role:'client'}),/data-m26-period-reading/u);
});

test('SIGNATURE story uses confirmed workout count rather than attendance or external activity and never invents annual totals',()=>{
  const aggregate={clientId:'qa-story',progress:{d7:{clientId:'qa-story',days:7,confirmedWorkoutExecutions:3,completedSessions:9,checkins:2,pendingConfirmationWorkouts:1},d28:{clientId:'other',days:28,confirmedWorkoutExecutions:99}},windows:{d7:{days:7,daysWithAnyData:5},d365:{days:365,daysWithAnyData:80}}};
  const week=evolutionStorySnapshot(aggregate,7);
  assert.equal(week.workouts,3);assert.equal(week.checkins,2);assert.equal(week.pending,1);assert.equal(week.deviceDays,5);
  assert.equal(evolutionStorySnapshot(aggregate,28).workouts,null);
  const year=evolutionStorySnapshot(aggregate,365);
  assert.equal(year.workouts,null);assert.equal(year.checkins,null);assert.equal(year.deviceDays,80);
  assert.equal(evolutionStorySnapshot(aggregate,30),null);
  const real=buildLongitudinalAggregation(stateFixture(),CLIENT,{now:NOW});
  const actual=evolutionStorySnapshot(real,7);
  assert.equal(actual.workouts,0);
  assert.equal(actual.checkins,0);
  assert.equal(actual.deviceDays,7);
  assert.equal(actual.trainingStartAt,real.progress.d7.startAt);
  const client=renderLongitudinalDataExperience(real,{role:'client'});
  assert.match(client,/<strong>0<\/strong><p>Entrenamientos confirmados disponibles/u);
  assert.match(client,/Entrenamiento y bienestar · periodo móvil/u);
  assert.match(client,/data-m26-evolution-story/u);
  assert.match(client,/Rango 28 días/u);
  assert.doesNotMatch(client,/CLIENT-RC594/u);
  assert.doesNotMatch(renderLongitudinalDataExperience(real,{role:'coach'}),/data-m26-evolution-story/u);
});


test('PM09E fixed references require compatible provider and known HRV method',()=>{
 const current={key:'hrvMs',providers:['health_connect'],daysWithData:3,comparable:true,vfcMethod:'rmssd'};
 assert.equal(evolutionReferenceCompatible(current,current),true);
 for(const other of [{...current,providers:['apple_health']},{...current,providers:['health_connect','apple_health']},{...current,vfcMethod:'sdnn'},{...current,vfcMethod:null},{...current,comparable:false},{...current,daysWithData:0},{...current,key:'steps'},null])
   assert.equal(evolutionReferenceCompatible(current,other),false);
 assert.equal(evolutionReferenceCompatible({...current,key:'steps',vfcMethod:null},{...current,key:'steps',vfcMethod:null}),true);
});
test('PM09E coverage distinguishes unknown from observed zero and rejects inverted ranges',()=>{
 assert.equal(evolutionPeriodReading({daysWithData:null},7).context,'Cobertura no disponible.');
 assert.equal(evolutionPeriodReading({daysWithData:0},7).context,'Sin días con datos en este periodo.');
 assert.equal(evolutionPeriodReading({daysWithData:2,min:30,max:10},7,'ms').range,'—');
 assert.equal(evolutionPeriodReading({daysWithData:2,min:0,max:10},7,'ms').range,'0 ms – 10 ms');
});
test('PM09E selected period suppresses incompatible references and restores compatible references without replacing ready chart',()=>{
 const base={key:'steps',providers:['health_connect'],daysWithData:1,comparable:true,points:[{date:'2026-08-16',value:7000}]};
 const attrs={'data-label':'Pasos','data-unit':'pasos','data-reference-value':'6500','data-reference-label':'Media 28 días'};
 const calls=[];
 const chart={getAttribute:n=>attrs[n]??null,setAttribute:(n,v)=>{attrs[n]=v},removeAttribute:n=>{delete attrs[n]},cloneNode(){throw Error('unexpected clone')},updateSeries(points,description){calls.push({description,suppressed:attrs['data-reference-suppressed']});return true}};
 const status={};
 const card={dataset:{currentPeriod:'28'},getAttribute(){return JSON.stringify({28:base,7:{...base,providers:['apple_health']},90:{...base,daysWithData:2},365:{...base,daysWithData:null}})},querySelector:s=>s==='m26-echart'?chart:s==='[data-m26-visible-period-label]'?status:null};
 applyEvolutionPeriodSelection([card],7);
 assert.equal(calls[0].suppressed,'true');assert.doesNotMatch(calls[0].description,/Media 28 días/u);
 applyEvolutionPeriodSelection([card],90);
 assert.equal(calls[1].suppressed,undefined);assert.match(calls[1].description,/Media 28 días/u);
 applyEvolutionPeriodSelection([card],365);
 assert.match(status.textContent,/Cobertura no disponible/u);assert.doesNotMatch(status.textContent,/0 días con dato/u);
});
