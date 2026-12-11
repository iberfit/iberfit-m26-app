import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync(new URL('../src/m26/library/exercise-media-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/m26/library/exercise-media-viewer.css',import.meta.url),'utf8');
test('viewer uses existing authorized source and guards repeated retry',()=>{
 const viewer=js.slice(js.indexOf('function viewerFrame('),js.indexOf('function ensureExerciseMediaViewer('));
 assert.match(viewer,/sourceImage\.currentSrc\|\|sourceImage\.getAttribute\?\.\('src'\)/);
 assert.match(viewer,/if\(!src\|\|frame\.dataset\.state!=='error'\|\|!frame\.isConnected\)return;/);
 assert.match(viewer,/image\.src=src;/);
 assert.doesNotMatch(viewer,/Date\.now|fetch\(|new URL\(/);
});
test('viewer preserves touch scrolling, pinch zoom and short viewport recovery',()=>{
 assert.match(css,/touch-action:pan-y pinch-zoom/);
 assert.match(css,/@media\(max-height:480px\)\{\s*\.iberfit-dialog\.m26-exercise-media-viewer-dialog\{overflow-y:auto/);
 assert.match(css,/\.m26-exercise-media-viewer-retry\{\s*min-block-size:44px;min-inline-size:44px/);
});
const session=readFileSync(new URL('../src/m26/workflows/session-ui.js',import.meta.url),'utf8');
const i18n=readFileSync(new URL('../src/m26/ui/i18n-surface.js',import.meta.url),'utf8');
test('rest preview can enlarge authorized stills without mounting video',()=>{
 const snippet=session.slice(session.indexOf('function nextSessionPreparation('),session.indexOf('const planned=next.prescription||{};',session.indexOf('function nextSessionPreparation(')));
 assert.match(snippet,/sameExercise\?'':renderExerciseMedia\(/);
 assert.match(snippet,/compact:true,\s*fallback:false,[\s\S]*?enableViewer:true,\s*selectable:false/);
});
test('rest adjustments retain actions and have localized accessible names',()=>{
 assert.match(session,/data-session-action="rest-minus" aria-label="Reducir el descanso 15 segundos"/);
 assert.match(session,/data-session-action="rest-plus" aria-label="Añadir 15 segundos de descanso"/);
 for(const message of ['Reducir el descanso 15 segundos','Añadir 15 segundos de descanso','Reintentar imagen','Cargando referencia visual…'])assert.ok(i18n.includes("['"+message+"',"));
});
