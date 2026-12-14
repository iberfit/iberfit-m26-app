import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngagementDraftRepository,createMemoryEngagementDraftRepository,createObservedDraftEditor} from '../src/m26/engagement/activity-drafts.js';
import {createBrowserKeyValueStore,createMemoryKeyValueStore} from '../src/m26/platform/key-value-store.js';
const client='client-1',scope='planning-cycle-c1',draft=goal=>({id:'c1',clientId:client,goal});
function setup(){const storage=createMemoryKeyValueStore();const a=createEngagementDraftRepository({ownerId:'coach',storage}),b=createEngagementDraftRepository({ownerId:'coach',storage});return {a,b,editor:createObservedDraftEditor(a),form:{}};}

test('an editor cannot silently rebase on a record changed since its explicit restoration',async()=>{
  const {a,b,editor,form}=setup();const original=await a.save(client,scope,draft('Original'));
  editor.observe(form,client,scope,original);const other=await b.save(client,scope,draft('Other tab'));
  await assert.rejects(()=>editor.save(form,client,scope,draft('My edit')), /M26_DRAFT_LOCAL_CONFLICT/);
  assert.deepEqual(await a.load(client,scope),other);
  await assert.rejects(()=>editor.save(form,client,scope,draft('Still editing')), /M26_DRAFT_LOCAL_CONFLICT/);
  editor.observe(form,client,scope,other);
  const next=await editor.save(form,client,scope,draft('Reviewed change'));
  assert.deepEqual(await a.load(client,scope),next);
});
test('ordinary successive autosaves advance their own exact receipt',async()=>{
  const {a,editor,form}=setup();await editor.save(form,client,scope,draft('First'));await editor.save(form,client,scope,draft('Second'));
  assert.equal((await a.load(client,scope)).value.goal,'Second');
});
test('new editor does not overwrite an existing draft that was never restored',async()=>{
  const {a,editor,form}=setup();const existing=await a.save(client,scope,draft('Unseen'));
  await assert.rejects(()=>editor.save(form,client,scope,draft('New editor')),/CONFLICT/);
  assert.deepEqual(await a.load(client,scope),existing);
});
test('a legacy receipt only authorizes creating an absent canonical key',async()=>{
  const {a,b,editor,form}=setup();const legacy=await a.save(client,'planning-cycle',draft('Legacy'));
  editor.observe(form,client,scope,legacy);const newer=await b.save(client,scope,draft('New canonical'));
  await assert.rejects(()=>editor.save(form,client,scope,draft('Old editor')),/CONFLICT/);
  assert.deepEqual(await a.load(client,scope),newer);assert.deepEqual(await a.load(client,'planning-cycle'),legacy);
});
test('exact cleanup and recreation permit later edits without reusing a removed receipt',async()=>{
  const {a,editor,form}=setup();const prior=await editor.save(form,client,scope,draft('Before ACK'));
  await a.removeIfEqual(client,scope,prior);editor.observe(form,client,scope,undefined);
  await editor.save(form,client,scope,draft('After ACK'));assert.equal((await a.load(client,scope)).value.goal,'After ACK');
});
test('receipt is isolated by client, entity and form and cloned against mutation',async()=>{
  const {a,editor,form}=setup();const original=await a.save(client,scope,draft('Initial'));editor.observe(form,client,scope,original);original.value.goal='Mutated in caller';
  await assert.rejects(()=>editor.save({},client,scope,draft('Different editor')),/CONFLICT/);
  await editor.save(form,client,scope,draft('Correct form'));
  const other=await a.save('client-2',scope,{id:'c1',clientId:'client-2',goal:'Another client'});
  await assert.rejects(()=>editor.save(form,'client-2',scope,{id:'c1',clientId:'client-2',goal:'Wrong baseline'}),/CONFLICT/);
  assert.deepEqual(await a.load('client-2',scope),other);
});
test('foreign identity under a valid key cannot be replaced by a new editor',async()=>{
  const storage=createMemoryKeyValueStore();const repo=createEngagementDraftRepository({ownerId:'coach',storage});
  const key='m26:engagement-draft:coach:'+client+':'+scope,foreign={ownerId:'another',clientId:client,scope,value:draft('Foreign')};await storage.set(key,foreign);
  assert.equal(await repo.load(client,scope),undefined);await assert.rejects(()=>repo.saveObserved(client,scope,undefined,draft('Mine')),/CONFLICT/);assert.deepEqual(await storage.get(key),foreign);
});
test('missing persistence remains a storage failure, not a definitive concurrent conflict',async()=>{
  const storage=createBrowserKeyValueStore({indexedDBImpl:null,sessionStorageImpl:null});const repo=createEngagementDraftRepository({ownerId:'coach',storage});
  await assert.rejects(()=>repo.saveObserved(client,scope,undefined,draft('First')),/M26_STORAGE_PERSISTENCE_FAILED/);
});
test('same-tab storage fallback permits exact ordinary autosaves while primary is unavailable',async()=>{
  const m=new Map(),ss={get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};
  const storage=createBrowserKeyValueStore({indexedDBImpl:{open(){return {};}},sessionStorageImpl:ss,primaryDeadlineMs:25});const repo=createEngagementDraftRepository({ownerId:'coach',storage});const editor=createObservedDraftEditor(repo),form={};
  await editor.save(form,client,scope,draft('First'));await editor.save(form,client,scope,draft('Second'));
  assert.equal((await repo.load(client,scope)).value.goal,'Second');
  await assert.rejects(()=>createObservedDraftEditor(repo).save({},client,scope,draft('Unseen')),/CONFLICT/);
});
