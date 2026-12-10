import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('EX81 exact catalog snapshots and real outer writer gate remain pinned',()=>{
 const catalog=JSON.parse(read('qa/ex77/ex81-live-chain.json'));
 for(const env of ['qa','prod']){
  assert.equal(catalog[env].length,13);
  for(const entry of catalog[env])assert.equal(createHash('sha256').update(entry.definition).digest('hex'),entry.sha256);
 }
 const drift=catalog.qa.filter((x,i)=>x.sha256!==catalog.prod[i].sha256).map(x=>x.name).sort();
 assert.deepEqual(drift,['iberfit_execute_command_v26_pre_crm_renewal','iberfit_persist_entity_v26_rc29']);
 const probe=read('qa/ex77/ex81-outer-writer-probe.sql');
 for(const marker of ['public.iberfit_execute_command_v26(','OPERATION_ID_COLLISION','M26_EXECUTION_NOT_READY_TO_COMPLETE','identity claim rollback','EX81_OUTER_PERSISTENCE_IDENTITY_PASS'])assert.ok(probe.includes(marker));
 assert.ok(read('qa/ex77/verify_preparation_isolated.mjs').includes("read('./ex81-outer-writer-probe.sql')+'ROLLBACK;'"));
});
