import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const nativeWorkspace=fs.readFileSync('src/m26/ui/native-workspace.js','utf8');
const adminRoute=fs.readFileSync('src/m26/admin/route-render.js','utf8');

test('lead capture is never presented as real client onboarding',()=>{
  assert.match(nativeWorkspace,/eyebrow\.textContent='Prospección'/u);
  assert.match(nativeWorkspace,/title\.textContent='Registrar un contacto'/u);
  assert.match(nativeWorkspace,/utiliza “Nuevo cliente” para crear su expediente real/u);
  assert.doesNotMatch(nativeWorkspace,/eyebrow\.textContent='Alta de cliente'/u);
  assert.doesNotMatch(nativeWorkspace,/open\.textContent='Empezar alta'/u);
});

test('real client wizard remains the explicit path that creates the expediente and invitation',()=>{
  assert.match(adminRoute,/<h3>Nueva persona<\/h3>/u);
  assert.match(adminRoute,/Crear persona y preparar acceso/u);
  assert.match(adminRoute,/Punto de entrada/u);
  assert.match(adminRoute,/IBERFIT creará el expediente/u);
  assert.match(adminRoute,/Diagnóstico IRI · recomendado/u);
  assert.match(adminRoute,/Iniciar entrenamiento/u);
  assert.match(adminRoute,/data-admin-form="client-create"|form\('client-create'/u);
});

test('lead capture is collapsed canonically before runtime enhancement',()=>{
  assert.match(adminRoute,/data-admin-lead-disclosure/u);
  assert.match(adminRoute,/<details class="m26-admin-panel m26-admin-lead-capture m26-admin-lead-disclosure"/u);
  assert.match(adminRoute,/<summary class="m26-admin-lead-summary"/u);
  assert.match(adminRoute,/form\('lead-create'/u);
  assert.doesNotMatch(adminRoute,/data-admin-lead-disclosure[^>]*\sopen(?:\s|>)/u);
  assert.match(nativeWorkspace,/canonicalDisclosure=form\.closest\?\.\('\[data-admin-lead-disclosure\]'\)/u);
  assert.match(nativeWorkspace,/if\(canonicalDisclosure\)\{[\s\S]*?return;/u);
});
