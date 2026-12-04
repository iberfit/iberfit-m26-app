import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {recoveryObservations,bodyMeasurements,measuredNumber,recoveryDeltaEvidence,recoveryReportView} from '../src/m26/workflows/iri-report-measurements.js';
import {renderEffortCurve,renderMobilityMap,mobilitySideValues,renderStrengthPatterns,renderPhotogrammetryReport} from '../src/m26/workflows/iri-report-visuals.js';
import {__iriReportInternals} from '../src/m26/workflows/iri-report-document.js';
test('shared IRI measurement contract parity',()=>assert.equal(readFileSync('src/m26/workflows/iri-report-measurements.js','utf8'),readFileSync('supabase/functions/iberfit-iri-report-emission-v1/vendor/workflows/iri-report-measurements.js','utf8')));
test('recovery phases and missing minutes are never connected',()=>{
 const g=recoveryObservations({restingHr:70,finalHr:150,twoMinuteHr:100});
 assert.deepEqual(g.points.map(p=>p.index),[0,1,3]);assert.equal(g.segments.length,0);
 assert.equal(recoveryObservations({finalHr:150,oneMinuteHr:110,twoMinuteHr:100}).segments.length,2);
 assert.equal(recoveryObservations({skipped:true,finalHr:150,oneMinuteHr:110}).points.length,0);
 assert.equal(recoveryObservations({finalHr:'0x80',oneMinuteHr:0,twoMinuteHr:999}).points.length,0);
 const html=renderEffortCurve({restingHr:70,finalHr:150,twoMinuteHr:100});assert.doesNotMatch(html,/<path /);assert.match(html,/1 min/);
});
test('body composition does not conflate muscle and lean mass or fabricate skipped results',()=>{
 const b=bodyMeasurements({weightKg:80,bodyFatPercent:25,muscleMassKg:30,leanMassKg:95});
 assert.equal(b.fatMassKg,20);assert.equal(b.leanMassKg,60);assert.equal(b.muscleMassKg,30);assert.equal(b.leanMassDerived,true);
 assert.equal(bodyMeasurements({weightKg:80,muscleMassKg:30}).leanMassKg,null);
 assert.equal(bodyMeasurements({skipped:true,weightKg:80,bodyFatPercent:25}).weightKg,null);
 assert.equal(bodyMeasurements({bodyFatPercent:101,weightKg:'0x50'}).bodyFatPercent,null);
 assert.equal(measuredNumber('8,5'),8.5);assert.equal(measuredNumber(false),null);
});
test('Elite body composition exposes contradictory measured compartments without deriving from inconsistent inputs',()=>{
 const a=bodyMeasurements({weightKg:80,bodyFatPercent:25,fatMassKg:32});assert.equal(a.fatConflict,true);assert.equal(a.fatMassKg,32);assert.equal(a.leanMassKg,null);
 const b=bodyMeasurements({weightKg:80,bodyFatPercent:25,leanMassKg:50});assert.equal(b.leanConflict,true);assert.equal(b.leanMassKg,60);assert.equal(b.leanMassDerived,true);
 assert.equal(bodyMeasurements({weightKg:80,bodyFatPercent:25,fatMassKg:20.2}).fatConflict,false);
});


test('IRI bilateral displays observed signed values, distinguishes missing and skipped, and preserves real zero',()=>{
 assert.deepEqual(mobilitySideValues({leftBest:'8,5',rightBest:0},0),{left:8.5,right:0,skipped:false});
 assert.deepEqual(mobilitySideValues({skipped:true,leftBest:9,rightBest:10},0),{left:null,right:null,skipped:true});
 assert.deepEqual(mobilitySideValues({leftBest:-2,rightBest:'0x10'},0),{left:null,right:null,skipped:false});
 const html=renderMobilityMap({ankle:{leftBest:0,rightBest:8},posteriorChain:{leftBest:'-2,5',rightBest:3}});
 assert.match(html,/Izquierda 0,0 cm/u);assert.match(html,/w-pct-0/u);
 assert.match(html,/Izquierda -2,5 cm/u);assert.match(html,/Diferencia observada: 5,5 cm/u);
 assert.equal((html.match(/class="iri-bilateral-axis"/gu)||[]).length,1);
 const missing=renderMobilityMap({ankle:{skipped:true,leftBest:9,rightBest:10},posteriorChain:{leftBest:2}});
 assert.doesNotMatch(missing,/class="iri-bilateral-axis"|9,0 cm|10,0 cm/u);
 assert.match(missing,/Prueba no realizada/u);assert.match(missing,/Derecha Sin medición/u);
});


test('IRI strength preserves both lower-body protocols, labels invalid results and never renders skipped values',()=>{
 const html=renderStrengthPatterns({chairStand:{repetitions:12,valid:false},squat60:{repetitions:32,valid:true},push:{repetitions:0,valid:true},trxRow:{repetitions:11},core:{frontPlankSeconds:35}});
 assert.match(html,/data-strength-state="invalid"><span>Silla · 30 s<\/span><strong>12 rep<\/strong>/u);
 assert.match(html,/Prueba no válida/u);
 assert.match(html,/data-strength-state="observed"><span>Sentadilla libre · 60 s<\/span><strong>32 rep/u);
 assert.match(html,/<strong>0 rep<\/strong>/u);
 assert.match(html,/Validez no registrada/u);
 assert.match(html,/<strong>35 s<\/strong>/u);
 const skipped=renderStrengthPatterns({skipped:true,chairStand:{repetitions:12},push:{repetitions:25},core:{frontPlankSeconds:35}});
 assert.doesNotMatch(skipped,/12 rep|25 rep|35 s/u);
 assert.equal((skipped.match(/data-strength-state="skipped"/gu)||[]).length,4);
});
test('IRI technical body graph shares the normalized measurement contract',()=>{
 const {compositionDonut}=__iriReportInternals;
 assert.match(compositionDonut({bodyFatPercent:'25,5'}),/25,5%/u);
 assert.doesNotMatch(compositionDonut({skipped:true,bodyFatPercent:25}),/donut-value/u);
});


test('omitted strength observation retains explicit label and actual reason, not stale configuration',()=>{
 const html=renderStrengthPatterns({push:{skipped:true,skipReason:'Dolor de muñeca',variant:'knees',repetitions:12}});
 assert.match(html,/Empuje · no realizado/u);
 assert.match(html,/Dolor de muñeca/u);
 assert.doesNotMatch(html,/12 rep|Rodillas apoyadas/u);
 const all=renderStrengthPatterns({skipped:true,skipReason:'Evaluación aplazada',push:{variant:'knees',repetitions:12}});
 assert.match(all,/Evaluación aplazada/u);
 assert.doesNotMatch(all,/12 rep|Rodillas apoyadas/u);
});


test('recovery delta evidence distinguishes legacy, observed zero and discordance',()=>{
 assert.deepEqual(recoveryDeltaEvidence({deltaOneMinute:40}),{value:40,verified:false,conflict:false});
 assert.deepEqual(recoveryDeltaEvidence({finalHr:140,oneMinuteHr:140}),{value:0,verified:true,conflict:false});
 assert.deepEqual(recoveryDeltaEvidence({finalHr:140,oneMinuteHr:145}),{value:-5,verified:true,conflict:false});
 assert.deepEqual(recoveryDeltaEvidence({finalHr:140,oneMinuteHr:110,deltaOneMinute:31}),{value:null,verified:false,conflict:true});
 assert.equal(recoveryDeltaEvidence({skipped:true,finalHr:140,oneMinuteHr:110}).value,null);
});


test('SIGNATURE recovery view suppresses contradictory deltas without mutating evidence',()=>{
 const raw={finalHr:150,oneMinuteHr:110,deltaOneMinute:99,twoMinuteHr:100};const view=recoveryReportView(raw);
 assert.equal(view.deltaOneMinute,null);assert.equal(view.deltaTwoMinute,50);assert.equal(view.recoveryEvidenceNote,'conflict');assert.equal(raw.deltaOneMinute,99);
 assert.equal(recoveryReportView({deltaOneMinute:20}).recoveryEvidenceNote,'legacy-unverified');
});
test('SIGNATURE photo renderer respects blocked permission and rejects out-of-frame landmarks',()=>{
 const report={photos:[{view:'front',url:'https://example.invalid/private.jpg',widthPx:100,heightPx:100}],landmarks:{front:{shoulderLeft:{x:-1,y:.5},shoulderRight:{x:.5,y:.5}}}};
 assert.doesNotMatch(renderPhotogrammetryReport({...report,photosAllowed:false}),/private\.jpg/u);
 assert.doesNotMatch(renderPhotogrammetryReport({...report,reason:'consent'}),/private\.jpg/u);
 const html=renderPhotogrammetryReport(report);assert.equal((html.match(/<circle /gu)||[]).length,1);assert.doesNotMatch(html,/<line /u);
});
