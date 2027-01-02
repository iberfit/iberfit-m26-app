import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateInventory,assessExposure,compareInventory,validateBaseline,compareEnvironment} from '../scripts/ops/foundation_rpc_authority_inventory.mjs';

const sql=readFileSync(new URL('../scripts/ops/foundation_rpc_authority_inventory.sql',import.meta.url));
const baseline=JSON.parse(readFileSync(new URL('../scripts/ops/foundation_rpc_authority_baseline.json',import.meta.url),'utf8'));
const prod=baseline.environments.production,qa=baseline.environments.qa;
const copy=()=>structuredClone(prod);
const nonAnon=v=>v.functions.find(r=>!r.anon);
test('live observations are complete, query-bound and separate for both environments',()=>{
  assert.equal(validateBaseline(baseline,sql),baseline);
  for(const [env,snapshot] of Object.entries(baseline.environments)){
    assert.equal(compareEnvironment(baseline,sql,env,snapshot).ok,true);
    assert.equal(validateInventory(snapshot).size,snapshot.count);
    assert.equal(snapshot.functions.filter(r=>r.anon).length,3);
    assert.deepEqual(assessExposure(snapshot),[]);
  }
  assert.equal(compareEnvironment(baseline,sql,'production',qa).ok,false);
});
test('row order and object property order are not authority changes',()=>{
  const row=copy();row.functions.reverse();
  row.functions=row.functions.map(r=>Object.fromEntries(Object.entries(r).reverse()));
  assert.equal(compareInventory(prod,row).ok,true);
});
test('replacement with identical cardinality, overloads and removed functions are detected',()=>{
  const row=copy();
  row.functions[0].args='p_test uuid';
  const r=compareInventory(prod,row);
  assert.equal(r.ok,false);
  assert.deepEqual(r.changes.map(x=>x.kind).sort(),['added','removed']);
});
test('definition changes without ACL changes require review',()=>{
  const row=copy();row.functions[0].definition_sha256='a'.repeat(64);
  const r=compareInventory(prod,row);
  assert.equal(r.ok,false);
  assert.deepEqual(r.changes[0].fields,['definition_sha256']);
  assert.deepEqual(r.exposure,[]);
});
test('new PUBLIC execute or anonymous execution must fail independently of baseline equality',()=>{
  const row=copy();nonAnon(row).public_execute=true;nonAnon(row).anon=true;
  const r=compareInventory(row,row);
  assert.equal(r.ok,false);
  assert.deepEqual(r.exposure.map(x=>x.code).sort(),['PUBLIC_EXECUTE','UNREVIEWED_ANON_EXECUTE']);
});
test('nonempty or absent search_path is flagged even if definition digest is unchanged',()=>{
  for(const path of [null,'search_path=public','search_path=public, pg_temp']){
    const row=copy();row.functions[0].search_path=path;
    assert.equal(compareInventory(prod,row).ok,false);
    assert.equal(assessExposure(row)[0].code,'SEARCH_PATH_NOT_EMPTY');
  }
});
test('role grants, owner bypass, service execution, volatility and schema grants are compared',()=>{
  const row=copy();const r=row.functions[0];
  for(const key of ['anon','authenticated','service_role','owner_bypasses_rls'])r[key]=!r[key];
  r.owner='other_owner';r.volatility=r.volatility==='v'?'s':'v';
  row.schema_usage.authenticated=!row.schema_usage.authenticated;
  const change=compareInventory(prod,row);
  assert.equal(change.ok,false);
  assert.deepEqual(new Set(change.changes[0].fields),new Set(['anon','authenticated','service_role','owner_bypasses_rls','owner','volatility']));
  assert.deepEqual(change.changes[1],{kind:'schema_usage',role:'authenticated'});
});
test('fail closed for truncated output, duplicate overload, empty inventory or malformed data',()=>{
  const truncated=copy();truncated.functions.pop();
  assert.throws(()=>validateInventory(truncated),/RPC_INVENTORY_INCOMPLETE/);
  const duplicate=copy();duplicate.functions[1]=duplicate.functions[0];
  assert.throws(()=>validateInventory(duplicate),/RPC_DUPLICATE_SIGNATURE/);
  const empty=copy();empty.count=0;empty.functions=[];
  assert.throws(()=>validateInventory(empty),/RPC_INVENTORY_INCOMPLETE/);
  const corrupt=copy();corrupt.functions[0].anon='false';
  assert.throws(()=>validateInventory(corrupt),/RPC_AUTHORITY_INVALID/);
  const extra=copy();extra.functions[0].body='private source';
  assert.throws(()=>validateInventory(extra),/RPC_ROW_SCHEMA/);
  const hash=copy();hash.functions[0].definition_sha256='not-a-digest';
  assert.throws(()=>validateInventory(hash),/RPC_DIGEST_INVALID/);
});
test('SQL changes invalidate baseline; incomplete collection and wrong environment cannot pass',()=>{
  assert.throws(()=>validateBaseline(baseline,Buffer.concat([sql,Buffer.from('-- modified')])),/RPC_BASELINE_INVALID/);
  assert.throws(()=>compareEnvironment(baseline,sql,'prod',prod),/RPC_ENVIRONMENT_INVALID/);
  const bad=structuredClone(baseline);delete bad.environments.qa;
  assert.throws(()=>validateBaseline(bad,sql),/RPC_BASELINE_INVALID/);
});
test('SQL records effective EXECUTE, default PUBLIC grant, definer owner and hash without returning bodies',()=>{
  const source=sql.toString();
  assert.match(source,/has_function_privilege\('authenticated',p\.oid,'EXECUTE'\)/u);
  assert.match(source,/aclexplode\(coalesce\(p\.proacl,acldefault\('f',p\.proowner\)\)\)/u);
  assert.match(source,/sha256\(convert_to\(pg_get_functiondef\(p\.oid\),'UTF8'\)\)/u);
  assert.match(source,/n\.nspname='public' and p\.prosecdef and p\.prokind='f'/u);
  assert.doesNotMatch(source,/\b(?:insert into|update |delete from|alter |create |grant |revoke )/iu);
  assert.doesNotMatch(source,/\bp\.prosrc\b/u);
});

test('overload differences retain code-unit ordering independent of locale',()=>{
 const s=copy();
 for(const args of ['z uuid','A uuid','_ uuid','a uuid']){
  s.functions.push({...nonAnon(s),name:'fixture_order',args});s.count++;
 }
 assert.deepEqual(compareInventory(prod,s).changes.map(x=>x.signature),[
  'fixture_order(A uuid)','fixture_order(_ uuid)','fixture_order(a uuid)','fixture_order(z uuid)',
 ]);
});
