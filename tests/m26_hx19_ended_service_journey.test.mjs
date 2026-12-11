import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionState} from '../src/m26/production-state.js';
import {createShellViewModel} from '../src/m26/shell/shell-view-model.js';
import {resolveM26Route} from '../src/m26/shell/route-guard.js';
import {createRouteViewModel} from '../src/m26/modules/route-view-model.js';
import {renderHoyRoute,renderReportsRoute} from '../src/m26/modules/route-render.js';
const clientId='11111111-1111-4111-8111-111111111111';
const foreignId='22222222-2222-4222-8222-222222222222';
const now=new Date('2026-12-11T12:00:00Z');
const record=(id,title,extra={})=>({id,clientId,title,status:'completed',syncStatus:'clean',completedAt:'2026-12-10T18:00:00Z',...extra});
function fixture(rows,area='informes'){
  return createProductionState({hydration:{status:'ready',error:null,confirmedAt:now.toISOString(),serverTime:now.toISOString()},identity:{id:'hx19-client-fixture',role:'client',clientId,name:'Cliente de prueba'},canary:{active:true,scope:'allowlist',version:'HX19-FIXTURE'},selectedClientId:clientId,activeArea:area,collections:{...createProductionState().collections,clients:[{id:clientId,name:'Cliente de prueba',status:'activo',trainingServiceStatus:'ended',serviceActive:false}],clientAccess:[{id:'access-fixture',clientId,status:'activo'}],sessionExecutions:rows}});
}
function view(state){return createRouteViewModel(createShellViewModel(state),state,now);}
test('HX19 ended service: real route guard permits Reports and rejects new training surfaces',()=>{
  const state=fixture([],'hoy');
  assert.equal(resolveM26Route(state,'informes').allowed,true);
  for(const area of ['sesion','planificacion','progreso','actividad','retos']){
    const decision=resolveM26Route(state,area);assert.equal(decision.allowed,false);assert.equal(decision.area,'informes');assert.equal(decision.reason,'M26_TRAINING_SERVICE_REQUIRED');
  }
  // Role authorization precedes service authorization. Inteligencia is Coach-only.
  const professionalOnly=resolveM26Route(state,'inteligencia');
  assert.equal(professionalOnly.allowed,false);assert.equal(professionalOnly.area,'hoy');assert.equal(professionalOnly.reason,'M26_ROUTE_FORBIDDEN');
  const hoy=renderHoyRoute(view(state));assert.match(hoy,/Tu historial de entrenamiento/);assert.match(hoy,/data-m26-area="informes"/);assert.doesNotMatch(hoy,/start-published-session/);
});
test('HX19 real Reports view-model and renderer expose only confirmed owner history after service ends',()=>{
  const state=fixture([record('own','HX19 sesión propia',{results:[{reps:8}],feedback:{sessionRpe:7,comment:'HX19 PRIVATE COMMENT'}}),record('foreign','HX19 FOREIGN',{clientId:foreignId}),record('pending','HX19 PENDING',{syncStatus:'pending'}),record('unfinished','HX19 UNFINISHED',{status:'active'})]);
  const vm=view(state);assert.equal(vm.kind,'informes');assert.deepEqual(vm.endedTrainingHistory.map(x=>x.id),['own']);
  const html=renderReportsRoute(vm);assert.match(html,/HX19 sesión propia/);assert.match(html,/1 registro/);assert.match(html,/Esfuerzo percibido 7\/10/);assert.doesNotMatch(html,/HX19 FOREIGN|HX19 PENDING|HX19 UNFINISHED|HX19 PRIVATE COMMENT|start-published-session/);
});
test('HX19 empty history never invents sessions or removes the independent initial diagnosis',()=>{
  const vm=view(fixture([]));assert.deepEqual(vm.endedTrainingHistory,[]);const html=renderReportsRoute(vm);assert.match(html,/No hay sesiones confirmadas disponibles en esta vista/);assert.match(html,/Diagnóstico IRI/);assert.doesNotMatch(html,/start-published-session/);
});
