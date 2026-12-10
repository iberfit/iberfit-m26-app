import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {installWriterGateway} from '../qa/ex77/ex88-writer-authorization.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('EX88 pins exact gateways and effective privileges in the integrated writer test',()=>{
 const catalog=JSON.parse(read('qa/ex77/ex88-writer-gateway-catalog.json'));
 const sha=s=>createHash('sha256').update(s).digest('hex');
 const sql=installWriterGateway(catalog,{sha,assertSql:()=>'',definitionMatches:()=>''});
 assert.equal(catalog.acl.filter(x=>x.authenticated).length,2);
 assert.ok(catalog.acl.every(x=>!x.anon));
 assert.match(sql,/REVOKE ALL ON FUNCTION private\.iberfit_u31_occurrence_transition_v1\(jsonb\)/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.iberfit_occurrence_api_u60_v1\(text,jsonb\) TO authenticated/);
 const probe=read('qa/ex77/ex88-writer-authorization-probe.sql');
 for(const marker of ['EX88_STALE_CLIENT_WRITE_ACCEPTED','EX88_UNASSIGNED_COACH_ACCEPTED','EX88_REVOKED_RECEIPT_REPLAY_ACCEPTED','EX88_REVOKED_CLOSE_ACCEPTED','EX88 client can finish after coach revoked','EX88 private reader actual ownership','EX88_ANON_DATED_RPC'])assert.ok(probe.includes(marker),marker);
 assert.ok(read('qa/ex77/verify_preparation_isolated.mjs').includes('EX88_WRITER_AUTHORIZATION_PASS'));
});
