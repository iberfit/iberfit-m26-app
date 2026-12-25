import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const sql=fs.readFileSync(new URL('../supabase/migrations/20261224040000_account_decommission_service_lifecycle_v1.sql',import.meta.url),'utf8');

test('account lifecycle retains the original privileged decommission and duplicate receipt',()=>{
  assert.match(sql,/iberfit_require_privileged_assurance_v65d\(\)/);
  assert.match(sql,/iberfit_admin_require_v14\(\)/);
  assert.match(sql,/v_result:=public\.iberfit_admin_decommission_user_v1_pre_lifecycle\(p_command,p_context\)/);
  assert.ok(sql.indexOf("if v_result->>'kind'='duplicate'")<sql.indexOf('for v_client in'));
  assert.match(sql,/from public,anon,authenticated,service_role/);
});

test('account lifecycle uses scoped canonical service transition and protects shared access',()=>{
  assert.match(sql,/a\.auth_user_id=v_target and a\.status='revocado'/);
  assert.match(sql,/not exists\(select 1 from public\.client_access_v26 b/);
  assert.match(sql,/b\.status is distinct from 'revocado'/);
  assert.match(sql,/iberfit_assert_client_org_scope_v65e\(v_org,v_client::text\)/);
  assert.match(sql,/iberfit_admin_set_training_service_v1\(/);
  assert.match(sql,/'status','ended'/);
  assert.match(sql,/IBERFIT_DECOMMISSION_SERVICE_RECEIPT_INVALID/);
  assert.match(sql,/update public\.iberfit_admin_mutation_receipts set result=v_result/);
  assert.doesNotMatch(sql,/delete\s+from\s+/i);
});

test('Admin defaults to non-archived records while preserving explicit archive access',()=>{
  const render=fs.readFileSync(new URL('../src/m26/admin/route-render.js',import.meta.url),'utf8');
  const controller=fs.readFileSync(new URL('../src/m26/admin/controller.js',import.meta.url),'utf8');
  assert.match(render,/firstVisible=vm\.clients\.find\(c=>!archived\(c\)\)/);
  assert.match(render,/value="operational" selected/);
  assert.match(render,/value="inactive"/);
  assert.match(controller,/option==='operational'&&lifecycle!=='inactive'/);
  assert.match(controller,/const button=buttons\.get\(id\)/);
});
