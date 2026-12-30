import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,rmSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';

const composer = fileURLToPath(
  new URL('../scripts/ops/compose-account-integrity-sql.mjs',import.meta.url)
);

const contracts = [
  {
    file:'qa/sql/account_decommission_assignment_v5_transaction.sql',
    sha:'b284b597757b739a85d5ce2d356bb70f3da182940a85349b4540a6c4a85e71d7'
  },
  {
    file:'qa/sql/account_decommission_negative_v5_transaction.sql',
    sha:'9a23020757ebe3a69b2f36b0172b0df217747a23169e290ce0e1dd482a1accf7'
  },
  {file:"qa/sql/account_decommission_historical_transaction.sql",sha:"dbfa6394007eebd175707bad6575c5efaf23d7893351aacd5d485152bc3feec3"},
  {file:"qa/sql/account_decommission_historical_v6_transaction.sql",sha:"8fdeb9c5d20b41168181e324dabbbf67354cb3580a5c40862e578786e0a35a61"},
  {file:"qa/sql/account_decommission_protected_transaction.sql",sha:"7a3570f19c701d7ee13248bdb231cf3d52e3baddb9a02339edff36f99d805e9f"}
];

for (const contract of contracts) {
  test(`SQL contract preserved: ${contract.file}`,()=>{
    const sql = execFileSync(
      process.execPath,
      [composer,contract.file],
      {encoding:'utf8'}
    );

    assert.equal(
      createHash('sha256').update(sql).digest('hex'),
      contract.sha
    );

    assert.match(sql,/^(?:\s|--[^\r\n]*(?:\r?\n|$))*begin\s*;/i);
    assert.match(sql,/rollback\s*;\s*$/i);
    assert.doesNotMatch(sql,/@iberfit-include/);
  });
}

test('SQL composer rejects unknown contracts',()=>{
  assert.throws(()=>execFileSync(
    process.execPath,
    [composer,'../../unknown.sql'],
    {stdio:'pipe'}
  ));
});

const migration = 'supabase/migrations/20261229223335_account_decommission_assignment_integrity_v5.sql';
const historical = 'qa/sql/account_decommission_historical_v6_candidate.sql';
const composerPath = 'scripts/ops/compose-account-integrity-sql.mjs';
const repo = fileURLToPath(new URL('../',import.meta.url));

test('retired QA candidates are composed, not maintained as duplicate SQL files',()=>{
  for (const file of [
    'qa/sql/account_decommission_assignment_forward_candidate.sql',
    'qa/sql/account_decommission_assignment_repair_candidate.sql'
  ]) {
    assert.equal(existsSync(join(repo,file)),false);
    assert.throws(()=>execFileSync(process.execPath,[composer,file],{stdio:'pipe'}));
  }
});

function assertDriftRejected(t, changed, contract) {
  const isolated = mkdtempSync(join(tmpdir(),'iberfit-composer-'));
  t.after(()=>rmSync(isolated,{recursive:true,force:true}));
  for (const file of [composerPath,migration,historical,contract+'.in']) {
    const target = join(isolated,file);
    mkdirSync(dirname(target),{recursive:true});
    copyFileSync(join(repo,file),target);
  }
  appendFileSync(join(isolated,changed),'\n-- intentional test drift\n');
  assert.throws(
    ()=>execFileSync(process.execPath,[join(isolated,composerPath),contract],{stdio:'pipe'}),
    error => error.status !== 0 && error.stdout.length === 0 &&
      /SQL (source drift|contract changed)/.test(error.stderr.toString())
  );
}

test('V5 byte drift fails closed before any SQL output',t=>{
  assertDriftRejected(t,migration,contracts[4].file);
});
test('historical V6 byte drift fails closed before any SQL output',t=>{
  assertDriftRejected(t,historical,contracts[2].file);
});
test('template drift fails closed before any SQL output',t=>{
  assertDriftRejected(t,contracts[3].file+'.in',contracts[3].file);
});
