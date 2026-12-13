import test from 'node:test';
import assert from 'node:assert/strict';
import {computeProgressSummary} from '../src/m26/engagement/progress-engine.js';
import {buildPremiumReportPortfolio} from '../src/m26/workflows/report-workflow.js';
import {buildPeriodProgressEvidence} from '../src/m26/engagement/progress-hub.js';
const now=new Date('2026-12-12T12:00:00Z');
const row={exerciseId:'sq',setNumber:1,reps:10,loadKg:20,variantId:'v1',equipmentId:'bar',side:'bilateral',loadBasis:'total',loadUnit:'kg'};
const run=(id,date,results,extra={})=>({id,sessionId:'s1',clientId:'c1',status:'completed',syncStatus:'clean',completedAt:date+'T10:00:00Z',results,...extra});
const state=(a,b)=>({collections:{sessionExecutions:[a,b],checkins:[{id:'ch1',clientId:'c1',recordedAt:'2026-12-08T12:00:00Z',energy:7}]}});
const sum=(s)=>computeProgressSummary(s,'c1',{now,days:30,civilPeriod:true,reportEvidenceOnly:true});
const snap={sessionId:'s1',blocks:[{id:'b1',type:'exercise',exerciseId:'sq',sets:2}]};
const valid=(load=20)=>[{...row,blockId:'b1',loadKg:load},{...row,blockId:'b1',setNumber:2,loadKg:load}];
test('NG21 duplicate explicit series must not inflate recorded volume or create a trend',()=>{
 const s=state(run('a','2026-12-01',[row,{...row}]),run('b','2026-12-08',[{...row,loadKg:25},{...row,loadKg:25}]));
 assert.equal(sum(s).volume,null);assert.equal(sum(s).volumeDelta,null);
});
test('NG21 valid measured series survive a duplicated coordinate without certifying comparison',()=>{
 const s=state(run('a','2026-12-01',[row,{...row},{...row,setNumber:2}]),run('b','2026-12-08',[{...row,setNumber:2,loadKg:30}]));
 assert.equal(sum(s).volume,250);assert.equal(sum(s).volumeDelta,null);assert.equal(sum(s).volumeEvidence.partialSessions,1);
});
test('NG21 contradictory result aliases do not certify a volume or trend',()=>{
 const a=run('a','2026-12-01',[row],{set_results:[{...row,loadKg:100}]});
 const s=state(a,run('b','2026-12-08',[{...row,loadKg:30}]));
 assert.equal(sum(s).volume,300);assert.equal(sum(s).volumeDelta,null);
});
test('NG21 missing or skipped original series cannot certify session volume comparison',()=>{
 for(const extra of [{},{skippedSets:[{exerciseId:'sq',blockId:'b1',setNumber:2}]}]){
  const s=state(run('a','2026-12-01',valid().slice(0,1),{planSnapshot:snap,...extra}),run('b','2026-12-08',valid(25).slice(0,1),{planSnapshot:snap,...extra}));
  assert.equal(sum(s).volume,225);assert.equal(sum(s).volumeDelta,null);assert.equal(sum(s).volumeEvidence.partialSessions,2);
  assert.ok(!buildPeriodProgressEvidence(s,'c1',{now,days:30}).some(x=>x.id==='volume'));
 }
});
test('NG21 complete original series still support an observed volume comparison',()=>{
 const s=state(run('a','2026-12-01',valid(),{planSnapshot:snap}),run('b','2026-12-08',valid(25),{planSnapshot:snap}));
 assert.equal(sum(s).volume,450);assert.equal(sum(s).volumeDelta,25);assert.equal(sum(s).volumeEvidence.completeSessions,2);
});
test('NG21 different original group structures cannot authorize direct volume comparison',()=>{
 const other={sessionId:'s1',blocks:[{id:'b1',type:'circuito',exerciseIds:['sq'],rounds:2}]};
 const s=state(run('a','2026-12-01',valid(),{planSnapshot:snap}),run('b','2026-12-08',valid(25),{planSnapshot:other}));
 assert.equal(sum(s).volume,450);assert.equal(sum(s).volumeDelta,null);
});
test('NG21 period count is not a claim of complete history or a completed current day',()=>{
 const s=state(run('a','2026-11-01',[row]),run('b','2026-12-08',[row]));
 const report=buildPremiumReportPortfolio(s,'c1',{now}).find(x=>x.id==='monthly');
 const e=report.evidence.find(x=>x.label==='Periodo anterior equivalente');
 assert.match(e.text,/historial disponible/);assert.match(e.text,/día de corte.*en curso/);assert.match(report.conclusions,/historial disponible/);
});
test('NG21 a confirmed session with no usable load prevents full period comparison',()=>{
 const s=state(run('a','2026-12-01',[row]),run('b','2026-12-08',[{...row,loadKg:30}]));
 s.collections.sessionExecutions.push(run('c','2026-12-10',[{...row,loadKg:null}]));
 assert.equal(sum(s).volume,250);assert.equal(sum(s).volumeEvidence.unmeasuredSessions,1);assert.equal(sum(s).volumeDelta,null);
});
test('NG21 all comparison timestamps must be distinct, not just the group boundary',()=>{
 const s=state(run('a','2026-12-01',[row]),run('b','2026-12-01',[{...row,loadKg:30}]));
 s.collections.sessionExecutions.push(run('c','2026-12-10',[row]));
 assert.equal(sum(s).volumeDelta,null);assert.equal(sum(s).comparableVolumeSeries.length,0);
});
test('NG21 separate explicit block coordinates remain descriptive work',()=>{
 const rows=[{...row,blockId:'first'},{...row,blockId:'second'}];
 const s=state(run('a','2026-12-01',rows),run('b','2026-12-08',rows));
 assert.equal(sum(s).volume,400);
});
test('NG21 an explicitly measured partial zero stays zero rather than disappearing',()=>{
 const s=state(run('a','2026-12-01',[{...row,loadKg:0},{...row,setNumber:2,loadKg:null}]),run('b','2026-12-08',[{...row,loadKg:null}]));
 assert.equal(sum(s).volume,0);assert.equal(sum(s).volumeEvidence.partialSessions,1);assert.equal(sum(s).volumeEvidence.unmeasuredSessions,1);
});
test('NG21 legacy report volume evidence states the missing original coverage',()=>{
 const s=state(run('a','2026-12-01',[row]),run('b','2026-12-08',[{...row,loadKg:25}]));
 const e=buildPeriodProgressEvidence(s,'c1',{now,days:30}).find(x=>x.id==='volume');
 assert.match(e.evidence,/cobertura de la prescripción original no acreditada/);assert.equal(e.quality,'limitada');
});
test('NG21 report preview carries the same comparison boundary as the draft',async()=>{
 const {buildEvolutionReportHtml}=await import('../src/m26/workflows/evolution-report-document.js');
 const s=state(run('a','2026-11-01',[row]),run('b','2026-12-08',[row]));
 const report=buildPremiumReportPortfolio(s,'c1',{now}).find(x=>x.id==='monthly');
 const html=buildEvolutionReportHtml({report});assert.match(html,/historial disponible; el día de corte puede estar aún en curso/);
});
test('NG21 coverage label is shared and translated in four languages',async()=>{
 const {recordedVolumeCoverageLabel}=await import('../src/m26/engagement/progress-engine.js');
 const {iberfitSurfaceTranslate}=await import('../src/m26/ui/i18n-surface.js');
 const label=recordedVolumeCoverageLabel({volumeEvidence:{recordedSessions:2,partialSessions:1,unmeasuredSessions:1}});
 assert.equal(label,'2 de 3 sesiones con volumen registrado · registro parcial: 1');
 for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
});
