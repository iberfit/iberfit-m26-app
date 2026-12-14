import test from 'node:test';
import assert from 'node:assert/strict';
import {buildClientFirst28Activation} from '../src/m26/experience/first28-activation.js';
import {renderHoyRoute} from '../src/m26/modules/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-13T15:00:00Z');
const client={id:'owner',name:'Cliente sintético',trainingServiceStatus:'active',createdAt:'2026-12-11',serviceActive:true};
const project=(readiness={cycle:false},progress=null)=>buildClientFirst28Activation({clientId:'owner',client,experience:{serviceKind:'training',readiness},progress,now});
const vm={role:'client',serviceKind:'training',clients:[client],appointments:[],upcoming:[],operations:{},rc39:{sessionProjections:[]},clientNavigationAreas:['hoy','planificacion','sesion','actividad','progreso','informes'],clientFirst28:project()};
const render=patch=>renderHoyRoute({...vm,...patch});
const guide=html=>html.match(/<details class="m26-client-home-method-disclosure"[\s\S]*?<\/details>/u)?.[0]||'';
test('AE360 real first28 elapsed day is visible in a single collapsed disclosure after primary and recovery',()=>{
 const html=render({operations:{conflicts:1}});const g=guide(html);
 assert.match(g,/<summary>[\s\S]*data-m26-first28="3"[\s\S]*<\/summary>/u);
 assert.match(g,/data-m26-welcome-journey/u);assert.equal((html.match(/class="m26-client-home-method-disclosure"/gu)||[]).length,1);
 assert.ok(html.indexOf('data-m26-client-sync-disclosure')<html.indexOf('data-m26-welcome-journey'));
 assert.ok(html.indexOf('data-m26-welcome-journey')<html.indexOf('data-client-week-rail'));
 assert.doesNotMatch(g,/start-published-session|\d+%|Diagnóstico IRI/u);
 assert.match(g,/data-m26-area="planificacion">Consultar mi planificación/u);
});
test('AE360 first28 rejects other owners, pause, ended, absent service and invalid day even if stale projection remains',()=>{
 for(const p of [{clientFirst28:{...vm.clientFirst28,clientId:'foreign'}},{clientFirst28:{...vm.clientFirst28,day:29}},{clients:[{...client,trainingServiceStatus:'paused',serviceActive:false}]},{clients:[{...client,trainingServiceStatus:'ended'}]},{serviceKind:'iri_only'},{clientFirst28:null}])assert.doesNotMatch(render(p),/data-m26-welcome-journey|data-m26-first28=/u);
 assert.match(render({clientFirst28:null}),/data-m26-client-training-journey/u);
});
test('AE360 authorized published session supersedes a cycle recommendation without duplicating start or primary destination',()=>{
 const s={id:'s1',clientId:'owner',visible:true,canClientStart:true,session:{title:'Fuerza'}};
 const html=render({rc39:{sessionProjections:[s]}});
 assert.equal((html.match(/data-workflow-action="start-published-session"/gu)||[]).length,1);
 assert.doesNotMatch(guide(html),/data-m26-area="(?:planificacion|sesion)"/u);
 assert.match(guide(html),/Hay una sesión lista para empezar/u);
 const foreign=render({rc39:{sessionProjections:[{...s,clientId:'other'}]}});
 assert.match(guide(foreign),/Consultar mi planificación/u);
 assert.equal(project({cycle:false,autonomousSession:true}).next.area,'sesion');
});
test('AE360 welcome action is restricted to authorized destinations and canonical copy',()=>{
 const spoof={...vm.clientFirst28,next:{area:'planificacion',label:'<script>unsafe</script>'}};
 assert.match(guide(render({clientFirst28:spoof})),/Consultar mi planificación/u);
 assert.doesNotMatch(guide(render({clientFirst28:spoof})),/unsafe/u);
 assert.doesNotMatch(guide(render({clientFirst28:spoof,clientNavigationAreas:['hoy','sesion']})),/data-m26-area=/u);
 assert.doesNotMatch(guide(render({clientFirst28:{...spoof,next:{area:'__proto__',label:'unsafe'}}})),/data-m26-area=/u);
});
test('AE360 unknown wellbeing is not a confirmed missing record, and all labels are localized',()=>{
 const p={clientId:'owner',days:28,confirmedWorkoutExecutions:2};
 assert.equal(project({cycle:true},p).next.label,'Consultar mi bienestar');
 assert.equal(project({cycle:true},{...p,checkins:0}).next.label,'Registrar cómo estoy');
 for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate('Consultar mi bienestar',{language}),'Consultar mi bienestar');
});
