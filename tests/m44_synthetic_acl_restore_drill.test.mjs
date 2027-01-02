import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const sh=fs.readFileSync('scripts/ops/m44_synthetic_acl_restore_drill.sh','utf8');
const yaml=fs.readFileSync('.github/workflows/m44-role-acl-synthetic-drill.yml','utf8');
const runner=fs.readFileSync('scripts/ops/m44_synthetic_acl_container_runner.sh','utf8');
const execution=yaml+'\n'+runner;

test('synthetic drill rejects unsafe connection and any absent, legacy or mismatched ephemeral credential',()=>{
 const nonce='a'.repeat(64), synthetic='m44-fixture-'+nonce;
 const legacy='m44-local-fixture-only', wrong='m44-fixture-'+'b'.repeat(64);
 const short='m44-fixture-short', malformed='m44-fixture-'+'z'.repeat(64);
 const local={IBERFIT_M44_SYNTHETIC_ONLY:'true',PGHOST:'127.0.0.1',PGPORT:'5432',PGUSER:'supabase_admin'};
 for(const extra of [{},{...local,PGHOST:'db.production.invalid',PGPASSWORD:synthetic,POSTGRES_PASSWORD:synthetic},
   {...local,PGPASSWORD:legacy,POSTGRES_PASSWORD:legacy},
   {...local,PGPASSWORD:synthetic},
   {...local,PGPASSWORD:synthetic,POSTGRES_PASSWORD:wrong},
   {...local,PGPASSWORD:short,POSTGRES_PASSWORD:short},
   {...local,PGPASSWORD:malformed,POSTGRES_PASSWORD:malformed},
   {...local,PGDATABASE:'other',PGPASSWORD:synthetic,POSTGRES_PASSWORD:synthetic}]){
  const r=spawnSync('sh',['scripts/ops/m44_synthetic_acl_restore_drill.sh'],
   {encoding:'utf8',env:{PATH:process.env.PATH,...extra},timeout:7000});
  assert.equal(r.status,60,JSON.stringify({status:r.status,stderr:r.stderr}));
  assert.match(r.stderr,/IBERFIT_M44_ACL_DRILL_ISOLATION_REQUIRED/);
  assert.doesNotMatch(r.stderr,/m44-fixture-|db\.production\.invalid/);
 }
 // A matching synthetic nonce passes only the first guard; an invalid
 // workspace then fails BEFORE any PostgreSQL process can be launched.
 const r=spawnSync('sh',['scripts/ops/m44_synthetic_acl_restore_drill.sh'],
  {encoding:'utf8',env:{PATH:process.env.PATH,...local,PGPASSWORD:synthetic,POSTGRES_PASSWORD:synthetic,IBERFIT_M44_DRILL_DIR:'/outside'},timeout:7000});
 assert.equal(r.status,61);
 assert.match(r.stderr,/IBERFIT_M44_ACL_DRILL_BAD_WORKSPACE/);
});
test('workflow delegates to an auditable, guarded shell runner; missing scope fails before Docker',()=>{
 assert.match(yaml,/run: bash scripts\/ops\/m44_synthetic_acl_container_runner\.sh/);
 assert.match(yaml,/IBERFIT_M44_ACL_RUNNER_SYNTHETIC_ONLY: 'true'/);
 const r=spawnSync('bash',['scripts/ops/m44_synthetic_acl_container_runner.sh'],{encoding:'utf8',env:{PATH:process.env.PATH},timeout:7000});
 assert.equal(r.status,60);
 assert.match(r.stderr,/IBERFIT_M44_ACL_CONTAINER_RUNNER_ISOLATION_REQUIRED/);
 assert.equal(spawnSync('bash',['-n','scripts/ops/m44_synthetic_acl_container_runner.sh']).status,0);
});
test('workflow generates and masks a unique fixture credential instead of storing it',()=>{
 assert.match(execution,/openssl rand -hex 32/);
 assert.match(execution,/export POSTGRES_PASSWORD=\$fixture_credential/);
 assert.match(execution,/::add-mask::\$POSTGRES_PASSWORD/);
 assert.match(execution,/export PGPASSWORD=\$POSTGRES_PASSWORD/);
 assert.doesNotMatch(execution,/m44-local-fixture-only|(?:POSTGRES_PASSWORD|PGPASSWORD)=m44-/);
 assert.match(sh,/PGPASSWORD:-}" != "\$\{POSTGRES_PASSWORD:-}/);
});
test('workflow can never consume production credentials or call Supabase endpoints',()=>{
 assert.match(execution,/supabase\/postgres:17\.6\.1\.147/);
 assert.match(execution,/docker run --detach --name "\$container" --network none/);
 assert.match(execution,/docker exec[\s\S]*?"\$container" sh \/drill\.sh/);
 assert.match(execution,/docker inspect --format/);
 assert.match(execution,/docker port "\$container"/);
 assert.match(execution,/IBERFIT_M44_SYNTHETIC_DATABASE_NETWORK_NONE_NO_PORTS_VERIFIED/);
 assert.doesNotMatch(execution,/--network host|ports:|--publish|-p 5432:5432|services:/);
 assert.match(execution,/IBERFIT_M44_SYNTHETIC_ONLY=true/);
 assert.match(execution,/permissions:\s*\n  contents: read/);
 assert.match(execution,/PGHOST=127\.0\.0\.1/);
 assert.doesNotMatch(execution,/(?:secrets\.|pjhmrhejsoofmouedavw|gjztkdwfmunnzhtvxrsu|https:\/\/.*supabase\.co|environment: m26)/);
});
test('PG17 drill demonstrates broken owner and grants under --no-acl, then repairs exactly',()=>{
 assert.match(sh,/pg_dump -Fc.*--schema=m44_acl_fixture/);
 assert.match(sh,/pg_restore --exit-on-error --no-owner --no-acl --dbname="\$stripped"/);
 assert.match(sh,/pg_restore --exit-on-error --no-owner --dbname="\$repaired"/);
 assert.match(sh,/ALTER SCHEMA m44_acl_fixture OWNER TO iberfit_m44_fixture_owner/);
 assert.match(sh,/ALTER TABLE m44_acl_fixture\.exercise OWNER TO iberfit_m44_fixture_owner/);
 assert.match(sh,/ALTER DEFAULT PRIVILEGES FOR ROLE iberfit_m44_fixture_owner/);
 assert.match(sh,/has_table_privilege/);
 assert.match(sh,/has_schema_privilege/);
 assert.match(sh,/pg_default_acl/);
 assert.match(sh,/pg_policies/);
 assert.match(sh,/SET ROLE iberfit_m44_fixture_reader/);
 assert.match(sh,/IBERFIT_M44_ACL_STRIPPED_RESTORE_DENIED_AS_EXPECTED/);
 assert.match(sh,/IBERFIT_M44_ACL_OWNERS_GRANTS_DEFAULTS_RLS_RECONCILED_SYNTHETIC_ONLY/);
 assert.match(sh,/IBERFIT_M44_PLATFORM_RECOVERY_NOT_CERTIFIED/);
});
test('no real production data or external network in synthetic workload',()=>{
 assert.doesNotMatch(sh,/(?:IBERFIT_PROD_DATABASE_URL|service_role_key|supabase\.co|curl |wget |ssh |rm -rf|TRUNCATE|DROP ROLE)/i);
 assert.match(sh,/CREATE ROLE iberfit_m44_fixture_reader NOLOGIN/);
 assert.match(sh,/CREATE ROLE iberfit_m44_fixture_owner NOLOGIN/);
 assert.match(sh,/synthetic-visible/);
 assert.match(sh,/synthetic-hidden/);
 assert.match(sh,/IBERFIT_M44_ACL_DRILL_NONEMPTY_SANDBOX/);
});

test('permission denied from psql is propagated, never masked by tail pipeline',()=>{
 assert.match(sh,/output="\$\(psql[\s\S]*?\)" \|\| return 1/);
 assert.match(sh,/printf '%s\\n' "\$output" \| tail -n 1/);
 assert.doesNotMatch(sh,/psql[\s\S]{0,130}\| tail -n 1/);
});

test('selective recovery replays only ACL and DEFAULT ACL, never table rows or DDL',()=>{
 assert.match(sh,/pg_restore --list "\$work\/synthetic\.acl\.pgcustom"/);
 assert.match(sh,/--use-list="\$work\/synthetic-acl-only-private\.list"/);
 assert.ok(sh.includes('DEFAULT ACL[[:space:]]'));
 assert.match(sh,/grants < 1 \|\| defaults < 1/);
 assert.match(sh,/IBERFIT_M44_ACL_ONLY_SELECTION_FAILED/);
 assert.match(sh,/IBERFIT_M44_ACL_ONLY_REPLAY_CATALOG_DIVERGED/);
 assert.match(sh,/IBERFIT_M44_ACL_ONLY_REPLAY_RLS_DIVERGED/);
 assert.match(sh,/IBERFIT_M44_SELECTIVE_ACL_DEFAULT_PRIVILEGES_REPLAY_SYNTHETIC_ONLY/);
 // Every TOC record is either a precisely recognized privilege record or
 // commented out. Importing the full schema into an already-restored
 // database would hide duplication and could overwrite tenant data.
 assert.match(sh,/print ";" \$0; next/);
});

test('recovered ACL is also exercised with real tenant-scoped DML RLS',()=>{
 assert.match(sh,/CREATE ROLE iberfit_m44_fixture_writer NOLOGIN/);
 assert.match(sh,/tenant_id integer NOT NULL/);
 assert.match(sh,/GRANT SELECT, INSERT, UPDATE, DELETE ON m44_acl_fixture\.exercise TO iberfit_m44_fixture_writer/);
 for(const kind of ['SELECT','INSERT','UPDATE','DELETE']){
  assert.match(sh,new RegExp('CREATE POLICY m44_writer_'+
   kind.toLowerCase()+'_scope[\\s\\S]*?FOR '+kind+
   ' TO iberfit_m44_fixture_writer'));
 }
 assert.match(sh,/FOR INSERT TO iberfit_m44_fixture_writer WITH CHECK \(tenant_id = 1\)/);
 assert.match(sh,/FOR UPDATE TO iberfit_m44_fixture_writer\s+USING \(tenant_id = 1\) WITH CHECK \(tenant_id = 1\)/);
 assert.match(sh,/SET LOCAL ROLE iberfit_m44_fixture_writer/);
 assert.match(sh,/BEGIN; SET LOCAL ROLE[\s\S]*?ROLLBACK/);
 assert.match(sh,/violates row-level security policy/);
 assert.match(sh,/WHERE id=2 RETURNING id/);
 assert.match(sh,/SET tenant_id=2 WHERE id=1/);
 assert.match(sh,/IBERFIT_M44_RLS_DML_SOURCE_AND_FULL_RESTORE_SYNTHETIC_VERIFIED/);
 assert.match(sh,/IBERFIT_M44_RLS_DML_ACL_ONLY_REPLAY_SYNTHETIC_VERIFIED/);
 assert.match(sh,/IBERFIT_M44_RLS_DML_STRIPPED_UNEXPECTEDLY_PERMITTED/);
 assert.match(sh,/IBERFIT_M44_RLS_DML_ACL_ONLY_REPLAY_DIVERGED/);
});

test('synthetic drill remains valid POSIX sh after any source change',()=>{
 const result=spawnSync('sh',['-n','scripts/ops/m44_synthetic_acl_restore_drill.sh'],
  {encoding:'utf8',env:{PATH:process.env.PATH},timeout:7000});
 assert.equal(result.status,0,result.stderr);
});

test('schema USAGE and per-column SELECT privileges are restored, not inferred from RLS',()=>{
 assert.match(sh,/CREATE ROLE iberfit_m44_fixture_column_reader NOLOGIN/);
 assert.match(sh,/CREATE ROLE iberfit_m44_fixture_schema_denied NOLOGIN/);
 assert.match(sh,/GRANT SELECT\(content\) ON m44_acl_fixture\.exercise TO iberfit_m44_fixture_column_reader/);
 assert.match(sh,/GRANT SELECT ON m44_acl_fixture\.exercise TO iberfit_m44_fixture_schema_denied/);
 assert.match(sh,/CREATE POLICY m44_column_reader_scope/);
 assert.match(sh,/CREATE POLICY m44_schema_denied_open/);
 assert.match(sh,/has_column_privilege/);
 assert.match(sh,/has_schema_privilege/);
 assert.match(sh,/NOT has_schema_privilege/);
 assert.match(sh,/NOT has_column_privilege/);
 assert.match(sh,/'1,1,1,1,1,1,1,1,1,1,1,1'/);
 assert.match(sh,/SET ROLE iberfit_m44_fixture_column_reader/);
 assert.match(sh,/SET ROLE iberfit_m44_fixture_schema_denied/);
 assert.match(sh,/SELECT tenant_id FROM m44_acl_fixture\.exercise/);
 assert.match(sh,/permission denied for schema/);
 assert.match(sh,/permission denied for \(table\|column\)/);
 assert.match(sh,/verify_fine_grants "\$src"/);
 assert.match(sh,/verify_fine_grants "\$repaired"/);
 assert.match(sh,/verify_fine_grants "\$stripped"/);
 assert.match(sh,/IBERFIT_M44_SCHEMA_COLUMN_ACL_FULL_RESTORE_SYNTHETIC_VERIFIED/);
 assert.match(sh,/IBERFIT_M44_SCHEMA_COLUMN_ACL_ONLY_REPLAY_SYNTHETIC_VERIFIED/);
});

test('tenant visibility is exact and all synthetic writes must rollback',()=>{
 assert.match(sh,/count\(\*\)=1 AND min\(content\)='synthetic-visible'/);
 assert.match(sh,/string_agg\(id::text/);
 assert.match(sh,/1:1:synthetic-visible,2:2:synthetic-hidden/);
 assert.match(sh,/IBERFIT_M44_ACL_FIXTURE_CONTENT_CHANGED_AFTER_ROLLBACK/);
 assert.match(sh,/IBERFIT_M44_SYNTHETIC_DATA_CONTENT_AND_ROLLBACK_VERIFIED/);
});
