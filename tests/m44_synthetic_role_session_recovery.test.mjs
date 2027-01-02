import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const script='scripts/ops/m44_synthetic_role_session_recovery.sh';
const source=fs.readFileSync(script,'utf8');
test('synthetic role/session drill is valid shell, denies hosted credentials before Docker and binds to existing isolated fixture',()=>{
 assert.equal(spawnSync('bash',['-n',script]).status,0);
 for(const key of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_BACKUP_PASSPHRASE','SUPABASE_ACCESS_TOKEN','DATABASE_URL']){
  const r=spawnSync('bash',[script],{env:{...process.env,[key]:'not-to-be-disclosed'},encoding:'utf8'});
  assert.equal(r.status,60);assert.match(r.stderr,/M44_CP23_SYNTHETIC_EXCESS_CREDENTIAL/);
  assert.doesNotMatch(r.stdout+r.stderr,/not-to-be-disclosed/);
 }
 assert.match(source,/source scripts\/ops\/m44_synthetic_recovery_service\.sh\nm44_fixture_connect/);
 assert.match(source,/docker exec -i .*"\$M44_SYNTHETIC_CONTAINER"/);
 assert.doesNotMatch(source,/docker run|--network host|--publish/);
});
test('role drill includes dump/restore, restores grants, guards clone, checks cross-role RLS and rolls back writes',()=>{
 assert.match(source,/pg pg_dump -Fc -d "\$src"/);
 assert.match(source,/pg pg_restore --exit-on-error --no-owner -d "\$dst"/);
 assert.doesNotMatch(source,/--no-acl/);
 assert.match(source,/current_database\(\)<>'iberfit_cp23_synthetic_restore'/);
 assert.match(source,/DELETE FROM cp23_auth.refresh_tokens;\nDELETE FROM cp23_auth.sessions;/);
 assert.match(source,/for role in client coach admin/);
 assert.match(source,/SET LOCAL ROLE m44_cp23_\$role/);
 assert.equal((source.match(/EXCEPTION WHEN insufficient_privilege THEN NULL/g)||[]).length,2);
 assert.match(source,/ROLLBACK;/);
 assert.match(source,/cp23_auth.mfa_factors\)<>3/);assert.match(source,/cp23_auth.webauthn_credentials\)<>3/);
});
test('existing M44 CI executes the actual networkless PG17 drill and retains unconditional fixture cleanup',()=>{
 const w=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 const block=w.split('  synthetic-restore:')[1].split('  production-backup:')[0];
 assert.match(block,/run: bash scripts\/ops\/m44_synthetic_role_session_recovery\.sh/);
 assert.match(block,/if: always\(\)[\s\S]*m44_synthetic_recovery_service\.sh stop/);
 assert.doesNotMatch(block,/secrets\./);
});
