import test from 'node:test';
import assert from 'node:assert/strict';
import {metricPrescriptionSummary} from '../src/m26/exercises/measurement-profiles.js';
import {createExecution,startExecution,recordSet} from '../src/m26/workflows/session-execution.js';
import {renderGuidedExecution,nextSessionTargetSummary} from '../src/m26/workflows/session-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const sports={interval:{id:'i',name_es:'Intervalos de carrera',measurementProfile:'intervals'},carry:{id:'c',name_es:'Farmer carry',measurementProfile:'carry'},strength:{id:'s',name_es:'Sentadilla',measurementProfile:'strength'},bike:{id:'b',name_es:'Ciclismo en ruta',measurementProfile:'endurance'}};
const catalog={get:id=>Object.values(sports).find(e=>e.id===id),search:()=>Object.values(sports)};
const interval={measurementProfile:'intervals',intervalRepetitions:8,intervalDistanceM:400,intervalWorkSeconds:60,intervalRecoverySeconds:0,plannedDurationMinutes:35,plannedWarmupMinutes:10,plannedCooldownMinutes:5,targetRpe:7,targetRir:3,restSeconds:0};
function fixture(exercise,prescription,sets=2){const session={id:'session',clientId:'client',title:'Sesión de prueba',durationMinutes:45,status:'published',blocks:[{type:'exercise',id:'block',exerciseId:exercise.id,sets,...prescription}]};const execution=createExecution({session,clientId:'client'});startExecution(execution);return {session,execution,catalog};}
const focus=html=>html.match(/<section\s+class="m26-session-set-focus[\s\S]*?<\/section>/u)?.[0]||'';
const quickTarget=html=>focus(html).match(/data-session-focus-target>\s*<span>Objetivo<\/span>\s*<strong>(.*?)<\/strong>/u)?.[1];
test('AE360 interval timing survives all live targets, including deliberate zero recovery',()=>{
 const f=fixture(sports.interval,interval);const snapshot=structuredClone(f.execution);
 for(const role of ['client','coach']){
  const html=renderGuidedExecution({...f,role});const target=quickTarget(html);assert.ok(target);
  for(const value of ['8 intervalos','400 m/repetición','60 s trabajo/intervalo','0 s recuperación/intervalo','RPE 7'])assert.ok(target.includes(value),value);
  assert.doesNotMatch(target,/RIR|carga/i);assert.match(html,/data-session-live-prescription[\s\S]*60 s trabajo\/intervalo/);assert.match(html,/data-session-action="complete-set"/);
  assert.equal(target,nextSessionTargetSummary(f.execution.queue[0].prescription,sports.interval));
 }
 assert.deepEqual(f.execution,snapshot);
});
test('AE360 blank invalid and incompatible timing must not become goals',()=>{
 for(const bad of [null,undefined,'',false,-1,90000,'invalid'])assert.doesNotMatch(metricPrescriptionSummary({...interval,intervalWorkSeconds:bad,intervalRecoverySeconds:bad},sports.interval),/trabajo\/intervalo|recuperación\/intervalo/);
 assert.doesNotMatch(metricPrescriptionSummary({...interval},sports.bike),/trabajo\/intervalo|recuperación\/intervalo/);
 assert.doesNotMatch(metricPrescriptionSummary({...interval,intervalWorkSeconds:0},sports.interval),/trabajo\/intervalo/);
});
test('AE360 cycling and strength quick goals match the discipline and never invent an effort target',()=>{
 const cycle=fixture(sports.bike,{measurementProfile:'endurance',plannedDistanceKm:25,plannedCadenceRpm:85,plannedPowerWatts:180,plannedElevationM:200,targetRpe:6,plannedLoad:'25 kg',targetRir:0});
 const target=quickTarget(renderGuidedExecution({...cycle,role:'coach'}));assert.match(target,/85 rpm/);assert.match(target,/180 W/);assert.match(target,/200 m desnivel positivo/);assert.match(target,/RPE 6/);assert.doesNotMatch(target,/RIR|25 kg/);
 const strength=fixture(sports.strength,{reps:'10',plannedLoad:'20 kg',tempo:'3-1-1',targetRpe:7,targetRir:3,restSeconds:60});
 // Legacy hydrated data, not a valid new prescription. The runtime guard remains intact.
 Object.assign(strength.execution.queue[0].prescription,{targetRpe:14,targetRir:11});
 const html=renderGuidedExecution({...strength,role:'coach'});assert.match(quickTarget(html),/ritmo 3-1-1/);assert.doesNotMatch(quickTarget(html),/RPE|RIR/);for(const value of [6,7,8])assert.match(html,new RegExp('data-rpe-value="'+value+'"'));
 assert.match(nextSessionTargetSummary({reps:'10',targetRir:0},sports.strength),/RIR 0/);
 const carry=fixture(sports.carry,{measurementProfile:'carry',plannedDistanceM:25,plannedLoad:'15 kg',targetRpe:6});assert.match(quickTarget(renderGuidedExecution({...carry,role:'client'})),/25 m · carga 15 kg · RPE 6/);
});
test('AE360 quick reference stays recorded after recovery expires, no false completed state',()=>{
 const f=fixture(sports.strength,{reps:'10',restSeconds:60});recordSet(f.execution,f.session,{reps:10,rpe:7});
 for(const offset of [-60000,60000]){f.execution.restUntil=new Date(Date.now()+offset).toISOString();f.execution.syncStatus='pending';const html=renderGuidedExecution({...f,role:'client'});assert.match(focus(html),/<span>Registrada<\/span>/);assert.match(html,/Serie registrada en este dispositivo/);assert.doesNotMatch(focus(html),/<span>Serie actual<\/span>/);}
});
test('AE360 localized numeric timing retains the same quantities and units',()=>{
 const value=metricPrescriptionSummary(interval,sports.interval);
 for(const [language,work,recovery] of [['en','60 s work/interval','0 s recovery/interval'],['fr','60 s travail/intervalle','0 s récupération/intervalle'],['pt','60 s trabalho/intervalo','0 s recuperação/intervalo']]){const t=iberfitSurfaceTranslate(value,{language});assert.ok(t.includes(work),t);assert.ok(t.includes(recovery),t);assert.doesNotMatch(t,/s trabajo\/intervalo|s recuperación\/intervalo/);}
});

test('AE360 live workspace supplies a named region without nesting a second main landmark',()=>{
 const f=fixture(sports.strength,{reps:'10',restSeconds:60});
 for(const role of ['client','coach']){const html=renderGuidedExecution({...f,role});assert.doesNotMatch(html,/<main\b|<\/main>/u);assert.match(html,/<section class="m26-session-live-primary" aria-label="Registro de la serie actual"/u);}
});
