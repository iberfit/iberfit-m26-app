import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {renderExecutionVisibilitySql} from '../scripts/ops/cp33/render_execution_visibility_sql.mjs';
import {renderExecutionVisibilityProbe} from '../scripts/ops/cp33/render_execution_visibility_probe.mjs';
const patch=JSON.parse(readFileSync(new URL('../scripts/ops/cp33/execution_visibility_patch.json',import.meta.url),'utf8'));

test('CP33 only rewrites repeated execution and source JSON field reads; every predicate survives',()=>{
 const columns=side=>[...new Set([...patch.old.matchAll(new RegExp('\\b'+side+".body->>'([^']+)'",'g'))].map(m=>m[1]))].map(k=>`"${k}" text`).join(',');
 const e=columns('e'),s=columns('source_session');
 const expected='EXISTS (SELECT 1 FROM jsonb_to_record(CASE WHEN jsonb_typeof(e.body)=\'object\' THEN e.body ELSE \'{}\'::jsonb END) AS eb('+e+') WHERE '+
 patch.old.replace(/\be\.body->>'([^']+)'/g,(_,k)=>`eb."${k}"`).replace(/\bsource_session\.body->>'([^']+)'/g,(_,k)=>`sb."${k}"`)
 .replace('SELECT 1 FROM public.domain_entities_v26 source_session',"SELECT 1 FROM public.domain_entities_v26 source_session CROSS JOIN LATERAL jsonb_to_record(CASE WHEN jsonb_typeof(source_session.body)='object' THEN source_session.body ELSE '{}'::jsonb END) AS sb("+s+")")+')';
 assert.equal(patch.next,expected);
 assert.ok(patch.old.includes('v_keep_completed_executions'));
 assert.ok(patch.next.includes('source_session.client_id=e.client_id'));
 assert.ok(patch.next.includes('source_session.entity_type=\'session\''));
 assert.ok(patch.outerNew.includes(patch.h1)&&patch.outerNew.includes(patch.after));
});

test('CP33 default is rollback-only rehearsal; both deliberate directions guard source, metadata and full equality',()=>{
 const trial=renderExecutionVisibilitySql(),apply=renderExecutionVisibilitySql('apply'),rollback=renderExecutionVisibilitySql('rollback');
 assert.match(trial,/ROLLBACK;\s*$/);
 assert.match(apply,/COMMIT;\s*$/);
 assert.match(rollback,/COMMIT;\s*$/);
 assert.throws(()=>renderExecutionVisibilitySql('production'),/CP33_MODE_INVALID/);
 for(const sql of [trial,apply,rollback]){
  assert.match(sql,/IS DISTINCT FROM 'QA'/);
  assert.match(sql,/CP33_SOURCE_DRIFT/);
  assert.match(sql,/CP33_CANDIDATE_HASH_MISMATCH/);
  assert.match(sql,/CP33_POST_DDL_HASH_DRIFT/);
  assert.match(sql,/CP33_ANCHOR_NOT_UNIQUE/);
  assert.match(sql,/to_jsonb\(p\)-'prosrc'/);
  assert.match(sql,/CP33_INNER_METADATA_DRIFT/);
  assert.match(sql,/CP33_OUTER_METADATA_DRIFT/);
  assert.match(sql,/actual IS DISTINCT FROM snapshots\[idx\]/);
  assert.match(sql,/CP33_FULL_BOOTSTRAP_PARITY_FAILED/);
  assert.match(sql,/qa\.rc74\.client-a@iberfit\.cl/);
  assert.match(sql,/qa\.rc74\.client-b@iberfit\.cl/);
  assert.doesNotMatch(sql,/\b(?:GRANT|REVOKE|TRUNCATE|DROP TABLE|DELETE FROM|UPDATE public\.)\b/i);
  assert.doesNotMatch(sql,/pjhmrhejsoofmouedavw|SUPABASE_SERVICE_ROLE_KEY|SET LOCAL statement_timeout/);
 }
 assert.match(apply,new RegExp("md5\\(idef\\) IS DISTINCT FROM '"+patch.h1+"'"));
 assert.match(rollback,new RegExp("md5\\(idef\\) IS DISTINCT FROM '"+patch.after+"'"));
});

test('CP33 regression probe is synthetic-only and reproducible',()=>{
 const sql=renderExecutionVisibilityProbe();
 assert.doesNotMatch(sql,/public\.domain_entities_v26|auth\.users|INSERT INTO|UPDATE public\./);
 assert.match(sql,/fake_sessions/);
 assert.match(sql,/old is distinct from candidate/);
 assert.match(sql,/old is distinct from expected/);
 assert.match(sql,/foreign source/);
 assert.match(sql,/source scalar/);
 assert.equal(createHash('sha256').update(sql+'\n').digest('hex'), 'd8496af965b75fce4c46d1905b9de1833372b45eb2692124454d14c758a655db');
});

test('CP33 ledger migration is exactly the guarded apply block; rehearsal never commits changes',()=>{
 const apply=renderExecutionVisibilitySql('apply');
 const migration=readFileSync(new URL('../supabase/qa-migrations/20270102165257_foundation_cp33_execution_visibility_qa.sql',import.meta.url),'utf8');
 assert.equal(migration.trim(),apply.slice(apply.indexOf('DO $cp33$'),apply.lastIndexOf('$cp33$;')+7));
 const trial=renderExecutionVisibilitySql();
 assert.match(trial,/RAISE EXCEPTION USING ERRCODE='P0033'/);
 assert.match(trial,/EXCEPTION WHEN SQLSTATE 'P0033'/);
 assert.match(trial,/CP33_REHEARSAL_ROLLBACK_DRIFT/);
 assert.doesNotMatch(migration,/CP33_CONTROLLED_REHEARSAL_ROLLBACK/);
});
