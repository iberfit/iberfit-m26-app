import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const js=read('src/m26/library/exercise-media-ui.js');
const route=read('src/m26/modules/route-render.js');
const css=read('src/m26/shell/shell.css');
test('library preserves existing native options when unchanged',()=>{
 assert.match(js,/const unchanged=existing\.length===desired\.length/);
 assert.match(js,/if\(!unchanged\)\{[\s\S]*?select\.replaceChildren\(\.\.\.options\)/);
 assert.match(js,/if\(select\.value!==next\)select\.value=next/);
});
test('library live result precedes catalogue and announces complete messages',()=>{
 assert.match(route,/<p id="m26-library-status" data-library-status role="status" aria-live="polite" aria-atomic="true">[^<]*<\/p><div class="m26-library-groups" data-library-grid>/);
 assert.match(js,/if\(status&&status\.textContent!==statusText\)status\.textContent=statusText/);
});
test('library responsive controls preserve hidden filters and touch minimum',()=>{
 assert.match(css,/\.m26-library-controls>label\[hidden\]\{display:none\}/);
 assert.match(css,/\.m26-library-controls :is\(input,select,button\)\{[^}]*min-block-size:44px/);
 assert.match(css,/\.m26-library-controls>label:has\(\[data-library-search\]\)\{grid-column:1\/-1\}/);
});
