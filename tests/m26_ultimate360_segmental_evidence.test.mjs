import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeFirstSessionDraft,flattenFirstSessionDraft,confirmedFirstSessionDraft} from '../src/m26/workflows/iri-first-session.js';
import {segmentalReportView,normalizeSegmentalForm,SEGMENTAL_REGIONS,SEGMENTAL_FIELDS,segmentalFieldName} from '../src/m26/workflows/iri-report-measurements.js';
import {buildIriReportHtml} from '../src/m26/workflows/iri-report-document.js';
const current={id:'DEMO'};
const raw={weightKg:'70',bodyCompositionMethod:'bioimpedancia-segmental',bodyCompositionDevice:'Equipo sintético',segmental_rightArm_muscleKg:'2.3',segmental_leftArm_muscleKg:'2.4',segmental_trunk_fatKg:'11.1',segmental_trunk_fatReferencePercent:'192.5',segmental_leftLeg_fatKg:'0'};
const draft=()=>normalizeFirstSessionDraft(raw,current,'DEMO');
test('explicit segmental values round trip and retain zero, reference percentages and side identity',()=>{
 const d=draft();assert.equal(d.bodyComposition.segmental.rightArm.muscleKg,2.3);assert.equal(d.bodyComposition.segmental.trunk.fatReferencePercent,192.5);assert.equal(d.bodyComposition.segmental.leftLeg.fatKg,0);
 assert.deepEqual(normalizeFirstSessionDraft(flattenFirstSessionDraft(d),current,'DEMO').bodyComposition.segmental,d.bodyComposition.segmental);
 assert.deepEqual(confirmedFirstSessionDraft({id:'DEMO',body:{bodyComposition:d.bodyComposition}},'DEMO').bodyComposition.segmental,d.bodyComposition.segmental);
 const edited=normalizeFirstSessionDraft({...flattenFirstSessionDraft(d),segmental_rightArm_muscleKg:''},{id:'DEMO',body:{bodyComposition:d.bodyComposition}},'DEMO');assert.equal(edited.bodyComposition.segmental.rightArm,undefined);
});
test('legacy, skipped, unknown and malformed values never create a segmental report',()=>{
 assert.equal(normalizeFirstSessionDraft({weightKg:'70'},current,'DEMO').bodyComposition.segmental,undefined);
 assert.deepEqual(segmentalReportView({skipped:true,segmental:draft().bodyComposition.segmental}),[]);
 assert.deepEqual(normalizeSegmentalForm({segmental_rightArm_muscleKg:' ',segmental_leftArm_muscleKg:'1e2',segmental_trunk_fatKg:'-1',segmental_leftLeg_fatReferencePercent:true,segmental_rightLeg_muscleKg:'351',segmental_unknown_muscleKg:'12'}),{});
 assert.deepEqual(segmentalReportView({segmental:{__proto__:{rightArm:{muscleKg:'bad'}},rightArm:{fatKg:{}}}}),[]);
});
test('browser reports use the same optional structured evidence, flag inconsistent mass and never expose notes',()=>{
 const d=draft();const b={...d.bodyComposition,notes:'PRIVATE_TOKEN',segmental:{...d.bodyComposition.segmental,rightLeg:{muscleKg:99}}};const h=buildIriReportHtml({draft:{...d,bodyComposition:b},variant:'client'});
 const part=h.match(/<section class="iri-segmental"[\s\S]*?<\/section>/u)?.[0];assert.ok(part);assert.match(part,/2,3 kg/);assert.match(part,/192,5 %/);assert.match(part,/0,0 kg/);assert.match(part,/masa segmental superior al peso/);assert.match(part,/Brazo derecho/);assert.match(part,/Brazo izquierdo/);assert.match(part,/iri-segment-review/);assert.doesNotMatch(part,/PRIVATE_TOKEN/);assert.doesNotMatch(part,/\sstyle="/u);
 const coach=buildIriReportHtml({draft:d,variant:'coach'});assert.match(coach,/data-iri-segmental-report/);assert.doesNotMatch(buildIriReportHtml({draft:{...d,bodyComposition:{...b,skipped:true}},variant:'client'}),/data-iri-segmental-report/);
});
test('both Edge and browser normalization are byte-identical; both official PDF audiences use the segmental page',()=>{
 for(const file of ['iri-report-measurements.js','iri-first-session.js','iri-protocol-catalog.js','iri-evidence-engine.js'])assert.equal(readFileSync('src/m26/workflows/'+file,'utf8'),readFileSync('supabase/functions/iberfit-iri-report-emission-v1/vendor/workflows/'+file,'utf8'));
 const edge=readFileSync('supabase/functions/iberfit-iri-report-emission-v1/index.ts','utf8');assert.equal((edge.match(/pdfSegmentalPage\(page,fonts,/gu)||[]).length,2);assert.match(edge,/page.drawSvgPath\(path/);
 const form=readFileSync('src/m26/modules/route-render.js','utf8'),controller=readFileSync('src/m26/app/workflow-controller.js','utf8');assert.match(form,/data-iri-segmental/);assert.match(controller,/SEGMENTAL_REGIONS.flatMap/);
 assert.equal(new Set(SEGMENTAL_REGIONS.flatMap(([k])=>SEGMENTAL_FIELDS.map(f=>segmentalFieldName(k,f)))).size,20);
});
