import test from 'node:test';
import assert from 'node:assert/strict';
import {buildEvolutionReportHtml} from '../src/m26/workflows/evolution-report-document.js';
import {narrativeReport} from '../qa/visual/ultimate360-editorial-narrative-fixture.mjs';
const render=(scenario,audience='client')=>buildEvolutionReportHtml({report:narrativeReport(scenario),audience});
const countPages=html=>(html.match(/class="m44-sheet /g)||[]).length;
const occurrences=(html,phrase)=>html.split(phrase).length-1;
test('dense short paragraphs are paginated by reading space, not only by length',()=>{
 const html=render('dense');
 assert.ok(countPages(html)>4);
 for(let i=1;i<=32;i++)assert.equal(occurrences(html,`<p>Observación ${i}.</p>`),1);
 assert.match(html,/Próximo paso:<br>Mantener la técnica\.<br>Registrar el esfuerzo\./);
 assert.match(html,new RegExp(countPages(html)+' / '+countPages(html)));
});
test('long summary, interpretation and private note preserve their paragraph boundaries',()=>{
 const internal=render('long','internal'),client=render('long');
 for(let i=1;i<=18;i++)for(const html of [internal,client])assert.equal(occurrences(html,`<p>Contexto ${i}: revisar la regularidad y el esfuerzo de cada sesión.</p>`),1);
 for(let i=1;i<=28;i++)for(const html of [internal,client])assert.equal(occurrences(html,`<p>Lectura ${i}: observar el control técnico y las condiciones del registro.</p>`),1);
 for(let i=1;i<=16;i++)assert.equal(occurrences(internal,`<p>Privado ${i}: nota de prueba para uso profesional.</p>`),1);
 assert.doesNotMatch(client,/Privado \d+:|NOTA PROFESIONAL PRIVADA/);
 assert.match(client,/<p>Acordar la siguiente etapa\.<\/p><p>Mantener un registro comparable\.<\/p>/);
});
test('short tail and next step share a page without losing distinct editorial meaning',()=>{
 const html=render('tail');assert.equal(countPages(html),5);
 const last=html.split('class="m44-sheet ').at(-1);
 assert.match(last,/Decidir el siguiente paso/);assert.match(last,/Cierre individual: mantener la regularidad\./);
 assert.match(last,/class="m44-next"><span>PROPUESTA DE CONTINUIDAD/);assert.match(last,/Acordar la próxima sesión\./);
 const text=[...html.matchAll(/<div class="m44-decision"><span>[^<]*<\/span><div class="m44-prose">([\s\S]*?)<\/div><\/div>/g)].map(m=>m[1].replace(/<[^>]+>/g,' ')).join(' ').replace(/\s+/g,' ').trim();
 assert.equal(text,narrativeReport('tail').conclusions.replace(/\s+/g,' ').trim());
});
test('all user-controlled narrative lines remain escaped and private notes do not appear in published copies',()=>{
 const report={...narrativeReport('normal'),conclusions:'Texto\r\n<img src=x onerror=alert(1)>\r\n\r\nTexto final',coachComment:'PRIVADO\n\nNO PUBLICAR'};
 const html=buildEvolutionReportHtml({report,publicationStatus:'published'});
 assert.match(html,/Texto<br>&lt;img src=x onerror=alert\(1\)&gt;<\/p><p>Texto final/);
 assert.doesNotMatch(html,/<img src=x onerror|PRIVADO|NO PUBLICAR/);
});
