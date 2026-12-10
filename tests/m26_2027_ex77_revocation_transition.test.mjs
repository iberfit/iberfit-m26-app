import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildRevocationTransition,REVOCATION_PINS} from '../scripts/ex87_stage_revocation_transition.mjs';
const catalog=JSON.parse(readFileSync(new URL('../qa/ex77/ex84-authorization-catalog.json',import.meta.url),'utf8'));
test('EX87 guarded transition pins both exact definitions and security metadata',()=>{
 assert.equal(REVOCATION_PINS.length,3);
 for(const direction of ['apply','rollback']){
  const sql=buildRevocationTransition(catalog,{direction});
  for(const p of REVOCATION_PINS){assert.ok(sql.includes(p.prod));assert.ok(sql.includes(p.qa))}
  assert.match(sql,/EX87_WRONG_ENVIRONMENT_OR_OWNER/);
  assert.match(sql,/EX87_SECURITY_ATTRIBUTES_CHANGED/);
  assert.match(sql,/pg_advisory_xact_lock/);
  assert.ok(sql.indexOf('EX87_PRECONDITION_FAILED')<sql.indexOf('EXECUTE ('));
  assert.doesNotMatch(sql,/supabase_admin/);
 }
 const tampered=structuredClone(catalog);tampered.prod.find(x=>x.schema==='private'&&x.name==='iberfit_client_id').definition+=' ';
 assert.throws(()=>buildRevocationTransition(tampered),/EX87_SOURCE_DRIFT/);
 assert.throws(()=>buildRevocationTransition(catalog,{direction:'other'}),/EX87_DIRECTION_INVALID/);
});
