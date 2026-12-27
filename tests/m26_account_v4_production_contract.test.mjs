import test from 'node:test';
import assert from 'node:assert/strict';
import {
 selectAccountContract,SQL,ACCOUNT_SQL
} from '../scripts/release/verify_backend_preactivated.mjs';

const env={
 environment:'PRODUCTION',
 real_data:'true',
 production_blocked:'false'
};

const prior=[{
 ...env,
 baseline_ok:true,
 candidate_ok:false,
 ledger_baseline:true,
 ledger_candidate:false
}];

const candidate=[{
 ...env,
 baseline_ok:false,
 candidate_ok:true,
 ledger_baseline:false,
 ledger_candidate:true
}];

test('Historical certified backend preserves original contract',()=>{
 assert.equal(selectAccountContract(prior),SQL);
});

test('Active V4 frontend continuation uses certified V4 contract',()=>{
 assert.equal(selectAccountContract(candidate),ACCOUNT_SQL);
});

test('Explicit activation requires V4',()=>{
 assert.throws(()=>selectAccountContract(prior,{activation:true}));
 assert.equal(selectAccountContract(candidate,{activation:true}),ACCOUNT_SQL);
});

test('Mixed or unknown catalog fails closed',()=>{
 assert.throws(()=>selectAccountContract([{
  ...candidate[0],ledger_candidate:false
 }]));
});

test('Wrong environment fails closed',()=>{
 assert.throws(()=>selectAccountContract([{
  ...candidate[0],environment:'QA'
 }]));
});
