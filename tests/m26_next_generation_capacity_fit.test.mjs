import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCoachWeeklyCapacity} from '../src/m26/admin/coach-capacity.js';
import {deriveAdminCommandCenter,adminPrimaryDecision} from '../src/m26/admin/command-center.js';
import {renderAdminRoute} from '../src/m26/admin/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now='2026-12-07T18:00:00Z';
const slot=(id,startMinute,endMinute,extra={})=>({id,coachUserId:'c',weekday:1,startMinute,endMinute,mode:'presencial',active:true,revision:0,...extra});
const ap=(id,startAt,endAt,extra={})=>({id,coachUserId:'c',status:'confirmada',startAt,endAt,...extra});
const a=ap('a','2026-12-07T14:30:00Z','2026-12-07T17:30:00Z');
const slots=[slot('s',540,720),slot('t',840,1020)];
const build=(appointments,availability=slots,at=now)=>buildCoachWeeklyCapacity({coachId:'c',appointments,availability,now:at});
test('NG25 exact intersections distinguish a split shift from equal daily duration',()=>{const m=build([a]);assert.equal(m.occupiedMinutes,180);assert.equal(m.insideScheduleMinutes,60);assert.equal(m.outsideScheduleMinutes,120);assert.equal(m.days[0].outsideScheduleMinutes,120);assert.equal(m.scheduleUnclassifiedMinutes,0);assert.equal(m.days[0].nominalExcessMinutes,0);});
test('NG25 unions booked and configured intervals without double counting and ignores proposals',()=>{const m=build([a,{...a},ap('b','2026-12-07T16:00:00Z','2026-12-07T18:00:00Z'),ap('p','2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',{status:'propuesta'})],[...slots,slot('u',600,720)]);assert.equal(m.occupiedMinutes,210);assert.equal(m.insideScheduleMinutes,90);assert.equal(m.outsideScheduleMinutes,120);});
test('NG25 conflicting appointment copies and aliases cannot inflate attributed occupancy',()=>{for(const other of [{status:'cancelada'},{coach_id:'x'},{end_at:'2026-12-07T18:00:00Z'},{body:{coachUserId:'x'}},{endAt:'2026-12-07T18:00:00Z'}])for(const rows of [[a,{...a,...other}],[{...a,...other},a]]){const m=build(rows);assert.equal(m.occupiedMinutes,0);assert.ok(m.uncertain+m.unattributed>0);}});
test('NG25 invalid or absent configuration must not manufacture time outside configured slots',()=>{for(const availability of [[],[slot('bad',800,700)],[slot('bad',540,720,{coach_user_id:'x'})]]){const m=build([a],availability);assert.equal(m.outsideScheduleMinutes,null);assert.equal(m.insideScheduleMinutes,null);}});
test('NG25 transition day is not treated as a normal 24 hour day',()=>{const m=build([ap('a','2026-09-06T01:00:00-03:00','2026-09-06T04:00:00-03:00')],[slot('s',0,240,{weekday:0})],'2026-09-06T12:00:00Z');assert.equal(m.scheduleUnclassifiedMinutes,180);assert.equal(m.outsideScheduleMinutes,0);assert.equal(m.days[6].outsideScheduleMinutes,null);});
test('NG25 a split-shift exception triggers actionable review even at low weekly load',()=>{const cc=deriveAdminCommandCenter({now,coaches:[{userId:'c'}],availability:slots,appointments:[a]});assert.equal(adminPrimaryDecision(cc).kind,'capacity');const html=renderAdminRoute({admin:true,kind:'admin-equipo',coachProfiles360:[{coachId:'c',name:'Sintético',weeklyCapacity:build([a])}],assignments:[],coaches:[],clients:[],canManage:false});assert.match(html,/Fuera de tramos configurados/);assert.match(html,/No certifica huecos libres/);assert.doesNotMatch(html,/data-admin-command="coach-availability-save"/);});
test('NG25 new labels have translations',()=>{for(const language of ['en','fr','pt'])for(const label of ['Fuera de tramos configurados','Dentro de tramos configurados','Tiempo sin clasificación horaria','No certifica huecos libres ni horas trabajadas.'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);});
test('NG25 interval intersection matches independent minute oracle over 80 deterministic schedules',()=>{
 let seed=187;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};const base=Date.parse('2026-12-07T03:00:00Z');
 for(let i=0;i<80;i++){
  const make=()=>Array.from({length:1+rnd()%15},()=>{const start=rnd()%600;return [start,start+1+rnd()%120];});const schedule=make(),bookings=make();
  const m=build(bookings.map(([s,e],j)=>ap('a'+j,new Date(base+s*60000).toISOString(),new Date(base+e*60000).toISOString())),schedule.map(([s,e],j)=>slot('s'+j,s,e)));
  let inside=0,outside=0;for(let min=0;min<720;min++)if(bookings.some(([s,e])=>s<=min&&min<e)){if(schedule.some(([s,e])=>s<=min&&min<e))inside++;else outside++;}
  assert.equal(m.insideScheduleMinutes,inside);assert.equal(m.outsideScheduleMinutes,outside);assert.equal(m.occupiedMinutes,inside+outside);
 }
});
test('NG25 conflicting availability aliases or duplicate active/retired rows are not usable schedules',()=>{for(const availability of [[slot('s',540,720,{start_minute:600})],[slots[0],{...slots[0],active:false}],[slots[0],{...slots[0],coachUserId:'x'}]])assert.equal(build([a],availability).validSlots,false);});
test('NG25 unclassified or outside time does not imply a free slot and no bookings is not a schedule availability claim',()=>{const m=build([]);assert.equal(m.insideScheduleMinutes,0);assert.equal(m.outsideScheduleMinutes,0);assert.equal(m.coverage,'visible-agenda-only');assert.equal('freeMinutes' in m,false);});
