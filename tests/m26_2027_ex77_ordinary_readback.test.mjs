import test from 'node:test';
import assert from 'node:assert/strict';
import {stageOrdinaryReadback,ordinaryReadSignature} from '../scripts/ex91_stage_ordinary_readback.mjs';
test('EX91 stages only a closed versioned ordinary readback and exact rollback',()=>{
 const c=stageOrdinaryReadback();
 assert.equal(c.activation,'NO_GO');
 assert.equal(c.rollback,'DROP FUNCTION '+ordinaryReadSignature+';');
 assert.match(c.requiredRevocation,/FROM PUBLIC,anon,authenticated,service_role/);
 assert.doesNotMatch(c.definition,/GRANT EXECUTE|CREATE OR REPLACE FUNCTION/);
 assert.ok(c.definition.indexOf('CLIENT_ACCESS_DENIED')<c.definition.indexOf('SELECT * INTO v_ex91_domain'));
 assert.match(c.definition,/occurrence_id IS NULL/);
 assert.match(c.definition,/v_ex91_domain\.body IS DISTINCT FROM v_ex91_typed\.summary/);
 assert.match(c.definition,/frozen->'sourceRevision' IS DISTINCT FROM v_ex91_domain\.body->'sourceRevision'/);
 assert.match(c.definition,/AS preparation_results/);
 assert.match(c.definition,/'private-ordinary-preparation'/);
});

test('EX91 preserves the shared admission query and isolates PLpgSQL row variables from its aliases',()=>{
 const sql=stageOrdinaryReadback().definition;
 assert.match(sql,/DECLARE v_ex91_domain public\.domain_entities_v26%rowtype; v_ex91_typed public\.session_executions%rowtype/);
 assert.match(sql,/regexp_match\(part,.* AS m\) t/);
 assert.match(sql,/jsonb_array_length\(frozen->'queue'\) NOT BETWEEN 1 AND 1000/);
 assert.doesNotMatch(sql,/DECLARE [dt] public\./);
});
