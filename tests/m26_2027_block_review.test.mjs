import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPeriodizationSnapshot,renderPeriodizationBoard} from '../src/m26/planning/periodization-workbench.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const clientId='c1',cycle={clientId,startDate:'2026-11-12',endDate:'2027-01-10',weeklyFrequency:3,name:'Fuerza y movilidad'};
const state={collections:{appointments:[{id:'a',clientId,status:'confirmada',startAt:'2026-12-10T14:00:00Z'}],sessionExecutions:[{id:'e',clientId,status:'completed',syncStatus:'clean',completedAt:'2026-12-01T14:00:00Z'}]}};
const snapshot=(now='2026-12-08',c=cycle)=>buildPeriodizationSnapshot(state,clientId,{cycle:c,now});
const pack=(date='2026-12-08',days=[['2026-12-07',1],['2026-12-08',2],['2026-12-09',1],['2026-12-10',3],['2027-01-07',1]])=>({schema:'iberfit.training360.decision.v1',clientId,asOfLocalDate:date,summary:{insufficientEvidence:false,scheduledDates:days.reduce((n,[,v])=>n+v,0)},days:days.map(([date,n])=>({date,items:Array.from({length:n},(_,i)=>({id:date+'-'+i,localDate:date,visible:true,status:'confirmada',canRequestStartHint:true}))}))});
const html=(s=snapshot(),d=pack(),options={})=>renderPeriodizationBoard(s,{role:'coach',datedDecision:d,...options});
const panel=(markup,i)=>markup.match(new RegExp('data-m28-block-review="'+i+'"[^>]*>[\\s\\S]*?</section>'))?.[0]||'';
test('EX49 current and next calendar blocks have precise limits and position',()=>{
 const s=snapshot(),h=html(s);assert.equal(s.currentWeek,4);assert.equal(s.blocks.length,3);
 assert.match(panel(h,1),/aria-current="true"/);assert.match(panel(h,1),/Semana dentro del bloque<\/dt><dd>4 \/ 4/);assert.match(panel(h,1),/Días hasta el cierre del bloque<\/dt><dd>1/);
 assert.match(panel(h,2),/Próximo bloque/);assert.doesNotMatch(panel(h,2),/aria-current/);assert.equal(panel(h,3),'');
 assert.match(h,/Ver todos los bloques del ciclo/);assert.match(h,/Bloque 3/);
});
test('EX49 dates are bounded by the block, today included, past excluded, no extra totals',()=>{
 const h=html();assert.match(panel(h,1),/data-m28-block-dated>3</);assert.match(panel(h,2),/data-m28-block-dated>3</);assert.match(panel(h,1),/Sesiones realizadas y confirmadas<\/dt><dd>1/);assert.match(panel(h,2),/Citas confirmadas visibles<\/dt><dd>1/);assert.match(h,/no se suman/);
});
test('EX49 incomplete or wrong-owner projections are unknown, not zero',()=>{
 for(const d of [null,{...pack(),clientId:'other'},{...pack(),asOfLocalDate:'2026-12-07'},{...pack(),summary:{insufficientEvidence:true}},{...pack(),days:[...pack().days,pack().days[0]]}]){const h=html(snapshot(),d);assert.doesNotMatch(panel(h,1),/data-m28-block-dated/);assert.match(panel(h,1),/Fechas de entrenamiento sin evidencia suficiente/);}
 assert.match(panel(html(snapshot(),pack('2026-12-08',[])),1),/data-m28-block-dated>0</);
});
test('EX49 end of first block is current, next local day switches in Santiago',()=>{
 const a=snapshot(new Date('2026-12-10T02:59:00Z'));assert.equal(a.asOfLocalDate,'2026-12-09');assert.match(panel(html(a,null),1),/Días hasta el cierre del bloque<\/dt><dd>0/);
 const b=snapshot(new Date('2026-12-10T03:00:00Z'));assert.equal(b.asOfLocalDate,'2026-12-10');assert.equal(panel(html(b,null),1),'');assert.match(panel(html(b,null),2),/Semana dentro del bloque<\/dt><dd>1 \/ 4/);
});
test('EX49 short final block does not invent an additional block or full weeks',()=>{
 const h=html(snapshot('2027-01-07'),pack('2027-01-07',[['2027-01-07',1],['2027-01-11',2]]));assert.match(panel(h,3),/Semanas del bloque<\/dt><dd>1/);assert.match(panel(h,3),/menos de cuatro semanas/);assert.match(panel(h,3),/data-m28-block-dated>1</);assert.match(h,/Último bloque del ciclo/);assert.equal(panel(h,4),'');
});
test('EX49 upcoming and ended cycles avoid false active blocks',()=>{
 const future=html(snapshot('2026-11-11'),null);assert.match(future,/El ciclo aún no ha comenzado/);assert.match(panel(future,1),/Próximo bloque/);assert.doesNotMatch(panel(future,1),/aria-current/);
 const ended=html(snapshot('2027-01-11'),null);assert.match(ended,/El periodo del ciclo ha terminado/);assert.doesNotMatch(ended,/data-m28-block-review="/);assert.match(ended,/Bloque 3/);
});
test('EX49 coach only, compact and other roles preserve legacy overview',()=>{
 for(const options of [{role:'admin'},{role:'client'},{compact:true}])assert.doesNotMatch(html(snapshot(),pack(),options),/data-m28-block-review-group/);
 assert.match(html(snapshot(),pack(),{role:'admin'}),/Bloque 3/);
});
test('EX49 does not mutate source data or create a prescribed mesocycle',()=>{
 const s=snapshot(),before=JSON.stringify(s);const h=html(s);assert.equal(JSON.stringify(s),before);assert.match(h,/no son mesociclos prescritos/);assert.doesNotMatch(panel(h,1),/<button|<input/);
});
test('EX49 actual planning route preserves editor and service restrictions',async()=>{
 const {renderPlanningRoute}=await import('../src/m26/modules/route-render.js');const vm={role:'coach',canEdit:true,currentCycle:{id:'cy',...cycle},cycles:[],sessions:[],periodization:snapshot(),rc39:{training360:pack()}};const h=renderPlanningRoute(vm);assert.match(h,/data-m28-block-review-group/);assert.match(h,/data-workflow-action="validate-plan"/);assert.doesNotMatch(renderPlanningRoute({...vm,serviceKind:'none'}),/data-m28-block-review-group/);
});
test('EX49 translations available in all supported languages',()=>{
 for(const label of ['Revisión de bloques','Bloque actual','Próximo bloque','Semana dentro del bloque','Días hasta el cierre del bloque','Semanas del bloque','Fechas guiadas visibles pendientes desde hoy','Bloque de calendario de menos de cuatro semanas.','Último bloque del ciclo. Valora la revisión de objetivos al cierre.','El periodo del ciclo ha terminado. Revisa los objetivos antes de preparar otro ciclo.','El ciclo aún no ha comenzado.','Bloques de calendario para orientar la revisión profesional; no son mesociclos prescritos. Las fechas guiadas pendientes, citas y ejecuciones no se suman. Son registros visibles, no una garantía de cobertura.','Ver todos los bloques del ciclo'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label,label+' '+language);
});
