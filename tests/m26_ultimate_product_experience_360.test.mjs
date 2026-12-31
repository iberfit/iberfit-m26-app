import test from 'node:test';
import assert from 'node:assert/strict';
import {signatureActivityWindow,SIGNATURE_ACTIVITY_PERIODS,signatureActivityPace} from '../src/m26/activities/signature-sport-insights.js';
import {exerciseAnatomyRegionOptions,exerciseAnatomyRegions} from '../src/m26/library/exercise-media-ui.js';
import {selectClientWeekDay} from '../src/m26/experience/client-day-context.js';
import {renderClientWeekRail} from '../src/m26/modules/route-render.js';
import {sessionFullscreenAvailable,toggleSessionFullscreen} from '../src/m26/workflows/session-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
import {buildBusinessReport} from '../src/m26/admin/business-report.js';
import {projectAdminSnapshot} from '../src/m26/admin/admin-state.js';

const now=Date.parse('2026-12-30T18:00:00Z');
const own=(start,sport='running')=>({provider:'iberfit',origin:'own',sport,start:Date.parse(start),end:Date.parse(start)+600000,activeSeconds:600,distanceMeters:1000});
test('90/365-day windows preserve real range, include final partial bucket, and account for each record once',()=>{
  assert.deepEqual(SIGNATURE_ACTIVITY_PERIODS,[7,28,90,365]);
  const rows=[own('2026-01-01T12:00:00Z'),own('2026-10-03T12:00:00Z'),own('2026-12-30T12:00:00Z'),own('2026-12-31T12:00:00Z')];
  const a=signatureActivityWindow(rows,{now,days:365});
  assert.equal(a.startDay,'2025-12-31');assert.equal(a.endDay,'2026-12-30');
  assert.equal(a.buckets.length,13);assert.equal(a.buckets.at(-1).endDay,a.endDay);
  assert.equal(a.buckets.reduce((n,b)=>n+b.sessions,0),3);
  assert.equal(a.buckets.reduce((n,b)=>n+(b.activeSeconds??0),0),1800);
  for(let i=1;i<a.buckets.length;i++)assert.equal(Date.parse(a.buckets[i].startDay)-Date.parse(a.buckets[i-1].endDay),86400000);
  const b=signatureActivityWindow(rows,{now,days:90});assert.equal(b.buckets.length,6);assert.equal(b.sessions,2);
});
test('long windows preserve overlap, external, unknown measurement, and adjacent-period boundaries',()=>{
  const first=own('2026-12-20T12:00:00Z');const overlap={...first,start:first.start+1000,end:first.end+1000};
  const external={...own('2026-12-21T12:00:00Z'),origin:'external',provider:'health_connect'};
  const unknown={...own('2026-12-22T12:00:00Z'),activeSeconds:null};
  const current=signatureActivityWindow([first,overlap,external,unknown],{now,days:90});
  assert.equal(current.sessions,1);assert.equal(current.externalRecords,1);assert.equal(current.excludedOverlaps,2);
  assert.equal(current.activeSeconds,null);assert.equal(current.coverage,'visible-records-only');
  const previous=signatureActivityWindow([unknown],{now,days:90,offsetDays:90});
  assert.equal(previous.sessions,0);assert.equal(Date.parse(current.startDay)-Date.parse(previous.endDay),86400000);
  assert.throws(()=>signatureActivityWindow([],{now,days:366}),/M26_SIGNATURE_ACTIVITY_WINDOW/);
});
test('pace rejects independently impossible elapsed/active durations, preserves known valid pace',()=>{
  const item=own('2026-12-30T12:00:00Z');
  assert.equal(signatureActivityPace({...item,activeSeconds:601.1}),null);
  assert.equal(signatureActivityPace({...item,elapsedSeconds:500}),null);
  assert.equal(signatureActivityPace({...item,gpsPartial:true}),null);
  assert.equal(signatureActivityPace(item).value,600);
});
test('anatomy exploration includes only catalogue-identified regions, preserves role and precedence',()=>{
  const item={primary_muscles:['pectorales','deltoides anterior','desconocido'],secondary_muscles:['pectorales','triceps','gluteos']};
  const coach=exerciseAnatomyRegions(item,'coach');
  assert.deepEqual(exerciseAnatomyRegionOptions(coach,'front').map(x=>[x.key,x.state]),[['chest','primary'],['shoulder-front','primary']]);
  assert.deepEqual(exerciseAnatomyRegionOptions(coach,'back').map(x=>[x.key,x.state]),[['triceps','secondary'],['glute','secondary']]);
  const client=exerciseAnatomyRegions(item,'client');assert.equal(exerciseAnatomyRegionOptions(client,'back').length,0);
  assert.deepEqual(exerciseAnatomyRegionOptions({primary:['__proto__','lat'],secondary:['lat']},'back').map(x=>x.state),['primary']);
});
function control(day,summary,pressed='false'){
 const attrs=new Map([['data-week-day-select',day],['data-week-day-summary',summary],['aria-pressed',pressed]]);
 return {getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v)};
}
test('calendar selection changes only local pressed/readout state and rejects foreign controls',()=>{
 const a=control('2026-12-30','hoy','true'),b=control('2026-12-31','cita'),readout={textContent:'hoy'};
 const root={contains:x=>[a,b].includes(x),querySelectorAll:()=>[a,b],querySelector:()=>readout};
 assert.equal(selectClientWeekDay(root,b),true);assert.equal(a.getAttribute('aria-pressed'),'false');assert.equal(b.getAttribute('aria-pressed'),'true');assert.equal(readout.textContent,'cita');
 assert.equal(selectClientWeekDay(root,control('2026-12-31','foreign')),false);assert.equal(readout.textContent,'cita');
 b.disabled=true;assert.equal(selectClientWeekDay(root,b),false);
});
test('weekly readout uses confirmed civil days, not an inference of inactivity',()=>{
 const html=renderClientWeekRail([{date:'2026-12-31',statusRaw:'confirmed'},{date:'2026-12-30',statusRaw:'pending'}],new Date(now),{language:'es',locale:'es-CL'});
 assert.equal((html.match(/data-week-day-select=/g)||[]).length,7);
 assert.equal((html.match(/data-week-day-select="[^"]+"[^>]+aria-pressed="true"/g)||[]).length,1);
 assert.match(html,/data-week-day-select="2026-12-31" data-week-day-summary="[^"]+Cita confirmada próxima/u);
 assert.match(html,/No se muestra una cita confirmada para este día/u);
});
test('native fullscreen remains optional, ignores unrelated full screen, and owns only successful requests',async()=>{
 const doc={fullscreenEnabled:true,fullscreenElement:null,querySelector:()=>({}),documentElement:{}};
 let entered=0,exited=0;
 doc.documentElement.requestFullscreen=async()=>{entered++;doc.fullscreenElement=doc.documentElement;};
 doc.exitFullscreen=async()=>{exited++;doc.fullscreenElement=null;};
 assert.equal(sessionFullscreenAvailable(doc),true);
 doc.fullscreenElement={};assert.equal(await toggleSessionFullscreen(doc),'unavailable');assert.equal(exited,0);
 doc.fullscreenElement=null;
 assert.equal(await toggleSessionFullscreen(doc),'entered');assert.equal(entered,1);
 assert.equal(await toggleSessionFullscreen(doc),'exited');assert.equal(exited,1);
 doc.documentElement.requestFullscreen=async()=>{throw new Error('denied');};
 assert.equal(await toggleSessionFullscreen(doc),'failed');
 doc.fullscreenEnabled=false;assert.equal(await toggleSessionFullscreen(doc),'unavailable');
});
test('fullscreen completion after route removal immediately exits its own full screen',async()=>{
 const doc={fullscreenEnabled:true,fullscreenElement:null,querySelector:()=>null,documentElement:{}};
 doc.documentElement.requestFullscreen=async()=>{doc.fullscreenElement=doc.documentElement;};
 doc.exitFullscreen=async()=>{doc.fullscreenElement=null;};
 assert.equal(await toggleSessionFullscreen(doc),'exited');assert.equal(doc.fullscreenElement,null);
});
test('new visible controls have exact translations in all supported languages',()=>{
 for(const lang of ['en','fr','pt'])for(const label of ['Grupos musculares de esta vista','No se muestra una cita confirmada para este día.','Pantalla completa','Salir de pantalla completa','Tiempo activo por intervalos']){
   const translated=iberfitSurfaceTranslate(label,{language:lang});assert.ok(translated&&translated!==label,label+' '+lang);
 }
});
test('business time aggregates require admin scope and do not create finance estimates',()=>{
 assert.equal(buildBusinessReport({identity:{role:'coach'},admin:{}},[]),null);
});

test('business time rows preserve the original weekly cohort and separate visible in/out minutes',()=>{
 const permissions=['analytics.read','assignment.read','appointment.manage_global'];
 const admin=projectAdminSnapshot({ok:true,organization:{id:'org'},permissions,serverTime:'2026-11-25T12:00:00Z',analytics:{},data:{coachProfiles:[{id:'coach'},{id:'unknown'}]}},{role:'admin'});
 const state={identity:{role:'admin'},admin,collections:{
  coachAvailability:[{id:'slot',coachUserId:'coach',weekday:3,startMinute:540,endMinute:600,mode:'presencial',active:true,revision:0}],
  appointments:[{id:'a',coachUserId:'coach',status:'confirmed',startAt:'2026-11-25T12:00:00Z',endAt:'2026-11-25T13:00:00Z'},{id:'b',coachUserId:'coach',status:'confirmed',startAt:'2026-11-26T12:00:00Z',endAt:'2026-11-26T13:00:00Z'}],
 }};
 const group=report=>report.groups.find(x=>x.title.startsWith('Tiempo operativo'));
 assert.deepEqual(group(buildBusinessReport(state,[])).rows.map(r=>r.value),[60,60,60,0]);
 assert.deepEqual(group(buildBusinessReport({...state,collections:{}},[])).rows.map(r=>r.value),[null,null,null,null]);
 const denied={...state,admin:projectAdminSnapshot({ok:true,organization:{id:'org'},permissions:['analytics.read'],serverTime:'2026-11-25T12:00:00Z',analytics:{},data:{coachProfiles:[]}},{role:'admin'})};
 assert.equal(group(buildBusinessReport(denied,[])),undefined);
});
