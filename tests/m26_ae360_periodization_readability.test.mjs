import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPeriodizationSnapshot,renderPeriodizationBoard} from '../src/m26/planning/periodization-workbench.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const clientId='c1';
const cycle={id:'p1',clientId,name:'Ciclo de fuerza y resistencia',startDate:'2026-01-01',endDate:'2026-12-31',weeklyFrequency:3};
const execution=(id,completedAt)=>({id,clientId,status:'completed',syncStatus:'clean',completedAt,results:{one:{reps:10,load:'20 kg'}},feedback:{sessionRpe:7}});
const state={collections:{appointments:[],sessionExecutions:[execution('x1','2026-07-02T15:00:00Z'),execution('x2','2026-07-03T15:00:00Z'),execution('x3','2026-07-04T15:00:00Z')]}};
const snapshot=now=>buildPeriodizationSnapshot(state,clientId,{cycle,now:new Date(now)});
const chart=html=>html.match(/<ol class="m28-week-chart"[\s\S]*?<\/ol>/u)?.[0]??'';
const weekIndices=html=>[...html.matchAll(/data-m28-chart-week="(\d+)"/gu)].map(m=>Number(m[1]));
test('Long cycle shows an eight-week chronological window, current week and exact counts, without dropping history',()=>{
 const snap=snapshot('2026-07-05T15:00:00Z'),html=renderPeriodizationBoard(snap,{role:'coach'}),visual=chart(html);
 assert.equal(snap.weeks.length,53);assert.equal(weekIndices(visual).length,8);assert.ok(weekIndices(visual).includes(snap.currentWeek));
 assert.match(visual,/aria-current="true"/u);assert.match(visual,/data-m28-week-value>3</u);
 assert.equal((html.match(/data-m28-week-record="\d+"/gu)||[]).length,53);
 assert.match(html,/Ver detalle de todas las semanas/u);assert.doesNotMatch(visual,/role="img"/u);
 assert.match(html,/data-m28-chart-range/u);
});
test('Before and after a cycle the window is bounded and future weeks are not measured zeroes',()=>{
 const before=chart(renderPeriodizationBoard(snapshot('2025-12-31T12:00:00Z')));
 assert.deepEqual(weekIndices(before),[1,2,3,4,5,6,7,8]);assert.doesNotMatch(before,/data-m28-week-value>0</u);assert.equal((before.match(/data-m28-week-future/gu)||[]).length,8);
 const after=chart(renderPeriodizationBoard(snapshot('2027-01-01T15:00:00Z')));
 assert.deepEqual(weekIndices(after),[46,47,48,49,50,51,52,53]);assert.doesNotMatch(after,/aria-current="true"/u);
});
test('Exact weekly history is available for Client and compact views without exposing professional details',()=>{
 const snap=snapshot('2026-07-05T15:00:00Z');
 for(const options of [{role:'client'},{role:'coach',compact:true}]){
  const html=renderPeriodizationBoard(snap,options);assert.equal((html.match(/data-m28-week-record="\d+"/gu)||[]).length,53);assert.doesNotMatch(html,/sesiones con RPE|Volumen registrado|Asignar en agenda/u);
 }
 const pro=renderPeriodizationBoard(snap,{role:'coach'});assert.match(pro,/sesiones con RPE/u);assert.match(pro,/Volumen registrado/u);
});
test('New visible labels and explanation are translated across supported languages',()=>{
 for(const label of ['Sesiones confirmadas por semana','Semanas mostradas','Ver detalle de todas las semanas','Semana','Sesiones confirmadas','Sin comenzar','Las barras muestran sesiones confirmadas; las semanas futuras no tienen resultados. Las citas son un conteo independiente.'])for(const language of ['en','fr','pt']){if(label==='Semana'&&language==='pt')assert.equal(iberfitSurfaceTranslate(label,{language}),'Semana');else assert.notEqual(iberfitSurfaceTranslate(label,{language}),label,`${language}: ${label}`);}
});

test('Canonical Client Plan shows the owner’s published cycle after appointments, never exposes private or foreign cycles',async()=>{
 const {createProductionState}=await import('../src/m26/production-state.js');
 const {createRouteViewModel}=await import('../src/m26/modules/route-view-model.js');
 const {renderRouteView}=await import('../src/m26/modules/route-render.js');
 const identity={id:'u1',role:'client',clientId};
 const now=new Date('2026-07-05T15:00:00Z');
 const publicCycle={...cycle,status:'publicado',visibleToClient:true};
 function view(rows,service='active',area='planificacion'){
  const current=createProductionState({identity,selectedClientId:clientId,collections:{...state.collections,clients:[{id:clientId,trainingServiceStatus:service}],trainingCycles:rows}});
  return createRouteViewModel({activeArea:area,identity},current,now);
 }
 const vm=view([publicCycle]),html=renderRouteView(vm);
 assert.ok(vm.rc39);assert.match(html,/data-m27-session-surface="planning"/u);assert.match(html,/data-m28-periodization/u);assert.ok(html.indexOf('data-m28-periodization')>html.indexOf('id="m26-client-next-appointment"'));
 assert.doesNotMatch(html,/Volumen registrado|Asignar en agenda|data-workflow-action="validate-plan"/u);
 for(const altered of [{...publicCycle,status:'draft'},{...publicCycle,body:{status:'draft'}},{...publicCycle,visibleToClient:false},{...publicCycle,body:{client_id:'other'}},{...publicCycle,clientId:'other'}]){
  const denied=view([altered]);assert.equal(denied.periodization,null);assert.doesNotMatch(renderRouteView(denied),/data-m28-periodization/u);assert.equal(view([altered],'active','progreso').periodization,null);
 }
 assert.doesNotMatch(renderRouteView({...vm,periodization:{...vm.periodization,clientId:'other'}}),/data-m28-periodization/u);
 assert.doesNotMatch(renderRouteView(view([publicCycle],'none')),/data-m28-periodization/u);
 assert.match(renderRouteView(view([publicCycle],'paused')),/data-m28-periodization/u);
});
