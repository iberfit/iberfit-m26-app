// Real shell and builder renderer, isolated synthetic draft; no writes or live authentication.
import {createProductionState} from '../../src/m26/production-state.js';
import {createShellViewModel} from '../../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../../src/m26/shell/shell-render.js';
import {resolveAdaptiveLayout} from '../../src/m26/shell/shell-controller.js';
import {renderSessionBuilder} from '../../src/m26/workflows/session-ui.js';
const [scenario='mixed']=process.argv.slice(2);
if(!['empty','mixed','invalid'].includes(scenario))throw Error('invalid fixture');
const role='coach',clientId='57339e70-7a99-48d6-820f-7d4a51f89d9d';
const records=[{id:'squat',name_es:'Sentadilla goblet con mancuerna y control de tronco',pattern:'sentadilla',measurementProfile:'strength'},{id:'row',name_es:'Remo unilateral con apoyo y control escapular',pattern:'tirón',measurementProfile:'strength'},{id:'plank',name_es:'Plancha lateral con apoyo de antebrazo',pattern:'core',measurementProfile:'strength'},{id:'ride',name_es:'Ciclismo en ruta con objetivo de potencia',pattern:'cardio',measurementProfile:'endurance'}];
const catalog={get:id=>records.find(x=>x.id===id),has:id=>records.some(x=>x.id===id),search:()=>records,facets:{patterns:[],equipment:[],difficulty:[],intent:[]}};
const p={reps:'8',restSeconds:60,targetRpe:7,targetRir:2};
const draft={id:'fixture-builder',clientId,title:'Fuerza y resistencia · preparación individual',durationMinutes:scenario==='invalid'?3:60,deliveryModality:'guiada_en_app',status:'draft',blocks:scenario==='empty'?[]:[{id:'one',type:'exercise',exerciseId:'squat',sets:3,...p},{id:'two',type:'biserie',exerciseIds:['row','plank'],rounds:4,prescriptions:{row:{...p},plank:{...p}}},{id:'three',type:'exercise',exerciseId:'ride',sets:2,measurementProfile:'endurance',plannedDistanceKm:25,plannedDurationMinutes:50,...p}]};
const baseline=createProductionState();
const state=createProductionState({hydration:{status:'ready',error:null,confirmedAt:'2026-12-12T12:00:00Z',serverTime:'2026-12-12T12:00:00Z'},identity:{id:'11111111-1111-4111-8111-111111111111',role,name:'Usuario de prueba',email:'signature.qa@example.test',authorizedRoles:[role]},selectedClientId:clientId,activeArea:'sesion',environment:'QA',canary:{active:true,scope:'allowlist',version:'AE360-LOCAL'},collections:{...baseline.collections,clients:[{id:clientId,name:'Cliente de prueba',modalidad:'Híbrido',trainingServiceStatus:'active'}]}});
const vm=createShellViewModel(state);if(vm.mode!=='authenticated'||vm.activeArea!=='sesion')throw Error('route guard');
const widths=[320,360,390,430,768,820,1024,1440,1920];
const templates=[{id:'template-fixture',name:'Fuerza base A',version:1,blockCount:3}];
process.stdout.write(JSON.stringify({shell:renderM26Shell(vm,renderSessionBuilder({draft,catalog,role,templates})),layout:Object.fromEntries(widths.map(width=>[width,resolveAdaptiveLayout({width,coarsePointer:width<1180,touchPoints:width<1180?1:0})]))}));
