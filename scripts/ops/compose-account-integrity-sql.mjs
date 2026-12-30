import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../',import.meta.url));
const files = {
  "qa/sql/account_decommission_assignment_v5_transaction.sql": "b284b597757b739a85d5ce2d356bb70f3da182940a85349b4540a6c4a85e71d7",
  "qa/sql/account_decommission_negative_v5_transaction.sql": "9a23020757ebe3a69b2f36b0172b0df217747a23169e290ce0e1dd482a1accf7"
,
  "qa/sql/account_decommission_historical_transaction.sql": "dbfa6394007eebd175707bad6575c5efaf23d7893351aacd5d485152bc3feec3",
  "qa/sql/account_decommission_historical_v6_transaction.sql": "8fdeb9c5d20b41168181e324dabbbf67354cb3580a5c40862e578786e0a35a61",
  "qa/sql/account_decommission_protected_transaction.sql": "7a3570f19c701d7ee13248bdb231cf3d52e3baddb9a02339edff36f99d805e9f"
};
const V5 = 'supabase/migrations/20261229223335_account_decommission_assignment_integrity_v5.sql';
const V6 = 'qa/sql/account_decommission_historical_v6_candidate.sql';
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

function pinned(file, expected) {
  const bytes = fs.readFileSync(path.join(root,file));
  assert.equal(sha256(bytes),expected,`SQL source drift: ${file}`);
  return bytes.toString('utf8');
}

function replaceOnce(sql, before, after) {
  assert.equal(sql.split(before).length,2,'Unexpected SQL transformation anchor');
  return sql.replace(before,()=>after);
}

function between(sql, first, last) {
  assert.equal(sql.split(first).length,2,'Ambiguous SQL start anchor');
  const start = sql.indexOf(first);
  const stop = sql.indexOf(last,start+first.length);
  assert.ok(stop > start,'Missing SQL end anchor');
  return sql.slice(start,stop);
}

// The original earlier QA candidate predates the additional V5 result counters.
// Derive only its exact historical differences; never export it on its own.
function forwardCandidate(body) {
  let sql = body;
  sql = replaceOnce(sql,
    '  v_modern_closed integer:=0;\n  v_legacy_closed integer:=0;\n  v_rows integer:=0;\n','');
  sql = replaceOnce(sql,
    '    get diagnostics v_rows=row_count;\n    v_modern_closed:=v_modern_closed+v_rows;\n','');
  sql = replaceOnce(sql,
    '    update public.client_assignments\n    set active=false\n    where client_id=v_client and active;\n    get diagnostics v_rows=row_count;\n    v_legacy_closed:=v_legacy_closed+v_rows;',
    'update public.client_assignments set active=false where client_id=v_client and active;');
  sql = replaceOnce(sql,
    ",\n      'clientModernAssignmentsClosed',v_modern_closed,\n      'clientLegacyAssignmentsClosed',v_legacy_closed);",');');
  sql = '-- QA candidate only; execute within rollback-only certification transaction.\n'+sql+'\n';
  assert.equal(sha256(sql),'dbf0bc1f64b4bc707527bff49150ced069fca86b41c7086ed7b04bd6082c5226','Forward candidate drift');
  return sql.trimEnd();
}

// Preserve the original older rollback-only rehearsal, not V6's stronger
// locking/revalidation semantics. Both keep a single canonical scope guard.
function repairCandidate(v6) {
  const select = between(v6,' from public.clients c\n',' order by c.id,receipt.created_at desc,receipt.operation_id\n');
  const update = between(v6,
    " if exists(select 1 from public.client_access_v26 b where b.client_id=r.id and b.status is distinct from 'revocado')",
    ' if n>0 or m>0 then\n');
  const sql = [
    '-- Candidate only: rollback-only rehearsal, never a production activation.',
    'begin;',
    'do $$',
    'declare r record; n integer; m integer;',
    'begin',
    ' for r in',
    ' select distinct c.id, receipt.organization_id, receipt.actor_user_id',
    select.trimEnd(),
    ' loop',
    ' perform 1 from public.clients where id=r.id for update;',
    update.trimEnd(),
    " raise notice 'candidate current=% legacy=%',n,m;",
    ' end loop;',
    'end $$;',
    'rollback;',
    ''
  ].join('\n');
  assert.equal(sha256(sql),'e105db56729f95198ef22813aaab8514e52e973b09235f45206bf15671674c6e','Repair candidate drift');
  return doFragment(sql);
}

function doFragment(sql) {
  return between(sql,'do $$','rollback;').trimEnd();
}

const file = process.argv[2];
assert.ok(Object.hasOwn(files,file),'Unsupported SQL contract');
const source = pinned(V5,'bc4a5e6feab294ecead1fe0e61bb4f13d1ae200c916265253d33a323e720a050');
const functionEnd = '$function$;';
const body = between(source,
  'create or replace function public.iberfit_admin_decommission_user_v1(',
  functionEnd)+functionEnd;
let sql = fs.readFileSync(path.join(root,file+'.in'),'utf8');
const v5Directive = '-- @iberfit-include-v5-function';
if (sql.includes(v5Directive)) sql = replaceOnce(sql,v5Directive,body);

const readV6 = () => pinned(V6,'46b5cc7ceed632469b8585517fa5eb1275a4a2189e58eac4ad23967029ff4ea3');
const includes = {
  '-- @iberfit-include-assignment-repair-candidate': () => repairCandidate(readV6()),
  '-- @iberfit-include-historical-v6-candidate': () => doFragment(readV6()),
  '-- @iberfit-include-assignment-forward-candidate': () => forwardCandidate(body)
};
for (const [directive, compose] of Object.entries(includes)) {
  if (!sql.includes(directive)) continue;
  const fragment = compose();
  sql = sql.replaceAll(directive,()=>fragment);
}
assert.ok(!sql.includes('@iberfit-include'),'Unresolved SQL directive');
assert.equal(sha256(sql),files[file],'SQL contract changed');
process.stdout.write(sql);
