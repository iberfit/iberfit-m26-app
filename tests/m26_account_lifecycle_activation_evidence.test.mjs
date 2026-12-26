import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildAccountActivationEvidence,catalogGuard} from '../scripts/ops/account-lifecycle-activation-evidence.mjs';
const QA='gjztkdwfmunnzhtvxrsu',PROD='pjhmrhejsoofmouedavw';
test('Production evidence is read-only, fails closed and excludes DDL, repair and commit',()=>{
 const s=buildAccountActivationEvidence({mode:'prod-preflight',projectRef:PROD});
 assert.match(s,/^BEGIN TRANSACTION READ ONLY;/);
 assert.match(s,/ACCOUNT_CATALOG_DRIFT/);
 assert.match(s,/ACCOUNT_LEDGER_NOT_BASELINE/);
 assert.doesNotMatch(s,/\b(?:CREATE|ALTER|DROP)\s+FUNCTION|^COMMIT;|\bSELECT\s+public\.iberfit_reconcile_confirmed_account_decommission_v1\(/mi);
 assert.match(s,/ROLLBACK;\s*$/);
});
test('QA evidence includes exact five migrations, candidate catalog, restoration and outer rollback',()=>{
 const s=buildAccountActivationEvidence({mode:'qa-rollback',projectRef:QA});
 assert.equal((s.match(/^BEGIN;$/gmi)||[]).length,1);
 assert.equal((s.match(/^ROLLBACK;$/gmi)||[]).length,1);
 assert.doesNotMatch(s,/^COMMIT;$/mi);
 assert.equal((s.match(/DO \$account_catalog\$/g)||[]).length,3);
 assert.match(s,/ACCOUNT_ACTIVATION_QA_EXACT_CATALOG_ROLLBACK_PASS/);
 assert.match(s,/ACCOUNT_V4_PREUSE_ROLLBACK_PASS/);
 assert.match(catalogGuard(true),/pg_catalog\.sha256/);
});
test('Exact project, allowed mode and source pins cannot be bypassed',()=>{
 assert.throws(()=>buildAccountActivationEvidence({mode:'qa-rollback',projectRef:PROD}),/PROJECT_MISMATCH/);
 assert.throws(()=>buildAccountActivationEvidence({mode:'install',projectRef:PROD}),/MODE_FORBIDDEN/);
 assert.throws(()=>buildAccountActivationEvidence({mode:'prod-preflight',projectRef:PROD,read:p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')+'-- drift'}),/SOURCE_DRIFT/);
});
