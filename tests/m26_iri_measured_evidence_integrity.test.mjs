import test from 'node:test';
import assert from 'node:assert/strict';
import {coreDomainCoverage,__iriFirstSessionInternals} from '../src/m26/workflows/iri-first-session.js';
import {buildIriProtocolRecords} from '../src/m26/workflows/iri-protocol-catalog.js';
import {validateIriDraft,computeDeltaFc} from '../src/m26/workflows/iri-workflow.js';
import {buildIriPhotogrammetryDecisionSupport} from '../src/m26/workflows/iri-evidence-engine.js';

test('Missing values, empty whitespace and boolean metadata never count as IRI measurements',()=>{
  for(const value of [undefined,null,'','   ',false,true,[],{},'0x10',NaN,Infinity]){
    assert.equal(__iriFirstSessionInternals.num(value),null);
  }
  assert.equal(__iriFirstSessionInternals.num('0'),0);
  assert.equal(__iriFirstSessionInternals.num('12,5'),12.5);
  const coverage=coreDomainCoverage({mobility:{ankle:{},posteriorChain:{}},strength:{chairStand:{valid:true}},cardio:{valid:true,protocol:'1msts-standard',durationSeconds:60}});
  assert.equal(coverage.measured,0);
  assert.equal(coverage.bodyCompositionRecorded,false);
  assert.equal(coverage.complete,false);
  const legacy=validateIriDraft({clientId:'qa',assessmentDate:'2026-12-25',sexForNorms:'female',bodyComposition:{skipped:false},strengthPatterns:{squat:{valid:true}},stepFinalHr:' ',stepOneMinuteHr:false});
  assert.equal(legacy.ok,false);
  assert.throws(()=>computeDeltaFc(null,90),/HR_REQUIRED/);
});
test('Actual measured zero remains data, while partial bilateral measurements do not count as a complete domain',()=>{
  const one=coreDomainCoverage({mobility:{ankle:{leftBest:0}},strength:{chairStand:{valid:true,repetitions:0}}});
  assert.equal(one.states.mobility,false);
  assert.equal(one.states.strength,true);
  const two=coreDomainCoverage({mobility:{ankle:{leftBest:0,rightBest:2}},strength:{chairStand:{valid:true,repetitions:0}}});
  assert.equal(two.states.mobility,true);
  assert.equal(two.complete,true);
});
test('Sparse assessment does not manufacture a valid protocol or a configuration',()=>{
  const records=buildIriProtocolRecords();
  assert.ok(records.length>0);
  assert.equal(records.some(r=>r.valid||r.normEligible||r.trackingComparable),false);
  assert.equal(records.some(r=>r.configuration.includes('undefined')),false);
  const partial=buildIriProtocolRecords({mobility:{ankle:{leftTrials:[null,' ',false],rightTrials:[0]}},strength:{chairStand:{valid:true,repetitions:0,chairHeightCm:44}}});
  assert.equal(partial.find(r=>r.testId==='weight-bearing-lunge'&&r.side==='left').valid,false);
  assert.equal(partial.find(r=>r.testId==='weight-bearing-lunge'&&r.side==='right').valid,true);
  assert.equal(partial.find(r=>r.testId==='chair-stand-30s').valid,true);
});
test('Missing photo measurement cannot be compared with real contralateral measurement',()=>{
  const quality={level:'completa',validated:true};
  const missing=buildIriPhotogrammetryDecisionSupport({quality,measurements:{metrics:[{id:'left.headOffset',value:null},{id:'right.headOffset',value:5}]}});
  assert.equal(missing.findings.some(r=>r.id==='lateral-view-difference'),false);
  const real=buildIriPhotogrammetryDecisionSupport({quality,measurements:{metrics:[{id:'left.headOffset',value:0},{id:'right.headOffset',value:5}]}});
  assert.equal(real.findings.some(r=>r.id==='lateral-view-difference'),true);
});

test('Field preparation is part of the existing editable IRI and never exposed to read-only clients',async()=>{
  const {renderIriRoute}=await import('../src/m26/modules/route-render.js');
  const editable=renderIriRoute({canEdit:true});
  const plan=editable.match(/<details class="m26-iri-field-plan" data-iri-field-plan>[\s\S]*?<\/details>/)?.[0];
  assert.ok(plan);
  assert.equal((plan.match(/<li>/g)||[]).length,7);
  assert.match(plan,/90–105 min/);
  assert.equal((editable.match(/data-iri-field-plan/g)||[]).length,1);
  assert.doesNotMatch(renderIriRoute({canEdit:false}),/data-iri-field-plan/);
});
