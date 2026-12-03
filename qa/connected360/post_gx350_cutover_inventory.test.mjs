import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyInventory,loadInventory} from '../../scripts/ops/verify_post_gx350_cutover_inventory.mjs';
test('exact inventory is complete and explicitly non-authorizing',()=>{const x=verifyInventory(loadInventory());assert.equal(x.sqlPairs,32);assert.equal(x.edgeSourceChanges,4);assert.equal(x.productionAuthorized,false)});
for(const [name,mutate] of [
 ['authorization',m=>m.productionAuthorized=true],
 ['removed SQL',m=>m.delta.pop()],
 ['blob drift',m=>m.delta[0].after='0'.repeat(40)],
 ['missing inverse',m=>m.sqlPairs[0].rollback='unknown.sql'],
 ['reordered chain',m=>m.connected360Order.reverse()],
 ['missing Edge file',m=>m.edgeTrees[0].files.pop()],
 ['changed mirror input',m=>m.additionalEdgeBuildInputs[0].after='0'.repeat(40)]
])test('reject '+name,()=>{const m=loadInventory();mutate(m);assert.throws(()=>verifyInventory(m),/POST_GX350_INVENTORY_/);});
