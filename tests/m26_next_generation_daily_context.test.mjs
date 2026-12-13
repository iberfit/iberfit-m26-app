import test from 'node:test';
import assert from 'node:assert/strict';
import {buildClientDayContext,renderClientDayContext,deriveClientDayNextAction} from '../src/m26/experience/client-day-context.js';
const now=new Date('2026-12-12T15:00:00Z');
const owner='client-qa';
const row=(date,metrics,provider='health_connect',clientId=owner)=>({date,metrics,provider,clientId});
const build=(dailyRecords=[],progress=null,historicalRecords=[])=>buildClientDayContext({clientId:owner,now,progress,wearables:{dailyRecords,historicalRecords}});
const checkin=(latestCheckinAt,energy=7)=>({clientId:owner,latestCheckinAt,latestCheckin:{energy}});
test('NG02E today distinguishes an old check-in from a recent invalid measurement',()=>{
 const vm=build([],checkin('2026-12-02T15:00:00Z'));const html=renderClientDayContext(vm);
 assert.equal(vm.wellbeing.status,'missing');assert.match(html,/Sin registro de bienestar en los últimos 7 días/);assert.match(html,/Último registro anterior<\/span>: 02\/12\/2026/);assert.doesNotMatch(html,/sin valores comparables|7 \/ 10/);
});
test('NG02E a recent invalid check-in remains distinct from a historical one',()=>{
 const html=renderClientDayContext(build([],checkin('2026-12-12T10:00:00Z',99)));
 assert.match(html,/Registro del 12\/12\/2026 sin valores comparables/);assert.doesNotMatch(html,/Último registro anterior/);
});
test('NG02E a newer empty observation explains the fallback to earlier measured data',()=>{
 const vm=build([row('2026-12-11',{steps:7200}),row('2026-12-12',{})]);const html=renderClientDayContext(vm);
 assert.equal(vm.movement.latestObservationDate,'2026-12-12');assert.equal(vm.movement.latestObservationStatus,'empty');assert.equal(vm.movement.date,'2026-12-11');assert.equal(vm.movement.metrics.steps,7200);
 assert.match(html,/Último día con datos: 11\/12\/2026/);assert.match(html,/Datos más recientes sin mediciones comparables<\/span>: 12\/12\/2026/);assert.doesNotMatch(html,/Mediciones del día de hoy/);
});
test('NG02E conflicting newest sources explain fallback without displaying disputed amounts',()=>{
 const vm=build([row('2026-12-12',{steps:5111}),row('2026-12-12',{steps:9222},'apple_health'),row('2026-12-11',{steps:7000})]);const html=renderClientDayContext(vm);
 assert.equal(vm.movement.latestObservationStatus,'conflicting');assert.equal(vm.movement.ambiguous,true);assert.equal(vm.movement.metrics.steps,7000);assert.match(html,/Datos más recientes sin mediciones comparables/);assert.doesNotMatch(html,/5\.111|9\.222/);
});
test('NG02E current valid zero is evidence; no fallback notice',()=>{
 const vm=build([row('2026-12-12',{steps:0}),row('2026-12-11',{steps:8000})]);const html=renderClientDayContext(vm);
 assert.equal(vm.movement.latestObservationStatus,'measured');assert.equal(vm.movement.metrics.steps,0);assert.equal(vm.movement.status,'today');assert.match(html,/Pasos<\/dt><dd>0<\/dd>/);assert.doesNotMatch(html,/Datos más recientes sin mediciones comparables/);
});
test('NG02E partial current measurements do not mix older metrics into today',()=>{
 const vm=build([row('2026-12-11',{steps:7000}),row('2026-12-12',{activeMinutes:15})]);assert.equal(vm.movement.metrics.steps,null);assert.equal(vm.movement.metrics.activeMinutes,15);assert.equal(vm.movement.latestObservationStatus,'measured');
});
test('NG02E equal readings are deduplicated and retain channel provenance',()=>{
 const records=[row('2026-12-12',{steps:5100}),row('2026-12-12',{steps:5100},'apple_health'),row('2026-12-11',{steps:100})];const before=structuredClone(records);
 const vm=build(records);assert.equal(vm.movement.metrics.steps,5100);assert.deepEqual(vm.movement.provenance.steps,['Health Connect','Salud de Apple (HealthKit)']);assert.deepEqual(vm,build([...records].reverse()));assert.deepEqual(records,before);
});
test('NG02E old history is selected in stable one-pass order and foreign/future dates excluded',()=>{
 const rows=[row('2026-11-01',{}),row('2026-12-05',{}),row('2026-12-06',{}),row('2026-12-04',{steps:5}),row('2026-12-05',{},'health_connect','other'),row('2026-02-30',{})];
 const vm=build([],null,rows);assert.equal(vm.movement.date,'2026-12-05');assert.equal(vm.movement.latestObservationDate,null);assert.equal(vm.movement.status,'missing');assert.deepEqual(vm,build([],null,[...rows].reverse()));
});
test('NG02E no measurements, foreign data and future rows preserve a genuine empty state',()=>{
 const vm=build([row('2026-12-13',{steps:999}),row('2026-12-12',{steps:999},'health_connect','other')]);assert.equal(vm.movement.date,null);assert.equal(vm.movement.latestObservationStatus,null);assert.doesNotMatch(renderClientDayContext(vm),/999|Datos más recientes sin mediciones comparables/);
});
test('NG02E voluntary wellbeing navigation and primary training entry remain independent',()=>{
 const vm=build([],checkin('2026-12-12T12:00:00Z'));assert.equal(deriveClientDayNextAction(vm).area,'progreso');assert.doesNotMatch(renderClientDayContext(vm,{heroArea:'progreso'}),/data-m26-area="progreso"/);assert.match(renderClientDayContext(vm,{heroArea:'sesion'}),/data-m26-area="actividad"/);assert.doesNotMatch(renderClientDayContext(vm),/start-published-session/);assert.ok(Object.isFrozen(vm)&&Object.isFrozen(vm.movement));
});
