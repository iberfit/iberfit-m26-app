import test from 'node:test';
import assert from 'node:assert/strict';
import {renderEvolutionReportPdf,M44_ACCEPTED_REPLAY_TEMPLATES} from '../supabase/functions/iberfit-evolution-report-emission-v1/pdf-renderer.js';
import {narrativeReport} from '../qa/visual/ultimate360-editorial-narrative-fixture.mjs';
const sourceFor=(scenario='dense')=>({...narrativeReport(scenario),reportId:'11111111-1111-4111-8111-111111111111',reportType:'weekly',clientName:'Persona sintética',activitySeries:[]});
async function render(source){
 const pages=[],font={widthOfTextAtSize:(t,size)=>Array.from(t).reduce((n,c)=>n+(c==='W'?1:.55)*size,0)};
 const pdfLib={PDFDocument:{create:async()=>({registerFontkit(){},embedFont:async()=>font,addPage:()=>{const p={text:[],rect:[]};pages.push(p);return {drawRectangle(o){p.rect.push(o)},drawLine(){},drawText(t,o){p.text.push({t,...o})}}},setTitle(){},setCreator(){},setProducer(){},setSubject(){},setCreationDate(){},save:async()=>new Uint8Array(2048)})},StandardFonts:{},rgb:(...v)=>v.join(',')};
 const f=new Uint8Array(1001);f[1]=1;
 const result=await renderEvolutionReportPdf({source,pdfLib,brandFonts:{inter:f,serif:f,interBold:f,serifBold:f},fontkit:{},generatedAt:'2026-12-13'});
 return {pages,result,lines:pages.flatMap(p=>p.text),font};
}
test('official narrative preserves individual lines, paragraph spacing and private-note exclusion',async()=>{
 const {pages,lines}=await render(sourceFor());
 for(let i=1;i<=32;i++)assert.equal(lines.filter(r=>r.t===`Observación ${i}.`).length,1);
 const p=pages.find(p=>p.text.some(r=>r.t==='Observación 1.')&&p.text.some(r=>r.t==='Observación 2.'));
 assert.ok(p);assert.ok(p.text.find(r=>r.t==='Observación 1.').y-p.text.find(r=>r.t==='Observación 2.').y>15);
 for(const t of ['Próximo paso:','Mantener la técnica.','Registrar el esfuerzo.'])assert.ok(lines.some(r=>r.t===t));
 assert.ok(!lines.some(r=>r.t.includes('Nota privada')));
 assert.ok(lines.some(r=>r.t==='Registrar el esfuerzo.'&&r.color==='0.9607843137254902,0.9607843137254902,0.9411764705882353'));
});
test('tall evidence flows across page boundaries without losing a single character',async()=>{
 const long='W'.repeat(2500),source={...sourceFor('normal'),evidence:[{label:'Evidencia extensa',text:long,source:'sessionExecutions',quality:'confirmada'}]};
 const {pages,lines}=await render(source);
 const rows=lines.filter(r=>/^W+$/u.test(r.t));assert.equal(rows.map(r=>r.t).join(''),long);
 assert.ok(pages.filter(p=>p.text.some(r=>/^W+$/u.test(r.t))).length>1);
 assert.ok(rows.every(r=>r.y>=72&&r.x+r.font.widthOfTextAtSize(r.t,r.size)<=553));
 assert.equal(lines.filter(r=>r.t==='Evidencia extensa').length,1);
 assert.ok(lines.some(r=>r.t==='01 / CONT.'));
});
test('oversized narrative/evidence fail closed instead of silently clipping the approved content',async()=>{
 await assert.rejects(render({...sourceFor(),summary:'x'.repeat(2501)}),/NARRATIVE_VOLUME_REVIEW_REQUIRED/);
 await assert.rejects(render({...sourceFor(),evidence:[{label:'Registro',text:'x'.repeat(2501),source:'sessionExecutions'}]}),/EVIDENCE_VOLUME_REVIEW_REQUIRED/);
});
test('all historical official templates remain readable and long metric values fit their cell',async()=>{
 const {result,lines}=await render({...sourceFor('normal'),evidence:[{label:'Sesiones confirmadas',text:String(Number.MAX_SAFE_INTEGER),source:'sessionExecutions'},{label:'Días con entrenamiento confirmado',text:'3',source:'sessionExecutions'},{label:'Bienestar',text:'4 registros en el periodo',source:'checkins'}]});
 assert.equal(result.templateVersion,'iberfit-evolution-a4-brand-v5');
 assert.deepEqual(M44_ACCEPTED_REPLAY_TEMPLATES,['iberfit-evolution-a4-brand-v2','iberfit-evolution-a4-brand-v3','iberfit-evolution-a4-brand-v4','iberfit-evolution-a4-brand-v5']);
 const metric=lines.find(r=>r.t===new Intl.NumberFormat('es-CL').format(Number.MAX_SAFE_INTEGER));assert.ok(metric);
 assert.ok(metric.font.widthOfTextAtSize(metric.t,metric.size)<=(595.28-86)/3-26+1e-6);
});

test('approval and published client document retain the professional narrative without exposing private notes',async()=>{
 const {normalizeReportDraft}=await import('../src/m26/workflows/report-workflow.js');
 const {clientContentView}=await import('../src/m26/publication/client-content.js');
 const original=sourceFor('dense'),draft=normalizeReportDraft({...original,id:'test-report',clientId:'test-client',title:'Resumen',reviewAccepted:true});
 assert.equal(draft.conclusions,original.conclusions);assert.equal(draft.recommendations,original.recommendations);
 const view=clientContentView('report',{id:'test-report',status:'publicado',audience:'cliente',content:{...draft}});
 assert.equal(view.reportDocument.conclusions,original.conclusions);assert.equal(view.reportDocument.recommendations,original.recommendations);
 assert.doesNotMatch(JSON.stringify(view),/Nota privada sintética/);
});
