import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {
  buildAccountV5Install,
  buildAccountV5CombinedQa,
  classifyAccountV5,
  accountV5ReadbackSql,
  V5_SOURCE
} from '../scripts/ops/account-lifecycle-v5-activation.mjs';

const PROD='pjhmrhejsoofmouedavw';
const QA='gjztkdwfmunnzhtvxrsu';

const v4={
  environment:'PRODUCTION',
  real_data:'true',
  production_blocked:'false',
  v4_catalog:true,
  v5_catalog:false,
  v4_ledger:true,
  v5_absent:true,
  v5_ledger:false
};

const v5={
  ...v4,
  v4_catalog:false,
  v5_catalog:true,
  v5_absent:false,
  v5_ledger:true
};

test('exact V4 baseline accepted',()=>{
  assert.equal(classifyAccountV5([v4]),'v4');
});

test('exact V5 catalog and ledger accepted',()=>{
  assert.equal(classifyAccountV5([v5]),'v5');
});

test('partial migration states rejected',()=>{
  for(const r of [
    {...v5,v5_ledger:false},
    {...v5,v4_ledger:false},
    {...v4,v5_absent:false},
    {...v4,v5_catalog:true},
    {...v5,v4_catalog:true}
  ])assert.throws(()=>classifyAccountV5([r]),/ACCOUNT_V5_/);
});

test('environment mismatch rejected',()=>{
  assert.throws(()=>classifyAccountV5([v4],'QA'),/ENVIRONMENT_DRIFT/);
});

test('unknown project rejected',()=>{
  assert.throws(()=>buildAccountV5Install({
    projectRef:'unknown',dryRun:true
  }),/INSTALL_CONTEXT/);
});

test('persistent QA installation forbidden',()=>{
  assert.throws(()=>buildAccountV5Install({
    projectRef:QA,dryRun:false
  }),/INSTALL_CONTEXT/);
});

test('source drift rejected',()=>{
  assert.throws(()=>buildAccountV5Install({
    projectRef:PROD,dryRun:true,
    read:p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')+'-- drift'
  }),/SOURCE_DRIFT/);
});

test('production rehearsal is rollback only',()=>{
  const sql=buildAccountV5Install({projectRef:PROD,dryRun:true});
  assert.match(sql,/^BEGIN;/);
  assert.match(sql,/ROLLBACK;\n$/);
  assert.match(sql,/ACCOUNT_V5_DRYRUN_PASS/);
});

test('production installation has one outer commit',()=>{
  const sql=buildAccountV5Install({projectRef:PROD,dryRun:false});
  assert.equal((sql.match(/^COMMIT;$/gmi)||[]).length,1);
  assert.match(sql,/COMMIT;\n$/);
});

test('ledger and exact catalog protected atomically',()=>{
  const sql=buildAccountV5Install({projectRef:PROD,dryRun:true});
  for(const token of [
    'ACCOUNT_V5_V4_CATALOG_DRIFT',
    'ACCOUNT_V5_V4_LEDGER_DRIFT',
    'ACCOUNT_V5_V5_CATALOG_DRIFT',
    'ACCOUNT_V5_V5_LEDGER_DRIFT',
    'ACCOUNT_V5_ENVIRONMENT_DRIFT',
    'SHARE ROW EXCLUSIVE MODE',
    V5_SOURCE
  ])assert.ok(sql.includes(token));
});

test('no historical reconciliation or account deletion invoked',()=>{
  const sql=buildAccountV5Install({projectRef:PROD,dryRun:true});
  assert.doesNotMatch(sql,/^\s*SELECT\s+public\.iberfit_reconcile_confirmed_account_decommission_v1\(/mi);
  assert.doesNotMatch(sql,/^\s*SELECT\s+public\.iberfit_admin_decommission_user_v1\(/mi);
});

test('readback checks both generations and immutable ledger',()=>{
  const sql=accountV5ReadbackSql();
  for(const token of [
    'v4_catalog','v5_catalog','v4_ledger',
    'v5_absent','v5_ledger','cardinality'
  ])assert.ok(sql.includes(token));
});

test('combined QA reproduces the remotely certified SQL byte for byte',()=>{
  const sql=buildAccountV5CombinedQa({projectRef:QA});
  assert.equal(createHash('sha256').update(sql).digest('hex'),'d6c7d2ec848bba906bf3aeecd9d8a6c6b18a1caf420376e706496dd557fb1c63');
});
test('combined QA refuses production and unknown targets',()=>{
  for(const projectRef of [PROD,'unknown'])assert.throws(()=>buildAccountV5CombinedQa({projectRef}),/COMBINED_QA_CONTEXT/);
});
