import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
const base='scripts/ops/cp30/';
const sql=read(base+'webauthn_atomic_candidate.sql');
const rollback=read(base+'webauthn_atomic_rollback.sql');
const drill=read(base+'webauthn_atomic_drill.sh');
const workflow=read('.github/workflows/m44-encrypted-disaster-recovery.yml');
test('CP30 owner/session lock protects empty registration set and preserves live RP assurance check',()=>{
 assert.match(sql,/FROM auth\.users WHERE id=p_user FOR UPDATE/);
 assert.match(sql,/FROM auth\.sessions WHERE id=p_session AND user_id=p_user FOR UPDATE/);
 assert.match(sql,/c\.user_id=a\.user_id AND c\.rp_id=p_rp AND c\.revoked_at IS NULL/);
 assert.match(sql,/a\.session_id=p_session AND a\.revoked_at IS NULL/);
 assert.match(sql,/a\.expires_at>clock_timestamp\(\)[\s\S]*?FOR UPDATE OF a,c/);
 assert.match(sql,/ON CONFLICT\(credential_id\) DO NOTHING/);
});
test('CP30 finalizers keep writes atomic and only service role may execute them; zero counters remain valid',()=>{
 assert.equal((sql.match(/SECURITY DEFINER SET search_path=''/g)||[]).length,2);
 assert.equal((sql.match(/GRANT EXECUTE ON FUNCTION .* TO service_role;/g)||[]).length,2);
 assert.equal((sql.match(/FROM PUBLIC,anon,authenticated,authenticator,service_role;/g)||[]).length,4);
 assert.match(sql,/p_expected_counter>0 AND p_new_counter=p_expected_counter/);
 assert.match(sql,/rp_id=p_rp AND credential_id=p_credential AND counter=p_expected_counter AND revoked_at IS NULL/);
 assert.equal((sql.match(/v_expires:=public\.iberfit_webauthn_commit_assurance_v1/g)||[]).length,2);
 assert.equal((rollback.match(/DROP FUNCTION public\.iberfit_webauthn_/g)||[]).length,4);
 assert.doesNotMatch(rollback,/DROP TABLE|DELETE FROM|TRUNCATE/i);
});
test('CP30 lab executes only within the existing isolated PR fixture, with observed contention and forced rollback',()=>{
 assert.match(drill,/m44_fixture_connect/);
 assert.match(drill,/docker exec -i -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER "\$M44_SYNTHETIC_CONTAINER"/);
 assert.match(drill,/pg_blocking_pids\(pid\)/);
 assert.match(drill,/CP30_CONCURRENCY_LOCK_NOT_OBSERVED/);
 assert.match(drill,/CP30_PARTIAL_WRITE/);
 assert.match(drill,/CP30_ROLLBACK_PARITY/);
 const job=workflow.split('  synthetic-restore:')[1].split('  production-backup:')[0];
 assert.match(job,/if: github.event_name == 'pull_request'\s+shell: bash\s+run: bash scripts\/ops\/cp30\/webauthn_atomic_drill\.sh/);
 assert.doesNotMatch(job,/secrets\./);
 assert.doesNotMatch(read('supabase/functions/iberfit-webauthn-v1/index.ts'),/iberfit_webauthn_finalize_(registration|authentication)_v1/);
});
