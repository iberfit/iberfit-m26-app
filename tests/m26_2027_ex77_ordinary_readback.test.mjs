import test from 'node:test';
import assert from 'node:assert/strict';
import {stageOrdinaryReadback,ordinaryReadSignature} from '../scripts/ex91_stage_ordinary_readback.mjs';
test('EX91 stages only a closed versioned ordinary readback and exact rollback',()=>{
 const c=stageOrdinaryReadback();
 assert.equal(c.activation,'NO_GO');
 assert.equal(c.rollback,'DROP FUNCTION '+ordinaryReadSignature+';');
 assert.match(c.requiredRevocation,/FROM PUBLIC,anon,authenticated,service_role/);
 assert.doesNotMatch(c.definition,/GRANT EXECUTE|CREATE OR REPLACE FUNCTION/);
 assert.ok(c.definition.indexOf('CLIENT_ACCESS_DENIED')<c.definition.indexOf('SELECT * INTO d'));
 assert.match(c.definition,/occurrence_id IS NULL/);
 assert.match(c.definition,/d\.body IS DISTINCT FROM t\.summary/);
 assert.match(c.definition,/frozen->'sourceRevision' IS DISTINCT FROM d\.body->'sourceRevision'/);
 assert.match(c.definition,/AS preparation_results/);
 assert.match(c.definition,/'private-ordinary-preparation'/);
});
