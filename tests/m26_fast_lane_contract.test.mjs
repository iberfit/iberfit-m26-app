import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const runner=await readFile(new URL('../scripts/fast_lane_affected_tests.mjs',import.meta.url),'utf8');
const workflow=await readFile(new URL('../.github/workflows/fast-lane.yml',import.meta.url),'utf8');
const remoteGates=await readFile(new URL('../.github/workflows/remote-gates.yml',import.meta.url),'utf8');
const docs=await readFile(new URL('../docs/IBERFIT_FAST_LANE.md',import.meta.url),'utf8');

test('Fast Lane selecciona tests afectados y verifica PWA antes de regresión completa',()=>{
  assert.match(runner,/git[^\n]*diff/u);
  assert.match(runner,/generate_rc58_app_shell\.mjs','--check'/u);
  assert.match(runner,/m26_rc75_native_workspace_stability\.test\.mjs/u);
  assert.match(runner,/m26_rc71_2_preferences_i18n\.test\.mjs/u);
  assert.match(runner,/m26_rc58_5c_b_app_integrity\.test\.mjs/u);
  assert.match(runner,/recovery','fast-lane'/u);
  assert.match(runner,/FAST_LANE=GREEN/u);
  assert.match(runner,/FAST_LANE=RED/u);
});

test('workflow Fast Lane es PR-only hacia integración, cancelable y conserva diagnóstico',()=>{
  assert.match(workflow,/pull_request:/u);
  assert.match(workflow,/canary\/rc74-4/u);
  assert.match(workflow,/timeout-minutes:\s*8/u);
  assert.match(workflow,/cancel-in-progress:\s*true/u);
  assert.match(workflow,/fetch-depth:\s*0/u);
  assert.match(workflow,/persist-credentials:\s*false/u);
  assert.match(workflow,/fast_lane_affected_tests\.mjs/u);
  assert.match(workflow,/upload-artifact@v4/u);
  assert.match(workflow,/retention-days:\s*14/u);
});

test('gates remotos solo corren para cambios relevantes y reutilizan caché npm',()=>{
  assert.match(remoteGates,/branches:\s*\n\s*- canary\/rc74-4\s*\n\s*paths:/u);
  for(const path of ["'src/m26/app/**'","'src/m26/security/**'","'src/m26/supabase-transport.js'","'scripts/remote-gates/run_authenticated_readonly_gate.mjs'","'scripts/remote-gates/readonly-network-policy.mjs'","'scripts/remote-gates/readonly-gate-bootstrap-privacy.mjs'","'scripts/remote-gates/readonly-gate-client-isolation.mjs'","'src/m26/command-catalog.js'","'qa/rc64/**'","'supabase/migrations/**'","'supabase/qa-migrations/**'","'.github/workflows/m44-encrypted-disaster-recovery.yml'"]){
    assert.ok(remoteGates.includes(path),`security-relevant remote gate path missing: ${path}`);
  }
  const push=remoteGates.split('  push:')[1]?.split('  workflow_dispatch:')[0]||'';
  for(const broad of ["'src/**'","'public/**'","'scripts/**'","'scripts/remote-gates/**'","'qa/**'","'tests/**'","'package.json'","'package-lock.json'"]){
    assert.ok(!push.includes(broad),`remote gate wildcard still produces redundant Supabase QA traffic: ${broad}`);
  }
  assert.match(remoteGates,/persist-credentials:\s*false/u);
  assert.match(remoteGates,/cache:\s*'npm'/u);
  assert.match(remoteGates,/READ_ONLY_REMOTE_GATE/u);
  assert.match(remoteGates,/M26_QA_ONLY:\s*'true'/u);
});

test('documentación no convierte presupuesto de tiempo en bypass de seguridad',()=>{
  assert.match(docs,/inferior a 10 minutos/u);
  assert.match(docs,/nunca se salta el gate/u);
  assert.match(docs,/RLS, ABAC, WebAuthn, fail-closed/u);
  assert.match(docs,/CI, auditoría continua y Fast Lane son paralelos/u);
});

test('Fast Lane usa la base inmutable del evento sin recuperar credenciales ni hacer fetch',()=>{
  const resolver=workflow.split('      - name: Resolver base exacta')[1]?.split('      - name: Fast Lane')[0]||'';
  assert.match(resolver,/PR_BASE_SHA: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/u);
  assert.match(resolver,/git cat-file -e "\$\{PR_BASE_SHA\}\^\{commit\}"/u);
  assert.match(resolver,/git merge-base --is-ancestor "\$PR_BASE_SHA" HEAD/u);
  assert.match(resolver,/ref=\$PR_BASE_SHA/u);
  assert.match(resolver,/ref=HEAD\^/u);
  assert.doesNotMatch(resolver,/git fetch|github\.base_ref/u);
});
