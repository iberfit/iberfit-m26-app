import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read=(path)=>fs.readFileSync(path,'utf8').replace(/\r\n/g,'\n');

test('RC75 elimina el bucle de hidratación DOM que podía bloquear la selección de cliente',()=>{
  const productivity=read('src/m26/productivity/coach-productivity.js');
  assert.doesNotMatch(productivity,/MutationObserver/u);
  assert.match(productivity,/store\.subscribe\(queueHydrate\)/u);
  assert.match(productivity,/m26:shell-rendered/u);
  assert.match(productivity,/setHtmlIfChanged/u);
});

test('RC75 centraliza la selección y evita trabajo si el cliente ya está activo',()=>{
  const shell=read('src/m26/shell/shell-controller.js');
  assert.match(shell,/function switchClient/u);
  assert.match(shell,/sameClient/u);
  assert.match(shell,/m26ClientSwitching/u);
  assert.match(shell,/m26:shell-rendered/u);
  assert.match(shell,/enhanceNativeWorkspace/u);
});

test('RC75 mantiene búsqueda y Ajustes como superficies nativas accesibles',()=>{
  const native=read('src/m26/ui/native-workspace.js');
  assert.match(native,/m26-coach-command-dialog/u);
  assert.match(native,/m26-settings-popover/u);
  assert.match(native,/clip-path:inset\(50%\)/u);
  assert.match(native,/data-m26-settings-session/u);
  assert.match(native,/Busca un cliente, sección o acción/u);
});

test('RC75 mantiene alta guiada y la evolución ADMIN exige invitación real sin fingir activación',()=>{
  const native=read('src/m26/ui/native-workspace.js');
  const admin=read('src/m26/admin/controller.js');
  const render=read('src/m26/admin/route-render.js');
  const transport=read('src/m26/admin/transport.js');
  assert.match(native,/data-admin-intake-open/u);
  assert.match(native,/Registrar un contacto/u);
  assert.match(native,/Guardar contacto/u);
  assert.match(native,/utiliza “Nuevo cliente” para crear su expediente real/u);
  assert.doesNotMatch(native,/Nueva alta, sin perder información/u);
  assert.match(admin,/ADMIN_LEAD_CREAR/u);
  assert.match(admin,/ADMIN_CLIENTE_CREAR/u);
  assert.match(render,/Crear persona y preparar acceso/u);
  assert.match(render,/Diagnóstico IRI · recomendado/u);
  assert.match(render,/Iniciar entrenamiento/u);
  assert.match(render,/nunca bloquea el entrenamiento/u);
  assert.match(transport,/iberfit-admin-client-invite-v1/u);
  assert.doesNotMatch(admin,/activatedAt\s*:/u);
  assert.doesNotMatch(admin,/status\s*:\s*['"]activo['"]/u);
});

test('RC75 mantiene fail-closed en el backend canónico V12 sin bloquear producción',()=>{
  const transport=read('src/m26/supabase-transport.js');
  const native=read('src/m26/ui/native-workspace.js');
  assert.doesNotMatch(transport,/M26_CLIENT_CREATE_CANARY_ONLY/u);
  assert.match(transport,/iberfit_client_onboarding_preflight_v12/u);
  assert.match(transport,/iberfit_create_client_draft_v12/u);
  assert.match(transport,/M26_CLIENT_ONBOARDING_BACKEND_REQUIRED/u);
  assert.match(transport,/M26_CLIENT_ONBOARDING_BACKEND_NOT_READY/u);
  assert.match(transport,/M26_CLIENT_CREATE_INVALID_RESPONSE/u);
  assert.doesNotMatch(native,/service_role|service-role|SUPABASE_SERVICE/iu);
});

test('command dialog adapts to short mobile viewports with independently scrollable results',()=>{
  const native=read('src/m26/ui/native-workspace.js');
  assert.match(native,/\.m26-coach-command-dialog\{[^}]*max-height:min\(85dvh,42rem\)!important;display:flex!important;flex-direction:column!important;min-height:0!important;overflow:auto!important/u);
  assert.match(native,/\.m26-coach-command-results\{[^}]*flex:1 1 auto!important;min-height:0!important;[^}]*overflow:auto!important;overscroll-behavior:contain!important/u);
  assert.match(native,/\.m26-coach-command-backdrop\{padding:max\(\.65rem,env\(safe-area-inset-top\)\)/u);
});

test('runtime stylesheet preserves command overlay geometry and compact launcher access',()=>{
  const native=read('src/m26/ui/native-workspace.js');
  const runtime=read('src/m26/design/runtime-static.css');
  for(const selector of ['.m26-coach-command-backdrop','.m26-coach-command-dialog','.m26-coach-command-results']){
    const start=native.indexOf(selector+'{');
    const rule=native.slice(start,native.indexOf('}',start)+1);
    assert.ok(start>=0&&runtime.includes(rule),selector+' runtime style must match source');
  }
  const adaptive=read('src/m26/design/adaptive-layout.css');
  assert.match(adaptive,/\[data-m26-layout="compact-touch"\] \.m26-coach-command-launcher \{[^}]*display: inline-flex;[^}]*min-height: 44px;/u);
});

test('compact Coach and Admin command row is shared by adaptive and production styles',()=>{
  const adaptive=read('src/m26/design/adaptive-layout.css');
  const runtime=read('src/m26/design/runtime-static.css');
  const marker='/* Interaction Excellence · compact command row.';
  const start=adaptive.indexOf(marker);
  assert.ok(start>=0);
  assert.ok(runtime.includes(adaptive.slice(start).trim()));
  assert.match(adaptive,/grid-template-columns:auto minmax\(0,1fr\)!important;/u);
  assert.match(adaptive,/grid-column:2!important;grid-row:1!important;min-width:0!important;/u);
});
