// Offline real projection, shell and route renderer; synthetic data only.
import {createProductionState} from '../../src/m26/production-state.js';
import {createShellViewModel} from '../../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../../src/m26/shell/shell-render.js';
import {createRouteViewModel} from '../../src/m26/modules/route-view-model.js';
import {renderRouteView} from '../../src/m26/modules/route-render.js';
import {resolveAdaptiveLayout} from '../../src/m26/shell/shell-controller.js';
import {applyEvolutionMetricSelection} from '../../src/m26/data-experience/longitudinal-ui.js';
const [role='client',scenario='populated']=process.argv.slice(2);
if(!['client','coach'].includes(role)||!['populated','sparse'].includes(scenario))throw Error('Invalid fixture');
const owner='57339e70-7a99-48d6-820f-7d4a51f89d9d',now=new Date('2026-12-12T12:00:00-03:00');
const day=offset=>new Date(now.getTime()-offset*86400000).toISOString().slice(0,10);
const rows=Array.from({length:90},(_,offset)=>({clientId:owner,provider:'health_connect',date:day(offset),steps:8000-offset*5,activeMinutes:45,sleepMinutes:440,restingHeartRate:59,hrvMs:48,vfcMethod:'rmssd',activeEnergyKcal:480,workoutMinutes:38,quality:'alta',sourceUpdatedAt:day(offset)+'T23:00:00.000Z'})).filter((_,i)=>scenario==='populated'||i%13===0);
const baseline=createProductionState();
const state=createProductionState({hydration:{status:'ready',error:null,confirmedAt:now.toISOString(),serverTime:now.toISOString()},identity:{id:'11111111-1111-4111-8111-111111111111',role,name:'Usuario de prueba',email:'signature.qa@example.test',authorizedRoles:[role],...(role==='client'?{clientId:owner}:{})},selectedClientId:owner,activeArea:'progreso',environment:'QA',canary:{active:true,scope:'allowlist',version:'AE360-LOCAL'},collections:{...baseline.collections,clients:[{id:owner,name:'Cliente de prueba',modalidad:'Híbrido',trainingServiceStatus:'active'}],wearableDailySummaries:rows}});
const shellVm=createShellViewModel(state),vm=createRouteViewModel(shellVm,state,now);
if(shellVm.route.area!=='progreso'||!shellVm.route.allowed||!vm.longitudinal)throw Error('route or longitudinal rejected');
const widths=[320,360,390,430,768,820,1024,1440,1920];
process.stdout.write(JSON.stringify({shell:renderM26Shell(shellVm,renderRouteView(vm)),selection:applyEvolutionMetricSelection.toString(),layout:Object.fromEntries(widths.map(width=>[width,resolveAdaptiveLayout({width,coarsePointer:width<1180,touchPoints:width<1180?1:0})]))}));
