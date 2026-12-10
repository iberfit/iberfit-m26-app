import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildAuthorizationCatalog} from '../qa/ex77/ex84-authorization.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('EX84 exact catalog pins and RLS predicate differential are mandatory',()=>{
 const catalog=JSON.parse(read('qa/ex77/ex84-authorization-catalog.json'));
 const sha=s=>createHash('sha256').update(s).digest('hex');
 for(const env of ['qa','prod']){assert.equal(catalog[env].length,9);for(const f of catalog[env])assert.equal(sha(f.definition),f.sha256)}
 assert.equal(catalog.tables.length,10);assert.ok(catalog.tables.every(t=>t.rls&&t.acl.authenticated.slice(1).every(x=>!x)));
 assert.deepEqual(catalog.qa.filter((x,i)=>x.sha256!==catalog.prod[i].sha256).map(x=>x.schema+'.'+x.name).sort(),['private.iberfit_client_id','private.is_assigned_coach','public.iberfit_canary_enabled_v26']);
 for(const variant of ['qa','prod','prod-hardened']){
  const sql=buildAuthorizationCatalog(catalog,{variant,sha,assertSql:()=>'',definitionMatches:()=>''});
  assert.match(sql,/CREATE POLICY "session_executions_read"/);
  assert.match(sql,/REVOKE ALL ON public\."domain_entities_v26" FROM PUBLIC,anon,authenticated/);
 }
 const probe=read('qa/ex77/ex84-authorization-probe.sql');
 for(const marker of ['SET LOCAL ROLE authenticated','stale signed client claim differential','revoked coach signed claim differential','canary membership oracle differential','admin existing read access preserved','SET LOCAL ROLE anon'])assert.ok(probe.includes(marker),marker);
});

test('EX86 distinguishes user-editable claims from signed claims and tests live revocation',()=>{
 const probe=read('qa/ex77/ex84-authorization-probe.sql');
 for(const marker of ['user metadata cannot expand scope','user metadata cannot elevate role','live assignment revocation differential','live revocation canonical receipts'])assert.ok(probe.includes(marker),marker);
 assert.ok(read('qa/ex77/ex84-authorization.mjs').includes("has_function_privilege('authenticated'"));
});
