import test from 'node:test';
import assert from 'node:assert/strict';

import {
  M26_AREAS,
  areaAllowedForRole,
  navigationForRole,
} from '../src/m26/shell/navigation.js';
import {createShellViewModel} from '../src/m26/shell/shell-view-model.js';
import { resolveM26Route } from '../src/m26/shell/route-guard.js';

const CLIENT_ID='client-route-contract';

function readyState(role, overrides={}){
  const identity=role==='client'
    ? {id:'user-client',role,clientId:CLIENT_ID}
    : {id:`user-${role}`,role};
  return {
    hydration:{status:'ready'},
    identity,
    selectedClientId:CLIENT_ID,
    collections:{clients:[{id:CLIENT_ID,name:'Cliente contrato'}]},
    ...overrides,
  };
}

function navigationKeys(role){
  const nav=navigationForRole(role);
  return {
    all:[...nav.primary,...nav.context,...nav.tools].map((item)=>item.key),
    primary:nav.primary.map((item)=>item.key),
    context:nav.context.map((item)=>item.key),
    tools:nav.tools.map((item)=>item.key),
    mobile:nav.mobile.map((item)=>item.key),
  };
}

test('Retos es contexto Cliente/Coach y Ajustes es global Cliente/Coach',()=>{
  assert.deepEqual(M26_AREAS.retos.roles,['coach','client']);
  assert.equal(M26_AREAS.retos.scope,'client-context');
  assert.deepEqual(M26_AREAS.ajustes.roles,['coach','client']);
  assert.equal(M26_AREAS.ajustes.scope,'global');
});

test('Coach puede descubrir Retos y Ajustes desde la navegación normal',()=>{
  const nav=navigationKeys('coach');
  assert.equal(nav.context.includes('retos'),true);
  assert.equal(nav.tools.includes('ajustes'),true);
  assert.equal(nav.all.includes('retos'),true);
  assert.equal(nav.all.includes('ajustes'),true);
});

test('Retos Coach exige cliente visible y Ajustes Coach no exige contexto',()=>{
  const withoutClient=readyState('coach',{
    selectedClientId:null,
    collections:{clients:[]},
  });
  assert.deepEqual(
    resolveM26Route(withoutClient,'retos'),
    {area:'clientes',allowed:false,reason:'M26_CLIENT_CONTEXT_REQUIRED',contextClientId:null},
  );
  assert.deepEqual(
    resolveM26Route(withoutClient,'ajustes'),
    {area:'ajustes',allowed:true,reason:null,contextClientId:null},
  );

  const withClient=readyState('coach');
  assert.deepEqual(
    resolveM26Route(withClient,'retos'),
    {area:'retos',allowed:true,reason:null,contextClientId:CLIENT_ID},
  );
});

test('Cliente conserva Retos y Ajustes permitidos',()=>{
  const state=readyState('client');
  for(const area of ['retos','ajustes']){
    assert.equal(areaAllowedForRole(area,'client'),true,area);
    assert.equal(resolveM26Route(state,area).allowed,true,area);
  }
});

test('Admin mantiene namespace propio y sólo abre contexto profesional acotado',()=>{
  assert.equal(M26_AREAS.retos.roles.includes('admin'),false);
  assert.equal(M26_AREAS.ajustes.roles.includes('admin'),false);
  assert.deepEqual(M26_AREAS.biblioteca.roles,['coach','admin']);

  for(const area of ['biblioteca','admin-expediente','admin-iri','admin-informes','admin-notas']){
    assert.equal(areaAllowedForRole(area,'admin'),true,area);
  }
  for(const area of ['expediente','iri','informes','notas','retos','ajustes','planificacion','sesion','progreso','actividad','inteligencia']){
    assert.equal(areaAllowedForRole(area,'admin'),false,area);
  }

  assert.equal(resolveM26Route(readyState('admin'),'retos').area,'admin-inicio');
  assert.equal(resolveM26Route(readyState('admin'),'planificacion').area,'admin-inicio');
  assert.equal(resolveM26Route(readyState('admin'),'iri').area,'admin-inicio');

  const state=readyState('admin');
  const adminNav=navigationKeys('admin');
  for(const area of ['admin-expediente','admin-iri','admin-informes','admin-notas']){
    assert.equal(adminNav.context.includes(area),true,`${area} remains part of the contextual Admin navigation model`);
    assert.equal(areaAllowedForRole(area,'admin'),true,`${area} remains authorized after explicit person selection`);
  }
  const contextual=resolveM26Route(state,'admin-iri');
  assert.equal(contextual.area,'admin-iri');
  assert.equal(contextual.allowed,true);
  const withoutClient=readyState('admin',{selectedClientId:null,collections:{clients:[]}});
  assert.deepEqual(
    resolveM26Route(withoutClient,'admin-iri'),
    {area:'admin-clientes',allowed:false,reason:'M26_CLIENT_CONTEXT_REQUIRED',contextClientId:null},
  );
  const library=resolveM26Route(state,'biblioteca');
  assert.equal(library.area,'biblioteca');
  assert.equal(library.allowed,true);
});

test('las rutas de entrenamiento dependen del servicio, no de haber realizado un IRI',()=>{
  const noTraining=readyState('coach',{
    collections:{clients:[{id:CLIENT_ID,name:'Persona evaluada',trainingServiceStatus:'none'}]},
  });
  for(const area of ['planificacion','sesion','progreso','actividad','retos','inteligencia']){
    const decision=resolveM26Route(noTraining,area);
    assert.equal(decision.allowed,false,area);
    assert.equal(decision.area,'iri',area);
    assert.equal(decision.reason,'M26_TRAINING_SERVICE_REQUIRED',area);
  }

  const clientNoTraining=readyState('client',{
    collections:{clients:[{id:CLIENT_ID,name:'Persona evaluada',trainingServiceStatus:'none'}]},
  });
  for(const area of ['planificacion','sesion','progreso','actividad','retos']){
    const decision=resolveM26Route(clientNoTraining,area);
    assert.equal(decision.allowed,false,area);
    assert.equal(decision.area,'informes',area);
    assert.equal(decision.reason,'M26_TRAINING_SERVICE_REQUIRED',area);
  }

  const trainingWithoutIri=readyState('coach',{
    collections:{clients:[{id:CLIENT_ID,name:'Cliente directo',trainingServiceStatus:'active'}]},
  });
  for(const area of ['planificacion','sesion','progreso','actividad','retos','inteligencia']){
    assert.equal(resolveM26Route(trainingWithoutIri,area).allowed,true,area);
  }
});

test('La corrección no altera la navegación móvil Coach ni la navegación Cliente canónica',()=>{
  assert.equal(
    navigationKeys('admin').context.includes('biblioteca'),
    true,
  );
  assert.deepEqual(
    navigationKeys('coach').mobile,
    ['hoy','clientes','agenda','mensajes'],
  );
  assert.deepEqual(
    navigationKeys('client').primary,
    ['hoy','planificacion','sesion','progreso'],
  );
  assert.deepEqual(
    navigationKeys('client').mobile,
    ['hoy','planificacion','sesion','progreso'],
  );
});

test('UX09 shell uses canonical service evidence, including explicit status overriding legacy lifecycle',()=>{
 for(const [record,expected] of [
   [{trainingServiceStatus:'none'},false],
   [{trainingServiceStatus:'ended'},false],
   [{trainingServiceStatus:'paused'},true],
   [{lifecycleStatus:'iri_only'},false],
   [{lifecycleStatus:'iri_only',trainingServiceStatus:'active'},true],
 ]){
   const state=readyState('client',{collections:{clients:[{id:CLIENT_ID,...record}]}});
   const vm=createShellViewModel(state);
   const keys=[...vm.navigation.primary,...vm.navigation.context,...vm.navigation.tools].map(x=>x.key);
   assert.equal(keys.includes('planificacion'),expected);
   for(const key of keys)assert.equal(resolveM26Route(state,key).allowed,true,key);
   for(const key of ['hoy','informes','mensajes','ajustes'])assert.ok(keys.includes(key),key);
 }
});
