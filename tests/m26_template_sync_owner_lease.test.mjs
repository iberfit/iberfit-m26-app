import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
const start=source.indexOf('  function templateWorkspaceComparable(');
const end=source.indexOf('  function loadCurrentSessionTemplate(',start);
test.before(()=>{assert.ok(start>=0&&end>start);});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const makeRepository=initial=>{
  let value={schemaVersion:1,templates:initial.map(id=>({id})),remoteRevision:0};
  let writes=0;
  return {
    workspace:()=>structuredClone(value), list:()=>value.templates,
    replaceWorkspace(next,{remoteRevision}){writes++;value={...structuredClone(next),remoteRevision};return this.workspace();},
    mergeWorkspace(next,{remoteRevision}){return this.replaceWorkspace({...next,templates:[...new Map([...value.templates,...next.templates].map(x=>[x.id,x])).values()]},{remoteRevision});},
    save(name){value.templates.push({id:name});return {name,version:1};},
    get writes(){return writes;},
  };
};
function fixture({read,write,refresh=async()=>{}}){
  const a=makeRepository(['local']),b=makeRepository(['other']);
  const leaseA={},leaseB={};
  const ctx={session:{user:{id:'a'},lease:leaseA},sessionTemplateRepository:a,
    actor:{id:'a',role:'coach'},sessionUi:{draft:{},actionState:{}},
    runtime:{enabled:true},draftOnline:()=>true,SESSION_TEMPLATE_ROLES:new Set(['coach','admin']),
    hydrationLeaseFor:s=>s?.lease,store:{getSessionActorSnapshot:()=>({identity:ctx.actor})},
    transport:{getSessionTemplateWorkspace:read,upsertSessionTemplateWorkspace:write},
    refreshSessionIfNeeded:refresh,currentToken:()=>ctx.session.user.id,render:()=>{},
    withAuthOperationTimeout:fn=>fn(),SESSION_TEMPLATE_SYNC_TIMEOUT_MS:1000,reportSoftDiagnostic:()=>{}};
  const api=runInNewContext(source.slice(start,end)+'\n({syncSessionTemplateWorkspace,saveCurrentSessionTemplate})',ctx);
  return {api,a,b,ctx,switchOwner(){ctx.session={user:{id:'b'},lease:leaseB};ctx.actor={id:'b',role:'coach'};ctx.sessionTemplateRepository=b;ctx.sessionUi={draft:{},actionState:{}};}};
}
test('template sync rejects owner change during token refresh before any network read',async()=>{
  const gate=deferred(),entered=deferred();let reads=0;
  const f=fixture({refresh:()=>{entered.resolve();return gate.promise;},read:async()=>{reads++;}});
  const pending=f.api.syncSessionTemplateWorkspace();await entered.promise;f.switchOwner();gate.resolve();
  await assert.rejects(pending,/STALE_SCOPE/);assert.equal(reads,0);assert.equal(f.b.writes,0);
});
test('template sync rejects delayed read after account change before local or remote mutation',async()=>{
  const gate=deferred(),entered=deferred();let sends=0;
  const f=fixture({read:()=>{entered.resolve();return gate.promise;},write:async()=>{sends++;}});
  const pending=f.api.syncSessionTemplateWorkspace();await entered.promise;f.switchOwner();
  gate.resolve({found:false});await assert.rejects(pending,/STALE_SCOPE/);
  assert.equal(f.a.writes,0);assert.equal(f.b.writes,0);assert.equal(sends,0);
});
test('template sync preserves a local edit made while waiting for ACK and serializes subsequent sync',async()=>{
  const gate=deferred(),entered=deferred();let reads=0,sends=0;
  const f=fixture({read:async()=>{reads++;return {found:false};},write:async(_token,{workspace})=>{
    sends++;if(sends===1){entered.resolve();await gate.promise;}return {workspace,revision:sends};}});
  const first=f.api.syncSessionTemplateWorkspace();await entered.promise;
  f.a.save('new');const second=f.api.syncSessionTemplateWorkspace();
  assert.equal(reads,1);gate.resolve();await first;await second;
  assert.deepEqual(f.a.workspace().templates.map(x=>x.id).sort((a,b)=>a.localeCompare(b)),['local','new']);
  assert.equal(sends,2);
});
test('late save failure does not write status into another account editor',async()=>{
  const gate=deferred(),entered=deferred();
  const f=fixture({read:()=>{entered.resolve();return gate.promise;}});
  const pending=f.api.saveCurrentSessionTemplate('saved');await entered.promise;f.switchOwner();gate.resolve({found:false});
  await pending;assert.deepEqual(f.ctx.sessionUi.actionState,{});assert.equal(f.b.writes,0);
});
