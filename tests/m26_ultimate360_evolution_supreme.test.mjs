import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDatedTrendEvidence,readDatedTrends,trendReading,formatTrendNumber,buildWellbeingBundle} from '../src/m26/workflows/report-trend-contract.js';
import {buildEvolutionReportHtml} from '../src/m26/workflows/evolution-report-document.js';
import {renderEvolutionReportPdf,M44_ACCEPTED_REPLAY_TEMPLATES} from '../supabase/functions/iberfit-evolution-report-emission-v1/pdf-renderer.js';
const start='2026-01-01',end='2026-01-31';
const samples=[{date:start,value:0},{date:'2026-01-04',value:7.82},{date:end,value:5.37}];
const evidence=[buildDatedTrendEvidence('Energía',samples,start,end),buildDatedTrendEvidence('Volumen comparable',samples.map((p,i)=>({...p,value:[100000000000,999999999999.91,100000000000.23][i]})),start,end)];
const report={id:'monthly',ready:true,periodStart:start,periodEnd:end,summary:'Resumen sintético',conclusions:'Lectura profesional',recommendations:'Revisar técnica y recuperación',coachComment:'PRIVATE-MARKER',evidence};
test('Precisión compartida: cero real, cambio firmado, dos decimales y rango explícitamente observado',()=>{
 const [energy,volume]=readDatedTrends(evidence,start,end);
 assert.equal(formatTrendNumber(5.37),'5,37');
 assert.equal(trendReading(energy).deltaLabel,'+5,37 puntos');
 assert.equal(trendReading(energy).rangeLabel,'0 a 7,82 /10');
 assert.equal(trendReading({...energy,total:12}).rangeCaption,'Rango de mediciones mostradas');
 assert.equal(trendReading({...energy,points:[{value:7.82},{value:0}]}).deltaLabel,'-7,82 puntos');
 assert.equal(trendReading(volume).deltaLabel,'+0,23 kg·rep');
 assert.equal(trendReading({...energy,points:[{value:0},{value:0}]}).deltaLabel,'0 puntos');
});
test('La edición cliente distingue diferencia de logro y conserva privacidad y datos',()=>{
 const html=buildEvolutionReportHtml({report,audience:'client'});
 assert.match(html,/\+5,37 puntos/);assert.match(html,/0 a 7,82 \/10/);assert.match(html,/\+0,23 kg·rep/);
 assert.match(html,/no acredita una mejora/);assert.match(html,/31\/01\/2026<\/td><td>5,37/);assert.doesNotMatch(html,/PRIVATE-MARKER/);
 assert.equal((html.match(/class="m44-editorial-masthead"/g)||[]).length,(html.match(/class="m44-sheet /g)||[]).length-1);
});
test('PDF oficial: precisión, ausencia de notas privadas, anchura de textos y no romper replay V2/V3',async()=>{
 const calls=[],geometry=[],font={widthOfTextAtSize:(v,s)=>v.length*s*.55};
 const pdfLib={PDFDocument:{create:async()=>({registerFontkit(){},embedFont:async()=>font,addPage:()=>({drawRectangle(o){geometry.push(o)},drawLine(){},drawCircle(){},drawText(t,o){calls.push({t,...o})}}),setTitle(){},setCreator(){},setProducer(){},setSubject(){},setCreationDate(){},save:async()=>new Uint8Array(2048)})},StandardFonts:{},rgb:()=>0};
 const staticFont=new Uint8Array(1001);staticFont[1]=1;
 const result=await renderEvolutionReportPdf({source:{...report,reportType:'monthly',reportId:'11111111-1111-4111-8111-111111111111',clientName:'Persona sintética',activitySeries:[]},pdfLib,brandFonts:{inter:staticFont,serif:staticFont,interBold:staticFont,serifBold:staticFont},fontkit:{},generatedAt:'2026-11-25'});
 assert.equal(result.templateVersion,'iberfit-evolution-a4-brand-v5');assert.ok(M44_ACCEPTED_REPLAY_TEMPLATES.includes('iberfit-evolution-a4-brand-v3'));
 for(const label of ['+5,37 puntos','0 a 7,82 /10','+0,23 kg·rep','5,37 /10','31/01/2026: 5,37'])assert.ok(calls.some(c=>c.t.includes(label)),label);
 assert.ok(calls.every(c=>c.x>=0&&c.x+c.font.widthOfTextAtSize(c.t,c.size)<=595.28),JSON.stringify(calls.filter(c=>c.x+c.font.widthOfTextAtSize(c.t,c.size)>595.28)));
 assert.ok(!calls.some(c=>c.t.includes('PRIVATE-MARKER')));
});

test('Las lecturas exactas de cada variable agrupada quedan visibles en tablas y en la emisión oficial',async()=>{
 const bundle=buildWellbeingBundle([evidence[0],buildDatedTrendEvidence('Sueño',samples.map((p,i)=>({...p,value:[3.25,4.12,6.52][i]})),start,end)],start,end);
 const html=buildEvolutionReportHtml({report:{...report,evidence:[bundle]},audience:'client'});
 assert.match(html,/Lecturas de referencia/);assert.equal((html.match(/class="m44-trend-table"/g)||[]).length,2);
 assert.match(html,/04\/01\/2026<\/td><td>4,12/);assert.doesNotMatch(html,/v1\|/);
 const calls=[],font={widthOfTextAtSize:(v,s)=>v.length*s*.55};
 const pdfLib={PDFDocument:{create:async()=>({registerFontkit(){},embedFont:async()=>font,addPage:()=>({drawRectangle(){},drawLine(){},drawCircle(){},drawText(t){calls.push(t)}}),setTitle(){},setCreator(){},setProducer(){},setSubject(){},setCreationDate(){},save:async()=>new Uint8Array(2048)})},StandardFonts:{},rgb:()=>0};
 const f=new Uint8Array(1001);f[1]=1;
 await renderEvolutionReportPdf({source:{...report,evidence:[bundle],reportType:'monthly',reportId:'11111111-1111-4111-8111-111111111111',clientName:'Persona sintética',activitySeries:[]},pdfLib,brandFonts:{inter:f,serif:f,interBold:f,serifBold:f},fontkit:{}});
 assert.ok(calls.includes('Lecturas de referencia'));assert.ok(calls.includes('4,12'));assert.ok(calls.includes('7,82'));assert.ok(calls.includes('04/01/2026'));
});

test('Una tendencia impar integra su tabla sin repetir una página de lecturas',()=>{
 const html=buildEvolutionReportHtml({report:{...report,evidence:[evidence[0]]},audience:'client'});
 assert.match(html,/m44-single-trend-reading/);assert.equal((html.match(/class="m44-trend-table"/g)||[]).length,1);assert.equal((html.match(/class="m44-trend-tables"/g)||[]).length,0);
});
