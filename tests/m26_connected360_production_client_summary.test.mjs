import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {formatConnected360ProductionSummary,connected360WorkoutHistory,createConnected360SummaryReader,connected360WorkoutMix,connected360ActivityPage,connected360ActivityPageParams,connected360WorkoutDays,connected360ActivityDisplayParts,connected360RecentTrainingRows,connected360RecentTimeline,connected360ActivityContinuity} from '../src/m26/wearables/v46-production-summary.js';

const empty=()=>({ok:true,provider:'health_connect',heartRateDaily:[],exerciseEvidence:[]});

test('initial Client screen never invents a wearable measurement before consent',()=>{
  const message=formatConnected360ProductionSummary(empty());
  assert.match(message,/Todavía no hay mediciones sincronizadas/u);
  assert.match(message,/permisos de Android/u);
  assert.doesNotMatch(message,/Sincronización automática completada/u);
});

test('workouts without general pulse are visible but never count as confirmed IBERFIT sessions',()=>{
  const message=formatConnected360ProductionSummary({...empty(),exerciseEvidence:[{sport:'running'}]});
  assert.match(message,/Sin frecuencia cardíaca general registrada/u);
  assert.match(message,/Actividades observadas \(7 días\): 1/u);
  assert.match(message,/No son entrenamientos confirmados/u);
  assert.match(message,/origen físico del reloj no está verificado/u);
});

test('only bounded known fields display, without untrusted tags or device identity',()=>{
  const message=formatConnected360ProductionSummary({...empty(),
    heartRateDaily:[
      {date:'2026-10-11',samples:20,minBpm:60,maxBpm:130},
      {date:'2026-10-12',samples:7821,minBpm:55,maxBpm:175,
        deviceId:'watch-secret',sourceKey:'<script>alert(1)</script>'},
    ],
    exerciseEvidence:[{sport:'running',deviceId:'watch-secret'}],
  });
  assert.match(message,/FC general del 2026-10-12 · 7821 mediciones/u);
  assert.match(message,/55–175 lpm/u);
  assert.match(message,/FC general no equivale a FC en reposo/u);
  assert.doesNotMatch(message,/watch-secret|script|restingHeartRate|clínico/iu);
});

test('invalid counts and pulse values never become plausible measurements',()=>{
  const message=formatConnected360ProductionSummary({...empty(),
    heartRateDaily:[{date:'2026-10-12',samples:'7821',minBpm:-2,maxBpm:800}],
  });
  assert.match(message,/FC general del 2026-10-12/u);
  assert.doesNotMatch(message,/7821|800|–2 lpm/u);
});

test('invalid server summary fails closed instead of showing a healthy sync',()=>{
  for(const value of [null,{},'bad',{...empty(),ok:false},
    {...empty(),provider:'apple_health'},
    {...empty(),heartRateDaily:null},{...empty(),exerciseEvidence:null}]){
    assert.throws(()=>formatConnected360ProductionSummary(value),/M26_V46_PROD_SUMMARY_INVALID/u);
  }
});

test('post-sync Client history refresh fences stale owner and older responses',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  const sync=controller.slice(controller.indexOf('async function autoSyncNativeProviders'),controller.indexOf('const foregroundSync=createWearableForegroundSync'));
  assert.match(sync,/savedPage=savedPage\|\|page\?\.ok===true/u);
  assert.match(sync,/if\(signal\?\.aborted\|\|!canContinue\(\)\)return results;/u);
  assert.match(sync,/if\(result\?\.ok===true\|\|\(savedPage&&result\?\.skipped==='no-recent-observations'\)\)\{[\s\S]*?void refreshProductionSummary\(wrap,\{supersede:true\}\)/u);
  assert.match(controller,/void refreshProductionSummary\(wrap\)/u);
  assert.match(controller,/const requestEpoch=\+\+productionSummaryEpoch/u);
  assert.match(controller,/requestEpoch===productionSummaryEpoch/u);
  assert.match(controller,/expected\.ownerId===current\.ownerId&&expected\.clientId===current\.clientId/u);
  assert.match(controller,/productionSummaryEpoch\+=1/u);
  assert.match(controller,/target\.textContent=formatConnected360ProductionSummary\(response,\{nativeAvailable:Boolean\(productionSync\)\}\)/u);
  assert.match(controller,/Datos existentes se conservan|Los datos existentes se conservan/u);
});

test('imported activity list displays actual type, date, duration and optional distance in reverse chronology',()=>{
  const now=new Date('2026-10-13T12:00:00Z');
  const row=(sport,startedAt,endedAt,extra={})=>({sport,startedAt,endedAt,linkedToTraining:false,...extra});
  const exerciseEvidence=[
    row('running','2026-10-11T10:00:00Z','2026-10-11T10:30:00Z',{distanceMeters:5000}),
    row('strength','2026-10-12T10:00:00Z','2026-10-12T10:45:00Z',{deviceId:'private-device'}),
    row('cycling','2026-10-10T10:00:00Z','2026-10-10T11:05:00Z',{distanceMeters:0}),
  ];
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence},{now});
  assert.deepEqual(rows.map(x=>x.label),['Fuerza','Carrera','Ciclismo']);
  assert.match(rows[0].detail,/45 min/u);
  assert.doesNotMatch(rows[0].detail,/km|0 m|private-device/u);
  assert.match(rows[1].detail,/30 min · 5 km/u);
  assert.match(rows[2].detail,/1 h 5 min · 0 m/u);
  assert.ok(Object.isFrozen(rows)&&rows.every(Object.isFrozen));
});
test('invalid, future, linked and malformed observations never become external workout details',()=>{
  const now=new Date('2026-10-13T12:00:00Z');
  const base={sport:'running',startedAt:'2026-10-12T10:00:00Z',endedAt:'2026-10-12T10:30:00Z'};
  const exerciseEvidence=[null,{...base,sport:'<script>'},{...base,startedAt:'2026-10-12T10:00:00'},
    {...base,endedAt:'2026-10-14T10:30:00Z'},{...base,linkedToTraining:true},{...base,distanceMeters:'5000'}];
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence},{now});
  assert.equal(rows.length,1);
  assert.doesNotMatch(rows[0].detail,/km|script/u);
  assert.deepEqual(connected360WorkoutHistory({...empty(),exerciseEvidence:Array(11).fill(base)},{now}),[]);
});
test('history shares the fenced production read, uses safe text nodes and never claims complete coverage',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  const section=controller.slice(controller.indexOf('async function refreshProductionSummary'),controller.indexOf('async function autoSyncNativeProviders'));
  assert.match(section,/if\(stillCurrent\(\)\)\{[\s\S]*connected360WorkoutHistory\(response,\{now\}\)/u);
  assert.match(section,/document\.createTextNode/u);
  assert.match(section,/Hasta 10 actividades de los últimos 7 días/u);
  assert.doesNotMatch(section,/innerHTML|insertAdjacentHTML/u);
  assert.match(section,/history\.replaceChildren\(\);history\.hidden=true/u);
});

test('browser empty history does not imply native access or a future browser sync',()=>{
  const message=formatConnected360ProductionSummary(empty(),{nativeAvailable:false});
  assert.match(message,/aplicación Android compatible/u);
  assert.doesNotMatch(message,/se intentará sincronizar automáticamente/u);
});
test('browser and native history reuse one owner-scoped read with no browser login request',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  const app=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
  assert.match(app,/productionHistoryEnabled:runtime\.environment==='production'&&runtime\.qaOnly===false/u);
  assert.match(controller,/function appendProductionHistory\(/u);
  const browser=controller.slice(controller.indexOf('if(!productionSync&&canReadProductionHistory()'),controller.indexOf('// Show only inside the Android Canary QA container.'));
  assert.match(browser,/appendProductionHistory\(wrap\)/u);
  assert.doesNotMatch(browser,/refreshProductionSummary|requestPermissions|authorize\(/u);
  assert.match(controller,/action==='prod-connected360-history'[\s\S]{0,150}await refreshProductionSummary/u);
  assert.match(controller,/productionHistoryMutationDepth===0/u);
  assert.match(controller,/stillOwner\(\)&&wrap.isConnected&&requestEpoch===productionSummaryEpoch/u);
  assert.match(controller,/clearProductionHistorySurface\(\);\s*foregroundSync\.invalidate\(\);\s*try\{await remoteSync.deleteAll/u);
  assert.match(controller,/clearProductionHistorySurface\(\);\s*productionSync\?\.invalidate\(\);\s*foregroundSync\.invalidate\(\);\s*try\{await remoteSync.revoke/u);
});

test('post-import refresh supersedes an older summary and retired owner cannot reopen it',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(controller,/refreshProductionSummary\(wrap,\{supersede:true\}\)/u);
  assert.match(controller,/if\(refresh\?\.disabled&&!supersede\)return/u);
  assert.match(controller,/canReadProductionHistory=\(\)=>!productionHistoryRetired/u);
  assert.match(controller,/clearOwner:\(\)=>\{\s*productionHistoryRetired=true/u);
});

test('visible Client Hoy and Actividad share the existing owner history without repeating the device list',()=>{
  const home=readFileSync(new URL('../src/m26/wearables/client-health-snapshot.js',import.meta.url),'utf8');
  const routes=readFileSync(new URL('../src/m26/modules/route-render.js',import.meta.url),'utf8');
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(home,/data-prod-connected360-feed="compact" hidden/u);
  assert.match(routes,/vm\.role==='client'\?'<section class="m26-panel" data-prod-connected360-feed="full" hidden/u);
  assert.match(controller,/appendProductionHistory\(wrap,\{feed:true\}\);[\s\S]{0,100}void refreshProductionSummary\(wrap\)/u);
  assert.match(controller,/const rows=today\?connected360TodayRows\(allRows,\{now\}\):allRows/u);
  assert.match(routes,/renderClientTodayActivity\(\)/u);
  assert.match(controller,/if\(!feed\)appendProductionHistory\(wrap,\{native:true\}\)/u);
});
test('summary read coalesces replacements, bounds reuse, refreshes after receipt and never reuses another owner',async()=>{
  let clock=100,calls=0,resolve;
  const reader=createConnected360SummaryReader({now:()=>clock});
  const pending=new Promise(r=>{resolve=r});
  const first=reader.read('owner-a',()=>{calls++;return pending;});
  assert.equal(reader.read('owner-a',()=>{throw Error('duplicate');}),first);
  resolve('a');assert.equal(await first,'a');assert.equal(calls,1);
  assert.equal(await reader.read('owner-a',()=>{throw Error('duplicate');}),'a');
  assert.equal(await reader.read('owner-a',()=>{calls++;return 'fresh';},{force:true}),'fresh');
  clock+=15000;
  assert.equal(await reader.read('owner-a',()=>{calls++;return 'expired';}),'expired');
  assert.equal(await reader.read('owner-b',()=>{calls++;return 'b';}),'b');
  reader.clear();
  assert.equal(await reader.read('owner-b',()=>{calls++;return 'after-clear';}),'after-clear');
  assert.equal(calls,5);
});
test('late read after privacy invalidation never becomes reusable',async()=>{
  const reader=createConnected360SummaryReader();
  let resolve;
  const pending=reader.read('owner-a',()=>new Promise(r=>{resolve=r}));
  await Promise.resolve();
  reader.clear();
  const fresh=await reader.read('owner-a',()=> 'fresh');
  const retired=assert.rejects(pending,/SUMMARY_READ_RETIRED/u);
  resolve('retired');await retired;
  assert.equal(fresh,'fresh');
  assert.equal(await reader.read('owner-a',()=>{throw Error('duplicate');}),'fresh');
});

test('privacy retirement before a queued summary read prevents unnecessary remote work',async()=>{
  const reader=createConnected360SummaryReader();
  let calls=0;
  const pending=reader.read('owner-a',()=>{calls++;return 'old';});
  reader.clear();
  await assert.rejects(pending,/SUMMARY_READ_RETIRED/u);
  assert.equal(calls,0);
});

test('Evolución shows a bounded activity mix, never a training completion or total workload',()=>{
  const now=new Date('2026-10-13T12:00:00Z');
  const row=(sport,startedAt,endedAt)=>({sport,startedAt,endedAt,linkedToTraining:false});
  const observations=[
    row('running','2026-10-12T10:00:00Z','2026-10-12T10:30:00Z'),
    row('running','2026-10-12T10:00:00Z','2026-10-12T10:30:00Z'),
    row('strength','2026-10-11T10:00:00Z','2026-10-11T10:30:00Z'),
  ];
  const mix=connected360WorkoutMix(connected360WorkoutHistory({...empty(),exerciseEvidence:observations},{now}));
  assert.deepEqual(mix.map(row=>row.label),['Carrera','Fuerza']);
  assert.ok(mix.every(row=>row.detail.includes('30 min')&&!Object.hasOwn(row,'count')));
  assert.deepEqual(connected360WorkoutMix([{label:'<script>'}]),[]);
  assert.ok(Object.isFrozen(mix)&&mix.every(Object.isFrozen));
  const routes=readFileSync(new URL('../src/m26/modules/route-render.js',import.meta.url),'utf8');
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  const progress=routes.slice(routes.indexOf('export function renderProgressRoute(vm)'),routes.indexOf('export function renderActivityRoute(vm)'));
  assert.match(progress,/if\(vm\.role==='client'\)\{[\s\S]*data-prod-connected360-feed="evolution" hidden/u);
  const inactive=routes.slice(routes.indexOf('export function renderActivityRoute(vm)'),routes.indexOf('// The newest confirmed wellbeing check-in'));
  assert.match(inactive,/vm\.role==='client'\?'<section class="m26-panel" data-prod-connected360-feed="full" hidden/u);
  assert.match(controller,/connected360WorkoutMix\(rows\)/u);
  assert.match(controller,/No mide el cumplimiento del plan/u);
});
test('invalid civil dates and rolled-over 24h timestamps are never rendered as observations',()=>{
  const now=new Date('2026-03-04T12:00:00Z');
  const exerciseEvidence=[
    {sport:'running',startedAt:'2026-02-30T10:00:00Z',endedAt:'2026-03-02T10:30:00Z'},
    {sport:'running',startedAt:'2026-03-02T24:00:00Z',endedAt:'2026-03-03T00:30:00Z'},
    {sport:'cycling',startedAt:'2026-03-03T10:00:00-03:00',endedAt:'2026-03-03T10:30:00-03:00'},
  ];
  assert.deepEqual(connected360WorkoutHistory({...empty(),exerciseEvidence},{now}).map(row=>row.label),['Ciclismo']);
});

test('workout mean heart rate is optional, sample-backed and never inferred from daily pulse',()=>{
  const now=new Date('2026-10-13T12:00:00Z');
  const row={sport:'running',startedAt:'2026-10-12T10:00:00Z',endedAt:'2026-10-12T10:30:00Z',linkedToTraining:false};
  const display=patch=>connected360WorkoutHistory({...empty(),exerciseEvidence:[{...row,authorizationState:'current',...patch}]},{now})[0].detail;
  assert.match(display({avgBpm:148,heartRateSamples:120}),/FC media 148 lpm/u);
  for(const authorizationState of [undefined,null,'unknown','retained','unrecognized'])
    assert.doesNotMatch(display({authorizationState,avgBpm:148,heartRateSamples:120}),/FC media/u);
  for(const patch of [{avgBpm:148},{avgBpm:148,heartRateSamples:0},{avgBpm:'148',heartRateSamples:120},{avgBpm:241,heartRateSamples:120},{heartRateSamples:120,minBpm:100,maxBpm:190},{avgBpm:0,heartRateSamples:120}])
    assert.doesNotMatch(display(patch),/FC media/u);
});

test('running pace uses elapsed time and valid distance, never claims active pace',()=>{
  const now=new Date('2026-10-13T12:00:00Z');
  const row={sport:'running',startedAt:'2026-10-12T10:00:00Z',endedAt:'2026-10-12T10:30:00Z',distanceMeters:5000};
  const display=patch=>connected360WorkoutHistory({...empty(),exerciseEvidence:[{...row,...patch}]},{now})[0].detail;
  assert.match(display({}),/Ritmo total estimado 6:00 min\/km/u);
  assert.match(display({sport:'interval_running',distanceMeters:5400}),/Ritmo total estimado 5:33 min\/km/u);
  assert.match(display({endedAt:'2026-10-12T10:29:59Z'}),/Ritmo total estimado 6:00 min\/km/u);
  for(const patch of [{sport:'cycling'},{sport:'walking'},{sport:'strength'},{sport:'hiit'},
    {distanceMeters:null},{distanceMeters:0},{distanceMeters:99},{distanceMeters:'5000'},
    {distanceMeters:NaN},{distanceMeters:Infinity},{distanceMeters:500001},
    {distanceMeters:100000},{distanceMeters:100}])
    assert.doesNotMatch(display(patch),/Ritmo total estimado/u);
  assert.doesNotMatch(display({}),/Ritmo activo|en movimiento/u);
});

const pageNow=new Date('2026-10-13T12:00:00Z');
const pageRow=(n,startedAt='2026-10-12T10:00:00.000000Z')=>({
  id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),
  sport:'running',startedAt,endedAt:'2026-10-12T10:30:00.000000Z',
  distanceMeters:5000,avgBpm:148,heartRateSamples:120,linkedToTraining:false,authorizationState:'current',
});
const pageDto=(exerciseEvidence,nextCursor=null)=>({
  ok:true,schema:'iberfit.connected360.activity-page.v1',provider:'health_connect',exerciseEvidence,nextCursor,
});
test('activity page accepts stable equal-timestamp keys, bounded 20 items and measured fields',()=>{
  const items=Array.from({length:20},(_,i)=>pageRow(30-i));
  const last=items.at(-1),cursor={id:last.id,startedAt:last.startedAt};
  const first=connected360ActivityPage(pageDto(items,cursor),{now:pageNow});
  assert.equal(first.rows.length,20);
  assert.deepEqual(first.nextCursor,cursor);
  assert.match(first.rows[0].detail,/FC media 148 lpm/u);
  assert.ok(Object.isFrozen(first)&&Object.isFrozen(first.rows)&&Object.isFrozen(first.nextCursor));
  assert.ok(!Object.hasOwn(first.rows[0],'id'));
  const next=connected360ActivityPage(pageDto([pageRow(10)]),{cursor,now:pageNow});
  assert.equal(next.rows.length,1);assert.equal(next.nextCursor,null);
  assert.deepEqual(connected360ActivityPageParams(cursor),{p_before_started_at:cursor.startedAt,p_before_id:cursor.id});
  assert.deepEqual(connected360ActivityPageParams(),{p_before_started_at:null,p_before_id:null});
});
test('activity page rejects oversized, duplicate, replayed, malformed and out-of-order evidence',()=>{
  const a=pageRow(2),b=pageRow(1),cursor={id:a.id,startedAt:a.startedAt};
  const invalid=[
    pageDto(Array.from({length:21},(_,i)=>pageRow(22-i))),
    pageDto([b,a]),pageDto([a,a]),pageDto([{...a,sport:'unknown'}]),
    pageDto([{...a,linkedToTraining:true}]),pageDto([{...a,id:'opaque-source-secret'}]),
    pageDto([a],cursor),{...pageDto([]),provider:'apple_health'},
    {...pageDto([]),schema:'unknown'}, {...pageDto([]),nextCursor:undefined},
  ];
  for(const dto of invalid)assert.throws(()=>connected360ActivityPage(dto,{now:pageNow}),/M26_V48_ACTIVITY_/u);
  assert.throws(()=>connected360ActivityPage(pageDto([a]),{cursor,now:pageNow}),/M26_V48_ACTIVITY_/u);
  assert.throws(()=>connected360ActivityPageParams({id:a.id,startedAt:'2026-02-30T10:00:00.000000Z'}),/M26_V48_ACTIVITY_/u);
  assert.equal(connected360ActivityPage(pageDto([]),{cursor,now:pageNow}).rows.length,0);
});
test('activity page preserves submillisecond order without coercing cursor timestamps',()=>{
  const a=pageRow(1,'2026-10-12T10:00:00.000002Z'),b=pageRow(2,'2026-10-12T10:00:00.000001Z');
  assert.equal(connected360ActivityPage(pageDto([a,b]),{now:pageNow}).rows.length,2);
  assert.throws(()=>connected360ActivityPage(pageDto([b,a]),{now:pageNow}),/M26_V48_ACTIVITY_/u);
});
test('full activity UI is explicit, capability-gated and fenced on owner changes',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(controller,/response\.activityHistoryAvailable===true/u);
  assert.match(controller,/async function renderActivityPage/u);
  assert.match(controller,/const page=await transport\.connected360ProductionActivityPage\(token,cursor\);\s*if\(!stillCurrent\(\)\|\|!history\.isConnected\)return/u);
  assert.match(controller,/button\.isConnected/u);
});

test('imported workouts group by Chilean start day, not UTC, preserving each separate session',()=>{
  const now=new Date('2026-11-28T12:00:00Z');
  const workout=(sport,startedAt,endedAt)=>({sport,startedAt,endedAt,linkedToTraining:false});
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:[
    workout('running','2026-11-28T00:30:00Z','2026-11-28T01:00:00Z'),
    workout('strength','2026-11-27T12:00:00Z','2026-11-27T12:45:00Z'),
    workout('cycling','2026-11-28T03:15:00Z','2026-11-28T04:00:00Z'),
    workout('running','2026-11-27T02:45:00Z','2026-11-27T03:15:00Z'),
    workout('running','2026-11-27T13:00:00Z','2026-11-27T13:30:00Z'),
  ]},{now});
  const days=connected360WorkoutDays(rows);
  assert.deepEqual(days.map(d=>d.dayKey),['2026-11-28','2026-11-27','2026-11-26']);
  assert.deepEqual(days.map(d=>d.rows.map(row=>row.label)),[['Ciclismo'],['Carrera','Carrera','Fuerza'],['Carrera']]);
  assert.match(days[1].rows[0].dayDetail,/21:30/u);
  assert.match(days[2].rows[0].dayDetail,/23:45/u);
  assert.ok(Object.isFrozen(days)&&days.every(d=>Object.isFrozen(d)&&Object.isFrozen(d.rows)));
  assert.equal(days.flatMap(d=>d.rows).length,5);
});
test('a day crossing a page boundary is explicitly continued, never merged or dropped',()=>{
  const items=[pageRow(3),pageRow(2)];
  const page=connected360ActivityPage(pageDto(items),{now:pageNow});
  const days=connected360WorkoutDays(page.rows,{beforeStartedAt:'2026-10-12T11:00:00.000000Z'});
  assert.equal(days.length,1);assert.equal(days[0].continued,true);assert.equal(days[0].rows.length,2);
  assert.equal(connected360WorkoutDays(page.rows)[0].continued,false);
  assert.equal(connected360WorkoutDays(page.rows,{beforeStartedAt:'2026-10-13T11:00:00.000000Z'})[0].continued,false);
  assert.deepEqual(connected360WorkoutDays([]),[]);
});
test('recent and paginated activity UI reuse the day renderer, preserving the separate Evolution overview',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(controller,/children\.push\(heading,note,\.\.\.\(combined\?\[renderActivityJournalPage\(document,timelineRows,null,\{allowDateFilter:!fullHistory\}\)\]:renderProductionWorkoutDays\(document,timelineRows\)\)\)/u);
  assert.match(controller,/renderActivityJournalPage\(document,page\.rows,cursor\?\.startedAt\?\?null,\{day,allowDateFilter:false\}\)/u);
  assert.match(controller,/const visible=connected360FilterActivityRows\(rows,filter,source,day\)/u);
  assert.match(controller,/return renderWorkoutDaysWithOverlap\(document,rows,beforeStartedAt,new Set\(connected360ActivityOverlapRows\(rows\)\)\)/u);
  assert.match(controller,/const overlaps=new Set\(connected360ActivityOverlapRows\(rows\)\)/u);
  assert.match(controller,/const groups=renderWorkoutDaysWithOverlap\(document,visible,beforeStartedAt,overlaps\);\s*list\.replaceChildren\(\.\.\.groups\)/u);
  assert.match(controller,/group\.dataset\.prodConnected360Day=day\.dayKey/u);
  assert.match(controller,/connected360WorkoutMix\(rows\)/u);
});

test('combined recent chronology orders individual training and imported records without treating either as the other',()=>{
  const now=new Date('2026-11-28T12:00:00Z');
  const imported=connected360WorkoutHistory({...empty(),exerciseEvidence:[
    {sport:'running',startedAt:'2026-11-27T12:00:00Z',endedAt:'2026-11-27T12:45:00Z',distanceMeters:5000,linkedToTraining:false},
    {sport:'cycling',startedAt:'2026-11-26T12:00:00Z',endedAt:'2026-11-26T12:45:00Z',linkedToTraining:false},
  ]},{now});
  const confirmed=connected360RecentTrainingRows([
    {completedAt:'2026-11-27T21:00:00Z',title:'Fuerza'},
    {completedAt:'2026-11-27T11:00:00Z',title:'Movilidad'},
    {completedAt:'2026-11-27T02:30:00Z',title:'Sesión nocturna'},
    {completedAt:'2026-11-21T11:59:00Z',title:'Fuera de ventana'},
    {completedAt:'2026-11-29T00:00:00Z',title:'Futura'},
    {completedAt:'2026-11-27',title:'Sin hora'},
    {completedAt:'2026-02-30T12:00:00Z',title:'Inválida'},
  ],{now});
  assert.equal(confirmed.length,3);
  const timeline=connected360RecentTimeline(imported,confirmed);
  const days=connected360WorkoutDays(timeline);
  assert.deepEqual(days.map(d=>d.dayKey),['2026-11-27','2026-11-26']);
  assert.deepEqual(days[0].rows.map(r=>[r.label,r.source]),[['Fuerza','iberfit'],['Carrera','imported'],['Movilidad','iberfit']]);
  assert.deepEqual(days[1].rows.map(r=>r.source),['iberfit','imported']);
  assert.match(days[0].rows[0].dayDetail,/Finalizado 18:00/u);
  assert.match(days[0].rows[1].dayDetail,/09:00/u);
  assert.equal(timeline.length,5);
  assert.deepEqual(connected360RecentTimeline(confirmed,imported),[]);
  assert.ok(Object.isFrozen(timeline)&&Object.isFrozen(confirmed[0]));
});
test('combined recent view is bounded and canonical confirmation remains mandatory',()=>{
  const now=new Date('2026-11-28T12:00:00Z');
  const confirmed=connected360RecentTrainingRows(Array.from({length:25},(_,i)=>({
    completedAt:new Date(now.getTime()-i*60000).toISOString(),title:'Sesión '+i,
  })),{now});
  assert.equal(confirmed.length,20);
  assert.equal(confirmed[0].label,'Sesión 0');
  assert.equal(connected360WorkoutDays(connected360RecentTimeline([],confirmed))[0].rows.length,20);
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(controller,/confirmedSessionExecutionsForClient\(store\.getState\(\),clientId,\{requireCompleted:true\}\)/u);
  assert.match(controller,/sessionExecutionIsCompleted\(record,\{allowDatedFallback:false\}\)/u);
  assert.match(controller,/completedAt:sessionExecutionCompletionDate\(record\)/u);
  assert.match(controller,/combined\?connected360RecentTimeline\(rows,recentConfirmedTrainingRows\(expected\.clientId,now\)\):rows/u);
  assert.match(controller,/row\.source==='iberfit'\?'Entrenamiento IBERFIT confirmado':row\.provider==='apple_health'\?'Actividad importada · Apple Salud':'Actividad importada · Health Connect'/u);
  assert.match(controller,/Los registros de dos fuentes pueden corresponder a una misma sesión/u);
});

test('five recorded running days are positive context, not proof of no recovery or plan completion',()=>{
  const now=new Date('2026-11-28T18:00:00Z');
  const run=(day,sport='running')=>({sport,startedAt:'2026-11-'+day+'T12:00:00Z',
    endedAt:'2026-11-'+day+'T12:40:00Z',distanceMeters:5000,linkedToTraining:false,authorizationState:'current'});
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:[
    run(27),run(26),run(25),run(24),run(23),run(23),run(22,'walking'),
  ]},{now});
  const signal=connected360ActivityContinuity(rows,{now});
  assert.equal(signal.days,5);
  assert.equal(signal.runningDays,5);
  assert.equal(signal.activityDays,6);
  assert.equal(signal.discipline,'running');
  assert.equal(signal.periodStart,'2026-11-23');
  assert.equal(signal.periodEnd,'2026-11-27');
  assert.equal(signal.coverage,'partial');
  assert.equal(signal.interpretation,'presence_only');
  assert.equal(signal.automaticPlanChange,false);
  assert.ok(Object.isFrozen(signal));
  const five=connected360ActivityContinuity(rows.filter(r=>r.label==='Carrera'),{now});
  assert.equal(five.days,5);assert.equal(five.discipline,'running');
  assert.equal(connected360ActivityContinuity(rows.filter(r=>r.dayKey!=='2026-11-25'),{now}),null);
  assert.equal(connected360ActivityContinuity(rows,{now:new Date('2026-11-30T18:00:00Z')}),null);
  assert.equal(connected360ActivityContinuity([],{now}),null);
  assert.equal(connected360ActivityContinuity([...rows,{...rows[0],dayKey:'2026-11-28'}],{now}),null);
});
test('canonical training and device records on same day count only once; no inferred sport',()=>{
  const now=new Date('2026-11-28T18:00:00Z');
  const imported=connected360WorkoutHistory({...empty(),exerciseEvidence:
    [25,26,27,28].map(day=>({sport:'running',startedAt:'2026-11-'+day+'T12:00:00Z',endedAt:'2026-11-'+day+'T12:30:00Z',authorizationState:'current'})),
  },{now});
  const confirmed=connected360RecentTrainingRows([
    {title:'Carrera',completedAt:'2026-11-24T18:00:00Z'},
    {title:'Fuerza',completedAt:'2026-11-28T15:00:00Z'},
  ],{now});
  assert.equal(connected360ActivityContinuity(imported,{now}),null);
  const signal=connected360ActivityContinuity(connected360RecentTimeline(imported,confirmed),{now});
  assert.equal(signal.days,5);assert.equal(signal.discipline,'mixed');
  assert.equal(signal.periodEnd,'2026-11-28');
});
test('activity continuity is local read-only context, not an adherence or diagnosis mutation',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(controller,/connected360ActivityContinuity\(timelineRows,\{now\}\)/u);
  assert.match(controller,/Los registros disponibles no permiten determinar si descansaste ni si necesitas cambiar el entrenamiento\./u);
  assert.match(controller,/context\.dataset\.prodConnected360Continuity='true'/u);
});

test('sport coverage counts unique observed civil days, never number of workouts or total load',()=>{
  const now=new Date('2026-11-28T18:00:00Z');
  const row=(sport,day,hour)=>({sport,startedAt:'2026-11-'+day+'T'+hour+':00:00Z',endedAt:'2026-11-'+day+'T'+hour+':30:00Z'});
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:[
    row('running',28,12),row('running',28,13),row('running',27,12),row('cycling',27,12),
  ]},{now});
  const mix=connected360WorkoutMix(rows);
  assert.deepEqual(mix.map(r=>[r.label,r.observedDays]),[['Carrera',2],['Ciclismo',1]]);
  assert.ok(mix.every(r=>!Object.hasOwn(r,'totalLoad')&&!Object.hasOwn(r,'totalDistance')));
  assert.equal(connected360WorkoutMix([{label:'Carrera',detail:'Registro'}])[0].observedDays,null);
});


test('observed sport ranges retain per-metric day coverage and never imply comparable performance',()=>{
  const now=new Date('2026-11-28T18:00:00Z');
  const row=(day,hour,d,avg,hr=20)=>({sport:'running',startedAt:'2026-11-'+day+'T'+hour+':00:00Z',endedAt:'2026-11-'+day+'T'+hour+':30:00Z',distanceMeters:d,avgBpm:avg,heartRateSamples:hr});
  const records=connected360WorkoutHistory({...empty(),exerciseEvidence:[
    row(28,12,5000,150),row(28,13,4000,152),row(27,12,6000,140,0),row(26,12,null,130,0)
  ]},{now});
  const mix=connected360WorkoutMix(records)[0];
  assert.equal(mix.observedDays,3);
  assert.equal(mix.ranges.find(r=>r.key==='distanceMeters').observedDays,2);
  assert.equal(mix.ranges.find(r=>r.key==='distanceMeters').min,4000);
  assert.equal(mix.ranges.find(r=>r.key==='distanceMeters').max,6000);
  assert.equal(mix.ranges.find(r=>r.key==='elapsedPaceSecondsPerKm').min,300);
  assert.equal(mix.ranges.find(r=>r.key==='elapsedPaceSecondsPerKm').max,450);
  assert.equal(mix.ranges.find(r=>r.key==='elapsedSeconds').observedDays,3);
  assert.equal(mix.ranges.some(r=>r.key==='averageBpm'),false);
  assert.ok(Object.isFrozen(mix.ranges));
  assert.equal(connected360WorkoutMix(records.slice(0,2))[0].ranges.length,0);
});

test('V48 guarded candidate keeps raw storage private and distinguishes retained owner history',()=>{
  const sql=readFileSync(new URL('../supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql',import.meta.url),'utf8');
  const rollback=readFileSync(new URL('../supabase/release-procedures/connected360_v48_owner_activity_history_v1.rollback.sql',import.meta.url),'utf8');
  const baseline=readFileSync(new URL('../supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql',import.meta.url),'utf8');
  const marker='CREATE OR REPLACE FUNCTION public.m26_wearable_v46_my_summary_prod_v1()';
  const old=baseline.slice(baseline.indexOf(marker),baseline.indexOf('\n\n-- V44 stays IMMUTABLE.'));
  const pairs=source=>[...source.matchAll(/d:=replace\(d,\$before\$([^]*?)\$before\$,\$after\$([^]*?)\$after\$\);/gu)].map(m=>[m[1],m[2]]);
  const transform=(source,patches)=>patches.reduce((body,[before,after])=>{
    assert.equal(body.split(before).length,2,'exact transform anchor');
    return body.replace(before,after);
  },source);
  const candidate=transform(old,pairs(sql));
  assert.equal(transform(candidate,pairs(rollback)),old);
  assert.match(candidate,/AND provider='health_connect' AND link_status='unlinked'/u);
  assert.match(sql,/74ce2bde4cb3edef05b2be6e6ed0d071/u);
  assert.match(rollback,/6dbbb0b2fb17b97fb10cdfb4a158dd33/u);
  assert.match(sql,/6dbbb0b2fb17b97fb10cdfb4a158dd33/u);
  assert.match(sql,/p\.user_id=v_owner AND p\.client_id=v_client AND p\.role::text='client'/u);
  assert.match(sql,/w\.owner_user_id=v_owner AND w\.client_id=v_client/u);
  assert.match(sql,/pg_try_advisory_xact_lock/u);
  assert.match(sql,/CASE WHEN current_grant THEN 'current' ELSE 'retained' END/u);
  assert.match(sql,/CASE WHEN v_hr AND current_grant AND heart_rate_samples>0 THEN heart_rate_avg END/u);
  assert.match(sql,/LANGUAGE sql SECURITY INVOKER SET search_path TO ''/u);
  assert.match(sql,/ORDER BY w\.observed_started_at DESC,w\.id DESC LIMIT 21/u);
  assert.doesNotMatch(sql,/GRANT SELECT ON TABLE|CREATE TABLE|ALTER TABLE|source_record_key|source_app_key/iu);
  assert.doesNotMatch(rollback,/CASCADE/iu);
});

test('retained and legacy activity stays visible without producing current device continuity',()=>{
  const now=new Date('2026-11-28T18:00:00Z');
  const evidence=[24,25,26,27,28].map(day=>({sport:'running',startedAt:'2026-11-'+day+'T12:00:00Z',endedAt:'2026-11-'+day+'T12:30:00Z',distanceMeters:5000,avgBpm:150,heartRateSamples:20}));
  for(const authorizationState of ['retained',undefined,'unrecognized']){
    const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:evidence.map(row=>({...row,authorizationState}))},{now});
    assert.equal(rows.length,5);
    assert.equal(connected360ActivityContinuity(rows,{now}),null);
    assert.ok(rows.every(row=>row.measurements.averageBpm===null));
  }
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:evidence.map(row=>({...row,authorizationState:'current'}))},{now});
  assert.equal(connected360ActivityContinuity(rows,{now}).days,5);
  assert.ok(rows.every(row=>row.authorizationState==='current'));
});

test('V48 owner history preserves older stored sessions independently of recent query or acquisition windows',()=>{
  const recent=pageRow(2);
  const historical={...pageRow(1,'2024-01-15T10:00:00.000000Z'),
    endedAt:'2024-01-15T10:40:00.000000Z',authorizationState:'retained'};
  const result=connected360ActivityPage(pageDto([recent,historical]),{now:pageNow});
  assert.equal(result.rows.length,2);
  assert.equal(result.rows[1].dayKey,'2024-01-15');
  assert.equal(result.rows[1].authorizationState,'retained');
  assert.equal(result.rows[1].measurements.averageBpm,null);
  const sql=readFileSync(new URL('../supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql',import.meta.url),'utf8');
  const page=sql.slice(sql.indexOf('WITH candidates AS ('),sql.indexOf('DO $patch$'));
  assert.match(page,/LIMIT 21/u);
  assert.doesNotMatch(page,/observed_started_at\s*>=|interval\s*'\d+ days'|\bDELETE FROM\b/iu);
});

test('V48 historical page requires a live owner session rather than only a cached JWT',()=>{
  const sql=readFileSync(new URL('../supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql',import.meta.url),'utf8');
  const page=sql.slice(0,sql.indexOf('DO $patch$'));
  assert.match(page,/FROM auth\.sessions s/u);
  assert.ok(page.includes("THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END"));
  assert.ok(page.includes('s.user_id=v_owner AND (s.not_after IS NULL OR s.not_after>pg_catalog.now())'));
  assert.equal((sql.match(/^COMMIT;$/gm)||[]).length,1);
});


test('V48 legacy Health Connect summary does not relabel records of future providers',()=>{
  const sql=readFileSync(new URL('../supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql',import.meta.url),'utf8');
  const summary=sql.slice(sql.indexOf('DO $patch$'));
  assert.match(summary,/FROM public\.m26_wearable_exercise_evidence_v46\s+WHERE owner_user_id=v_owner AND client_id=v_client\s+AND provider='health_connect' AND link_status='unlinked'/u);
});

test('swimming history exposes estimated elapsed pace in min/100 m, not min/km',()=>{
  const now=new Date('2026-11-28T15:00:00Z');
  const workout={sport:'swimming',startedAt:'2026-11-28T12:00:00Z',endedAt:'2026-11-28T12:30:00Z',distanceMeters:1500,linkedToTraining:false};
  const result=connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence:[workout]},{now});
  assert.equal(result[0].label,'Natación');
  assert.equal(result[0].measurements.elapsedPaceSecondsPer100m,120);
  assert.equal(result[0].measurements.elapsedPaceSecondsPerKm,null);
  assert.match(result[0].detail,/2:00 min\/100 m/u);
  const unknown=connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence:[{...workout,distanceMeters:null}]},{now});
  assert.equal(unknown[0].measurements.elapsedPaceSecondsPer100m,null);
});

test('summary retirement: a late successful result cannot cross an owner switch',async()=>{
 const reader=createConnected360SummaryReader();let resolve;
 const old=reader.read('owner-a',()=>new Promise(r=>{resolve=r;}));
 await Promise.resolve();const rejected=assert.rejects(old,/SUMMARY_READ_RETIRED/u);
 assert.equal(await reader.read('owner-b',()=> 'new'),'new');resolve('private old');await rejected;
 assert.equal(await reader.read('owner-b',()=>{throw Error('unexpected read');}),'new');
});
test('summary retirement: force refresh retires even coalesced consumers',async()=>{
 const reader=createConnected360SummaryReader();let resolve;
 const old=reader.read('owner-a',()=>new Promise(r=>{resolve=r;}));
 const duplicate=reader.read('owner-a',()=>{throw Error('duplicate');});assert.equal(duplicate,old);
 await Promise.resolve();const rejected=assert.rejects(old,/SUMMARY_READ_RETIRED/u);
 assert.equal(await reader.read('owner-a',()=> 'updated',{force:true}),'updated');resolve('obsolete');await rejected;
});
test('summary retirement: errors from obsolete owner are replaced by generic retirement',async()=>{
 const reader=createConnected360SummaryReader();let reject;
 const old=reader.read('owner-a',()=>new Promise((_,r)=>{reject=r;}));await Promise.resolve();
 const retired=assert.rejects(old,e=>e.message==='M26_V46_SUMMARY_READ_RETIRED');reader.clear();
 reject(Error('private provider detail'));await retired;
});
test('summary retirement: current network errors remain actionable and retryable',async()=>{
 const reader=createConnected360SummaryReader();
 await assert.rejects(reader.read('owner-a',()=>{throw Error('network');}),/network/u);
 assert.equal(await reader.read('owner-a',()=> 'recovered'),'recovered');
});
test('summary retirement: queued load is not dispatched after revocation',async()=>{
 const reader=createConnected360SummaryReader();let calls=0;
 const old=reader.read('owner-a',()=>{calls++;return 'old';});reader.clear();
 await assert.rejects(old,/SUMMARY_READ_RETIRED/u);assert.equal(calls,0);
});


test('SIGNATURE activity chronology renders semantic dates, distinct origins and retained notices as text',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  const renderer=controller.slice(controller.indexOf('export function renderProductionWorkoutDays('),controller.indexOf('export function createWearableController('));
  assert.match(renderer,/date\.setAttribute\('datetime',day\.dayKey\)/u);
  assert.match(renderer,/list\.setAttribute\('role','list'\)/u);
  assert.match(renderer,/item\.dataset\.activityOrigin=row\.source==='iberfit'\?'confirmed':'imported'/u);
  assert.match(renderer,/detail\.textContent=row\.dayDetail/u);
  assert.match(renderer,/titleRow\.append\(label,detail\)/u);
  assert.match(renderer,/titleRow\.dataset\.activityClock='observed'/u);
  assert.match(renderer,/Registro conservado de una autorización anterior/u);
  assert.doesNotMatch(renderer,/innerHTML|insertAdjacentHTML|\bfetch\(|\.rpc\(|localStorage/u);
  const css=readFileSync(new URL('../src/m26/design/role-surfaces.css',import.meta.url),'utf8').split('/* SIGNATURE · Connected360 chronology:')[1]?.split('/* SIGNATURE · lazy, schematic muscle atlas')[0];
  assert.ok(css);
  assert.match(css,/overflow-wrap:anywhere/u);
  assert.match(css,/forced-colors:active/u);
  assert.doesNotMatch(css,/display\s*:\s*none|visibility\s*:\s*hidden/u);
});

test('SIGNATURE activity metrics preserve source values, zero distance and estimated pace semantics',()=>{
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:[
    {sport:'swimming',startedAt:'2026-10-12T10:00:00Z',endedAt:'2026-10-12T10:30:00Z',distanceMeters:1000},
    {sport:'cycling',startedAt:'2026-10-11T10:00:00Z',endedAt:'2026-10-11T11:05:00Z',distanceMeters:0}
  ]},{now:new Date('2026-10-13T12:00:00Z')});
  assert.deepEqual(connected360ActivityDisplayParts(rows[0]).metrics,[
    {label:'Duración total',value:'30 min'},
    {label:'Distancia',value:'1 km'},
    {label:'Ritmo total estimado',value:'3:00 min/100 m'}
  ]);
  assert.deepEqual(connected360ActivityDisplayParts(rows[1]).metrics,[
    {label:'Duración total',value:'1 h 5 min'},
    {label:'Distancia',value:'0 m'}
  ]);
  const apple=connected360ActivityDisplayParts({source:'imported',dayDetail:'09:00 · Duración activa 32 min · Duración total 45 min · 5 km · Ritmo activo estimado 6:24 min/km'});
  assert.deepEqual(apple.metrics.map(m=>m.label),['Duración activa','Duración total','Distancia','Ritmo activo estimado']);
  assert.equal(connected360ActivityDisplayParts({source:'iberfit',dayDetail:'Finalizado 18:00'}),null);
  assert.equal(connected360ActivityDisplayParts({source:'imported',dayDetail:'09:00 · formato futuro'}),null);
  assert.equal(connected360ActivityDisplayParts({source:'imported',dayDetail:'99:00 · 5 km'}),null);
});

test('Today shows all available imported rows of the current Santiago civil day, not yesterday',async()=>{
  const {connected360TodayRows}=await import('../src/m26/wearables/v46-production-summary.js');
  const now=new Date('2026-12-05T19:00:00Z');
  const input=connected360WorkoutHistory({...empty(),exerciseEvidence:[
    {sport:'running',startedAt:'2026-12-05T02:30:00Z',endedAt:'2026-12-05T03:30:00Z'},
    ...[6,8,10,12].map(h=>({sport:'running',startedAt:'2026-12-05T'+String(h).padStart(2,'0')+':00:00Z',endedAt:'2026-12-05T'+String(h).padStart(2,'0')+':30:00Z',distanceMeters:5000}))
  ]},{now});
  const rows=connected360TodayRows(input,{now});
  assert.equal(rows.length,4);
  assert.ok(rows.every(row=>row.dayKey==='2026-12-05'));
  assert.ok(rows[0].orderAt>rows[1].orderAt);
  assert.equal(connected360TodayRows(input,{now:new Date('2026-12-06T03:05:00Z')}).length,0);
});

test('journal filter only selects authorized visible rows and preserves order',async()=>{
  const {connected360FilterActivityRows}=await import('../src/m26/wearables/v46-production-summary.js');
  const rows=[{source:'imported',label:'Carrera',orderAt:3},{source:'imported',label:'Ciclismo',orderAt:2},{source:'imported',label:'Carrera',orderAt:1}];
  assert.deepEqual(connected360FilterActivityRows(rows,'Carrera'),[rows[0],rows[2]]);
  assert.deepEqual(connected360FilterActivityRows(rows,''),rows);
  assert.deepEqual(connected360FilterActivityRows(rows,'Natación'),[]);
  assert.equal(connected360FilterActivityRows(rows,'Carrera').length,2);
});

test('signed native automatic sync starts after authentication and resumes without a visit to device settings',()=>{
  const app=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(app,/wearables\.mount\(\{syncInitial:false\}\);[\s\S]{0,700}wearables\.queueNativeInitialSync\(\)/u);
  assert.match(controller,/queueNativeInitialSync:\(\)=>\{[\s\S]{0,200}requestForegroundSync\(\{force:true\}\)/u);
  assert.match(controller,/function onForegroundVisibility\(\)\{[\s\S]{0,1200}foregroundSync\.invalidate\(\);[\s\S]{0,600}requestForegroundSync\(\);/u);
  assert.match(controller,/function onPageShow\(\)\{[\s\S]{0,400}requestForegroundSync\(\);/u);
  assert.match(controller,/function onOnline\(\)\{[\s\S]{0,1300}requestForegroundSync\(\{force:true\}\);/u);
  assert.match(controller,/runPage:\(\)=>productionSync\.sync\(\{signal\}\)/u);
});


test('longitudinal navigation restores keyboard focus, preserves live status and uses touch-sized controls',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  const css=readFileSync(new URL('../src/m26/design/role-surfaces.css',import.meta.url),'utf8');
  const history=controller.slice(controller.indexOf("async function renderActivityPage(cursor,previousCursors,day='')"),controller.indexOf('async function autoSyncNativeProviders'));
  assert.match(history,/heading\.tabIndex=-1/u);
  assert.match(history,/history\.replaceChildren\(heading,status\);\s*heading\.focus\?\.\(\);/u);
  assert.match(history,/history\.append\(search,\.\.\.groups,makeControls\(\.\.\.controls\)\)/u);
  assert.match(history,/status\.setAttribute\('role','status'\)/u);
  assert.match(css,/\.m26-activity-history-navigation>button\{min-height:44px/u);
});

test('Connected360 candidate Today retains all loaded activities and Evolution bounds Android recent observations',async()=>{
 const {connected360RecentOwnerRows,connected360TodayRows}=await import('../src/m26/wearables/v46-production-summary.js');
 const now=new Date('2026-12-05T23:00:00Z');
 const rows=Array.from({length:20},(_,i)=>({
   source:'imported',provider:'health_connect',authorizationState:'current',label:'Carrera',
   orderAt:Date.parse('2026-12-05T06:00:00Z')+i*1800000,dayKey:'2026-12-05',
   dayLabel:'5 de diciembre',dayDetail:'Actividad',detail:'Actividad'
 }));
 assert.equal(connected360TodayRows(rows,{now}).length,20);
 const recent=connected360RecentOwnerRows(rows,{now,provider:'health_connect'});
 assert.equal(recent.length,10);
 assert.equal(connected360WorkoutMix(recent)[0].observedDays,1);
 const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
 assert.match(controller,/mode==='compact'\?connected360TodayRows\(page\.rows,\{now:at\}\):recent/u);
 assert.match(controller,/mode==='compact'\?connected360TodayRows\(view\.rows,\{now:at\}\):view\.rows/u);
 assert.match(controller,/connected360RecentOwnerRows\(page\.rows,\{now:at,limit:10,provider:'health_connect'\}\)/u);
});
test('Cycling Evolution preserves observed speed ranges with distinct elapsed and active time bases',()=>{
 const now=new Date('2026-11-28T18:00:00Z');
 const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:[27,28].map((day,i)=>({
   sport:'cycling',startedAt:'2026-11-'+day+'T12:00:00Z',endedAt:'2026-11-'+day+'T13:00:00Z',distanceMeters:20000+i*10000
 }))},{now});
 const range=connected360WorkoutMix(rows)[0].ranges.find(r=>r.key==='elapsedSpeedKmh');
 assert.equal(range.min,20);assert.equal(range.max,30);assert.equal(range.observedDays,2);
 assert.equal(connected360WorkoutMix(rows.slice(0,1))[0].ranges.some(r=>r.key==='elapsedSpeedKmh'),false);
 const apple=rows.map((r,i)=>({...r,provider:'apple_health',measurements:{...r.measurements,activeSpeedKmh:24+i*4}}));
 const ranges=connected360WorkoutMix(apple)[0].ranges;
 assert.equal(ranges.some(r=>r.key==='elapsedSpeedKmh'),false);
 assert.equal(ranges.find(r=>r.key==='activeSpeedKmh').observedDays,2);
 const running=rows.map(r=>({...r,label:'Carrera'}));
 assert.equal(connected360WorkoutMix(running)[0].ranges.some(r=>r.key==='elapsedSpeedKmh'),false);
});

test('MASTERY journal filters origin independently of titles without merging overlapping observations',async()=>{
 const {connected360FilterActivityRows,connected360ActivitySource}=await import('../src/m26/wearables/v46-production-summary.js');
 const rows=[
  {source:'imported',provider:'apple_health',label:'Carrera',orderAt:3},
  {source:'iberfit',label:'Carrera',orderAt:3},
  {source:'imported',label:'Carrera',orderAt:3},
  {source:'imported',provider:'health_connect',label:'Ciclismo',orderAt:1}
 ];
 assert.deepEqual(connected360FilterActivityRows(rows,'Carrera'),rows.slice(0,3));
 assert.deepEqual(connected360FilterActivityRows(rows,'Carrera','iberfit'),[rows[1]]);
 assert.deepEqual(connected360FilterActivityRows(rows,'','health_connect'),rows.slice(2));
 assert.deepEqual(connected360FilterActivityRows(rows,'Carrera','apple_health'),[rows[0]]);
 assert.equal(connected360ActivitySource({source:'imported',provider:'other'}),null);
 assert.deepEqual(connected360FilterActivityRows(rows,'','other'),[]);
 assert.ok(Object.isFrozen(connected360FilterActivityRows(rows,'','health_connect')));
});
test('MASTERY Health Connect owner projection rejects explicitly conflicting provider rows',()=>{
 const row={sport:'running',startedAt:'2026-10-12T10:00:00Z',endedAt:'2026-10-12T10:30:00Z',distanceMeters:5000};
 const now=new Date('2026-10-13T12:00:00Z');
 assert.equal(connected360WorkoutHistory({...empty(),exerciseEvidence:[row]},{now}).length,1);
 assert.equal(connected360WorkoutHistory({...empty(),exerciseEvidence:[{...row,provider:'health_connect'}]},{now}).length,1);
 for(const provider of ['apple_health','garmin','unknown'])
  assert.equal(connected360WorkoutHistory({...empty(),exerciseEvidence:[{...row,provider}]},{now}).length,0);
});
test('MASTERY journal source filters remain local, accessible and explicitly page limited',()=>{
 const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
 const renderer=controller.slice(controller.indexOf('export function renderActivityJournalPage('),controller.indexOf('export function createWearableController('));
 assert.match(renderer,/Origen de los registros/u);
 assert.match(renderer,/status\.setAttribute\('role','status'\)/u);
 assert.match(renderer,/No hay registros con estos filtros en esta página/u);
 assert.match(renderer,/labelsForSource/u);
 assert.doesNotMatch(renderer,/innerHTML|\bfetch\(|\.rpc\(|localStorage/u);
 assert.match(controller,/resumen reciente de Health Connect \(hasta 10 registros\)/u);
});


test('PM07C paginated Health Connect requires explicit authorization provenance and unlinked evidence',()=>{
  const row=pageRow(1);
  const valid=connected360ActivityPage(pageDto([row]),{now:pageNow});
  assert.equal(valid.rows[0].provider,'health_connect');
  assert.equal(valid.rows[0].authorizationState,'current');
  for(const invalid of [
    {...row,authorizationState:undefined},{...row,authorizationState:'unknown'},
    {...row,linkedToTraining:undefined},{...row,linkedToTraining:null},
    {...row,endedAt:'2026-10-12T10:30:00Z'},{...row,provider:'apple_health'},
  ])assert.throws(()=>connected360ActivityPage(pageDto([invalid]),{now:pageNow}),/M26_V48_ACTIVITY_/u);
  const retained=connected360ActivityPage(pageDto([{...row,authorizationState:'retained'}]),{now:pageNow});
  assert.equal(retained.rows[0].measurements.averageBpm,null);
  assert.equal(retained.rows[0].provider,'health_connect');
});

test('PM07C dual history reuses local filters and retries the failed source and page',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.ok(controller.includes("mode==='full'?(scoped.matchingCount?[renderActivityJournalPage(document,rows,target?.startedAt??null,{day,allowDateFilter:false})]"));
  assert.ok(controller.includes("mode==='full')children.push(renderActivityJournalPage(document,view.rows))"));
  assert.ok(controller.includes('load(failedRead.target,failedRead.history,failedRead.source,failedRead.day)'));
  assert.ok(controller.includes('failedRead={target,history:[...history],source,day}'));
  assert.ok(controller.includes('refreshPending=false;failedRead=null;epoch++'));
  assert.ok(controller.includes('No hay actividades importadas en esta página.'));
  assert.ok(controller.includes("navigation.append(button('Volver al resumen',()=>load(null,[],null)))"));
});


test('PM07D sport ranges never pool providers or authorization generations',()=>{
  const now=new Date('2026-11-28T18:00:00Z');
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:[27,28].map(day=>({
    sport:'running',startedAt:'2026-11-'+day+'T12:00:00Z',endedAt:'2026-11-'+day+'T12:30:00Z',
    distanceMeters:5000,authorizationState:'current',heartRateSamples:25,avgBpm:140,
  }))},{now});
  const mixed=connected360WorkoutMix([rows[0],{...rows[1],provider:'apple_health'}])[0];
  assert.equal(mixed.rangeBoundary,'mixed-provider');
  assert.equal(mixed.observedDays,2);
  assert.deepEqual(mixed.ranges,[]);
  const retained=connected360WorkoutMix([rows[0],{...rows[1],authorizationState:'retained'}])[0];
  assert.equal(retained.rangeBoundary,'mixed-authorization');
  assert.deepEqual(retained.ranges,[]);
  assert.deepEqual(connected360WorkoutMix([{...rows[0],provider:'foreign'}]),[]);
  const old=connected360WorkoutMix(rows.map(row=>({...row,authorizationState:'retained'})))[0];
  assert.equal(old.ranges.some(range=>range.key==='averageBpm'),false);
  assert.ok(old.ranges.some(range=>range.key==='distanceMeters'));
});
test('PM07D latest observation and per-metric dates survive unsorted and sparse history',()=>{
  const now=new Date('2026-11-28T18:00:00Z');
  const rows=connected360WorkoutHistory({...empty(),exerciseEvidence:[26,27,28].map(day=>({
    sport:'swimming',startedAt:'2026-11-'+day+'T12:00:00Z',endedAt:'2026-11-'+day+'T12:30:00Z',
    distanceMeters:day===27?null:day===26?950:1500,authorizationState:'current',
  }))},{now});
  const sport=connected360WorkoutMix([...rows].reverse())[0];
  assert.equal(sport.detail,rows[0].detail);
  assert.equal(sport.observedDays,3);
  assert.equal(sport.rangeBoundary,null);
  const distance=sport.ranges.find(range=>range.key==='distanceMeters');
  assert.equal(distance.text,'950 m — 1500 m'.replace('1500',new Intl.NumberFormat('es-CL',{maximumFractionDigits:2}).format(1500)));
  assert.equal(distance.observedDays,2);
  assert.equal(distance.firstObservedDay,'2026-11-26');
  assert.equal(distance.lastObservedDay,'2026-11-28');
  assert.ok(Object.isFrozen(distance));
});
test('PM07D all Evolution views disclose the evidence coverage and descriptive range boundary',()=>{
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.equal((controller.match(/Los registros de distinto origen o autorización no se combinan en rangos\./gu)||[]).length,3);
  assert.equal((controller.match(/Rangos de los registros disponibles; no acreditan mejora ni condiciones comparables\./gu)||[]).length,3);
  assert.ok(controller.includes("range.text+' · Días con medición: '+range.observedDays"));
});


test('PM09A new mastery surfaces preserve native disclosure, keyboard focus and adaptive touch controls',()=>{
  const css=readFileSync(new URL('../src/m26/design/role-surfaces.css',import.meta.url),'utf8');
  const admin=readFileSync(new URL('../src/m26/admin/admin.css',import.meta.url),'utf8');
  const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(css,/\.m26-activity-filters\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,13rem\),1fr\)\)/u);
  assert.match(css,/\.m26-activity-filter\[hidden\]\{display:none\}/u);
  assert.match(css,/\.m26-activity-filter select\{min-height:48px;width:100%/u);
  assert.ok(controller.includes("navigation.className='m26-activity-history-navigation'"));
  assert.match(css,/\[data-coach-progression-evidence\]>summary\{\s*min-block-size:44px/u);
  assert.match(css,/\[data-coach-progression-evidence\]>summary:focus-visible\{outline:2px solid/u);
  assert.match(admin,/\.m26-admin-availability-editor summary\{min-height:44px;display:list-item/u);
  assert.match(admin,/\.m26-admin-availability-editor summary::marker\{color:var\(--iberfit-color-accent-strong\)\}/u);
  assert.match(admin,/\.m26-admin-availability-editor :is\(input,select\)\{width:100%;font-size:16px\}/u);
  assert.match(admin,/\.m26-admin-availability-editor :is\(summary,input,select,button\):focus-visible\{outline-color:Highlight\}/u);
});

test('UX04B orders sports metrics for reading without changing measurements or time basis',async()=>{
 const {connected360ActivityMetricPresentation}=await import('../src/m26/wearables/v46-production-summary.js');
 const row={source:'imported',label:'Carrera',dayDetail:'07:30 · Duración total 30 min · 5 km · FC media 148 lpm · Ritmo total estimado 6:00 min/km'};
 assert.deepEqual(connected360ActivityMetricPresentation(row),{time:'07:30',metrics:[
  {label:'Distancia',value:'5 km'},{label:'Ritmo total estimado',value:'6:00 min/km'},
  {label:'Duración total',value:'30 min'},{label:'Frecuencia cardíaca media',value:'148 lpm'}
 ]});
 const apple={...row,label:'Ciclismo',dayDetail:'07:30 · Duración activa 25 min · Duración total 30 min · 10 km · Velocidad activa estimada 24 km/h'};
 assert.deepEqual(connected360ActivityMetricPresentation(apple).metrics.map(m=>m.label),['Distancia','Velocidad activa estimada','Duración activa','Duración total']);
 assert.deepEqual(connected360ActivityMetricPresentation({...row,label:'Fuerza',dayDetail:'07:30 · 30 min · FC media 148 lpm'}).metrics.map(m=>m.label),['Duración total','Frecuencia cardíaca media']);
 assert.equal(connected360ActivityMetricPresentation({...row,dayDetail:'07:30 · formato nuevo'}),null);
 assert.equal(connected360ActivityMetricPresentation({...row,source:'iberfit'}),null);
});

test('UX04B does not identify an unknown device as Health Connect even with all sources selected',async()=>{
 const {connected360FilterActivityRows}=await import('../src/m26/wearables/v46-production-summary.js');
 const row={source:'imported',label:'Carrera',dayKey:'2026-10-12',dayLabel:'12 octubre',dayDetail:'07:30 · 30 min'};
 const foreign={...row,provider:'other'};
 assert.deepEqual(connected360FilterActivityRows([row,foreign]),[row]);
 assert.deepEqual(connected360WorkoutDays([foreign]),[]);
 assert.equal(connected360WorkoutDays([row]).length,1);
});

test('UX04B authorized professional detail and journal share presentation with explicit scope and local reset',()=>{
 const controller=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
 const detail=controller.slice(controller.indexOf('function mountConnected360CoachDetailPanel('),controller.indexOf('export function mountConnected360AppleExerciseQaPanel('));
 assert.match(detail,/row\.authorizationState!=='current'/u);
 assert.match(detail,/row\.source!=='imported'/u);
 assert.match(detail,/renderProductionWorkoutDays\(document,page\.rows,target\?\.startedAt\?\?null\)/u);
 assert.match(detail,/30000/u);
 const journal=controller.slice(controller.indexOf('export function renderActivityJournalPage('),controller.indexOf('export function createWearableController('));
 assert.match(journal,/Quitar filtros/u);
 assert.match(journal,/source='';filter='';/u);
 assert.doesNotMatch(journal,/localStorage|sessionStorage|fetch\(/u);
});
