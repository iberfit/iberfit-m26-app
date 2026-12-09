import test from 'node:test';
import assert from 'node:assert/strict';
import {preparationSqlFixtures,preparationSqlCore,preparationSqlCoreSha256,buildPreparationSqlProbe} from '../scripts/ex42_preparation_sql_probe.mjs';
import {validatePreparationObservations} from '../src/m26/workflows/strength-preparation.js';
// This suite is a local cross-check of fixture intent against the JS domain,
// not a SQL runner. The separately recorded hosted QA probe executes the core.
function valid(plan,rows){
 if(rows===undefined)return true;
 return validatePreparationObservations({sessionId:'s',planSnapshot:{sessionId:'s',queue:plan},preparationResults:rows});
}
const key=r=>JSON.stringify([r.blockId,r.exerciseId,r.number]);
for(const f of preparationSqlFixtures())test(`EX42 SQL fixture contract: ${f.name}`,()=>{
 const next=f.submitted===undefined?f.stored:f.submitted;
 const previousValid=valid(f.plan,f.stored),nextValid=valid(f.plan,next);
 const retains=previousValid&&nextValid&&(!f.stored||f.stored.every(r=>next?.some(n=>key(n)===key(r))));
 // The SQL admission additionally rejects a substituted item in a purported
 // original frozen queue, even though the JS writer prevents that upstream.
 const frozen=!Array.isArray(next)||!next.length||!f.plan?.some(r=>r.substitutedFromExerciseId!=null&&next.some(n=>n?.blockId===r.blockId&&n?.exerciseId===r.exerciseId));
 const accepted=Boolean(previousValid&&nextValid&&retains&&frozen);
 assert.equal(accepted,f.expected);
 assert.deepEqual(accepted?next:undefined,f.out);
});
test('EX42 core is the read-only query tested on QA; no migrations or activation',()=>{
 assert.equal(preparationSqlCoreSha256(),'28d9ab8fc29b543e1410ac441916cfa50c89da0af5c2ab3f8c71ee33692fa5c9');
 const q=buildPreparationSqlProbe();assert.ok(q.includes(preparationSqlCore()));
 assert.match(q,/WITH fixtures\(/);assert.doesNotMatch(preparationSqlCore(),/\b(?:INSERT INTO|UPDATE public\.|DELETE FROM|CREATE FUNCTION|ALTER TABLE|GRANT EXECUTE)\b/i);
 assert.equal(preparationSqlFixtures().length,44);
});
