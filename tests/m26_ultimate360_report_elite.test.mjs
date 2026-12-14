import test from 'node:test';
import assert from 'node:assert/strict';
import {buildIriReportHtml,__iriReportInternals as I} from '../src/m26/workflows/iri-report-document.js';
import {buildEvolutionReportHtml} from '../src/m26/workflows/evolution-report-document.js';
import {buildTrainingCalendarEvidence,buildDatedTrendEvidence} from '../src/m26/workflows/report-trend-contract.js';
const cover=(a,b,c)=>({className:'pdf-page cover',getBoundingClientRect:()=>({bottom:1123}),querySelector:key=>({getBoundingClientRect:()=>({'.cover-copy':a,'.cover-person':b,'.cover-data':c}[key])})});
test('IRI rejects overlapping cover identity, document metadata and clipped page bottom',()=>{
 const copy={top:100,bottom:400},person={top:500,bottom:700},data={top:800,bottom:1000};
 assert.equal(I.reportPageContentFits(cover(copy,person,data)),true);
 assert.equal(I.reportPageContentFits(cover(copy,{top:380,bottom:700},data)),false);
 assert.equal(I.reportPageContentFits(cover(copy,person,{top:680,bottom:1000})),false);
 assert.equal(I.reportPageContentFits(cover(copy,person,{top:800,bottom:1125})),false);
});
test('IRI rejects expanded page geometry instead of trusting a minimum height',()=>{
 const page=cover({bottom:400},{top:500,bottom:700},{top:800,bottom:1000});
 const doc={querySelectorAll:()=>[page]};
 const scope=height=>({getComputedStyle:()=>({position:'relative',width:'793.7px',height})});
 assert.equal(I.reportLayoutReady(scope('1122.5px'),doc),true);
 assert.equal(I.reportLayoutReady(scope('1300px'),doc),false);
});
test('IRI rejects clipped raw annex instead of certifying invisible content',()=>{
 const content={getBoundingClientRect:()=>({bottom:900,right:730})},footer={getBoundingClientRect:()=>({top:1000})};
 const page={className:'pdf-page report-page-2',getBoundingClientRect:()=>({right:794}),querySelector:key=>({'.report-page-content':content,footer,'.raw-data':{scrollHeight:400,clientHeight:300}}[key])};
 assert.equal(I.reportPageContentFits(page),false);
});
test('all three dense evolution graphics preserve data and have labelled keyboard scroll regions',()=>{
 const start='2026-01-01',end='2026-12-31',dates=['2026-01-05','2026-06-04','2026-12-10'];
 const calendar=buildTrainingCalendarEvidence(dates,start,end);
 const trend=buildDatedTrendEvidence('Volumen comparable',dates.map((date,i)=>({date,value:100000000+i*100000})),start,end);
 const evidence=[{label:'Sesiones del último año',text:'3',source:'sessionExecutions'},calendar,trend];
 const html=buildEvolutionReportHtml({report:{id:'year-in-iberfit',ready:true,periodStart:start,periodEnd:end,title:'Tu año en IBERFIT',summary:'Tres sesiones confirmadas.',conclusions:'Revisar evidencia.',recommendations:'Acordar continuidad.',evidence,activitySeries:[{from:'2026-01-01',to:'2026-06-30',count:2},{from:'2026-07-01',to:end,count:1}]},audience:'client'});
 for(const kind of ['activity','trend','calendar'])assert.match(html,new RegExp('m44-chart-scroll--'+kind+'" role="region" tabindex="0" aria-label="'));
 assert.match(html,/2026-06-04/);assert.match(html,/2026-12-10/);
 assert.match(html,/Detalle accesible del ritmo de entrenamiento/);assert.match(html,/Días confirmados por mes/);
 assert.match(html,/100\.000\.000/);
});

test('IRI editorial masthead repeats brand on all non-cover pages without exposing extra personal data',()=>{
 const html=buildIriReportHtml({draft:{},variant:'client',clientName:'Persona de prueba'});
 const pages=(html.match(/class="pdf-page /g)||[]).length;
 assert.equal((html.match(/class="iri-editorial-masthead"/g)||[]).length,pages-1);
 assert.match(html,/aria-hidden="true"><span><b>IBERFIT<\/b><small>DIAGNÓSTICO IRI<\/small>/);
 assert.equal((html.match(/Persona de prueba/g)||[]).length,2);
});
