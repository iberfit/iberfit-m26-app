import test from 'node:test';
import assert from 'node:assert/strict';
import {renderRc39Route} from '../src/m26/rc39/route-render.js';
import {sessionBuilderReviewReadiness} from '../src/m26/workflows/session-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const vm=(role,status)=>({kind:'agenda',role,clients:[],rc39:{role,appointments:status?[{id:'hx-a',clientId:'hx-c',status,title:'Cita de prueba',startAt:'2027-01-10T10:00:00-03:00',endAt:'2027-01-10T11:00:00-03:00'}]:[],sessionProjections:[]}});
for(const status of ['propuesta','proposed','pending'])test('HX11 Coach reviews '+status+' before creating another proposal',()=>{
 const html=renderRc39Route(vm('coach',status));
 assert.match(html,/class="m26-primary-action" href="#m26-coach-agenda-pending">Revisar propuestas/);
 assert.match(html,/id="m26-coach-agenda-pending" tabindex="-1"/);
 assert.match(html,/href="#m26-agenda-proposal-form">Nueva propuesta/);
});
test('HX11 no pending proposal does not create a dead anchor; Admin retains original action',()=>{
 for(const fixture of [vm('coach',null),vm('admin','propuesta')]){
  const html=renderRc39Route(fixture);
  assert.doesNotMatch(html,/href="#m26-coach-agenda-pending"/);
  assert.match(html,/class="m26-primary-action" href="#m26-agenda-proposal-form">Nueva propuesta/);
 }
});
test('HX13 too many blocks must not recommend adding more',()=>{
 const blocks=Array.from({length:101},(_,i)=>({id:'b'+i,type:'exercise',exerciseId:'ex',sets:3,reps:'8',restSeconds:60}));
 const draft={clientId:'c',title:'Fuerza',durationMinutes:50,deliveryModality:'guiada_en_app',blocks};
 const catalog={has:id=>id==='ex',get:id=>({id,name_es:'Sentadilla',pattern:'sentadilla'})};
 const result=sessionBuilderReviewReadiness(draft,catalog);
 assert.equal(result.ready,false);assert.match(result.reason,/100 bloques/);assert.equal(result.next,null);
 assert.deepEqual(sessionBuilderReviewReadiness({...draft,blocks:[]},catalog),{ready:false,reason:'Añade al menos un ejercicio para revisar la sesión.',next:'library'});
});
test('HX11 HX13 labels translated',()=>{
 for(const label of ['Revisar propuestas','Nueva propuesta','La sesión admite hasta 100 bloques. Reduce el número de bloques antes de revisar.'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
});
