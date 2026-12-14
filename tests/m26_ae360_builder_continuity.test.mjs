import test from 'node:test';
import assert from 'node:assert/strict';
import {renderSessionBuilder,sessionBuilderReviewReadiness} from '../src/m26/workflows/session-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const records=[{id:'a',name_es:'Sentadilla con mancuerna',pattern:'sentadilla',measurementProfile:'strength'},{id:'b',name_es:'Remo unilateral',pattern:'tirón',measurementProfile:'strength'},{id:'c',name_es:'Plancha lateral',pattern:'core',measurementProfile:'strength'}];
const catalog={facets:{patterns:[],equipment:[],difficulty:[],intent:[]},has:id=>records.some(x=>x.id===id),get:id=>records.find(x=>x.id===id),search:()=>records};
const p={reps:'8',restSeconds:60,targetRpe:7,targetRir:2};
const block={id:'single',type:'exercise',exerciseId:'a',sets:3,...p};
const group={id:'group',type:'biserie',exerciseIds:['b','c'],rounds:4,prescriptions:{b:{...p},c:{...p}}};
const draft={id:'local-draft',clientId:'local-client',title:'Fuerza',durationMinutes:45,deliveryModality:'guiada_en_app',status:'draft',blocks:[block,group]};
const render=(value=draft,role='coach')=>renderSessionBuilder({draft:value,catalog,role});
const index=html=>html.match(/<details class="m26-builder-block-index"[\s\S]*?<\/details>/u)?.[0]||'';
test('AE360 index distinguishes groups by their real members and exposes counts without changing the draft',()=>{
 const before=JSON.stringify(draft),html=render(),nav=index(html);
 assert.match(nav,/data-session-review-block="single"[^]*?Sentadilla con mancuerna[^]*?Series<\/span>: <span>3/);
 assert.match(nav,/data-session-review-block="group"[^]*?Biserie[^]*?Rondas del grupo<\/span>: <span>4/);
 assert.match(nav,/Remo unilateral[^]*?Plancha lateral/);
 assert.equal(JSON.stringify(draft),before);
 assert.match(html,/<span>Pasos previstos<\/span><strong>11<\/strong>/);
});
test('AE360 invalid counts are not represented as zero or actual work',()=>{
 const broken={...draft,blocks:[block,{...group,rounds:0}]};
 const html=render(broken);
 assert.match(index(html),/Rondas del grupo<\/span>: <span>—<\/span>/);
 assert.match(html,/<span>Pasos previstos<\/span><strong>—<\/strong>/);
 assert.match(html,/data-session-action="preview" disabled/);
});
test('AE360 configuration correction links only to addressable metadata errors',()=>{
 for(const fields of [{title:''},{durationMinutes:3},{deliveryModality:null}]){
  const broken={...draft,...fields};assert.equal(sessionBuilderReviewReadiness(broken,catalog).next,'meta');
  const html=render(broken);assert.match(html,/data-session-jump="meta">Corregir configuración/);
  assert.match(html,/data-session-jump-target="meta"/);
  assert.match(html,/data-session-action="preview" disabled/);
 }
 assert.equal(sessionBuilderReviewReadiness({...draft,clientId:'',title:''},catalog).next,null);
 assert.doesNotMatch(render({...draft,clientId:'',title:''}),/>Corregir configuración</);
 assert.doesNotMatch(render(),/>Corregir configuración</);
});
test('AE360 template drawer is available before the first editor, only once and only to professional roles',()=>{
 for(const blocks of [[],draft.blocks])for(const role of ['coach','admin']){
  const html=render({...draft,blocks},role);assert.equal((html.match(/data-session-template-tools/g)||[]).length,1);
  assert.ok(html.indexOf('data-session-template-tools')<html.indexOf('m26-builder-workbench-grid'));
  assert.match(html,/data-session-action="load-template"/);assert.match(html,/data-session-action="save-template"/);
 }
 assert.doesNotMatch(render(draft,'client'),/data-session-template-tools/);
});
test('AE360 index protects user content and shows missing catalog references explicitly',()=>{
 const broken={...draft,blocks:[block,{...group,exerciseIds:['b','missing']}]};assert.match(index(render(broken)),/Ejercicio no disponible/);
 const malicious={...catalog,get:id=>id==='b'?{id,name_es:'<svg onload=alert(1)>'}:catalog.get(id)};
 const html=index(renderSessionBuilder({draft,catalog:malicious,role:'coach'}));assert.match(html,/&lt;svg onload=alert\(1\)&gt;/);assert.doesNotMatch(html,/<svg onload=/);
});
test('AE360 new interface labels have four-language coverage',()=>{
 for(const label of ['Pasos previstos','Series y ejercicios por ronda','Ir directamente a un bloque','Elegir bloque de la sesión','Resumen de sesión','Corregir configuración'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label,`${language}: ${label}`);
});
