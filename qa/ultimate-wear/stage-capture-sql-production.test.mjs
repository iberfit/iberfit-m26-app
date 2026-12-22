import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {buildProductionCaptureSql,stageProductionCaptureSql} from './stage-capture-sql-production.mjs';
import {QA_REF,PRODUCTION_REF} from './stage-capture-broker-qa.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
test('production staging must explicitly target production',()=>{
 for(const projectRef of [undefined,QA_REF,'other'])assert.throws(()=>buildProductionCaptureSql({projectRef,root:'/nonexistent'}),/PRODUCTION_ONLY/);
});
test('one atomic production install, original gateway, no QA admission, hard-closed lifecycle',()=>{
 const a=buildProductionCaptureSql({projectRef:PRODUCTION_REF}),b=buildProductionCaptureSql({projectRef:PRODUCTION_REF});
 assert.deepEqual(a,b);
 assert.equal(a.manifest.installSha256,hash(a.install));
 assert.equal(a.manifest.rollbackSha256,hash(a.rollback));
 assert.equal(a.manifest.activationPerformed,false);
 assert.equal(a.install.match(/^BEGIN;$/gm).length,1);
 assert.equal(a.install.match(/^COMMIT;$/gm).length,1);
 assert.ok(a.install.includes("environment' IS DISTINCT FROM 'PRODUCTION'"));
 assert.ok(a.install.includes("project_ref='"+PRODUCTION_REF+"'"));
 assert.ok(a.install.includes('CL360_SESSION_REQUIRED'));
 assert.ok(a.install.includes('public.client_access_v26'));
 assert.ok(a.install.includes('capture_production_closed CHECK(NOT enabled AND NOT legacy_fenced AND NOT ever_opened)'));
 assert.ok(a.install.includes('cl360_production_closed CHECK(NOT enabled)'));
 assert.ok(a.install.includes(a.manifest.gatewayHash));
 assert.ok(!a.install.includes(QA_REF));assert.ok(!a.install.includes('m26_canary_clients_v26'));assert.ok(!a.install.includes('qa_client_id'));
 assert.ok(!/CREATE ROLE iberfit_capture_login/i.test(a.install));
 assert.ok(!/\bCASCADE\s*;/i.test(a.rollback));
 assert.ok(a.rollback.includes('CAPTURE_PRODUCTION_FOUNDATION_USED_FORWARD_ONLY'));
});
test('stage manifest binds exact bytes, no activation or connection performed',()=>{
 const dir=stageProductionCaptureSql({projectRef:PRODUCTION_REF});
 try{
  const manifest=JSON.parse(readFileSync(join(dir,'manifest.json')));
  assert.equal(manifest.installSha256,hash(readFileSync(join(dir,'install-disabled.sql'))));
  assert.equal(manifest.rollbackSha256,hash(readFileSync(join(dir,'rollback-preuse.sql'))));
  assert.equal(manifest.activationPerformed,false);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('production fence derives readiness from reviewed trigger bodies and ACLs; no open command',()=>{
 const a=buildProductionCaptureSql({projectRef:PRODUCTION_REF});
 for(const target of ['capture_history_admission_lock','capture_history_admission_at_commit','capture_outdoor_exclusive_at_commit','capture_reservation_history_guard','capture_active_server_fence_at_reserve','production_server_fence_ready','CAPTURE_SERVER_FENCE_IDENTITY','CAPTURE_EXCLUSIVE_HISTORY_REQUIRED'])assert.ok(a.install.includes(target),target);
 assert.ok(!a.install.includes('__BODY_HASHES__'));assert.ok(!a.install.includes('__GATEWAY_HASH__'));
 assert.ok(a.rollback.includes('DROP TRIGGER capture_active_server_fence_at_reserve'));
 assert.ok(!a.install.includes('UPDATE iberfit_capture_authority.activation SET enabled=true'));
});
