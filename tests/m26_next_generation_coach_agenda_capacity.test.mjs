import test from 'node:test';
import assert from 'node:assert/strict';
import {augmentRc39ViewModel} from '../src/m26/rc39/view-model.js';
import {renderRc39Route} from '../src/m26/rc39/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-07T18:00:00Z');
const identity={id:'c',role:'coach'};
const slot=(id,startMinute,endMinute,extra={})=>({id,coachUserId:'c',weekday:1,startMinute,endMinute,mode:'presencial',active:true,revision:0,location:'PRIVATE_LOCATION',...extra});
const appointment=(id,clientId,startAt,endAt,extra={})=>({id,clientId,coachUserId:'c',status:'confirmada',startAt,endAt,...extra});
const a=appointment('a','client-a','2026-12-07T14:30:00Z','2026-12-07T17:30:00Z');
const b=appointment('b','client-b','2026-12-07T17:00:00Z','2026-12-07T18:00:00Z');
const slots=[slot('s',540,720),slot('t',840,1020)];
function vm({appointments=[a,b],availability=slots,actor=identity,shell=actor,kind='agenda',at=now}={}){
 return augmentRc39ViewModel({kind,role:actor.role,clients:[],selectedClientId:'client-a'}, {identity:shell}, {identity:actor,selectedClientId:'client-a',collections:{sessions:[],appointments,coachAvailability:availability,clients:[]}},at);
}
test('NG27 own agenda uses full scoped portfolio rather than selected client and preserves all actions',()=>{
 const result=vm();const m=result.rc39.coachWeeklyCapacity;
 assert.equal(m.capacityMinutes,360);assert.equal(m.occupiedMinutes,210);assert.equal(m.outsideScheduleMinutes,120);assert.equal(m.overlapMinutes,30);assert.equal(m.days[0].slots.length,2);
 const html=renderRc39Route(result);assert.match(html,/data-coach-weekly-capacity/);assert.match(html,/data-rc62-agenda-calendar/);assert.match(html,/data-workflow-action="create-appointment"/);assert.match(html,/Fuera de tramos configurados/);assert.match(html,/No certifica huecos libres/);
});
test('NG27 only matching Coach identity and agenda route may receive capacity',()=>{
 for(const result of [vm({actor:{id:'c',role:'admin'}}),vm({actor:{id:'c',role:'client',clientId:'client-a'}}),vm({shell:{id:'other',role:'coach'}}),vm({shell:{role:'coach'}}),vm({kind:'sesion'})]){
  assert.equal(result.rc39.coachWeeklyCapacity,undefined);assert.doesNotMatch(renderRc39Route(result)||'',/data-coach-weekly-capacity/);
 }
});
test('NG27 projection excludes foreign slots, identities, notes and location',()=>{
 const result=vm({availability:[...slots,slot('foreign',0,60,{coachUserId:'other',location:'FOREIGN_SECRET'})]});
 const m=result.rc39.coachWeeklyCapacity;assert.equal(m.capacityMinutes,360);assert.equal(m.days[0].slots.length,2);
 assert.doesNotMatch(JSON.stringify(m),/PRIVATE_LOCATION|FOREIGN_SECRET|coachUserId|revision|"id"/);assert.doesNotMatch(renderRc39Route(result),/PRIVATE_LOCATION|FOREIGN_SECRET/);
});
test('NG27 missing or conflicting schedule is unknown, not zero or free',()=>{
 for(const availability of [[],[slot('s',540,720,{start_minute:600})]]){
  const result=vm({availability});const m=result.rc39.coachWeeklyCapacity;assert.equal(m.capacityMinutes,null);assert.equal(m.outsideScheduleMinutes,null);assert.ok(m.days.every(d=>d.slots.length===0));
  const html=renderRc39Route(result);assert.match(html,/Horario semanal no acreditado/);assert.doesNotMatch(html,/data-coach-schedule-slots/);
 }
});
test('NG27 uncertainty and proposals remain explicit without inventing open slots',()=>{
 const result=vm({appointments:[a,{...a,status:'cancelada'},appointment('p','client-b','2026-12-07T18:00:00Z','2026-12-07T19:00:00Z',{status:'propuesta'}),{...b,coachUserId:undefined}]});const m=result.rc39.coachWeeklyCapacity;
 assert.equal(m.occupiedMinutes,0);assert.equal(m.proposedMinutes,60);assert.ok(m.uncertain+m.unattributed>0);assert.equal('freeMinutes' in m,false);
 assert.match(renderRc39Route(result),/Citas sin atribución fiable/);
});
test('NG27 fixed civil week is explicit and transition day not classified as outside',()=>{
 const result=vm({at:new Date('2026-09-06T12:00:00Z'),availability:[slot('s',0,240,{weekday:0})],appointments:[appointment('dst','client-a','2026-09-06T01:00:00-03:00','2026-09-06T04:00:00-03:00')]});const m=result.rc39.coachWeeklyCapacity;
 assert.equal(m.week.from,'2026-08-31');assert.equal(m.week.through,'2026-09-06');assert.equal(m.scheduleUnclassifiedMinutes,180);assert.match(renderRc39Route(result),/Tiempo sin clasificación horaria/);
});
test('NG27 labels translated',()=>{for(const language of ['en','fr','pt'])for(const label of ['Mi horario semanal','Semana actual','Horario semanal no acreditado','Citas sin atribución fiable','Ver tramos y ocupación por día','Capacidad nominal','Ocupación identificada','Propuestas sin confirmar','Horario recurrente configurado por Administración.','La semana actual no cambia al navegar por el calendario.'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);});

test('NG27 translated schedule weekdays and modality preserve canonical time ranges',()=>{
 for(const [language,expected] of Object.entries({en:['Monday','Sunday','Video call'],fr:['Lundi','Dimanche','Appel vidéo'],pt:['Segunda-feira','Domingo','Videochamada']}))assert.deepEqual(['Lunes','Domingo','Videollamada'].map(label=>iberfitSurfaceTranslate(label,{language})),expected);
 assert.match(renderRc39Route(vm()),/09:00–12:00 · <span>Presencial<\/span>/);
});
