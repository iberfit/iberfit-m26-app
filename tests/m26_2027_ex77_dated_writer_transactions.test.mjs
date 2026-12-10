import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('EX79 pins both exact completion validators and runs real dated writer probe',()=>{
 const runner=read('qa/ex77/verify_preparation_isolated.mjs'),probe=read('qa/ex77/dated-writer-probe.sql');
 for(const [env,expected] of [['qa','38bb7f704e6ba20648e1906366f4e3d69a371b5770c45b4a0534ddff8f1ffa30'],['prod','b16ff8767e5f1efd421569c0d53ebcdd7a6460db2b9d937b50ae6ec0a8f7a637']]){
  assert.equal(createHash('sha256').update(read('qa/ex77/completion-validator-'+env+'.sql.txt')).digest('hex'),expected);
  assert.ok(runner.includes(expected));
 }
 for(const marker of ['OCURRENCIA_INICIAR','OCURRENCIA_GUARDAR_PROGRESO','OCURRENCIA_COMPLETAR','OPERATION_ID_REUSED','U31_PROGRESS_MIRROR_CAS_LOST','M26_EXECUTION_NOT_READY_TO_COMPLETE','EX79_DATED_WRITER_TRANSACTION_PASS'])assert.ok(probe.includes(marker),marker);
 assert.match(runner,/read\('\.\/dated-writer-probe\.sql'\)\+'ROLLBACK;'/);
});

test('EX80 ordinary inner writer probe is explicitly isolated and models persistence',()=>{
 const runner=read('qa/ex77/verify_preparation_isolated.mjs'),probe=read('qa/ex77/ordinary-writer-probe.sql'),dated=read('qa/ex77/dated-writer-probe.sql');
 assert.ok(dated.includes("((progress_cmd->'payload')-'preparationResults'::text)"));
 for(const marker of ['EX45_RESERVED_PREPARATION_FIELD','EX45_FROZEN_SOURCE_DRIFT','EX80_MODELED_PERSISTENCE_FAILURE','EX80_ORDINARY_INNER_TRANSACTION_PASS'])assert.ok(probe.includes(marker),marker);
 assert.match(runner,/read\('\.\/ordinary-writer-probe\.sql'\)\+'ROLLBACK;'/);
});
