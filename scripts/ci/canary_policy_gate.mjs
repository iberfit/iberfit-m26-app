import {execFileSync} from 'node:child_process';
import {appendFile} from 'node:fs/promises';

const ALWAYS_REQUIRED=Object.freeze(['validate']);

function normalizePath(value){
  return String(value||'')
    .replaceAll('\\','/')
    .replace(/^\.\//u,'')
    .trim();
}

function isWithin(path,prefix){
  return path===prefix||path.startsWith(`${prefix}/`);
}

export function isFastLaneRelevant(file){
  const path=normalizePath(file);
  return [
    'src/m26',
    'public/m26',
    'tests',
    'scripts',
    '.github/workflows',
  ].some((prefix)=>isWithin(path,prefix));
}

export function isContinuousAuditRelevant(file){
  const path=normalizePath(file);
  if([
    'public/m26',
    'src/m26',
    'qa/p0-pwa-upgrade',
    'scripts/audit',
    'scripts/lib',
    'tests',
  ].some((prefix)=>isWithin(path,prefix))){
    return true;
  }

  return new Set([
    'package.json',
    'package-lock.json',
    'playwright.p0-pwa-upgrade.config.mjs',
    '.github/workflows/ci.yml',
    '.github/workflows/remote-gates.yml',
    '.github/workflows/hosted-auth-security-hardening.yml',
    '.github/workflows/production-promote.yml',
    '.github/workflows/continuous-app-audit.yml',
  ]).has(path);
}

export function isDeviceExperienceRelevant(file){
  const path=normalizePath(file);
  if([
    'src/m26',
    'public/m26',
    'qa',
    'supabase/functions/iberfit-qa-webauthn-cert-broker',
  ].some((prefix)=>isWithin(path,prefix))){
    return true;
  }

  return new Set([
    'playwright.authenticated.config.mjs',
    'playwright.client-guided-welcome.config.mjs',
    'playwright.device-experience.config.mjs',
    'playwright.authenticated-visual.config.mjs',
    'playwright.admin-interaction.config.mjs',
    'playwright.daily-admin-visual.config.mjs',
    'playwright.p0-pwa-upgrade.config.mjs',
    'playwright.coach-webauthn-recurring.config.mjs',
    'docs/DEVICE_EXPERIENCE_POLICY.md',
    'tests/m26_device_experience_gate_contract.test.mjs',
    'tests/m26_coach_webauthn_recurring_contract.test.mjs',
    '.github/workflows/device-experience-gate.yml',
    '.github/workflows/coach-webauthn-recurring.yml',
    'scripts/release/verify_frontend_only_promotion.mjs',
    'scripts/release/verify_backend_preactivated.mjs',
    'scripts/release/verify_signature_report_edges.mjs',
    'scripts/release/verify_ultimate360_report_scope.mjs',
  ]).has(path);
}

export function isAuthenticatedInteractionRelevant(file){
  const path=normalizePath(file);
  if([
    'src/m26/app',
    'src/m26/design',
    'src/m26/engagement',
    'src/m26/shell',
    'src/m26/ui',
  ].some((prefix)=>isWithin(path,prefix))){
    return true;
  }

  return new Set([
    'src/m26/modules/route-render.js',
    'qa/rc64/authenticated-interaction.spec.mjs',
    'qa/rc64/secure-current-source-auth.mjs',
    'qa/rc64/build-authenticated-surface.mjs',
    'qa/rc64/real-shell-server.mjs',
    'playwright.authenticated-interaction.config.mjs',
    '.github/workflows/authenticated-client-interaction.yml',
  ]).has(path);
}

// RC39 session changes must execute the isolated session QA matrix, not only
// the general Node/Device gates. Absent checks remain pending (fail closed).
// Mirror the guarded Session QA workflow path filters exactly. A session
// controller/UI edit must not be mergeable if its browser/remote gate is red.
const SESSION_QA_EXACT_FILES=new Set([
  'src/m26/rc39/route-render.js',
  'src/m26/rc39/session-policy.js',
  'src/m26/command-bus.js',
  'src/m26/ui/i18n-surface-session.js',
  'src/m26/design/role-surfaces.css',
  'src/m26/design/premium-ux.css',
  'playwright.live-workout.config.mjs',
  'tests/canary_session_preview_role_experience.test.mjs',
  'scripts/run_node_tests_offline.mjs',
  'scripts/offline_network_guard.mjs',
  'scripts/remote-gates/run_authenticated_readonly_gate.mjs',
  'package.json',
  '.github/workflows/session-qa-isolated.yml',
]);
const SESSION_QA_PATH_PATTERNS=Object.freeze([
  /^src\/m26\/workflows\/session-[^/]+\.js$/u,
  /^qa\/live-workout\/.+$/u,
  /^tests\/m26_session[^/]*\.test\.mjs$/u,
  /^tests\/m26_live_workout[^/]*\.test\.mjs$/u,
  /^tests\/m26_[^/]*draft_recovery\.test\.mjs$/u,
]);
export function isSessionQARelevant(file){
  const path=normalizePath(file);
  return SESSION_QA_EXACT_FILES.has(path)
    ||SESSION_QA_PATH_PATTERNS.some(pattern=>pattern.test(path));
}

// The guarded QA workflow owns these path filters. Keep parity covered by
// regression tests; the aggregate handles the existing exact-head dedupe.
const QA_REAL_WRITE_EXACT_FILES=new Set([
  'scripts/remote-gates/run_qa_m42_avatar_private_gate.mjs',
  'scripts/ops/qa_same_head_run_dedupe.mjs',
  'tests/m26_p0_qa_same_head_dedupe.test.mjs',
  'scripts/remote-gates/run_qa_real_write_gate.mjs',
  'scripts/remote-gates/release_qa_auth_sessions.mjs',
  'scripts/remote-gates/qa_client_identity_rpc.mjs',
  'scripts/remote-gates/qa_m42_readonly_future_iat_retry.mjs',
  'tests/m26_qa_m42_readonly_future_iat_retry.test.mjs',
  'tests/m26_p0_free_qa_identity_projection_contract.test.mjs',
  'tests/m26_p0_free_qa_trigger_routing_contract.test.mjs',
  'scripts/remote-gates/qa_client_delete_acl_denial.mjs',
  'scripts/remote-gates/run_qa_connected360_v45_write_gate.mjs',
  'scripts/remote-gates/run_qa_m43_coach_client_write_gate.mjs',
  'scripts/remote-gates/qa_m43_minimal_bootstrap_visibility.mjs',
  'scripts/remote-gates/qa_m43_owner_projection.mjs',
  'qa/rc64/qa-supabase-wire-meter.mjs',
  'tests/m26_p0_free_wire_meter.test.mjs',
  'qa/rc64/m43-client-interactive.spec.mjs',
  'tests/m26_p0_free_qa_m43_owner_projection.test.mjs',
  'tests/m26_p0_free_qa_m43_minimal_visibility.test.mjs',
  'scripts/remote-gates/m43-qa-fixture-safety.mjs',
  'scripts/remote-gates/m43-qa-retained-history-v3.json',
  'scripts/remote-gates/m43-qa-retained-history-v4.json',
  'scripts/remote-gates/m43-qa-retained-history-v5.json',
  'scripts/remote-gates/m43-qa-retained-history-v6.json',
  'scripts/remote-gates/m43-qa-retained-history-v7.json',
  'scripts/remote-gates/m43-qa-retained-history-v8.json',
  'scripts/remote-gates/m43-qa-retained-history-v9.json',
  'scripts/remote-gates/m43-qa-retained-history-v10.json',
  'scripts/remote-gates/m43-qa-retained-history-v11.json',
  'scripts/remote-gates/m43-qa-retained-history-v12.json',
  'scripts/remote-gates/m43-qa-retained-history-v13.json',
  'tests/m26_universal_m43_qa_retention_v4.test.mjs',
  'tests/m26_universal_m43_qa_retention_v5.test.mjs',
  'tests/m26_universal_m43_qa_retention_v6.test.mjs',
  'tests/m26_universal_m43_qa_retention_v7.test.mjs',
  'tests/m26_universal_m43_qa_retention_v8.test.mjs',
  'tests/m26_universal_m43_qa_retention_v10.test.mjs',
  'tests/m26_universal_m43_qa_retention_v11.test.mjs',
  'tests/m26_universal_m43_qa_retention_v12.test.mjs',
  'tests/m26_universal_m43_qa_retention_v13.test.mjs',
  'scripts/remote-gates/m43-writer-handoff.mjs',
  'src/m26/profile/client-avatar.js',
  'src/m26/exercises/catalog.js',
  'src/m26/production-state.js',
  'qa/rc64/m43-client-real-history.spec.mjs',
  'qa/rc64/m43-coach-real-workspace.spec.mjs',
  'tests/m26_p0_free_m43_browser_session_cleanup_contract.test.mjs',
  'qa/rc64/secure-current-source-auth.mjs',
  'playwright.m43-interactive-client.config.mjs',
  'playwright.m43-authenticated-browser.config.mjs',
  'scripts/remote-gates/run_qa_iri_report_emission_gate.mjs',
  'scripts/remote-gates/prepare_qa_iri_document_fixture.mjs',
  '.github/workflows/qa-real-write-cert.yml',
  'src/m26/command-bus.js',
  'src/m26/supabase-transport.js',
]);
const QA_REAL_WRITE_PREFIXES=Object.freeze([
  'supabase/qa-migrations',
  'supabase/qa-rollbacks',
  'src/m26/workflows',
  'src/m26/communication',
  'supabase/migrations',
  'supabase/functions/iberfit-admin-client-invite-v1',
  'supabase/functions/iberfit-iri-report-emission-v1',
  'supabase/functions/iberfit-qa-iri-document-fixture',
]);
export function isRealWriteQARelevant(file){
  const path=normalizePath(file);
  return QA_REAL_WRITE_EXACT_FILES.has(path)||
    QA_REAL_WRITE_PREFIXES.some(prefix=>path.startsWith(prefix+'/'));
}


// Specialized local gates are mandatory when their existing PR path filters
// match. Keep parity with workflow YAML (tested independently); this never
// substitutes for the authenticated or physical acceptance after integration.
const SPECIALIZED_GATES=Object.freeze([
 {"workflow":".github/workflows/product-excellence-recovery-isolated.yml","paths":[".github/workflows/product-excellence-recovery-isolated.yml","qa/ex64/**","qa/ex65/**","src/m26/command-bus.js","src/m26/platform/**","src/m26/engagement/**","src/m26/intelligence/action-outcome.js","src/m26/ui/i18n*.js","scripts/ex59_stage_action_outcome.mjs","scripts/ex60_stage_action_receipts.mjs","supabase/migrations/**","tests/m26_2027_*recovery*.test.mjs"],"checks":["native-indexeddb","isolated-postgres-wrappers"]},
 {"workflow":".github/workflows/product-excellence-preparation-isolated.yml","paths":[".github/workflows/product-excellence-preparation-isolated.yml","qa/ex77/**","docs/product/ex42/preparation-write-guard.sql","docs/product/ex43/u31-reviewed-definition.sql.txt","docs/product/ex44/u60-reviewed-definition.sql.txt","scripts/ex42_preparation_sql_probe.mjs","scripts/ex43_stage_dated_preparation.mjs","scripts/ex44_stage_preparation_reader.mjs","scripts/ex45_stage_ordinary_preparation.mjs","supabase/migrations/20261013162700_m37_start_patch_integrity.sql","supabase/migrations/20261025203500_signature_u32_private_coach_occurrence_batch_v1.sql","tests/m26_2027_ex77_preparation_certification.test.mjs","tests/m26_2027_ex77_dated_writer_transactions.test.mjs","tests/m26_2027_ex77_outer_writer_transactions.test.mjs","tests/m26_2027_ex77_concurrency.test.mjs","tests/m26_2027_ex77_authorization.test.mjs","tests/m26_2027_ex77_revocation_transition.test.mjs","tests/m26_2027_ex77_writer_authorization.test.mjs","tests/m26_2027_ex77_concurrent_closure.test.mjs","tests/m26_2027_ex77_dated_read_transport.test.mjs","tests/m26_2027_preparation_private_read.test.mjs","tests/helpers/preparation-private-read-fixture.mjs","docs/product/ex90/dated-preparation-read-gateway.sql.txt","src/m26/supabase-transport.js","scripts/ex91_stage_ordinary_readback.mjs","tests/m26_2027_ex77_ordinary_readback.test.mjs","src/m26/workflows/ordinary-preparation-reader.js","tests/m26_2027_ex77_ordinary_read_transport.test.mjs","src/m26/workflows/ordinary-preparation-command.js","tests/m26_2027_ex77_ordinary_preparation_command.test.mjs","scripts/ex87_stage_revocation_transition.mjs"],"checks":["isolated-pg17-preparation-ddl-reader"]},
 {workflow:".github/workflows/m26-c-connected360-isolated-pg17.yml",
  paths:[
   "supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql",
   "supabase/rollbacks/20261111131000_connected360_v47_last_seven_owner_history.rollback.sql",
   "scripts/data-safety/m26_c_v47_isolated_pg17.sh",
   "supabase/release-procedures/connected360_v*.sql",
   "supabase/migrations/*connected360*.sql",
   "qa/sql/connected360-release-chain/**",
   "scripts/data-safety/connected360_v48_v58_isolated_pg17.sh",
   "supabase/release-procedures/gx_connected360_report_observations_v1*.sql",
   "supabase/release-procedures/gx_connected360_document_*.sql",
   "qa/sql/connected360-document/**",
   "scripts/data-safety/gx_document_consent_isolated_pg17.sh",
   "supabase/release-procedures/gx_reassessment_*.sql",
   "supabase/release-procedures/gx_report_evidence_v1.sql",
   "supabase/release-procedures/gx_report_guards_v1.sql",
   "supabase/release-procedures/gx_followup_v1.sql",
   "supabase/release-procedures/gx_publication_v1.sql",
   "supabase/migrations/20261015141000_m44_report_canonical_draft_bootstrap_v1.sql",
   "supabase/migrations/20261015151000_m44_privileged_assurance_fence_v1.sql",
   "qa/sql/gx-reassessment/**",
   "scripts/data-safety/gx_reassessment_isolated_pg17.sh",
   "qa/sql/connected-live360-postgres-*.sql",
   "scripts/data-safety/connected_live360_history_isolated_pg17.sh",
   "scripts/data-safety/run_disposable_pg17_ci.sh",
   ".github/workflows/m26-c-connected360-isolated-pg17.yml",
  ],
  checks:["isolated-pg17-roles-and-rollback","isolated-pg17-provider-release-chain","isolated-pg17-document-consent","isolated-pg17-reassessment","isolated-pg17-free-activity-history"]},
 {workflow:".github/workflows/connected360-android-native-qa.yml",
  paths:[
   "native/android-health-connect/**",
   "native/android/health-connect/**",
   "tests/m26_rc59_2_historical_device_acquisition.test.mjs",
   "native/android-host/phone-app/**",
   "native/android-host/wear-app/**",
   "native/android/wear/**",
   "native/android/ble/**",
   "native/android/runtime/**",
   "native/android/heart-rate/**",
   "src/m26/wearables/qa-native-channel.js",
   "src/m26/wearables/qa-native-import.js",
   "src/m26/wearables/controller.js",
   "src/m26/wearables/foreground-sync.js",
   "src/m26/wearables/remote-sync.js",
   "src/m26/wearables/bridge-service.js",
   "src/m26/wearables/free-policy.js",
   "src/m26/wearables/native-transport.js",
   "src/m26/wearables/contracts.js",
   "src/m26/wearables/historical-acquisition.js",
   "src/m26/activities/free-activity-native-*.js",
   "src/m26/activities/free-activity-history-sync.js",
   "src/m26/activities/free-activity-recovery.js",
   "src/m26/activities/free-activity-supabase.js",
   "supabase/functions/iberfit-native-binding-v1/**",
   "qa/native-binding/**",
   "tests/m26_connected_live360_native_*.test.mjs",
   "tests/m26_connected_live360_athletic_native.test.mjs",
   "tests/m26_connected360_foreground_autosync.test.mjs",
   "tests/m26_connected360_qa_session_transport.test.mjs",
   "tests/m26_connected360_qa_native_import.test.mjs",
   "tests/m26_connected360_native_consent_generation.test.mjs",
   "native/android-host/shared-debug/**",
   "qa/ultimate-wear/capture-qa-public-pins.json",
   ".github/workflows/connected360-android-native-qa.yml",
  ],
  checks:["android-health-connect-library","android-existing-phone-host"]},
 {workflow:".github/workflows/connected360-apple-native-qa.yml",
  paths:[
   "native/apple/**",
   "tests/m26_connected360_apple_webview_origin.test.mjs",
   "tests/m26_connected360_ios_qa_app_isolation.test.mjs",
   "tests/m26_connected360_apple_healthkit_qa_bridge.test.mjs",
   ".github/workflows/connected360-apple-native-qa.yml",
  ],
  checks:["Xcode iOS + watchOS compile"]},
 {workflow:".github/workflows/connected360-android-release-emulator-smoke.yml",
  paths:[
   "native/android-host/**",
   "qa/connected360/android-release-emulator-startup.sh",
   ".github/workflows/connected360-android-release-emulator-smoke.yml",
   "src/m26/wearables/v46-prod-native-channel.js",
   "src/m26/wearables/controller.js",
  ],
  checks:["release-emulator-startup"]},
 {workflow:".github/workflows/m44-wip-report-quality.yml",
  paths:[
   "src/m26/workflows/**",
   "src/m26/engagement/**",
   "src/m26/publication/client-content.js",
   "src/m26/app/workflow-controller.js",
   "src/m26/modules/route-render.js",
   "supabase/migrations/*m44*",
   "supabase/release-procedures/gx_reassessment_*.sql",
   "supabase/release-procedures/gx_connected360_document_*.sql",
   "supabase/release-procedures/gx_connected360_report_observations_v1*.sql",
   "supabase/functions/iberfit-evolution-report-emission-v1/**",
   "supabase/functions/iberfit-iri-report-emission-v1/**",
   "tests/m26_iri_lossless_png.test.mjs",
   "tests/m26_post_gx350_reassessment_*.test.mjs",
   "tests/m44*",
   "tests/m43_report_draft_safety.test.mjs",
   "tests/m26_premium_automatic_reports.test.mjs",
   "qa/m44/**",
   "public/m26/evolution-report.css",
   "playwright.m44-report.config.mjs",
   ".github/workflows/m44-wip-report-quality.yml",
  ],
  checks:["M44 and M43 canonical reporting contracts","M44 premium A4 Chromium desktop tablet mobile","M44 trusted Edge issuer and real pdf-lib PDF bytes","M44 real Canary packager, relative budgets and module integrity"]},
]);
function matchesSpecializedPath(path,pattern){
  // All registered patterns are exact paths, terminal /**, or segment-local *.
  if(pattern.endsWith('/**'))return isWithin(path,pattern.slice(0,-3));
  if(!pattern.includes('*'))return path===pattern;
  const escape=value=>value.replace(/[.*+?^$(){}|[\]\\]/gu,'\\$&');
  return new RegExp('^'+pattern.split('*').map(escape).join('[^/]*')+'$','u').test(path);
}
export function specializedChecksForFiles(files=[]){
  const normalized=files.map(normalizePath);
  return SPECIALIZED_GATES.filter(group=>normalized.some(path=>group.paths.some(pattern=>matchesSpecializedPath(path,pattern))))
    .flatMap(group=>group.checks);
}

export function requiredChecksForFiles(files=[]){
  const normalized=[...new Set(files.map(normalizePath).filter(Boolean))];
  const required=[...ALWAYS_REQUIRED];

  if(normalized.some(isFastLaneRelevant)){
    required.push('targeted-preflight');
  }
  if(normalized.some(isContinuousAuditRelevant)){
    required.push('audit-read-only');
  }
  if(normalized.some(isDeviceExperienceRelevant)){
    required.push('device-experience-gate-phase-a');
  }
  if(normalized.some(isAuthenticatedInteractionRelevant)){
    required.push('authenticated-client-controls');
  }
  if(normalized.some(isSessionQARelevant)){
    // Exact check-run names verified against the isolated workflow in GitHub.
    required.push('offline','browser-live-workout','qa-readonly');
  }

  if(normalized.some(isRealWriteQARelevant)){
    required.push('qa-real-write-certification-gate');
  }

  required.push(...specializedChecksForFiles(normalized));
  return Object.freeze([...new Set(required)]);
}

function latestRunByName(checkRuns=[]){
  const latest=new Map();
  for(const run of checkRuns){
    const name=String(run?.name||'').trim();
    if(!name)continue;
    const previous=latest.get(name);
    if(!previous||Number(run?.id||0)>Number(previous?.id||0)){
      latest.set(name,run);
    }
  }
  return latest;
}

export function evaluateRequiredChecks(required,checkRuns=[]){
  const latest=latestRunByName(checkRuns);
  const pending=[];
  const failed=[];
  const passed=[];

  for(const name of required){
    const run=latest.get(name);
    if(!run||run.status!=='completed'){
      pending.push(name);
      continue;
    }
    if(run.conclusion==='success'){
      passed.push(name);
      continue;
    }
    // Ready for Review starts fresh check runs for the same immutable SHA.
    // A Draft-only skipped/cancelled check may still be the latest visible
    // result until the Ready jobs are registered by GitHub. Never count it
    // as green, but keep polling the new candidate rather than failing before
    // the required suites have even been queued. Timeout remains fail-closed.
    if(['skipped','cancelled','neutral'].includes(run.conclusion)){
      pending.push(name);
      continue;
    }
    failed.push({name,conclusion:run.conclusion||'unknown'});
  }

  return Object.freeze({
    state:failed.length?'failure':pending.length?'pending':'success',
    passed:Object.freeze(passed),
    pending:Object.freeze(pending),
    failed:Object.freeze(failed),
  });
}

function changedFiles(baseRef){
  const output=execFileSync(
    'git',
    ['diff','--name-only','--diff-filter=ACMR',`origin/${baseRef}...HEAD`],
    {encoding:'utf8'},
  );
  return output.split(/\r?\n/u).map(normalizePath).filter(Boolean);
}

async function fetchCheckRuns({repository,sha,token}){
  const response=await fetch(
    `https://api.github.com/repos/${repository}/commits/${sha}/check-runs?filter=latest&per_page=100`,
    {
      headers:{
        Accept:'application/vnd.github+json',
        Authorization:`Bearer ${token}`,
        'X-GitHub-Api-Version':'2022-11-28',
        'User-Agent':'iberfit-canary-policy-gate',
      },
    },
  );
  if(!response.ok){
    const body=await response.text();
    throw new Error(`CHECK_RUNS_HTTP_${response.status}: ${body.slice(0,300)}`);
  }
  const payload=await response.json();
  return Array.isArray(payload?.check_runs)?payload.check_runs:[];
}

function sleep(ms){
  return new Promise((resolve)=>setTimeout(resolve,ms));
}

async function writeSummary(lines){
  const target=process.env.GITHUB_STEP_SUMMARY;
  if(!target)return;
  await appendFile(target,`${lines.join('\n')}\n`,'utf8');
}

async function main(){
  const repository=String(process.env.GITHUB_REPOSITORY||'').trim();
  const sha=String(process.env.POLICY_HEAD_SHA||process.env.GITHUB_SHA||'').trim();
  const baseRef=String(process.env.GITHUB_BASE_REF||'').trim();
  const token=String(process.env.GH_TOKEN||'').trim();
  const pollMs=Math.max(5000,Number(process.env.POLICY_POLL_MS||15000));
  const timeoutMs=Math.max(60000,Number(process.env.POLICY_TIMEOUT_MS||3000000));

  if(!repository||!sha||!baseRef||!token){
    throw new Error('CANARY_POLICY_GATE_ENV_INCOMPLETE');
  }

  const files=changedFiles(baseRef);
  const required=requiredChecksForFiles(files);
  const deadline=Date.now()+timeoutMs;

  console.log(`CANARY_POLICY_HEAD=${sha}`);
  console.log(`CANARY_POLICY_BASE=${baseRef}`);
  console.log(`CANARY_POLICY_FILES=${files.length}`);
  console.log(`CANARY_POLICY_REQUIRED=${required.join(',')}`);

  while(Date.now()<deadline){
    const runs=await fetchCheckRuns({repository,sha,token});
    const evaluation=evaluateRequiredChecks(required,runs);

    if(evaluation.state==='success'){
      console.log(`CANARY_POLICY_GATE=GREEN required=${required.join(',')}`);
      await writeSummary([
        '## Canary policy gate · GREEN',
        '',
        `SHA: \`${sha}\``,
        `Required: ${required.map((name)=>`\`${name}\``).join(', ')}`,
      ]);
      return;
    }

    if(evaluation.state==='failure'){
      const failures=evaluation.failed
        .map(({name,conclusion})=>`${name}:${conclusion}`)
        .join(',');
      await writeSummary([
        '## Canary policy gate · BLOCKED',
        '',
        `SHA: \`${sha}\``,
        `Failures: ${failures}`,
      ]);
      throw new Error(`CANARY_POLICY_REQUIRED_CHECK_FAILED ${failures}`);
    }

    console.log(`CANARY_POLICY_WAITING=${evaluation.pending.join(',')}`);
    await sleep(pollMs);
  }

  throw new Error(`CANARY_POLICY_TIMEOUT required=${required.join(',')}`);
}

if(import.meta.url===new URL(`file://${process.argv[1]}`).href){
  main().catch((error)=>{
    console.error(error?.stack||error);
    process.exitCode=1;
  });
}
