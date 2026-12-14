import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildEvolutionReportHtml,openEvolutionReportPreview} from '../src/m26/workflows/evolution-report-document.js';

const basic={
  id:'weekly',ready:true,periodStart:'2026-10-09',periodEnd:'2026-10-15',
  title:'Resumen semanal',summary:'Tres sesiones confirmadas.',
  conclusions:'Actividad confirmada sin inferencias clínicas.',
  recommendations:'Revisar la siguiente semana con el coach.',
  evidence:[{label:'Entrenamientos',text:'3 confirmados',source:'sessionExecutions',quality:'confirmada'}],
  sourceType:'session_execution_period',
};
test('M44 premium document has a true A4 cover, evidence and professional interpretation',async()=>{
  const html=buildEvolutionReportHtml({report:basic,clientName:'Cliente sintético',coachName:'Equipo de prueba'});
  assert.equal((html.match(/class="m44-sheet /g)||[]).length,4);
  assert.match(html,/m44-cover/);
  assert.match(html,/BORRADOR PRIVADO/);
  assert.match(html,/Resultados verificables/);
  assert.match(html,/Decidir el siguiente paso/);
  assert.match(html,/Revisión profesional/);
  assert.match(html,/3 confirmados/);
  const css=await readFile(new URL('../public/m26/evolution-report.css',import.meta.url),'utf8');
  assert.match(css,/@page\{size:A4;margin:0\}/);
  assert.match(css,/height:297mm/);
  assert.match(css,/font-family:var\(--iberfit-font-family-editorial\)/);
  const typeCss=await readFile(new URL('../public/m26/report-typography.css',import.meta.url),'utf8');
  assert.match(typeCss,/--iberfit-font-family-editorial:'IBERFIT Report Serif'/);
  assert.match(typeCss,/report-serif-regular\.ttf/);
  assert.match(typeCss,/report-serif-bold\.ttf/);
  assert.match(css,/@media print/);
});
test('M44 privacy: never presents draft as issued, approved, or delivered',()=>{
  const html=buildEvolutionReportHtml({report:basic});
  assert.match(html,/previsualización; no confirma aprobación, publicación ni entrega/);
  assert.doesNotMatch(html,/Documento publicado|Informe emitido y archivado/);
  assert.match(html,/data-m44-print disabled/);
});
test('M44 protects preview from HTML and script injection, including user-entered coach notes',()=>{
  const html=buildEvolutionReportHtml({report:{...basic,summary:'<script>alert(1)</script>',coachComment:'<img src=x onerror=alert(1)>',evidence:[{label:'<b>Etiqueta</b>',text:'<svg onload=alert(1)>',source:'sessionExecutions'}]},clientName:'</title><script>alert(2)</script>'});
  assert.doesNotMatch(html,/<script>|<svg onload|<img src=x onerror/);
  assert.match(html,/&lt;script&gt;/);
  assert.match(html,/&lt;svg onload/);
  assert.match(html,/&lt;img src=x/);
});
test('M44 rejects insufficient evidence, wrong reporting windows, unknown type and untrusted CSS',()=>{
  assert.throws(()=>buildEvolutionReportHtml({report:{...basic,evidence:[]}}),/EVIDENCE_REQUIRED/);
  assert.throws(()=>buildEvolutionReportHtml({report:{...basic,id:'iri'}}),/EVIDENCE_REQUIRED/);
  assert.throws(()=>buildEvolutionReportHtml({report:{...basic,periodStart:'2026-10-16'}}),/PERIOD_INVALID/);
  assert.throws(()=>buildEvolutionReportHtml({report:basic,stylesheetHref:'https://malicious.test/payload.css'}),/STYLESHEET_UNTRUSTED/);
});
test('M44 long evidence is paginated without hiding items',()=>{
  const evidence=Array.from({length:9},(_,i)=>({label:'Indicador '+i,text:'Valor confirmado '+i,source:'sessionExecutions'}));
  const html=buildEvolutionReportHtml({report:{...basic,evidence}});
  assert.equal((html.match(/class="m44-sheet /g)||[]).length,5);
  assert.match(html,/Indicador 8/);
  assert.match(html,/5 \/ 5/);
});
test('M44 popup guard fails safely when no browser origin is available',()=>{
  assert.throws(()=>openEvolutionReportPreview({report:basic,scope:{}}),/ORIGIN_REQUIRED/);
});

test('M44 evidence appendix numbering remains continuous across pages',()=>{
  const evidence=Array.from({length:9},(_,i)=>({label:'Resultado '+i,text:'Evidencia '+i,source:'sessionExecutions'}));
  const html=buildEvolutionReportHtml({report:{...basic,evidence}});
  assert.match(html,/m44-evidence-number">07<\/div>/u);
  assert.match(html,/m44-evidence-number">09<\/div>/u);
});
test('M44 validation checks page content overflow beyond the visible footer',async()=>{
  const source=await readFile(new URL('../src/m26/workflows/evolution-report-document.js',import.meta.url),'utf8');
  assert.match(source,/content\.scrollHeight/u);
  assert.match(source,/content\.clientHeight/u);
});

test('M44 validates the actual print-size layout even from a mobile preview',async()=>{
  const source=await readFile(new URL('../src/m26/workflows/evolution-report-document.js',import.meta.url),'utf8');
  const css=await readFile(new URL('../public/m26/evolution-report.css',import.meta.url),'utf8');
  assert.match(source,/async function verifyA4Layout/);
  assert.match(source,/max-width: 825px/);
  assert.match(source,/frame\.contentDocument/);
  assert.match(source,/target\.importNode\(page,true\)/);
  assert.match(source,/target\.body\.className=doc\.body\.classList\.contains\('m44-audience-client'\)/);
  assert.match(source,/await verifyA4Layout\(doc,popup,scope\)/);
  assert.match(css,/\.m44-layout-preflight/);
});


test('M44 dated activity timeline has a grounded chart, a readable table and five A4 pages',()=>{
  const activitySeries=[
    {from:'2026-10-09',to:'2026-10-10',count:1},
    {from:'2026-10-11',to:'2026-10-12',count:0},
    {from:'2026-10-13',to:'2026-10-15',count:2},
  ];
  const html=buildEvolutionReportHtml({report:{...basic,activitySeries}});
  assert.equal((html.match(/class="m44-sheet /g)||[]).length,5);
  assert.match(html,/El ritmo del periodo/);
  assert.match(html,/Detalle accesible del ritmo de entrenamiento/);
  assert.match(html,/Escala vertical desde 0 hasta/);
  assert.match(html,/periodos sin registros se muestran como cero sesiones/);
  assert.match(html,/5 \/ 5/);
});


test('M44 client publication view has a different legal label and no private coach notes',()=>{
  const html=buildEvolutionReportHtml({report:basic,publicationStatus:'published'});
  assert.match(html,/CONSULTA DE INFORME PUBLICADO EN PLATAFORMA/);
  assert.match(html,/No constituye por sí sola un artefacto PDF firmado o archivado/);
  assert.doesNotMatch(html,/BORRADOR PRIVADO/);
  assert.doesNotMatch(html,/LA MIRADA DE TU COACH/);
});


test('M44 histogram shows actual period dates and numeric scale, not just hover titles',()=>{
  const html=buildEvolutionReportHtml({report:{...basic,activitySeries:[
    {from:'2026-10-09',to:'2026-10-10',count:1},
    {from:'2026-10-11',to:'2026-10-12',count:0},
    {from:'2026-10-13',to:'2026-10-15',count:2},
  ]}});
  assert.match(html,/class="m44-activity-date"/);
  assert.match(html,/09\/10/);
  assert.match(html,/11\/10/);
  assert.match(html,/13\/10/);
  assert.match(html,/Escala vertical desde 0 hasta 2 sesiones confirmadas/);
  assert.match(html,/Días del periodo/);
  assert.match(html,/<td>2<\/td><td>1<\/td><\/tr>/u);
  assert.match(html,/<td>3<\/td><td>2<\/td><\/tr>/u);
  assert.match(html,/la duración de los periodos puede variar/u);
  assert.equal((html.match(/class="m44-activity-axis-label"/gu)||[]).length,3);
  assert.match(html,/Detalle accesible del ritmo de entrenamiento/);
});


test('M44 12 long evidence records are preserved across extra A4 sheets without shrinking typography',()=>{
  const evidence=Array.from({length:12},(_,i)=>({
    label:'Detalle confirmado '+i,
    text:'Explicación profesional verificable. '.repeat(14).slice(0,498),
    source:'sessionExecutions',quality:'confirmada',
  }));
  const html=buildEvolutionReportHtml({report:{...basic,evidence}});
  assert.equal((html.match(/class="m44-evidence-item"/g)||[]).length,12);
  assert.ok((html.match(/class="m44-sheet /g)||[]).length>5);
  assert.match(html,/Detalle confirmado 11/);
  assert.doesNotMatch(html,/scale\(|transform:scale|font-size:6pt/);
});


test('M44 variable evidence chunks retain continuous numeric labels, not sparse 01 07 13 numbering',()=>{
  const evidence=Array.from({length:12},(_,i)=>({
    label:'Prueba documental '+i,
    text:'Registro largo con explicación verificable. '.repeat(12).slice(0,495),
    source:'sessionExecutions',
  }));
  const html=buildEvolutionReportHtml({report:{...basic,evidence}});
  const indices=[...html.matchAll(/class="m44-evidence-number">(\d+)<\/div>/gu)]
    .map(match=>Number(match[1]));
  assert.deepEqual(indices,Array.from({length:12},(_,i)=>i+1));
});


test('M44 very long evidence-based explanations get their own continuation pages with every word preserved',()=>{
  const summary='Registro confirmado del periodo con explicación individual. '.repeat(40).trim();
  const conclusions='Interpretación profesional sobre el historial comparable. '.repeat(45).trim();
  const recommendations='Recomendación prudente para el siguiente bloque. '.repeat(40).trim();
  const coachComment='Comentario de trabajo exclusivamente para el Coach. '.repeat(40).trim();
  const html=buildEvolutionReportHtml({report:{...basic,summary,conclusions,recommendations,coachComment}});
  assert.ok((html.match(/class="m44-sheet /g)||[]).length>7);
  assert.match(html,/El periodo en detalle/);
  assert.match(html,/La interpretación/);
  assert.match(html,/El siguiente paso/);
  assert.match(html,/La mirada del entrenador/);
  assert.match(html,/NOTA PROFESIONAL PRIVADA/);
  assert.match(html,/Comentario de trabajo exclusivamente para el Coach/);
  const published=buildEvolutionReportHtml({report:{...basic,summary,conclusions,recommendations,coachComment},publicationStatus:'published'});
  assert.doesNotMatch(published,/Comentario de trabajo exclusivamente para el Coach|NOTA PROFESIONAL PRIVADA|La mirada del entrenador/);
  assert.match(html,/Transparencia del informe/);
  assert.match(html,new RegExp(String((html.match(/class="m44-sheet /g)||[]).length)+' \\/ '+String((html.match(/class="m44-sheet /g)||[]).length)));
});


test('M44 editorial variants preserve custom titles, local dates and private note boundaries',()=>{
  const report={...basic,title:'Mi revisión semanal <personal>',coachComment:'NOTA CONFIDENCIAL',activitySeries:[{from:'2026-10-09',to:'2026-10-11',count:1},{from:'2026-10-12',to:'2026-10-15',count:2}]};
  const html=buildEvolutionReportHtml({report});
  assert.match(html,/Tu semana de entrenamiento/);
  assert.match(html,/Mi revisión semanal &lt;personal&gt;/);
  assert.match(html,/class="m44-activity-axis-label"/);
  assert.match(html,/09\/10/);
  assert.match(html,/NOTA PRIVADA DEL COACH/);
  const published=buildEvolutionReportHtml({report,publicationStatus:'published'});
  assert.doesNotMatch(published,/NOTA CONFIDENCIAL|NOTA PRIVADA DEL COACH/);
});
test('M44 fails closed on invalid, overlapping or out-of-window chart buckets',()=>{
  const bad=[[{from:'2026-10-08',to:'2026-10-10',count:1}],[{from:'2026-10-09',to:'2026-10-11',count:1},{from:'2026-10-11',to:'2026-10-15',count:2}],[{from:'2026-10-09',to:'2026-10-15',count:null}],[{from:'2026-10-09',to:'2026-10-32',count:2}]];
  for(const activitySeries of bad)assert.throws(()=>buildEvolutionReportHtml({report:{...basic,activitySeries}}),/ACTIVITY_INVALID/);
});


test('SIGNATURE report cover preserves official 2027 asset and specific editorial subtitle',()=>{
  const html=buildEvolutionReportHtml({report:basic});
  assert.match(html,/src="\/m26\/assets\/brand\/2027\/iberfit-firma-oscuro\.png" srcset="\/m26\/assets\/brand\/2027\/iberfit-firma-oscuro\.svg 1x"/u);
  assert.match(html,/Lo que has realizado esta semana y qué conviene ajustar/u);
});


test('SIGNATURE summary exposes appointment percentage denominator without equating appointments to adherence',()=>{
 const evidence=[...basic.evidence,{label:'Constancia',text:'2 de 3 citas programadas cumplidas',source:'appointments+sessionExecutions'}];
 const html=buildEvolutionReportHtml({report:{...basic,evidence}});
 assert.match(html,/<span>Citas cumplidas<\/span><small>2 de 3 citas programadas<\/small>/u);
});


test('SIGNATURE confirmed session summary accepts equivalent labels only with canonical consistent counts',()=>{
 const make=evidence=>buildEvolutionReportHtml({report:{...basic,evidence}});
 const canonical={label:'Sesiones confirmadas',text:'3',source:'sessionExecutions'};
 const alias={...canonical,label:'Sesiones IBERFIT confirmadas'};
 const metric=/<strong>3<\/strong><span>Sesiones confirmadas<\/span>/u;
 assert.match(make([alias]),metric);
 assert.match(make([canonical,alias]),metric);
 assert.doesNotMatch(make([canonical,{...alias,text:'4'}]),metric);
 assert.doesNotMatch(make([{...alias,source:'wearableDailySummaries'}]),metric);
 assert.doesNotMatch(make([{...alias,text:'9007199254740992'}]),/<span>Sesiones confirmadas<\/span>/u);
});
