import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCoachWeeklyCapacity} from '../src/m26/admin/coach-capacity.js';
import {renderAdminRoute} from '../src/m26/admin/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-07T18:00:00Z');
const slot={id:'s',coachUserId:'c',weekday:1,startMinute:540,endMinute:1020,mode:'presencial',active:true,revision:0};
const appointment=(status,extra={})=>({id:'a',coachUserId:'c',status,startAt:'2026-12-07T12:00:00Z',endAt:'2026-12-07T13:00:00Z',...extra});
const build=(appointments,availability=[slot])=>buildCoachWeeklyCapacity({coachId:'c',availability,appointments,now});
test('canonical realized and completed aliases occupy confirmed time exactly once',()=>{
 for(const status of ['realizada','realizado','completada','completado','completed']){
  const m=build([appointment(status)]);assert.equal(m.completedMinutes,60,status);assert.equal(m.occupiedMinutes,60,status);assert.equal(m.uncertain,0,status);
 }
 const m=build([appointment('realizada'),appointment('confirmada',{id:'b'})]);
 assert.equal(m.occupiedMinutes,60);assert.equal(m.completedMinutes,60);
});
test('canonical confirmation aliases count booking but not completion',()=>{
 for(const status of ['confirmada','confirmado','confirmed','scheduled','agendada','agendado']){
  const m=build([appointment(status)]);assert.equal(m.occupiedMinutes,60,status);assert.equal(m.completedMinutes,0,status);
 }
});
test('proposal aliases remain separate and cancelled aliases remain excluded',()=>{
 for(const status of ['propuesta','proposal','proposed']){
  const m=build([appointment(status)]);assert.equal(m.proposedMinutes,60,status);assert.equal(m.occupiedMinutes,0,status);
 }
 for(const status of ['cancelada','cancelado','cancelled','canceled']){
  const m=build([appointment(status)]);assert.equal(m.occupiedMinutes,0,status);assert.equal(m.uncertain,0,status);
 }
});
test('pending, reprogrammed, no-show, unknown, foreign and unattributed never create booked time',()=>{
 for(const status of ['pendiente','reprogramada','ausencia_cliente','ausencia_coach','unknown']){
  const m=build([appointment(status)]);assert.equal(m.occupiedMinutes,0,status);assert.equal(m.uncertain,1,status);
 }
 assert.equal(build([appointment('realizada',{coachUserId:'other'})]).occupiedMinutes,0);
 assert.equal(build([appointment('realizada',{coachUserId:null})]).unattributed,1);
});
const markup=coach=>renderAdminRoute({admin:true,kind:'admin-equipo',coachProfiles360:[{coachId:'c',name:'Coach de prueba',...coach}],assignments:[],coaches:[],clients:[],canManage:false});
test('team preview displays identified weekly occupancy without opening profile',()=>{
 const html=markup({weeklyCapacity:build([appointment('realizada')])});
 const summary=html.match(/<details class="m26-admin-coach360"[\s\S]*?<\/summary>/u)?.[0]||'';
 assert.match(summary,/data-admin-coach-load-preview="weekly"[\s\S]*?Ocupación semanal[\s\S]*?13% identificado/u);
 assert.match(summary,/clientes/u);assert.match(summary,/próximas/u);
});
test('legacy and missing evidence remain explicit, invalid weekly capacity never falls back',()=>{
 const legacy=markup({capacityHours:20,assignedHours:18});
 assert.match(legacy,/data-admin-coach-load-preview="legacy"[\s\S]*?Carga anterior[\s\S]*?90%/u);
 const invalid=markup({capacityHours:20,assignedHours:18,weeklyCapacity:build([], [{...slot,endMinute:100}])});
 assert.match(invalid,/data-admin-coach-load-preview="weekly"[\s\S]*?Revisar horarios/u);
 assert.doesNotMatch(invalid,/data-admin-coach-load-preview="legacy"/u);
 assert.doesNotMatch(markup({}),/data-admin-coach-load-preview=/u);
});
test('new team labels translate in all supported languages',()=>{
 for(const label of ['Ocupación semanal','Carga anterior'])for(const language of ['en','fr','pt']){
  // The Portuguese term for historical load can be identical to Spanish.
  if(label==='Carga anterior'&&language==='pt')continue;
  assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
 }
});
