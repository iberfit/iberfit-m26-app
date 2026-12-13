import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPeriodizationSnapshot,renderPeriodizationBoard,renderClientCycleGoal} from '../src/m26/planning/periodization-workbench.js';
import {buildReportCycleObjective,buildCycleFrequencyReview} from '../src/m26/workflows/report-cycle-objective.js';
import {projectCollectionsForRole} from '../src/m26/security/role-projection.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-12T15:00:00Z'),clientId='c1';
const cycle={id:'cy',clientId,status:'published',syncStatus:'clean',revision:1,publishedAt:'2026-11-29T12:00:00Z',startDate:'2026-11-30',endDate:'2026-12-27',name:'Fuerza',goal:'Entrenar con constancia',weeklyFrequency:2};
const plan={sessionId:'s',cycleId:'cy',blocks:[{type:'exercise',exerciseId:'sq'}]};
const ex=(id,day,extra={})=>({id,clientId,sessionId:'s',status:'completed',syncStatus:'clean',completedAt:day+'T15:00:00Z',planSnapshot:plan,...extra});
const executions=[ex('a','2026-11-30'),ex('b','2026-12-02'),ex('c','2026-12-04',{planSnapshot:{...plan,cycleId:'other'}}),ex('d','2026-12-08')];
const state=(rows=executions,cycles=[cycle],extra={})=>({collections:{trainingCycles:cycles,sessionExecutions:rows},...extra});
const period={start:cycle.startDate,end:'2026-12-12',now};
const snapshot=(s=state(),c=cycle)=>buildPeriodizationSnapshot(s,clientId,{cycle:c,now});
const identity={role:'client',id:'u',clientId};
const project=(rows)=>projectCollectionsForRole({trainingCycles:rows},identity).trainingCycles;
test('NG24 professional planning shares the canonical complete-week review and differentiates linked executions',()=>{
 const s=state();const snap=snapshot(s);const expected=buildReportCycleObjective(s,clientId,period).frequencyReview;
 assert.ok(expected);assert.deepEqual(snap.frequencyReview,expected);
 assert.deepEqual(expected.weeks.map(w=>[w.count,w.linkedCount,w.target]),[[3,2,2]]);
 const html=renderPeriodizationBoard(snap,{role:'coach'});
 assert.match(html,/data-m26-cycle-frequency-review/u);assert.match(html,/Semanas completas con frecuencia acreditada/u);assert.match(html,/No demuestra incumplimiento/u);
 assert.doesNotMatch(renderPeriodizationBoard(snap,{role:'client'}),/data-m26-cycle-frequency-review/u);
});
test('NG24 no professional review of a stale, unpublished, hidden or pending cycle',()=>{
 for(const c of [{...cycle,status:'draft'},{...cycle,visibleToClient:false},{...cycle,body:{client_visible:false}},{...cycle,syncStatus:'pending'},{...cycle,publishedAt:'2026-12-11T12:00:00Z'}]){
  assert.equal(snapshot(state(executions,[c]),c).frequencyReview,null);
 }
 assert.equal(snapshot(state(executions,[{...cycle,revision:2,weeklyFrequency:3}])).frequencyReview,null);
 assert.equal(snapshot(state(executions,[cycle],{pendingOperations:[{command:{entityId:'cy'}}]})).frequencyReview,null);
});
test('NG24 report goal must not include hidden or conflicting visibility aliases',()=>{
 for(const c of [{...cycle,visibleToClient:false},{...cycle,body:{visible_to_client:false}},{...cycle,visibleToClient:true,client_visible:false},{...cycle,published_to_client:false}])assert.equal(buildReportCycleObjective(state(executions,[c]),clientId,period),null);
});
test('NG24 client projection preserves only consistent bounded agreed frequency without private evidence',()=>{
 const c={...cycle,weekly_frequency:'2',privateNotes:'private',body:{weeklyFrequency:2,privateNotes:'private'}};
 const [p]=project([c]);assert.equal(p.weeklyFrequency,2);assert.equal(p.privateNotes,undefined);assert.equal(p.body,undefined);
 const s=buildPeriodizationSnapshot({identity,collections:{trainingCycles:[p]}},clientId,{cycle:p,now});
 assert.match(renderClientCycleGoal(s),/Frecuencia acordada:/u);assert.match(renderClientCycleGoal(s),/2 \/ semana/u);assert.equal(s.frequencyReview,null);
 for(const bad of [{...c,weekly_frequency:3},{...c,weeklyFrequency:'0x2'},{...c,weeklyFrequency:15},{...c,weeklyFrequency:false}])assert.equal(project([bad])[0].weeklyFrequency,undefined);
});
test('NG24 client cycle visibility does not resolve contradictions by first alias',()=>{
 for(const bad of [{...cycle,body:{status:'draft'}},{...cycle,visibleToClient:true,body:{visible_to_client:false}},{...cycle,body:{client_id:'c2'}},{...cycle,body:{published_to_client:false}}])assert.equal(project([bad]).length,0);
});
test('NG24 frequency rejects explicitly inconsistent completion, confirmation and status aliases',()=>{
 const rows=[ex('a','2026-12-01',{body:{completed_at:'2026-12-08T15:00:00Z'}}),ex('b','2026-12-02',{serverConfirmed:true,body:{server_confirmed:false}}),ex('c','2026-12-03',{body:{sync_status:'pending'}}),ex('d','2026-12-04',{body:{estado:'cancelada'}}),ex('e','2026-12-05')];
 const r=buildCycleFrequencyReview(state(rows),clientId,{cycleId:'cy',cycleStart:cycle.startDate,publicationDay:'2026-11-29',frequency:2,...period});assert.deepEqual(r.weeks.map(w=>[w.count,w.linkedCount]),[[1,1]]);assert.equal(r.met,0);
});
test('NG24 no linked evidence is not declared a missed goal',()=>{
 const snap=snapshot(state([ex('x','2026-12-01',{planSnapshot:{...plan,cycleId:'another'}})]));
 assert.equal(snap.frequencyReview.linkedMet,0);const html=renderPeriodizationBoard(snap,{role:'coach'});assert.match(html,/Sin ejecuciones vinculadas registradas/u);assert.doesNotMatch(html,/Objetivo incumplido/u);
});
test('NG24 new surface copy in all languages',()=>{
 for(const label of ['Frecuencia del ciclo · evidencia disponible','Semanas completas con frecuencia acreditada','Con vínculo explícito al ciclo','Sin ejecuciones vinculadas registradas','No demuestra incumplimiento ni logro deportivo.'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
});
test('NG24 same-revision contradictory copies never make frequency depend on arrival order',()=>{
 const a=ex('a','2026-12-01',{revision:1,serverConfirmed:true});
 for(const bad of [{...a,body:{server_confirmed:false}},{...a,body:{completed_at:'2026-12-08T15:00:00Z'}},{...a,body:{sync_status:'pending'}},{...a,body:{estado:'cancelada'}}])for(const rows of [[a,bad],[bad,a]]){
  const r=buildReportCycleObjective(state(rows),clientId,period).frequencyReview;assert.equal(r.weeks[0].count,0);
 }
 assert.equal(buildReportCycleObjective(state([a,{...a,body:{server_confirmed:true,completed_at:a.completedAt,sync_status:'clean',estado:'completed'}}]),clientId,period).frequencyReview.weeks[0].count,1);
});
