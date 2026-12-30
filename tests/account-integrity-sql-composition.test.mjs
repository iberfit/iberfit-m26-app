import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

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