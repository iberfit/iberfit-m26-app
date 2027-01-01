// Local non-authorizing Vault key portability drill. Never prints key,
// digest, decrypted values, private file paths, command diagnostics or rows.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {encryptFile,decryptFile} from './m44_encrypted_backup_archive.mjs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {validateRootKeyRecord} from './m44_vault_root_key_archive.mjs';
import {validateCommitment,compareCommitments} from './m44_vault_ciphertext_commitment.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const IMAGE='supabase/postgres:17.6.1.147';
const MODES=['fixture-source','fixture-correct','fixture-wrong','archive-correct'];
const KEY=/^[a-f0-9]{64}$/;
const PREFIX='IBERFIT_M44_VAULT_KEY_DRILL_';
const reject=code=>{throw new Error(PREFIX+code);};
const DOCKER='/usr/bin/docker';
const HOST=['--host','unix:///var/run/docker.sock'];
const limit=4096, fixtureLimit=2*1024*1024;
const timeoutMs=180000;
const stageNames=Object.freeze({41:'MODE',42:'KEY_INPUT',43:'PG_VERSION',44:'NO_ROWS',50:'SETUP',
 51:'INITDB',52:'CONFIG',53:'START',54:'EXTENSION',55:'FIXTURE',56:'DUMP',57:'RESTORE',58:'ROW_COUNT',
 59:'COMMITMENT',60:'NEGATIVE',61:'POSITIVE',62:'FIXTURE_PARITY',125:'DOCKER_START',126:'DOCKER_EXEC',127:'DOCKER_COMMAND'});
export function safeDrillStage(mode,status){
 if(!MODES.includes(mode)||!Object.hasOwn(stageNames,status))return 'UNKNOWN';
 return mode.toUpperCase().replace('-','_')+'_'+stageNames[status];
}
const dockerEnv=()=>({PATH:'/usr/bin:/bin',HOME:'/nonexistent'});

export function parseEvidence(output,marker){
 if(!Buffer.isBuffer(output)||output.length>limit)reject('EVIDENCE_INVALID');
 const lines=output.toString('utf8').trimEnd().split('\n');
 if(lines.length!==2||lines[1]!==marker)reject('EVIDENCE_INVALID');
 let value;
 try{value=JSON.parse(lines[0]);}catch{reject('EVIDENCE_INVALID');}
 validateCommitment(value);
 if(value.rows===0)reject('EMPTY_VAULT_NOT_CERTIFIABLE');
 return value;
}
export function compareSyntheticEvidence(positive,negative){
 const yes=parseEvidence(positive,'M44_VAULT_ALL_ROWS_AUTHENTICATED');
 const no=parseEvidence(negative,'M44_VAULT_EXPECTED_WRONG_KEY_REJECTION');
 compareCommitments(yes,no);
 if(yes.rows!==2)reject('FIXTURE_COUNT');
 return Object.freeze({sameCiphertext:true,correctKeyAuthenticated:true,incorrectKeyRejected:true,
  syntheticOnly:true,platformRecoveryVerified:false});
}
export function compareArchiveEvidence(source,output){
 const actual=parseEvidence(output,'M44_VAULT_ALL_ROWS_AUTHENTICATED');
 compareCommitments(source,actual);
 return Object.freeze({isolatedArchivedVaultRowsAuthenticated:true,hostedVaultRecoveryVerified:false,
  platformRecoveryVerified:false});
}
export function dockerArguments(name,mode){
 if(!/^m44-vault-[a-f0-9-]{36}$/.test(name)||!MODES.includes(mode))reject('INVOCATION_INVALID');
 return [...HOST,'run','--pull','never','--rm','-i','--name',name,'--network','none','--read-only',
  '--log-driver','none','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','128',
  '--memory','768m','--tmpfs','/tmp:rw,nosuid,nodev,exec,size=512m,mode=1777',
  '--user','postgres','--entrypoint','/bin/bash',
  '-v',ROOT+'/scripts/ops/m44_vault_isolated_key_recovery.sh:/m44-drill.sh:ro',
  '-v',ROOT+'/scripts/ops/m44_vault_ciphertext_commitment.sql:/m44-commitment.sql:ro',
  IMAGE,'/m44-drill.sh',mode];
}
function openPrivate(file,max){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile()||stat.nlink!==1||(stat.mode&0o077)!==0||stat.size<1||stat.size>max)reject('PRIVATE_INPUT_INVALID');
  return {fd,stat};
 }catch(error){fs.closeSync(fd);throw error;}
}
function unchanged(fd,before){
 const after=fs.fstatSync(fd);
 if(after.size!==before.size||after.ctimeMs!==before.ctimeMs||after.mtimeMs!==before.mtimeMs)reject('INPUT_CHANGED');
}
function readRecord(file,max,validate){
 const {fd,stat}=openPrivate(file,max);
 try{
  const value=JSON.parse(fs.readFileSync(fd,'utf8'));unchanged(fd,stat);validate(value);return value;
 }finally{fs.closeSync(fd);}
}
export function archiveTarget(dir,env){
 if(env.GITHUB_ACTIONS!=='true'||env.RUNNER_OS!=='Linux'||env.M44_VAULT_LOCAL_DRILL_ENABLED!=='true'||
    env.GITHUB_REF!=='refs/heads/canary/rc74-4'||!['push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)
    ||typeof env.RUNNER_TEMP!=='string'||!path.isAbsolute(env.RUNNER_TEMP))reject('ARCHIVE_TARGET_DENIED');
 const expected=path.join(env.RUNNER_TEMP,'iberfit-recovery','isolated');
 if(dir!==expected||fs.realpathSync(expected)!==expected)reject('ARCHIVE_TARGET_DENIED');
 return expected;
}
async function invoke(mode,key,archive=null){
 if(!KEY.test(key))reject('KEY_INVALID');
 const name='m44-vault-'+randomUUID();
 const chunks=[];let bytes=0,tooLarge=false,timedOut=false;
 const child=spawn(DOCKER,dockerArguments(name,mode),{env:dockerEnv(),stdio:['pipe','pipe','ignore']});
 const kill=()=>child.kill('SIGKILL');
 const timer=setTimeout(()=>{timedOut=true;kill();},timeoutMs);
 const completion=new Promise((resolve,rejectPromise)=>{
  child.once('error',rejectPromise);child.once('close',(status)=>resolve(status));
 });
 child.stdout.on('data',chunk=>{
  bytes+=chunk.length;
  if(bytes>(mode==='fixture-source'?fixtureLimit:limit)){tooLarge=true;kill();return;}
  chunks.push(chunk);
 });
 const write=(async()=>{
  async function* input(){
   yield Buffer.from(key+'\n','ascii');
   if(archive)for await(const chunk of archive)yield chunk;
  }
  await pipeline(Readable.from(input()),child.stdin);
 })();
 try{
  const [result,inputResult]=await Promise.allSettled([completion,write]);
  const status=result.status==='fulfilled'?result.value:null;
  if(timedOut)reject('TIMEOUT');
  if(tooLarge)reject('OUTPUT_LIMIT');
  if(status!==0)reject('STAGE_'+safeDrillStage(mode,status));
  if(inputResult.status!=='fulfilled')reject('INPUT_STREAM');
  return Buffer.concat(chunks);
 }finally{
  clearTimeout(timer);
  // Exact random container only; no volume pruning or other cleanup.
  if(child.exitCode===null&&child.signalCode===null)kill();
  const cleanup=spawnSync(DOCKER,[...HOST,'rm','-f',name],{env:dockerEnv(),encoding:'utf8',timeout:10000});
  // The --rm policy normally removed it already. Any other ambiguous
  // cleanup outcome blocks certification, without printing daemon details.
  if(cleanup.error|| (cleanup.status!==0 &&
     !String(cleanup.stderr).includes('No such container: '+name)))reject('CLEANUP_NOT_CONFIRMED');
 }
}
// Exercise custody of synthetic root-key material together with its selected
// ciphertext dump, rather than passing the source key directly to PostgreSQL.
// This helper is called only by the generated fixture, never by archive mode.
export async function reopenSyntheticVaultFixture(key,dump){
 if(typeof key!=='string'||!KEY.test(key)||!Buffer.isBuffer(dump)||dump.length<6||
    dump.length>fixtureLimit||dump.subarray(0,5).toString()!=='PGDMP')reject('FIXTURE_ARCHIVE');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'m44-vault-synthetic-custody-'));
 const source=path.join(dir,'source'),cipher=path.join(dir,'sealed.ibf'),restored=path.join(dir,'reopened');
 const plain=Buffer.concat([Buffer.from(key,'hex'),dump]);
 const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 const commitment=digest(plain),pass=randomBytes(32).toString('hex');
 let recovered;
 try{
  fs.writeFileSync(source,plain,{mode:0o600,flag:'wx'});
  await encryptFile(source,cipher,pass);
  fs.unlinkSync(source);plain.fill(0);
  await decryptFile(cipher,restored,pass);
  recovered=fs.readFileSync(restored);
  if(recovered.length!==32+dump.length||digest(recovered)!==commitment)reject('FIXTURE_ARCHIVE');
  return {key:recovered.subarray(0,32).toString('hex'),dump:Buffer.from(recovered.subarray(32))};
 }finally{
  plain.fill(0);recovered?.fill(0);fs.rmSync(dir,{recursive:true,force:true});
 }
}
async function synthetic(){
 let key=randomBytes(32).toString('hex');
 let wrong=randomBytes(32).toString('hex');
 while(wrong===key)wrong=randomBytes(32).toString('hex');
 const dump=await invoke('fixture-source',key);
 let reopened;
 try{
  reopened=await reopenSyntheticVaultFixture(key,dump);
  key='';dump.fill(0);
  const yes=await invoke('fixture-correct',reopened.key,[reopened.dump]);
  const no=await invoke('fixture-wrong',wrong,[reopened.dump]);
  return compareSyntheticEvidence(yes,no);
 }finally{dump.fill(0);reopened?.dump.fill(0);}
}
async function archiveDrill(dir){
 const target=archiveTarget(dir,process.env);
 const original=readRecord(path.join(target,'vault-ciphertext-source.json'),1024,validateCommitment);
 if(original.rows===0)reject('EMPTY_VAULT_NOT_CERTIFIABLE');
 const root=readRecord(path.join(target,'vault-root-key.json'),1024,validateRootKeyRecord);
 const {fd,stat}=openPrivate(path.join(target,'database.pgcustom'),2*1024*1024*1024);
 try{
  const magic=Buffer.alloc(5);
  if(fs.readSync(fd,magic,0,5,0)!==5||magic.toString()!=='PGDMP')reject('ARCHIVE_INVALID');
  const stream=fs.createReadStream(null,{fd,autoClose:false,start:0});
  const result=await invoke('archive-correct',root.root_key,stream);
  unchanged(fd,stat);
  return compareArchiveEvidence(original,result);
 }finally{fs.closeSync(fd);}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='synthetic'){
   await synthetic();
   console.log(PREFIX+'SYNTHETIC_CORRECT_KEY_AND_WRONG_KEY_VERIFIED_ONLY');
   console.log(PREFIX+'SYNTHETIC_ENCRYPTED_KEY_AND_CIPHERTEXT_CUSTODY_REOPENED_ONLY');
  }else if(args.length===2&&args[0]==='archive'){
   await archiveDrill(args[1]);
   console.log(PREFIX+'ARCHIVED_ROWS_AUTHENTICATED_ISOLATED_ONLY');
  }else reject('USAGE_INVALID');
 }catch(error){
  // Permit only our fixed stage labels. Never forward a process/SQL error,
  // exception stack, private path or an arbitrary error message.
  const stageValues=MODES.flatMap(mode=>Object.keys(stageNames).map(code=>PREFIX+'STAGE_'+safeDrillStage(mode,Number(code))));
  const fixedValues=['TIMEOUT','OUTPUT_LIMIT','INPUT_STREAM','CLEANUP_NOT_CONFIRMED','FIXTURE_ARCHIVE',
   'EVIDENCE_INVALID','EMPTY_VAULT_NOT_CERTIFIABLE','FIXTURE_COUNT','STAGE_UNKNOWN'].map(code=>PREFIX+code);
  if(stageValues.includes(error?.message)||fixedValues.includes(error?.message))console.error(error.message);
  console.error(PREFIX+'NOT_CERTIFIED');process.exitCode=1;
 }
}
