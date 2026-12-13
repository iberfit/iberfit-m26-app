import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderCoachSessionPreparationContext,renderSessionsRoute} from '../src/m26/modules/route-render.js';
const css=readFileSync(new URL('../src/m26/design/premium-ux.css',import.meta.url),'utf8');
const owner='coach-client-synthetic';
const prep={kind:'next-session-preparation',clientId:owner,generatedAt:'2026-12-12T12:00:00Z',session:{id:'p1',title:'Fuerza de tren inferior — progresión individualizada',startable:true},progress:{plannedSessions:8,completedSessions:6,dataQuality:'media',latestCheckinAt:'2026-12-12T11:00:00Z',latestCheckin:{energy:2,pain:3}},reviewRequired:true,reviewReasons:[{kind:'pain',label:'Revisar molestias comunicadas.'}],evidence:{exerciseMemories:2},decisions:{openCount:0,open:[]},exerciseMemory:[{exerciseId:'a',exerciseName:'Sentadilla búlgara con apoyo y mancuernas de carga unilateral',lastLoad:'22.5 kg',averageRpe:7,averageRir:2,completedAt:'2026-12-10T12:00:00Z'},{exerciseId:'b',exerciseName:'Remo unilateral con estabilización de tronco',lastLoad:'20 kg',averageRpe:8,averageRir:1}],safety:{coachConfirmationRequired:true,note:'No modifica cargas.'}};
const render=(patch={})=>renderCoachSessionPreparationContext({kind:'sesion',role:'coach',clientId:owner,rc39:{role:'coach'},nextSessionPreparation:{...prep,...patch}});
test('NG06B decisions remain after all review signals and before extensive history',()=>{
 const html=render();const actions=html.indexOf('class="m26-next-session-actions"');assert.ok(actions>html.indexOf('class="m26-next-session-review"'));assert.ok(actions>html.indexOf('data-premium-coach-review'));assert.ok(actions<html.indexOf('class="m26-next-session-grid"'));assert.ok(actions<html.indexOf('m26-next-session-load-card'));
});
test('NG06B moves existing actions only once and preserves authorization and preparation entry semantics',()=>{
 for(const reviewRequired of [true,false]){const html=render({reviewRequired,reviewReasons:reviewRequired?prep.reviewReasons:[]});assert.equal((html.match(/href="#m26-coach-session-cards"/g)||[]).length,1);assert.doesNotMatch(html,/start-published-session|reuse-session|open-session-builder/u);assert.equal((html.match(/Revisar seguimiento antes de entrenar/g)||[]).length,reviewRequired?1:0);assert.equal((html.match(/Abrir expediente completo/g)||[]).length,reviewRequired?0:1);assert.match(html,/Sentadilla búlgara con apoyo y mancuernas de carga unilateral/u);}
 const html=renderSessionsRoute({kind:'sesion',role:'coach',canBuild:true,sessions:[{id:'p1',title:'Fuerza',publication:{status:'published',visibleToClient:true}}],sessionCounts:{published:1},executions:[],nextSessionPreparation:prep});assert.match(html,/data-workflow-action="reuse-session" data-entity-id="p1"/);assert.match(html,/data-workflow-action="start-published-session" data-entity-id="p1"/);
 assert.equal(renderCoachSessionPreparationContext({kind:'sesion',role:'coach',clientId:'foreign',rc39:{role:'coach'},nextSessionPreparation:prep}),'');
});
test('NG06B no truncated exercise labels or unbounded fixed-width metrics',()=>{
 assert.match(css,/\.m26-next-session-prep \.m26-next-session-loads article>div>strong\{[^}]*white-space:normal;[^}]*overflow-wrap:anywhere/u);
 assert.match(css,/\.m26-next-session-prep \.m26-next-session-loads article>span\{[^}]*overflow-wrap:anywhere/u);
});
test('NG06B navigation and native disclosures meet 48px targets and visible focus',()=>{
 assert.match(css,/\.m26-next-session-prep \.m26-next-session-actions>:is\(button,a\)\{[^}]*min-height:48px;min-width:48px/u);
 assert.match(css,/\.m26-next-session-prep :is\(\.m26-next-session-strength-detail,\.m26-prep-decision-history\)>summary\{[^}]*min-height:48px/u);
 assert.match(css,/\.m26-next-session-prep \.m26-next-session-actions>:is\(button,a\):focus-visible\{[^}]*outline:3px solid/u);
});
