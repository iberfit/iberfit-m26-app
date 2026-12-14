// Offline-only synthetic rendering of the real shell and route. No auth, storage or transport.
import {createProductionState} from '../../src/m26/production-state.js';
import {createShellViewModel} from '../../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../../src/m26/shell/shell-render.js';
import {createRouteViewModel} from '../../src/m26/modules/route-view-model.js';
import {renderRouteView,renderClientBottomNav} from '../../src/m26/modules/route-render.js';
import {iberfitSurfaceTranslate} from '../../src/m26/ui/i18n-surface.js';
import {resolveAdaptiveLayout} from '../../src/m26/shell/shell-controller.js';
import {ADMIN_ROUTE_CAPABILITIES,normalizeAdminPermissions} from '../../src/m26/admin/permission-policy.js';
const role=process.argv[2]||'client';
const area=process.argv[3]||(role==='admin'?'admin-inicio':'hoy');
if(!['client','coach','admin'].includes(role))throw new Error('AE01_ROLE_INVALID');
const scenario=process.argv.find(arg=>arg.startsWith('--scenario='))?.split('=')[1]||'default';
const language=process.argv.find(arg=>arg.startsWith('--language='))?.split('=')[1]||'es';
if(!['default','pending','recovery','ready-long-name','directory-rich'].includes(scenario)||!['es','en','fr','pt'].includes(language))throw new Error('AE360_FIXTURE_INVALID');
const fixtureStorage=new Map([['iberfit:m26:ui-language',language]]);
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>fixtureStorage.get(key)??null,setItem:(key,value)=>fixtureStorage.set(key,String(value))}});
const clientId='57339e70-7a99-48d6-820f-7d4a51f89d9d';
const baseline=createProductionState();
const admin=role==='admin'?{...baseline.admin,available:true,reason:null,permissions:normalizeAdminPermissions({capabilities:Object.values(ADMIN_ROUTE_CAPABILITIES),scopeType:'organization',organizationId:'00000000-0000-4000-8000-000000000140',issuedAt:'2026-12-12T12:00:00.000Z'}),organization:{id:'00000000-0000-4000-8000-000000000140',name:'IBERFIT QA — organización ficticia',settings:{admin_media_review_enabled:true}}}:baseline.admin;
const state=createProductionState({hydration:{status:'ready',error:null,confirmedAt:'2026-12-12T12:00:00Z',serverTime:'2026-12-12T12:00:00Z'},identity:{id:'11111111-1111-4111-8111-111111111111',role,name:'Usuario de prueba',email:'signature.qa@example.test',authorizedRoles:[role],...(role==='client'?{clientId}:{})},selectedClientId:clientId,activeArea:area,environment:'QA',admin,canary:{active:true,scope:'allowlist',version:'AE01-LOCAL'},collections:{...baseline.collections,clients:[{id:clientId,name:'Cliente sintético',modalidad:'Híbrido'}]}});
const vm=createShellViewModel(state);
const routeVm=createRouteViewModel(vm,state,new Date('2026-12-12T12:00:00-03:00'));
const operations=scenario==='recovery'?{pending:2,conflicts:1,rejected:1}:scenario==='pending'?{pending:2}:routeVm.operations;
// Synthetic visual stress case: a long real-world display name and one
// already projected executable workout. No authorization or transport simulation.
const stress=role==='client'&&area==='hoy'&&scenario==='ready-long-name'?{
  clients:routeVm.clients.map(c=>({...c,name:'María Fernanda de los Ángeles Fernández de la Vega'})),
  rc39:{...routeVm.rc39,sessionProjections:[{id:'synthetic-workout-1',clientId,visible:true,canClientExecute:true,canClientStart:true,session:{title:'Fuerza y control del movimiento · Tren inferior',blocks:[{id:'synthetic-block-1',exerciseId:'squat',name:'Sentadilla'}]}}]},
}:role==='coach'&&area==='clientes'&&scenario==='directory-rich'?{clients:Array.from({length:25},(_,i)=>({...routeVm.clients[0],id:`synthetic-client-${i}`,name:i===0?'Álvaro Contreras':`Persona sintética ${i}`,modality:i%2?'Online':'Presencial',experience:{...routeVm.clients[0]?.experience,serviceKind:'training',stage:'active',priority:i+1},followUp:{signal:{level:i===0?'critical':i===1?'warning':'clear',label:i===0?'Prioritaria':i===1?'Requiere contexto':'Sin alertas'},plannedSessions:0}}))}:{};
const route=renderRouteView({...routeVm,operations,...stress});
const shell=renderM26Shell(vm,process.argv.includes('--frame')?'':route);
const translations=Object.fromEntries(['es','en','fr','pt'].map(language=>[language,Object.fromEntries(['Hoy','Plan','Planificación','Sesiones','Sesión','Progreso','Avance','Informes','Mensajes','Más','Mi actividad','Navegación principal de la aplicación cliente','Más opciones','Guía IBERFIT','Evaluaciones y evolución compartida','Bienestar, deportes y dispositivos','Habla con tu entrenador','Retos y comunidad','Constancia, objetivos e hitos','Ajustes','Preferencias y privacidad','Explica esta pantalla cuando lo necesites'].map(text=>[text,iberfitSurfaceTranslate(text,{language})]))]));
const widths=[320,360,390,430,640,641,690,691,768,820,900,901,1024,1100,1101,1179,1180,1440,1920];
if(process.argv.includes('--json'))process.stdout.write(JSON.stringify({shell,scenario,language,requestedArea:area,actualArea:vm.route.area,routeAllowed:vm.route.allowed,routeReason:vm.route.reason,translations,layout:Object.fromEntries(widths.map(width=>[width,resolveAdaptiveLayout({width,coarsePointer:width<1180,touchPoints:width<1180?1:0})])),iriNav:renderClientBottomNav({kind:'informes',clientNavigationAreas:['hoy','informes','mensajes','ajustes']})}));
else process.stdout.write(shell);
