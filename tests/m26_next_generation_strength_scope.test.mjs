import test from 'node:test';
import assert from 'node:assert/strict';
import {computeProgressSummary} from '../src/m26/engagement/progress-engine.js';
import {buildPeriodProgressEvidence} from '../src/m26/engagement/progress-hub.js';
import {renderProgressRoute} from '../src/m26/modules/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-12T12:00:00Z');
const strength={id:'b1',type:'exercise',exerciseId:'sq',sets:2,measurementProfile:'strength'};
const cardio={id:'b2',type:'exercise',exerciseId:'run',sets:1,measurementProfile:'endurance'};
const set=(n,loadKg=20)=>({blockId:'b1',exerciseId:'sq',setNumber:n,reps:10,loadKg,loadBasis:'total',variantId:'standard',equipmentId:'bar',side:'bilateral',loadUnit:'kg'});
const run=(id,date,load=20,extra={})=>({id,clientId:'c1',sessionId:'s',status:'completed',syncStatus:'clean',completedAt:date+'T10:00:00Z',planSnapshot:{sessionId:'s',blocks:[strength,cardio]},results:[set(1,load),set(2,load),{blockId:'b2',exerciseId:'run',setNumber:1,seconds:1200,distanceKm:3,reps:10,loadKg:100,loadBasis:'total'}],...extra});
const state=records=>({collections:{sessionExecutions:records}});
const sum=records=>computeProgressSummary(state(records),'c1',{now,days:30,civilPeriod:true});
const a=()=>run('a','2026-12-01'), b=()=>run('b','2026-12-08',25);
test('strength subset in mixed workouts compares measured original strength only; cardio omission does not fabricate incomplete strength',()=>{
 const x=a(),y=b();y.results.pop();const s=sum([x,y]);assert.equal(s.volumeDelta,null);assert.equal(s.strengthVolume.volume,450);assert.equal(s.strengthVolume.volumeDelta,25);assert.equal(s.strengthVolume.plannedSets,4);assert.equal(s.strengthVolume.measuredSets,4);assert.equal(s.strengthVolume.eligibleSessions,2);assert.equal(s.strengthVolume.volumeEvidence.comparableSessions,2);
});
test('missing, skipped, duplicated or contradictory strength series block comparison; known work remains',()=>{
 for(const mode of ['missing','skip','duplicate','contradiction']){const x=a(),y=b();y.results.splice(1,1);if(mode==='skip')y.skippedSets=[{blockId:'b1',exerciseId:'sq',setNumber:2}];if(mode==='duplicate')y.results.push({...y.results[0]});if(mode==='contradiction')y.results.push({...set(2,25),weightKg:90});const g=sum([x,y]).strengthVolume;assert.equal(g.plannedSets,4);assert.ok(g.measuredSets<4);assert.equal(g.volumeDelta,null);}
});
test('unknown, non-total, contradictory context and mismatched profile cannot certify a strength trend',()=>{
 for(const patch of [{loadBasis:'per-hand'},{loadBasis:'assistance'},{load_basis:'per-hand'},{variantId:null},{equipmentId:'other'}]){const y=b();Object.assign(y.results[0],patch);assert.equal(sum([a(),y]).strengthVolume.volumeDelta,null);}
 const y=b();y.planSnapshot={...y.planSnapshot,queue:[{blockId:'b1',exerciseId:'sq',sets:2,prescription:{measurementProfile:'endurance'}}]};assert.equal(sum([a(),y]).strengthVolume.volumeDelta,null);
});
test('pure cardio and legacy records do not enter the strength denominator; unknown coverage explicit',()=>{
 const cardioOnly=run('c','2026-12-09',20,{planSnapshot:{sessionId:'s',blocks:[cardio]},results:[{blockId:'b2',exerciseId:'run',setNumber:1,seconds:1200,distanceKm:3}]});const legacy=run('d','2026-12-10',20,{planSnapshot:null});const g=sum([a(),b(),cardioOnly,legacy]).strengthVolume;assert.equal(g.eligibleSessions,2);assert.equal(g.unclassifiedSessions,1);assert.equal(g.volumeDelta,25);assert.equal(sum([cardioOnly]).strengthVolume.eligibleSessions,0);
});
test('owner, revision and pending truth apply before strength projection',()=>{
 const records=[a(),b(),run('c','2026-12-09',999,{clientId:'other'}),run('d','2026-12-10',999,{syncStatus:'pending'}),run('a','2026-12-01',20,{revision:2,syncStatus:'pending'})];const g=sum(records).strengthVolume;assert.equal(g.eligibleSessions,1);assert.equal(g.volume,500);assert.equal(g.volumeDelta,null);
});
test('extra strength sets and ambiguous unknown profiles prevent original strength comparison',()=>{
 const y=b();y.results.push(set(3,25));assert.equal(sum([a(),y]).strengthVolume.volumeDelta,null);
 const x=b();x.planSnapshot={...x.planSnapshot,blocks:[strength,{...cardio,measurementProfile:undefined}]};assert.equal(sum([a(),x]).strengthVolume.volumeDelta,null);
});
test('strength evidence and both role views distinguish scoped comparison from global volume',()=>{
 const y=b();y.results.pop();const s=sum([a(),y]);const e=buildPeriodProgressEvidence(state([a(),y]),'c1',{now,days:30}).find(row=>row.id==='strength-volume');assert.match(e.evidence,/25%/);assert.match(e.evidence,/no equivale/);for(const role of ['client','coach']){const html=renderProgressRoute({role,serviceKind:'training',summary:s,timeline:[],alerts:[],signal:{label:'Seguimiento',level:'normal'}});assert.match(html,/data-m26-strength-evolution/);assert.match(html,/4 de 4 series de fuerza/);assert.match(html,/\+25%/);}
 for(const language of ['en','fr','pt'])for(const label of ['Fuerza · carga externa total','4 de 4 series de fuerza con carga total y repeticiones'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
});
test('changed repetition scheme, tempo or rest does not silently compare protocols',()=>{
 for(const change of [{reps:'5'},{tempo:'3010'},{restSeconds:120}]){const y=b();y.planSnapshot={...y.planSnapshot,blocks:[{...strength,...change},cardio]};assert.equal(sum([a(),y]).strengthVolume.volumeDelta,null);}
});
test('report editorial uses scoped strength evidence without claiming improved performance',async()=>{
 const {buildPremiumReportPortfolio}=await import('../src/m26/workflows/report-workflow.js');const y=b();y.results.pop();const r=buildPremiumReportPortfolio(state([a(),y]),'c1',{now}).find(r=>r.id==='monthly');assert.match(r.conclusions,/25%/);assert.match(r.conclusions,/no equivale/i);assert.match(r.recommendations,/técnica y el esfuerzo/);
});
test('original queue protocol differences or contradictions do not certify comparison',()=>{
 const queue=(restSeconds)=>[{blockId:'b1',exerciseId:'sq',sets:2,prescription:{measurementProfile:'strength',restSeconds}},{blockId:'b2',exerciseId:'run',sets:1,prescription:{measurementProfile:'endurance'}}];
 const x=a(),y=b();x.planSnapshot={...x.planSnapshot,queue:queue(60)};y.planSnapshot={...y.planSnapshot,queue:queue(120)};assert.equal(sum([x,y]).strengthVolume.volumeDelta,null);y.planSnapshot={...y.planSnapshot,queue:queue(60)};assert.equal(sum([x,y]).strengthVolume.volumeDelta,25);y.planSnapshot={...y.planSnapshot,blocks:[{...strength,restSeconds:120},cardio]};assert.equal(sum([x,y]).strengthVolume.volumeDelta,null);
});
