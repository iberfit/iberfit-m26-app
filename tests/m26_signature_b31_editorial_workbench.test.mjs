import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderSessionBuilder} from '../src/m26/workflows/session-ui.js';
const style=readFileSync(new URL('../src/m26/design/signature-ux-v2.css',import.meta.url),'utf8');
const session=readFileSync(new URL('../src/m26/workflows/session-ui.js',import.meta.url),'utf8');
test('B31: compact Coach metrics remain four source-of-truth fields',()=>{
 const records=[{id:'a',name_es:'Sentadilla',measurementProfile:'strength'},{id:'b',name_es:'Remo',measurementProfile:'strength'}];
 const catalog={facets:{patterns:[],equipment:[],difficulty:[],intent:[]},has:id=>records.some(x=>x.id===id),get:id=>records.find(x=>x.id===id),search:()=>records};
 const prescription={reps:'8',restSeconds:60};
 const draft={id:'draft',clientId:'client',title:'Fuerza',durationMinutes:45,deliveryModality:'guiada_en_app',status:'draft',blocks:[{id:'a1',type:'exercise',exerciseId:'a',sets:3,...prescription},{id:'group',type:'biserie',exerciseIds:['a','b'],rounds:4,prescriptions:{a:prescription,b:prescription}}]};
 const html=renderSessionBuilder({draft,catalog,role:'coach'});
 const strip=html.match(/<section class="m26-builder-session-strip"[^>]*>[\s\S]*?<\/section>/u)?.[0]||'';
 assert.deepEqual([...strip.matchAll(/<span>([^<]+)<\/span><strong>([^<]+)<\/strong>/gu)].map(m=>m.slice(1)),[['Ejercicios','3'],['Pasos previstos','11'],['Bloques','2'],['Duración','45 min']]);
 assert.match(strip,/Series y ejercicios por ronda/u);
 assert.ok(style.includes('grid-template-columns:repeat(4,minmax(0,1fr))'));
 assert.ok(style.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));
});
test('B31: source role and context stay scoped to Coach builder only',()=>{
 const start=style.lastIndexOf('SIGNATURE B31');
 const next=style.indexOf('SIGNATURE B32',start);
 const chunk=style.slice(start,next>start?next:undefined);
 assert.ok(chunk.includes('data-m26-role="coach"'));
 assert.ok(!chunk.includes('data-m26-role="client"'));
 assert.ok(!chunk.includes('data-m26-role="admin"'));
 assert.ok(chunk.includes('.m26-session-builder-v2'));
});
test('B31: mobile controls, review and forced colors remain available',()=>{
 const start=style.lastIndexOf('SIGNATURE B31');
 const next=style.indexOf('SIGNATURE B32',start);
 const chunk=style.slice(start,next>start?next:undefined);
 assert.ok(chunk.includes('text-wrap:pretty'));
 assert.doesNotMatch(chunk,/display\s*:\s*none|visibility\s*:\s*hidden|pointer-events\s*:\s*none/iu);
 assert.ok(chunk.includes('forced-colors:active'));
 assert.ok(session.includes('data-session-action="preview"'));
 assert.ok(session.includes('data-session-action="save-draft"'));
});
