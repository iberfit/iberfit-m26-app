import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const file='scripts/ops/m44_isolated_backend_cutover_drill.sh';
const s=fs.readFileSync(file,'utf8');
const sql={
 u72:'supabase/release-procedures/20261117_m1_u72_prod_guarded_materialized_v1.sql',
 u72Rollback:'supabase/release-procedures/20261117_m1_u72_prod_guarded_materialized_v1.rollback.sql',
 enable:'supabase/release-procedures/20261112_m1_u60_prod_guarded_enable.sql',
 disable:'supabase/release-procedures/20261112_m1_u60_prod_guarded_disable.sql',
 coach:'supabase/migrations/20261117235000_coach_scoped_hosted_invitation_v1.sql',
 coachRollback:'supabase/rollbacks/20261117235000_coach_scoped_hosted_invitation_v1.rollback.sql',
};
test('all source SQL and rollback files are exact repository assets',()=>{
 for(const [key,path] of Object.entries(sql)){
  assert.ok(fs.existsSync(path),key);
  assert.ok(s.includes(path.split('/').at(-1)),key);
 }
 assert.ok(s.includes('M44_REAL_PROD_BACKEND_SQL_INSTALL_AND_ROLLBACK_ISOLATED_ONLY'));
 assert.ok(s.includes('M44_HOSTED_AUTH_VAULT_EDGE_RUNTIME_NOT_CERTIFIED'));
 assert.ok(s.includes('m44_prepare_missing_local_roles.mjs'));
 assert.ok(s.includes('M44_LOCAL_ROLE_PLACEHOLDERS_NOLOGIN_ONLY'));
 assert.ok(s.includes('M44_REAL_SNAPSHOT_FULL_OWNER_ACL_RESTORED_ISOLATED_ONLY'));
 assert.ok(s.indexOf('node scripts/ops/m44_prepare_missing_local_roles.mjs')<
   s.indexOf('db pg_restore --exit-on-error'));
});
test('only localhost PG17+isolated database, no Prod/QA or plaintext artifact exports',()=>{
 for(const part of [
  'GITHUB_ACTIONS','RUNNER_OS','M44_SQL_DRILL_ENABLED',
  'PGHOST:-','PGPORT:-','PGUSER:-','PGDATABASE:-',
  '127.0.0.1','iberfit_recovery_acl_test',
  '/iberfit-recovery/isolated','! -L "$work/database.pgcustom"',
  '--network host','pg_restore --exit-on-error','ON_ERROR_STOP=1',
  'FULL_OWNER_ACL_RESTORE_FAILED','CUSTOMER_OR_AUTH_TABLE_COUNT_DRIFT'
 ])assert.ok(s.includes(part),part);
 assert.ok(!s.includes('supabase db push'));
 assert.ok(!s.includes('supabase migration up'));
 assert.ok(!s.includes('https://pjhmrhejsoofmouedavw.supabase.co'));
 assert.ok(!s.includes('db.pjhmrhejsoofmouedavw.supabase.co'));
 assert.ok(!s.includes('IBERFIT_BACKUP_PASSPHRASE'));
 assert.ok(!s.includes('productionReleaseAuthorized:true'));
});
test('malformed or external runner targets fail before any database operations',()=>{
 for(const change of [
  x=>{x.GITHUB_ACTIONS='false';},
  x=>{x.RUNNER_OS='Windows';},
  x=>{x.PGHOST='db.example.invalid';},
  x=>{x.PGDATABASE='postgres';},
  x=>{x.PGPORT='6543';},
  x=>{x.M44_SQL_DRILL_ENABLED='false';},
  x=>{x.IBERFIT_PROD_DATABASE_URL='postgresql://example.invalid/db';},
  x=>{x.SUPABASE_ACCESS_TOKEN='not-permitted';},
  x=>{x.PGPASSWORD='';},
 ]){
  const env={
   PATH:process.env.PATH,GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',
   M44_SQL_DRILL_ENABLED:'true',PGHOST:'127.0.0.1',PGPORT:'5432',
   PGUSER:'supabase_admin',PGDATABASE:'iberfit_recovery_acl_test',
   PGPASSWORD:'test',RUNNER_TEMP:'/tmp/not-valid',
   IBERFIT_PROD_DATABASE_URL:'',SUPABASE_ACCESS_TOKEN:'',
   IBERFIT_PROD_STORAGE_SERVICE_KEY:'',
  };
  change(env);
  const r=spawnSync('bash',[file,'/tmp/not-valid/iberfit-recovery/isolated'],{
   encoding:'utf8',timeout:3500,env,
  });
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/M44_ISOLATED_BACKEND_DRILL_/u);
  assert.equal(r.stdout,'');
 }
});
test('actual restored production ACL and RLS are exercised with restricted SQL roles before U72 install',()=>{
 const source=s.indexOf('check_sql RESTORED_RLS_SOURCE ');
 const anon=s.indexOf('role_rls_denial anon ');
 const auth=s.indexOf('role_rls_denial authenticated ');
 const install=s.indexOf('apply U72_INSTALL /release/');
 assert.ok(source>0&&anon>source&&auth>anon&&install>auth);
 for(const requirement of [
  'BEGIN READ ONLY;', 'SET LOCAL ROLE $actor;',
  '[[ "$actor" == anon || "$actor" == authenticated ]]',
  "(SELECT count(*) FROM public.client_access_v26)>0",
  "(SELECT count(*) FROM public.session_executions)>0",
  "(SELECT count(*) FROM public.iberfit_system_settings)>0",
  "(SELECT count(*) FROM public.client_access_v26)=0",
  "(SELECT count(*) FROM public.session_executions)=0",
  "(SELECT count(*) FROM public.iberfit_system_settings)=0",
  "(SELECT count(*) FROM pg_catalog.pg_policy",
  "polname='client_access_v26_select' AND polcmd='r'",
  "polname='session_executions_read' AND polcmd='r'",
  "polname='system_settings_admin_read' AND polcmd='r'",
  'RESTORED_RLS_ROLE_NOT_ALLOWLISTED',
  'RESTORED_RLS_${actor^^}_DENIAL_CHANGED',
  'M44_REAL_RESTORED_PROD_EFFECTIVE_RLS_UNAUTHENTICATED_DENIAL_VERIFIED_ONLY',
  'M44_REAL_RESTORED_PROD_ANON_ROLE_HELPER_42501_DENIED_ONLY',
  'RESTORED_RLS_ANON_SETTINGS_UNEXPECTEDLY_READABLE',
  'RESTORED_RLS_ANON_SETTINGS_UNEXPECTED_DENIAL_CLASS',
  "settings_check=\"NOT has_function_privilege(current_user,'public.iberfit_role()','EXECUTE')\"",
  'AND ($settings_check)',
  '-v VERBOSITY=sqlstate',
  "grep -Eq '^ERROR:[[:space:]]+42501[[:space:]]*$'",
 ])assert.ok(s.includes(requirement),requirement);
 const roleBlock=s.slice(source,install);
 assert.doesNotMatch(roleBlock,/SELECT\s+\*|UPDATE\s+public|INSERT\s+INTO|DELETE\s+FROM/i);
 assert.ok(roleBlock.includes('2>"$out/real-rls-$actor-private.log"'));
 assert.ok(!roleBlock.includes('https://'));
 const parsed=spawnSync('bash',['-n',file],{encoding:'utf8',timeout:5000});
 assert.equal(parsed.status,0,parsed.stderr);
});

test('installer sequence and both Coach recovery directions are guarded and preserve counts',()=>{
 const ordered=[
  'check_sql BASELINE ','apply U72_INSTALL ','check_sql U72_INSTALLED ',
  'apply U60_ENABLE ','check_sql U60_OPEN ','apply U60_DISABLE ',
  'check_sql U60_CLOSED ','apply U72_ROLLBACK ','check_sql U72_RESTORED ',
 ];
 const loc=ordered.map(k=>s.indexOf('\n'+k));
 assert.ok(loc.every(n=>n>=0));
 assert.ok(loc.every((n,i)=>i===0||n>loc[i-1]));
 const active=s.indexOf('if [[ "$coach_guard_installed" == 1 ]]; then');
 const undo=s.indexOf('apply COACH_ROLLBACK ',active);
 const redo=s.indexOf('apply COACH_REINSTALL ',undo);
 const legacy=s.indexOf('apply COACH_INSTALL ',redo);
 const legacyUndo=s.indexOf('apply COACH_ROLLBACK ',legacy);
 assert.ok(active>loc.at(-1)&&undo>active&&redo>undo&&legacy>redo&&legacyUndo>legacy);
 for(const marker of [
  'COACH_PREINSTALLED_SOURCE','COACH_ROLLED_BACK','COACH_REINSTALLED',
  'COACH_PREINSTALL_SOURCE','COACH_INSTALLED','COACH_RESTORED',
  'COACH_SOURCE_CHANGED','CUSTOMER_OR_AUTH_TABLE_COUNT_DRIFT',
  'SELECT count(*) FROM auth.users',
  'SELECT count(*) FROM public.training_session_occurrences_v1',
  'SELECT count(*) FROM vault.secrets',
  "NOT has_function_privilege('anon'",
  "to_regprocedure('private.iberfit_u72_occurrence_pause_resume_v1(jsonb)') IS NULL"
 ])assert.ok(s.includes(marker),marker);
});
test('M44 genuine isolated RLS and U72 rollback failure fails post-backup without discarding encrypted artifact',()=>{
 const yaml=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 for(const marker of [
  'backend_drill_verified=true', 'backend_drill_verified=false',
  'steps.restore.outputs.backend_drill_verified',
  'M44_REAL_RESTORED_BACKEND_RLS_OR_ROLLBACK_NOT_CERTIFIED',
  'M44_REAL_RESTORED_BACKEND_RLS_AND_ROLLBACK_VERIFIED_ONLY',
 ])assert.ok(yaml.includes(marker),marker);
 const saved=yaml.indexOf('Publish verified encrypted archive for immediate private-drive transfer');
 const gate=yaml.indexOf('Fail closed on real backend RLS or rollback after preserving backup');
 const cleanup=yaml.indexOf('Remove all temporary plaintext and ciphertext from runner');
 assert.ok(saved>0&&gate>saved&&cleanup>gate);
 assert.ok(yaml.includes('if: ${{ steps.restore.outcome == \'success\' }}'));
 assert.ok(yaml.includes('exit 75'));
});

test('M44 workflow executes drill only inside isolated restore step',()=>{
 const yaml=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 const at=yaml.indexOf('bash scripts/ops/m44_isolated_backend_cutover_drill.sh');
 assert.ok(at>0);
 const within=yaml.indexOf('Reopen ciphertext and verify restored Storage bytes in isolated workspace');
 const after=yaml.indexOf('Rehearse genuine global roles on fresh networkless PG17');
 assert.ok(within>0&&after>within);
 assert.ok(at>within&&at<after);
 assert.ok(yaml.includes('M44_ISOLATED_BACKEND_SQL_ROLLBACK_NOT_CERTIFIED'));
 assert.ok(yaml.includes('M44_FULL_PLATFORM_RECOVERY_NOT_CERTIFIED'));
 assert.ok(!s.includes('platformRecoveryVerified:true'));
});

test('M44 real restore bash scripts parse correctly; no duplicate cutover tail',()=>{
 for(const script of [
  'scripts/ops/m44_real_global_roles_replay.sh',
  'scripts/ops/m44_isolated_backend_cutover_drill.sh',
 ]){
  const run=spawnSync('bash',['-n',script],{
   env:{PATH:process.env.PATH},encoding:'utf8',timeout:5000,
  });
  assert.equal(run.status,0,script+' must be valid bash syntax');
  assert.equal(run.stdout,'');
  assert.equal((fs.readFileSync(script,'utf8').match(
   /echo M44_(?:REAL_GLOBAL_ROLES_RESTORED_IN_ISOLATED_PG17_ONLY|REAL_PROD_BACKEND_SQL_INSTALL_AND_ROLLBACK_ISOLATED_ONLY)/gu
  )||[]).length,1,script+' must contain its terminal success marker exactly once');
 }
 assert.equal((s.match(/M44_LOCAL_ROLE_PLACEHOLDERS_NOLOGIN_ONLY/gu)||[]).length,1);
 assert.equal((s.match(/db createdb "\$PGDATABASE"/gu)||[]).length,1);
});

test('all SQL mutations in isolated backend drill execute with source postgres ownership',()=>{
 assert.ok(s.includes("-c 'SET ROLE postgres' -f"));
 assert.ok(s.includes('VERBOSITY=verbose'));
 assert.ok(s.includes('M44_LOCAL_SQL_APPLY_SQLSTATE:'));
 assert.ok(s.includes('M44_LOCAL_SQL_POLICY_DENIAL:'));
 assert.equal((s.match(/apply U72_INSTALL /gu)||[]).length,1);
 assert.equal((s.match(/apply U72_ROLLBACK /gu)||[]).length,1);
 assert.equal((s.match(/apply COACH_ROLLBACK /gu)||[]).length,2);
  assert.equal((s.match(/apply COACH_INSTALL /gu)||[]).length,1);
  assert.equal((s.match(/apply COACH_REINSTALL /gu)||[]).length,1);
 const i=s.indexOf("apply(){");
 const j=s.indexOf("check_sql BASELINE");
 assert.ok(i>=0&&j>i);
 const procedure=s.slice(i,j);
 assert.equal((procedure.match(/-f "\$pathname"/gu)||[]).length,1);
 assert.ok(!procedure.includes('postgresql://'));
 const parsed=spawnSync('bash',['-n',file],{encoding:'utf8',timeout:5000});
 assert.equal(parsed.status,0,parsed.stderr);
});

test('isolated executor restores source-verified nine memberships without enabling login',()=>{
 const nodeIndex=s.indexOf('node scripts/ops/m44_reconcile_postgres_executor.mjs');
 const createIndex=s.indexOf('db createdb "$PGDATABASE"');
 assert.ok(nodeIndex>0&&createIndex>nodeIndex);
 assert.ok(s.includes('M44_ISOLATED_POSTGRES_EXECUTOR_PARITY_NOLOGIN_VERIFIED_ONLY'));
 assert.ok(s.includes('NOT rolcanlogin AND NOT rolsuper AND rolcreatedb'));
 assert.ok(s.includes("'pg_read_all_data'::regrole"));
 assert.ok(s.includes("admin_option=(roleid<>'supabase_privileged_role'::regrole)"));
 assert.ok(s.includes('LOCAL_OWNER_ROLE_ATTRIBUTES_DRIFT'));
 assert.ok(s.includes('M44_LOCAL_SQL_APPLY_SQLSTATE:'));
 assert.equal((s.match(/m44_reconcile_postgres_executor\.mjs/gu)||[]).length,1);
 const yaml=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 assert.ok(yaml.includes('tests/m44_reconcile_postgres_executor.test.mjs'));
 const valid=spawnSync('bash',['-n',file],{encoding:'utf8',timeout:5000});
 assert.equal(valid.status,0,valid.stderr);
});

test('isolated database owner matches REAL PROD pg_database_owner before U72 SQL',()=>{
 const ownerStatement=s.indexOf('ALTER DATABASE "iberfit_recovery_acl_test" OWNER TO "postgres";');
 const localCreate=s.indexOf('db createdb "$PGDATABASE"');
 const fullRestore=s.indexOf('db pg_restore --exit-on-error');
 const aclProbe=s.indexOf("has_schema_privilege(current_user,'public','CREATE')");
 const install=s.indexOf('apply U72_INSTALL /release/');
 assert.ok(localCreate>=0&&ownerStatement>localCreate);
 assert.ok(fullRestore>ownerStatement&&aclProbe>fullRestore&&install>aclProbe);
 assert.ok(s.includes("current_database()='iberfit_recovery_acl_test'"));
 assert.ok(s.includes("nspowner='pg_database_owner'::regrole"));
 assert.ok(s.includes("current_user='postgres'"));
 assert.ok(s.includes("has_schema_privilege(current_user,'private','CREATE')"));
 assert.ok(s.includes('LOCAL_DB_OWNER_PARITY_DENIED'));
 assert.ok(s.includes('LOCAL_EFFECTIVE_OWNER_ACL_DRIFT'));
 assert.equal((s.match(/ALTER DATABASE "iberfit_recovery_acl_test" OWNER TO "postgres";/gu)||[]).length,1);
 assert.ok(!s.includes('ALTER DATABASE "postgres" OWNER TO'));
 assert.ok(!s.includes('ALTER DATABASE "template1" OWNER TO'));
});
test('isolated release SQL failure exposes only diagnostic class and numeric source line',()=>{
 assert.ok(s.includes('M44_LOCAL_SQL_FAILURE_SOURCE_LINE:'));
 assert.ok(s.includes('M44_LOCAL_SQL_FAILURE_CLASS:'));
 for(const category of ['ROLE_SWITCH','SCHEMA_CREATE_ACL','FUNCTION_OWNERSHIP','TABLE_ACL'])
  assert.ok(s.includes(category));
 assert.ok(!s.includes('cat "$out/apply-$code.log"'));
 assert.ok(!s.includes('tail -n 20 "$out/apply-$code.log"'));
 const x=spawnSync('bash',['-n',file],{encoding:'utf8',timeout:5000});
 assert.equal(x.status,0,x.stderr);
});

test('real protected U72 rollback terminates every restored function and preserves fail-closed guards',()=>{
 const rollback=fs.readFileSync('supabase/release-procedures/20261117_m1_u72_prod_guarded_materialized_v1.rollback.sql','utf8');
 const install=fs.readFileSync('supabase/release-procedures/20261117_m1_u72_prod_guarded_materialized_v1.sql','utf8');
 for(const [label,source,count] of [['rollback',rollback,3],['install',install,4]]){
  const opens=source.match(/^\s*AS \$function\$\s*$/gmu)||[];
  const closes=source.match(/^\$function\$;\s*$/gmu)||[];
  assert.equal(opens.length,count,label+' must retain every original function definition');
  assert.equal(closes.length,count,label+' must terminate every SQL function statement');
  assert.doesNotMatch(source,/^\$function\$\s*$/gmu,label+' cannot leave an open SQL function');
 }
 assert.ok(rollback.trim().startsWith('-- U72 protected rollback: preserve user data.'));
 assert.ok(rollback.includes('M1_U72_PROD_ROLLBACK_UNSAFE_OR_DRIFT'));
 assert.ok(rollback.includes('M1_U72_ROLLBACK_READBACK_DRIFT'));
 assert.ok(rollback.indexOf('REVOKE ALL ON FUNCTION')<
  rollback.indexOf('CREATE OR REPLACE FUNCTION'));
 assert.ok(rollback.indexOf('DROP FUNCTION private.iberfit_u72_occurrence_pause_resume_v1(jsonb);')>
  rollback.lastIndexOf('$function$;'));
 for(const md5 of ['5914acf371015a6bbeeaf95f99e056e3',
  '35862b8e4977fcf0c3d611937fe83126','f97d7df4fdd510b63ac1249352273927'])
  assert.ok(rollback.includes(md5),'rollback must assert original function hash');
 assert.match(rollback,/\nCOMMIT;\s*$/u);
});


test('both closed and active restored production snapshots require exact fingerprints and deny partial activation',()=>{
 const gate=s.indexOf('check_sql BASELINE ');
 const state=s.indexOf('snapshot_state="$(db psql');
 const role=s.indexOf('check_sql RESTORED_RLS_SOURCE ');
 const active=s.indexOf('check_sql U72_ACTIVE_RESTORED ');
 assert.ok(gate>=0&&state>gate&&role>state&&active>role);
 for(const key of [
  "THEN 'closed'","THEN 'active'","ELSE 'invalid' END",
  'RELEASE_SOURCE_PARTIAL_OR_DRIFT',
  'RELEASE_SOURCE_STATE_READ_FAILED',
  'M44_REAL_RESTORED_PROD_DATED_STATE_$snapshot_state',
  'M44_REAL_PROD_ACTIVE_U72_U60_RECOVERY_BOUNDARY_VERIFIED_ONLY',
  '944aaac897289954a9c589292d8faf87',
  '1270cf1db8c9a162ccc5736207a258e1',
  '6e63f97899c94d94192c23e669cfd347',
  '3eb919f3032f7ffed566a203b43ff453',
  'a022c4e11a7431775a5a76b710f17f0d',
  '65e675f56c67aa8f9ddc4b36f3a9a73d',
  'NOT has_function_privilege',
  'NOT has_table_privilege',
 ])assert.ok(s.includes(key),key);
 const beforeRole=s.slice(state,role);
 assert.ok(beforeRole.includes("has_function_privilege('authenticated','public.iberfit_occurrence_api_u60_v1"));
 assert.ok(s.slice(gate,state).includes("NOT has_function_privilege('anon','public.iberfit_occurrence_api_u60_v1"));
 assert.ok(!beforeRole.includes('UPDATE public.'));
 assert.ok(!beforeRole.includes('GRANT EXECUTE'));
 assert.ok(!beforeRole.includes('DROP FUNCTION'));
});

test('actual JWT-less authenticated and anonymous role probes respect deployed U60 ACL without weakening row isolation',()=>{
 const start=s.indexOf('role_rls_denial(){');
 const end=s.indexOf('role_rls_denial anon ',start);
 const probe=s.slice(start,end);
 assert.ok(start>0&&end>start);
 assert.ok(probe.includes('if [[ "$actor" == authenticated && "$snapshot_state" == active ]]; then'));
 assert.ok(probe.includes('NOT has_function_privilege(current_user'));
 assert.ok(probe.includes('has_function_privilege(current_user'));
 assert.ok(probe.includes('AND ($u60_authenticated_acl)'));
 assert.ok(probe.includes("SET LOCAL ROLE $actor;"));
 assert.ok(probe.includes('BEGIN READ ONLY;'));
 assert.ok(probe.includes('AND (SELECT count(*) FROM public.client_access_v26)=0'));
 assert.ok(probe.includes("AND NOT has_table_privilege(current_user,"));
 assert.ok(probe.includes("AND ($settings_check)"));
 assert.ok(!probe.includes('BYPASSRLS'));
 assert.ok(!probe.includes('RESET ROLE'));
});

test('active source retains U72 schema and allows only guarded U60 grant reversal when no training is in progress',()=>{
 const branch=s.indexOf('if [[ "$snapshot_state" == closed ]]; then');
 const start=s.indexOf('apply U72_INSTALL /release/');
 const rollback=s.indexOf('apply U72_ROLLBACK /release/');
 const alternative=s.indexOf('check_sql U72_ACTIVE_RESTORED ');
 const coach=s.indexOf('# Rehearse both possible real PROD states',alternative);
 assert.ok(branch>0&&start>branch&&rollback>start&&alternative>rollback&&coach>alternative);
 const active=s.slice(alternative,coach);
 for(const marker of [
  "active_count=\"$(db psql",
  "WHERE status='en_curso'",
  'if [[ "$active_count" == 0 ]]; then',
  'apply U60_DISABLE_ACTIVE /release/20261112_m1_u60_prod_guarded_disable.sql',
  'check_sql U60_CLOSED_ACTIVE ',
  'apply U60_REENABLE_ACTIVE /release/20261112_m1_u60_prod_guarded_enable.sql',
  'check_sql U72_ACTIVE_RESTORED_AFTER ',
  'M44_REAL_ACTIVE_U60_GRANT_REVERSAL_RESTORED_ISOLATED_ONLY',
  'M44_ACTIVE_TRAINING_RESTORE_READONLY_NO_GRANT_REVOCATION_ONLY',
  'M44_REAL_PROD_ACTIVE_U72_U60_RECOVERY_BOUNDARY_VERIFIED_ONLY',
 ])assert.ok(active.includes(marker),marker);
 assert.ok(active.indexOf("WHERE status='en_curso'")<
   active.indexOf('apply U60_DISABLE_ACTIVE'));
 assert.ok(active.indexOf('apply U60_DISABLE_ACTIVE')<
   active.indexOf('apply U60_REENABLE_ACTIVE'));
 assert.ok(active.indexOf('apply U60_REENABLE_ACTIVE')<
   active.indexOf('check_sql U72_ACTIVE_RESTORED_AFTER'));
 assert.doesNotMatch(active,/apply U72_INSTALL |apply U72_ROLLBACK |DROP (?:TABLE|FUNCTION)|TRUNCATE |DELETE FROM /u);
 assert.match(active,/NOT has_table_privilege\('authenticated'/u);
 const readOnly=s.slice(s.indexOf('M44_ACTIVE_TRAINING_RESTORE_READONLY_NO_GRANT_REVOCATION_ONLY'),coach);
 assert.doesNotMatch(readOnly,/apply U60_/u);
 const parsed=spawnSync('bash',['-n',file],{encoding:'utf8',timeout:5000});
 assert.equal(parsed.status,0,parsed.stderr);
});


test('V48 real restored owner/ACL proof is rollback-only with legacy service active',()=>{
 const start=s.indexOf('# V48 is additive');
 const finish=s.indexOf('# In the active lane',start);
 assert.ok(start>0&&finish>start);
 const proof=s.slice(start,finish);
 for(const marker of ['BEGIN;', 'SET LOCAL ROLE postgres;', 'SET LOCAL ROLE authenticated;', 'V48_RESTORED_BASELINE_DENIED',
 'connected360_v48_owner_activity_history_v1.sql','connected360_v48_owner_activity_history_v1.rollback.sql',
 'v48_original_gate','v48_original_acl','V48_RESTORED_NO_SESSION_ACCEPTED','ROLLBACK;',
 'M44_V48_LOCAL_TRANSACTION_ROLLED_BACK','M44_V48_ACTIVE_LEGACY_REAL_OWNER_ACL_INSTALL_INVERSE_VERIFIED_ONLY',
 'V48_RESTORED_SCHEMA_DRIFT'])assert.ok(proof.includes(marker),marker);
 assert.doesNotMatch(proof,/UPDATE\s+public\.m26_wearable_v46_release_control_prod|DROP\s+CONSTRAINT/i);
 assert.ok(proof.indexOf('connected360_v48_owner_activity_history_v1.sql')<proof.indexOf('connected360_v48_owner_activity_history_v1.rollback.sql'));
 assert.equal(spawnSync('bash',['-n',file],{encoding:'utf8'}).status,0);
});


test('M44 local Docker helper forwards rollback SQL stdin instead of returning empty psql success',()=>{
 const start=s.indexOf('db(){');
 const end=s.indexOf('\ncheck_sql(){',start);
 assert.ok(start>=0&&end>start);
 const helper=s.slice(start,end);
 const script=[
  'set -euo pipefail',
  'work=/tmp/synthetic-only',
  'docker(){',
  '  local interactive=false',
  '  for arg in "$@"; do [[ "$arg" != --interactive ]] || interactive=true; done',
  '  [[ "$interactive" == true ]] || { cat >/dev/null; return 0; }',
  '  cat',
  '}',
  helper,
  'printf "%s\\n" "BEGIN;" "ROLLBACK;" "M44_SYNTHETIC_STDIN_MARKER" | db psql -X -q -v ON_ERROR_STOP=1',
 ].join('\n');
 const result=spawnSync('bash',['-c',script],{encoding:'utf8',timeout:5000,env:{PATH:process.env.PATH}});
 assert.equal(result.status,0,result.stderr);
 assert.equal(result.stdout,'BEGIN;\nROLLBACK;\nM44_SYNTHETIC_STDIN_MARKER\n');
 // The old helper must reproduce the silent empty result.
 const previous=spawnSync('bash',['-c',script.replace('docker run --interactive','docker run')],{encoding:'utf8',timeout:5000,env:{PATH:process.env.PATH}});
 assert.equal(previous.status,0,previous.stderr);
 assert.equal(previous.stdout,'');
});

test('Account Lifecycle V4/V5 uses canonical catalog and ledger readback and never legacy rollback',()=>{
 const start=s.indexOf('account_present="$(db psql');
 const branch=s.indexOf('if [[ "$account_present" == 1 ]]; then',start);
 const legacy=s.indexOf('if [[ "$coach_guard_installed" == 1 ]]; then',branch);
 const finish=s.indexOf('after_coach=',legacy);
 assert.ok(start>0&&branch>start&&legacy>branch&&finish>legacy);
 const probe=s.slice(start,branch);
 for(const version of ['20261224040000','20261225150000','20261225190000','20261225235959','20261226033746','20261229223335'])assert.ok(probe.includes(version));
 for(const marker of ['accountV5ReadbackSql','classifyAccountV5','BEGIN READ ONLY;','ROLLBACK;','ACCOUNT_LIFECYCLE_CATALOG_OR_LEDGER_DRIFT','ACCOUNT_STATE_READ_FAILED'])assert.ok(probe.includes(marker),marker);
 const active=s.slice(branch,legacy);
 assert.ok(active.includes('verify_account_lifecycle'));
 assert.ok(active.includes('ACCOUNT_LIFECYCLE_COACH_GUARD_MISSING'));
 assert.doesNotMatch(active,/apply COACH_|DROP FUNCTION|DELETE FROM/u);
 for(const generation of ['V4','V5']){
  assert.ok(active.includes('M44_ACCOUNT_'+generation+'_ACTIVE_RESTORE_VERIFIED_NO_LEGACY_ROLLBACK_ONLY'));
  assert.ok(s.slice(finish).includes('M44_ACCOUNT_'+generation+'_FINAL_CATALOG_PRESERVED_ONLY'));
 }
 assert.ok(s.slice(finish).includes('ACCOUNT_LIFECYCLE_GENERATION_CHANGED'));
 assert.equal(spawnSync('bash',['-n',file],{encoding:'utf8'}).status,0);
});

// Exercise the actual Bash readback/branch code and canonical Node classifier
// with only psql mocked. Never connect to any real database in these tests.
const accountEnvironment={environment:'PRODUCTION',real_data:'true',production_blocked:'false',v4_ledger:true};
const accountV4={...accountEnvironment,v4_catalog:true,v5_catalog:false,v5_absent:true,v5_ledger:false};
const accountV5={...accountEnvironment,v4_catalog:false,v5_catalog:true,v5_absent:false,v5_ledger:true};
function accountDrill(initial,final=initial,guard='1'){
 const start=s.indexOf('verify_account_lifecycle(){');
 const legacy=s.indexOf('\nelse\nif [[ "$coach_guard_installed" == 1 ]]; then',start);
 const finish=s.lastIndexOf('if [[ "$account_present" == 1 ]]; then');
 assert.ok(start>0&&legacy>start&&finish>legacy);
 const shell=[
  'set -euo pipefail',
  'fail(){ echo "M44_ISOLATED_BACKEND_DRILL_$1" >&2; exit 71; }',
  'out="$(mktemp -d)"',
  "trap 'rm -rf \"$out\"' EXIT",
  'db(){ [[ "$1" == psql && "$*" == *"BEGIN READ ONLY;"* && "$*" == *"ROLLBACK;"* && "$*" == *"v5_catalog"* && "$*" == *"v5_ledger"* ]] || return 9; printf "%s" "$readback"; }',
  'account_present=1',
  'readback="$1"',
  'coach_guard_installed="$3"',
  s.slice(start,legacy),
  'else fail UNEXPECTED_LEGACY_BRANCH; fi',
  'readback="$2"',
  s.slice(finish,s.indexOf('\n# In the active lane',finish)),
 ].join('\n');
 const raw=value=>typeof value==='string'?value:JSON.stringify(value);
 return spawnSync('bash',['-c',shell,'m44-account-test',raw(initial),raw(final),guard],{encoding:'utf8',timeout:10000,env:{PATH:process.env.PATH}});
}
test('real account drill lane accepts exact V4 and V5 separately and preserves their generation',()=>{
 for(const [generation,fixture] of [['V4',accountV4],['V5',accountV5]]){
  const result=accountDrill(fixture);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout,'M44_ACCOUNT_'+generation+'_ACTIVE_RESTORE_VERIFIED_NO_LEGACY_ROLLBACK_ONLY\nM44_ACCOUNT_'+generation+'_FINAL_CATALOG_PRESERVED_ONLY\n');
 }
});
test('account drill fails closed on missing, partial, corrupt or wrong-environment restore evidence',()=>{
 const invalid=[
  {...accountV5,v4_ledger:false},
  {...accountV5,v5_ledger:false},
  {...accountV5,v5_catalog:false},
  {...accountV5,v4_catalog:true},
  {...accountV5,v5_absent:true},
  {...accountV4,v5_absent:false},
  {...accountV4,v5_ledger:true},
  {...accountV5,environment:'QA',real_data:'false',production_blocked:'true'},
  {...accountV5,production_blocked:'true'},
  'not-json',
 ];
 for(const fixture of invalid){
  const result=accountDrill(fixture);
  assert.equal(result.status,71,result.stderr);
  assert.match(result.stderr,/ACCOUNT_LIFECYCLE_CATALOG_OR_LEDGER_DRIFT/u);
  assert.equal(result.stdout,'');
 }
 const noGuard=accountDrill(accountV5,accountV5,'0');
 assert.equal(noGuard.status,71,noGuard.stderr);
 assert.match(noGuard.stderr,/ACCOUNT_LIFECYCLE_COACH_GUARD_MISSING/u);
});
test('account drill rejects generation changes and final catalog/ledger drift',()=>{
 for(const [initial,final] of [[accountV4,accountV5],[accountV5,accountV4]]){
  const result=accountDrill(initial,final);
  assert.equal(result.status,71,result.stderr);
  assert.match(result.stderr,/ACCOUNT_LIFECYCLE_GENERATION_CHANGED/u);
  assert.doesNotMatch(result.stdout,/FINAL_CATALOG_PRESERVED_ONLY/u);
 }
 const drift=accountDrill(accountV5,{...accountV5,v5_ledger:false});
 assert.equal(drift.status,71,drift.stderr);
 assert.match(drift.stderr,/ACCOUNT_LIFECYCLE_CATALOG_OR_LEDGER_DRIFT/u);
 assert.doesNotMatch(drift.stdout,/FINAL_CATALOG_PRESERVED_ONLY/u);
});
