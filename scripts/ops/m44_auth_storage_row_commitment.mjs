// Private only. Row parity of selected relations is not a hosted Auth,
// Storage service, session validity, signing-key or platform recovery proof.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {KEYS,validateAuthVaultCensus} from './m44_auth_vault_cardinality_contract.mjs';

const PREFIX='IBERFIT_M44_AUTH_STORAGE_ROWS_';
export const SCHEMA='iberfit.m44.auth-storage-row-commitment.v1';
export const TABLES=Object.freeze(KEYS.filter(k=>k!=='vault_secrets'));
const reject=code=>{throw new Error(PREFIX+code);};
const exactKeys=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));

export function validateCommitment(value,census){
 if(!exactKeys(value,['schema','tables'])||value.schema!==SCHEMA||
    !exactKeys(value.tables,TABLES))reject('INVALID');
 validateAuthVaultCensus(census);
 for(const key of TABLES){
  const t=value.tables[key];
  if(!exactKeys(t,['rows','sha256'])||!Number.isSafeInteger(t.rows)||t.rows<0||
     typeof t.sha256!=='string'||!/^[a-f0-9]{64}$/.test(t.sha256))reject('INVALID');
  if(t.rows!==census.counts[key])reject('CENSUS_MISMATCH');
 }
 return value;
}
export function compareCommitments(source,restored,sourceCensus,restoredCensus){
 validateCommitment(source,sourceCensus);
 validateCommitment(restored,restoredCensus);
 for(const key of TABLES){
  if(source.tables[key].rows!==restored.tables[key].rows||
     source.tables[key].sha256!==restored.tables[key].sha256)reject('MISMATCH');
 }
 return Object.freeze({selectedAuthStorageRowParity:true,hostedAuthRecoveryVerified:false,
  storageServiceRecoveryVerified:false,platformRecoveryVerified:false});
}
function readPrivate(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile()||stat.nlink!==1||stat.size<100||stat.size>8192||
     (stat.mode&0o077)!==0)reject('FILE_INVALID');
  const value=JSON.parse(fs.readFileSync(fd,'utf8'));
  const after=fs.fstatSync(fd);
  if(stat.size!==after.size||stat.mtimeMs!==after.mtimeMs||stat.ctimeMs!==after.ctimeMs)reject('FILE_CHANGED');
  return {stat,value};
 }finally{fs.closeSync(fd);}
}
function readIndependent(files){
 const documents=files.map(readPrivate);
 const identities=new Set(documents.map(({stat})=>stat.dev+':'+stat.ino));
 if(identities.size!==documents.length)reject('INDEPENDENT_FILES_REQUIRED');
 return documents.map(d=>d.value);
}
export function compareFiles(source,restored,sourceCensus,restoredCensus){
 return compareCommitments(...readIndependent([source,restored,sourceCensus,restoredCensus]));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const args=process.argv.slice(2);
  if(args.length===3&&args[0]==='validate')validateCommitment(...readIndependent(args.slice(1)));
  else if(args.length===4)compareFiles(...args);
  else reject('USAGE_INVALID');
  process.stdout.write(PREFIX+'PRIVATE_CHECK_PASS:hosted_platform_NOT_verified\n');
 }catch(error){
  const message=String(error?.message||'');
  process.stderr.write((/^IBERFIT_M44_AUTH_STORAGE_ROWS_[A-Z_]+$/.test(message)?message:PREFIX+'VALIDATION_FAILED')+'\n');
  process.exitCode=1;
 }
}
