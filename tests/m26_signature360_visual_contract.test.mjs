import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(p)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const css=read('src/m26/design/iberfit-premium-v3.css');
const render=read('src/m26/modules/route-render.js');
const media=read('src/m26/library/exercise-media-ui.js');
const html=read('public/m26/index.html');

test('SIGNATURE 360 uses actual role surfaces and canonical token system',()=>{
 assert.equal(css.split('IBERFIT SIGNATURE 360 - Approved three-role experience').length,2);
 for(const role of ['admin','coach','client'])assert.match(css,new RegExp('data-m26-role="'+role+'"'));
 assert.match(css,/--iberfit-color-forest-900/);
 assert.match(css,/--iberfit-color-gold-300/);
 assert.match(html,/\/src\/m26\/design\/iberfit-premium-v3\.css/);
});

test('SIGNATURE 360 addresses actual library templates, not a demo',()=>{
 assert.match(media,/class="m26-library-card"/);
 assert.match(media,/class="m26-library-details"/);
 assert.match(media,/data-exercise-rename-form/);
 assert.match(css,/grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,22rem\),1fr\)\)/);
 assert.match(css,/@media\(max-width:390px\)/);
});

test('SIGNATURE 360 keeps real Coach and Client controls accessible',()=>{
 assert.match(render,/m26-coach-home-command/);
 assert.match(render,/m26-coach-home-quick/);
 assert.match(render,/data-workflow-action="start-published-session"/);
 assert.match(css,/data-client-session-primary/);
 for(const re of [/:focus-visible/,/prefers-reduced-motion/,/forced-colors:active/,/max-width:680px/])assert.match(css,re);
});


test('SIGNATURE 360 preserves searchable real library and collapses only secondary creation form',()=>{
 const render=read('src/m26/modules/route-render.js');
 assert.match(render,/class="m26-panel m26-panel-soft m26-library-create-disclosure"/);
 assert.match(render,/data-exercise-create-form data-guided-required-form/);
 assert.match(render,/data-library-search/);
 assert.match(render,/data-library-grid/);
 assert.match(render,/data-library-status/);
 assert.match(render,/data-exercise-create-status/);
 const scope=render.slice(render.indexOf("const creation=canCreate?"));
 assert.ok(scope.indexOf("data-exercise-create-form")<scope.indexOf("</form></div></details>"));
 assert.match(css,/m26-exercise-media-open-label/);
});
test('SIGNATURE 360 keeps the real three-role home and workout surfaces',()=>{
 assert.match(render,/m26-client-home-primary-zone/);
 assert.match(render,/m26-client-home-hero/);
 assert.match(render,/m26-coach-home-command/);
 assert.match(render,/m26-planning-workbench-v2/);
 assert.match(css,/m26-library-create-disclosure/);
 assert.match(css,/m26-client-home-compass-actions/);
});


test('SIGNATURE 360 quiet gold finish respects approved references and official identity',()=>{
 const brand=JSON.parse(read('src/m26/design/brand-truth.json'));
 assert.equal(brand.officialAsset.path,'public/isotipo-iberfit.png');
 assert.equal(brand.officialAsset.useAsIs,true);
 assert.equal(brand.officialAsset.recolorFromUiTokens,false);
 const marker='SIGNATURE 360 · APPROVED QUIET GOLD MASTER FINISH · 2026-11-12';
 assert.equal(css.split(marker).length,2);
 const finish=css.slice(css.indexOf(marker));
 assert.match(css,/url\('?"?\/m26\/assets\/brand\/2027\/iberfit-isotipo-dorado\.svg/);
 for(const role of ['admin','coach','client'])assert.match(finish,new RegExp('data-m26-role="'+role+'"'));
 assert.match(finish,/--s360-quiet-border:rgba\(197,160,89,\.16\)/);
 assert.match(finish,/--s360-quiet-border-strong:rgba\(197,160,89,\.32\)/);
 assert.doesNotMatch(finish,/text-shadow:0 0|box-shadow:0 0|drop-shadow\(0 0/);
 for(const required of ['.m26-admin-table','.m26-session-builder-v2','.m26-session-live-v3','.m26-client-home-primary-zone','.m26-library-card']){
   assert.ok(finish.includes(required),required);
 }
});
test('SIGNATURE 360 responsive finish does not replace interactions or introduce fictitious records',()=>{
 const marker='SIGNATURE 360 · APPROVED QUIET GOLD MASTER FINISH · 2026-11-12';
 const finish=css.slice(css.indexOf(marker));
 for(const breakpoint of [1024,680])assert.match(finish,new RegExp('@media\\(max-width:'+breakpoint+'px\\)'));
 assert.match(finish,/@media\(forced-colors:active\)/);
 assert.match(finish,/@media\(prefers-reduced-motion:reduce\)/);
 // Native details marker and state-driven hidden search notice are not interactive content.
 assert.match(render,/data-client-search-empty hidden/);
 const interactiveFinish=finish.replace('.m26-client-directory-route .m26-directory-disclosure-summary::-webkit-details-marker{display:none}','').replace('.m26-client-directory-route .m26-directory-no-matches[hidden]{display:none!important}','');
 assert.doesNotMatch(interactiveFinish,/content:url\(|pointer-events:none|visibility:hidden|display:none|!important/);
 assert.match(render,/data-workflow-action="start-published-session"/);
 assert.match(html,/\/src\/m26\/design\/iberfit-premium-v3\.css/);
});

test('SIGNATURE 360 never overrides the certified U96 Client 1640px/Coach 1920px UHD route caps',()=>{
 const source=readFileSync(new URL('../src/m26/design/iberfit-premium-v3.css',import.meta.url),'utf8');
 const cap=source.indexOf('max-inline-size:min(1640px,100%)');
 const master=source.indexOf('/* IBERFIT SIGNATURE 360 - Approved three-role experience');
 assert.ok(cap>0&&master>cap);
 const universal=source.slice(master).match(/\.m26-shell\[data-m26-role\] \.m26-main :is\(\.m26-route,\.m26-admin-route\)\{([^}]*)\}/u);
 assert.ok(universal,'SIGNATURE must retain the real route normalization selector');
 assert.match(universal[1],/min-inline-size:0/u);
 assert.doesNotMatch(universal[1],/max-inline-size|max-width/u,
   'The later generic CSS must not overwrite Client 1640px / Coach Admin 1920px 4K caps');
 assert.match(source,/max-inline-size:min\(1920px,100%\)/u);
});

test('Norte editorial finish uses the approved forest palette in place, with role-specific typography and without green illumination',()=>{
 const marker='/* Norte editorial composition:';
 const finish=css.slice(css.indexOf(marker),css.indexOf('/* IBERFIT Guided Session 360'));
 assert.ok(finish.startsWith(marker));
 for(const [token,value] of [['base','#0B1310'],['raised','#192E24'],['deep','#13221C']])
  assert.ok(css.includes('--s360-emerald-'+token+':'+value+';'));
 assert.doesNotMatch(finish,/rgba\(131,178,109|rgba\(44,111,78|rgba\(135,172,114/);
 assert.match(finish,/data-m26-role="coach"[^{}]*\{font-family:var\(--iberfit-font-family-ui\)/);
 assert.match(finish,/forced-colors:active/);
});

test('Norte inherited role palette agrees with the final visual finish, not an earlier saturated override',()=>{
 const active=css.slice(css.indexOf('/* M41 · One visual grammar'),css.indexOf('/* Norte editorial composition:'));
 for(const [name,value] of [['canvas','#0B1310'],['surface','#13221C'],['surface-raised','#192E24'],['gold','#C5A059'],['focus','#D7BA7C']]){
   assert.ok(active.includes('--iberfit-v3-'+name+':'+value+';'),name);
 }
 assert.doesNotMatch(active,/--iberfit-v3-canvas:#051e15|--iberfit-v3-surface:#17291F|--iberfit-v3-gold:var\(--iberfit-signature-caramel\)/);
 const browser=read('qa/live-workout/live-workout-browser.spec.mjs');
 assert.match(browser,/effective inherited Norte palette/);
 assert.match(browser,/actual workspace backdrop/);
});


test('Norte local home composition preserves distinct role typography and narrow Coach summary',()=>{
 const stitch=css.slice(css.indexOf('/* Stitch V2.3 composition'),css.indexOf('/* U63 · Stitch technical depth'));
 for(const token of ['--stitch-canvas:#0B1310','--stitch-surface:#192E24','--stitch-text:#F5F5F0','--stitch-muted:#BAC8C0','--stitch-action:#D7BA7C'])assert.ok(stitch.includes(token),token);
 assert.match(css,/\.m26-coach-home-glance>\.m26-coach-home-sync\{grid-column:1\/-1;min-height:44px/);
 assert.match(css,/@media\(max-width:350px\)\{\s*\.m26-shell\[data-m26-role="coach"\][^{}]+\.m26-coach-home-glance\{grid-template-columns:minmax\(0,1fr\)\}/);
});
