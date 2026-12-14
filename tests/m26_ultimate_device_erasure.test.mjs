import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createEngagementDraftRepository} from '../src/m26/engagement/activity-drafts.js';
import {createMemoryKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {clearOwnerDeviceData} from '../src/m26/privacy/device-data.js';

function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
for(const mode of ['save','saveObserved','saveIfEqual'])test(`explicit device erasure drains accepted ${mode} and rejects late writes`,async()=>{
  const memory=createMemoryKeyValueStore(),gate=deferred(),started=deferred();
  const storage={...memory,set:async(...args)=>{started.resolve();await gate.promise;return memory.set(...args);},setIfEqual:async(...args)=>{started.resolve();await gate.promise;return memory.setIfEqual(...args);}};
  const a=createEngagementDraftRepository({ownerId:'a',storage}),b=createEngagementDraftRepository({ownerId:'b',storage:memory});
  await b.save('client','plan',{value:9});
  const write=mode==='save'?a.save('client','plan',{value:1}):a[mode]('client','plan',undefined,{value:1});
  await started.promise;
  let cleared=false;const clearing=a.clearOwner().then(()=>{cleared=true;});
  await assert.rejects(a.save('client','later',{value:2}),/REPOSITORY_RETIRED/);
  await assert.rejects(a.saveObserved('client','later',undefined,{value:2}),/REPOSITORY_RETIRED/);
  await assert.rejects(a.saveIfEqual('client','later',undefined,{value:2}),/REPOSITORY_RETIRED/);
  assert.equal(cleared,false);gate.resolve();await write;await clearing;
  assert.deepEqual(await a.list(),[]);assert.equal((await b.list()).length,1);
  const fresh=createEngagementDraftRepository({ownerId:'a',storage:memory});await fresh.save('client','new',{value:3});assert.equal((await fresh.list()).length,1);
});

test('failed accepted write does not prevent explicit erasure or reactivate repository',async()=>{
  const memory=createMemoryKeyValueStore(),gate=deferred();
  const a=createEngagementDraftRepository({ownerId:'a',storage:{...memory,set:async()=>{await gate.promise;throw Error('failed');}}});
  const write=a.save('client','plan',{});const failure=assert.rejects(write,/failed/);const clearing=a.clearOwner();gate.resolve();await failure;await clearing;
  await assert.rejects(a.save('client','plan',{}),/REPOSITORY_RETIRED/);
});

test('clear refuses retired session before touching any adapter',async()=>{
  let calls=0;const result=await clearOwnerDeviceData({operations:{clearOwner:()=>{calls++;}},isCurrent:()=>false});
  assert.equal(result.ok,false);assert.equal(calls,0);assert.equal(result.failures[0].code,'M26_DEVICE_CLEAR_OWNER_CHANGED');
});

test('clear stops dispatching new destructive operations if session changes mid-clear',async()=>{
  let current=true;const gate=deferred(),started=deferred(),calls=[];
  const clearing=clearOwnerDeviceData({operations:{clearOwner:async()=>{calls.push('operations');started.resolve();await gate.promise;}},drafts:{clearOwner:()=>calls.push('drafts')},isCurrent:()=>current});
  await started.promise;current=false;gate.resolve();const result=await clearing;
  assert.deepEqual(calls,['operations']);assert.equal(result.ok,false);assert.deepEqual(result.cleared,['operations']);assert.equal(result.failures[0].code,'M26_DEVICE_CLEAR_OWNER_CHANGED');
});

test('application captures adapters and checks lease before confirmation, erasure and logout',()=>{
  const app=readFileSync('src/m26/app/application.js','utf8');const source=app.slice(app.indexOf('async function onLogoutAndClearDevice(){'),app.indexOf('function destroyControllers('));
  assert.match(source,/const targets=\{operations:operationRepository,drafts:draftRepository/);
  assert.match(source,/hydrationLeaseFor\(session\)===ownerLease&&workflow===ownerWorkflow&&draftRepository===targets\.drafts/);
  assert.match(source,/await workflow\?\.flushLocalDrafts\?\.\(\);\s*if\(!isCurrent\(\)\)return false;\s*const summary=await inspectOwnerDeviceData\(targets\);\s*if\(!isCurrent\(\)\)return false;/);
  assert.match(source,/if\(!accepted\|\|!isCurrent\(\)\)return false;\s*const cleared=await clearOwnerDeviceData\(\{\s*\.\.\.targets,isCurrent,/);
  assert.match(source,/if\(!isCurrent\(\)\)return false;\s*const token=currentToken\(\);\s*finishLogout\(/);
});

test('session change during last adapter never reports a fully confirmed erasure',async()=>{
  let current=true;const target={clearOwner:()=>true};
  const result=await clearOwnerDeviceData({operations:target,drafts:target,recovery:target,telemetry:target,wearables:target,sessionTemplates:target,productivity:target,clearPreferences:()=>{current=false;return true;},isCurrent:()=>current});
  assert.equal(result.cleared.length,8);assert.equal(result.ok,false);assert.equal(result.failures[0].code,'M26_DEVICE_CLEAR_OWNER_CHANGED');
});
