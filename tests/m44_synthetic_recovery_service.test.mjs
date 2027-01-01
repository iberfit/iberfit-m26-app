import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const helper='scripts/ops/m44_synthetic_recovery_service.sh';
const sourceDump='scripts/ops/m44_consistent_source_dump.sh';
const snapshotDrill='scripts/ops/m44_synthetic_mvcc_auth_restore.sh';
const fixture=fs.readFileSync(helper,'utf8');
const mock=String.raw`#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$1" >> "$MOCK_CALLS"
case "$1" in
  inspect)
    if [[ "$#" == 2 && ( "$MOCK_MODE" == missing || "$MOCK_MODE" == inspect_error ) ]]; then exit 1; fi
    if [[ "$#" == 2 ]]; then exit 0; fi
    case "$3" in
      '{{.Id}}') printf '%s\n' "$MOCK_ID";;
      '{{.Config.Image}}') if [[ "$MOCK_MODE" == image ]]; then echo wrong; else echo supabase/postgres:17.6.1.147; fi;;
      '{{.HostConfig.NetworkMode}}') if [[ "$MOCK_MODE" == network ]]; then echo bridge; else echo none; fi;;
      '{{index .Config.Labels "iberfit.m44.synthetic-run"}}') if [[ "$MOCK_MODE" == label ]]; then echo foreign; else echo 123-1; fi;;
      '{{.State.Running}}') if [[ "$MOCK_MODE" == stopped ]]; then echo false; else echo true; fi;;
      *) exit 91;;
    esac;;
  port) if [[ "$MOCK_MODE" == port ]]; then echo '5432/tcp -> 0.0.0.0:5432'; fi;;
  exec) if [[ "$MOCK_MODE" == credential ]]; then echo malformed; else printf '%s\n' "$MOCK_CREDENTIAL"; fi;;
  container) if [[ "$MOCK_MODE" == inspect_error ]]; then echo existing; fi;;
  rm) true;;
  *) exit 92;;
esac
`;
function run(mode,command,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'m44-networkless-'));
 try{
  const docker=path.join(dir,'docker'),calls=path.join(dir,'calls');
  fs.writeFileSync(docker,mock,{mode:0o700});
  const id='a'.repeat(64),credential='b'.repeat(64);
  const env={PATH:dir+':'+process.env.PATH,GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',
   GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',MOCK_CALLS:calls,MOCK_MODE:mode,
   MOCK_ID:mode==='id'?'bad':id,MOCK_CREDENTIAL:credential,...extra};
  const r=spawnSync('bash',['-c',command],{env,encoding:'utf8',timeout:5000});
  assert.ifError(r.error);
  return {status:r.status,stdout:r.stdout,stderr:r.stderr,credential,
   calls:fs.existsSync(calls)?fs.readFileSync(calls,'utf8').trim().split('\n'):[]};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test('networkless fixture connection fails before reading credentials for wrong run, image, ID, network or ports',()=>{
 for(const mode of ['id','image','network','label','port','stopped']){
  const r=run(mode,`set -euo pipefail; source ${helper}; m44_fixture_connect`);
  assert.notEqual(r.status,0,mode);
  assert.ok(!r.calls.includes('exec'),mode);
  assert.ok(!(r.stdout+r.stderr).includes(r.credential));
 }
 const r=run('ok',`set -euo pipefail; source ${helper}; m44_fixture_connect`,{GITHUB_RUN_ID:'invalid'});
 assert.notEqual(r.status,0);assert.deepEqual(r.calls,[]);
});
test('only a verified fixture can yield its unique masked credential',()=>{
 const r=run('ok',`set -euo pipefail; source ${helper}; m44_fixture_connect; [[ "\${#PGPASSWORD}" == 64 && "$PGHOST" == 127.0.0.1 ]]; echo ready`);
 assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,`::add-mask::${r.credential}\nready\n`);
 const bad=run('credential',`set -euo pipefail; source ${helper}; m44_fixture_connect`);
 assert.notEqual(bad.status,0);assert.doesNotMatch(bad.stdout+bad.stderr,/malformed/);
});
test('cleanup refuses foreign container and succeeds for exact fixture or missing container',()=>{
 const foreign=run('label',`bash ${helper} stop`);
 assert.notEqual(foreign.status,0);assert.ok(!foreign.calls.includes('rm'));
 const owned=run('ok',`bash ${helper} stop`);
 assert.equal(owned.status,0);assert.ok(owned.calls.includes('rm'));
 const broken=run('inspect_error',`bash ${helper} stop`);
 assert.notEqual(broken.status,0);assert.ok(!broken.calls.includes('rm'));
 const missing=run('missing',`bash ${helper} stop`);
 assert.equal(missing.status,0);assert.ok(!missing.calls.includes('rm'));
});
test('shared snapshot alternate mode rejects a hosted or substituted URL before any client container',()=>{
 const r=run('ok',`bash ${sourceDump} /tmp --synthetic`,{IBERFIT_PROD_DATABASE_URL:'postgresql://untrusted.invalid/postgres'});
 assert.notEqual(r.status,0);assert.match(r.stderr,/IBERFIT_M44_SYNTHETIC_SOURCE_URI_INVALID/);
 assert.ok(!r.calls.includes('run'));
 const invalid=run('ok',`bash ${sourceDump} /tmp --arbitrary-network`,{IBERFIT_PROD_DATABASE_URL:'postgresql://untrusted.invalid/postgres'});
 assert.notEqual(invalid.status,0);assert.deepEqual(invalid.calls,[]);
});
test('synthetic lifecycle has fresh entropy, no published port, exact private namespace and unconditional cleanup',()=>{
 const s=fs.readFileSync(sourceDump,'utf8'),d=fs.readFileSync(snapshotDrill,'utf8');
 const w=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 const job=w.split('  synthetic-restore:')[1].split('  production-backup:')[0];
 assert.match(fixture,/openssl rand -hex 32/);
 assert.match(fixture,/--network none/);
 assert.match(fixture,/docker port "\$id"/);
 assert.doesNotMatch(fixture,/--network host|--publish|secrets\.[A-Z]/);
 assert.match(d,/fixture_network="container:\$M44_SYNTHETIC_CONTAINER"/);
 assert.match(d,/--network "\$fixture_network"/);
 assert.doesNotMatch(d,/--network host|local-synthetic-only/);
 assert.match(s,/source_network=host/);
 assert.match(s,/source_network="container:\$M44_SYNTHETIC_CONTAINER"/);
 assert.match(job,/if: always\(\)[\s\S]*?m44_synthetic_recovery_service\.sh stop/);
 assert.doesNotMatch(job,/ports:|services:|secrets\./);
});

const lossDrill='scripts/ops/m44_synthetic_loss_recovery.sh';
// Exercise real tar/IBF/ZIP/manifest tools; mock only Docker/PostgreSQL here.
// The existing synthetic-restore CI job supplies the real PG17 execution.
const lossMock=String.raw`#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  inspect)
    case "$3" in
      '{{.Id}}') echo "$MOCK_ID";;
      '{{.Config.Image}}') echo supabase/postgres:17.6.1.147;;
      '{{.HostConfig.NetworkMode}}') echo none;;
      '{{index .Config.Labels "iberfit.m44.synthetic-run"}}') echo 123-1;;
      '{{.State.Running}}') echo true;;
      *) exit 91;;
    esac;;
  port) :;;
  exec)
    if [[ "$3" == printenv ]]; then echo "$MOCK_CREDENTIAL"; exit; fi
    shift 10
    [[ "$1" == "$MOCK_ID" ]]; shift
    printf '%s %s\n' "$1" "$*" >> "$MOCK_CALLS"
    case "$1" in
      createdb) :;;
      pg_dump) printf 'PGDMPsynthetic-fixture-mock';;
      dropdb) [[ "$2" == iberfit_m44_loss_source ]]; touch "$MOCK_STATE";;
      pg_restore)
        [[ -f "$MOCK_STATE" && "$MOCK_MODE" != restore_fail ]]
        [[ "$(cat)" == PGDMPsynthetic-fixture-mock ]];;
      psql)
        case "$*" in
          *'SELECT count(*) FROM public.iberfit_restore_fixture'*) echo 3;;
          *'SELECT count(*) FROM pg_database'*) [[ -f "$MOCK_STATE" ]]; echo 0;;
          *'SELECT count(*)=2'*) if [[ "$MOCK_MODE" == boundary_fail ]]; then echo f; else echo t; fi;;
          *) :;;
        esac;;
      *) exit 92;;
    esac;;
  *) exit 93;;
esac
`;
function runLoss(mode,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'m44-loss-contract-'));
 try{
  const calls=path.join(dir,'calls');
  fs.writeFileSync(path.join(dir,'docker'),lossMock,{mode:0o700});
  const env={PATH:dir+':'+process.env.PATH,TMPDIR:dir,GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',
   GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',MOCK_CALLS:calls,MOCK_MODE:mode,MOCK_STATE:path.join(dir,'dropped'),
   MOCK_ID:'a'.repeat(64),MOCK_CREDENTIAL:'b'.repeat(64),...extra};
  const r=spawnSync('bash',[lossDrill],{env,encoding:'utf8',timeout:30000});
  assert.ifError(r.error);
  assert.deepEqual(fs.readdirSync(dir).filter(n=>n.startsWith('tmp.')),[],'private scratch must be cleaned');
  return {status:r.status,stdout:r.stdout,stderr:r.stderr,calls:fs.existsSync(calls)?fs.readFileSync(calls,'utf8'):''};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test('loss rehearsal traverses authenticated ZIP and TAR after source deletion, with explicitly synthetic timing',()=>{
 const r=runLoss('ok');
 assert.equal(r.status,0,r.stderr+r.stdout+r.calls);
 assert.match(r.stdout,/IBERFIT_OFFSITE_STORAGE_MANIFEST_BYTES_SHA256_VERIFIED/);
 assert.match(r.stdout,/M44_SYNTHETIC_LOSS_RECOVERY:elapsed_ms=\d+;checkpoint_rows=2;post_checkpoint_rows=1;restored_rows=2;storage_verified=true;local_custody_only=true;production_rto_rpo_certified=false/);
 assert.ok(r.calls.indexOf('dropdb ')<r.calls.indexOf('pg_restore '));
});
test('loss rehearsal withholds success if PG restore fails, checkpoint boundary fails, or hosted configuration is present',()=>{
 for(const mode of ['restore_fail','boundary_fail']){
  const r=runLoss(mode);
  assert.notEqual(r.status,0,mode);
  assert.match(r.calls,/pg_restore /,mode);
  assert.match(r.stdout,/IBERFIT_OFFSITE_STORAGE_MANIFEST_BYTES_SHA256_VERIFIED/,mode);
  if(mode==='boundary_fail')assert.match(r.calls,/SELECT count\(\*\)=2/,mode);
  assert.doesNotMatch(r.stdout,/M44_SYNTHETIC_LOSS_RECOVERY:|IBERFIT_SYNTHETIC_POSTGRES17_ENCRYPTED_RESTORE_SUCCESS/);
 }
 for(const key of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_BACKUP_PASSPHRASE','SUPABASE_ACCESS_TOKEN','DATABASE_URL']){
  const r=runLoss('ok',{[key]:'never-print-this'});
  assert.notEqual(r.status,0,key);
  assert.equal(r.calls,'');
  assert.doesNotMatch(r.stdout+r.stderr,/never-print-this/);
 }
});
test('existing networkless workflow executes loss rehearsal without adding secret access or production trigger',()=>{
 const w=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 const synthetic=w.split('  synthetic-restore:')[1].split('  production-backup:')[0];
 assert.match(synthetic,/run: bash scripts\/ops\/m44_synthetic_loss_recovery\.sh/);
 assert.doesNotMatch(synthetic,/secrets\./);
 const trigger=w.slice(w.indexOf('\non:'),w.indexOf('\npermissions:'));
 assert.equal(trigger.split(lossDrill).length-1,2);
});
