import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source=fs.readFileSync('public/m26/app.js','utf8').replace(/\r\n/g,'\n');

test('P0 installed access checks the canonical service worker before authenticated bootstrap completes',()=>{
  const updateIndex=source.indexOf('void prepareInstalledPwaUpdate().catch(()=>{});');
  const fullAppIndex=source.indexOf('async function loadFullApplication()');
  const runtimeBootIndex=source.indexOf('if(runtime.enabled){');
  assert.ok(updateIndex>=0);
  assert.ok(fullAppIndex>updateIndex);
  assert.ok(runtimeBootIndex>fullAppIndex);
  assert.match(source,/register\(IBERFIT_CANONICAL_SW,\{scope:'\/',updateViaCache:'none'\}\)/u);
  assert.match(source,/registration\.update\?\.\(\)/u);
  assert.doesNotMatch(source,/waiting\.postMessage\?\.\(\{type:'SKIP_WAITING'\}\)/u);
  assert.match(source,/sw\.addEventListener\?\.\('controllerchange',publishWaiting\)/u);
  assert.match(source,/registration\.addEventListener\?\.\('updatefound',observeInstalling\)/u);
});

test('P0 bootstrap never leaves the installed app as a dead disabled login screen',()=>{
  assert.match(source,/startBootstrapWatchdog\(\);/u);
  assert.match(source,/8000/u);
  assert.match(source,/La carga está tardando más de lo normal\./u);
  assert.match(source,/data-bootstrap-action="repair"/u);
  assert.match(source,/installMinimalAuthBootstrap\(\);[\s\S]*startBootstrapWatchdog\(\);[\s\S]*await loadFullApplication\(\);/u);
  assert.match(source,/surfaceDeferredFullAppFailure\(error\)/u);
  assert.match(source,/renderBootstrapRecovery\(error\)/u);
  assert.match(source,/La aplicación no terminó de cargar/u);
  assert.match(source,/Reintentar carga/u);
  assert.match(source,/Reparar la app y recargar/u);
  assert.match(source,/No necesitas desinstalar IBERFIT/u);
});

test('P0 repair is surgical: clears only IBERFIT shell cache and workers, never account or local training data',()=>{
  assert.match(source,/IBERFIT_SHELL_CACHE_PREFIX='iberfit-m26-'/u);
  assert.match(source,/startsWith\(IBERFIT_SHELL_CACHE_PREFIX\)/u);
  assert.match(source,/\['\/m26\/iberfit-sw\.js','\/m26\/sw\.js'\]/u);
  assert.match(source,/registration\.unregister/u);
  assert.doesNotMatch(source,/localStorage\?*\.clear|localStorage\.clear/u);
  assert.doesNotMatch(source,/sessionStorage\?*\.clear|sessionStorage\.clear/u);
  assert.doesNotMatch(source,/indexedDB\.deleteDatabase|deleteDatabase\(/u);
  assert.doesNotMatch(source,/iberfit:m26:session|vault\.clear/u);
  assert.match(source,/No borra tus datos de cuenta ni los borradores locales/u);
});

test('P0 optional stylesheet failure degrades presentation instead of killing authentication',()=>{
  const start=source.indexOf('async function activateFullStyles()');
  const end=source.indexOf('function ensureAdaptiveLayoutStyle()',start);
  assert.ok(start>=0&&end>start);
  const block=source.slice(start,end);
  assert.match(block,/Promise\.allSettled/u);
  assert.doesNotMatch(block,/await Promise\.all\(/u);
  assert.match(block,/M26_STYLE_RECOVERY_ACTIVE/u);
});

test('P0 natural activation cannot cause a reload loop and retires legacy reload guards',()=>{
  assert.match(source,/BOOTSTRAP_UPDATE_RELOAD_KEY='m26:bootstrap-update-reload-v1'/u);
  assert.match(source,/clearBootstrapReloadGuard\(\);/u);
  const start=source.indexOf('async function prepareInstalledPwaUpdate()');
  const end=source.indexOf('function warmReleaseCacheInBackground()',start);
  assert.ok(start>=0&&end>start);
  assert.doesNotMatch(source.slice(start,end),/location\??\.reload|postMessage\s*\(|SKIP_WAITING/u);
  assert.match(source,/globalThis\.location\?\.reload\?\.\(\)/u,'explicit bootstrap repair remains possible');
});


test('P0 static login is usable before the full application module graph is ready',()=>{
  const installIndex=source.indexOf('installMinimalAuthBootstrap();');
  const loadIndex=source.indexOf('await loadFullApplication();',installIndex);
  assert.ok(installIndex>=0&&loadIndex>installIndex);
  assert.match(source,/button\[type="submit"\][\s\S]*disabled=false/u);
  assert.match(source,/root\.addEventListener\('submit',onMinimalAuthSubmit,true\)/u);
  assert.match(source,/import\('\/src\/m26\/supabase-transport\.js'\)/u);
  assert.match(source,/import\('\/src\/m26\/app\/session-vault\.js'\)/u);
  assert.match(source,/createSessionVault\(\)\.save\(session\)/u);
  assert.match(source,/await loadedApp\.resume\(\)/u);
});


test('P0 minimal-to-full auth handoff cannot launch a second login while first factor is in flight',()=>{
  const removeStart=source.indexOf('function removeMinimalAuthBootstrap');
  const submitStart=source.indexOf('async function onMinimalAuthSubmit',removeStart);
  const clickStart=source.indexOf('async function onMinimalAuthClick',submitStart);
  assert.ok(removeStart>=0&&submitStart>removeStart&&clickStart>submitStart);
  assert.match(source,/if\(minimalAuthBusy&&!force\)return false/u);
  assert.match(source,/if\(globalThis\.__IBERFIT_M26_APP__&&!minimalAuthBusy\)return/u);
  assert.match(source,/event\.stopImmediatePropagation\(\)/u);
  assert.match(source,/removeMinimalAuthBootstrap\(\{force:true\}\)/u);
  assert.match(source,/\[data-auth-action\],\[data-password-toggle\]/u);
});
