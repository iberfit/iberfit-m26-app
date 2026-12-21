// Stage nine reviewed SQL units as ONE disabled QA transaction. No DB connection.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {QA_REF} from './stage-capture-broker-qa.mjs';
const HERE=fileURLToPath(new URL('./',import.meta.url));
export const SQL_UNITS=Object.freeze([
 "ultimate-authority/server/reservation-review.sql",
 "ultimate-reservation/server/recovery-review.sql",
 "ultimate-bound-recovery/server/bound-recovery-review.sql",
 "ultimate-completion/server/completion-review.sql",
 "ultimate-bilateral/server/bilateral-review.sql",
 "ultimate-bilateral-recovery/server/recovery-review.sql",
 "final-release/autonomy/server/capture-canonical-review.sql",
 "final-release/broker/server/registry-role-review.sql",
 "final-release/broker/server/owner-history-review.sql"
]);
const hash=x=>createHash('sha256').update(x).digest('hex');
const read=(root,path)=>{
 let p=root;
 for(const part of path.split('/')){p=join(p,part);if(lstatSync(p).isSymbolicLink())throw Error('CAPTURE_SQL_SYMLINK');}
 const st=lstatSync(p);if(!st.isFile()||st.size<1||st.size>1000000)throw Error('CAPTURE_SQL_SOURCE');
 return readFileSync(p,'utf8');
};
export function unwrapSqlUnit(source){
 const lines=source.split(/\r?\n/);
 const starts=lines.flatMap((l,i)=>l==='BEGIN;'?[i]:[]);
 const ends=lines.flatMap((l,i)=>l==='COMMIT;'?[i]:[]);
 if(starts.length!==1||ends.length!==1||starts[0]>=ends[0]||
   lines.slice(0,starts[0]).some(l=>l.trim()&&!l.startsWith('--'))||
   lines.slice(ends[0]+1).some(l=>l.trim())||
   lines.some(l=>/^\s*ROLLBACK\s*;/i.test(l)||/^\s*\\/.test(l)))throw Error('CAPTURE_SQL_TRANSACTION_DRIFT');
 return lines.slice(starts[0]+1,ends[0]).join('\n');
}
export function stageCaptureSql({projectRef,root=HERE}={}){
 if(projectRef!==QA_REF)throw Error('CAPTURE_SQL_QA_ONLY');
 const units=SQL_UNITS.map(path=>({path,source:read(root,path)}));
 const prefix=read(root,'capture-sql/install-guard.sql'),suffix=read(root,'capture-sql/install-check.sql'),rollback=read(root,'capture-sql/rollback-preuse.sql');
 const install='BEGIN;\n'+prefix+'\n'+units.map(u=>'-- '+u.path+'\n'+unwrapSqlUnit(u.source)).join('\n\n')+'\n'+suffix+'\nCOMMIT;\n';
 const dir=mkdtempSync(join(tmpdir(),'iberfit-capture-sql-qa-'));
 try{
  for(const [name,bytes] of [['install-disabled.sql',install],['rollback-preuse.sql',rollback],['manifest.json',JSON.stringify({schema:'iberfit.capture.sql-stage.v1',projectRef,activationPerformed:false,installSha256:hash(install),rollbackSha256:hash(rollback),units:units.map(u=>({path:u.path,sha256:hash(u.source)}))},null,2)+'\n']])
   writeFileSync(join(dir,name),bytes,{flag:'wx',mode:0o600});
  return dir;
 }catch(error){rmSync(dir,{recursive:true,force:true});throw error;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==4||process.argv[2]!=='--project-ref')throw Error('CAPTURE_SQL_USAGE');
 console.log(stageCaptureSql({projectRef:process.argv[3]}));
}
