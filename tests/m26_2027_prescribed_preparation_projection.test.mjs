import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {createSessionDraft,addCatalogExercise,addTrainingGroup,acceptSessionPreview,buildPublishSessionCommand} from '../src/m26/workflows/session-builder.js';
import {createExecution,startExecution,recordSet,advanceExecution,substituteExercise} from '../src/m26/workflows/session-execution.js';
import {renderGuidedExecution,renderReadyWorkoutRoadmap,renderSessionBuilder} from '../src/m26/workflows/session-ui.js';
import {prepareStrengthNote,renderStrengthPreparation} from '../src/m26/workflows/strength-load-ui.js';
import {readPrescribedPreparation} from '../src/m26/workflows/strength-preparation.js';
import {buildSessionPdfModel,renderSessionPdf} from '../src/m26/workflows/session-pdf-document.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const catalog=createExerciseCatalog([{id:'squat',name_es:'Sentadilla',equipment:'barra',pattern:'sentadilla',measurementProfile:'strength'},{id:'press',name_es:'Press',equipment:'barra',measurementProfile:'strength'}]);
const rows=[{reps:'10',load:'barra vacía'},{reps:'6',load:'30 kg'}];
const note='Control técnico.\nSeries de aproximación: 10 × barra vacía; 6 × 30 kg.';
const profile={kind:'strength'};
function fixture(){const session=createSessionDraft({clientId:'c1'});addCatalogExercise(session,'squat',catalog,{sets:3,reps:'10',plannedLoad:'40 kg',plannedWarmupMinutes:'5',prescriptionNotes:note,restSeconds:0});return {session,catalog,execution:createExecution({session,clientId:'c1'})};}
const count=(s,v)=>s.split(v).length-1;
test('canonical authoring and projection round-trip without adding prescription fields',()=>{
 const f=fixture();const b=f.session.blocks[0];b.prescriptionNotes='Control técnico.';
 const result=prepareStrengthNote({draft:f.session,catalog,blockId:b.id,exerciseId:'squat',rows,existingNotes:b.prescriptionNotes});assert.equal(result.ok,true);assert.equal(result.value,note);
 b.prescriptionNotes=result.value;const before=JSON.stringify(b);const parsed=readPrescribedPreparation(b,profile);assert.deepEqual(parsed.rows,rows);assert.equal(parsed.prefix,'Control técnico.');assert.equal(JSON.stringify(b),before);
 acceptSessionPreview(f.session,catalog);const command=buildPublishSessionCommand(f.session,catalog);assert.ok(JSON.stringify(command).includes('10 × barra vacía; 6 × 30 kg.'));assert.equal(b.sets,3);assert.equal(b.preparation,undefined);
});
test('ready and live roles display distinct prescribed warm-up rows and retain effective-set count',()=>{
 for(const role of ['coach','client']){const f=fixture();const before=JSON.stringify(f.execution);const ready=renderReadyWorkoutRoadmap({...f,role});assert.match(ready,/data-ready-prescribed-preparation/);assert.match(ready,/10 × barra vacía · 6 × 30 kg/);assert.match(ready,/3 series/);assert.equal(JSON.stringify(f.execution),before);
 startExecution(f.execution);const active=JSON.stringify(f.execution);const html=renderGuidedExecution({...f,role});assert.match(html,/data-preparation-prescribed/);assert.match(html,/<li><span>10 × barra vacía<\/span><\/li><li><span>6 × 30 kg/);assert.equal(count(html,'Control técnico.'),1);assert.equal(count(html,'6 × 30 kg'),1);assert.match(html,/Preparación prevista, no trabajo efectivo/);assert.ok(html.indexOf('data-preparation-prescribed')<html.indexOf('data-session-action="complete-set"'));assert.equal(JSON.stringify(f.execution),active);
 recordSet(f.execution,f.session,{reps:10,load:'40 kg',rpe:7});advanceExecution(f.execution);assert.doesNotMatch(renderGuidedExecution({...f,role}),/data-preparation-prescribed/);assert.equal(Object.keys(f.execution.results).length,1);assert.equal(f.execution.queue[0].sets,3);}
});
test('reviewed coach draft and PDF split canonical preparation from instructions and work',()=>{
 const f=fixture();acceptSessionPreview(f.session,catalog);const before=JSON.stringify(f.session);const html=renderSessionBuilder({draft:f.session,catalog,role:'coach'});assert.match(html,/data-preparation-prescribed/);assert.match(html,/6 × 30 kg/);assert.equal(count(html,'Control técnico.'),1);
 const model=buildSessionPdfModel(f.session,catalog);const ex=model.blocks[0].exercises[0];assert.deepEqual(ex.preparation,['10 × barra vacía','6 × 30 kg']);assert.deepEqual(ex.guidance,['Indicaciones: Control técnico.']);assert.equal(ex.quantity,'3 series');assert.ok(ex.fields.includes('Carga prevista: 40 kg'));
 const pdf=Buffer.from(renderSessionPdf(model)).toString('ascii');const hex=s=>Buffer.from(s,'latin1').toString('hex').toUpperCase();assert.ok(pdf.includes(hex('Series de aproximación · no son trabajo efectivo')));assert.ok(pdf.includes(hex('1. 10 × barra vacía')));assert.ok(pdf.indexOf(hex('Trabajo principal'))>pdf.indexOf(hex('2. 6 × 30 kg')));assert.equal(JSON.stringify(f.session),before);
});
test('the dated shared renderer consumes only valid planned warm-up data',()=>{
 const step={setNumber:1,prescription:{plannedWarmupMinutes:'5',prescriptionNotes:note}};assert.match(renderStrengthPreparation(step,profile),/data-preparation-prescribed/);assert.equal(renderStrengthPreparation({...step,substitutedFromExerciseId:'other'},profile),'');assert.equal(renderStrengthPreparation(step,profile,{originalExercise:false}),'');assert.equal(renderStrengthPreparation({...step,setNumber:2},profile),'');
 const f=fixture();substituteExercise(f.execution,f.session,{fromExerciseId:'squat',toExerciseId:'press',catalog,reason:'Cambio'});assert.doesNotMatch(renderReadyWorkoutRoadmap(f),/data-ready-prescribed-preparation/);
});
test('legacy, ambiguous, invalid-duration and non-strength notes remain unstructured',()=>{
 for(const notes of ['Indicaciones libres','Series de aproximación: 0 × barra.',note+'\nOtra instrucción',note+'\nSeries de aproximación: 2 × 3 kg.',note.replace('30 kg','<img>')]){
  const p={plannedWarmupMinutes:'5',prescriptionNotes:notes};assert.equal(readPrescribedPreparation(p,profile),null);const html=renderStrengthPreparation({setNumber:1,prescription:p},profile);assert.doesNotMatch(html,/data-preparation-prescribed|<img>/);assert.match(html,/Indicaciones del entrenador/);
 }
 for(const duration of [0,'',241])assert.equal(readPrescribedPreparation({plannedWarmupMinutes:duration,prescriptionNotes:note},profile),null);
 assert.equal(readPrescribedPreparation({plannedWarmupMinutes:5,prescriptionNotes:note},{kind:'endurance'}),null);
});
test('all four authored labels parse consistently, exact load text preserved and UI copy translated',()=>{
 for(const lang of ['es','en','fr','pt']){
 const label=iberfitSurfaceTranslate('Series de aproximación',{language:lang});const p={plannedWarmupMinutes:5,prescriptionNotes:`${label}: 6 × 12,5 kg & barra.`};const r=readPrescribedPreparation(p,profile);assert.equal(r.rows[0].load,'12,5 kg & barra');const html=renderStrengthPreparation({setNumber:1,prescription:p},profile);assert.match(html,/12,5 kg &amp; barra/);
 const copy='Preparación prevista, no trabajo efectivo.';assert.equal(iberfitSurfaceTranslate(copy,{language:lang})===copy,lang==='es');
 }
});
test('group preparation stays with its exercise on ready roadmap, live and PDF',()=>{
 const session=createSessionDraft({clientId:'c1'});addTrainingGroup(session,'biserie');addCatalogExercise(session,'squat',catalog,{reps:'10',plannedWarmupMinutes:5,prescriptionNotes:note});addCatalogExercise(session,'press',catalog,{reps:'8',plannedWarmupMinutes:4,prescriptionNotes:'Series de aproximación: 5 × 15 kg.'});const execution=createExecution({session,clientId:'c1'});const f={session,execution,catalog};const ready=renderReadyWorkoutRoadmap(f);assert.equal(count(ready,'data-ready-prescribed-preparation'),2);startExecution(execution);const html=renderGuidedExecution(f);const prep=html.match(/<section class="m26-session-strength-preparation"[^>]*>[\s\S]*?<\/section>/)?.[0];assert.match(prep,/6 × 30 kg/);assert.doesNotMatch(prep,/15 kg/);
 acceptSessionPreview(session,catalog);const model=buildSessionPdfModel(session,catalog);assert.deepEqual(model.blocks[0].exercises.map(x=>x.preparation),[['10 × barra vacía','6 × 30 kg'],['5 × 15 kg']]);
});
test('new shared parser is precached and used by both visual and PDF paths',()=>{
 const sw=readFileSync(new URL('../public/m26/sw.js',import.meta.url),'utf8');assert.match(sw,/\/src\/m26\/workflows\/strength-preparation\.js/);
});
