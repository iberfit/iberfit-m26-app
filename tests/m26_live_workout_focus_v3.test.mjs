import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise} from '../src/m26/workflows/session-builder.js';
import {advanceExecution,createExecution,startExecution,recordSet} from '../src/m26/workflows/session-execution.js';
import {renderGuidedExecution,currentExerciseSetJourney} from '../src/m26/workflows/session-ui.js';
import {dispatchSessionAction} from '../src/m26/workflows/session-controller.js';

const data=JSON.parse(
  fs.readFileSync(
    new URL('../baseline_m25_2/exercise-catalog-m25.json',import.meta.url)
  )
);
const catalog=createExerciseCatalog(data);

function session(){
  const draft=createSessionDraft({
    clientId:'client-live-v3',
    title:'Sesión Live V3',
    durationMinutes:50,
  });
  const exercise=catalog.list()[0];
  addCatalogExercise(draft,exercise.id,catalog,{
    sets:2,
    reps:'10',
    plannedLoad:'20 kg',
    restSeconds:75,
    tempo:'controlado',
    targetRpe:7,
    targetRir:3,
    prescriptionNotes:'Mantener técnica estable.',
    progression:'Progresar solo con ejecución confirmada.',
  });
  return draft;
}

test('Live Workout V3 pone navegación serie y registro antes del contexto secundario',()=>{
  const s=session();
  const x=createExecution({session:s,clientId:s.clientId});
  startExecution(x);

  const html=renderGuidedExecution({
    execution:x,
    session:s,
    catalog,
    role:'client',
  });

  assert.match(html,/m26-session-live-v3/);
  assert.match(html,/data-session-live-v3/);
  assert.match(html,/data-session-client-quick-controls/);
  assert.match(html,/aria-label="Acciones rápidas del entrenamiento"/);
  assert.match(html,/data-session-action="pause"/);
  assert.doesNotMatch(html,/data-session-action="previous"/);
  assert.match(html,/m26-session-live-entry-v3/);
  assert.match(html,/Registra repeticiones o tiempo/);
  assert.match(html,/data-session-action="complete-set"/);
  assert.match(html,/m26-session-live-secondary-context/);
  assert.match(html,/Historial, datos y ajustes/);

  const focus=html.indexOf('data-session-touch-focus');
  const entry=html.indexOf('data-session-live-entry');
  const prescription=html.indexOf('data-session-live-prescription');
  const secondary=html.indexOf('m26-session-live-secondary-context');

  const quick=html.indexOf('data-session-client-quick-controls');
  assert.ok(quick>=0&&quick<focus);
  assert.ok(focus>=0);
  assert.ok(entry>focus);
  assert.ok(prescription>entry);
  assert.ok(secondary>prescription);

  recordSet(x,s,{reps:10,rpe:7});
  advanceExecution(x);
  const laterHtml=renderGuidedExecution({
    execution:x,
    session:s,
    catalog,
    role:'client',
  });
  assert.match(laterHtml,/m26-session-live-quick-actions/);
  assert.match(laterHtml,/aria-label="Acciones rápidas del entrenamiento"/);
  assert.match(laterHtml,/data-session-action="previous"/);
});

test('Live Workout V3 mantiene ajustes críticos dentro del disclosure secundario',()=>{
  const s=session();
  const x=createExecution({session:s,clientId:s.clientId});
  startExecution(x);

  const html=renderGuidedExecution({
    execution:x,
    session:s,
    catalog,
    role:'client',
  });

  const secondary=html.slice(html.indexOf('m26-session-live-secondary-context'));
  for(const action of [
    'substitute',
    'skip-exercise',
    'pause',
    'cancel',
  ]){
    assert.match(secondary,new RegExp(`data-session-action="${action}"`));
  }
  assert.match(secondary,/Ajustes y alternativas/);
  assert.match(secondary,/Pausa o cancelación/);
  assert.doesNotMatch(html,/onclick=/);
});

test('Live Workout V3 mantiene herramientas estructurales del Coach',()=>{
  const s=session();
  const x=createExecution({session:s,clientId:s.clientId});
  startExecution(x);

  const html=renderGuidedExecution({
    execution:x,
    session:s,
    catalog,
    role:'coach',
  });

  assert.match(html,/Ajuste estructural del Coach/);
  assert.match(html,/data-session-action="add-set"/);
  assert.match(html,/data-session-live-add-exercise/);
  assert.match(html,/data-session-action="add-live-exercise"/);
  assert.match(html,/data-session-action="substitute"/);
  assert.match(html,/data-session-action="skip-exercise"/);
});

test('Coach pausa la sesión desde el mando rápido usando la acción real y sin duplicados',()=>{
  const s=session();
  const x=createExecution({session:s,clientId:s.clientId});
  startExecution(x);

  const html=renderGuidedExecution({
    execution:x,
    session:s,
    catalog,
    role:'coach',
  });

  const quick=html.indexOf('data-session-coach-quick-controls');
  const pause=html.indexOf('data-session-action="pause"');
  const workbench=html.indexOf('m26-session-live-workbench');
  const secondary=html.indexOf('m26-session-live-secondary-context');

  assert.ok(quick>=0);
  assert.ok(pause>quick);
  assert.ok(pause<workbench);
  assert.ok(secondary>workbench);
  assert.equal((html.match(/data-session-action="pause"/g)||[]).length,1);
  assert.match(html,/aria-label="Acciones rápidas del Coach"/);
  assert.match(html,/m26-session-live-quick-pause/);

  const result=dispatchSessionAction({
    action:'pause',
    execution:x,
    session:s,
    catalog,
    actor:{role:'coach'},
  });

  assert.equal(result.kind,'execution');
  assert.equal(x.status,'paused');
  assert.equal(x.restUntil,null);

  const pausedHtml=renderGuidedExecution({
    execution:x,
    session:s,
    catalog,
    role:'coach',
  });
  assert.match(pausedHtml,/data-session-live-state="paused"/);
  assert.match(pausedHtml,/data-session-action="resume"/);
  assert.match(pausedHtml,/El registro del cliente sigue protegido/);
});

test('Coach puede completar la serie desde Enter en RPE sin exponer el atajo al Cliente',()=>{
  const s=session();
  const coachExecution=createExecution({session:s,clientId:s.clientId});
  startExecution(coachExecution);
  const coachHtml=renderGuidedExecution({execution:coachExecution,session:s,catalog,role:'coach'});
  assert.match(coachHtml,/data-set-field="rpe" data-session-enter-complete/);

  const clientExecution=createExecution({session:s,clientId:s.clientId});
  startExecution(clientExecution);
  const clientHtml=renderGuidedExecution({execution:clientExecution,session:s,catalog,role:'client'});
  assert.doesNotMatch(clientHtml,/data-session-enter-complete/);
});

test('Coach agrupa el registro de serie sin perder campos ni alterar el Cliente',()=>{
  const s=session();
  const coachExecution=createExecution({session:s,clientId:s.clientId});
  startExecution(coachExecution);
  const coachHtml=renderGuidedExecution({execution:coachExecution,session:s,catalog,role:'coach'});

  assert.match(coachHtml,/data-session-coach-set-fields/);
  assert.match(coachHtml,/data-session-entry-group="work"/);
  assert.match(coachHtml,/data-session-entry-group="load"/);
  assert.match(coachHtml,/data-session-entry-group="effort"/);

  for(const field of ['reps','seconds','load','rpe','rir']){
    assert.equal(
      (coachHtml.match(new RegExp(`data-set-field="${field}"`,'g'))||[]).length,
      1,
      field,
    );
  }
  assert.match(coachHtml,/data-set-field="rpe" data-session-enter-complete/);
  assert.doesNotMatch(coachHtml,/data-set-field="load"[^>]*value=/);

  const work=coachHtml.indexOf('data-session-entry-group="work"');
  const load=coachHtml.indexOf('data-session-entry-group="load"');
  const effort=coachHtml.indexOf('data-session-entry-group="effort"');
  const complete=coachHtml.indexOf('data-session-action="complete-set"');
  assert.ok(work>=0&&load>work&&effort>load&&complete>effort);

  const clientExecution=createExecution({session:s,clientId:s.clientId});
  startExecution(clientExecution);
  const clientHtml=renderGuidedExecution({execution:clientExecution,session:s,catalog,role:'client'});
  assert.doesNotMatch(clientHtml,/data-session-coach-set-fields/);
  assert.match(clientHtml,/m26-field-grid m26-session-set-fields/);
  for(const field of ['reps','seconds','load','rpe','rir']){
    assert.equal(
      (clientHtml.match(new RegExp(`data-set-field="${field}"`,'g'))||[]).length,
      1,
      field,
    );
  }
});


test('atajo Enter del Coach reutiliza el botón estándar y conserva guardas de teclado',()=>{
  const source=fs.readFileSync(new URL('../src/m26/workflows/session-controller.js',import.meta.url),'utf8');
  assert.match(source,/root\.addEventListener\('keydown',keydown\)/);
  assert.match(source,/root\.removeEventListener\('keydown',keydown\)/);
  assert.match(source,/!isCoachContext\(context\)/);
  assert.match(source,/event\?\.key!==\'Enter\'/);
  assert.match(source,/event\?\.repeat/);
  assert.match(source,/event\?\.isComposing/);
  assert.match(source,/data-session-enter-complete/);
  assert.match(source,/data-session-action="complete-set"/);
  assert.match(source,/button\.click\?\.\(\)/);
});

test('Live Workout V3 hace del descanso la superficie dominante sin perder corrección ni contexto',()=>{
  const s=session();
  const x=createExecution({session:s,clientId:s.clientId});
  startExecution(x);
  recordSet(x,s,{reps:10,load:'20 kg',rpe:7,rir:3});
  x.restUntil=new Date(Date.now()+75000).toISOString();

  const html=renderGuidedExecution({
    execution:x,
    session:s,
    catalog,
    role:'client',
  });

  assert.match(html,/data-session-live-state="rest"/);
  assert.match(html,/m26-session-rest-focus-v3/);
  assert.match(html,/Tu serie ya está guardada/);
  assert.match(html,/m26-session-live-workbench is-rest/);
  assert.match(html,/m26-session-rest-countdown/);
  assert.match(html,/data-session-action="rest-minus"/);
  assert.match(html,/data-session-action="rest-plus"/);
  assert.match(html,/data-session-action="next"/);
  assert.match(html,/data-session-action="correct-set"/);
  assert.match(html,/data-session-live-prescription/);
  assert.match(html,/m26-session-live-secondary-context/);
});

test('Live Workout V3 conserva memoria confirmada sin autocompletar la carga real',()=>{
  const s=session();
  const exerciseId=s.blocks[0].exerciseId;
  const x=createExecution({session:s,clientId:s.clientId});
  startExecution(x);

  const memory={
    clientId:s.clientId,
    exerciseId,
    exposureCount:2,
    latest:{
      completedAt:'2026-09-10T10:00:00Z',
      lastLoad:{raw:'24 kg',value:24,unit:'kg',comparableKey:'kg'},
      sets:[{load:{raw:'24 kg'},reps:10,rpe:7,rir:3}],
      averageRpe:7,
      averageRir:3,
    },
    comparison:{lastLoad:null},
  };

  const html=renderGuidedExecution({
    execution:x,
    session:s,
    catalog,
    role:'client',
    exerciseMemoryFor:(id)=>id===exerciseId?memory:null,
  });

  assert.match(html,/Memoria de rendimiento/);
  assert.match(html,/24 kg/);
  assert.match(html,/Historial, datos y ajustes/);
  assert.match(html,/data-set-field="load">/);
  assert.doesNotMatch(html,/data-set-field="load"[^>]*value="24 kg"/);
});

test('Live Workout V3 mantiene corrección y omisión de serie',()=>{
  const s=session();
  const x=createExecution({session:s,clientId:s.clientId});
  startExecution(x);

  let html=renderGuidedExecution({execution:x,session:s,catalog,role:'client'});
  assert.match(html,/data-session-action="skip-set"/);

  recordSet(x,s,{reps:10,rpe:7});
  x.restUntil=new Date(Date.now()+75000).toISOString();
  html=renderGuidedExecution({execution:x,session:s,catalog,role:'client'});
  assert.match(html,/data-session-action="correct-set"/);
  assert.match(html,/Guardar corrección/);
});

test('Live Workout V3 añade geometría responsive sin ocultar capacidades',()=>{
  const css=fs.readFileSync(
    new URL('../src/m26/design/premium-ux.css',import.meta.url),
    'utf8'
  );
  const start=css.indexOf('LIVE_WORKOUT_FOCUS_V3_BEGIN');
  assert.ok(start>=0);
  const end=css.indexOf('LIVE_WORKOUT_FOCUS_V3_END',start);
  assert.ok(end>start,'explicit V3 section boundary');
  const added=css.slice(start,end);

  for(const selector of [
    '.m26-session-live-v3',
    '.m26-session-live-quick-actions',
    '.m26-session-live-entry-v3',
    '.m26-session-rest-focus-v3',
    '.m26-session-live-secondary-context',
    '.m26-session-coach-set-fields',
    '.m26-session-coach-work-fields',
    '.m26-session-coach-effort-fields',
  ]) assert.ok(added.includes(selector),selector);

  assert.match(added,/grid-template-areas:[\s\S]*?"work load"[\s\S]*?"effort effort"/);
  assert.match(added,/@media \(max-width:900px\)/);
  assert.match(added,/@media \(max-width:580px\)[\s\S]*?grid-template-areas:[\s\S]*?"work"[\s\S]*?"load"[\s\S]*?"effort"/);
  assert.match(added,/@media \(forced-colors:active\)/);
  assert.match(added,/@media \(prefers-reduced-motion:reduce\)/);
  assert.doesNotMatch(added,/display\s*:\s*none|visibility\s*:\s*hidden/iu);
  assert.doesNotMatch(added,/pointer-events\s*:\s*none/iu);
});

test('SIGNATURE U57 places the single real Client save/exit next to sticky Pause without touching Coach controls',()=>{
  const s=session();
  const active=createExecution({session:s,clientId:s.clientId});
  startExecution(active);
  const client=renderGuidedExecution({execution:active,session:s,catalog,role:'client'});
  const quick=client.indexOf('data-session-client-quick-controls');
  const save=client.indexOf('class="m26-session-live-quick-save m26-session-live-exit-action"');
  const workbench=client.indexOf('m26-session-live-workbench');
  assert.ok(quick>=0&&save>quick&&workbench>save,'save and exit must precede the long workbench');
  assert.equal((client.match(/data-session-action="exit-session"/g)||[]).length,1,'never double-register save/exit');
  assert.match(client,/data-session-action="pause"/);
  assert.doesNotMatch(client,/data-session-action="finish"/,'do not offer premature completion');
  const coach=renderGuidedExecution({execution:active,session:s,catalog,role:'coach'});
  assert.match(coach,/m26-session-live-quick-exit/,'coach keeps existing desktop affordance');
  assert.doesNotMatch(coach,/m26-session-live-quick-save/,'no duplicate Coach command');
  const css=fs.readFileSync(new URL('../src/m26/design/premium-ux.css',import.meta.url),'utf8');
  const start=css.indexOf('SIGNATURE U57 · Cliente guided execution');
  const end=css.indexOf('SIGNATURE_U57_GUIDED_EXECUTION_END',start);
  assert.ok(start>=0&&end>start,'explicit U57 section boundary');
  const block=css.slice(start,end);
  assert.match(block,/position:sticky/);
  assert.match(block,/max-width:900px/);
  assert.match(block,/min-height:48px/);
  assert.match(block,/forced-colors:active/);
  assert.doesNotMatch(block,/display\s*:\s*none|visibility\s*:\s*hidden|pointer-events\s*:\s*none/i);
});

test('SIGNATURE current set journey is occurrence-scoped, bounded and separates omissions',()=>{
  const step={blockId:'b2',exerciseId:'e',setNumber:2,totalSets:3};
  const execution={queue:[{blockId:'b1',exerciseId:'e',sets:3},{blockId:'b2',exerciseId:'e',sets:3}],results:{'e:1':{reps:8},'b2:e:2':{reps:9}},skippedSets:{'b2:e:3':{reason:'omitted'}}};
  const journey=currentExerciseSetJourney(execution,step);
  assert.deepEqual(journey.entries.map(x=>x.state),['pending','recorded','skipped']);
  assert.equal(journey.recorded,1);assert.equal(journey.skipped,1);
  assert.equal(journey.entries[1].current,true);
  const long=currentExerciseSetJourney({}, {exerciseId:'e',setNumber:98,totalSets:100});
  assert.equal(long.entries.length,12);assert.equal(long.entries.at(-1).number,100);
  assert.equal(currentExerciseSetJourney({}, {exerciseId:'e',setNumber:1,totalSets:101}),null);
});
test('SIGNATURE recorded series never claims confirmed save while sync is pending',()=>{
  const s=session();const x=createExecution({session:s,clientId:s.clientId});startExecution(x);
  recordSet(x,s,{reps:10,rpe:7});x.restUntil=new Date(Date.now()+75000).toISOString();
  x.syncStatus='pending';x.pendingOperationIds=['op'];
  const html=renderGuidedExecution({execution:x,session:s,catalog,role:'client'});
  assert.match(html,/Serie registrada en este dispositivo/u);
  assert.doesNotMatch(html,/Tu serie ya está guardada/u);
  assert.match(html,/data-session-set-journey/u);
  assert.match(html,/data-set-journey-state="recorded" aria-current="step"/u);
  assert.match(html,/data-session-rest-expired role="status" hidden/u);
});

test('SIGNATURE journey does not mention omissions when all existing work is recorded',()=>{
  const s=session();const x=createExecution({session:s,clientId:s.clientId});startExecution(x);
  recordSet(x,s,{reps:10,rpe:7});
  const html=renderGuidedExecution({execution:x,session:s,catalog,role:'client'});
  const journey=html.slice(html.indexOf('data-session-set-journey'),html.indexOf('data-session-next-queue-cue'));
  assert.match(journey,/1 \/ 2/);
  assert.doesNotMatch(journey,/omitida/iu);
});
