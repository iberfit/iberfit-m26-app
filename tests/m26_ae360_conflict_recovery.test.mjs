import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryEngagementDraftRepository} from '../src/m26/engagement/activity-drafts.js';
import {planningDraftScope,listPlanningDrafts} from '../src/m26/workflows/planning-draft-safety.js';
import {
  conflictRecoveryScope,createConflictRecoveryValue,listConflictRecoveries,removeConflictRecovery,
  DRAFT_CONFLICT_RECOVERY_TTL_MS,DRAFT_CONFLICT_RECOVERY_MAX_PER_KIND,
} from '../src/m26/workflows/draft-conflict-recovery.js';
import fs from 'node:fs';

const owner='coach-1',client='client-1';
const plan=(id,goal)=>({id,clientId:client,name:'Ciclo',goal});

async function saveRecovery(repo,{id,sourceId='cycle-1',goal='Pendiente',kind='planning',now=1_800_000_000_000}={}){
  const recoveryId=id||`recovery-${Math.random().toString(36).slice(2,10)}`;
  const sourceScope=kind==='planning'?planningDraftScope(sourceId):`report-approval-${sourceId}`;
  const value=createConflictRecoveryValue({kind,sourceScope,clientId:client,draft:plan(sourceId,goal),recoveryId,now});
  return repo.saveObserved(client,conflictRecoveryScope(recoveryId),undefined,value);
}

test('AE360 conflict recovery is isolated from the ordinary planning draft picker',async()=>{
  const repo=createMemoryEngagementDraftRepository({ownerId:owner});
  await repo.save(client,planningDraftScope('cycle-1'),plan('cycle-1','Canonical'));
  await saveRecovery(repo,{id:'recovery-1',goal:'Local conflicting edit'});
  const ordinary=await listPlanningDrafts(repo,client);
  const recoveries=await listConflictRecoveries(repo,client,'planning',{now:1_800_000_000_100});
  assert.equal(ordinary.length,1);
  assert.equal(ordinary[0].value.goal,'Canonical');
  assert.equal(recoveries.length,1);
  assert.equal(recoveries[0].value.draft.goal,'Local conflicting edit');
  assert.equal(recoveries[0].value.sourceEntityId,'cycle-1');
});

test('AE360 recovery keeps only a bounded recent set and retires expired snapshots exactly',async()=>{
  const repo=createMemoryEngagementDraftRepository({ownerId:owner});
  const now=1_800_000_000_000;
  await saveRecovery(repo,{id:'expired',goal:'Expired',now:now-DRAFT_CONFLICT_RECOVERY_TTL_MS-10});
  for(let i=0;i<5;i++)await saveRecovery(repo,{id:`recent-${i}`,sourceId:`cycle-${i}`,goal:`G${i}`,now:now+i});
  const recoveries=await listConflictRecoveries(repo,client,'planning',{now:now+100});
  assert.equal(recoveries.length,DRAFT_CONFLICT_RECOVERY_MAX_PER_KIND);
  assert.deepEqual(recoveries.map(r=>r.value.draft.goal),['G4','G3','G2']);
  const all=await repo.list(client);
  assert.equal(all.filter(r=>String(r.scope).startsWith('draft-recovery-')).length,DRAFT_CONFLICT_RECOVERY_MAX_PER_KIND);
});

test('AE360 stale recovery receipt cannot delete a newer recovery write',async()=>{
  const repo=createMemoryEngagementDraftRepository({ownerId:owner});
  const first=await saveRecovery(repo,{id:'same-recovery',goal:'First'});
  const nextValue=createConflictRecoveryValue({kind:'planning',sourceScope:planningDraftScope('cycle-1'),clientId:client,draft:plan('cycle-1','Second'),recoveryId:'same-recovery',now:1_800_000_000_200,createdAt:first.value.createdAt});
  const second=await repo.saveIfEqual(client,first.scope,first,nextValue);
  await assert.rejects(()=>removeConflictRecovery(repo,client,first),/M26_PROPOSAL_DRAFT_CONFLICT/);
  assert.equal((await repo.load(client,first.scope)).value.draft.goal,'Second');
  await removeConflictRecovery(repo,client,second);
  assert.equal(await repo.load(client,first.scope),undefined);
});

test('AE360 malformed recovery identity is rejected without touching another client',async()=>{
  const repo=createMemoryEngagementDraftRepository({ownerId:owner});
  await assert.rejects(()=>saveRecovery(repo,{id:'bad/recovery'}),/M26_DRAFT_RECOVERY_ID_INVALID/);
  await assert.rejects(()=>listConflictRecoveries(repo,'../client','planning'),/M26_DRAFT_RECOVERY_CLIENT_INVALID/);
});

test('AE360 workflow exposes contextual recovery without auto merge or publication',()=>{
  const workflow=fs.readFileSync(new URL('../src/m26/app/workflow-controller.js',import.meta.url),'utf8');
  const route=fs.readFileSync(new URL('../src/m26/modules/route-render.js',import.meta.url),'utf8');
  assert.match(workflow,/persistConflictRecovery\(/);
  assert.match(workflow,/listConflictRecoveries\(/);
  assert.match(workflow,/removeConflictRecovery\(/);
  assert.match(workflow,/data-draft-recovery-action/);
  assert.match(workflow,/async function snapshotConflictRecoveries\(\)/);
  assert.match(workflow,/const isCurrent=draftReadFence\(form\);\s*const records=await listConflictRecoveries/);
  assert.match(workflow,/if\(!isCurrent\(\)\)return;/);
  assert.match(workflow,/const tasks=\[conflictSnapshots\]/);
  assert.match(workflow,/async function flushLocalDrafts\(\)\{[^}]*const conflictSnapshots=snapshotConflictRecoveries\(\);/);
  assert.match(route,/data-draft-recovery-action="restore-draft-recovery"/);
  assert.match(route,/data-draft-recovery-action="discard-draft-recovery"/);
  assert.match(workflow,/reviewAccepted:false/);
  assert.match(route,/data-draft-recovery-prompt/);
  assert.match(route,/Recuperar como copia privada/);
  assert.match(route,/Descartar recuperación/);
  assert.doesNotMatch(workflow,/mergeConflictRecovery|publishConflictRecovery|commandBus\.execute\([^)]*recovery/);
});
