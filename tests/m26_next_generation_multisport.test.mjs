import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPeriodSportProjection,buildPostSessionSportEvidence} from '../src/m26/workflows/report-sport-evidence.js';
import {computeProgressSummary} from '../src/m26/engagement/progress-engine.js';
import {renderProgressRoute} from '../src/m26/modules/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const owner='c1',now=new Date('2026-12-12T12:00:00Z');
const row=(id,extra={})=>({id,clientId:owner,status:'completed',syncStatus:'clean',completedAt:'2026-12-10T12:00:00Z',sport:'running',distanceKm:5,durationSeconds:1500,...extra});
const project=records=>buildPeriodSportProjection(records,{clientId:owner});
const state=records=>({collections:{sessionExecutions:records},pendingOperations:[],conflicts:[],rejectedOperations:[]});
test('legacy aliases and nested metric contradictions do not manufacture distance',()=>{
 for(const r of [row('a',{actualDistanceKm:4}),row('a',{metrics:{distanceKm:4}}),row('a',{body:{distanceKm:4}}),row('a',{distanceM:12}),row('a',{actualDistanceKm:'5'})]){
  assert.deepEqual(project([r]).summary,[]);assert.ok(!buildPostSessionSportEvidence(r,{clientId:owner}).some(x=>/Distancia|Ritmo/.test(x.label)));
 }
});
test('duration contradiction preserves distance but excludes paired pace',()=>{
 const r=row('a',{metrics:{durationSeconds:1200}});const [g]=project([r]).summary;assert.equal(g.metres,5000);assert.equal(g.pairedRows,0);assert.ok(!buildPostSessionSportEvidence(r,{clientId:owner}).some(x=>/Duración|Ritmo/.test(x.label)));
});
test('sport alias contradiction and mixed label do not attribute distance to a discipline',()=>{
 for(const r of [row('a',{modality:'swimming'}),row('a',{sport:'running swimming'}),row('a',{sport:'mixed running'})])assert.deepEqual(project([r]).summary,[]);
});
test('same revision contradictory totals isolated in either order; newer pending suppresses older',()=>{
 const a=row('a',{revision:1}),b=row('a',{revision:1,distanceKm:8});
 assert.deepEqual(project([a,b]).summary,[]);assert.deepEqual(project([b,a]).summary,[]);
 assert.deepEqual(project([a,{...b,revision:2,syncStatus:'pending'}]).summary,[]);
 assert.equal(project([a,a]).summary[0].metres,5000);
 assert.equal(project([a,{...b,revision:2}]).summary[0].metres,8000);
 assert.equal(computeProgressSummary(state([a,b]),owner,{now}).sportSummary.length,0);
});
test('contradictory owner aliases excluded even when body owner matches',()=>{
 assert.deepEqual(project([row('a',{client_id:'c2',body:{clientId:owner}})]).summary,[]);
});
test('original empty result list cannot be replaced by a session total',()=>{
 const r=row('a',{sessionId:'s',planSnapshot:{sessionId:'s',blocks:[{type:'exercise',exerciseId:'run',name:'Carrera suave',sets:1}]},results:[]});
 assert.deepEqual(project([r]).summary,[]);assert.deepEqual(buildPostSessionSportEvidence(r,{clientId:owner}),[]);
});
test('progress exposes per-discipline recorded distance and paired pace without device data or fabricated zero',async()=>{
 const {recordedSportCards}=await import("../src/m26/engagement/progress-engine.js");
 const records=[row('a'),row('b',{durationSeconds:null,distanceKm:2}),row('c',{sport:'swimming',distanceKm:1,durationSeconds:1800}),row('foreign',{clientId:'c2'}),row('pending',{syncStatus:'pending'}),row('old',{completedAt:'2025-01-01T12:00:00Z'})];
 const summary=computeProgressSummary(state(records),owner,{now});const cards=recordedSportCards(summary);
 assert.equal(summary.sportSummary.length,2);assert.equal(cards[0].value,'7 km');assert.match(cards[0].note,/5:00 min\/km/);assert.match(cards[0].note,/1 de 2/);assert.equal(cards[1].value,'1000 m');assert.match(cards[1].note,/3:00 min\/100 m/);
 assert.deepEqual(recordedSportCards(computeProgressSummary(state([]),owner,{now})),[]);
 const html=renderProgressRoute({role:'coach',summary,timeline:[],alerts:[],signal:{label:'Seguimiento',level:'normal'}});assert.match(html,/Distancia por disciplina/);assert.match(html,/7 km/);assert.match(html,/1000 m/);
 for(const language of ['en','fr','pt'])for(const s of [cards[0].label,cards[0].note,'Distancia por disciplina'])assert.notEqual(iberfitSurfaceTranslate(s,{language}),s);
});
