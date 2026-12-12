import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../src/m26/design/iberfit-premium-v3.css',import.meta.url),'utf8');
test('HX12 Coach priority actions can shrink and wrap without truncation',()=>{
 assert.match(css,/button\{flex:0 1 auto;box-sizing:border-box;min-inline-size:44px;max-inline-size:100%;min-block-size:44px;[^}]*white-space:normal;overflow-wrap:anywhere/);
});
test('HX12 Coach directory adapts to available content width and preserves native controls',()=>{
 assert.match(css,/\.m26-client-controls\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,10rem\),1fr\)\)/);
 assert.match(css,/\.m26-client-controls>label:has\(\[data-client-search\]\)\{grid-column:1\/-1\}/);
 assert.match(css,/\.m26-client-controls>label\[hidden\]\{display:none\}/);
});
test('HX12 Admin tables keep inspectable intrinsic columns but wrap unbounded content',()=>{
 assert.match(css,/min-inline-size:8\.25rem;\s*max-inline-size:24rem;\s*overflow-wrap:anywhere;/);
 assert.match(css,/\.m26-crm-toolbar input,\.m26-crm-toolbar select\{width:100%;min-height:44px;min-inline-size:0;max-inline-size:100%/);
});
test('HX12 operational headings preserve typography and grow naturally',()=>{
 assert.match(css,/font-weight:620;font-size:clamp\(1\.7rem,2\.7vw,2\.5rem\);line-height:1\.2;letter-spacing:-\.032em;\s*min-inline-size:0;overflow-wrap:anywhere;text-wrap:balance;/);
 assert.match(css,/font-weight:650;font-size:clamp\(1\.65rem,2\.6vw,2\.45rem\);line-height:1\.2;letter-spacing:-\.03em;\s*min-inline-size:0;overflow-wrap:anywhere;text-wrap:balance;/);
});
