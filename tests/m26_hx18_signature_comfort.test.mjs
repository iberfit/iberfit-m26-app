import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const css=fs.readFileSync(new URL('../src/m26/design/iberfit-premium-v3.css',import.meta.url),'utf8');
const tokens=JSON.parse(fs.readFileSync(new URL('../src/m26/design/tokens.json',import.meta.url),'utf8'));
test('HX18 client navigation descriptions have a 14px rem-equivalent minimum',()=>{
  assert.match(css,/\.m26-client-home-editorial-v3\.m26-client-home-stitch-v23 \.m26-client-home-compass-actions button small\{\s*font-size:\.875rem;line-height:1\.5;color:var\(--stitch-muted\);/u);
  assert.match(css,/\.m26-client-home-stitch-v23 \.m26-client-home-compass-heading small\{\s*color:var\(--stitch-muted\);font-size:\.875rem;line-height:1\.5;/u);
});
test('HX18 planning disclosure uses comfortable touch target without fixed height',()=>{
  assert.match(css,/\.m26-planning-publication-grid \.m26-client-content-details>summary\{\s*min-block-size:48px;display:flex;align-items:center;gap:\.4rem;\s*font-weight:650;cursor:pointer;touch-action:manipulation;\s*overflow-wrap:anywhere;/u);
});
test('HX18 long Client headings can wrap and retain editorial family',()=>{
  assert.match(css,/font-family:var\(--iberfit-font-family-editorial,Georgia,serif\);\s*font-size:clamp\(2rem,4\.2vw,3\.4rem\);\s*font-weight:500;line-height:1\.12;letter-spacing:-\.035em;text-wrap:balance;\s*min-inline-size:0;overflow-wrap:anywhere;/u);
  assert.match(css,/\.m26-route-intro :is\(h2,h3\)\{\s*text-wrap:balance;line-height:1\.25;overflow-wrap:anywhere;/u);
});
test('HX18 approved identity and role density remain canonical',()=>{
  assert.equal(tokens.color.primitive.forest950,'#0B1310');
  assert.equal(tokens.color.primitive.gold500,'#C5A059');
  assert.equal(tokens.color.primitive.cream100,'#F5F5F0');
  assert.equal(tokens.density.client.controlMinPx,48);
  assert.equal(tokens.density.coach.controlMinPx,44);
  assert.equal(tokens.density.admin.controlMinPx,44);
});
