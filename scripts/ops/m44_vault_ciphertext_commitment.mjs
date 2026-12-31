// Private comparison only: ciphertext row parity is not decryption proof.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const PREFIX='IBERFIT_M44_VAULT_CIPHERTEXT_';
export const SCHEMA='iberfit.m44.vault-ciphertext-commitment.v1';
const reject=code=>{throw Error(PREFIX+code);};
export function validateCommitment(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==3||
    !['schema','rows','sha256'].every(k=>Object.hasOwn(v,k))||v.schema!==SCHEMA||
    !Number.isSafeInteger(v.rows)||v.rows<0||typeof v.sha256!=='string'||
    !/^[a-f0-9]{64}$/.test(v.sha256)) reject('INVALID');
 return v;
}
export function compareCommitments(a,b){
 validateCommitment(a);validateCommitment(b);
 if(a.rows!==b.rows||a.sha256!==b.sha256)reject('MISMATCH');
 return Object.freeze({vaultCiphertextRowParity:true,vaultKeyRecoveryVerified:false,
  hostedAuthVerified:false,platformRecoveryVerified:false});
}
function readPrivate(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile()||stat.nlink!==1||stat.size<100||stat.size>1024||
     (stat.mode&0o077)!==0)reject('FILE_INVALID');
  return {stat,value:validateCommitment(JSON.parse(fs.readFileSync(fd,'utf8')))};
 }finally{fs.closeSync(fd);}
}
export function compareFiles(a,b){
 const x=readPrivate(a),y=readPrivate(b);
 if(x.stat.dev===y.stat.dev&&x.stat.ino===y.stat.ino)reject('INDEPENDENT_FILES_REQUIRED');
 return compareCommitments(x.value,y.value);
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  if(process.argv.length===4&&process.argv[2]==='validate')readPrivate(process.argv[3]);
  else if(process.argv.length===4)compareFiles(process.argv[2],process.argv[3]);
  else reject('USAGE_INVALID');
  process.stdout.write(PREFIX+'PRIVATE_CHECK_PASS:decryption_NOT_verified\n');
 }catch(e){
  const code=String(e?.message||'');
  process.stderr.write((/^IBERFIT_M44_VAULT_CIPHERTEXT_[A-Z_]+$/.test(code)?code:PREFIX+'VALIDATION_FAILED')+'\n');
  process.exitCode=1;
 }
}
