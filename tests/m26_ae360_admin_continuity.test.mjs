import test from 'node:test';
import assert from 'node:assert/strict';
import {renderAdminRoute} from '../src/m26/admin/route-render.js';
import {deriveAdminCommandCenter} from '../src/m26/admin/command-center.js';
import {deriveAdminOperationsTriage} from '../src/m26/admin/operation-triage.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-13T12:00:00-03:00');
const render=({n=12,t=6}={})=>{
 const clients=Array.from({length:n},(_,i)=>({id:`c-${i}`,name:`Persona ${String(i).padStart(2,'0')}`,trainingServiceStatus:'active',assignments:i?[{id:`a-${i}`}]:[],coachNames:i===1?[]:i?['Coach de prueba']:[],experience:{stage:'evaluation',priority:1}}));
 const tasks=Array.from({length:t},(_,i)=>({id:`t-${i}`,title:`Incidencia prioritaria ${i}`,priority:'critical',status:'open'}));
 const operationTriage=deriveAdminOperationsTriage({tasks,now});
 return renderAdminRoute({admin:true,kind:'admin-inicio',commandCenter:deriveAdminCommandCenter({clients,tasks,operationTriage,now}),operationTriage});
};
const disclosure=(html,attr)=>html.match(new RegExp(`<details[^>]*${attr}[^>]*>[\\s\\S]*?<\\/details>`,'u'))?.[0]||'';
test('AE360 Admin retains every verified client priority in canonical order without navigating away',()=>{
 const html=render();const all=html.match(/<h3>Persona \d+<\/h3>/gu)||[];
 assert.equal(all.length,12);assert.deepEqual(all,Array.from({length:12},(_,i)=>`<h3>Persona ${String(i).padStart(2,'0')}</h3>`));
 const more=disclosure(html,'data-admin-priorities-more');assert.ok(more);assert.match(more,/Ver otros clientes por revisar/);assert.equal((more.match(/class="m26-admin-priority is-/gu)||[]).length,4);assert.doesNotMatch(more,/^<details[^>]*\sopen(?:\s|>)/u);
});
test('AE360 Admin retains urgent evidence in the decision section and preserves global action',()=>{
 const html=render();const more=disclosure(html,'data-admin-urgent-more');assert.ok(more);assert.equal((more.match(/class="m26-admin-command-urgent-row"/gu)||[]).length,3);assert.equal((html.match(/class="m26-admin-command-urgent-row"/gu)||[]).length,6);assert.match(more,/data-m26-area="admin-operaciones"/);
});
test('AE360 Admin distinguishes an assigned Coach whose name is unavailable from no assignment',()=>{
 const html=render();assert.match(html,/<h3>Persona 00<\/h3>[\s\S]*?<small>Sin Coach asignado<\/small>/u);assert.match(html,/<h3>Persona 01<\/h3>[^]*?<small>Coach sin identificar<\/small>/u);
});
test('AE360 Admin does not add unnecessary disclosures to short or empty summaries',()=>{
 for(const options of [{n:8,t:3},{n:0,t:0}])assert.doesNotMatch(render(options),/data-admin-(priorities|urgent)-more/u);
});
test('AE360 Admin disclosure labels and counts are translated without changing numeric evidence',()=>{
 for(const language of ['en','fr','pt'])for(const label of ['Ver otras incidencias prioritarias','Ver otros clientes por revisar','Se muestran 3 de 6.','Primeros 8 de 12']){const translated=iberfitSurfaceTranslate(label,{language});assert.notEqual(translated,label);assert.deepEqual(translated.match(/\d+/gu),label.match(/\d+/gu));}
});
