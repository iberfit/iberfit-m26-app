import test from 'node:test';
import assert from 'node:assert/strict';
import {computeProgressSummary} from '../src/m26/engagement/progress-engine.js';
import {renderAthleticClientEvidence as render} from '../src/m26/design/athletic-client-evidence.js';
const base={completedSessions:2,plannedSessions:2,scheduledCompletedSessions:2,adherence:1,volumeDelta:12.5,checkins:0};
const points=[{date:'2026-10-21T12:00:00.000Z',volume:320},{date:'2026-10-28T12:00:00.000Z',volume:360}];
test('chart endpoints are responsive HTML dates and exact records are preserved',()=>{
 const html=render({...base,comparableVolumeSeries:points});
 assert.match(html,/class="m26-athletic-chart-period"><time datetime="2026-10-21T12:00:00.000Z"/);
 assert.match(html,/2026-10-28T12:00:00.000Z">[^<]+ · 09:00<\/time><\/td><td>360/);
 assert.match(html,/data-verified-volume-readings/);
 assert.equal((html.match(/<line class="m26-athletic-chart-grid/g)||[]).length,5);
 assert.match(html,/text-anchor="end">180<\/text>/);
 assert.match(html,/Último <strong>360<\/strong> kg·rep/);
});
test('civil dates preserve local day without inventing an hour',()=>{
 const html=render({...base,comparableVolumeSeries:[{date:'2026-10-21',volume:320},{date:'2026-10-28',volume:360}]});
 assert.match(html,/<time datetime="2026-10-21">21[^<]*2026<\/time><\/td><td>320/);
 assert.doesNotMatch(html,/<time datetime="2026-10-21">[^<]* · /);
});
test('malformed dates cannot become chart evidence',()=>{
 for(const date of [null,'not a date','2026-02-30','2026-10-32T12:00:00Z']){
   assert.doesNotMatch(render({...base,comparableVolumeSeries:[{date,volume:320},points[1]]}),/data-verified-volume-chart/);
 }
});
test('zero wellbeing is visible but never draws a misleading filled arc',()=>{
 const html=render({checkins:1,latestCheckinAt:'2026-10-21',latestCheckin:{energy:0,stress:8}});
 assert.match(html,/Energía: 0 de 10/);
 assert.match(html,/Último registro · 21[^<]*2026/);
 assert.equal((html.match(/class="m26-athletic-value"/g)||[]).length,1);
 assert.doesNotMatch(html,/Sesiones completadas/);
});
test('no confirmed state still renders nothing, booked zero remains genuine evidence',()=>{
 assert.equal(render({completedSessions:0,plannedSessions:3,checkins:0,adherence:0}),'');
 assert.match(render({completedSessions:0,plannedSessions:3,scheduledCompletedSessions:0,checkins:0,adherence:0}),/0 \/ 3<\/strong><span>Citas cumplidas/);
});

function canonicalVolumeSummary(loads){
 const records=loads.map((loadKg,i)=>({
  id:'vol-'+i,clientId:'c1',sessionId:'s1',status:'completed',syncStatus:'clean',
  completedAt:new Date(Date.UTC(2026,11,1+i,12)).toISOString(),
  results:[{exerciseId:'squat',setNumber:1,reps:10,loadKg,variantId:'base',equipmentId:'barbell',side:'bilateral',loadBasis:'total',loadUnit:'kg'}],
 }));
 return computeProgressSummary({collections:{sessionExecutions:records}},'c1',{now:new Date('2026-12-27T12:00:00Z'),days:28});
}
test('canonical zero starting volume displays the real series without an invented percentage',()=>{
 const summary=canonicalVolumeSummary([0,40]);
 assert.equal(summary.volumeDelta,null);
 assert.deepEqual(summary.comparableVolumeSeries.map(x=>x.volume),[0,400]);
 const html=render(summary);
 assert.match(html,/data-verified-volume-chart/);
 assert.match(html,/Media del grupo anterior<\/dt><dd><strong>0<\/strong>/);
 assert.match(html,/Media del grupo reciente<\/dt><dd><strong>400<\/strong>/);
 assert.match(html,/Sin porcentaje: la media del grupo anterior es cero/);
 assert.doesNotMatch(html,/data-trend=|Infinity|NaN/);
 assert.match(html,/0 kg × repeticiones/);
 assert.match(html,/400 kg × repeticiones/);
 assert.match(html,/1 <span>sesión<\/span>/);
});
test('all-zero observations show the confirmed zero line with no artificial positive scale',()=>{
 const html=render(canonicalVolumeSummary([0,0]));
 assert.match(html,/data-verified-volume-chart/);
 assert.match(html,/Los registros mostrados son cero/);
 assert.match(html,/viewBox="0 0 370 90"/);
 assert.equal((html.match(/<line class="m26-athletic-chart-grid/g)||[]).length,1);
 assert.doesNotMatch(html,/m26-athletic-chart-area|data-trend=|Infinity|NaN/);
 assert.equal((html.match(/<td>0<\/td>/g)||[]).length,2);
});
test('bounded chart labels displayed versus total sample and compares chronological group averages',()=>{
 const summary=canonicalVolumeSummary(Array.from({length:20},(_,i)=>i+1));
 assert.equal(summary.comparableVolumeSeries.length,16);
 assert.equal(summary.volumeEvidence.comparableSessions,20);
 const html=render(summary);
 assert.match(html,/Registros mostrados<\/span>: 16 \/ 20/);
 assert.match(html,/Media del grupo anterior<\/dt><dd><strong>55<\/strong>/);
 assert.match(html,/Media del grupo reciente<\/dt><dd><strong>155<\/strong>/);
 assert.match(html,/La variación compara las medias de dos grupos cronológicos de sesiones/);
 assert.equal((html.match(/<tbody><tr>|<\/tr><tr>/g)||[]).length,16);
});
test('conflicting metadata, duplicate instants and wellbeing-only snapshots cannot produce a volume graph',()=>{
 const summary=canonicalVolumeSummary([20,40]);
 for(const invalid of [
  {...summary,volumeEvidence:{...summary.volumeEvidence,olderMean:999}},
  {...summary,volumeEvidence:{...summary.volumeEvidence,comparableSessions:8}},
  {...summary,confirmedWorkoutExecutions:3},
  {...summary,comparableVolumeSeries:[summary.comparableVolumeSeries[0],{...summary.comparableVolumeSeries[1],date:summary.comparableVolumeSeries[0].date}]},
  {...summary,completedSessions:0,checkins:1,latestCheckin:{energy:8}},
 ])assert.doesNotMatch(render(invalid),/data-verified-volume-chart/);
});
test('new volume reading labels are translated in every supported language',async()=>{
 const {iberfitSurfaceTranslate}=await import('../src/m26/ui/i18n-surface.js');
 for(const label of ['Medias de volumen por grupo de sesiones','Media del grupo anterior','Media del grupo reciente',
 'Sin porcentaje: la media del grupo anterior es cero.','La variación compara las medias de dos grupos cronológicos de sesiones.',
 'Registros mostrados','ejecuciones confirmadas','Los registros mostrados son cero.']){
  for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
 }
});
