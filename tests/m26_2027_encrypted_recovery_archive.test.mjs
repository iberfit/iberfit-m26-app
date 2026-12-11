import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {inspectOwnerDeviceData,clearOwnerDeviceData,ownerDeviceClearPrompt} from '../src/m26/privacy/device-data.js';
import {createEncryptedRecoveryArchive,createEncryptedRecoveryArchivePrivacy,createProtectedRecoveryReview,createStagedOrdinaryCommandJournal,createStagedOrdinaryJournalPrivacy} from '../src/m26/workflows/encrypted-recovery-archive.js';
import {createOccurrenceOwnerKeyVault} from '../src/m26/workflows/occurrence-owner-key.js';
import {createExecutionSnapshot,createMemoryExecutionRecoveryStore} from '../src/m26/workflows/session-recovery.js';
const ownerId='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const projectRef='gjztkdwfmunnzhtvxrsu',otherProject='pjhmrhejsoofmouedavw';
const phrase='synthetic test recovery phrase only 2026';
const record=(n=1,clientId='client-a',owner=ownerId)=>({branchId:`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,snapshot:createExecutionSnapshot({ownerId:owner,sessionRevision:2,savedAt:new Date('2026-12-08T00:00:00Z'),session:{id:'s',clientId},execution:{id:'e',sessionId:'s',clientId,status:'active',queue:[{blockId:'b',exerciseId:'squat',sets:2}],index:0,setIndex:1,revision:2,accumulatedActiveMs:0,results:[{reps:8,load:40}],feedback:{notes:'synthetic private notes'}}})});
const clientId='client-a';
function memory(){const data=new Map();return {data,capability:'persistent-owner-isolated-atomic',get:async k=>data.get(k)??null,putIfAbsent:async(k,v)=>{if(data.has(k))return false;data.set(k,v);return true;},replaceIfEqual:async(k,old,v)=>{if(data.get(k)!==old)return false;data.set(k,v);return true;}};}
const makeVault=(owner=ownerId,project=projectRef)=>createOccurrenceOwnerKeyVault({ownerId:owner,projectRef:project,cryptoImpl:webcrypto});
const vault=makeVault();await vault.unlock(phrase);
function setup(options={}){const store=options.store??memory();const archive=createEncryptedRecoveryArchive({ownerId,projectRef,vault,store,isAuthorized:()=>true,cryptoImpl:webcrypto,...options});return {store,archive};}
// Force the first two concurrent writers to observe exactly the same record.
function sameObservation(store){const get=store.get;let count=0,release;const gate=new Promise(r=>{release=r;});store.get=async k=>{const raw=await get(k);if(++count<=2){if(count===2)release();await gate;}return raw;};}
const save=(archive,r=record(),client=clientId)=>archive.archiveBranch({clientId:client,record:r});
const read=(archive,client=clientId)=>archive.listBranches({clientId:client});
test('EX34 ciphertext contains no snapshot or client labels; reopening with a newly derived U60 key recovers exact evidence',async()=>{const {store,archive}=setup();const original=record();assert.deepEqual(await save(archive,original),{verified:true,alreadyPresent:false});const [[k,v]]=[...store.data];assert.match(k,/^m26:occurrence:v1:[a-f0-9]{64}$/u);for(const s of [k,v])for(const secret of [ownerId,clientId,'synthetic private notes','squat',original.branchId])assert.equal(s.includes(secret),false);const next=makeVault();await next.unlock(phrase);assert.deepEqual(await read(setup({store,vault:next}).archive),[original]);next.destroy();});
test('EX34 duplicate exact record is idempotent; differing content cannot overwrite its branch',async()=>{const {store,archive}=setup();const original=record();await save(archive,original);const before=[...store.data];assert.deepEqual(await save(archive,original),{verified:true,alreadyPresent:true});const changed=record();changed.snapshot.execution.results[0].reps=12;await assert.rejects(save(archive,changed),/BRANCH_CONFLICT/);assert.deepEqual([...store.data],before);});
test('EX34 separate client reads only expose selected authorized client; foreign snapshot rejected',async()=>{const {archive}=setup({isAuthorized:s=>s.clientId==='client-a'||s.clientId==='client-b'});await save(archive);await save(archive,record(2,'client-b'),'client-b');assert.deepEqual(await read(archive),[record()]);assert.deepEqual(await read(archive,'client-b'),[record(2,'client-b')]);await assert.rejects(read(archive,'client-c'),/ACCESS_RETIRED/);await assert.rejects(save(archive,record(3,'client-b')),/BRANCH_INVALID/);await assert.rejects(save(archive,record(3,clientId,other)),/BRANCH_INVALID/);});
test('EX34 scoped U60 lease rejects incorrect owner/project; correct separate vault has distinct storage location',async()=>{const {store,archive}=setup();await save(archive);await assert.rejects(read(setup({store,ownerId:other}).archive),/SCOPE_MISMATCH/);await assert.rejects(read(setup({store,projectRef:otherProject}).archive),/SCOPE_MISMATCH/);const b=makeVault(other,otherProject);await b.unlock(phrase);const separate=setup({store,ownerId:other,projectRef:otherProject,vault:b}).archive;assert.deepEqual(await read(separate),[]);await save(separate,record(1,clientId,other));assert.equal(store.data.size,2);assert.deepEqual(await read(archive),[record()]);b.destroy();});
test('EX34 wrong recovery phrase cannot read or replace existing encrypted manifest',async()=>{const {store,archive}=setup();await save(archive);const before=[...store.data];const bad=makeVault();await bad.unlock('another synthetic phrase for tests');const x=setup({store,vault:bad}).archive;await assert.rejects(read(x),/AUTHENTICATION_FAILED/);await assert.rejects(save(x,record(2)),/AUTHENTICATION_FAILED/);assert.deepEqual([...store.data],before);bad.destroy();});
test('EX34 tampering fails closed and does not overwrite',async()=>{const {store,archive}=setup();await save(archive);const [k,v]=[...store.data][0];const envelope=JSON.parse(v);envelope.data=(envelope.data[0]==='A'?'B':'A')+envelope.data.slice(1);const changed=JSON.stringify(envelope);store.data.set(k,changed);await assert.rejects(read(archive),/AUTHENTICATION_FAILED/);await assert.rejects(save(archive,record(2)),/AUTHENTICATION_FAILED/);assert.equal(store.data.get(k),changed);});
test('EX34 concurrent initial inserts preserve winner and permit explicit retry of loser',async()=>{const {store,archive}=setup();const b=setup({store}).archive;sameObservation(store);const result=await Promise.allSettled([save(archive,record(1)),save(b,record(2))]);assert.equal(result.filter(r=>r.status==='fulfilled').length,1);const [first]=await read(archive);await save(b,record(first.branchId===record(1).branchId?2:1));assert.equal((await read(archive)).length,2);});
test('EX34 concurrent appends never replace the winner or previously archived record',async()=>{const {store,archive}=setup();await save(archive);const b=setup({store}).archive;sameObservation(store);const result=await Promise.allSettled([save(archive,record(2)),save(b,record(3))]);assert.equal(result.filter(r=>r.status==='fulfilled').length,1);const rows=await read(archive);assert.equal(rows.length,2);assert.deepEqual(rows[0],record());});
test('EX34 caller mutation after start cannot alter encrypted evidence',async()=>{const {archive}=setup();const r=record();const pending=save(archive,r);r.snapshot.execution.results[0].reps=99;await pending;assert.deepEqual(await read(archive),[record()]);});
test('EX34 credential keys and non-JSON evidence are rejected before writing',async()=>{const {archive,store}=setup();const r=record();r.snapshot.execution.feedback.token='not-real';await assert.rejects(save(archive,r),/BRANCH_INVALID/);for(const value of [undefined,NaN,new Date(),-0]){const x=record();x.snapshot.execution.feedback.extra=value;await assert.rejects(save(archive,x),/SNAPSHOT_NOT_JSON/);}assert.equal(store.data.size,0);});
test('EX34 byte capacity fails without evicting or changing earlier evidence',async()=>{const {store,archive}=setup();await save(archive);const before=[...store.data];const r=record(2);r.snapshot.execution.feedback.notes='x'.repeat(524288);await assert.rejects(save(archive,r),/CAPACITY_EXCEEDED/);assert.deepEqual([...store.data],before);});
test('EX34 count capacity refuses new archives without eviction',async()=>{const {store,archive}=setup();for(let i=1;i<=32;i++)await save(archive,record(i));const before=[...store.data];await assert.rejects(save(archive,record(33)),/CAPACITY_EXCEEDED/);assert.deepEqual([...store.data],before);assert.equal((await read(archive)).length,32);});
test('EX34 authorization withdrawn during read prevents disclosure or write',async()=>{const store=memory();let allowed=true;const {archive}=setup({store,isAuthorized:()=>allowed});await save(archive);const get=store.get;store.get=async k=>{const v=await get(k);allowed=false;return v;};await assert.rejects(read(archive),/ACCESS_RETIRED/);allowed=true;await assert.rejects(save(archive,record(2)),/ACCESS_RETIRED/);assert.equal(store.data.size,1);});
test('EX34 lock while reading invalidates lease, including same-phrase re-unlock',async()=>{const v=makeVault();await v.unlock(phrase);const store=memory();const {archive}=setup({store,vault:v});await save(archive);const get=store.get;store.get=async k=>{const raw=await get(k);v.lock();await v.unlock(phrase);return raw;};await assert.rejects(read(archive),/KEY_RETIRED/);store.get=get;assert.deepEqual(await read(archive),[record()]);v.destroy();});
test('EX34 lock after CAS starts cannot claim success but durable ciphertext stays recoverable',async()=>{const v=makeVault();await v.unlock(phrase);const store=memory();const {archive}=setup({store,vault:v});const put=store.putIfAbsent;store.putIfAbsent=async(k,cipher)=>{const won=await put(k,cipher);v.lock();return won;};await assert.rejects(save(archive),/KEY_RETIRED/);await assert.rejects(read(archive),/LOCKED/);await v.unlock(phrase);assert.deepEqual(await read(archive),[record()]);v.destroy();});
test('EX34 success from adapter without actual persistence is rejected',async()=>{const store=memory();store.putIfAbsent=async()=>true;const {archive}=setup({store});await assert.rejects(save(archive),/PERSISTENCE_UNVERIFIED/);assert.deepEqual(await read(archive),[]);});
test('EX34 unavailable storage has no fallback or successful confirmation',async()=>{const store=memory();store.get=async()=>{throw Error('synthetic unavailable');};const {archive}=setup({store});await assert.rejects(save(archive),/unavailable/);await assert.rejects(read(archive),/unavailable/);assert.equal(store.data.size,0);});
test('EX34 no plaintext or non-atomic adapter or missing authorization permitted',()=>{assert.throws(()=>setup({store:{...memory(),capability:'memory'}}),/DEPENDENCIES_REQUIRED/);assert.throws(()=>setup({isAuthorized:null}),/DEPENDENCIES_REQUIRED/);assert.throws(()=>setup({vault:{getKey:()=>null}}),/DEPENDENCIES_REQUIRED/);});

test('EX34 domain-separated ciphertext cannot be transplanted to a different project even with the same synthetic key',async()=>{const {store,archive}=setup();await save(archive);const raw=[...store.data.values()][0];const k=await vault.getKey();const fakeVault={acquireRecoveryLease:()=>({key:k,isCurrent:()=>true})};const x=setup({store,projectRef:otherProject,vault:fakeVault}).archive;const get=store.get;store.get=async name=>await get(name)??raw;await assert.rejects(read(x),/AUTHENTICATION_FAILED/);assert.equal(store.data.size,1);});
test('EX34 locked vault rejects even an empty archive and cannot claim an empty result',async()=>{const v=makeVault();const {archive}=setup({vault:v});await assert.rejects(read(archive),/LOCKED/);await assert.rejects(save(archive),/LOCKED/);v.destroy();});

// EX35 · non-destructive copy protocol with real Web Crypto and legacy store.
async function legacy(){let time=Date.parse('2026-12-08T00:00:00Z');const source=createMemoryExecutionRecoveryStore({ownerId,now:()=>new Date(time)});const {snapshot}=record();const context={session:snapshot.session,execution:snapshot.execution,sessionRevision:snapshot.sessionRevision};const original=await source.saveConflict(context);const request={source,clientId,sessionId:'s',executionId:'e',branchId:original.branchId,isCurrentContext:()=>true,canCopySnapshot:()=>true};return {source,original,request,context,advance:days=>{time+=days*86400000;}};}
test('EX35 copies exact durable legacy evidence and retains source, including idempotent retry',async()=>{const l=await legacy();const {archive}=setup();const result=await archive.copyLegacyBranch(l.request);assert.deepEqual(result,{verified:true,alreadyPresent:false,sourceRetained:true});assert.deepEqual(await read(archive),[l.original]);assert.deepEqual(await l.source.readConflictForMigration(l.request),l.original);assert.equal((await archive.copyLegacyBranch(l.request)).alreadyPresent,true);});
test('EX35 source reader enforces exact owner client session execution and branch; no cleanup on expiry',async()=>{const l=await legacy();for(const [key,value] of [['clientId','other'],['sessionId','other'],['executionId','other'],['branchId',record(9).branchId]])assert.equal(await l.source.readConflictForMigration({...l.request,[key]:value}),null);l.advance(31);assert.equal(await l.source.readConflictForMigration(l.request),null);l.advance(-31);assert.deepEqual(await l.source.readConflictForMigration(l.request),l.original);});
test('EX35 missing and expired sources never create ciphertext',async()=>{const l=await legacy();const {archive,store}=setup();await assert.rejects(archive.copyLegacyBranch({...l.request,branchId:record(9).branchId}),/MIGRATION_SOURCE_UNAVAILABLE/);l.advance(31);await assert.rejects(archive.copyLegacyBranch(l.request),/MIGRATION_SOURCE_UNAVAILABLE/);assert.equal(store.data.size,0);});
test('EX35 exact source scope and explicit authorization mandatory',async()=>{const l=await legacy();const {archive,store}=setup();await assert.rejects(archive.copyLegacyBranch({...l.request,source:{...l.source,ownerId:other}}),/MIGRATION_SCOPE_INVALID/);await assert.rejects(archive.copyLegacyBranch({...l.request,canCopySnapshot:null}),/MIGRATION_SCOPE_INVALID/);await assert.rejects(archive.copyLegacyBranch({...l.request,canCopySnapshot:()=>false}),/MIGRATION_NOT_AUTHORIZED/);assert.equal(store.data.size,0);});
test('EX35 source changed during ciphertext write never claims completion or loses newer source',async()=>{const l=await legacy();const {archive,store}=setup();const put=store.putIfAbsent;store.putIfAbsent=async(k,v)=>{const ok=await put(k,v);l.context.execution.results[0].reps=17;await l.source.saveConflict(l.context,l.original);return ok;};await assert.rejects(archive.copyLegacyBranch(l.request),/MIGRATION_SOURCE_CHANGED/);assert.deepEqual(await read(archive),[l.original]);assert.equal((await l.source.readConflictForMigration(l.request)).snapshot.execution.results[0].reps,17);await assert.rejects(archive.copyLegacyBranch(l.request),/BRANCH_CONFLICT/);});
test('EX35 context retired during source read blocks ciphertext write',async()=>{const l=await legacy();let current=true;const {archive,store}=setup();const source={...l.source,readConflictForMigration:async req=>{const r=await l.source.readConflictForMigration(req);current=false;return r;}};await assert.rejects(archive.copyLegacyBranch({...l.request,source,isCurrentContext:()=>current}),/MIGRATION_CONTEXT_RETIRED/);assert.equal(store.data.size,0);});
test('EX35 same phrase re-unlock during legacy read invalidates original lease',async()=>{const l=await legacy();const v=makeVault();await v.unlock(phrase);const {archive,store}=setup({vault:v});const source={...l.source,readConflictForMigration:async req=>{const r=await l.source.readConflictForMigration(req);v.lock();await v.unlock(phrase);return r;}};await assert.rejects(archive.copyLegacyBranch({...l.request,source}),/KEY_RETIRED/);assert.equal(store.data.size,0);v.destroy();});
test('EX35 false persistence never changes source',async()=>{const l=await legacy();const {archive,store}=setup();store.putIfAbsent=async()=>true;await assert.rejects(archive.copyLegacyBranch(l.request),/PERSISTENCE_UNVERIFIED/);assert.deepEqual(await l.source.readConflictForMigration(l.request),l.original);});
test('EX35 authorization revoked during destination observation rejects copy',async()=>{const l=await legacy();let allowed=true;const {archive,store}=setup();const get=store.get;store.get=async k=>{const r=await get(k);allowed=false;return r;};await assert.rejects(archive.copyLegacyBranch({...l.request,canCopySnapshot:()=>allowed}),/MIGRATION_NOT_AUTHORIZED/);assert.equal(store.data.size,0);});
function privacy(store,options={}){store.deleteIfEqual??=async(k,v)=>{if(store.data.get(k)!==v)return false;store.data.delete(k);return true;};return createEncryptedRecoveryArchivePrivacy({ownerId,projectRef,store,isCurrentOwner:()=>true,cryptoImpl:webcrypto,...options});}
test('EX35 locked owner archive inspection exposes presence only and scoped explicit clear',async()=>{const {archive,store}=setup();await save(archive);const otherVault=makeVault(other,projectRef);await otherVault.unlock(phrase);const otherArchive=setup({store,ownerId:other,vault:otherVault}).archive;await save(otherArchive,record(2,clientId,other));const p=privacy(store);assert.equal(await p.clearOwner(),false);assert.deepEqual(await p.inspectPending(),{present:true,countKnown:false});assert.equal(await p.clearOwner(),true);assert.deepEqual(await read(archive),[]);assert.equal((await read(otherArchive)).length,1);otherVault.destroy();});
test('EX35 stale privacy observation cannot remove newer ciphertext',async()=>{const {archive,store}=setup();const p=privacy(store);await save(archive);await p.inspectPending();await save(archive,record(2));assert.equal(await p.clearOwner(),false);assert.equal((await read(archive)).length,2);assert.equal(await p.clearOwner(),false);});
test('EX35 empty observation cannot remove newly created archive',async()=>{const {archive,store}=setup();const p=privacy(store);assert.deepEqual(await p.inspectPending(),{present:false,countKnown:true});await save(archive);assert.equal(await p.clearOwner(),false);assert.equal((await read(archive)).length,1);});
test('EX35 privacy retirement during read does not disclose presence or delete',async()=>{const {archive,store}=setup();await save(archive);let current=true;const p=privacy(store,{isCurrentOwner:()=>current});await p.inspectPending();const get=store.get;store.get=async k=>{const r=await get(k);current=false;return r;};await assert.rejects(p.clearOwner(),/PRIVACY_OWNER_RETIRED/);assert.equal(store.data.size,1);await assert.rejects(p.inspectPending(),/PRIVACY_OWNER_RETIRED/);});
test('EX35 delete adapter false success rejected by readback',async()=>{const {archive,store}=setup();await save(archive);store.deleteIfEqual=async()=>true;const p=privacy(store);await p.inspectPending();assert.equal(await p.clearOwner(),false);assert.equal(store.data.size,1);});
function privacyTargets(){const empty={list:async()=>[],clearOwner:async()=>true};return {operations:empty,drafts:empty,recovery:empty,telemetry:{summary:async()=>({totalCount:0}),clearOwner:async()=>true},wearables:{pendingCount:async()=>0,clearOwner:async()=>true},sessionTemplates:empty,productivity:empty,clearPreferences:()=>true};}
test('EX35 device privacy opt-in signals unknown encrypted count and includes explicit clear target',async()=>{const {archive,store}=setup();await save(archive);const p=privacy(store);const opts={...privacyTargets(),encryptedRecovery:p};const summary=await inspectOwnerDeviceData(opts);assert.equal(summary.inspectionComplete,false);assert.ok(summary.inspectionFailures.some(x=>x.code==='M26_DEVICE_ENCRYPTED_RECOVERY_COUNT_UNKNOWN'));assert.match(ownerDeviceClearPrompt(summary),/podrían perderse/);const result=await clearOwnerDeviceData(opts);assert.equal(result.ok,true);assert.ok(result.cleared.includes('encryptedRecovery'));assert.equal(store.data.size,0);});
test('EX35 missing optional archive inspection and failed clear do not claim success',async()=>{const opts={...privacyTargets(),encryptedRecovery:null};assert.equal((await inspectOwnerDeviceData(opts)).inspectionComplete,false);assert.equal((await clearOwnerDeviceData(opts)).ok,false);});

// EX36 one-shot protected review, independent of the active workout key.
function reviewFixture(store,options={}){
  let scope={ownerId,projectRef,clientId,role:'coach',epoch:'workspace-1'};
  const reviewer=createProtectedRecoveryReview({ownerId,projectRef,store,cryptoImpl:webcrypto,
    getScope:()=>scope,canReviewSnapshot:()=>true,...options});
  return {reviewer,change:patch=>{scope={...scope,...patch};}};
}
function pausedRead(store){
  const get=store.get;let enter,release;
  const entered=new Promise(r=>{enter=r;}),gate=new Promise(r=>{release=r;});
  store.get=async k=>{const value=await get(k);enter();await gate;return value;};
  return {entered,release,restore:()=>{store.get=get;}};
}
test('EX36 one-shot review returns only authorized counts and never changes ciphertext or active vault',async()=>{
  const {store,archive}=setup();await save(archive);await save(archive,record(2,'client-b'),'client-b');
  const before=[...store.data];const {reviewer}=reviewFixture(store);
  assert.equal(reviewer.status(),'locked');const pending=reviewer.review(phrase);assert.equal(reviewer.status(),'busy');
  assert.deepEqual(await pending,{status:'available',copies:1,sessions:1});assert.equal(reviewer.status(),'locked');
  assert.deepEqual([...store.data],before);assert.equal(vault.isUnlocked(),true);
  assert.deepEqual(await reviewer.review(phrase),{status:'available',copies:1,sessions:1});
});
test('EX36 no authorized records is empty, not proof that a phrase is valid',async()=>{
  const {reviewer}=reviewFixture(memory());assert.deepEqual(await reviewer.review(phrase),{status:'empty',copies:0,sessions:0});
  const {store,archive}=setup();await save(archive);const denied=reviewFixture(store,{canReviewSnapshot:()=>false}).reviewer;
  assert.deepEqual(await denied.review(phrase),{status:'empty',copies:0,sessions:0});
});
test('EX36 incorrect phrase fails without exposing details, resets to locked and permits retry',async()=>{
  const {store,archive}=setup();await save(archive);const {reviewer}=reviewFixture(store);
  await assert.rejects(reviewer.review('synthetic incorrect recovery phrase'),{message:'EX36_REVIEW_UNAVAILABLE'});
  assert.equal(reviewer.status(),'locked');assert.equal((await reviewer.review(phrase)).copies,1);
});
test('EX36 invalid phrase and forbidden scopes reject before storage reads',async()=>{
  const store=memory();let reads=0;store.get=async()=>{reads++;return null;};const {reviewer,change}=reviewFixture(store);
  await assert.rejects(reviewer.review('short'),/PHRASE_REQUIRED/);
  for(const patch of [{role:'admin'},{role:'coach',ownerId:other},{ownerId,projectRef:otherProject},{projectRef,epoch:''}]){
    change(patch);await assert.rejects(reviewer.review(phrase),/ACCESS_RETIRED/);
  }
  assert.equal(reads,0);assert.equal(reviewer.status(),'locked');
});
test('EX36 session authorization is explicit and only boolean true is accepted',async()=>{
  const {store,archive}=setup();await save(archive);await save(archive,record(2));let seen=0;
  const {reviewer}=reviewFixture(store,{canReviewSnapshot:(snapshot,scope)=>{assert.equal(scope.role,'coach');assert.equal(snapshot.execution.clientId,clientId);return ++seen===1?true:'coach';}});
  assert.deepEqual(await reviewer.review(phrase),{status:'available',copies:1,sessions:1});
});
test('EX36 rejects duplicate requests while a review is active',async()=>{
  const {reviewer}=reviewFixture(memory());const pending=reviewer.review(phrase);await assert.rejects(reviewer.review(phrase),/BUSY/);await pending;assert.equal(reviewer.status(),'locked');
});
test('EX36 navigation epoch invalidates an A-B-A workspace switch during read',async()=>{
  const {store,archive}=setup();await save(archive);const {reviewer,change}=reviewFixture(store);const gate=pausedRead(store);
  const pending=reviewer.review(phrase);await gate.entered;change({clientId:'client-b',epoch:'workspace-2'});change({clientId,epoch:'workspace-3'});gate.release();
  await assert.rejects(pending,/ACCESS_RETIRED/);assert.equal(reviewer.status(),'locked');
});
test('EX36 client role change during session authorization invalidates result',async()=>{
  const {store,archive}=setup();await save(archive);let fixture;
  fixture=reviewFixture(store,{canReviewSnapshot:()=>{fixture.change({role:'client'});return true;}});
  await assert.rejects(fixture.reviewer.review(phrase),/ACCESS_RETIRED/);
});
test('EX36 cancel during read retires the request without blocking a new independent review',async()=>{
  const {store,archive}=setup();await save(archive);const {reviewer}=reviewFixture(store);const gate=pausedRead(store);
  const old=reviewer.review(phrase);await gate.entered;reviewer.cancel();assert.equal(reviewer.status(),'locked');gate.restore();
  const next=reviewer.review(phrase);gate.release();await assert.rejects(old,/ACCESS_RETIRED/);assert.deepEqual(await next,{status:'available',copies:1,sessions:1});
});
test('EX36 destroy during PBKDF2 permanently retires the controller',async()=>{
  const {reviewer}=reviewFixture(memory());const pending=reviewer.review(phrase);reviewer.destroy();await assert.rejects(pending,/ACCESS_RETIRED/);
  assert.equal(reviewer.status(),'retired');await assert.rejects(reviewer.review(phrase),/RETIRED/);
});
test('EX36 storage and authorization exceptions cannot leak sensitive details',async()=>{
  const store=memory();store.get=async()=>{throw new Error('synthetic private notes');};const {reviewer}=reviewFixture(store);
  await assert.rejects(reviewer.review(phrase),{message:'EX36_REVIEW_UNAVAILABLE'});assert.equal(reviewer.status(),'locked');
  const another=setup();await save(another.archive);const denied=reviewFixture(another.store,{canReviewSnapshot:()=>{throw new Error('synthetic private notes');}}).reviewer;
  await assert.rejects(denied.review(phrase),{message:'EX36_REVIEW_UNAVAILABLE'});assert.equal(denied.status(),'locked');
});

test('EX36 client can review only currently authorized sessions; distinct session count is exact',async()=>{
  const {store,archive}=setup();await save(archive);await save(archive,record(2));
  const r=record(3);r.snapshot.session.id='s2';r.snapshot.execution.sessionId='s2';await save(archive,r);
  const withdrawn=record(4);withdrawn.snapshot.session.id='s3';withdrawn.snapshot.execution.sessionId='s3';await save(archive,withdrawn);
  const {reviewer,change}=reviewFixture(store,{canReviewSnapshot:(snapshot,scope)=>scope.role==='client'&&snapshot.session.id!=='s3'});change({role:'client'});
  assert.deepEqual(await reviewer.review(phrase),{status:'available',copies:3,sessions:2});
});
test('EX36 tampered ciphertext is unavailable, never an empty or successful review',async()=>{
  const {store,archive}=setup();await save(archive);const [[key,tag]]=[...store.data];const cipher=JSON.parse(tag);cipher.data=(cipher.data[0]==='A'?'B':'A')+cipher.data.slice(1);store.data.set(key,JSON.stringify(cipher));
  const before=[...store.data];const {reviewer}=reviewFixture(store);await assert.rejects(reviewer.review(phrase),/REVIEW_UNAVAILABLE/);assert.deepEqual([...store.data],before);assert.equal(reviewer.status(),'locked');
});


const ordinaryTarget={clientId:'10000000-0000-4000-8000-000000000101',sessionId:'10000000-0000-4000-8000-000000000102'};
const ordinaryExec='10000000-0000-4000-8000-000000000103';
const ordinaryOp='10000000-0000-4000-8000-000000000104';
const ordinaryStart=()=>({type:'SESION_INICIAR',entityType:'session',entityId:ordinaryTarget.sessionId,clientId:ordinaryTarget.clientId,baseRevision:7,operationId:ordinaryOp,payload:{executionId:ordinaryExec,preparationWriteVersion:1,patch:{activeExecutionId:ordinaryExec}}});
const ordinaryProgress=()=>({type:'EJECUCION_GUARDAR_PROGRESO',entityType:'session_execution',entityId:ordinaryExec,clientId:ordinaryTarget.clientId,baseRevision:2,operationId:ordinaryOp,payload:{progressSnapshot:{id:ordinaryExec,...ordinaryTarget,revision:2,status:'active'},preparationWriteVersion:1,preparationResults:[{blockId:'b',exerciseId:'squat',number:1,reps:10,load:'20 kg'}]}});
const ordinaryContext=()=>({ownerId,projectRef,...ordinaryTarget,role:'client',epoch:'auth-1',authorized:true});
function ordinaryJournal(store,options={}){
 return createStagedOrdinaryCommandJournal({certificationVersion:1,ownerId,projectRef,store,vault,getScope:ordinaryContext,cryptoImpl:webcrypto,...options});
}
test('EX92C default off and no clear/send operation exposed',async()=>{
 const off=createStagedOrdinaryCommandJournal();assert.equal(off.enabled,false);
 await assert.rejects(off.writePending(ordinaryTarget,ordinaryStart()),/NOT_CERTIFIED/);
 const journal=ordinaryJournal(memory());
 for(const name of ['clearPending','deletePending','send','retry'])assert.equal(Object.hasOwn(journal,name),false);
});
test('EX92C exact encrypted pending command survives restart and identical reinsert is idempotent',async()=>{
 const store=memory(),one=ordinaryJournal(store),command=ordinaryProgress();
 assert.deepEqual(await one.writePending(ordinaryTarget,command),{verified:true,alreadyPresent:false});
 const [[key,raw]]=[...store.data];assert.match(key,/^m26:occurrence:v1:[a-f0-9]{64}$/u);
 for(const value of [key,raw])for(const secret of [ownerId,ordinaryTarget.clientId,ordinaryTarget.sessionId,ordinaryExec,ordinaryOp,'squat','20 kg'])assert.equal(value.includes(secret),false);
 const fresh=makeVault();await fresh.unlock(phrase);
 const next=ordinaryJournal(store,{vault:fresh});assert.deepEqual(await next.readPending(ordinaryTarget),command);
 assert.deepEqual(await next.writePending(ordinaryTarget,command),{verified:true,alreadyPresent:true});
 assert.equal(store.data.get(key),raw);fresh.destroy();
});
test('EX92C a new execution ID or changed payload cannot evade a pending session slot',async()=>{
 const store=memory(),journal=ordinaryJournal(store);await journal.writePending(ordinaryTarget,ordinaryStart());
 const changed=ordinaryStart();changed.payload.executionId=other;changed.payload.patch.activeExecutionId=other;changed.operationId=other;
 await assert.rejects(journal.writePending(ordinaryTarget,changed),/PENDING_CONFLICT/);
 await assert.rejects(journal.writePending(ordinaryTarget,ordinaryProgress()),/PENDING_CONFLICT/);
 assert.deepEqual(await journal.readPending(ordinaryTarget),ordinaryStart());
});
test('EX92C concurrent initial writes retain exactly one winner',async()=>{
 const store=memory(),a=ordinaryJournal(store),b=ordinaryJournal(store);sameObservation(store);
 const result=await Promise.allSettled([a.writePending(ordinaryTarget,ordinaryStart()),b.writePending(ordinaryTarget,ordinaryProgress())]);
 assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(result.filter(r=>r.status==='rejected'&&/PENDING_CONFLICT/.test(r.reason.message)).length,1);
 assert.equal(store.data.size,1);assert.ok([ordinaryStart().type,ordinaryProgress().type].includes((await a.readPending(ordinaryTarget)).type));
});
test('EX92C rejects wrong scope, dated execution, credential fields, and non-JSON before any write',async()=>{
 const store=memory(),journal=ordinaryJournal(store);
 for(const mutate of [c=>c.clientId=other,c=>c.payload.progressSnapshot.sessionId=other,c=>c.payload.progressSnapshot.occurrenceId=other,c=>c.payload.progressSnapshot.revision=3,c=>c.payload.accessToken='synthetic',c=>c.payload.extra=undefined]){
  const c=ordinaryProgress();mutate(c);await assert.rejects(journal.writePending(ordinaryTarget,c),/COMMAND_INVALID|COMMAND_SCOPE_MISMATCH|CREDENTIAL_FIELD|SNAPSHOT_NOT_JSON/);
 }
 assert.equal(store.data.size,0);
});
test('EX92C captures caller input before asynchronous storage and fences authorization epoch',async()=>{
 const store=memory(),journal=ordinaryJournal(store);const target={...ordinaryTarget},c=ordinaryProgress(),expected=structuredClone(c);
 const pending=journal.writePending(target,c);target.sessionId=other;c.payload.preparationResults[0].reps=99;
 await pending;assert.deepEqual(await journal.readPending(ordinaryTarget),expected);
 let epoch='auth-1';const changed=ordinaryJournal(store,{getScope:()=>({...ordinaryContext(),epoch})});
 const get=store.get;store.get=async k=>{const v=await get(k);epoch='auth-2';return v;};
 await assert.rejects(changed.readPending(ordinaryTarget),/ACCESS_RETIRED/);
});
test('EX92C owner lock after atomic commit cannot claim success; record remains recoverable',async()=>{
 const store=memory(),v=makeVault();await v.unlock(phrase);const journal=ordinaryJournal(store,{vault:v});
 const put=store.putIfAbsent;store.putIfAbsent=async(k,cipher)=>{const won=await put(k,cipher);v.lock();return won;};
 await assert.rejects(journal.writePending(ordinaryTarget,ordinaryStart()),/KEY_RETIRED/);
 await v.unlock(phrase);assert.deepEqual(await journal.readPending(ordinaryTarget),ordinaryStart());v.destroy();
});
test('EX92C wrong key and tampering never replace ciphertext; false durability fails',async()=>{
 const store=memory(),journal=ordinaryJournal(store);await journal.writePending(ordinaryTarget,ordinaryStart());
 const bad=makeVault();await bad.unlock('another synthetic recovery phrase only');
 await assert.rejects(ordinaryJournal(store,{vault:bad}).readPending(ordinaryTarget),/AUTHENTICATION_FAILED/);bad.destroy();
 const [key,raw]=[...store.data][0],wrapper=JSON.parse(raw);wrapper.data=(wrapper.data[0]==='A'?'B':'A')+wrapper.data.slice(1);
 const tampered=JSON.stringify(wrapper);store.data.set(key,tampered);
 await assert.rejects(journal.writePending(ordinaryTarget,ordinaryStart()),/AUTHENTICATION_FAILED/);assert.equal(store.data.get(key),tampered);
 const fake=memory();fake.putIfAbsent=async()=>true;await assert.rejects(ordinaryJournal(fake).writePending(ordinaryTarget,ordinaryStart()),/PERSISTENCE_UNVERIFIED/);
});


test('EX93C manifest preserves multiple sessions and prevents operation ID reuse',async()=>{
 const store=memory(),journal=ordinaryJournal(store,{getScope:()=>scope});
 let scope=ordinaryContext();await journal.writePending(ordinaryTarget,ordinaryStart());
 const second={...ordinaryTarget,sessionId:other};scope={...scope,...second};
 const cmd=ordinaryStart();cmd.entityId=other;
 await assert.rejects(journal.writePending(second,cmd),/PENDING_CONFLICT/);
 cmd.operationId=ordinaryExec;await journal.writePending(second,cmd);
 assert.equal(store.data.size,1);assert.deepEqual(await journal.readPending(second),cmd);
 scope=ordinaryContext();assert.deepEqual(await journal.readPending(ordinaryTarget),ordinaryStart());
});
test('EX93C owner privacy sees ciphertext without key; generic cleanup preserves pending data',async()=>{
 const store=memory(),journal=ordinaryJournal(store);const scope=()=>({ownerId,projectRef,epoch:'auth-1',authorized:true});
 const privacy=createStagedOrdinaryJournalPrivacy({ownerId,projectRef,store,getOwnerScope:scope,cryptoImpl:webcrypto});
 assert.deepEqual(await privacy.inspectPending(),{present:false,countKnown:false});
 await journal.writePending(ordinaryTarget,ordinaryStart());
 const before=[...store.data];assert.deepEqual(await privacy.inspectPending(),{present:true,countKnown:false});
 assert.equal(await privacy.clearOwner(),false);assert.deepEqual([...store.data],before);
});
test('EX93C owner privacy epoch change during inspection rejects stale result',async()=>{
 const store=memory();let epoch='one';
 const privacy=createStagedOrdinaryJournalPrivacy({ownerId,projectRef,store,getOwnerScope:()=>({ownerId,projectRef,epoch,authorized:true}),cryptoImpl:webcrypto});
 const read=store.get;store.get=async k=>{const value=await read(k);epoch='two';return value;};
 await assert.rejects(privacy.inspectPending(),/ACCESS_RETIRED/);
});
test('EX93C dispatch lease fences lock and same-phrase re-unlock',async()=>{
 const store=memory(),v=makeVault();await v.unlock(phrase);
 const journal=ordinaryJournal(store,{vault:v});const lease=journal.acquireDispatchLease(ordinaryTarget);
 lease.assertCurrent();v.lock();await v.unlock(phrase);
 assert.throws(()=>lease.assertCurrent(),/KEY_RETIRED/);journal.acquireDispatchLease(ordinaryTarget).assertCurrent();v.destroy();
});


test('EX93C privacy blocks all generic cleanup before any other store is cleared',async()=>{
 const calls=[];const opts=privacyTargets();
 for(const name of ['operations','drafts','recovery','telemetry','wearables','sessionTemplates','productivity']){
  opts[name]={...opts[name],clearOwner:async()=>{calls.push(name);return true;}};
 }
 opts.clearPreferences=async()=>{calls.push('preferences');return true;};
 for(const present of [false,true]){
  const ordinaryJournal={inspectPending:async()=>({present,countKnown:false}),clearOwner:async()=>false};
  const summary=await inspectOwnerDeviceData({...opts,ordinaryJournal});
  assert.equal(summary.inspectionComplete,false);
  assert.ok(summary.inspectionFailures.some(x=>x.code==='M26_DEVICE_ORDINARY_JOURNAL_COUNT_UNKNOWN'));
  const result=await clearOwnerDeviceData({...opts,ordinaryJournal});
  assert.equal(result.ok,false);assert.equal(result.attempted,1);assert.deepEqual(result.cleared,[]);
  assert.deepEqual(calls,[]);
 }
});
test('EX93C previously staged slot is never overwritten or silently treated as empty',async()=>{
 const store=memory(),journal=ordinaryJournal(store);
 const scope=['IBERFIT','EX92C','ordinary-command','v1',projectRef,ownerId,ordinaryTarget.clientId,ordinaryTarget.sessionId].join('|');
 const bytes=new Uint8Array(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(scope)));
 const key='m26:occurrence:v1:'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 store.data.set(key,'synthetic legacy ciphertext placeholder');
 const before=[...store.data];
 await assert.rejects(journal.readPending(ordinaryTarget),/LEGACY_STAGED_RECORD/);
 await assert.rejects(journal.writePending(ordinaryTarget,ordinaryStart()),/LEGACY_STAGED_RECORD/);
 assert.deepEqual([...store.data],before);
});

test('EX94B journal accepts canonical cliente role but still retires an existing lease on role change',async()=>{
 const store=memory();let role='cliente';
 const journal=ordinaryJournal(store,{getScope:()=>({...ordinaryContext(),role})});
 const lease=journal.acquireDispatchLease(ordinaryTarget);
 await journal.writePending(ordinaryTarget,ordinaryStart());
 assert.deepEqual(await journal.readPending(ordinaryTarget),ordinaryStart());
 role='client';assert.throws(()=>lease.assertCurrent(),/ACCESS_RETIRED/);
 assert.deepEqual(await journal.readPending(ordinaryTarget),ordinaryStart());
 role='admin';await assert.rejects(journal.readPending(ordinaryTarget),/ACCESS_RETIRED/);
});
