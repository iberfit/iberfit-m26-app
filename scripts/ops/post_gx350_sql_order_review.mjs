// Non-executing order review. No SQL is emitted, combined or run here.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {loadInventory,verifyInventory} from './verify_post_gx350_cutover_inventory.mjs';
const m=loadInventory(); verifyInventory(m);
const o=JSON.parse(readFileSync(new URL('../../docs/ops/POST_GX350_SQL_ORDER_REVIEW.json',import.meta.url),'utf8'));
assert.equal(o.sourceSha,m.sourceSha);assert.equal(o.productionAuthorized,false);
assert.equal(o.combinedSqlExecutionCertified,false);assert.equal(o.orderStatus,'REVIEW_HYPOTHESIS_NOT_EXECUTED');
assert.deepEqual([...o.installOrder].sort((a,b)=>a<b?-1:a>b?1:0),m.sqlPairs.map(x=>x.install).sort((a,b)=>a<b?-1:a>b?1:0));
assert.deepEqual(o.emptyStageInverseOrder,[...o.installOrder].reverse().map(p=>p.replace(/\.sql$/,'.rollback.sql')));
const name=n=>'supabase/release-procedures/'+n+'.sql';
const preceding=(a,b)=>assert.ok(o.installOrder.indexOf(name(a))<o.installOrder.indexOf(name(b)),a+' must precede '+b);
for(const [a,b] of [["gx_connected360_document_closed_fence_v1","gx_connected360_document_finalize_closed_v1"],["gx_connected360_document_finalize_closed_v1","gx_connected360_document_pdf_boundary_v1"],["gx_reassessment_report_guard_v1","gx_reassessment_draft_creation_v1"],["gx_reassessment_report_guard_v1","gx_connected360_document_read_boundaries_v1"],["gx_connected360_report_observations_v1","gx_connected360_document_consent_v1"],["gx_connected360_document_consent_v1","gx_connected360_document_inbox_v1"],["gx_connected360_document_inbox_v1","gx_connected360_document_rpc_staged_v1"],["gx_connected360_document_consent_v1","gx_connected360_document_read_boundaries_v1"],["gx_connected360_document_read_boundaries_v1","gx_connected360_document_prepare_approval_v1"],["gx_connected360_document_prepare_approval_v1","gx_connected360_document_apply_transition_v1"],["gx_connected360_document_apply_transition_v1","gx_connected360_document_transition_rpc_staged_v1"],["gx_connected360_document_apply_transition_v1","gx_connected360_document_bus_boundary_v1"],["gx_connected360_document_bus_boundary_v1","gx_connected360_document_storage_boundary_v1"],["gx_connected360_document_storage_boundary_v1","gx_connected360_document_pdf_boundary_v1"],["gx_connected360_document_pdf_boundary_v1","gx_connected360_document_issuance_boundary_v1"],["gx_connected360_document_issuance_boundary_v1","gx_connected360_document_bootstrap_boundary_v1"]])preceding(a,b);
const envelopes=[];
for(const p of [...o.installOrder,...o.emptyStageInverseOrder]){
 const s=execFileSync('/usr/bin/git',['show',m.sourceSha+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
 const lines=s.split(/\r?\n/u).map(l=>l.trim());
 const begins=lines.filter(l=>l==='BEGIN;').length,commits=lines.filter(l=>l==='COMMIT;').length;
 assert.equal(begins,1,p+' BEGIN');assert.equal(commits,1,p+' COMMIT');
 assert.equal(lines.filter(l=>l&&!l.startsWith('--')).at(-1),'COMMIT;',p+' final boundary');
 envelopes.push(p);
}
console.log('POST_GX350_SQL_ORDER_STATIC_ONLY:'+JSON.stringify({pairs:o.installOrder.length,transactionEnvelopes:envelopes.length,combinedSqlExecutionCertified:false,productionAuthorized:false}));
