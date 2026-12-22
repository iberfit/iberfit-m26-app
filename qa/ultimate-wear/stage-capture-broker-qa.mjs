// Package the reviewed capture broker for a separate QA-only deployment.
// This is not an activation, migration, credential provisioning or deployment.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
export const QA_REF='gjztkdwfmunnzhtvxrsu';
export const PRODUCTION_REF='pjhmrhejsoofmouedavw';
export const SLUG='iberfit-capture-broker-v1';
const ROOT=fileURLToPath(new URL('../../',import.meta.url));
const SOURCE='qa/ultimate-wear/';
const ENTRY='final-release/broker/edge-candidate/index.ts';
export const MODULES=Object.freeze([
 'final-release/broker/server/configured-broker.mjs',
 'final-release/broker/server/composition.mjs',
 'final-release/broker/server/device-registry.mjs',
 'final-release/broker/server/handler.mjs',
 'final-release/broker/server/narrow-pool.mjs',
 'final-release/broker/server/owner-history.mjs',
 'final-release/autonomy/server/canonical-adapter.mjs',
 'final-release/autonomy/server/verified-context.mjs',
 'final-release/autonomy/originals/native-history-original.mjs',
 'ultimate-bilateral-recovery/server/bilateral.mjs',
]);
const OLD_IMPORT="from '../server/configured-broker.mjs'";
const NEW_IMPORT="from './review/final-release/broker/server/configured-broker.mjs'";
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function read(root,relative){
 const parts=(SOURCE+relative).split('/');
 let file=root;
 for(const part of parts){
  file=join(file,part);
  const st=lstatSync(file);
  if(st.isSymbolicLink())throw Error('CAPTURE_STAGE_SYMLINK');
 }
 const st=lstatSync(file);
 if(!st.isFile()||st.size<1||st.size>1000000)throw Error('CAPTURE_STAGE_SOURCE');
 return readFileSync(file);
}
export function stageCaptureBroker({root=ROOT,projectRef}={}){
 if(projectRef!==QA_REF)throw Error('CAPTURE_STAGE_QA_ONLY');
 return stageReviewedBroker(root,QA_REF);
}
// Offline production candidate only: typed, pinned entrypoint; no deploy or activation.
export function stageProductionCaptureBroker({root=ROOT,projectRef}={}){
 if(projectRef!==PRODUCTION_REF)throw Error('CAPTURE_STAGE_PRODUCTION_ONLY');
 return stageReviewedBroker(root,PRODUCTION_REF);
}
function stageReviewedBroker(root,projectRef){
 const production=projectRef===PRODUCTION_REF;
 const entry=read(root,ENTRY).toString('utf8');
 if(entry.split(OLD_IMPORT).length!==2||entry.includes(NEW_IMPORT))throw Error('CAPTURE_STAGE_ENTRY_DRIFT');
 const modules=MODULES.map(name=>[name,read(root,name)]);
 const dir=mkdtempSync(join(tmpdir(),'iberfit-capture-qa-'));
 try{
  const target=join(dir,'supabase','functions',SLUG),files=[];
  const put=(relative,bytes,source=null)=>{
   const dest=join(target,relative);mkdirSync(dirname(dest),{recursive:true});
   writeFileSync(dest,bytes,{flag:'wx',mode:0o600});
   files.push({path:relative,source,sha256:hash(bytes)});
  };
  let stagedEntry=entry.replace(OLD_IMPORT,NEW_IMPORT);
  if(production){
   const anchor='const handle=configureCaptureBroker({';
   if(stagedEntry.split(anchor).length!==2)throw Error('CAPTURE_STAGE_ENTRY_DRIFT');
   stagedEntry=stagedEntry.replace(anchor,anchor+'\n  projectRef:'+JSON.stringify(PRODUCTION_REF)+',').replace('CAPTURE_QA_CONFIGURATION_','CAPTURE_PRODUCTION_CONFIGURATION_');
  }
  put('index.ts',stagedEntry,SOURCE+ENTRY);
  for(const [name,bytes] of modules)put('review/'+name,bytes,SOURCE+name);
  const config='project_id = "'+projectRef+'"\n\n[functions.'+SLUG+']\nverify_jwt = true\n';
  writeFileSync(join(dir,'supabase','config.toml'),config,{flag:'wx',mode:0o600});
  writeFileSync(join(dir,production?'CAPTURE_PRODUCTION_STAGE.json':'CAPTURE_QA_STAGE.json'),JSON.stringify({
   schema:production?'iberfit.capture.production-stage.v1':'iberfit.capture.qa-stage.v1',projectRef,slug:SLUG,
   jwtRequired:true,enabled:false,deployed:false,configSha256:hash(config),files
  },null,2)+'\n',{flag:'wx',mode:0o600});
  return dir;
 }catch(error){rmSync(dir,{recursive:true,force:true});throw error;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==4||process.argv[2]!=='--project-ref')throw Error('CAPTURE_STAGE_USAGE');
 console.log(stageCaptureBroker({projectRef:process.argv[3]}));
}
