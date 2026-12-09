import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPeriodizationSnapshot,renderPeriodizationBoard} from '../src/m26/planning/periodization-workbench.js';
import {buildTraining360DecisionPack} from '../src/m26/intelligence/training360-decision-pack.js';
const clientId='10000000-0000-4000-8000-000000000101';
const sessionId='10000000-0000-4000-8000-000000000103';
const appointmentId='10000000-0000-4000-8000-000000000104';
const occurrenceId=n=>`10000000-0000-4000-8000-${String(110+n).padStart(12,'0')}`;
const now=new Date('2026-12-08T12:00:00Z');
const cycle={clientId,startDate:'2026-12-01',endDate:'2026-12-23',weeklyFrequency:3};
const ap={id:appointmentId,clientId,status:'confirmada',revision:1,startAt:'2026-12-09T14:00:00Z',sessionId};
const session={id:sessionId,clientId,status:'disponible',visibleToClient:true,clientVisibilityLevel:'full',deliveryModality:'guiada_en_app',deliveryOwnership:'client_autonomous'};
const occurrence=(n,localDate,extra={})=>({id:occurrenceId(n),clientId,sessionId,localDate,timeZone:'America/Santiago',status:'confirmada',revision:1,...extra});
const snapshot=(appointments=[ap],at=now,c=cycle)=>buildPeriodizationSnapshot({collections:{appointments,sessionExecutions:[]}},clientId,{cycle:c,now:at});
const pack=(occurrences=[occurrence(1,'2026-12-09',{appointmentId}),occurrence(2,'2026-12-10'),occurrence(3,'2026-12-16'),occurrence(4,'2026-12-11',{status:'cancelada'})],at=now)=>buildTraining360DecisionPack({role:'coach',clientId,sessions:[session],appointments:[ap],occurrences,now:at});
test('EX10 appointment alias conflicts cannot certify a week',()=>{
 for(const row of [{...ap,body:{status:'cancelada'}},{...ap,body:{startAt:'2026-12-16T14:00:00Z'}},{...ap,estado:'cancelada'},{...ap,start_at:'2026-12-16T14:00:00Z'}])assert.equal(snapshot([row]).scheduled,0);
 assert.equal(snapshot([{...ap,body:{status:'confirmed',startAt:'2026-12-09T11:00:00-03:00'}}]).scheduled,1);
});
test('EX10 invalid latest appointment cannot resurrect older confirmed booking',()=>{
 const bad={...ap,revision:2,body:{status:'cancelada'}};
 for(const rows of [[ap,bad],[bad,ap]])assert.equal(snapshot(rows).scheduled,0);
 const badRev={...ap,revision:2,remoteRevision:1};
 assert.equal(snapshot([ap,badRev]).scheduled,0);
 assert.equal(snapshot([ap,{...ap,revision:2,status:'cancelada'}]).scheduled,0);
});
test('EX10 current and next week separates confirmed appointments and independently dated workouts',()=>{
 const html=renderPeriodizationBoard(snapshot(),{role:'coach',datedDecision:pack()});
 assert.match(html,/data-m28-week-review="2"/u);
 assert.match(html,/data-m28-week-review="3"/u);
 assert.match(html,/data-m28-week-review="2"[\s\S]*?data-m28-dated-confirmed>2</u);
 assert.match(html,/data-m28-week-review="3"[\s\S]*?data-m28-dated-confirmed>1</u);
 assert.match(html,/No se suman/u);
 assert.doesNotMatch(html,/data-m28-week-review="1"/u);
});
test('EX10 no dated projection, wrong owner or stale date never creates zero dates',()=>{
 for(const datedDecision of [undefined,{...pack(),clientId:'other'},{...pack(),asOfLocalDate:'2026-12-07'},{...pack(),summary:{...pack().summary,insufficientEvidence:true}}]){
  const html=renderPeriodizationBoard(snapshot(),{role:'coach',datedDecision});
  assert.match(html,/data-m28-week-review="2"/u);assert.doesNotMatch(html,/data-m28-dated-confirmed>/u);
  assert.match(html,/Fechas de entrenamiento sin evidencia suficiente/u);
 }
});
test('EX10 partial final week has no inferred frequency and no next week outside cycle',()=>{
 const at=new Date('2026-12-23T14:00:00Z');const html=renderPeriodizationBoard(snapshot([],at),{role:'coach',datedDecision:pack([],at)});
 assert.match(html,/data-m28-week-review="4"/u);assert.doesNotMatch(html,/data-m28-week-review="5"/u);
 assert.match(html,/Semana parcial: sin objetivo semanal calculado/u);
 assert.doesNotMatch(renderPeriodizationBoard(snapshot(),{role:'client',datedDecision:pack()}),/data-m28-week-review=/u);
 assert.doesNotMatch(renderPeriodizationBoard(snapshot(),{role:'coach',compact:true,datedDecision:pack()}),/data-m28-week-review=/u);
});
test('EX10 duplicate dates and malformed projection do not yield a numerical result',()=>{
 const good=pack();
 for(const bad of [{...good,days:[...good.days,good.days[0]]},{...good,summary:{...good.summary,scheduledDates:100}},{...good,days:good.days.map(d=>({...d,items:d.items.map(i=>({...i,visible:false}))}))}]){
  assert.doesNotMatch(renderPeriodizationBoard(snapshot(),{role:'coach',datedDecision:bad}),/data-m28-dated-confirmed>/u);
 }
});
test('EX10 actual professional planning route consumes the existing scoped decision pack',async()=>{
 const {renderPlanningRoute}=await import('../src/m26/modules/route-render.js');
 const vm={role:'coach',canEdit:true,currentCycle:{id:'cycle1',...cycle},cycles:[],sessions:[],periodization:snapshot(),rc39:{training360:pack()}};
 const html=renderPlanningRoute(vm);
 assert.match(html,/data-planning-workbench-v2/u);
 assert.match(html,/data-m28-dated-confirmed>2</u);
 assert.match(html,/data-workflow-action="validate-plan"/u);
 assert.doesNotMatch(renderPlanningRoute({...vm,serviceKind:'none'}),/data-m28-week-review=/u);
});
test('EX10 new weekly decision labels are translated across supported languages',async()=>{
 const {iberfitSurfaceTranslate}=await import('../src/m26/ui/i18n-surface.js');
 for(const label of ['Revisión semanal','Semana actual','Semana siguiente','Próxima semana del ciclo','Citas confirmadas visibles','Fechas de entrenamiento sin evidencia suficiente','Fechas guiadas confirmadas sin ejecución vinculada','Semana parcial: sin objetivo semanal calculado.','Frecuencia semanal sin definir.'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
});
