import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {observeDriveCustodyHealth,requireHealthContext} from '../scripts/ops/m44_drive_custody_health.mjs';
import {MAX_ARCHIVE_BYTES} from '../scripts/ops/m44_offsite_recovery_proof.mjs';
const now=Date.parse('2027-01-01T12:00:00Z');
const owner=[{type:'user',role:'owner',emailAddress:'iberfit.cl@gmail.com'}];
const base={shared:false,trashed:false,permissions:owner,version:'1'};
const archive=(runId='123',stamp='2027-01-01T11:00:00Z',pending=false)=>({
 ...base,id:'archive-'+runId,name:'iberfit-prod-ciphertext-'+runId+'.zip',mimeType:'application/zip',parents:['target'],size:'2048',sha256Checksum:'a'.repeat(64),
 appProperties:{policy:pending?'iberfit-m44-custody-pending-v2':'iberfit-m44-custody-v2',verified:'yes',sha256:'a'.repeat(64),runId,sourceSha:'b'.repeat(40),backupUtc:stamp,restoreCertified:pending?'no':'yes'}
});
const probe={...base,id:'probe',name:'IBERFIT-SYNTHETIC-CUSTODY-PROBE-fixture.bin',mimeType:'application/octet-stream',parents:['target'],appProperties:{policy:'iberfit-m44-synthetic-probe-v1'}};
function fixture(files=[archive(),probe]){
 const mimeType='application/vnd.google-apps.folder';
 const folders=new Map([['root','root',null],['ib','IBERFIT','root'],['backup','09 - Copias de seguridad','ib'],['target','01 - Copia general cifrada IBERFIT','backup']].map(([id,name,parent])=>[id,{...base,id,name,mimeType,...(parent?{parents:[parent]}:{})}]));
 const state={files:structuredClone(files),quota:{limit:'16000000000',usage:'7000000000'},folders,inventoryReads:0,calls:[],folderLookups:0};
 const json=x=>({ok:true,json:async()=>structuredClone(x)});
 const fetchImpl=async(raw,opt)=>{
  const u=new URL(raw);
  assert.equal(u.origin,'https://www.googleapis.com');assert.equal(opt.method,'GET');assert.equal(opt.redirect,'error');
  assert.equal(opt.headers.Authorization,'Bearer fixture-token');assert.ok(!u.searchParams.has('alt'));assert.equal(opt.body,undefined);
  state.calls.push(u.pathname);
  if(u.pathname==='/drive/v3/about')return json({user:{emailAddress:state.wrongOwner?'foreign@example.invalid':'iberfit.cl@gmail.com'},storageQuota:state.quota});
  if(u.pathname==='/drive/v3/files'){
   if(u.searchParams.get('q').startsWith('name =')){
    state.folderLookups++;state.onPath?.(state.folderLookups,folders);
    return json({incompleteSearch:false,files:[folders.get('target')]});
   }
   state.inventoryReads++;state.onInventory?.(state.inventoryReads,state);
   if(state.incomplete)return json({incompleteSearch:true,files:[]});
   if(state.cyclic)return json({incompleteSearch:false,files:[],nextPageToken:'repeat'});
   if(state.paginate){
    const page=u.searchParams.get('pageToken');
    return json(page?{incompleteSearch:false,files:state.files.slice(1)}:{incompleteSearch:false,files:state.files.slice(0,1),nextPageToken:'next'});
   }
   return json({incompleteSearch:false,files:state.files});
  }
  const folder=folders.get(u.pathname.split('/').at(-1));if(folder)return json(folder);
  throw Error('unexpected request: '+u.pathname);
 };
 const run=(override={})=>observeDriveCustodyHealth({token:'fixture-token',expectedFolderId:'target',nowMs:now,fetchImpl,...override});
 return {state,run};
}
test('healthy private metadata, stable pagination, capacity reserve and separate synthetic count; no authority or identifiers',async()=>{
 const f=fixture([archive(),probe,archive('124','2027-01-01T10:00:00Z',true)]);
 f.state.paginate=true;
 const r=await f.run();
 assert.equal(r.healthStatus,'OK');assert.equal(r.freshnessStatus,'FRESH');assert.equal(r.certifiedMetadataCount,1);
 assert.equal(r.pendingMetadataCount,1);assert.equal(r.syntheticProbeCount,1);assert.equal(r.latestCertifiedMetadataAgeSeconds,3600);
 assert.equal(r.reserveBytes,MAX_ARCHIVE_BYTES);assert.equal(r.capacityStatus,'SUFFICIENT');assert.equal(f.state.inventoryReads,4);
 for(const key of ['archiveBytesVerified','restoreVerified','platformRecoveryVerified','releaseAuthorized','rotationEnabled'])assert.equal(r[key],false);
 assert.doesNotMatch(JSON.stringify(r),/fixture-token|archive-123|iberfit.cl@gmail.com|target|[a-f0-9]{40}/);
});
test('empty or synthetic-only, pending-only, and stale certified metadata never report healthy',async()=>{
 for(const [files,status] of [[[],'MISSING'],[[probe],'MISSING'],[[archive('1','2027-01-01T11:00:00Z',true)],'PENDING_ONLY'],[[archive('1','2026-12-29T12:00:00Z')],'STALE']]){
  const r=await fixture(files).run();assert.equal(r.healthStatus,'ALERT');assert.equal(r.freshnessStatus,status);
 }
});
test('freshness boundary uses milliseconds, not rounded age; no invented future evidence',async()=>{
 const f=fixture([archive('1','2026-12-30T12:00:00.000Z')]);
 assert.equal((await f.run()).freshnessStatus,'FRESH');
 assert.equal((await f.run({nowMs:now+1})).freshnessStatus,'STALE');
 for(const stamp of ['2027-01-01T12:00:00.001Z','2026-02-30T12:00:00Z','2027-01-01','unknown']){
  await assert.rejects(fixture([archive('1',stamp)]).run(),/RECOVERY_METADATA_INVALID/);
 }
});
test('unknown quota and insufficient reserve are separately visible; exact reserve succeeds',async()=>{
 for(const [quota,status] of [[{},'UNKNOWN'],[{limit:'100',usage:'99'},'INSUFFICIENT'],[{limit:String(MAX_ARCHIVE_BYTES),usage:'0'},'SUFFICIENT']]){
  const f=fixture();f.state.quota=quota;
  const r=await f.run();assert.equal(r.capacityStatus,status);assert.equal(r.healthStatus,status==='SUFFICIENT'?'OK':'ALERT');
 }
});
test('bad privacy, checksum, stamp, filename, size and ambiguous archive identity fail closed',async()=>{
 for(const [change,expected] of [[{shared:true},/CHILD_PRIVACY/],[{permissions:[]},/CHILD_PRIVACY/],[{sha256Checksum:'b'.repeat(64)},/RECOVERY_METADATA_INVALID/],[{size:'999999999999'},/RECOVERY_METADATA_INVALID/],[{name:'wrong.zip'},/RECOVERY_METADATA_INVALID/],[{appProperties:{}},/UNCLASSIFIED_RECOVERY_ARCHIVE/]]){
  await assert.rejects(fixture([{...archive(),...change}]).run(),expected);
 }
 await assert.rejects(fixture([archive(),{...archive(),id:'duplicate'}]).run(),/RECOVERY_IDENTITY_AMBIGUOUS/);
});
test('owner, secret folder, shared ancestor and same-named replacement ancestor are rejected',async()=>{
 const a=fixture();a.state.wrongOwner=true;await assert.rejects(a.run(),/CP21_DRIVE_ACCOUNT/);
 await assert.rejects(fixture().run({expectedFolderId:'other'}),/FOLDER_MISMATCH/);
 const b=fixture();b.state.folders.get('ib').shared=true;await assert.rejects(b.run(),/CP21_DRIVE_FOLDER_PRIVATE/);
 const c=fixture();c.state.onPath=(n,folders)=>{if(n===2){folders.set('newbackup',{...folders.get('backup'),id:'newbackup'});folders.get('target').parents=['newbackup'];}};
 await assert.rejects(c.run(),/INVENTORY_DRIFT/);
});
test('incomplete pages, repeated tokens, duplicate file IDs, and inventory modification are rejected without retries',async()=>{
 const a=fixture();a.state.incomplete=true;await assert.rejects(a.run(),/INVENTORY_INCOMPLETE/);
 const b=fixture();b.state.cyclic=true;await assert.rejects(b.run(),/PAGINATION/);
 await assert.rejects(fixture([archive(),archive()]).run(),/INVENTORY_IDENTITY/);
 for(const mutate of [s=>s.files[0].version='2',s=>s.files[0].shared=true,s=>s.files.push(archive('333'))]){
  const f=fixture();f.state.onInventory=(n,s)=>{if(n===2)mutate(s);};
  await assert.rejects(f.run(),/INVENTORY_DRIFT/);
 }
});
test('protected health dispatch only, no excess credentials and exact workflow SHA',()=>{
 const env={GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',GITHUB_REPOSITORY:'iberfit/iberfit-m26-app',GITHUB_REPOSITORY_ID:'1306074388',GITHUB_REF:'refs/heads/canary/rc74-4',GITHUB_REF_PROTECTED:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_WORKFLOW_REF:'iberfit/iberfit-m26-app/.github/workflows/m44-encrypted-disaster-recovery.yml@refs/heads/canary/rc74-4',GITHUB_SHA:'a'.repeat(40),GITHUB_WORKFLOW_SHA:'a'.repeat(40),M44_HEALTH_CONFIRMATION:'VERIFY_PRIVATE_DRIVE_HEALTH_ONLY',IBERFIT_M44_DRIVE_CLIENT_ID:'fixture',IBERFIT_M44_DRIVE_CLIENT_SECRET:'fixture',IBERFIT_M44_DRIVE_REFRESH_TOKEN:'fixture',IBERFIT_M44_DRIVE_FOLDER_ID:'target'};
 assert.doesNotThrow(()=>requireHealthContext(env));
 for(const [k,v] of Object.entries({GITHUB_REPOSITORY_ID:'2',GITHUB_REF:'refs/heads/test',GITHUB_REF_PROTECTED:'false',GITHUB_EVENT_NAME:'pull_request',GITHUB_WORKFLOW_SHA:'b'.repeat(40),M44_HEALTH_CONFIRMATION:'BACKUP_ENCRYPT_AND_VERIFY_PROD'}))assert.throws(()=>requireHealthContext({...env,[k]:v}),/CONTEXT/);
 for(const name of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_BACKUP_PASSPHRASE','SUPABASE_ACCESS_TOKEN','GH_TOKEN','GITHUB_TOKEN'])assert.throws(()=>requireHealthContext({...env,[name]:'fixture'}),/EXCESS_CREDENTIAL/);
});
test('workflow only permits protected explicit health dispatch; no production or synthetic run on health request',()=>{
 const w=readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8').replace(/\r\n/g,'\n');
 const job=w.split('  protected-drive-health:')[1].split('  protected-drive-synthetic:')[0];
 assert.match(job,/github.event_name == 'workflow_dispatch' && inputs.confirmation == 'VERIFY_PRIVATE_DRIVE_HEALTH_ONLY'/);
 assert.match(job,/github.ref_protected/);assert.match(job,/persist-credentials: false/);
 assert.doesNotMatch(job,/IBERFIT_PROD_|SUPABASE|upload-artifact|actions: write/);
 assert.match(w,/name: m44-encrypted-archive-and-storage-contract\n\s+if: github.event_name != 'workflow_dispatch' \|\| inputs.confirmation != 'VERIFY_PRIVATE_DRIVE_HEALTH_ONLY'/);
 assert.match(w,/name: m44-private-drive-synthetic-only\n\s+if: .*inputs.confirmation == 'VERIFY_PRIVATE_DRIVE_SYNTHETIC_ONLY'/);
 assert.match(w,/name: m44-prod-db-storage-encrypted-backup-and-restore[\s\S]*?inputs.confirmation == 'BACKUP_ENCRYPT_AND_VERIFY_PROD'/);
 assert.match(w,/node --test[\s\S]*tests\/m44_drive_custody_health.test.mjs/);
});
