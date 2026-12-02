import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../supabase/release-procedures/connected360_v56_apple_coach_consent_v1.sql',import.meta.url),'utf8');
const v49=readFileSync(new URL('../supabase/release-procedures/connected360_v49_coach_activity_consent_v1.sql',import.meta.url),'utf8');
const rollback=readFileSync(new URL('../supabase/release-procedures/connected360_v56_apple_coach_consent_v1.rollback.sql',import.meta.url),'utf8');
function fn(name){const a=sql.indexOf('CREATE FUNCTION private.'+name+'(');assert.ok(a>=0);return sql.slice(a,sql.indexOf('$f$;',sql.indexOf('AS $f$',a)+6));}
test('V56 owner CAS is independent of HC and checks Apple source generation before grant',()=>{
 const s=fn('m26_v56_coach_decision_core');
 const wrapper=fn('m26_v56_apple_coach_decision');
 assert.match(wrapper,/m26_v56_coach_decision_core\('apple_health',p_purpose/u);
 for(const p of [/private\.m26_v53_apple_client_context\(\)/u,/p_expected_revision>=2147483647/u,/p_allow AND p_assignment IS NULL/u,/pg_try_advisory_xact_lock/u,/private\.m26_v53_apple_exercise_source_state\(v_owner,v_client,v_enabled\)/u,/g\.provider=p_provider AND g\.purpose=p_purpose FOR UPDATE/u,/coach_user_id=p_coach AND provider=p_provider/u,/ON CONFLICT\(owner_user_id,client_id,coach_user_id,provider,purpose\)/u,/p_provider,p_purpose/u,/coalesce\(v_old.consent_revision,0\)<>p_expected_revision/u])assert.match(s,p);
 assert.doesNotMatch(wrapper,/health_connect/u);
 assert.match(s,/p_provider='health_connect' AND p_purpose<>'coaching-health-connect-activity-detail-v1'/u);
 assert.match(s,/p_provider='apple_health' AND v_auth->'scopes' IS DISTINCT FROM/u);
 assert.ok(s.indexOf('FOR SHARE')<s.indexOf('pg_try_advisory_xact_lock'));
});
test('V56 recipients retain recorded decisions and expose no observation values',()=>{
 const s=fn('m26_v56_coach_recipient_projection_core');
 assert.match(fn('m26_v56_apple_coach_recipient_projection'),/m26_v56_coach_recipient_projection_core\('apple_health',p_purpose/u);
 assert.match(s,/m26_v49_project_recipients\(v_owner,v_client,v_context,v_auth,v_enabled,v_day,p_provider,p_purpose\)/u);
 const core=v49.slice(v49.indexOf('CREATE FUNCTION private.m26_v49_project_recipients('),v49.indexOf('REVOKE ALL ON FUNCTION private.m26_v49_project_recipients('));
 for(const p of [/g\.provider=p_provider AND g\.purpose=p_purpose/u,/FULL JOIN decisions/u,/g\.source_grant_id=\(v_auth->>'grantId'\)::uuid/u,/g\.source_cursor=\(v_auth->>'revocationCursor'\)::bigint/u,/LIMIT 21/u])assert.match(core,p);
 assert.match(s,/'provider',p_provider/u);
 assert.doesNotMatch(s+core,/exercise_evidence|distance_meters|heart_rate/u);
});
test('V56 professional read is role/assurance/assignment/provider scoped and minimized',()=>{
 const s=fn('m26_v56_coach_access_core')+fn('m26_v56_apple_coach_exercise_days');
 assert.match(fn('m26_v56_apple_coach_access'),/m26_v56_coach_access_core\('apple_health',p_client,p_purpose/u);
 for(const p of [/iberfit_require_privileged_assurance_v65d/u,/private\.m26_v49_live_session/u,/roles'\)\?'admin'/u,/g\.provider=p_provider/u,/g\.purpose=p_purpose/u,/g\.source_grant_id=\(v_auth->>'grantId'\)::uuid/u,/g\.source_cursor=\(v_auth->>'revocationCursor'\)::bigint/u,/b\.revision=g\.assignment_revision/u,/m26_v49_project_exercise_days\(v_g,v_day\)/u])assert.match(s,p);
 const core=v49.slice(v49.indexOf('CREATE FUNCTION private.m26_v49_project_exercise_days('),v49.indexOf('REVOKE ALL ON FUNCTION private.m26_v49_project_exercise_days('));
 for(const p of [/w\.provider=v_g\.provider/u,/w\.owner_user_id=v_g\.owner_user_id AND w\.client_id=v_g\.client_id/u,/w\.grant_id=v_g\.source_grant_id AND w\.revocation_cursor=v_g\.source_cursor/u,/SELECT DISTINCT \(w\.observed_started_at AT TIME ZONE/u,/w\.observed_ended_at<=pg_catalog\.now\(\)/u])assert.match(core,p);
 assert.doesNotMatch(s+core,/source_record_key|source_app_key|distance_meters|heart_rate|active_seconds/u);
 assert.doesNotMatch(sql,/CREATE TABLE|GRANT SELECT ON TABLE|SET apple_exercise_enabled\s*=\s*true/u);
 assert.doesNotMatch(rollback,/DELETE FROM|DROP TABLE|TRUNCATE|v49_/u);
});

test('shared cores are private, provider-purpose scoped and reached only through fixed wrappers',()=>{
 const android=readFileSync(new URL('../supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.sql',import.meta.url),'utf8');
 for(const kind of ['decision','recipient_projection','access']){
  const core=fn('m26_v56_coach_'+kind+'_core');
  assert.match(core,/SECURITY INVOKER SET search_path TO ''/u);
  assert.match(core,/p_provider IS NULL OR p_provider NOT IN \('apple_health','health_connect'\)/u);
  assert.match(core,/p_provider='apple_health' AND p_purpose NOT IN/u);
  assert.match(core,/p_provider='health_connect' AND p_purpose<>'coaching-health-connect-activity-detail-v1'/u);
  assert.match(core,/m26_v53_apple_exercise_source_state/u);
  assert.match(core,/m26_v60_android_exercise_source_state/u);
  assert.match(sql,new RegExp('REVOKE ALL ON FUNCTION private\\.m26_v56_coach_'+kind+'_core\\([^)]*\\) FROM PUBLIC,anon,authenticated,service_role'));
  assert.doesNotMatch(sql,new RegExp('GRANT EXECUTE ON FUNCTION private\\.m26_v56_coach_'+kind+'_core\\('));
  assert.match(android,new RegExp("SELECT private\\.m26_v56_coach_"+kind+"_core\\('health_connect',"));
 }
 assert.match(fn('m26_v56_coach_access_core'),/s\.provider=p_provider/u);
 assert.match(fn('m26_v56_coach_access_core'),/p_provider='apple_health' AND s\.scopes=ARRAY\['exerciseSessions'\]/u);
 assert.match(fn('m26_v56_coach_access_core'),/p_provider='health_connect' AND 'exerciseSessions'=ANY\(s\.scopes\)/u);
});
