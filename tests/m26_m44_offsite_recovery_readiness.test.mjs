import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateM44OffsiteRecovery,
  EXPECTED_WORKFLOW_NAME,
  EXPECTED_WORKFLOW_PATH,
} from '../scripts/data-safety/check_m44_offsite_recovery_readiness.mjs';

const NOW=Date.parse('2026-10-17T01:10:00Z');
const RUN_ID=38888628869;
const SHA='48d4ae327272ab2016cd0298788aa0af8981a63a';
const job=(name,extra={})=>({
  id:extra.id||100,
  run_id:RUN_ID,
  run_attempt:extra.run_attempt??(name==='m44-prod-db-storage-encrypted-backup-and-restore'?2:1),
  workflow_name:EXPECTED_WORKFLOW_NAME,
  head_branch:'canary/rc74-4',
  head_sha:SHA,
  status:'completed',
  conclusion:'success',
  started_at:'2026-10-17T00:22:53Z',
  completed_at:'2026-10-17T00:24:47Z',
  name,
  steps:(extra.steps||[]).map((step)=>({...step})),
});
const requiredSteps=[
  'Fail closed if protected production backup credentials are unavailable',
  'Export complete PG17 DB and all Storage object bytes to ephemeral private workspace',
  'Encrypt authenticated recovery archive before any upload',
  'Reopen ciphertext and verify restored Storage bytes in isolated workspace',
  'Publish verified encrypted archive for immediate private-drive transfer',
  'Fail closed on real backend RLS or rollback after preserving backup',
  'Remove all temporary plaintext and ciphertext from runner',
].map((name)=>({name,status:'completed',conclusion:'success'}));

function fixture(){
  return {
    run:{
      id:RUN_ID,name:EXPECTED_WORKFLOW_NAME,path:EXPECTED_WORKFLOW_PATH,event:'push',
      status:'completed',conclusion:'success',head_branch:'canary/rc74-4',head_sha:SHA,
      run_attempt:2,created_at:'2026-10-16T10:39:07Z',updated_at:'2026-10-17T00:24:48Z',
    },
    jobs:{jobs:[
      job('m44-encrypted-archive-and-storage-contract',{id:101}),
      job('m44-synthetic-postgresql17-restore-proof',{id:102}),
      job('m44-prod-db-storage-encrypted-backup-and-restore',{id:103,steps:requiredSteps}),
    ]},
    artifacts:{artifacts:[{
      id:12083431361,
      name:'iberfit-prod-ciphertext-'+RUN_ID,
      size_in_bytes:32143146,
      expired:false,
      created_at:'2026-10-17T00:24:44Z',
      expires_at:'2026-10-18T00:24:42Z',
      digest:'sha256:10b94c374291e593423cd3f5a9eacbc191a0f05427fb6d6db6a817ba322ec589',
      workflow_run:{id:RUN_ID,head_branch:'canary/rc74-4',head_sha:SHA},
    }]},
  };
}

test('accepts a fresh restore-tested encrypted PROD DB+Storage recovery proof',()=>{
  const x=fixture();
  const result=evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW});
  assert.equal(result.ok,true);
  assert.equal(result.restoreTestVerified,true);
  assert.equal(result.productionMigrationApproved,true);
  assert.equal(result.platformRecoveryVerified,false);
  assert.equal(result.recoveryAuthority,'INDEPENDENT_ENCRYPTED_DB_STORAGE_RESTORE');
  assert.equal(result.artifactBytes,32143146);
});

test('rejects stale or future offsite evidence',()=>{
  const stale=fixture();
  assert.throws(
    ()=>evaluateM44OffsiteRecovery(stale.run,stale.jobs,stale.artifacts,{nowMs:Date.parse('2026-10-17T03:00:00Z')}),
    /M44_OFFSITE_RUN_TOO_OLD|M44_OFFSITE_PROD_JOB_TOO_OLD|M44_OFFSITE_ARTIFACT_TOO_OLD/,
  );
  const future=fixture();
  future.run.updated_at='2026-10-17T03:00:00Z';
  assert.throws(
    ()=>evaluateM44OffsiteRecovery(future.run,future.jobs,future.artifacts,{nowMs:NOW}),
    /M44_OFFSITE_RUN_TIMESTAMP_IN_FUTURE/,
  );
});

test('rejects wrong workflow branch event or failed run',()=>{
  for(const mutate of [
    (x)=>{x.run.name='Other';},
    (x)=>{x.run.path='.github/workflows/other.yml';},
    (x)=>{x.run.head_branch='main';},
    (x)=>{x.run.event='pull_request';},
    (x)=>{x.run.conclusion='failure';},
  ]){
    const x=fixture();mutate(x);
    assert.throws(()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}));
  }
});

test('rejects any missing failed or mismatched required job/restore step',()=>{
  const missingJob=fixture();
  missingJob.jobs.jobs=missingJob.jobs.jobs.slice(1);
  assert.throws(()=>evaluateM44OffsiteRecovery(missingJob.run,missingJob.jobs,missingJob.artifacts,{nowMs:NOW}),/REQUIRED_JOB/);

  const failedStep=fixture();
  const prod=failedStep.jobs.jobs.find((x)=>x.name==='m44-prod-db-storage-encrypted-backup-and-restore');
  prod.steps[3]={...prod.steps[3],conclusion:'failure'};
  assert.throws(()=>evaluateM44OffsiteRecovery(failedStep.run,failedStep.jobs,failedStep.artifacts,{nowMs:NOW}),/REQUIRED_STEP/);

  const wrongSha=fixture();
  wrongSha.jobs.jobs[0].head_sha='0'.repeat(40);
  assert.throws(()=>evaluateM44OffsiteRecovery(wrongSha.run,wrongSha.jobs,wrongSha.artifacts,{nowMs:NOW}),/JOB_SHA_MISMATCH/);
});

test('rejects expired malformed implausible or wrong-run ciphertext artifacts',()=>{
  const cases=[
    (x)=>{x.artifacts.artifacts[0].expired=true;},
    (x)=>{x.artifacts.artifacts[0].digest='sha256:bad';},
    (x)=>{x.artifacts.artifacts[0].size_in_bytes=42;},
    (x)=>{x.artifacts.artifacts[0].workflow_run.id=999;},
    (x)=>{x.artifacts.artifacts[0].expires_at='2026-10-17T01:00:00Z';},
  ];
  for(const mutate of cases){
    const x=fixture();mutate(x);
    assert.throws(()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}));
  }
});

test('selects newest same-name artifact from rerun and requires it to match the fresh production job',()=>{
  const x=fixture();
  x.artifacts.artifacts.push({
    ...x.artifacts.artifacts[0],
    id:12040723726,
    created_at:'2026-10-16T10:42:53Z',
    expires_at:'2026-10-17T10:42:50Z',
    digest:'sha256:3fd6a9aff8beda8342973da357824d04b3f6ef6508ba381d2495cea25a7d18bd',
  });
  const result=evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW});
  assert.equal(result.artifactId,12083431361);
});


// Partial GitHub rerun: contract and synthetic proof stay in attempt 1 while
// production archive/restore runs again in attempt 2.
test('accepts the latest successful production rerun with prior same-run contract jobs',()=>{
  const x=fixture();
  x.jobs.jobs.push(job('m44-prod-db-storage-encrypted-backup-and-restore',{
    id:104,run_attempt:1,steps:requiredSteps,
  }));
  x.jobs.total_count=4;
  x.jobs.jobs.reverse();
  const result=evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW});
  assert.equal(result.productionJobId,103);
  assert.equal(result.runAttempt,2);
});

test('rejects a failed most-recent attempt, never accepting a successful older run',()=>{
  const x=fixture();
  const prodName='m44-prod-db-storage-encrypted-backup-and-restore';
  x.jobs.jobs=x.jobs.jobs.filter(j=>j.name!==prodName);
  x.jobs.jobs.push(job(prodName,{id:104,run_attempt:1,steps:requiredSteps}));
  x.jobs.jobs.push({...job(prodName,{id:105,run_attempt:2,steps:requiredSteps}),conclusion:'failure'});
  x.jobs.total_count=4;
  assert.throws(
    ()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}),
    /M44_OFFSITE_REQUIRED_JOB_NOT_SUCCESS/,
  );
});

test('requires actual production restore job from final workflow attempt',()=>{
  const x=fixture();
  const prod=x.jobs.jobs.find(j=>j.name==='m44-prod-db-storage-encrypted-backup-and-restore');
  prod.run_attempt=1;
  assert.throws(
    ()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}),
    /M44_OFFSITE_PROD_JOB_NOT_LATEST_ATTEMPT/,
  );
});

test('rejects truncated all-attempts responses and duplicate attempt records',()=>{
  const x=fixture();
  x.jobs.total_count=4;
  assert.throws(
    ()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}),
    /M44_OFFSITE_JOBS_INCOMPLETE/,
  );
  x.jobs.total_count=4;
  x.jobs.jobs.push({...x.jobs.jobs[0],id:999});
  assert.throws(
    ()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}),
    /M44_OFFSITE_DUPLICATE_JOB_ATTEMPT/,
  );
});

test('rejects old mismatched or impossible attempts even when later success exists',()=>{
  const name='m44-prod-db-storage-encrypted-backup-and-restore';
  for(const mutate of [
    j=>{j.head_sha='f'.repeat(40);},
    j=>{j.run_id=RUN_ID+1;},
    j=>{j.head_branch='main';},
    j=>{j.workflow_name='Another workflow';},
    j=>{j.run_attempt=3;},
    j=>{j.run_attempt=0;},
  ]){
    const x=fixture();
    const stale=job(name,{id:104,run_attempt:1,steps:requiredSteps});
    mutate(stale);
    x.jobs.jobs.push(stale);
    x.jobs.total_count=4;
    assert.throws(()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}));
  }
});

const BACKEND_GATE='Fail closed on real backend RLS or rollback after preserving backup';
for(const conclusion of ['missing','skipped','cancelled','failure']){
  test('independent proof rejects backend RLS/rollback gate '+conclusion,()=>{
    const x=fixture();
    const prod=x.jobs.jobs.find(j=>j.name==='m44-prod-db-storage-encrypted-backup-and-restore');
    if(conclusion==='missing'){
      prod.steps=prod.steps.filter(step=>step.name!==BACKEND_GATE);
    }else{
      prod.steps.find(step=>step.name===BACKEND_GATE).conclusion=conclusion;
    }
    assert.throws(
      ()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}),
      {message:'M44_OFFSITE_REQUIRED_STEP_NOT_SUCCESS:'+BACKEND_GATE},
    );
  });
}
for(const order of ['success-first','failure-first','both-success']){
  test('independent proof rejects duplicate backend RLS/rollback gate '+order,()=>{
    const x=fixture();
    const prod=x.jobs.jobs.find(j=>j.name==='m44-prod-db-storage-encrypted-backup-and-restore');
    const gate=prod.steps.find(step=>step.name===BACKEND_GATE);
    const duplicate={...gate,conclusion:order==='both-success'?'success':'failure'};
    if(order==='failure-first')prod.steps.unshift(duplicate);
    else prod.steps.push(duplicate);
    assert.throws(
      ()=>evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}),
      {message:'M44_OFFSITE_DUPLICATE_REQUIRED_STEP:'+BACKEND_GATE},
    );
  });
}

test('real step chronology bounds DB snapshot age; publication is not RPO and restore step is not operational RTO',()=>{
 const x=fixture();const p=x.jobs.jobs[2];
 const times=[
 ['00:22:53','00:22:53'],['00:22:53','00:23:40'],['00:23:40','00:23:42'],
 ['00:23:42','00:24:40'],['00:24:42','00:24:44'],['00:24:44','00:24:45'],['00:24:45','00:24:47'],
 ];
 p.steps=p.steps.map((step,i)=>({...step,started_at:'2026-10-17T'+times[i][0]+'Z',completed_at:'2026-10-17T'+times[i][1]+'Z'}));
 const measured=evaluateM44OffsiteRecovery(x.run,x.jobs,x.artifacts,{nowMs:NOW}).recoveryTiming;
 assert.deepEqual(measured,{timingObserved:true,jobDurationSeconds:114,sourceExportDurationSeconds:47,
  archiveEncryptionDurationSeconds:2,isolatedRestoreAndSubproofsDurationSeconds:58,artifactPublishDurationSeconds:2,
  databaseSnapshotAgeAtPublicationLowerBoundSeconds:64,databaseSnapshotAgeAtPublicationUpperBoundSeconds:111,
  databaseSnapshotAgeAtObservationUpperBoundSeconds:2827,operationalRtoCertified:false,
  operationalRpoCertified:false,atomicDatabaseStorageRecoveryPointCertified:false});
 for(const mutate of [
  y=>delete y.jobs.jobs[2].steps[1].started_at,
  y=>y.jobs.jobs[2].steps[1].completed_at='2026-10-17T00:24:00Z',
  y=>y.jobs.jobs[2].steps[4].started_at='2026-10-17T00:24:45Z',
  y=>y.artifacts.artifacts[0].created_at='2026-10-17T00:24:41Z',
  y=>y.jobs.jobs[2].steps[2].started_at='2026-10-17T00:21:00Z',
 ]){
  const y=structuredClone(x);mutate(y);
  const r=evaluateM44OffsiteRecovery(y.run,y.jobs,y.artifacts,{nowMs:NOW});
  assert.equal(r.restoreTestVerified,true);assert.equal(r.recoveryTiming.timingObserved,false);
  assert.equal(r.recoveryTiming.operationalRpoCertified,false);
 }
 const previous=fixture();
 assert.equal(evaluateM44OffsiteRecovery(previous.run,previous.jobs,previous.artifacts,{nowMs:NOW}).recoveryTiming.timingObserved,false);
});
