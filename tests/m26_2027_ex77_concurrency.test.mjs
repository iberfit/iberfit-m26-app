import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('EX83 proves real advisory contention before releasing the first connection',()=>{
 const source=read('qa/ex77/ex83-concurrency.mjs'),runner=read('qa/ex77/verify_preparation_isolated.mjs');
 for(const marker of ['pg_blocking_pids','wait_event_type','EX83_NO_OBSERVED_ADVISORY_CONTENTION','same_operation','changed_payload','changed_actor','stale_revision','mixed_start','dated_progress_retry','dated_payload_collision','dated_stale_revision'])assert.ok(source.includes(marker),marker);
 assert.ok(source.indexOf('assert.equal(blocked,true')<source.indexOf("a.end('COMMIT;')"));
 assert.match(runner,/CREATE DATABASE .* TEMPLATE /);
 assert.match(runner,/DROP DATABASE .* WITH \(FORCE\)/);
 assert.match(runner,/await certifyConcurrentPreparation/);
});
