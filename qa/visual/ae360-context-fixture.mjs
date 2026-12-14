// Real preparation projection and shell; synthetic owner-scoped local records only.
import {createProductionState} from '../../src/m26/production-state.js';
import {createShellViewModel} from '../../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../../src/m26/shell/shell-render.js';
import {createRouteViewModel} from '../../src/m26/modules/route-view-model.js';
import {renderRouteView} from '../../src/m26/modules/route-render.js';
import {resolveAdaptiveLayout} from '../../src/m26/shell/shell-controller.js';
const scenario=process.argv[2]||'recent';if(!['recent','historical','missing'].includes(scenario))throw Error('fixture');
const now='2026-12-13T12:00:00Z',role='coach',owner='57339e70-7a99-48d6-820f-7d4a51f89d9d',actor='11111111-1111-4111-8111-111111111111';
const baseline=createProductionState();
const checkins=scenario==='missing'?[]:[0,1,2,3].map((i)=>({id:`check-${i}`,clientId:owner,recordedAt:`2026-12-${String((scenario==='recent'?13:9)-i).padStart(2,'0')}T09:00:00Z`,energy:i<2?2:7,sleep:i<2?2:8,stress:i<2?8:3,fatigue:i<2?8:3,motivation:i<2?3:7,pain:i===0?2:0}));
const state=createProductionState({hydration:{status:'ready',error:null,confirmedAt:now,serverTime:now},identity:{id:actor,role,name:'Usuario de prueba',authorizedRoles:[role]},selectedClientId:owner,activeArea:'sesion',environment:'QA',canary:{active:true,scope:'allowlist',version:'AE360-LOCAL'},collections:{...baseline.collections,clients:[{id:owner,name:'Cliente de prueba',trainingServiceStatus:'active'}],checkins,sessions:[{id:'prepared',clientId:owner,title:'Fuerza y control de movimiento',status:'publicado',revision:1,blocks:[{id:'squat',type:'exercise',exerciseId:'squat',sets:3}],updatedAt:'2026-12-12T09:00:00Z'}]}});
const shell=createShellViewModel(state);if(!shell.route.allowed||shell.route.area!=='sesion')throw Error('guard');
const vm=createRouteViewModel(shell,state,new Date(now));if(!vm.nextSessionPreparation||vm.nextSessionPreparation.clientId!==owner)throw Error('preparation missing');
const widths=[320,360,390,430,768,820,1024,1440,1920];
process.stdout.write(JSON.stringify({shell:renderM26Shell(shell,renderRouteView(vm)),layout:Object.fromEntries(widths.map(width=>[width,resolveAdaptiveLayout({width,coarsePointer:width<1180,touchPoints:width<1180?1:0})]))}));
