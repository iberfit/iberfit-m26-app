import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {applyEvolutionMetricSelection} from '../src/m26/data-experience/longitudinal-ui.js';
const source=readFileSync(new URL('../src/m26/data-experience/longitudinal-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/m26/design/iberfit-premium-v3.css',import.meta.url),'utf8');
test('stable metric selection avoids redundant visibility mutations',()=>{
 let writes=0;
 const make=(metric,initial)=>{let hidden=initial;return {dataset:{metric},get hidden(){return hidden},set hidden(value){writes++;hidden=value}}};
 const cards=[make('a',false),make('b',true)];
 assert.equal(applyEvolutionMetricSelection(cards,'a'),'a');assert.equal(writes,0);
 assert.equal(applyEvolutionMetricSelection(cards,'b'),'b');assert.equal(writes,2);
 assert.equal(applyEvolutionMetricSelection(cards,'b'),'b');assert.equal(writes,2);
 assert.equal(applyEvolutionMetricSelection(cards,'all'),'all');assert.equal(writes,3);
});
test('period fallback owns a direct child marker rather than an unrelated empty state',()=>{
 assert.match(source,/:scope > \[data-m26-period-table\]/);
 assert.match(source,/<p class="m26-empty-copy" data-m26-period-table tabindex="-1">/);
 assert.match(source,/<details class="m26-data-fallback" data-m26-period-table>/);
});
test('initial and updated evidence tables have semantic column headers and named scroll regions',()=>{
 assert.match(source,/<div class="m26-data-table-wrap" role="region" tabindex="0" aria-label=/);
 assert.match(source,/<th scope="col">Fecha<\/th>/);
 assert.match(source,/wrap\.setAttribute\('role','region'\)/);
 assert.match(source,/th\.scope='col'/);
});
test('focus styles and comfortable native disclosure are scoped to the evidence table',()=>{
 assert.match(css,/\[data-m26-period-table\] > summary\{\s*min-block-size:44px/);
 assert.match(css,/\[data-m26-period-table\].*?:focus-visible\{/);
});
