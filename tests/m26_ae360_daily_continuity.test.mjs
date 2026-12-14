import test from 'node:test';
import assert from 'node:assert/strict';
import {renderClientWeekRail,renderHoyRoute} from '../src/m26/modules/route-render.js';
const clock=new Date('2026-11-02T02:30:00Z');
const records=[{date:'2026-11-01',statusRaw:'confirmed'},{date:'2026-11-02T02:45:00Z',statusRaw:'confirmada'},{date:'2026-10-31',statusRaw:'propuesta'},{date:'2026-02-30',statusRaw:'confirmed'},{date:'2026-10-32T12:00:00Z',statusRaw:'confirmed'}];
test('AE360 calendar preserves Santiago civil dates, localizes weekday, range, controls and accessible status in all UI languages',()=>{
 for(const [language,locale,heading,day,action,status] of [
 ['es','es-CL','Semana del','domingo','Ver planificación semanal','Cita confirmada próxima'],
 ['en','en-GB','Week of','Sunday','View weekly schedule','Upcoming confirmed appointment'],
 ['fr','fr-FR','Semaine du','dimanche','Voir le planning hebdomadaire','Prochain rendez-vous confirmé'],
 ['pt','pt-PT','Semana de','domingo','Ver planeamento semanal','Próxima marcação confirmada']]){
  const html=renderClientWeekRail(records,clock,{language,locale});
  assert.ok(html.includes(heading),language);
  assert.ok(html.includes(day),language);
  assert.ok(html.includes(action),language);
  assert.ok(html.includes(status),language);
  assert.equal((html.match(/aria-current="date"/g)||[]).length,1,language);
  assert.match(html,/data-day="2026-11-01" data-date-status="confirmed" aria-current="date"/);
  assert.match(html,/data-week-confirmed-count="1"/);
  assert.match(html,/data-day="2026-10-31" data-date-status="not-shown"/);
  assert.equal((html.match(/<time datetime=/g)||[]).length,7);
  assert.doesNotMatch(html,/data-day="2026-11-02"|start-published-session/);
 }
});
test('AE360 date rail rejects rollover dates rather than claiming confirmed appointments',()=>{
 const html=renderClientWeekRail([{date:'2026-02-30',statusRaw:'confirmed'},{date:'2026-02-30T12:00:00Z',statusRaw:'confirmed'},{date:'2026-03-02',statusRaw:'propuesta'}],new Date('2026-03-02T12:00:00Z'));
 assert.match(html,/data-week-confirmed-count="0"/);
});
const vm={role:'client',serviceKind:'training',clients:[{id:'c1',name:'Cliente de prueba',serviceActive:true}],appointments:[],upcoming:[],rc39:{sessionProjections:[]}};
test('AE360 actionable recovery follows primary action but precedes optional calendar and remains unique',()=>{
 for(const operations of [{conflicts:1},{rejected:2},{pending:1,conflicts:1}]){
  const html=renderHoyRoute({...vm,operations});
  const primary=html.indexOf('class="m26-today-action is-primary"');
  const recovery=html.indexOf('data-m26-client-sync-disclosure');
  const week=html.indexOf('data-client-week-rail');
  assert.ok(primary>=0&&recovery>primary&&week>recovery);
  assert.equal((html.match(/data-m26-client-sync-disclosure/g)||[]).length,1);
  assert.match(html,/data-recovery-required="true"/);
  assert.match(html,/data-m26-area="ajustes">Consultar sincronización/);
  assert.doesNotMatch(html,/class="m26-notice is-danger"/);
 }
});
test('AE360 routine pending work stays secondary, no recovery flag or false confirmation',()=>{
 const html=renderHoyRoute({...vm,operations:{pending:1}});
 assert.ok(html.indexOf('data-m26-client-sync-disclosure')>html.indexOf('data-client-home-compass'));
 assert.doesNotMatch(html,/data-recovery-required/);
 assert.match(html,/1 cambio pendiente/);
 assert.match(html,/Los cambios todavía no confirmados no aparecen como completados/);
 assert.doesNotMatch(renderHoyRoute({...vm,operations:{conflicts:-1,rejected:NaN}}),/data-m26-client-sync-disclosure/);
});
test('AE360 recovery remains available with IRI-only service and cannot create training access',()=>{
 const html=renderHoyRoute({...vm,serviceKind:'iri_only',operations:{rejected:1}});
 assert.match(html,/data-recovery-required="true"/);
 assert.doesNotMatch(html,/data-client-week-rail|start-published-session/);
});
