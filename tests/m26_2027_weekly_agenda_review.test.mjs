import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPeriodizationSnapshot,renderPeriodizationBoard} from '../src/m26/planning/periodization-workbench.js';
import {buildTraining360DecisionPack} from '../src/m26/intelligence/training360-decision-pack.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const clientId=uid(101),sessionId=uid(102);
const session={id:sessionId,clientId,status:'disponible',visibleToClient:true,clientVisibilityLevel:'full',deliveryModality:'guiada_en_app',deliveryOwnership:'client_autonomous'};
const cycle={clientId,startDate:'2026-12-07',endDate:'2026-12-17',weeklyFrequency:3};
const occurrence=(n,localDate,extra={})=>({id:uid(n),clientId,sessionId,localDate,timeZone:'America/Santiago',status:'confirmada',revision:1,...extra});
// 02:30 UTC is still December 8 in Santiago, not December 9.
const now=new Date('2026-12-09T02:30:00Z');
const rows=[occurrence(111,'2026-12-07'),occurrence(112,'2026-12-08'),occurrence(113,'2026-12-08'),occurrence(114,'2026-12-10'),occurrence(115,'2026-12-15'),occurrence(116,'2026-12-10',{status:'cancelada'}),occurrence(117,'2026-12-18')];
const snap=(at=now,c=cycle)=>buildPeriodizationSnapshot({collections:{appointments:[],sessionExecutions:[]}},clientId,{cycle:c,now:at});
const decision=(occurrences=rows,at=now)=>buildTraining360DecisionPack({role:'coach',clientId,sessions:[session],occurrences,now:at});
const html=(d=decision(),s=snap(),options={})=>renderPeriodizationBoard(s,{role:'coach',datedDecision:d,...options});
const week=(markup,n)=>markup.split(`data-m28-week-review="${n}"`)[1]?.split('</section>')[0]||'';
const count=(markup,key,n)=>assert.match(markup,new RegExp(`data-m28-dated-${key}>${n}</dd>`,'u'));
test('EX46 distinguishes past, today and upcoming guided dates using Santiago civil day',()=>{
 const w=week(html(),1);count(w,'confirmed',4);count(w,'previous',1);count(w,'today',2);count(w,'upcoming',1);
 assert.doesNotMatch(w,/incumplid|faltó|adherencia/iu);
});
test('EX46 lists only positive dates, groups multiple workouts and orders them chronologically',()=>{
 const w=week(html(),1);
 assert.deepEqual([...w.matchAll(/data-m28-dated-day="([0-9-]+)"[^>]*>[\s\S]*?<dd>(\d+)<\/dd>/gu)].map(m=>[m[1],Number(m[2])]),[['2026-12-07',1],['2026-12-08',2],['2026-12-10',1]]);
 assert.doesNotMatch(w,/data-m28-dated-day="2026-12-09"/u);
});
test('EX46 next partial week excludes dates outside cycle and never invents a weekly target',()=>{
 const w=week(html(),2);count(w,'confirmed',1);count(w,'upcoming',1);
 assert.match(w,/data-m28-dated-day="2026-12-15"/u);assert.doesNotMatch(w,/data-m28-dated-day="2026-12-18"/u);
 assert.match(w,/Semana parcial: sin objetivo semanal calculado/u);assert.doesNotMatch(w,/data-m28-dated-today|data-m28-dated-previous/u);
});
test('EX46 explicit empty decision has zero visible dates but no invented empty-day rows',()=>{
 const w=week(html(decision([])),1);count(w,'confirmed',0);count(w,'previous',0);count(w,'today',0);count(w,'upcoming',0);
 assert.doesNotMatch(w,/data-m28-dated-day=/u);assert.match(w,/Sin fechas guiadas visibles para revisar/u);
});
test('EX46 invalid or stale projections suppress the entire breakdown rather than claim zero',()=>{
 const good=decision();
 const whitespace=good.days.map((d,i)=>i===0?{...d,date:' '+d.date,items:d.items.map(x=>({...x,localDate:' '+x.localDate}))}:d);
 const malformed=good.days.map((d,i)=>i===0?{...d,items:d.items.map(x=>({...x,canRequestStartHint:'true'}))}:d);
 for(const d of [{...good,days:whitespace},{...good,days:malformed},{...good,clientId:uid(999)},{...good,asOfLocalDate:'2026-12-09'},{...good,summary:{...good.summary,insufficientEvidence:true}},{...good,days:[...good.days,good.days[0]]}]){
  const w=week(html(d),1);assert.match(w,/Fechas de entrenamiento sin evidencia suficiente/u);assert.doesNotMatch(w,/data-m28-dated-(?:confirmed|previous|today|upcoming|day)/u);
 }
});
test('EX46 professional agenda detail is not added to client or compact surfaces',()=>{
 for(const options of [{role:'client'},{compact:true}])assert.doesNotMatch(html(decision(),snap(),options),/data-m28-dated-day=/u);
});
test('EX46 all new visible labels are translated in all supported languages',()=>{
 for(const label of ['Cada entrenamiento cuenta una vez, incluso si comparte día.','Fechas anteriores por revisar','Fechas de hoy','Próximas fechas','Detalle por fecha','Sin fechas guiadas visibles para revisar.','Se muestran solo fechas con entrenamientos guiados confirmados sin ejecución vinculada. Una fecha anterior requiere revisión, no demuestra una ausencia.'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
});
test('EX46 before cycle begins, only future dates are shown without a misleading current-week breakdown',()=>{
 const at=new Date('2026-12-06T16:00:00Z'),w=week(html(decision(rows,at),snap(at)),1);
 count(w,'confirmed',4);count(w,'upcoming',4);assert.doesNotMatch(w,/data-m28-dated-today|data-m28-dated-previous/u);
});
test('EX46 confirmation without a start hint and nonconfirmed statuses are not actionable dates',()=>{
 const original=decision();const changed={...original,days:original.days.map(d=>({...d,items:d.items.map(x=>x.id===uid(111)?{...x,canRequestStartHint:false}:x)}))};
 const w=week(html(changed),1);count(w,'confirmed',3);count(w,'previous',0);assert.doesNotMatch(w,/data-m28-dated-day="2026-12-07"/u);
 const invalid={...original,days:original.days.map(d=>({...d,items:d.items.map(x=>x.status==='cancelada'?{...x,canRequestStartHint:true}:x)}))};
 assert.doesNotMatch(week(html(invalid),1),/data-m28-dated-confirmed>/u);
});
test('EX46 actual coach route retains planning controls and agenda link alongside detail',async()=>{
 const {renderPlanningRoute}=await import('../src/m26/modules/route-render.js');
 const vm={role:'coach',canEdit:true,currentCycle:{id:'cycle1',...cycle},cycles:[],sessions:[],periodization:snap(),rc39:{training360:decision()}};
 const markup=renderPlanningRoute(vm);assert.match(markup,/data-m28-dated-day="2026-12-08"/u);assert.match(markup,/data-workflow-action="validate-plan"/u);assert.match(markup,/data-m26-area="agenda"/u);
 assert.doesNotMatch(renderPlanningRoute({...vm,serviceKind:'none'}),/data-m28-dated-day=/u);
});
