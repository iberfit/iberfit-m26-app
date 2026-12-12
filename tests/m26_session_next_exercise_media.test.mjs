import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise} from '../src/m26/workflows/session-builder.js';
import {createExecution,startExecution,recordSet} from '../src/m26/workflows/session-execution.js';
import {renderGuidedExecution,nextSessionTargetSummary} from '../src/m26/workflows/session-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';

const data=JSON.parse(
  fs.readFileSync(
    new URL('../baseline_m25_2/exercise-catalog-m25.json',import.meta.url),
  ),
);
const catalog=createExerciseCatalog(data);

function makeSession({firstSets=1}={}){
  const [first,second]=catalog.list();
  const draft=createSessionDraft({clientId:'c1'});
  addCatalogExercise(draft,first.id,catalog,{sets:firstSets,reps:'10'});
  addCatalogExercise(draft,second.id,catalog,{sets:1,reps:'8'});
  return {draft,first,second};
}

function mediaManifest(...exercises){
  return {
    schemaVersion:1,
    source:{provider:'IBERFIT'},
    items:exercises.map((exercise)=>({
      exercise_id:exercise.id,
      name_es:exercise.name_es,
      review_status:'approved',
      published:true,
      coach_visible:true,
      client_visible:true,
      image_mode:'main',
      image_paths:[
        `/public/iberfit/exercises/images/${exercise.id}/main.webp`,
      ],
    })),
  };
}

function targetText(prescription={}){
  return [
    prescription.reps||null,
    prescription.tempo?`ritmo ${prescription.tempo}`:null,
    Number.isFinite(Number(prescription.targetRpe))?`RPE ${prescription.targetRpe}`:null,
    Number.isFinite(Number(prescription.targetRir))?`RIR ${prescription.targetRir}`:null,
  ].filter(Boolean).join(' · ')||'Según indicación';
}

function renderRest({firstSets=1,withNextMedia=true,role='client'}={}){
  const {draft,first,second}=makeSession({firstSets});
  const execution=createExecution({session:draft,clientId:'c1'});
  startExecution(execution);
  recordSet(execution,draft,{reps:10,rpe:7});
  execution.restUntil=new Date(Date.now()+60_000).toISOString();
  const mediaMap=withNextMedia
    ?mediaManifest(first,second)
    :mediaManifest(first);
  const html=renderGuidedExecution({
    execution,
    session:draft,
    catalog,
    mediaMap,
    role,
  });
  return {html,first,second,execution};
}

test('Session Live previews the next different exercise and its target during active rest',()=>{
  const {html,first,second,execution}=renderRest();
  assert.match(html,/data-session-live-state="rest"/);
  assert.match(html,/data-session-next-step-preparation/);
  assert.match(html,/data-session-next-exercise-preparation/);
  assert.match(html,/data-session-next-exercise-media/);
  assert.ok(html.includes(`data-exercise-media="${first.id}"`));
  assert.ok(html.includes(`data-exercise-media="${second.id}"`));
  assert.ok(html.includes(`<span>Próximo objetivo</span><strong>${targetText(execution.queue[1].prescription)}</strong>`));

  const currentStart=html.indexOf(`data-exercise-media="${first.id}"`);
  const previewStart=html.indexOf('data-session-next-exercise-media');
  assert.ok(previewStart>=0&&currentStart>previewStart);
  const reference=html.indexOf('data-session-rest-current-reference');
  assert.ok(reference>previewStart&&currentStart>reference);
  const currentSlice=html.slice(currentStart);
  const previewSlice=html.slice(previewStart,reference);
  assert.match(currentSlice,/loading="eager" fetchpriority="high"/);
  assert.match(previewSlice,/loading="lazy" fetchpriority="low"/);
  assert.ok(previewSlice.includes(`alt="${second.name_es} · Referencia visual"`));
  assert.match(previewSlice,/aria-label="Vista previa del siguiente ejercicio"/);
  assert.match(html,/aria-label="Preparación del siguiente ejercicio"/);
});

test('Session Live prepares the next set of the same exercise during active rest',()=>{
  const {html,first,execution}=renderRest({firstSets:2});
  assert.match(html,/data-session-live-state="rest"/);
  assert.match(html,/data-session-next-preview/);
  assert.ok(html.includes(`Siguiente: <strong>${first.name_es}</strong>`));
  assert.match(html,/data-session-next-step-preparation/);
  assert.match(html,/data-session-next-set-preparation/);
  assert.doesNotMatch(html,/data-session-next-exercise-media/);
  assert.doesNotMatch(html,/data-session-next-exercise-preparation/);
  assert.ok(html.includes(`<span>Próxima serie</span><strong>${targetText(execution.queue[0].prescription)}</strong>`));
  assert.match(html,/aria-label="Preparación de la próxima serie"/);
});

test('Session Live preserves next target preparation when next exercise media is unavailable',()=>{
  const {html,second,execution}=renderRest({withNextMedia:false});
  assert.match(html,/data-session-next-preview/);
  assert.ok(html.includes(`Siguiente: <strong>${second.name_es}</strong>`));
  assert.match(html,/data-session-next-step-preparation/);
  assert.doesNotMatch(html,/data-session-next-exercise-media/);
  assert.match(html,/data-session-next-exercise-preparation/);
  assert.ok(html.includes(`<span>Próximo objetivo</span><strong>${targetText(execution.queue[1].prescription)}</strong>`));
});


test('Coach prioritizes the next exercise handoff while preserving the completed exercise reference',()=>{
  const {html,first,second,execution}=renderRest({role:'coach'});
  assert.match(html,/data-session-coach-next-exercise-handoff/);
  assert.match(html,/data-session-rest-current-reference/);
  assert.ok(html.includes(`<strong>${second.name_es}</strong>`));
  assert.ok(html.includes(`<span>Series</span><strong>${Number(execution.queue[1].sets)}</strong>`));
  assert.ok(html.includes(`<span>Próximo objetivo</span><strong>${targetText(execution.queue[1].prescription)}</strong>`));
  assert.ok(html.includes(`<span>Descanso</span><strong>${execution.queue[1].prescription.restSeconds} s</strong>`));

  const handoffStart=html.indexOf('data-session-coach-next-exercise-handoff');
  const currentReferenceStart=html.indexOf('data-session-rest-current-reference');
  assert.ok(handoffStart>=0&&currentReferenceStart>handoffStart);

  const handoffSlice=html.slice(handoffStart,currentReferenceStart);
  const currentReferenceSlice=html.slice(currentReferenceStart);
  assert.ok(handoffSlice.includes(`data-exercise-media="${second.id}"`));
  assert.ok(currentReferenceSlice.includes(`data-exercise-media="${first.id}"`));
  assert.match(currentReferenceSlice,/Ejercicio completado · ver referencia/);
});

test('Coach keeps the same-exercise next-set preparation unchanged',()=>{
  const {html,first,execution}=renderRest({firstSets:2,role:'coach'});
  assert.match(html,/data-session-next-set-preparation/);
  assert.doesNotMatch(html,/data-session-coach-next-exercise-handoff/);
  assert.doesNotMatch(html,/data-session-rest-current-reference/);
  assert.ok(html.includes(`Siguiente: <strong>${first.name_es}</strong>`));
  assert.ok(html.includes(`<span>Próxima serie</span><strong>${targetText(execution.queue[0].prescription)}</strong>`));
});

test('Coach exercise handoff labels are translated on supported surfaces',()=>{
  const cases=[
    ['Cambio de ejercicio','Exercise change','Changement d’exercice','Mudança de exercício'],
    ['Ejercicio completado · ver referencia','Completed exercise · view reference','Exercice terminé · voir la référence','Exercício concluído · ver referência'],
    ['Indicaciones','Guidance','Consignes','Indicações'],
    ['Alternativa prevista','Planned alternative','Alternative prévue','Alternativa prevista'],
  ];
  for(const [es,en,fr,pt] of cases){
    assert.equal(iberfitSurfaceTranslate(es,{language:'en'}),en);
    assert.equal(iberfitSurfaceTranslate(es,{language:'fr'}),fr);
    assert.equal(iberfitSurfaceTranslate(es,{language:'pt'}),pt);
  }
});

test('Coach exercise handoff CSS stays responsive, accessible and capability-safe',()=>{
  const css=fs.readFileSync(new URL('../src/m26/design/premium-ux.css',import.meta.url),'utf8');
  const start=css.indexOf('/* COACH_NEXT_EXERCISE_HANDOFF_V1_BEGIN */');
  const end=css.indexOf('/* COACH_NEXT_EXERCISE_HANDOFF_V1_END */',start);
  assert.ok(start>=0&&end>start);
  const added=css.slice(start,end);
  assert.match(added,/\.m26-session-next-exercise-handoff/);
  assert.match(added,/\.m26-session-rest-current-reference/);
  assert.match(added,/@media \(max-width:580px\)/);
  assert.match(added,/@media \(forced-colors:active\)/);
  assert.match(added,/touch-action:manipulation/);
  assert.doesNotMatch(added,/display\s*:\s*none|visibility\s*:\s*hidden/iu);
  assert.doesNotMatch(added,/pointer-events\s*:\s*none/iu);
});

test('Session Live does not preview next-step preparation outside active rest',()=>{
  const {draft,first,second}=makeSession();
  const execution=createExecution({session:draft,clientId:'c1'});
  startExecution(execution);
  recordSet(execution,draft,{reps:10,rpe:7});
  execution.restUntil=new Date(Date.now()-1_000).toISOString();
  const html=renderGuidedExecution({
    execution,
    session:draft,
    catalog,
    mediaMap:mediaManifest(first,second),
    role:'client',
  });
  assert.doesNotMatch(html,/data-session-next-step-preparation/);
  assert.doesNotMatch(html,/data-session-next-set-preparation/);
  assert.doesNotMatch(html,/data-session-next-exercise-media/);
  assert.doesNotMatch(html,/data-session-next-exercise-preparation/);
});

test('Session UI continues to use the shared exercise renderer for the rest preview',()=>{
  const source=fs.readFileSync(
    new URL('../src/m26/workflows/session-ui.js',import.meta.url),
    'utf8',
  );
  assert.match(source,/function nextSessionPreparation/);
  assert.match(source,/compact:true/);
  assert.doesNotMatch(source,/<img\b/);
});

test('SIGNATURE both exercise references offer enlargement through one lazy shared viewer',()=>{
  for(const role of ['client','coach']){
    const {html,first,second}=renderRest({role});
    assert.equal((html.match(/data-exercise-media-open aria-haspopup="dialog"/g)||[]).length,2);
    assert.doesNotMatch(html,/<dialog\b/u);
    const current=html.indexOf('data-exercise-media="'+first.id+'"');
    const upcoming=html.indexOf('data-exercise-media="'+second.id+'"');
    assert.ok(current>=0&&upcoming>=0);
    const currentEnd=html.indexOf('</figure>',current);
    const nextEnd=html.indexOf('</figure>',upcoming);
    assert.match(html.slice(current,currentEnd),/data-exercise-media-open/);
    const nextFigure=html.slice(upcoming,nextEnd);
    assert.match(nextFigure,/data-exercise-media-open/);
    assert.doesNotMatch(nextFigure,/<video\b|data-exercise-media-mode|data-exercise-choice-template/u);
    const unavailable=renderRest({role,withNextMedia:false}).html;
    assert.equal((unavailable.match(/data-exercise-media-open aria-haspopup="dialog"/g)||[]).length,1);
  }
  const viewer=fs.readFileSync(new URL('../src/m26/library/exercise-media-ui.js',import.meta.url),'utf8');
  assert.match(viewer,/if\(viewerState\.dialog\?\.isConnected\)return viewerState\.dialog;/u);
  assert.equal((viewer.match(/createElement\('dialog'\)/g)||[]).length,1);
});

test('UX02C next-step objective preserves discipline-specific prescription and does not invent effort',()=>{
  const running=nextSessionTargetSummary({plannedDistanceKm:5,plannedDurationMinutes:30,plannedPace:'06:00',targetRpe:6,targetRir:3},{name_es:'Carrera continua'});
  assert.match(running,/5 km/);assert.match(running,/30 min/);assert.match(running,/06:00 min\/km/);assert.match(running,/RPE 6/);assert.doesNotMatch(running,/RIR/);
  const swim=nextSessionTargetSummary({plannedDistanceM:400,plannedPacePer100M:'02:00',targetRpe:7},{name_es:'Natación'});
  assert.match(swim,/400 m/);assert.match(swim,/02:00 min\/100 m/);assert.doesNotMatch(swim,/min\/km/);
  const carry=nextSessionTargetSummary({plannedDistanceM:30,plannedLoad:'20 kg',targetRpe:5},{name_es:'Farmer carry'});
  assert.match(carry,/30 m/);assert.match(carry,/20 kg/);
  assert.equal(nextSessionTargetSummary({reps:'8',tempo:'controlado',targetRpe:7,targetRir:0},{name_es:'Sentadilla'}),'8 · ritmo controlado · RPE 7 · RIR 0');
  assert.doesNotMatch(nextSessionTargetSummary({plannedDistanceKm:2,targetRpe:null},{name_es:'Carrera continua'}),/RPE/);
});


test('UX06C visual refinement: Client active movement is large, non-cropped and before the recording workspace',()=>{
 const {draft,first,second}=makeSession();
 const execution=createExecution({session:draft,clientId:'c1'});
 startExecution(execution);
 const html=renderGuidedExecution({execution,session:draft,catalog,mediaMap:mediaManifest(first,second),role:'client'});
 const motion=html.indexOf('data-session-client-motion'),main=html.indexOf('aria-label="Registro de la serie actual"');
 assert.ok(motion>=0&&main>motion);
 assert.equal((html.match(/data-exercise-media-open aria-haspopup="dialog"/g)||[]).length,1);
 assert.doesNotMatch(html,/data-session-next-exercise-media/);
 const css=fs.readFileSync(new URL('../src/m26/design/role-surfaces.css',import.meta.url),'utf8');
 assert.match(css,/max-block-size:clamp\(13rem,42svh,20rem\)/u);
 assert.match(css,/max-block-size:32rem;object-fit:contain/u);
 assert.match(css,/@media\(max-height:500px\) and \(orientation:landscape\)/u);
});
test('UX06C visual refinement: rest with no media keeps the next target and does not create empty reference',()=>{
 const {draft}=makeSession();
 const execution=createExecution({session:draft,clientId:'c1'});
 startExecution(execution);
 recordSet(execution,draft,{reps:10,rpe:7});
 execution.restUntil=new Date(Date.now()+60_000).toISOString();
 const html=renderGuidedExecution({execution,session:draft,catalog,mediaMap:null,role:'client'});
 assert.match(html,/data-session-next-exercise-preparation/u);
 assert.doesNotMatch(html,/data-session-rest-current-reference|data-session-next-exercise-media/u);
});
