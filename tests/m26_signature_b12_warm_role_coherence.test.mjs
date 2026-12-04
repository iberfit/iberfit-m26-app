import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync('src/m26/design/iberfit-premium-v3.css','utf8');
const b12=css.slice(css.indexOf('/* SIGNATURE B12 |'),css.indexOf('/* SIGNATURE B2 / Atelier Cliente'));
test('SIGNATURE B12 warm layer exists in existing last-loaded canonical premium stylesheet',()=>{
  assert.ok(b12.length>1800);
  assert.match(b12,/--iberfit-signature-caramel:#DDC091/u);
  // Approved Norte palette replaces the previous warm role-specific colors.
  assert.match(b12,/--iberfit-signature-ivory:#F5F5F0/u);
  assert.match(b12,/--iberfit-signature-muted:#BAC8C0/u);
  assert.match(b12,/--iberfit-v3-gold:#C5A059/u);
  assert.match(b12,/--iberfit-v3-focus:#D7BA7C/u);
  assert.doesNotMatch(b12,/position:\s*(fixed|sticky)|z-index\s*:/u);
});
test('warm vocabulary is shared but density and treatments remain role specific',()=>{
  for(const role of ['client','coach','admin'])
    assert.ok(b12.includes('.m26-shell[data-m26-role="'+role+'"]'));
  for(const [role,panel,raised] of [
    ['client','#192E24','#20342A'],
    ['coach','#142820','#192E24'],
    ['admin','#162820','#192E24'],
  ]){
    const block=b12.split('.m26-shell[data-m26-role="'+role+'"]{')[1]?.split('}')[0]||'';
    assert.ok(block.includes('--iberfit-v3-panel:'+panel+';'),role+' panel');
    assert.ok(block.includes('--iberfit-v3-panel-raised:'+raised+';'),role+' raised panel');
  }
  assert.match(b12,/m26-rc39-session-card/u);
  assert.match(b12,/m26-admin-table/u);
});
test('Coach touch editing and accessible focus are preserved on 320/390px',()=>{
  assert.match(b12,/@media\(max-width:680px\)/u);
  assert.match(b12,/\[data-session-action="save-draft"\]/u);
  assert.match(b12,/\[data-session-action="preview"\]/u);
  assert.match(b12,/font-size:16px/u);
  assert.match(b12,/min-height:48px/u);
  assert.match(b12,/:focus-visible/u);
  assert.match(b12,/@media\(forced-colors:active\)/u);
});
const luminance=hex=>{
  const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
    .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
};
const contrast=(a,b)=>{
 const high=Math.max(luminance(a),luminance(b));
 const low=Math.min(luminance(a),luminance(b));
 return (high+.05)/(low+.05);
};
test('SIGNATURE warm text, muted labels and caramel retain high contrast on raised forest',()=>{
  for(const surface of ['#0B1310','#13221C','#192E24','#20342A','#142820','#162820']){
    for(const ink of ['#F5F5F0','#BAC8C0','#D7BA7C'])
      assert.ok(contrast(ink,surface)>=7,ink+' lacks AAA normal text contrast on '+surface);
    assert.ok(contrast('#C5A059',surface)>=4.5,'gold text must meet AA on '+surface);
  }
  assert.ok(contrast('#173629','#DDC091')>=7,'Client caramel journey must preserve dark ink');
});
