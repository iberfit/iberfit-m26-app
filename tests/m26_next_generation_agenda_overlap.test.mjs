import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCoachWeeklyCapacity} from '../src/m26/admin/coach-capacity.js';
import {deriveAdminCommandCenter,adminPrimaryDecision} from '../src/m26/admin/command-center.js';
import {renderAdminRoute} from '../src/m26/admin/route-render.js';
import {buildBusinessReport} from '../src/m26/admin/business-report.js';
import {projectAdminSnapshot} from '../src/m26/admin/admin-state.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now='2026-12-07T18:00:00Z';
const slot={id:'s',coachUserId:'c',weekday:1,startMinute:540,endMinute:1020,mode:'presencial',active:true,revision:0};
const ap=(id,start='2026-12-07T12:00:00Z',end='2026-12-07T13:00:00Z',extra={})=>({id,coachUserId:'c',status:'confirmada',startAt:start,endAt:end,...extra});
const build=(appointments,availability=[slot],at=now)=>buildCoachWeeklyCapacity({coachId:'c',appointments,availability,now:at});
test('NG05A three simultaneous distinct appointments measure time once, not pairs or summed duration',()=>{
 const rows=[ap('a','2026-12-07T12:00:00Z','2026-12-07T14:00:00Z'),ap('b','2026-12-07T12:30:00Z','2026-12-07T13:30:00Z'),ap('c','2026-12-07T13:00:00Z','2026-12-07T15:00:00Z',{status:'completed'})];
 const before=structuredClone(rows);const m=build(rows);assert.equal(m.occupiedMinutes,180);assert.equal(m.overlapMinutes,90);assert.equal(m.days[0].overlapMinutes,90);assert.equal(m.overlapDays,1);assert.deepEqual(rows,before);assert.ok(Object.isFrozen(m));
});
test('NG05A identical duplicates, adjacent bookings, proposals and foreign owner cannot create a coincidence',()=>{
 const a=ap('a');const m=build([a,{...a,status:'confirmed'},ap('b','2026-12-07T13:00:00Z','2026-12-07T14:00:00Z'),ap('c',undefined,undefined,{status:'propuesta'}),ap('d',undefined,undefined,{coachUserId:'foreign'}),ap('e',undefined,undefined,{status:'cancelada'}),ap('',undefined,undefined)]);assert.equal(m.overlapMinutes,0);assert.equal(m.overlapDays,0);
});
test('NG05A conflicting duplicate identity, owner and dates cannot support a coincidence',()=>{
 for(const contradiction of [{status:'cancelada'},{coachUserId:'foreign'},{endAt:'2026-12-07T15:00:00Z'},{coach_id:'foreign'},{body:{coachUserId:'foreign'}},{coach_id:12},{body:{id:'another'}},{estado:'cancelada'},{body:{status:'cancelada'}},{body:{endAt:'2026-12-07T15:00:00Z'}},{start_at:'2026-12-07T11:00:00Z'}]){
  const m=build([ap('a'),ap('a',undefined,undefined,contradiction),ap('b')]);assert.equal(m.overlapMinutes,0,JSON.stringify(contradiction));
 }
});
test('NG05A same instant aliases and completed status are valid evidence, malformed timestamps are not',()=>{
 assert.equal(build([ap('a',undefined,undefined,{start_at:'2026-12-07T09:00:00-03:00'}),ap('b',undefined,undefined,{status:'realizado'})]).overlapMinutes,60);
 assert.equal(build([ap('a',undefined,undefined,{startAt:'2026-12-07T24:00:00Z',endAt:'2026-12-08T02:00:00Z'}),ap('b','2026-12-08T00:00:00Z','2026-12-08T02:00:00Z')]).overlapMinutes,0);
});
test('NG05A overlap across Santiago midnight and DST divides actual elapsed time',()=>{
 const a=ap('a','2026-09-05T23:00:00-04:00','2026-09-06T04:00:00-03:00');const b=ap('b','2026-09-05T23:30:00-04:00','2026-09-06T02:00:00-03:00');const m=build([a,b],[],'2026-09-06T12:00:00Z');assert.equal(m.overlapMinutes,90);assert.deepEqual(m.days.slice(5).map(d=>d.overlapMinutes),[30,60]);assert.equal(m.overlapDays,2);assert.equal(m.capacityMinutes,null);
});
test('NG05A priority surfaces even without nominal availability and does not override urgent operations',()=>{
 const cc=deriveAdminCommandCenter({now,coaches:[{userId:'c'}],appointments:[ap('a'),ap('b')],availability:[]});assert.equal(adminPrimaryDecision(cc).kind,'agenda-overlap');assert.equal(adminPrimaryDecision(cc).area,'admin-agenda');assert.equal(adminPrimaryDecision(cc,{open:[{priorityRank:0}]}).kind,'urgent');
});
test('NG05A team profile exposes coincidence without opening and retains occupancy and permissions',()=>{
 const m=build([ap('a'),ap('b')]);const html=renderAdminRoute({admin:true,kind:'admin-equipo',coachProfiles360:[{coachId:'c',name:'Coach sintético',weeklyCapacity:m}],assignments:[],coaches:[],clients:[],canManage:false});const summary=html.match(/<details class="m26-admin-coach360"[\s\S]*?<\/summary>/u)?.[0];assert.match(summary,/Citas coincidentes/u);assert.match(html,/Tiempo de coincidencia/u);assert.match(html,/No confirma una doble reserva/u);assert.match(html,/Ocupación semanal/u);assert.doesNotMatch(html,/data-admin-command="coach-availability-save"/u);
});
test('NG05A aggregate report exposes counts only with permission and valid server cut',()=>{
 const state={identity:{role:'admin'},admin:projectAdminSnapshot({ok:true,organization:{id:'org'},permissions:['analytics.read','assignment.read','appointment.manage_global'],serverTime:now,data:{coachProfiles:[{id:'c',name:'PRIVATE'}]}},{role:'admin'}),collections:{coachAvailability:[],appointments:[ap('a'),ap('b')]}};
 const group=s=>buildBusinessReport(s).groups.find(g=>g.title.startsWith('Ocupación semanal'));
 assert.equal(group(state).rows.find(r=>r.label==='Entrenadores con citas coincidentes').value,1);assert.doesNotMatch(JSON.stringify(group(state)),/PRIVATE/);assert.equal(group({...state,collections:{}}).rows.find(r=>r.label==='Entrenadores con citas coincidentes').value,null);
});
test('NG05A new labels translated in every supported non-Spanish language',()=>{
 for(const language of ['en','fr','pt'])for(const label of ['Citas coincidentes','Tiempo de coincidencia','Revisar citas coincidentes','Hay citas confirmadas o completadas que coinciden en la agenda visible','No confirma una doble reserva ni modifica la agenda.','Entrenadores con citas coincidentes'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label,language+': '+label);
});

test('NG05A permission fence prevents new agenda navigation when capability is absent',()=>{
 const cc=deriveAdminCommandCenter({now,coaches:[{userId:'c'}],appointments:[ap('a'),ap('b')],availability:[]});
 assert.equal(adminPrimaryDecision(cc,{}, {canOpenAgenda:false}).kind,'routine');
 const view={admin:true,kind:'admin-inicio',commandCenter:cc};
 const nav=html=>html.match(/<nav[^>]*data-admin-primary-action[\s\S]*?<\/nav>/u)?.[0]||'';
 assert.doesNotMatch(nav(renderAdminRoute(view)),/admin-agenda/u);
 assert.match(nav(renderAdminRoute({...view,canOpenAgenda:true})),/admin-agenda/u);
});

test('NG05A sweep matches independent per-minute oracle over deterministic overlapping schedules',()=>{
 let seed=7241;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
 const base=Date.parse('2026-12-07T03:00:00Z');
 for(let trial=0;trial<80;trial++){
  const intervals=Array.from({length:1+random()%40},()=>{const start=random()%240;return [start,start+1+random()%90];});
  const rows=intervals.map(([start,end],i)=>ap('id-'+i,new Date(base+start*60000).toISOString(),new Date(base+end*60000).toISOString()));
  const minutes=Array.from({length:330},(_,minute)=>intervals.filter(([start,end])=>start<=minute&&minute<end).length);
  const actual=build([...rows,...rows.slice(0,3)]);assert.equal(actual.overlapMinutes,minutes.filter(n=>n>=2).length);assert.equal(actual.occupiedMinutes,minutes.filter(n=>n>0).length);
 }
});
