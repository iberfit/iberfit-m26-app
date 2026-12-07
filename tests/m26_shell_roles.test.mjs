import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { createProductionState } from '../src/m26/production-state.js';
import { normalizeRole, assertClientSelectionAllowed } from '../src/m26/shell/role-policy.js';
import { navigationForRole } from '../src/m26/shell/navigation.js';
import { resolveM26Route } from '../src/m26/shell/route-guard.js';
import { createShellViewModel } from '../src/m26/shell/shell-view-model.js';
import { renderM26Shell } from '../src/m26/shell/shell-render.js';
import { resolveAdaptiveLayout } from '../src/m26/shell/shell-controller.js';

const qaClientId = '57339e70-7a99-48d6-820f-7d4a51f89d9d';
const otherClientId = '91d73166-2fc5-4a96-a27a-b6f71e24d93c';

function readyState(role, overrides = {}) {
  const identity = role === 'client'
    ? { id: '61227666-d8b4-4d1e-aa08-2405ad2000db', role, clientId: qaClientId, name: 'Cliente QA M26' }
    : { id: '2425747b-93aa-44ed-86f3-334919a1f832', role, name: role === 'admin' ? 'Admin QA' : 'Coach QA M26' };
  return createProductionState({
    hydration: { status: 'ready', error: null, confirmedAt: '2026-07-18T21:00:00Z', serverTime: '2026-07-18T21:00:00Z' },
    identity,
    environment: 'PRODUCTION',
    canary: { active: true, scope: 'allowlist', version: 'M26-GATE15-FREE-RC1' },
    selectedClientId: qaClientId,
    collections: {
      ...createProductionState().collections,
      clients: [
        { id: qaClientId, name: 'Cliente Prueba IBERFIT', modalidad: 'Híbrido' },
        { id: otherClientId, name: 'Otro cliente visible' },
      ],
    },
    ...overrides,
  });
}

test('normaliza roles humanos sin ampliar privilegios', () => {
  assert.equal(normalizeRole('Entrenador'), 'coach');
  assert.equal(normalizeRole('Cliente'), 'client');
  assert.equal(normalizeRole('Administración'), null);
});

test('Cliente recibe navegación propia sin herramientas Coach', () => {
  const nav = navigationForRole('client');
  const all = [...nav.primary, ...nav.context, ...nav.tools].map((item) => item.key);
  assert.deepEqual(nav.primary.map((item) => item.key), ['hoy', 'planificacion', 'sesion', 'progreso']);
  assert.equal(all.includes('clientes'), false);
  assert.equal(all.includes('iri'), false);
  assert.equal(all.includes('biblioteca'), false);
  assert.equal(all.includes('verificacion'), false);
});

test('Coach conserva navegación clínica-operativa completa', () => {
  const nav = navigationForRole('coach');
  const all = [...nav.primary, ...nav.context, ...nav.tools].map((item) => item.key);
  for (const area of ['hoy', 'clientes', 'expediente', 'iri', 'planificacion', 'agenda', 'sesion', 'informes', 'inteligencia', 'biblioteca', 'verificacion']) {
    assert.equal(all.includes(area), true, area);
  }
});

test('Cliente solo puede seleccionar su propio expediente visible', () => {
  const state = readyState('client');
  assert.equal(assertClientSelectionAllowed(state, qaClientId), qaClientId);
  assert.throws(() => assertClientSelectionAllowed(state, otherClientId), /M26_CLIENT_SCOPE_FORBIDDEN/);
});

test('Coach solo puede seleccionar expedientes devueltos por bootstrap', () => {
  const state = readyState('coach');
  assert.equal(assertClientSelectionAllowed(state, otherClientId), otherClientId);
  assert.throws(() => assertClientSelectionAllowed(state, '00000000-0000-4000-8000-000000000000'), /M26_CLIENT_NOT_VISIBLE/);
});

test('Cliente no puede navegar a Clientes ni Diagnóstico IRI', () => {
  const state = readyState('client');
  assert.deepEqual(resolveM26Route(state, 'clientes'), { area: 'hoy', allowed: false, reason: 'M26_ROUTE_FORBIDDEN', contextClientId: null });
  assert.deepEqual(resolveM26Route(state, 'iri'), { area: 'hoy', allowed: false, reason: 'M26_ROUTE_FORBIDDEN', contextClientId: null });
});

test('ruta Coach con contexto exige expediente seleccionado', () => {
  const state = readyState('coach', { selectedClientId: null });
  assert.deepEqual(resolveM26Route(state, 'expediente'), { area: 'clientes', allowed: false, reason: 'M26_CLIENT_CONTEXT_REQUIRED', contextClientId: null });
});

test('Cliente siempre usa su propio clientId como contexto', () => {
  const state = readyState('client', { selectedClientId: otherClientId });
  const decision = resolveM26Route(state, 'informes');
  assert.equal(decision.allowed, true);
  assert.equal(decision.contextClientId, qaClientId);
});

test('view model Cliente oculta cualquier otro cliente visible por error', () => {
  const vm = createShellViewModel(readyState('client'));
  assert.equal(vm.clientOptions.length, 1);
  assert.equal(vm.clientOptions[0].id, qaClientId);
  assert.equal(vm.canChangeClient, false);
});

test('Cliente mantiene una topbar silenciosa sin repetir su expediente ni la Guía', () => {
  const vm = createShellViewModel(readyState('client', { activeArea: 'hoy' }));
  const html = renderM26Shell(vm);
  const topbar = html.match(/<header class="m26-topbar">([\s\S]*?)<\/header>/u)?.[1]||'';
  assert.match(topbar,/<h1 id="m26-page-title">Hoy<\/h1>/u);
  assert.doesNotMatch(topbar,/Expediente activo/u);
  assert.doesNotMatch(topbar,/Guía/u);
  assert.doesNotMatch(topbar,/m26-client-context/u);
  assert.match(html,/class="m26-sidebar-guide"/u);
  assert.match(html,/Guía IBERFIT/u);
});

test('view model Coach conserva selector y contexto activo', () => {
  const vm = createShellViewModel(readyState('coach', { activeArea: 'expediente' }));
  assert.equal(vm.clientOptions.length, 2);
  assert.equal(vm.selectedClient.id, qaClientId);
  assert.equal(vm.canChangeClient, true);
  assert.equal(vm.page.title, 'Expediente IBERFIT');
});

test('operaciones pendientes no se presentan como confirmadas', () => {
  const vm = createShellViewModel(readyState('coach', {
    pendingOperations: [{ operationId: 'op-1' }],
    conflicts: [{ operationId: 'op-2' }],
  }));
  const html = renderM26Shell(vm);
  assert.match(html, /1 pendiente/);
  assert.match(html, /1 conflicto/);
  assert.doesNotMatch(html, /Todo confirmado/);
});

test('shell renderiza marca y estructura accesible sin manejadores inline', () => {
  const vm = createShellViewModel(readyState('coach', { activeArea: 'hoy' }));
  const html = renderM26Shell(vm);
  assert.match(html, /Entrenamiento personal con criterio/);
  assert.match(html, /aria-label="Navegación IBERFIT"/);
  assert.match(html, /id="m26-main"/);
  assert.doesNotMatch(html, /onclick=/i);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /Sin cambios locales pendientes/);
  assert.match(html, /<h1 id="m26-page-title">Hoy<\/h1>/u);
  assert.match(html, /class="m26-sidebar-footer"/u);
  assert.match(html, /data-m26-action="logout"/u);
  assert.doesNotMatch(html, /m26-topbar-actions[^<]*[\s\S]{0,600}data-m26-action="logout"/u);
  assert.doesNotMatch(html, /Sin operaciones pendientes/);
  assert.doesNotMatch(html, /Todo sincronizado/);
  assert.doesNotMatch(html, /Todo confirmado/);
});

test('sin hidratación el shell permanece en acceso', () => {
  const vm = createShellViewModel(createProductionState());
  assert.equal(vm.mode, 'access');
  assert.match(renderM26Shell(vm), /Confirmando identidad y permisos/);
});

test('clasifica teléfono tablet táctil y ordenador como experiencias distintas', () => {
  assert.equal(
    resolveAdaptiveLayout({
      width:390,
      coarsePointer:true,
      touchPoints:5,
    }),
    'compact-touch'
  );

  assert.equal(
    resolveAdaptiveLayout({
      width:1024,
      coarsePointer:true,
      touchPoints:5,
    }),
    'medium-touch'
  );

  assert.equal(
    resolveAdaptiveLayout({
      width:1366,
      coarsePointer:true,
      touchPoints:5,
    }),
    'expanded-touch'
  );

  assert.equal(
    resolveAdaptiveLayout({
      width:1366,
      coarsePointer:false,
      touchPoints:0,
    }),
    'expanded-pointer'
  );

  assert.equal(
    resolveAdaptiveLayout({
      width:1920,
      coarsePointer:false,
      touchPoints:0,
    }),
    'expanded-pointer'
  );
});

test('navegación móvil prioriza las acciones frecuentes y conserva Más', () => {
  assert.deepEqual(
    navigationForRole('coach').mobile.map((item)=>item.key),
    ['hoy','clientes','agenda','mensajes']
  );

  assert.deepEqual(
    navigationForRole('client').mobile.map((item)=>item.key),
    ['hoy','planificacion','sesion','progreso']
  );
});

test('Client topbar never broadcasts internal recovery counts while Coach retains operational status',()=>{
  const raw=readyState('client',{activeArea:'hoy',
    pendingOperations:[{operationId:'op-pending'}],
    conflicts:[{operationId:'op-conflict'}]});
  const vm=createShellViewModel(raw);
  const html=renderM26Shell(vm);
  const top=html.match(/<header class="m26-topbar">([\s\S]*?)<\/header>/u)?.[1]||'';
  assert.doesNotMatch(top,/m26-operation-status|pendiente|conflicto/u);
  assert.match(html,/id="m26-main"/u);
  const coach=renderM26Shell(createShellViewModel(readyState('coach',{
    pendingOperations:[{operationId:'op-pending'}],
    conflicts:[{operationId:'op-conflict'}]})));
  assert.match(coach,/m26-operation-status/u);
});

test('UX08D professional sync evidence is a single readable nonblocking main notice',()=>{
 const vm=createShellViewModel(readyState('coach',{pendingOperations:[{operationId:'one'}],conflicts:[{operationId:'two'}]}));
 const html=renderM26Shell(vm);
 const main=html.match(/<main id="m26-main"[^>]*>([\s\S]*?)<\/main>/u)?.[1]||'';
 assert.match(main,/m26-operation-status-notice is-conflict" role="status" aria-live="polite" aria-atomic="true"/u);
 assert.match(main,/Sincronización de cambios · 1 pendiente · 1 conflicto/u);
 assert.match(main,/Revisa el estado de los cambios antes de repetir una acción/u);
 assert.equal((html.match(/m26-operation-status-notice/g)||[]).length,1);
 const pending=renderM26Shell(createShellViewModel(readyState('coach',{pendingOperations:[{operationId:'one'}]})));
 assert.match(pending,/Estos cambios todavía no están confirmados/u);
 const client=renderM26Shell(createShellViewModel(readyState('client',{pendingOperations:[{operationId:'one'}]})));
 assert.doesNotMatch(client,/m26-operation-status-notice/u);
 assert.doesNotMatch(renderM26Shell(createShellViewModel(readyState('coach'))),/m26-operation-status-notice/u);
});
test('UX08D mobile notice is not hidden by legacy topbar rules',()=>{
 const css=readFileSync('src/m26/design/runtime-static.css','utf8');
 const shell=readFileSync('src/m26/shell/shell.css','utf8');
 assert.match(css,/\.m26-main>\.m26-operation-status-notice\{\s*display:flex!important/u);
 assert.doesNotMatch(shell,/\.m26-operation-status\s*\{\s*display:\s*none/u);
 assert.doesNotMatch(css,/kbd,\.m26-operation-status\{display:none/u);
 assert.match(css,/\.m26-topbar-actions \.m26-operation-status span:last-child\{display:none!important\}/u);
});
