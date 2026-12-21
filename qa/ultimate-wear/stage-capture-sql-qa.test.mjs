import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {QA_REF} from './stage-capture-broker-qa.mjs';
import {stageCaptureSql,unwrapSqlUnit,SQL_UNITS} from './stage-capture-sql-qa.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
test('SQL stage rejects production and unbound targets',()=>{
 for(const projectRef of [undefined,'pjhmrhejsoofmouedavw','invalid'])
  assert.throws(()=>stageCaptureSql({projectRef,root:'/missing'}),/QA_ONLY/);
});
test('SQL stage joins exact reviewed units under one transaction without activation',()=>{
 const dir=stageCaptureSql({projectRef:QA_REF});
 try{
  const manifest=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'));
  const install=readFileSync(join(dir,'install-disabled.sql'),'utf8'),rollback=readFileSync(join(dir,'rollback-preuse.sql'),'utf8');
  assert.deepEqual(manifest.units.map(x=>x.path),SQL_UNITS);
  assert.equal(manifest.installSha256,hash(install));assert.equal(manifest.rollbackSha256,hash(rollback));
  assert.equal(manifest.activationPerformed,false);
  assert.equal(install.match(/^BEGIN;$/gm).length,1);assert.equal(install.match(/^COMMIT;$/gm).length,1);
  assert.match(install,/ever_opened/);assert.match(rollback,/CAPTURE_ROLLBACK_USED_FORWARD_ONLY/);
  assert.doesNotMatch(rollback,/DROP[^;]+\bCASCADE\b/i);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('reject transaction boundary drift',()=>{
 for(const source of ['BEGIN;\nCOMMIT;\nSELECT 1;', 'BEGIN;\nROLLBACK;\nCOMMIT;', 'BEGIN;\nBEGIN;\nCOMMIT;','BEGIN;\n\\i extra.sql\nCOMMIT;','SELECT 1;\nBEGIN;\nCOMMIT;'])
 assert.throws(()=>unwrapSqlUnit(source),/TRANSACTION_DRIFT/);
});
