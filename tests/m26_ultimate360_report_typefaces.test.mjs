import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {waitForReportTypefaces} from '../src/m26/workflows/report-print-fonts.js';
const read=p=>fs.readFileSync(p,'utf8');
test('Report print requires the four loaded first-party typefaces',async()=>{
 const calls=[];
 assert.equal(await waitForReportTypefaces({fonts:{load:async(spec,text)=>{calls.push([spec,text]);return [{status:'loaded'}]}}}),true);
 assert.equal(calls.length,4);assert.equal(new Set(calls.map(c=>c[0])).size,4);assert.ok(calls.every(c=>c[1].includes('ñ')));
});
test('Missing, failed or timed-out faces cannot pass as an approved print',async()=>{
 for(const load of [async()=>[],async()=>[{status:'error'}],async()=>{throw Error('unavailable')},()=>new Promise(()=>{})])assert.equal(await waitForReportTypefaces({fonts:{load}},10),false);
 const shared={status:'loaded'};assert.equal(await waitForReportTypefaces({fonts:{load:async()=>[shared]}}),false);
 assert.equal(await waitForReportTypefaces({}),false);
});
test('Both reports and legacy IRI require official faces, shell retains all static files',()=>{
 for(const p of ['iri','evolution'])assert.match(read(`public/m26/${p}-report.css`),/@import url\('\/m26\/report-typography.css'\)/);
 const css=read('public/m26/report-typography.css'),sw=read('public/m26/sw.js');
 for(const name of ['inter-regular','inter-bold','serif-regular','serif-bold']){
  const p=`/m26/fonts/report-${name}.ttf`;assert.ok(css.includes(p));assert.ok(sw.includes(p));assert.ok(fs.statSync('public'+p).size>1000);
 }
 assert.ok(sw.includes('/m26/report-typography.css'));assert.ok(sw.includes('/src/m26/workflows/report-print-fonts.js'));
 for(const name of ['iri-report-document','iri-report-page','evolution-report-document'])assert.match(read(`src/m26/workflows/${name}.js`),/waitForReportTypefaces\(/);
});
