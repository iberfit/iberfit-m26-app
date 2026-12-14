// Synthetic authorized shell and real Admin command projection/rendering; no remote data.
import {createProductionState} from '../../src/m26/production-state.js';
import {createShellViewModel} from '../../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../../src/m26/shell/shell-render.js';
import {resolveAdaptiveLayout} from '../../src/m26/shell/shell-controller.js';
import {ADMIN_ROUTE_CAPABILITIES,normalizeAdminPermissions} from '../../src/m26/admin/permission-policy.js';
import {deriveAdminCommandCenter} from '../../src/m26/admin/command-center.js';
import {deriveAdminOperationsTriage} from '../../src/m26/admin/operation-triage.js';
import {renderAdminRoute} from '../../src/m26/admin/route-render.js';
const scenario=process.argv[2]||'busy';if(!['busy','empty','long'].includes(scenario))throw Error('fixture');
const now=new Date('2026-12-13T12:00:00-03:00'),baseline=createProductionState(),org='00000000-0000-4000-8000-000000000140';
const admin={...baseline.admin,available:true,reason:null,permissions:normalizeAdminPermissions({capabilities:Object.values(ADMIN_ROUTE_CAPABILITIES),scopeType:'organization',organizationId:org,issuedAt:now.toISOString()}),organization:{id:org,name:'IBERFIT QA'}};
const state=createProductionState({hydration:{status:'ready',error:null,confirmedAt:now.toISOString(),serverTime:now.toISOString()},identity:{id:'11111111-1111-4111-8111-111111111111',role:'admin',name:'Usuario de prueba',authorizedRoles:['admin']},activeArea:'admin-inicio',environment:'QA',admin,canary:{active:true,scope:'allowlist',version:'AE360-LOCAL'}});
const vm=createShellViewModel(state);if(!vm.route.allowed||vm.route.area!=='admin-inicio')throw Error('route guard');
const clients=Array.from({length:scenario==='empty'?0:12},(_,i)=>({id:`c-${i}`,name:`Persona ${String(i).padStart(2,'0')}${scenario==='long'?' con un nombre compuesto para revisar la composición en pantallas estrechas':''}`,trainingServiceStatus:'active',assignments:i?[{id:`a-${i}`}]:[],coachNames:i===1?[]:i?['Coach de prueba']:[],experience:{stage:'evaluation',priority:1}}));
const tasks=Array.from({length:scenario==='empty'?0:6},(_,i)=>({id:`t-${i}`,title:`Incidencia prioritaria ${i}${scenario==='long'?' con descripción operativa extensa y un identificador SinSeparaciones'.repeat(3):''}`,priority:'critical',status:'open'}));
const operationTriage=deriveAdminOperationsTriage({tasks,now}),commandCenter=deriveAdminCommandCenter({clients,tasks,operationTriage,now});
const widths=[320,360,390,430,768,820,1024,1440,1920];
process.stdout.write(JSON.stringify({shell:renderM26Shell(vm,renderAdminRoute({admin:true,kind:'admin-inicio',commandCenter,operationTriage})),layout:Object.fromEntries(widths.map(width=>[width,resolveAdaptiveLayout({width,coarsePointer:width<1180,touchPoints:width<1180?1:0})]))}));
