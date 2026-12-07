import test from 'node:test';
import assert from 'node:assert/strict';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise} from '../src/m26/workflows/session-builder.js';
import {createExecution,startExecution,substituteExercise} from '../src/m26/workflows/session-execution.js';
import {renderGuidedExecution,liveAlternativeOptions,rankLiveAlternatives} from '../src/m26/workflows/session-ui.js';

const catalog=createExerciseCatalog([
  {id:'a',name_es:'Empuje A',pattern:'empuje',equipment:'mancuernas',difficulty:'intermedio',intent:'fuerza',primary_muscles:[],secondary_muscles:[],cues:[],instructions_es:[],precautions:[],tags:[],aliases:[]},
  {id:'b',name_es:'Empuje B',pattern:'empuje',equipment:'mancuernas',difficulty:'inicial',intent:'fuerza',primary_muscles:[],secondary_muscles:[],cues:[],instructions_es:[],precautions:[],tags:[],aliases:[]},
  {id:'c',name_es:'Empuje C',pattern:'empuje',equipment:'TRX',difficulty:'intermedio',intent:'fuerza',primary_muscles:[],secondary_muscles:[],cues:[],instructions_es:[],precautions:[],tags:[],aliases:[]},
  {id:'d',name_es:'Sentadilla D',pattern:'sentadilla',equipment:'peso corporal',difficulty:'inicial',intent:'fuerza',primary_muscles:[],secondary_muscles:[],cues:[],instructions_es:[],precautions:[],tags:[],aliases:[]},
]);

function render({alternativeId=null,role='coach',exerciseCatalog=catalog}={}){
  const session=createSessionDraft({clientId:'client-live-alt'});
  addCatalogExercise(session,'a',exerciseCatalog,{sets:2,reps:'10',alternativeId});
  const execution=createExecution({session,clientId:session.clientId,executionId:'exec-live-alt'});
  startExecution(execution,{actor:{role:'coach',id:'coach-live-alt'}});
  return renderGuidedExecution({execution,session,catalog:exerciseCatalog,role});
}

test('Session Live prioriza mismo patrón y material antes de otro material',()=>{
  const html=render();
  const start=html.indexOf('<select data-session-substitute');
  const end=start>=0?html.indexOf('</select>',start):-1;
  const select=start>=0&&end>start?html.slice(start,end+'</select>'.length):'';
  assert.match(select,/optgroup label="Mismo patrón y material"><option value="b">/u);
  assert.match(select,/optgroup label="Mismo patrón · otro material"><option value="c">/u);
  assert.doesNotMatch(select,/<option value="d"/u);
  assert.match(select,/Empuje B · mancuernas · inicial/u);
});

test('la alternativa planificada nunca desaparece aunque quede fuera del patrón visible',()=>{
  const html=render({alternativeId:'d'});
  assert.match(html,/optgroup label="Alternativa planificada"><option value="d" selected>/u);
  assert.match(html,/Sentadilla D · peso corporal · inicial/u);
});
test('Plan B extremo permite al Coach revisar otros patrones, nunca al Cliente y sin sustitución automática',()=>{
  const sparse=createExerciseCatalog(catalog.list().filter((item)=>['a','d'].includes(item.id)));
  const coach=render({exerciseCatalog:sparse});
  const client=render({exerciseCatalog:sparse,role:'client'});
  assert.match(coach,/optgroup label="Otros patrones · revisar con Coach"><option value="d">/u);
  assert.match(coach,/data-session-action="substitute"/u);
  assert.doesNotMatch(coach,/option value="d" selected/u);
  assert.doesNotMatch(client,/optgroup label="Otros patrones · revisar con Coach"/u);
});


test('GX30 sport profiles do not inherit another sport prescription during live replacement',()=>{
 const sports=createExerciseCatalog([
  {id:'run',name_es:'Carrera',pattern:'cíclico',equipment:'exterior',measurement_profile:'endurance'},
  {id:'bike',name_es:'Ciclismo',pattern:'cíclico',equipment:'exterior',measurement_profile:'endurance'},
  {id:'run2',name_es:'Trote',pattern:'cíclico',equipment:'exterior',measurement_profile:'endurance'},
 ]);
 const session=createSessionDraft({clientId:'sport-client'});addCatalogExercise(session,'run',sports,{plannedDistanceKm:'5',alternativeId:'bike'});
 const execution=createExecution({session,clientId:session.clientId,executionId:'sport-live'});startExecution(execution);
 const before=structuredClone(execution);
 assert.throws(()=>substituteExercise(execution,session,{fromExerciseId:'run',toExerciseId:'bike',catalog:sports,reason:'Cambio de deporte'}),/PRESCRIPTION_INCOMPATIBLE/);
 assert.deepEqual(execution,before);
 const html=renderGuidedExecution({execution,session,catalog:sports,role:'client'});
 const select=html.match(/<select[^>]+data-session-substitute[^>]*>[\s\S]*?<\/select>/)?.[0]||'';
 assert.match(select,/value="run2"/);assert.doesNotMatch(select,/value="bike"/);
 substituteExercise(execution,session,{fromExerciseId:'run',toExerciseId:'run2',catalog:sports,reason:'Variante de carrera'});
 assert.equal(execution.queue[0].exerciseId,'run2');
});

test('equipment context orders other material first without losing the planned or selected alternative',()=>{
 const result=liveAlternativeOptions(catalog,catalog.get('a'),'b',true,{preference:'equipment',retainId:'b'});
 assert.ok(result.markup.indexOf('otro material')<result.markup.indexOf('Mismo patrón y material'));
 assert.match(result.markup,/value="b" selected/);
 assert.match(result.markup,/value="c"/);
});
test('technical difficulty sorts known levels before unknown and retains the previous choice outside the cap',()=>{
 const items=Array.from({length:8},(_,i)=>({id:'x'+i,name_es:'Empuje '+i,pattern:'empuje',equipment:'mancuernas',difficulty:i===7?'':i===0?'avanzado':'inicial',intent:'fuerza'}));
 const extended=createExerciseCatalog([catalog.get('a'),...items]);
 const ordered=rankLiveAlternatives(items,catalog.get('a'),'difficulty');
 assert.equal(ordered[0].id,'x1');
 assert.equal(ordered.at(-1).id,'x7');
 const result=liveAlternativeOptions(extended,extended.get('a'),null,true,{preference:'difficulty',retainId:'x7'});
 assert.match(result.markup,/value="x7"/);
 assert.equal(result.count,6);
});
test('Coach contextual alternatives offer explicit guidance without client-only exposure or automatic substitution',()=>{
 const coach=render(),client=render({role:'client'});
 assert.match(coach,/data-session-alternative-context="equipment"/);
 assert.match(coach,/data-session-alternative-context="difficulty"/);
 assert.match(coach,/data-alternative-guidance="discomfort" hidden/);
 assert.doesNotMatch(client,/data-session-alternative-context=/);
 assert.match(client,/no fuerces el movimiento/);
});
