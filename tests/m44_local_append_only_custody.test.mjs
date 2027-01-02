import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {findPrivateCustodyFolder,verifySyntheticDriveCustody,requireExistingArtifact} from '../scripts/ops/m44_local_append_only_custody.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const owner=[{type:'user',role:'owner',emailAddress:'iberfit.cl@gmail.com'}];
const mime='application/vnd.google-apps.folder';
function fixture(){
 const folders=new Map();
 for(const [id,name,parent] of [['root','My Drive',null],['ib','IBERFIT','root'],['backup','09 - Copias de seguridad','ib'],['target','01 - Copia general cifrada IBERFIT','backup']]){
  folders.set(id,{id,name,mimeType:mime,shared:false,trashed:false,permissions:owner,...(parent?{parents:[parent]}:{})});
 }
 let entry,bytes,metadata,reads=0,lookups=0;
 const calls=[],state={wrongAccount:false,ambiguous:false,corrupt:false,drift:false,badUpload:false,lowCapacity:false,missingQuota:false};
 const json=x=>({ok:true,json:async()=>structuredClone(x)});
 const fetchImpl=async(raw,opt={})=>{
  const u=new URL(raw),method=opt.method||'GET';calls.push({method,path:u.pathname});
  assert.equal(opt.headers.Authorization,'Bearer fixture');
  if(u.pathname==='/drive/v3/about')return json({user:{emailAddress:state.wrongAccount?'wrong@example.invalid':'iberfit.cl@gmail.com'},storageQuota:state.missingQuota?{}:{limit:state.lowCapacity?'1':'100000000',usage:'0'}});
  if(u.pathname==='/drive/v3/files'){
   lookups++;state.onFolderLookup?.(lookups,folders);
   const target=folders.get(state.replacementTarget||'target');
   return json({incompleteSearch:false,files:state.ambiguous?[target,target]:[target]});
  }
  if(u.pathname==='/upload/drive/v3/files'&&method==='POST'){
   metadata=JSON.parse(opt.body);
   return {ok:true,headers:{get:()=>state.badUpload?'https://wrong.example.invalid/upload/drive/v3/files':'https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture'}};
  }
  if(u.pathname==='/upload/drive/v3/files'&&method==='PUT'){
   bytes=Buffer.from(opt.body);
   entry={...metadata,id:'probe',shared:false,trashed:false,permissions:owner,size:String(bytes.length),sha256Checksum:digest(bytes),version:'1',headRevisionId:'immutable-revision-1'};
   return json({id:'probe'});
  }
  if(u.pathname==='/drive/v3/files/probe'&&u.searchParams.get('alt')==='media'){
   reads++;
   if(state.drift)entry.version=(BigInt(entry.version)+1n).toString();
   state.onRead?.(reads,entry,folders);
   return {ok:true,body:(async function*(){yield state.corrupt?Buffer.alloc(bytes.length):bytes;})()};
  }
  if(u.pathname==='/drive/v3/files/probe')return json(entry);
  const folder=folders.get(u.pathname.split('/').at(-1));
  if(folder)return json(folder);
  throw Error('unexpected request');
 };
 return {folders,calls,state,fetchImpl,entry:()=>entry};
}
test('real Drive-shaped fixture: privately scoped synthetic encrypt/upload/readback/decrypt, with no mutations beyond new object',async()=>{
 const f=fixture();
 const r=await verifySyntheticDriveCustody({token:'fixture',fetchImpl:f.fetchImpl});
 assert.deepEqual(r,{folderId:'target',syntheticReadbackVerified:true,syntheticDecryptionVerified:true,wrongKeyRejected:true,tamperingRejected:true,stableReplayVerified:true});
 assert.equal(f.calls.filter(x=>x.method==='GET'&&x.path==='/drive/v3/files/probe').length,6);
 assert.equal(f.entry().appProperties.policy,'iberfit-m44-synthetic-probe-v1');
 assert.match(f.entry().name,/^IBERFIT-SYNTHETIC-CUSTODY-PROBE-/);
 assert.deepEqual(f.calls.filter(x=>x.method!=='GET').map(x=>x.method),['POST','PUT']);
});
test('wrong account, duplicate folder, shared ancestor, or wrong ancestry prevent all writes',async()=>{
 for(const kind of ['wrongAccount','ambiguous','shared','wrongParent']){
  const f=fixture();
  if(kind==='shared')f.folders.get('ib').shared=true;
  else if(kind==='wrongParent')f.folders.get('backup').parents=['root'];
  else f.state[kind]=true;
  await assert.rejects(verifySyntheticDriveCustody({token:'fixture',fetchImpl:f.fetchImpl}),/CP21_DRIVE_/);
  assert.ok(f.calls.every(x=>x.method==='GET'));
 }
});
test('corrupt Drive bytes, revision drift, and untrusted upload URL reject proof',async()=>{
 for(const [kind,regex] of [['corrupt',/PROBE_DIGEST/],['drift',/PROBE_VERSION_UNSTABLE/],['badUpload',/PROBE_UPLOAD_LOCATION/]]){
  const f=fixture();f.state[kind]=true;
  await assert.rejects(verifySyntheticDriveCustody({token:'fixture',fetchImpl:f.fetchImpl}),regex);
  assert.ok(f.calls.every(x=>!['DELETE','PATCH'].includes(x.method)));
 }
});
const now=Date.parse('2027-01-01T13:00:00Z'),source='e58ac5f460edfcb0256afbc73489c8f9e04b1d95',repo=1306074388;
const r={id:123,repository:{id:repo,full_name:'iberfit/iberfit-m26-app'},head_repository:{id:repo},path:'.github/workflows/m44-encrypted-disaster-recovery.yml',head_branch:'canary/rc74-4',head_sha:source,event:'workflow_dispatch',status:'completed',conclusion:'failure',run_attempt:2};
const a={id:456,name:'iberfit-prod-ciphertext-123',expired:false,size_in_bytes:1234,digest:'sha256:'+'a'.repeat(64),created_at:'2027-01-01T12:50:00Z',workflow_run:{id:123,repository_id:repo,head_repository_id:repo,head_branch:'canary/rc74-4',head_sha:source}};
const j={name:'m44-prod-db-storage-encrypted-backup-and-restore',run_id:123,run_attempt:2,head_sha:source,status:'completed',steps:[
 {name:'Reopen ciphertext and verify restored Storage bytes in isolated workspace',status:'completed',conclusion:'success'},
 {name:'Publish verified encrypted archive for immediate private-drive transfer',status:'completed',conclusion:'success',started_at:'2027-01-01T12:49:00Z',completed_at:'2027-01-01T12:51:00Z'}
]};
test('existing genuine ciphertext is eligible for append-only despite later workflow failure; never claims backend certification',()=>{
 assert.deepEqual(requireExistingArtifact(r,a,[j],now),{expectedHash:'a'.repeat(64),runId:'123',sourceSha:source,backupUtc:a.created_at});
});
test('rejects mismatched ref, artifact, workflow, attempts, failed restore/publish, expiry, stale or replayed artifact',()=>{
 for(const changes of [{head_sha:'b'.repeat(40)},{event:'pull_request'},{status:'in_progress'},{path:'other'}])assert.throws(()=>requireExistingArtifact({...r,...changes},a,[j],now),/RUN_IDENTITY/);
 for(const changes of [{expired:true},{digest:'abc'},{created_at:'2026-12-31T12:00:00Z'},{name:'other'},{size_in_bytes:0},{workflow_run:{...a.workflow_run,head_repository_id:99}}])assert.throws(()=>requireExistingArtifact(r,{...a,...changes},[j],now),/ARTIFACT_IDENTITY/);
 assert.throws(()=>requireExistingArtifact(r,a,[{...j,run_attempt:1}],now),/JOB_IDENTITY/);
 assert.throws(()=>requireExistingArtifact(r,a,[j,j],now),/JOB_IDENTITY/);
 for(const i of [0,1]){const bad=structuredClone(j);bad.steps[i].conclusion='failure';assert.throws(()=>requireExistingArtifact(r,a,[bad],now),/REQUIRED_STEP/);}
 assert.throws(()=>requireExistingArtifact(r,{...a,created_at:'2027-01-01T12:30:00Z'},[j],now),/ATTEMPT_TIME/);
});

test('probe validates protected folder secret and capacity before any upload',async()=>{
 for(const [state,expectedFolderId,pattern] of [['lowCapacity','target',/QUOTA_INSUFFICIENT/],['missingQuota','target',/QUOTA_UNVERIFIED/],['none','unrelated',/DRIVE_FOLDER_SECRET_MISMATCH/]]){
  const f=fixture();f.state[state]=true;
  await assert.rejects(verifySyntheticDriveCustody({token:'fixture',expectedFolderId,fetchImpl:f.fetchImpl}),pattern);
  assert.ok(f.calls.every(x=>x.method==='GET'));
 }
});

test('one transient invisible server version change settles; same object and revision are read until two stable observations',async()=>{
 const f=fixture();
 f.state.onRead=(n,entry)=>{if(n===1)entry.version='2';};
 assert.equal((await verifySyntheticDriveCustody({token:'fixture',fetchImpl:f.fetchImpl})).stableReplayVerified,true);
 assert.equal(f.calls.filter(x=>x.method==='GET'&&x.path==='/drive/v3/files/probe').length,9);
 assert.deepEqual(f.calls.filter(x=>x.method!=='GET').map(x=>x.method),['POST','PUT']);
});
test('a version change between stable reads resets the stable pair without re-upload',async()=>{
 const f=fixture();
 let gets=0;
 const fetchImpl=async(raw,opt={})=>{
  const u=new URL(raw);
  if(u.pathname==='/drive/v3/files/probe'&&!u.searchParams.has('alt')&&++gets===3)f.entry().version='2';
  return f.fetchImpl(raw,opt);
 };
 assert.equal((await verifySyntheticDriveCustody({token:'fixture',fetchImpl})).stableReplayVerified,true);
 assert.deepEqual(f.calls.filter(x=>x.method!=='GET').map(x=>x.method),['POST','PUT']);
});
test('content revision changes, version regression, and permission changes are not retried even with unchanged bytes',async()=>{
 for(const [mutate,code] of [
  [e=>{e.headRevisionId='replacement-revision';e.version='2';},/PROBE_CONTENT_REVISION_DRIFT/],
  [e=>{e.version='0';},/PROBE_VERSION_REGRESSION/],
  [e=>{e.shared=true;e.version='2';},/PROBE_METADATA/],
  [e=>{delete e.headRevisionId;},/PROBE_REVISION_UNAVAILABLE/]
 ]){
  const f=fixture();f.state.onRead=(n,e)=>mutate(e);
  await assert.rejects(verifySyntheticDriveCustody({token:'fixture',fetchImpl:f.fetchImpl}),code);
  assert.equal(f.calls.filter(x=>x.method==='GET'&&x.path==='/drive/v3/files/probe').length,3);
  assert.deepEqual(f.calls.filter(x=>x.method!=='GET').map(x=>x.method),['POST','PUT']);
 }
});
test('same-named replacement ancestor is rejected before upload and after readback with distinct diagnostics',async()=>{
 for(const [at,code,writes] of [[2,/PROBE_FOLDER_BEFORE_UPLOAD_DRIFT/,['POST']],[4,/PROBE_FOLDER_AFTER_READBACK_DRIFT/,['POST','PUT']]]){
  const f=fixture();
  f.state.onFolderLookup=(n,folders)=>{
   if(n!==at)return;
   folders.set('newbackup',{...folders.get('backup'),id:'newbackup'});
   folders.get('target').parents=['newbackup'];
  };
  await assert.rejects(verifySyntheticDriveCustody({token:'fixture',fetchImpl:f.fetchImpl}),code);
  assert.deepEqual(f.calls.filter(x=>x.method!=='GET').map(x=>x.method),writes);
 }
});
test('persistent metadata version changes exhaust a bounded read-only budget, never re-upload or delete',async()=>{
 const f=fixture();f.state.drift=true;
 await assert.rejects(verifySyntheticDriveCustody({token:'fixture',fetchImpl:f.fetchImpl}),/PROBE_VERSION_UNSTABLE/);
 assert.equal(f.calls.filter(x=>x.method==='GET'&&x.path==='/drive/v3/files/probe').length,15);
 assert.deepEqual(f.calls.filter(x=>x.method!=='GET').map(x=>x.method),['POST','PUT']);
});
