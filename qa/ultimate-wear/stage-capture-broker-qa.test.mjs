import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync,mkdtempSync,mkdirSync,symlinkSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {stageCaptureBroker,stageProductionCaptureBroker,QA_REF,PRODUCTION_REF,SLUG,MODULES} from './stage-capture-broker-qa.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
test('Capture bundle refuses unspecified or production target before reading files',()=>{
 for(const projectRef of [undefined,'pjhmrhejsoofmouedavw','other'])
  assert.throws(()=>stageCaptureBroker({root:'/nonexistent',projectRef}),/QA_ONLY/);
});
test('Capture bundle contains exact reviewed module closure, JWT config and disabled runtime',async()=>{
 const dir=stageCaptureBroker({projectRef:QA_REF});
 try{
  const base=join(dir,'supabase','functions',SLUG);
  const manifest=JSON.parse(readFileSync(join(dir,'CAPTURE_QA_STAGE.json'),'utf8'));
  assert.equal(manifest.files.length,MODULES.length+1);
  assert.equal(manifest.projectRef,QA_REF);assert.equal(manifest.enabled,false);assert.equal(manifest.deployed,false);
  const config=readFileSync(join(dir,'supabase','config.toml'));
  assert.equal(manifest.configSha256,sha(config));
  assert.match(config.toString(),/verify_jwt = true/);
  assert.deepEqual(readdirSync(join(dir,'supabase','functions')),[SLUG]);
  for(const f of manifest.files){
   const staged=readFileSync(join(base,f.path));
   assert.equal(sha(staged),f.sha256);
   if(f.path!=='index.ts')assert.deepEqual(staged,readFileSync(join(root,f.source)));
  }
  const {configureCaptureBroker}=await import(pathToFileURL(join(base,'review/final-release/broker/server/configured-broker.mjs')));
  let touched=0;
  const handle=configureCaptureBroker({getEnv:()=>undefined,makePool:()=>{touched++;throw Error('unexpected')},fetchImpl:()=>{touched++;throw Error('unexpected')}});
  const response=await handle(new Request('https://example.invalid',{method:'POST',headers:{origin:'https://m26-canary.iberfit.cl','content-type':'application/json'},body:'{}'}));
  assert.equal(response.ok,false);assert.equal(touched,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('Capture stage refuses symlinked source and incomplete module closure',()=>{
 const dir=mkdtempSync(join(tmpdir(),'capture-stage-fixture-'));
 try{
  const path=join(dir,'qa/ultimate-wear/final-release/broker/edge-candidate/index.ts');
  mkdirSync(dirname(path),{recursive:true});
  symlinkSync(join(root,'qa/ultimate-wear/final-release/broker/edge-candidate/index.ts'),path);
  assert.throws(()=>stageCaptureBroker({root:dir,projectRef:QA_REF}),/SYMLINK/);
  rmSync(path);
  writeFileSync(path,"import {configureCaptureBroker} from '../server/configured-broker.mjs';");
  assert.throws(()=>stageCaptureBroker({root:dir,projectRef:QA_REF}),/ENOENT/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('production bundle is explicitly pinned, private, JWT required and never deployed by staging',async()=>{
 for(const projectRef of [undefined,QA_REF,'other'])assert.throws(()=>stageProductionCaptureBroker({root:'/nonexistent',projectRef}),/PRODUCTION_ONLY/);
 const dir=stageProductionCaptureBroker({projectRef:PRODUCTION_REF});
 try{
  const base=join(dir,'supabase','functions',SLUG);
  const manifest=JSON.parse(readFileSync(join(dir,'CAPTURE_PRODUCTION_STAGE.json'),'utf8'));
  assert.equal(manifest.projectRef,PRODUCTION_REF);assert.equal(manifest.enabled,false);assert.equal(manifest.deployed,false);
  const config=readFileSync(join(dir,'supabase','config.toml'),'utf8');
  assert.match(config,new RegExp(PRODUCTION_REF));assert.match(config,/verify_jwt = true/);assert.ok(!config.includes(QA_REF));
  const entry=readFileSync(join(base,'index.ts'),'utf8');assert.ok(entry.includes('projectRef:"'+PRODUCTION_REF+'"'));
  for(const f of manifest.files)assert.equal(sha(readFileSync(join(base,f.path))),f.sha256);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
