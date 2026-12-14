// Synthetic communication state and real authorized shell, projection and renderer.
import {createProductionState} from '../../src/m26/production-state.js';
import {createShellViewModel} from '../../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../../src/m26/shell/shell-render.js';
import {createRouteViewModel} from '../../src/m26/modules/route-view-model.js';
import {renderRouteView} from '../../src/m26/modules/route-render.js';
import {resolveAdaptiveLayout} from '../../src/m26/shell/shell-controller.js';
const [role='client',scenario='busy']=process.argv.slice(2);
if(!['client','coach'].includes(role)||!['empty','busy','long'].includes(scenario))throw Error('Invalid fixture');
const now='2026-12-13T12:00:00-03:00',owner='57339e70-7a99-48d6-820f-7d4a51f89d9d',actor='11111111-1111-4111-8111-111111111111';
const baseline=createProductionState(),long=' con un nombre compuesto de gran longitud para verificar el reflujo';
const threads=scenario==='empty'?[]:[{id:'thread-1',clientId:owner,clientName:'Cliente'+(scenario==='long'?long:''),coachName:'Coach'+(scenario==='long'?long:''),subject:'Seguimiento deportivo'+(scenario==='long'?long:''),unreadCount:2}];
const messages=scenario==='empty'?[]:[{id:'m1',threadId:'thread-1',senderRole:role,senderUserId:actor,body:'Mensaje propio',createdAt:now},{id:'m2',threadId:'thread-1',senderRole:role==='client'?'coach':'client',senderUserId:'other',body:scenario==='long'?'Texto extenso '+('con un elemento SinSeparaciones'.repeat(20)):'Respuesta',createdAt:'2026-12-13T12:01:00-03:00'}];
const notifications=scenario==='empty'?[]:[...Array.from({length:5},(_,i)=>({id:`read-${i}`,status:'read'})),{id:'pending',status:'info'},{id:'urgent',status:'critical'}];
const state=createProductionState({hydration:{status:'ready',error:null,confirmedAt:now,serverTime:now},identity:{id:actor,role,name:'Usuario de prueba',authorizedRoles:[role],...(role==='client'?{clientId:owner}:{})},selectedClientId:owner,activeArea:'mensajes',environment:'QA',canary:{active:true,scope:'allowlist',version:'AE360-LOCAL'},collections:{...baseline.collections,clients:[{id:owner,name:'Cliente de prueba',trainingServiceStatus:'active'}]},communication:{available:true,threads,messages,notifications}});
const shellVm=createShellViewModel(state);if(!shellVm.route.allowed||shellVm.route.area!=='mensajes')throw Error('route guard');
const vm=createRouteViewModel(shellVm,state,new Date(now));if(vm.kind!=='communication')throw Error('projection');
const widths=[320,360,390,430,768,820,1024,1440,1920];
process.stdout.write(JSON.stringify({shell:renderM26Shell(shellVm,renderRouteView(vm)),layout:Object.fromEntries(widths.map(width=>[width,resolveAdaptiveLayout({width,coarsePointer:width<1180,touchPoints:width<1180?1:0})]))}));
