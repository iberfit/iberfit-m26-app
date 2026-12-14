import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {iberfitTranslate} from '../src/m26/ui/i18n.js';
import {renderExerciseMedia} from '../src/m26/library/exercise-media-ui.js';
const source=readFileSync(new URL('../src/m26/library/exercise-media-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/m26/library/exercise-media-viewer.css',import.meta.url),'utf8');
test('viewer translations cover all nine chrome and phase strings in each supported language',()=>{
  const keys=['title','description','close','loading','error','retry','exercise','start','end'];
  for(const key of keys){
    const spanish=iberfitTranslate(`media.viewer.${key}`,{language:'es'});
    assert.notEqual(spanish,`media.viewer.${key}`);
    for(const language of ['en','fr','pt'])assert.notEqual(iberfitTranslate(`media.viewer.${key}`,{language}),spanish);
  }
});
test('pending or other-role images do not become viewer sources',()=>{
  const exercise={id:'audit',name_es:'Sentadilla'};
  const item={exercise_id:'audit',review_status:'approved',published:true,coach_visible:true,client_visible:false,image_mode:'start_peak',image_paths:['/public/iberfit/exercises/images/audit/start.webp','/public/iberfit/exercises/images/audit/peak.webp']};
  const render=(role,patch={})=>renderExerciseMedia({manifest:{schemaVersion:1,source:{provider:'IBERFIT'},items:[{...item,...patch}]},exercise,role,enableViewer:true});
  assert.match(render('coach'),/data-exercise-media-open/);
  assert.doesNotMatch(render('client'),/data-exercise-media-open/);
  assert.doesNotMatch(render('coach',{review_status:'pending'}),/data-exercise-media-open/);
  assert.doesNotMatch(render('coach',{published:false}),/data-exercise-media-open/);
});
test('viewer preserves aspect ratio and disposes pending image work at every body reset',()=>{
  assert.match(css,/aspect-ratio:auto 4\/5/);
  assert.match(css,/object-fit:contain/);
  assert.match(source,/VIEWER_IMAGE_TIMEOUT_MS=12_000/);
  assert.match(source,/viewerFrameDisposers\.get\(frame\)\?\.\(\)/);
  assert.equal((source.match(/clearViewerBody\(/g)||[]).length,4);
  assert.match(source,/disposed=true;cancelTimer\(\)/);
  assert.match(source,/dialog\.scrollTop=0;body\.scrollTop=0/);
});
