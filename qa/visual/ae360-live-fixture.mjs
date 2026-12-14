// Offline synthetic fixtures for the existing real guided-session renderer and shell.
import {createProductionState} from '../../src/m26/production-state.js';
import {createShellViewModel} from '../../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../../src/m26/shell/shell-render.js';
import {resolveAdaptiveLayout} from '../../src/m26/shell/shell-controller.js';
import {createExecution,startExecution,recordSet,advanceExecution,skipExecutionSet,retreatExecution} from '../../src/m26/workflows/session-execution.js';
import {renderGuidedExecution} from '../../src/m26/workflows/session-ui.js';
const [role='client',sport='strength',phase='active']=process.argv.slice(2);
const data={
 strength:{exercise:{id:'strength',name_es:'Sentadilla con control de tronco',measurementProfile:'strength',cues:['Mantén una postura estable.']},prescription:{reps:'8–12',plannedLoad:'22,5 kg por mancuerna',tempo:'3-1-1',targetRpe:7,targetRir:2,restSeconds:75},observation:{reps:10,load:'22,5 kg',rpe:7,rir:2}},
 interval:{exercise:{id:'interval',name_es:'Intervalos de carrera',measurementProfile:'intervals',cues:['Mantén el ritmo pautado.']},prescription:{plannedDurationMinutes:35,intervalRepetitions:8,intervalWorkSeconds:60,intervalRecoverySeconds:90,intervalDistanceM:400,plannedWarmupMinutes:10,plannedCooldownMinutes:5,targetRpe:7,restSeconds:60},observation:{intervalsCompleted:8,seconds:1800,rpe:7}},
 bike:{exercise:{id:'bike',name_es:'Ciclismo en ruta',measurementProfile:'endurance',cues:[]},prescription:{plannedDurationMinutes:60,plannedDistanceKm:25,plannedCadenceRpm:85,plannedPowerWatts:180,plannedElevationM:200,targetRpe:6,restSeconds:0},observation:{distanceKm:25,seconds:3600,rpe:6}},
 swim:{exercise:{id:'swim',name_es:'Natación en piscina',measurementProfile:'endurance',cues:[]},prescription:{plannedDistanceM:400,poolLengthM:25,plannedPacePer100M:'02:00',targetRpe:6,restSeconds:0},observation:{distanceM:400,seconds:480,rpe:6}},
 carry:{exercise:{id:'carry',name_es:'Farmer carry',measurementProfile:'carry',cues:[]},prescription:{plannedDistanceM:25,plannedLoad:'20 kg',targetRpe:6,restSeconds:60},observation:{distanceM:25,seconds:30,load:'20 kg',rpe:6}},
};
if(!['client','coach'].includes(role)||!data[sport]||!['active','rest','expired','ready','omitted'].includes(phase))throw Error('invalid fixture');
const clientId='57339e70-7a99-48d6-820f-7d4a51f89d9d';
const {exercise,prescription,observation}=data[sport];
const sets=sport==='strength'?12:2;
const session={id:'session-test',clientId,title:'Entrenamiento de prueba',durationMinutes:60,status:'published',blocks:[{type:'exercise',id:'block-test',exerciseId:exercise.id,measurementProfile:exercise.measurementProfile,sets,...prescription}]};
const execution=createExecution({session,clientId});
const catalog={get:id=>id===exercise.id?exercise:null,search:()=>[exercise]};
if(phase!=='ready'){
 startExecution(execution);
 if(sport==='strength')for(let i=0;i<8;i++){recordSet(execution,session,observation);advanceExecution(execution);}
 if(phase==='omitted'){skipExecutionSet(execution,session,{reason:'Descanso acordado con el entrenador'});retreatExecution(execution);}
 if(phase==='rest'||phase==='expired'){
  recordSet(execution,session,observation);
  execution.restUntil=new Date(Date.now()+(phase==='rest'?60000:-60000)).toISOString();
 }
}
const baseline=createProductionState();
const state=createProductionState({hydration:{status:'ready',error:null,confirmedAt:'2026-12-12T12:00:00Z',serverTime:'2026-12-12T12:00:00Z'},identity:{id:'11111111-1111-4111-8111-111111111111',role,name:'Usuario de prueba',email:'signature.qa@example.test',authorizedRoles:[role],...(role==='client'?{clientId}:{})},selectedClientId:clientId,activeArea:'sesion',environment:'QA',canary:{active:true,scope:'allowlist',version:'AE360-LOCAL'},collections:{...baseline.collections,clients:[{id:clientId,name:'Cliente de prueba',modalidad:'Híbrido'}],sessions:[session]}});
const vm=createShellViewModel(state);
if(vm.mode!=='authenticated'||vm.activeArea!=='sesion')throw Error('fixture guard rejected session: '+vm.activeArea);
const html=renderGuidedExecution({execution,session,catalog,role});
const widths=[320,360,390,430,768,820,1024,1440,1920];
process.stdout.write(JSON.stringify({shell:renderM26Shell(vm,html),role,sport,phase,execution,session,exercise,layout:Object.fromEntries(widths.map(width=>[width,resolveAdaptiveLayout({width,coarsePointer:width<1180,touchPoints:width<1180?1:0})]))}));
