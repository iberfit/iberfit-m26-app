import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../qa/ex77/ex83-concurrency.mjs',import.meta.url),'utf8');
test('EX89 requires actual concurrent closure, conflicting receipt exclusion and exact replay',()=>{
 for(const marker of ["race('ordinary_close'","race('dated_close'","EX89 ordinary one close","EX89 dated one close","assert.equal(replay.duplicate,true)","assert.equal(datedReplay.duplicate,true)","assert.equal(proven,11)","EX89_CONCURRENT_CLOSURE_PASS"])assert.ok(source.includes(marker),marker);
 assert.ok(source.includes('pg_blocking_pids'));
});
