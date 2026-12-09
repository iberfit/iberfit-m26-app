import test from 'node:test';
import assert from 'node:assert/strict';
import {renderHoyRoute} from '../src/m26/modules/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const session=(id,extra={})=>({id,clientId:'c1',visible:true,canClientStart:true,session:{title:'Sesión '+id},...extra});
const appointment=(id,sessionId)=>({id,sessionId,clientId:'c1',statusRaw:'confirmada',title:'Cita '+id,dateLabel:'18:00'});
const render=(projections,appointments=[],upcoming=appointments,serviceActive=true)=>renderHoyRoute({role:'client',serviceKind:'training',clients:[{id:'c1',name:'Prueba',serviceActive}],appointments,upcoming,rc39:{sessionProjections:projections},operations:{}});
const primary=html=>html.match(/<button type="button" class="m26-today-action is-primary"[\s\S]*?<\/button>/u)?.[0]||'';
function assertChoice(html){
 assert.match(primary(html),/data-m26-area="sesion"/u);
 assert.match(primary(html),/Abrir mis sesiones/u);
 assert.doesNotMatch(primary(html),/data-entity-id|start-published-session/u);
 assert.match(html,/<strong>Entrenamientos disponibles<\/strong>/u);
 assert.doesNotMatch(html,/data-client-session-preview/u);
}
test('EX21 two autonomous workouts lead to explicit choice regardless of input order',()=>{
 const rows=[session('a'),session('b')];
 for(const order of [rows,[...rows].reverse()])assertChoice(render(order));
});
test('EX21 several confirmed runnable appointments do not silently select one or fall back to an autonomous workout',()=>{
 const dates=[appointment('a1','s1'),appointment('a2','s2')];
 const rows=[session('s1',{appointmentId:'a1'}),session('s2',{appointmentId:'a2'}),session('free')];
 assertChoice(render(rows,dates));
});
test('EX21 unambiguous today appointment retains direct entry ahead of autonomous sessions',()=>{
 const a=appointment('a1','s1');
 assert.match(primary(render([session('free'),session('s1',{appointmentId:'a1'})],[a])),/data-entity-id="s1"/u);
});
test('EX21 only authorized visible unique autonomous workout drives direct entry',()=>{
 const rows=[session('valid'),session('foreign',{clientId:'other'}),session('hidden',{visible:false}),session('blocked',{canClientStart:false}),session('duplicate'),session('duplicate')];
 assert.match(primary(render(rows)),/data-entity-id="valid"/u);
 assert.doesNotMatch(primary(render(rows,[],[],false)),/start-published-session/u);
});
test('EX21 choice labels are available in all supported languages',()=>{
 for(const lang of ['en','fr','pt'])for(const phrase of ['Entrenamientos disponibles','Abrir mis sesiones','Elige qué entrenamiento quieres realizar.'])assert.notEqual(iberfitSurfaceTranslate(phrase,{language:lang}),phrase);
});
