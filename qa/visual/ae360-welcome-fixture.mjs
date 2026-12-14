// Offline synthetic state through real authorized shell and route projection.
import {createProductionState} from '../../src/m26/production-state.js';
import {createShellViewModel} from '../../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../../src/m26/shell/shell-render.js';
import {createRouteViewModel} from '../../src/m26/modules/route-view-model.js';
import {renderRouteView} from '../../src/m26/modules/route-render.js';
import {resolveAdaptiveLayout} from '../../src/m26/shell/shell-controller.js';
const scenario=process.argv[2]||'new';
if(!['new','last','established','paused','iri'].includes(scenario))throw Error('Invalid scenario');
const now='2026-12-13T12:00:00-03:00',owner='57339e70-7a99-48d6-820f-7d4a51f89d9d',actor='11111111-1111-4111-8111-111111111111';
const baseline=createProductionState();
const record={id:owner,name:'Cliente de prueba',createdAt:scenario==='last'?'2026-11-16':scenario==='established'?'2026-11-15':'2026-12-13',trainingServiceStatus:scenario==='paused'?'paused':scenario==='iri'?'none':'active'};
const state=createProductionState({hydration:{status:'ready',error:null,confirmedAt:now,serverTime:now},identity:{id:actor,role:'client',name:'Usuario de prueba',authorizedRoles:['client'],clientId:owner},selectedClientId:owner,activeArea:'hoy',environment:'QA',canary:{active:true,scope:'allowlist',version:'AE360-LOCAL'},collections:{...baseline.collections,clients:[record]}});
const shellVm=createShellViewModel(state);if(!shellVm.route.allowed||shellVm.route.area!=='hoy')throw Error('route guard');
const vm=createRouteViewModel(shellVm,state,new Date(now));if(vm.kind!=='hoy')throw Error('projection');
if(['new','last'].includes(scenario)&&vm.clientFirst28?.day!==(scenario==='new'?1:28))throw Error('first28 projection: '+JSON.stringify(vm.clientFirst28));
const widths=[320,360,390,430,768,820,1024,1440,1920];
process.stdout.write(JSON.stringify({shell:renderM26Shell(shellVm,renderRouteView(vm)),layout:Object.fromEntries(widths.map(width=>[width,resolveAdaptiveLayout({width,coarsePointer:width<1180,touchPoints:width<1180?1:0})]))}));
