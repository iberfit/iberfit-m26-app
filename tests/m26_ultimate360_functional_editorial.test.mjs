import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bilateralEvidence,recoveryAxisTicks,recoveryObservations} from '../src/m26/workflows/iri-report-measurements.js';
import {renderMobilityMap,renderStrengthPatterns,renderEffortCurve} from '../src/m26/workflows/iri-report-visuals.js';
test('one bilateral evidence projection protects omitted and partial observations, signed values and real zero',()=>{
 assert.deepEqual(bilateralEvidence({skipped:true,leftBest:11,rightBest:7},0),{left:null,right:null,skipped:true,comparable:false,delta:null,showBars:false,max:10});
 assert.equal(bilateralEvidence({leftBest:0,rightBest:'8,5'},0).delta,8.5);
 assert.equal(bilateralEvidence({leftBest:-2.5,rightBest:3}).showBars,false);
 assert.equal(bilateralEvidence({leftBest:-2.5,rightBest:3}).delta,5.5);
 assert.equal(bilateralEvidence({leftBest:4}).delta,null);
 assert.match(renderMobilityMap({ankle:{leftBest:'8,5',rightBest:0}}),/Izquierda 8,5 cm/);
});
test('cardiac scale uses bounded regular ticks and never bridges missing readings',()=>{
 const g=recoveryObservations({restingHr:70,finalHr:150,twoMinuteHr:90});
 assert.deepEqual(recoveryAxisTicks(g),[60,80,100,120,140,160]);
 assert.equal(g.segments.length,0);
 const html=renderEffortCurve({restingHr:70,finalHr:150,twoMinuteHr:90});
 assert.equal((html.match(/class="iri-effort-axis"/g)||[]).length,6);
 assert.doesNotMatch(html,/<path /);
 for(const v of [1,10,100,299,300]){const g=recoveryObservations({finalHr:v});const t=recoveryAxisTicks(g);assert.equal(t[0],g.min);assert.equal(t.at(-1),g.max);assert.ok(t.every((x,i)=>i===0||x>t[i-1]));}
});
test('real protocol identifiers and decimal measurements remain human-readable',()=>{
 const h=renderStrengthPatterns({push:{variant:'knees-supported',repetitions:6,valid:true},trxRow:{handleHeightCm:'100,5',repetitions:5,valid:true}});
 assert.match(h,/Rodillas apoyadas/);assert.doesNotMatch(h,/knees-supported|NaN/);
});
test('official PDF uses identical bilateral and recovery contracts and suppresses stale omitted strength configuration',()=>{
 const path='iri-report-measurements.js';assert.equal(readFileSync('src/m26/workflows/'+path,'utf8'),readFileSync('supabase/functions/iberfit-iri-report-emission-v1/vendor/workflows/'+path,'utf8'));
 const edge=readFileSync('supabase/functions/iberfit-iri-report-emission-v1/index.ts','utf8');
 assert.match(edge,/pdfBilateralReading\(page,fonts,'Rodilla a pared',bilateralEvidence\(mobility.ankle,0\)/);
 assert.match(edge,/pdfBilateralReading\(page,fonts,'Flexión anterior sentado unilateral',bilateralEvidence\(mobility.posteriorChain\)/);
 assert.match(edge,/for\(const value of recoveryAxisTicks\(g\)\)/);
 assert.match(edge,/strength\?\.chairStand\?\.skipped\?null/);
 assert.match(edge,/!strength\?\.skipped&&!strength\?\.trxRow\?\.skipped&&strength\?\.trxRow\?\.handleHeightCm/);
});
