import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildProtectedAccountInstall,accountCatalogReadbackSql,classifyAccountCatalog} from '../scripts/ops/account-lifecycle-activation-evidence.mjs';
import {ACCOUNT_PREVIOUS,ACCOUNT_CERTIFIED,ACCOUNT_BLOBS,validateAccountMarker,verifyAccountDelta,verifyAccountReleaseScope} from '../scripts/release/verify_account_lifecycle_scope.mjs';
const PROD='pjhmrhejsoofmouedavw';
const marker={schema:'iberfit.production.release.v1',promote:true,target:'iberfit-m26-production',domain:'app.iberfit.cl',sourceSha:ACCOUNT_CERTIFIED,sourceBranch:'canary/rc74-4',expectedPreviousLiveSha:ACCOUNT_PREVIOUS,frontendOnly:true,datedTrainingMode:'active',backendActivationProof:'verified-dated-sql-edge',ultimate360ReportContinuation:true,accountLifecycleActivation:true};
const ctx={sourceSha:ACCOUNT_CERTIFIED,expectedPreviousLiveSha:ACCOUNT_PREVIOUS};
test('exact marker, separate from every legacy release route',()=>{
 assert.equal(validateAccountMarker(marker,ctx),'activation');
 for(const changed of [{accountLifecycleActivation:false},{accountLifecycleContinuation:true},{wear360DormantSource:true},{signatureReportEdgeActivation:true},{sourceSha:'a'.repeat(40)},{frontendOnly:false}])
  assert.throws(()=>validateAccountMarker({...marker,...changed},ctx),/ACCOUNT_RELEASE_MARKER/);
 assert.equal(validateAccountMarker({},ctx),null);
});
test('exact five protected paths only, no extra auth, edge, report or database source',()=>{
 const paths=Object.keys(ACCOUNT_BLOBS),lookup=p=>ACCOUNT_BLOBS[p];
 assert.deepEqual(verifyAccountDelta([...paths,'src/m26/admin/controller.js'],lookup),paths);
 for(const bad of ['supabase/functions/unknown/index.ts','supabase/config.toml','src/m26/workflows/report-trend-contract.js','scripts/auth/new.mjs','supabase/migrations/new.sql'])
  assert.throws(()=>verifyAccountDelta([...paths,bad],lookup),/BACKEND_SCOPE_DRIFT/);
 assert.throws(()=>verifyAccountDelta(paths.slice(1),lookup),/BACKEND_SCOPE_DRIFT/);
 assert.throws(()=>verifyAccountDelta(paths,()=> 'a'.repeat(40)),/BACKEND_SCOPE_DRIFT/);
 const fakeGit=args=>args[0]==='diff'?paths.join('\n'):args[0]==='rev-parse'?lookup(args[1].split(':')[1]):'';
 assert.equal(verifyAccountReleaseScope(marker,ctx,fakeGit).backendMutationsAuthorized,false);
});
test('candidate and ledger must match all five, partial commits never accepted',()=>{
 const prior={environment:'PRODUCTION',real_data:'true',production_blocked:'false',baseline_ok:true,candidate_ok:false,ledger_baseline:true,ledger_candidate:false};
 assert.equal(classifyAccountCatalog([prior]),'prior');
 const post={...prior,baseline_ok:false,candidate_ok:true,ledger_baseline:false,ledger_candidate:true};
 assert.equal(classifyAccountCatalog([post]),'candidate');
 for(const drift of [{...post,ledger_candidate:false},{...prior,ledger_baseline:false},{...prior,candidate_ok:true}])
  assert.throws(()=>classifyAccountCatalog([drift]),/CATALOG_OR_LEDGER_UNKNOWN/);
 assert.throws(()=>classifyAccountCatalog([{...prior,environment:'QA'}]),/ENVIRONMENT_DRIFT/);
 assert.match(accountCatalogReadbackSql(),/cardinality\(m.statements\)=1/);
});
test('atomic install and rehearsal preserve exact source, validate full ledger and prohibit automatic reconciliation',()=>{
 const commit=buildProtectedAccountInstall({projectRef:PROD,dryRun:false}),dry=buildProtectedAccountInstall({projectRef:PROD,dryRun:true});
 for(const s of [commit,dry]){
  assert.match(s,/^BEGIN;/);
  assert.match(s,/LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE/);
  assert.match(s,/ACCOUNT_PRODUCTION_ENVIRONMENT_DRIFT/);
  assert.match(s,/ACCOUNT_LEDGER_CANDIDATE_DRIFT/);
  assert.match(s,/INSERT INTO supabase_migrations.schema_migrations\(version,name,statements\)/);
  assert.doesNotMatch(s,/^\s*SELECT\s+public\.iberfit_reconcile_confirmed_account_decommission_v1\(/mi);
 }
 assert.match(commit,/COMMIT;\n$/);
 assert.match(dry,/ROLLBACK;\n$/);
 assert.match(dry,/ACCOUNT_PROD_PREUSE_ROLLBACK_PASS/);
 assert.throws(()=>buildProtectedAccountInstall({projectRef:'gjztkdwfmunnzhtvxrsu',dryRun:false}),/PROTECTED_INSTALL_CONTEXT/);
 assert.throws(()=>buildProtectedAccountInstall({projectRef:PROD,dryRun:false,read:p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')+'-- drift'}),/SOURCE_DRIFT/);
});
