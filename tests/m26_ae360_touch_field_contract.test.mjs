import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
const css=read('src/m26/design/iberfit-premium-v3.css');
const ux=read('src/m26/design/premium-ux.css');
const shell=read('src/m26/shell/shell-controller.js');
const contract=css.slice(css.indexOf('/* Keep the touch contract'),css.indexOf('@media(prefers-reduced-motion:reduce)',css.indexOf('/* Keep the touch contract')));
test('touch field sizing follows the actual root, independently of viewport width',()=>{
 assert.match(shell,/root\.dataset\.m26Input=coarsePointer\|\|touchPoints>0\?'touch':'pointer'/);
 assert.match(contract,/\[data-m26-input="touch"\] \.m26-shell :is\([\s\S]*?font-size:max\(16px,var\(--m26-touch-field-size,1rem\)\)!important/);
 assert.match(ux,/\[data-m26-input="touch"\] \.m26-shell :is\(/);
 assert.match(contract,/@media\(max-width:719px\),\(pointer:coarse\)/);
 assert.match(contract,/\[data-m26-input="touch"\] \.m26-shell \.m26-client-selector select\{min-height:44px!important\}/);
});
test('non-text native controls remain excluded and live entry can retain its larger typography',()=>{
 for(const type of ['checkbox','radio','hidden','range','file','color','button','submit','reset'])assert.ok(contract.includes(`:not([type="${type}"])`),type);
 assert.match(ux,/\.m26-session-live \.m26-session-live-entry :is\(input,select\) \{[^}]*--m26-touch-field-size:1\.08rem/);
 assert.match(ux,/\.m26-session-live \.m26-session-live-entry :is\(input,select\) \{[^}]*--m26-touch-field-size:1\.22rem/);
});
