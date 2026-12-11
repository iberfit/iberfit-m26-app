import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const css=readFileSync(new URL('../src/m26/design/iberfit-premium-v3.css',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/m26/workflows/session-ui.js',import.meta.url),'utf8');
const hx=css.split('/* HX14 · Guided execution:')[1]?.split('@media(prefers-reduced-motion:reduce)')[0]||'';
test('live comfort is scoped to both actual guided session roles',()=>{assert.match(hx,/\[data-m26-role="client"\],\[data-m26-role="coach"\]/);assert.match(hx,/\.m26-session-live-v3/);assert.match(hx,/overflow-wrap:anywhere/)});
test('rest adjustments share a row while continuation keeps full width',()=>{assert.match(hx,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);assert.match(hx,/grid-column:1\/-1;inline-size:100%/);assert.match(hx,/\[data-session-action="rest-minus"\],\[data-session-action="rest-plus"\]/);assert.match(hx,/min-block-size:52px/);assert.doesNotMatch(hx,/\border\s*:/)});
test('accessible label follows the real recorded/rest state',()=>{assert.ok(ui.includes("aria-label=\"${recorded?(restActive?'Descanso activo':'Serie registrada'):'Registro de la serie actual'}\""))});
