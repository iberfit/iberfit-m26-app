import {pathToFileURL} from 'node:url';
import {verifyProductionModuleGraph} from './verify_production_module_graph.mjs';
import {verifyUntilStable} from './stable_verification.mjs';
import {
  productionServiceWorkerVersion,
  validateServiceWorkerReleaseIdentity,
} from './service_worker_release_identity.mjs';

export const PRODUCTION_SURFACE_CONTRACT='iberfit.production.surface.v2';

const DEFAULT_ATTEMPTS=30;
const DEFAULT_DELAY_MS=2_000;
const DEFAULT_TIMEOUT_MS=10_000;
const DEFAULT_CLI_STABLE_PASSES=3;
const privilegedRolePattern=new RegExp(['service','[_-]?','role'].join(''),'iu');

function fail(code){
  const error=new Error(code);
  error.code=code;
  throw error;
}

function required(value,code){
  const normalized=String(value||'').trim();
  if(!normalized)fail(code);
  return normalized;
}

function positiveInteger(value,fallback,code){
  if(value===undefined||value===null||value==='')return fallback;
  const parsed=Number(value);
  if(!Number.isSafeInteger(parsed)||parsed<1)fail(code);
  return parsed;
}

function exactBaseUrl(value){
  const raw=required(value,'PROD_SURFACE_BASE_URL_MISSING');
  let url;
  try{url=new URL(raw);}catch{fail('PROD_SURFACE_BASE_URL_INVALID');}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!['','/'].includes(url.pathname)){
    fail('PROD_SURFACE_BASE_URL_INVALID');
  }
  return url.origin;
}

function parseJson(source,code){
  try{return JSON.parse(source);}catch{fail(code);}
}

function parseRuntime(source){
  const text=String(source);
  const marker='window.__IBERFIT_M26_RUNTIME__ = Object.freeze(';
  const markerIndex=text.indexOf(marker);
  if(markerIndex<0||text.indexOf(marker,markerIndex+marker.length)>=0){
    fail('PROD_SURFACE_RUNTIME_SCHEMA_INVALID');
  }

  let cursor=markerIndex+marker.length;
  while(cursor<text.length&&/\s/u.test(text[cursor]))cursor+=1;
  if(text[cursor]!=='{')fail('PROD_SURFACE_RUNTIME_SCHEMA_INVALID');

  const objectStart=cursor;
  let depth=0;
  let inString=false;
  let escaped=false;
  let objectEnd=-1;

  for(;cursor<text.length;cursor+=1){
    const char=text[cursor];
    if(inString){
      if(escaped){
        escaped=false;
        continue;
      }
      if(char==='\\'){
        escaped=true;
        continue;
      }
      if(char==='"')inString=false;
      continue;
    }
    if(char==='"'){
      inString=true;
      continue;
    }
    if(char==='{'){
      depth+=1;
      continue;
    }
    if(char==='}'){
      depth-=1;
      if(depth<0)fail('PROD_SURFACE_RUNTIME_SCHEMA_INVALID');
      if(depth===0){
        objectEnd=cursor+1;
        break;
      }
    }
  }

  if(objectEnd<0||inString||depth!==0)fail('PROD_SURFACE_RUNTIME_SCHEMA_INVALID');
  if(!/^\s*\)\s*;/u.test(text.slice(objectEnd)))fail('PROD_SURFACE_RUNTIME_SCHEMA_INVALID');
  return parseJson(text.slice(objectStart,objectEnd),'PROD_SURFACE_RUNTIME_SCHEMA_INVALID');
}


/** Validate the published runtime against the separately attested backend.
 * A Pages-only release cannot itself grant SQL, deploy Edge, or change Auth.
 */
export function enforceDatedTrainingReleaseMode(runtime, expectedMode){
  if(expectedMode===undefined||expectedMode===null||expectedMode==='')return true;
  if(expectedMode==='closed'){
    if(runtime?.datedTrainingProductionReleased!==false||
       runtime?.datedTrainingProductionStartsEnabled!==false)
      fail('PROD_SURFACE_DATED_RELEASE_NOT_CLOSED');
    return true;
  }
  if(expectedMode==='active'){
    if(runtime?.datedTrainingProductionReleased!==true||
       runtime?.datedTrainingProductionStartsEnabled!==true)
      fail('PROD_SURFACE_DATED_RELEASE_NOT_ACTIVE');
    return true;
  }
  fail('PROD_SURFACE_DATED_MODE_NOT_AUTHORIZED');
}

export function validateProductionSurface({
  versionSource,
  runtimeSource,
  indexSource,
  swSource,
  wrapperSource,
  sourceSha,
  sourceBranch,
  prodProjectRef,
  prodSupabaseUrl,
  qaProjectRef,
  expectedDatedTrainingMode,
}){
  const expectedSha=required(sourceSha,'PROD_SURFACE_SOURCE_SHA_MISSING');
  if(!/^[0-9a-f]{40}$/u.test(expectedSha))fail('PROD_SURFACE_SOURCE_SHA_INVALID');
  const expectedBranch=required(sourceBranch,'PROD_SURFACE_SOURCE_BRANCH_MISSING');
  const expectedProjectRef=required(prodProjectRef,'PROD_SURFACE_PROJECT_REF_MISSING');
  const expectedSupabaseUrl=required(prodSupabaseUrl,'PROD_SURFACE_SUPABASE_URL_MISSING');
  const forbiddenQaRef=required(qaProjectRef,'PROD_SURFACE_QA_REF_MISSING');
  const expectedWorkerVersion=productionServiceWorkerVersion(expectedSha);

  const version=parseJson(String(versionSource),'PROD_SURFACE_VERSION_SCHEMA_INVALID');
  if(version.sourceSha!==expectedSha)fail('PROD_SURFACE_VERSION_SHA_MISMATCH');
  if(version.sourceBranch!==expectedBranch)fail('PROD_SURFACE_VERSION_BRANCH_MISMATCH');
  if(version.environment!=='PRODUCTION'||version.production!==true||version.qaOnly!==false){
    fail('PROD_SURFACE_VERSION_ENVIRONMENT_INVALID');
  }
  if(version.projectRef!==expectedProjectRef)fail('PROD_SURFACE_VERSION_PROJECT_REF_MISMATCH');
  if(version.serviceWorkerVersion!==undefined&&version.serviceWorkerVersion!==expectedWorkerVersion){
    fail('PROD_SURFACE_WORKER_VERSION_METADATA_MISMATCH');
  }

  const runtimeText=String(runtimeSource);
  if(runtimeText.includes(forbiddenQaRef))fail('PROD_SURFACE_RUNTIME_QA_LEAK');
  if(privilegedRolePattern.test(runtimeText))fail('PROD_SURFACE_RUNTIME_PRIVILEGED_KEY_FORBIDDEN');
  const runtime=parseRuntime(runtimeText);
  if(runtime.enabled!==true)fail('PROD_SURFACE_RUNTIME_NOT_ENABLED');
  if(runtime.qaOnly!==false)fail('PROD_SURFACE_RUNTIME_QA_ONLY_INVALID');
  if(runtime.projectRef!==expectedProjectRef)fail('PROD_SURFACE_RUNTIME_PROJECT_REF_MISMATCH');
  if(runtime.url!==expectedSupabaseUrl)fail('PROD_SURFACE_RUNTIME_URL_MISMATCH');
  if(runtime.sourceSha!==expectedSha)fail('PROD_SURFACE_RUNTIME_SHA_MISMATCH');
  enforceDatedTrainingReleaseMode(runtime,expectedDatedTrainingMode);
  if(typeof runtime.publishableKey!=='string'||!runtime.publishableKey.startsWith('sb_publishable_')){
    fail('PROD_SURFACE_RUNTIME_PUBLISHABLE_KEY_INVALID');
  }

  const index=String(indexSource);
  // The approved 2027 signature is now the preauth master. Keep the PNG
  // fallback and exact stylesheet contract; reject stale isotipo-only shells.
  // Match the actual image tag, not unrelated comments or asset references.
  const loginMarks=[...index.matchAll(/<img\b[^>]*\bclass="m26-auth-logo"[^>]*>/gu)];
  if(loginMarks.length!==1||
    !/\ssrc="\/m26\/assets\/brand\/2027\/iberfit-firma-oscuro\.png"/u.test(loginMarks[0][0])||
    !/\ssrcset="\/m26\/assets\/brand\/2027\/iberfit-firma-oscuro\.svg 1x"/u.test(loginMarks[0][0])||
    !index.includes('/src/m26/design/auth-native.css'))
    fail('PROD_SURFACE_INDEX_MARKER_MISSING');

  try{
    validateServiceWorkerReleaseIdentity({
      swSource:String(swSource||''),
      wrapperSource:String(wrapperSource||''),
      expectedVersion:expectedWorkerVersion,
    });
  }catch(error){
    fail(`PROD_SURFACE_${error?.code||error?.message||'SERVICE_WORKER_IDENTITY_INVALID'}`);
  }

  return {
    ok:true,
    contract:PRODUCTION_SURFACE_CONTRACT,
    sourceSha:expectedSha,
    sourceBranch:expectedBranch,
    projectRef:expectedProjectRef,
    serviceWorkerVersion:expectedWorkerVersion,
  };
}

async function fetchText(fetchImpl,url,timeoutMs,path){
  let response;
  try{
    response=await fetchImpl(url,{
      headers:{'cache-control':'no-cache','pragma':'no-cache'},
      signal:AbortSignal.timeout(timeoutMs)
    });
  }catch{fail(`PROD_SURFACE_FETCH_FAILED:${path}`);}
  if(!response.ok)fail(`PROD_SURFACE_HTTP_${response.status}:${path}`);
  return response.text();
}

function verificationUrl(baseUrl,path,sourceSha,attempt){
  const url=new URL(path,`${baseUrl}/`);
  url.searchParams.set('verify',`${sourceSha}.${attempt}`);
  return url;
}

export async function verifyProductionSurface({
  baseUrl,
  expectedDatedTrainingMode,
  sourceSha,
  sourceBranch,
  prodProjectRef,
  prodSupabaseUrl,
  qaProjectRef,
  attempts=DEFAULT_ATTEMPTS,
  stablePasses=1,
  delayMs=DEFAULT_DELAY_MS,
  timeoutMs=DEFAULT_TIMEOUT_MS,
  fetchImpl=globalThis.fetch,
  sleepImpl=(ms)=>new Promise(resolve=>setTimeout(resolve,ms)),
  onRetry=()=>{},
  onPass=()=>{}
}){
  const origin=exactBaseUrl(baseUrl);
  const totalAttempts=positiveInteger(attempts,DEFAULT_ATTEMPTS,'PROD_SURFACE_ATTEMPTS_INVALID');
  const requiredStablePasses=positiveInteger(stablePasses,1,'PROD_SURFACE_STABLE_PASSES_INVALID');
  const waitMs=positiveInteger(delayMs,DEFAULT_DELAY_MS,'PROD_SURFACE_DELAY_INVALID');
  const requestTimeoutMs=positiveInteger(timeoutMs,DEFAULT_TIMEOUT_MS,'PROD_SURFACE_TIMEOUT_INVALID');
  if(requiredStablePasses>totalAttempts)fail('PROD_SURFACE_STABLE_PASSES_EXCEED_ATTEMPTS');
  if(typeof fetchImpl!=='function')fail('PROD_SURFACE_FETCH_UNAVAILABLE');

  try{
    const stable=await verifyUntilStable({
      attempts:totalAttempts,
      stablePasses:requiredStablePasses,
      delayMs:waitMs,
      sleepImpl,
      onFailure:({attempt,totalAttempts:attemptLimit,code})=>onRetry({
        attempt,
        totalAttempts:attemptLimit,
        code,
      }),
      onPass,
      verifyAttempt:async(attempt)=>{
        const [versionSource,runtimeSource,indexSource,swSource,wrapperSource]=await Promise.all([
          fetchText(fetchImpl,verificationUrl(origin,'/m26/version.json',sourceSha,attempt),requestTimeoutMs,'version'),
          fetchText(fetchImpl,verificationUrl(origin,'/m26/runtime-config.js',sourceSha,attempt),requestTimeoutMs,'runtime'),
          fetchText(fetchImpl,verificationUrl(origin,'/m26/index.html',sourceSha,attempt),requestTimeoutMs,'index'),
          fetchText(fetchImpl,verificationUrl(origin,'/m26/sw.js',sourceSha,attempt),requestTimeoutMs,'service-worker-runtime'),
          fetchText(fetchImpl,verificationUrl(origin,'/m26/iberfit-sw.js',sourceSha,attempt),requestTimeoutMs,'service-worker-wrapper'),
        ]);
        return validateProductionSurface({
          versionSource,
          runtimeSource,
          indexSource,
          swSource,
          wrapperSource,
          sourceSha,
          sourceBranch,
          prodProjectRef,
          prodSupabaseUrl,
          qaProjectRef,
          expectedDatedTrainingMode,
        });
      },
    });

    return {
      ...stable.result,
      baseUrl:origin,
      attempt:stable.attempt,
      stablePasses:stable.consecutivePasses,
      requiredStablePasses:stable.requiredStablePasses,
    };
  }catch(error){
    const code=error?.code||error?.message||'PROD_SURFACE_UNKNOWN_FAILURE';
    fail(`PROD_SURFACE_VERIFY_FAILED:${code}`);
  }
}

async function main(){
  const result=await verifyProductionSurface({
    baseUrl:process.env.M26_VERIFY_BASE_URL,
    sourceSha:process.env.M26_VERIFY_SOURCE_SHA,
    sourceBranch:process.env.M26_VERIFY_SOURCE_BRANCH,
    prodProjectRef:process.env.M26_VERIFY_PROD_PROJECT_REF,
    prodSupabaseUrl:process.env.M26_VERIFY_PROD_SUPABASE_URL,
    qaProjectRef:process.env.M26_VERIFY_QA_PROJECT_REF,
    expectedDatedTrainingMode:process.env.M26_VERIFY_DATED_TRAINING_MODE,
    attempts:process.env.M26_VERIFY_ATTEMPTS,
    stablePasses:process.env.M26_VERIFY_STABLE_PASSES||DEFAULT_CLI_STABLE_PASSES,
    delayMs:process.env.M26_VERIFY_DELAY_MS,
    timeoutMs:process.env.M26_VERIFY_TIMEOUT_MS,
    onRetry:({attempt,totalAttempts,code})=>console.warn(`PROD_SURFACE_VERIFY_RETRY:${attempt}/${totalAttempts}:${code}`),
    onPass:({attempt,totalAttempts,consecutivePasses,requiredStablePasses})=>console.log(
      `PROD_SURFACE_VERIFY_STABLE:${attempt}/${totalAttempts}:${consecutivePasses}/${requiredStablePasses}`,
    ),
  });
  const deep=await verifyProductionModuleGraph({
    baseUrl:process.env.M26_VERIFY_BASE_URL,
    sourceSha:process.env.M26_VERIFY_SOURCE_SHA,
    sourceBranch:process.env.M26_VERIFY_SOURCE_BRANCH,
    prodProjectRef:process.env.M26_VERIFY_PROD_PROJECT_REF,
    prodSupabaseUrl:process.env.M26_VERIFY_PROD_SUPABASE_URL,
    qaProjectRef:process.env.M26_VERIFY_QA_PROJECT_REF,
    attempts:Number(process.env.M26_VERIFY_DEEP_ATTEMPTS||2),
    delayMs:Number(process.env.M26_VERIFY_DEEP_DELAY_MS||1500),
    timeoutMs:Number(process.env.M26_VERIFY_TIMEOUT_MS||DEFAULT_TIMEOUT_MS),
    onRetry:({attempt,totalAttempts,code})=>console.warn(`PROD_DEEP_VERIFY_RETRY:${attempt}/${totalAttempts}:${code}`),
  });
  console.log(JSON.stringify({...result,deepModuleGraph:deep},null,2));
}

const isMain=process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href;
if(isMain){
  main().catch(error=>{
    console.error(error?.message||error);
    process.exitCode=1;
  });
}
