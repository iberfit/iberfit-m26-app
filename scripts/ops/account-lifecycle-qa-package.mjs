// Assemble exactly the reviewed candidate files for a rollback-only hosted QA test.
// Does not connect to any database, read credentials or activate anything.
import {readFileSync} from 'node:fs';
const args=process.argv.slice(2);
const candidate=args.length===3&&['--invitation-guard','--activation-rollback'].includes(args[2]);
const rollback=args[2]==='--activation-rollback';
if((args.length!==2&&!candidate)||args[0]!=='--project-ref'||args[1]!=='gjztkdwfmunnzhtvxrsu') throw Error('ACCOUNT_LIFECYCLE_QA_PROJECT_REQUIRED');
const paths=[
 'supabase/migrations/20261224040000_account_decommission_service_lifecycle_v1.sql',
 'supabase/migrations/20261225150000_reconcile_confirmed_account_decommission_v1.sql',
 'supabase/migrations/20261225190000_account_reconciliation_concurrency_guard_v2.sql',
 'supabase/migrations/20261225235959_account_decommission_exact_capture_v3.sql',
 ...(candidate?['supabase/migrations/20261226033746_account_invitation_decommission_guard_v4.sql','qa/sql/account_invitation_decommission_guard_acl.sql',rollback?'qa/sql/account_lifecycle_v4_preuse_rollback.sql':'qa/sql/account_invitation_decommission_guard_transaction.sql']:['qa/sql/account_decommission_canonical_transaction.sql'])
];
const guard=readFileSync(new URL('../../qa/sql/account_lifecycle_source_guard.sql',import.meta.url),'utf8');
const inside=paths.map(path=>{
 const source=readFileSync(new URL('../../'+path,import.meta.url),'utf8');
 const starts=[...source.matchAll(/^begin;\s*$/gmi)];
 const ends=[...source.matchAll(/^(commit|rollback);\s*$/gmi)];
 if(starts.length!==1||ends.length!==1||starts[0].index>ends[0].index)throw Error('ACCOUNT_LIFECYCLE_TRANSACTION_BOUNDARY:'+path);
 return source.replace(/^begin;\s*$/mi,'').replace(/^(commit|rollback);\s*$/mi,'');
});
process.stdout.write('begin;\nset local lock_timeout=\'5s\'; set local statement_timeout=\'30s\';\n'+guard+'\n'+inside.join('\n')+'\nrollback;\n');
