// CP23: reconstruct source-only recovery directories from observed exact bytes.
// No external imports, network, credentials, deployment or runtime assertion.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {loadObservation,verifyObservedFiles} from './m44_edge_live_source_observation.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const FALLBACK_SLUG='iberfit-exercise-media-auto-factory-v1';
const FALLBACK_PATH='supabase/functions/'+FALLBACK_SLUG+'/deno.json';
const FALLBACK_HASH='5f1c69e365acfb48147f4f9c2806b4228ba91f920fc7723b25185e275bd29537';
const fail=code=>{throw Error('M44_EDGE_STAGE_'+code);};
const sha=b=>createHash('sha256').update(b).digest('hex');
function checked(root,relative,hash){
 const p=path.resolve(root,relative);
 if(!p.startsWith(root+path.sep)||fs.realpathSync(p)!==p)fail('SOURCE_PATH');
 const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.size<1||s.size>500000)fail('SOURCE_SIZE');
  const b=fs.readFileSync(fd);if(b.length!==s.size||sha(b)!==hash)fail('SOURCE_DRIFT');
  return b;
 }finally{fs.closeSync(fd);}
}
export function stageObservedSources({root=ROOT,manifest=loadObservation(root),destination}={}){
 root=fs.realpathSync(root);
 // Refuse pre-existing dirs and stage only under a caller-created exact parent.
 if(typeof destination!=='string'||!path.isAbsolute(destination)||fs.existsSync(destination)||
  fs.realpathSync(path.dirname(destination))!==path.dirname(destination))fail('DESTINATION');
 verifyObservedFiles(manifest,root);
 const fallback=checked(root,FALLBACK_PATH,FALLBACK_HASH);
 const config=JSON.parse(fallback.toString('utf8'));
 if(Object.keys(config).length!==1||!config.imports||Array.isArray(config.imports)||typeof config.imports!=='object'||Object.keys(config.imports).length!==0)fail('CANDIDATE_CONFIG');
 fs.mkdirSync(destination,{mode:0o700});
 try{
  let exact=0,candidates=0,excluded=0,files=0;
  for(const f of manifest.functions){
   const category=f.policy==='recovery_evidence_only'?'recovery-evidence-only':'non-deployable-evidence';
   if(category==='non-deployable-evidence')excluded++;
   const dir=path.join(destination,category,f.slug);fs.mkdirSync(dir,{recursive:true,mode:0o700});
   const entries=[];
   for(const entry of f.files){
    const bytes=checked(root,entry.repository_path,entry.sha256);
    const out=path.join(dir,entry.bundle_path);fs.mkdirSync(path.dirname(out),{recursive:true,mode:0o700});
    fs.writeFileSync(out,bytes,{flag:'wx',mode:0o600});
    if(sha(fs.readFileSync(out))!==entry.sha256)fail('COPY_DRIFT');
    entries.push({bundlePath:entry.bundle_path,sha256:entry.sha256,status:'OBSERVED_EXACT'});
    files++;
   }
   if(f.missing_reported_files.length){
    if(f.slug!==FALLBACK_SLUG||JSON.stringify(f.missing_reported_files)!=='["deno.json"]')fail('UNEXPECTED_GAP');
    const out=path.join(dir,'deno.json');
    fs.writeFileSync(out,fallback,{flag:'wx',mode:0o600});
    if(sha(fs.readFileSync(out))!==FALLBACK_HASH)fail('COPY_DRIFT');
    entries.push({bundlePath:'deno.json',sha256:FALLBACK_HASH,status:'REPOSITORY_CANDIDATE_NOT_OBSERVED'});
    candidates++;
   }else exact++;
   fs.writeFileSync(path.join(dir,'m44-recovery-evidence.json'),JSON.stringify({slug:f.slug,policy:f.policy,observedVersion:f.version,
    sourceFiles:entries,deployAuthorized:false,bundleRebuildVerified:false,runtimeRecoveryVerified:false},null,2)+'\n',{flag:'wx',mode:0o600});
  }
  return Object.freeze({sourceDirectoriesMaterialized:manifest.functions.length,observedFilesRechecked:files,exactReportedSourceSets:exact,
   candidateConfigSets:candidates,nonDeployableEvidenceSets:excluded,declaredImportMapsComplete:false,
   bundleRebuildVerified:false,runtimeRecoveryVerified:false,platformRecoveryVerified:false,deployAuthorized:false});
 }catch(e){fs.rmSync(destination,{recursive:true,force:true});throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'m44-edge-stage-'));
 try{console.log('M44_EDGE_RECOVERY_STAGING '+JSON.stringify(stageObservedSources({destination:path.join(temp,'sources')})));}
 catch{console.error('M44_EDGE_RECOVERY_STAGING_FAILED');process.exitCode=1;}
 finally{fs.rmSync(temp,{recursive:true,force:true});}
}
