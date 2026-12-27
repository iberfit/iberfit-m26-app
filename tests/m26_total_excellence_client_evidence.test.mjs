import test from 'node:test';
import assert from 'node:assert/strict';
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
