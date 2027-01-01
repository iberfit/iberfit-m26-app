import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {retentionPlan,reconcileDriveCustody} from '../scripts/ops/m44_drive_recovery_custody.mjs';
const folder='fixture_folder',now=Date.parse('2026-12-01T12:00:00Z');
const file=(id,d,date,extra={})=>({id,name:id+'.zip',mimeType:'application/zip',shared:false,trashed:false,parents:[folder],permissions:[{type:'user',role:'owner',emailAddress:'iberfit.cl@gmail.com'}],size:'100',sha256Checksum:d.repeat(64),appProperties:{policy:'iberfit-m44-custody-v2',restoreCertified:'yes',verified:'yes',sha256:d.repeat(64),runId:'123',sourceSha:'a'.repeat(40),backupUtc:date},...extra});
const current=file('current','a','2026-12-01T11:50:00Z'),prev=file('prev','b','2026-11-30T10:00:00Z'),monthly=file('monthly','c','2026-11-01T10:00:00Z'),old=file('old','d','2026-10-01T10:00:00Z'),dup=file('duplicate','a','2026-11-30T09:00:00Z');
const opts={folderId:folder,currentId:'current',currentDigest:'a'.repeat(64),nowMs:now};
test('retention keeps two newest distinct and one older monthly, trashes duplicates and old managed generations only',()=>{
 const foreign=file('foreign','e','2026-10-01T10:00:00Z',{appProperties:{}});
 const shared=file('shared','f','2026-11-20T10:00:00Z',{shared:true});
 const p=retentionPlan([old,prev,current,dup,monthly,foreign,shared],opts);
 assert.deepEqual(p.keep.map(x=>x.id),['current','prev','monthly']);
 assert.deepEqual(new Set(p.trash.map(x=>x.id)),new Set(['old','duplicate']));
 assert.deepEqual(p.unmanaged.map(x=>x.id),['foreign','shared']);
});
test('no verified replacement, stale replacement, duplicate id, or newer copy stops rotation',()=>{
 assert.throws(()=>retentionPlan([prev,old],opts),/CURRENT_NOT_VERIFIED/);
 assert.throws(()=>retentionPlan([current,prev],{...opts,nowMs:now+3*3600000}),/CURRENT_NOT_VERIFIED/);
 assert.throws(()=>retentionPlan([current,current],opts),/DUPLICATE_ID/);
 assert.throws(()=>retentionPlan([current,file('newer','b','2026-12-01T11:55:00Z')],opts),/NEWER_BACKUP_PRESENT/);
});
test('one recovery point may retain one copy and trash only identical digest',()=>{
 const p=retentionPlan([current,dup],opts);
 assert.deepEqual(p.keep.map(x=>x.id),['current']);assert.deepEqual(p.trash.map(x=>x.id),['duplicate']);
});
test('invalid source blocks all remote requests',async()=>{
 let calls=0;
 await assert.rejects(reconcileDriveCustody({zip:Buffer.from('synthetic'),expectedHash:'a'.repeat(64),fetchImpl:async()=>{calls++;throw Error('unexpected');}}),/SOURCE_INVALID/);
 assert.equal(calls,0);
});

test('custody uses fixed system binaries and isolated Python, with no PATH fallback',()=>{
 const source=readFileSync(new URL('../scripts/ops/m44_drive_recovery_custody.mjs',import.meta.url),'utf8');
 assert.match(source,/execFileSync\('\/usr\/bin\/gh',\['api'/);
 assert.match(source,/execFileSync\('\/usr\/bin\/python3',\['-I','scripts\/ops\/m44_offsite_archive_guard\.py'/);
 assert.doesNotMatch(source,/execFileSync\('(gh|python3)'/);
});

const digestOf=b=>createHash('sha256').update(b).digest('hex');
const payload=Buffer.from('synthetic encrypted archive bytes — no real data');
const expectedHash=digestOf(payload);
const runId='52907514982',sourceSha='a'.repeat(40),backupUtc='2026-12-01T11:50:00Z';
function custodyFixture({existing=true,restoreCertified=true}={}){
 const rootId='fixture_root';
 const owner=[{type:'user',role:'owner',emailAddress:'iberfit.cl@gmail.com'}];
 const folders=new Map([
  [rootId,{id:rootId,name:'My Drive',mimeType:'application/vnd.google-apps.folder',shared:false,trashed:false,permissions:owner,version:'1'}],
  ['iberfit',{id:'iberfit',name:'IBERFIT',mimeType:'application/vnd.google-apps.folder',shared:false,trashed:false,permissions:owner,parents:[rootId],version:'1'}],
  ['backups',{id:'backups',name:'09 - Copias de seguridad',mimeType:'application/vnd.google-apps.folder',shared:false,trashed:false,permissions:owner,parents:['iberfit'],version:'1'}],
  [folder,{id:folder,name:'01 - Copia general cifrada IBERFIT',mimeType:'application/vnd.google-apps.folder',shared:false,trashed:false,permissions:owner,parents:['backups'],version:'1'}],
 ]);
 const entries=new Map(),contents=new Map(),calls=[],trash=[];
 const inv={about:{user:{emailAddress:'iberfit.cl@gmail.com'},storageQuota:{limit:'10000000',usage:'100'}},count:0,beforeList:null,onList:null,beforeGet:null,onMedia:null,onStamp:null,afterTrash:null};
 const add=(id,buffer,date,managed=true)=>{
  const h=digestOf(buffer);
  const x=file(id,'a',date,{name:id+'.zip',size:String(buffer.length),sha256Checksum:h,version:'1',
   appProperties:managed?{policy:'iberfit-m44-custody-v2',restoreCertified:'yes',verified:'yes',sha256:h,runId:'100',sourceSha,backupUtc:date}:{}});
  entries.set(id,x);contents.set(id,buffer);return x;
 };
 if(existing)add('current',payload,backupUtc,false).name='iberfit-prod-ciphertext-'+runId+'.zip';
 add('previous',Buffer.from('previous synthetic'), '2026-11-30T10:00:00Z');
 add('monthly',Buffer.from('monthly synthetic'), '2026-11-01T10:00:00Z');
 add('old',Buffer.from('old synthetic'), '2026-10-01T10:00:00Z');
 add('foreign',Buffer.from('foreign synthetic'), '2026-10-01T10:00:00Z',false);
 const copy=x=>structuredClone(x);
 const bump=x=>{x.version=(BigInt(x.version)+1n).toString();};
 const json=x=>({ok:true,json:async()=>copy(x)});
 const fetchImpl=async(raw,opt={})=>{
  const u=new URL(raw),method=opt.method||'GET';
  const prefix='/drive/v3/files';
  calls.push({method,path:u.pathname,search:u.searchParams.toString()});
  if(u.pathname==='/drive/v3/about')return json(inv.about);
  if(u.pathname==='/upload/drive/v3/files'&&method==='POST'){
   return {ok:true,headers:{get:()=> 'https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture'}};
  }
  if(u.pathname==='/upload/drive/v3/files'&&method==='PUT'){
   const x=add('current',Buffer.from(opt.body),backupUtc,false);
   x.name='iberfit-prod-ciphertext-'+runId+'.zip';
   return json({id:x.id});
  }
  if(u.pathname===prefix&&method==='GET'){
   inv.count++;
   await inv.beforeList?.(inv.count,entries);
   const all=[...entries.values()].filter(x=>!x.trashed);
   const result={incompleteSearch:false,files:all};
   return json(await inv.onList?.(inv.count,result,u)??result);
  }
  if(!u.pathname.startsWith(prefix+'/'))throw Error('unexpected path');
  let id=decodeURIComponent(u.pathname.slice(prefix.length+1));
  if(id==='root')id=rootId;
  if(folders.has(id))return json(folders.get(id));
  const x=entries.get(id);
  if(!x)throw Error('unknown file');
  if(method==='GET'&&u.searchParams.get('alt')==='media'){
   const b=contents.get(id);
   await inv.onMedia?.(id,x,entries);
   return {ok:true,body:(async function*(){yield b;})()};
  }
  if(method==='GET'){
   await inv.beforeGet?.(id,x,entries);
   return json(x);
  }
  if(method==='PATCH'){
   const data=JSON.parse(opt.body);
   if(data.appProperties){
    x.appProperties=copy(data.appProperties);bump(x);
    await inv.onStamp?.(x,entries);
   }else if(data.trashed===true){
    x.trashed=true;bump(x);trash.push(id);
    await inv.afterTrash?.(id,x,entries);
   }else throw Error('unexpected patch');
   return json({id,trashed:x.trashed});
  }
  throw Error('unexpected method');
 };
 const run=()=>reconcileDriveCustody({zip:payload,expectedHash,runId,sourceSha,backupUtc,folderId:folder,token:'synthetic-token',nowMs:now,fetchImpl,restoreCertified,allowRotation:restoreCertified});
 return {run,inv,entries,contents,calls,trash,add,bump,fetchImpl,folders};
}

test('full custody upload and independent readback preserve survivor and unmanaged copies',async()=>{
 const x=custodyFixture({existing:false});
 const result=await x.run();
 assert.equal(result.readbackVerified,true);
 assert.equal(result.platformRecoveryVerified,false);
 assert.equal(result.activeManaged,3);
 assert.deepEqual(x.trash,['old']);
 assert.equal(x.entries.get('foreign').trashed,false);
 assert.ok(x.calls.some(c=>c.method==='PUT'));
 assert.ok(x.calls.filter(c=>c.search==='alt=media').length>=4);
 assert.ok(x.calls.every(c=>c.method!=='DELETE'));
});
test('reuse of exact bytes is idempotent; no additional upload or loss',async()=>{
 const x=custodyFixture();
 await x.run();await x.run();
 assert.deepEqual(x.trash,['old']);
 assert.equal(x.calls.filter(c=>c.method==='POST'||c.method==='PUT').length,0);
});
test('all pages must affirm complete search; incomplete initial or later inventory blocks any write',async()=>{
 for(const incomplete of [true,undefined]){
  const x=custodyFixture();
  x.inv.onList=(n,data)=>({...data,incompleteSearch:incomplete});
  await assert.rejects(x.run(),/INVENTORY_INCOMPLETE/);
  assert.ok(x.calls.every(c=>c.method==='GET'));
 }
 const x=custodyFixture();
 x.inv.onList=(n,data,u)=>u.searchParams.get('pageToken')?{...data,incompleteSearch:true}:{...data,files:data.files.slice(0,1),nextPageToken:'page2'};
 await assert.rejects(x.run(),/INVENTORY_INCOMPLETE/);
 assert.ok(x.calls.every(c=>c.method==='GET'));
});
test('complete paginated inventories support custody and never ignore page duplicates',async()=>{
 const x=custodyFixture();
 x.inv.onList=(n,data,u)=>u.searchParams.get('pageToken')?{...data,files:data.files.slice(1)}:{...data,files:data.files.slice(0,1),nextPageToken:'page2'};
 assert.equal((await x.run()).readbackVerified,true);
 assert.deepEqual(x.trash,['old']);
 const y=custodyFixture();
 y.inv.onList=(n,data,u)=>u.searchParams.get('pageToken')?{...data,files:data.files.slice(0,1)}:{...data,files:data.files.slice(0,1),nextPageToken:'page2'};
 await assert.rejects(y.run(),/DUPLICATE_ID/);
 assert.ok(y.calls.every(c=>c.method==='GET'));
});
test('invalid revision or malformed pagination fails closed before writes',async()=>{
 for(const bad of ['','not-a-version',undefined]){
  const x=custodyFixture();x.entries.get('old').version=bad;
  await assert.rejects(x.run(),/INVENTORY_METADATA/);
  assert.ok(x.calls.every(c=>c.method==='GET'));
 }
 const x=custodyFixture();
 x.inv.onList=(n,data)=>({...data,nextPageToken:42});
 await assert.rejects(x.run(),/PAGINATION/);
 assert.ok(x.calls.every(c=>c.method==='GET'));
});
test('a survivor changed during verified readback stops rotation even when bytes still match',async()=>{
 const x=custodyFixture();
 x.inv.onMedia=(id,f)=>{if(id==='previous')x.bump(f);};
 await assert.rejects(x.run(),/FILE_REVISION_DRIFT/);
 assert.deepEqual(x.trash,[]);
});
test('a newly arrived backup between planning and rotation stops rotation',async()=>{
 const x=custodyFixture();
 x.inv.beforeList=n=>{if(n===3)x.add('newer',Buffer.from('new backup'), '2026-12-01T11:55:00Z');};
 await assert.rejects(x.run(),/INVENTORY_DRIFT/);
 assert.deepEqual(x.trash,[]);
});
test('a target revised after pre-rotation inventory blocks its trash',async()=>{
 const x=custodyFixture();
 x.inv.beforeGet=(id,f)=>{if(id==='old')x.bump(f);};
 await assert.rejects(x.run(),/ROTATION_DRIFT/);
 assert.deepEqual(x.trash,[]);
});
test('metadata drift at final verification cannot produce custody success',async()=>{
 const x=custodyFixture();
 x.inv.afterTrash=()=>x.bump(x.entries.get('previous'));
 await assert.rejects(x.run(),/INVENTORY_DRIFT/);
 assert.deepEqual(x.trash,['old']);
});
test('invalid readback, missing stamp or future managed backup fail with no trash',async()=>{
 const corrupt=custodyFixture();
 corrupt.contents.set('previous',Buffer.from('bad bytes'));
 await assert.rejects(corrupt.run(),/SIZE|DIGEST/);
 assert.deepEqual(corrupt.trash,[]);
 const stamp=custodyFixture();stamp.inv.onStamp=x=>{x.appProperties.runId='999';};
 await assert.rejects(stamp.run(),/STAMP_NOT_VERIFIED/);
 assert.deepEqual(stamp.trash,[]);
 const future=custodyFixture();future.add('future',Buffer.from('future point'),'2026-12-01T12:03:00Z');
 await assert.rejects(future.run(),/FUTURE_BACKUP_PRESENT/);
 assert.deepEqual(future.trash,[]);
});

test('a conflicting same-run name is rejected even if another exact-byte file exists',async()=>{
 const x=custodyFixture();
 const conflict=x.add('conflict',Buffer.from('different synthetic archive'),backupUtc,false);
 conflict.name='iberfit-prod-ciphertext-'+runId+'.zip';
 await assert.rejects(x.run(),/NAME_CONFLICT/);
 assert.ok(x.calls.every(c=>c.method==='GET'));
});
test('a changed survivor after the first reversible trash stops every subsequent trash',async()=>{
 const x=custodyFixture();
 x.add('older',Buffer.from('older synthetic'),'2026-09-01T10:00:00Z');
 x.inv.afterTrash=()=>x.bump(x.entries.get('previous'));
 await assert.rejects(x.run(),/INVENTORY_DRIFT/);
 assert.deepEqual(x.trash,['old']);
 assert.equal(x.entries.get('older').trashed,false);
});

test('uncertified recovery is independently retained without rotating any prior copy',async()=>{
 const x=custodyFixture({existing:false,restoreCertified:false});
 const result=await x.run();
 assert.equal(result.readbackVerified,true);
 assert.equal(x.entries.get('current').appProperties.restoreCertified,'no');
 assert.equal(x.entries.get('current').appProperties.policy,'iberfit-m44-custody-pending-v2');
 assert.equal(result.activePending,1);
 assert.equal(result.activeManaged,3);
 assert.equal(result.backendRestoreCertified,false);
 assert.deepEqual(x.trash,[]);
});

test('pending, legacy and malformed certification states can never be retention candidates',()=>{
 const extras=[
  file('pending','e','2026-11-01T10:00:00Z'),
  file('legacy','f','2026-10-01T10:00:00Z'),
  file('unknown','7','2026-10-01T10:00:00Z'),
  file('missing','8','2026-10-01T10:00:00Z')
 ];
 extras[0].appProperties.policy='iberfit-m44-custody-pending-v2';
 extras[0].appProperties.restoreCertified='no';
 extras[1].appProperties.policy='iberfit-m44-custody-v1';
 extras[2].appProperties.restoreCertified='maybe';
 delete extras[3].appProperties.restoreCertified;
 const p=retentionPlan([current,prev,monthly,old,...extras],opts);
 assert.deepEqual(p.trash.map(x=>x.id),['old']);
 assert.deepEqual(p.unmanaged.map(x=>x.id),extras.map(x=>x.id));
 for(const x of extras)assert.throws(()=>retentionPlan([x],{...opts,currentId:x.id,currentDigest:x.sha256Checksum}),/CURRENT_NOT_VERIFIED/);
});
const call=(x,extra={})=>reconcileDriveCustody({zip:payload,expectedHash,runId,sourceSha,backupUtc,folderId:folder,token:'synthetic-token',nowMs:now,fetchImpl:x.fetchImpl,...extra});
test('missing certification defaults to append-only, not to rotation',async()=>{
 const x=custodyFixture();
 const r=await call(x);
 assert.equal(r.backendRestoreCertified,false);
 assert.deepEqual(x.trash,[]);
 assert.equal(r.activePending,1);
});
test('a pending retry never rewrites certified metadata or rotates',async()=>{
 const x=custodyFixture();
 await x.run();
 const prior=structuredClone(x.entries.get('current'));
 const n=x.calls.length;
 const r=await call(x,{restoreCertified:false});
 assert.deepEqual(x.entries.get('current'),prior);
 assert.equal(r.backendRestoreCertified,true);
 assert.equal(r.trashed,0);
 assert.ok(x.calls.slice(n).every(c=>c.method==='GET'));
});
test('pending retries are idempotent; same-source affirmative proof can promote',async()=>{
 const x=custodyFixture({restoreCertified:false});
 await x.run();
 const n=x.calls.length,prior=structuredClone(x.entries.get('current'));
 await x.run();
 assert.deepEqual(x.entries.get('current'),prior);
 assert.ok(x.calls.slice(n).every(c=>c.method==='GET'));
 const r=await call(x,{restoreCertified:true,allowRotation:true});
 assert.equal(r.activePending,0);assert.equal(r.backendRestoreCertified,true);
 assert.equal(x.entries.get('current').appProperties.policy,'iberfit-m44-custody-v2');
 assert.deepEqual(x.trash,['old']);
});
test('source drift or legacy same-run file cannot be relabeled as new proof',async()=>{
 for(const variant of ['sourceSha','policy','runId','backupUtc']){
  const x=custodyFixture({restoreCertified:false});
  await x.run();const y=x.entries.get('current');
  y.appProperties[variant]=variant==='policy'?'iberfit-m44-custody-v1':'unexpected';
  const n=x.calls.length;
  await assert.rejects(call(x,{restoreCertified:true}),/EXISTING_PROVENANCE_CONFLICT/);
  assert.ok(x.calls.slice(n).every(c=>c.method==='GET'));
 }
});
test('matching unrelated bytes never reassign another file identity',async()=>{
 const x=custodyFixture({existing:false,restoreCertified:false});
 const f=x.add('unrelated',payload,backupUtc,false);
 const prior=structuredClone(f);
 await x.run();
 assert.deepEqual(x.entries.get('unrelated'),prior);
 assert.ok(x.calls.some(c=>c.method==='PUT'));
 assert.deepEqual(x.trash,[]);
});
test('duplicate same-run names are rejected even with identical digests',async()=>{
 const x=custodyFixture();
 x.add('another',payload,backupUtc,false).name='iberfit-prod-ciphertext-'+runId+'.zip';
 await assert.rejects(x.run(),/NAME_CONFLICT/);
 assert.ok(x.calls.every(c=>c.method==='GET'));
});

test('verified backend custody is append-only by default; rotation is gated separately',async()=>{
 const x=custodyFixture({existing:false});
 const r=await call(x,{restoreCertified:true});
 assert.equal(r.backendRestoreCertified,true);
 assert.equal(r.trashed,0);
 assert.equal(x.entries.get('old').trashed,false);
 await assert.rejects(call(x,{restoreCertified:false,allowRotation:true}),/ROTATION_REQUIRES_CERTIFICATION/);
});
test('capacity, actual account, and full exact private ancestry fail closed before upload',async()=>{
 for(const about of [
  {user:{emailAddress:'wrong@example.invalid'},storageQuota:{limit:'10000000',usage:'0'}},
  {user:{emailAddress:'iberfit.cl@gmail.com'},storageQuota:{usage:'0'}},
  {user:{emailAddress:'iberfit.cl@gmail.com'},storageQuota:{limit:'9',usage:'0'}},
  {user:{emailAddress:'iberfit.cl@gmail.com'},storageQuota:{limit:'100',usage:'100'}}
 ]){
  const x=custodyFixture({existing:false,restoreCertified:false});
  x.inv.about=about;
  await assert.rejects(x.run(),/DRIVE_ACCOUNT|QUOTA_/);
  assert.ok(x.calls.every(c=>c.method==='GET'));
 }
 const x=custodyFixture({existing:false,restoreCertified:false});
 x.folders.get('backups').name='not the designated parent';
 await assert.rejects(x.run(),/FOLDER|ANCESTRY/);
 assert.ok(x.calls.every(c=>c.method==='GET'));
});
