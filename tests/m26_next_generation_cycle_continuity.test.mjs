import test from 'node:test';
import assert from 'node:assert/strict';
import {selectCurrentTrainingCycle} from '../src/m26/workflows/planning-workflow.js';
import {sessionDraftDefaultsFromState} from '../src/m26/workflows/session-builder.js';
import {createRouteViewModel} from '../src/m26/modules/route-view-model.js';
import {renderPlanningRoute} from '../src/m26/modules/route-render.js';
import {createProductionState} from '../src/m26/production-state.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const owner='57339e70-7a99-48d6-820f-7d4a51f89d9d';
const now=new Date('2026-12-12T15:00:00Z');
const cycle=(id='cy',patch={})=>({id,clientId:owner,revision:1,status:'publicado',name:'Ciclo '+id,startDate:'2026-12-01',endDate:'2026-12-31',goal:'Fuerza',sessionDurationMinutes:75,...patch});
const pick=(rows,extra={})=>selectCurrentTrainingCycle(rows,{clientId:owner,now,...extra});
const vm=(rows,role='coach')=>createRouteViewModel({activeArea:'planificacion',identity:{role}},createProductionState({identity:{id:'qa-user',role,clientId:role==='client'?owner:null},selectedClientId:owner,collections:{clients:[{id:owner,name:'QA',trainingServiceStatus:'active'}],trainingCycles:rows}}),now);
test('NG04F rejects conflicting identities without resurrecting an older revision',()=>{
 const old=cycle();
 for(const bad of [cycle('cy',{revision:2,client_id:'foreign'}),cycle('cy',{revision:2,body:{clientId:'foreign'}}),cycle('cy',{revision:2,body:{id:'different'}}),cycle('cy',{revision:2,entity_id:'different'})])for(const rows of [[old,bad],[bad,old]])assert.equal(pick(rows),null);
});
test('NG04F invalid or contradictory revision is not interpreted as revision zero',()=>{
 const old=cycle();for(const bad of [cycle('cy',{revision:'broken'}),cycle('cy',{revision:2,body:{revision:1}}),cycle('cy',{revision:2,remote_revision:3}),cycle('cy',{revision:-1})])assert.equal(pick([old,bad]),null);
});
test('NG04F retirement and contradictory dates cannot seed new sessions',()=>{
 const old=cycle();for(const patch of [{status:'retirado'},{status:'withdrawn'},{status:'cancelada'},{body:{status:'archivado'}},{body:{startDate:'2026-12-03'}},{end_date:'2027-01-15'}]){
 const state={collections:{trainingCycles:[old,cycle('cy',{revision:2,...patch})],clientProfiles:[{clientId:owner,sessionDurationMinutes:45}]}};
 assert.equal(pick(state.collections.trainingCycles),null);assert.equal(sessionDraftDefaultsFromState(state,owner,{now}).durationMinutes,45);
 }
});
test('NG04F compatible aliases, undated legacy cycle and latest clean revision remain usable',()=>{
 const a=cycle('cy',{body:{id:'cy',client_id:owner,start_date:'2026-12-01T00:00:00Z',revision:'1'}});assert.equal(pick([a]),a);
 const revised=cycle('cy',{revision:2,sessionDurationMinutes:90});assert.equal(pick([a,revised]),revised);
 const legacy={id:'legacy',client_id:owner,sessionDurationMinutes:50};assert.equal(pick([legacy]),legacy);
});
test('NG04F selects nearest valid upcoming cycle only through explicit future projection',()=>{
 const past=cycle('past',{startDate:'2026-11-01',endDate:'2026-11-30'}),late=cycle('late',{startDate:'2027-02-01',endDate:'2027-02-28'}),next=cycle('next',{startDate:'2027-01-01',endDate:'2027-01-31'});
 assert.equal(pick([past,late,next]),null);assert.equal(pick([past,late,next],{futureOnly:true}),next);assert.equal(pick([next,late,past],{futureOnly:true}),next);
 assert.equal(sessionDraftDefaultsFromState({collections:{trainingCycles:[next]}},owner,{now}).source,'default');
});
test('NG04F actual route never loads a historic cycle into the default editor',()=>{
 const past=cycle('past',{startDate:'2026-11-01',endDate:'2026-11-30'});const view=vm([past]);assert.equal(view.currentCycle,null);assert.equal(view.nextCycle,null);assert.equal(view.periodization,null);assert.equal(view.cycles.length,1);
 const html=renderPlanningRoute(view);assert.match(html,/name="entityId" value=""/);assert.match(html,/Crear ciclo de entrenamiento/);assert.match(html,/Ciclo past/);
});
test('NG04F Coach can edit upcoming cycle without falsely calling it current; client is not shown editor',()=>{
 const next=cycle('next',{startDate:'2027-01-01',endDate:'2027-01-31'});const view=vm([next]);assert.equal(view.currentCycle,null);assert.equal(view.nextCycle.id,'next');assert.equal(view.periodization,null);
 const html=renderPlanningRoute(view);assert.match(html,/name="entityId" value="next"/);assert.match(html,/Revisar próximo ciclo/);assert.doesNotMatch(html,/Marco del ciclo actual/);assert.match(html,/href="#m26-planning-cycle-editor"/);
 const client=vm([next],'client');assert.equal(client.nextCycle,null);assert.equal(client.currentCycle,null);assert.doesNotMatch(renderPlanningRoute(client),/data-workflow-form="planning"/);
});
test('NG04F current cycle retains priority over upcoming cycle and labels are translated',()=>{
 const next=cycle('next',{startDate:'2027-01-01',endDate:'2027-01-31'});const view=vm([next,cycle()]);assert.equal(view.currentCycle.id,'cy');assert.equal(view.nextCycle,null);assert.match(renderPlanningRoute(view),/Marco del ciclo actual/);
 for(const phrase of ['Revisar próximo ciclo','Marco del próximo ciclo','El próximo ciclo aún no comienza. Revisa las fechas y el objetivo antes de preparar sus sesiones.'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(phrase,{language}),phrase);
});

test('NG04F builder defaults ignore foreign profile aliases and non-decimal or inconsistent durations',()=>{
 const valid={clientId:owner,sessionDurationMinutes:45,updatedAt:'2026-12-01T12:00:00Z'};
 const latest={clientId:owner,sessionDurationMinutes:120,updatedAt:'2026-12-12T12:00:00Z'};
 for(const bad of [{...latest,client_id:'foreign'},{...latest,body:{clientId:'foreign'}},{...latest,sessionDurationMinutes:'0x78'},{...latest,session_duration_minutes:60}]){
  const state={collections:{clientProfiles:[valid,bad]}};assert.equal(sessionDraftDefaultsFromState(state,owner,{now}).durationMinutes,45);
 }
 for(const patch of [{session_duration_minutes:45},{body:{sessionDurationMinutes:60}},{sessionDurationMinutes:'0x4b'}])assert.equal(sessionDraftDefaultsFromState({collections:{trainingCycles:[cycle('cy',patch)],clientProfiles:[valid]}},owner,{now}).durationMinutes,45);
 assert.equal(sessionDraftDefaultsFromState({collections:{trainingCycles:[cycle('cy',{body:{session_duration_minutes:'75'}})]}},owner,{now}).durationMinutes,75);
});
