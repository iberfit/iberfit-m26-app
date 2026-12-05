import test from 'node:test';
import assert from 'node:assert/strict';
import {compactQaCoachArchive,expandQaCoachArchive,__qaCoachArchiveInternals as I} from '../src/m26/domain/qa-coach-archive-compact.js';
import {assertProductionSnapshot,stateFromBootstrap} from '../src/m26/production-state.js';
const client='11111111-1111-4111-8111-111111111111',owner='22222222-2222-4222-8222-222222222222';
function fixture(){
 const plan=Array.from({length:40},(_,i)=>({exerciseId:'exercise-'+i,sets:Array.from({length:8},(_,j)=>({reps:j+1,loadKg:15+i,notes:'verified original plan and execution details'}))}));
 const body={clientId:client,planSnapshot:{blocks:plan},progressSnapshot:{queue:plan,results:plan}};
 return {environment:{mode:'QA'},user:{id:owner,role:'coach'},canary:{active:true,scope:'allowlist'},data:{clients:[{id:client}],m26Entities:[],sessionExecutions:[],sessions:[],reports:[],checkins:[],domainEvents:Array.from({length:480},(_,i)=>({id:i+1,client_id:client,details:{body,record:i},created_at:'2026-11-01T12:00:00Z'}))},remoteRevisions:{}};
}
const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
test('large verified archive retains every record, exact nested payloads and the existing 20 MB wire cap',()=>{
 const source=fixture(),before=bytes(source);
 assert.ok(before>20_000_000,'fixture must reproduce the actual rejected bootstrap size');
 assert.throws(()=>assertProductionSnapshot(source),/M26_BOOTSTRAP_TOO_LARGE/u);
 const packed=compactQaCoachArchive(source);
 assert.ok(packed.data[I.MARK]);assert.ok(bytes(packed)<20_000_000);
 assert.ok(bytes(packed)<before*0.4);
 assert.doesNotThrow(()=>assertProductionSnapshot(packed));
 const restored=expandQaCoachArchive(packed);
 assert.deepEqual(restored,source);
 assert.equal(restored.data.domainEvents.length,480);
 assert.notStrictEqual(restored.data.domainEvents[0].details.body,restored.data.domainEvents[1].details.body);
 const state=stateFromBootstrap(packed);
 assert.deepEqual(state.collections.domainEvents,source.data.domainEvents);
 assert.equal(source.data.domainEvents.length,480);
});
test('ordinary snapshots and PROD/Client/Admin roles never use the QA archive codec',()=>{
 const small=fixture();small.data.domainEvents=small.data.domainEvents.slice(0,1);
 assert.strictEqual(compactQaCoachArchive(small),small);
 for(const changes of [{environment:{mode:'PRODUCTION'}},{user:{id:owner,role:'client'}},{user:{id:owner,role:'admin'}},{canary:{active:true,scope:'public'}}]){
  const other={...small,...changes};assert.strictEqual(compactQaCoachArchive(other),other);
  const malicious={...other,data:{...other.data,[I.MARK]:{version:1,nodes:[null],roots:{domainEvents:0}},domainEvents:[]}};
  assert.throws(()=>expandQaCoachArchive(malicious),/QA_COACH_ARCHIVE_DAG_INVALID/u);
 }
});
function smallPacket(nodes,roots={domainEvents:nodes.length-1}){
 const x=fixture();x.data.domainEvents=[];x.data[I.MARK]={version:1,nodes,roots};return x;
}
test('untrusted packets reject forward references, prototype keys, duplicate keys, malformed roots and oversized reconstruction',()=>{
 for(const nodes of [[[0,0]],['__proto__',null,[1,0,1],[0,2]],['id',1,2,[1,0,1,0,2],[0,3]],['id',[0,9]]]){
  assert.throws(()=>expandQaCoachArchive(smallPacket(nodes)),/QA_COACH_ARCHIVE_DAG_INVALID/u);
 }
 const nodes=['a'.repeat(4096)];
 for(let i=1;i<20;i++)nodes.push([0,i-1,i-1]);
 assert.throws(()=>expandQaCoachArchive(smallPacket(nodes)),/QA_COACH_ARCHIVE_DAG_BUDGET/u);
 assert.throws(()=>expandQaCoachArchive(smallPacket([null,[0,0]],{clients:1})),/QA_COACH_ARCHIVE_DAG_INVALID/u);
 const x=smallPacket([null,[0,0]]);x.data.domainEvents=[{id:'not empty'}];
 assert.throws(()=>expandQaCoachArchive(x),/QA_COACH_ARCHIVE_DAG_INVALID/u);
});
