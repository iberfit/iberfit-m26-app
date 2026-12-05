import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  PRODUCTION_SURFACE_CONTRACT,
  validateProductionSurface,
  verifyProductionSurface
} from '../scripts/verify_production_surface.mjs';

const SOURCE_SHA='8c7fa3c3310b08d2126014a9912fd459ff9bec2e';
const SOURCE_BRANCH='canary/rc74-4';
const PROD_REF='pjhmrhejsoofmouedavw';
const PROD_URL=`https://${PROD_REF}.supabase.co`;
const QA_REF='gjztkdwfmunnzhtvxrsu';
const WORKER_VERSION=`m26-prod-${SOURCE_SHA.slice(0,12)}`;
const PREVIOUS_WORKER_VERSION='m26-prod-000000000000';

function fixtures(overrides={}){
  const version={
    sourceSha:SOURCE_SHA,
    sourceBranch:SOURCE_BRANCH,
    serviceWorkerVersion:WORKER_VERSION,
    environment:'PRODUCTION',
    projectRef:PROD_REF,
    qaOnly:false,
    production:true,
    ...(overrides.version||{})
  };
  const runtime={
    enabled:true,
    projectRef:PROD_REF,
    url:PROD_URL,
    publishableKey:'sb_publishable_contract_test_123456789',
    qaOnly:false,
    sourceSha:SOURCE_SHA,
    ...(overrides.runtime||{})
  };
  const swSource=[
    `const VERSION='${WORKER_VERSION}';`,
    `const PREVIOUS_VERSION='${PREVIOUS_WORKER_VERSION}';`,
  ].join('\n');
  const wrapperSource=[
    `const IBERFIT_SERVICE_WORKER_RELEASE='${WORKER_VERSION}';`,
    "importScripts('/m26/sw.js');",
  ].join('\n');
  return {
    versionSource:JSON.stringify(version),
    runtimeSource:`window.__IBERFIT_M26_RUNTIME__ = Object.freeze(${JSON.stringify(runtime)});`,
    indexSource:'<img class="m26-auth-logo" src="/m26/assets/brand/2027/iberfit-firma-oscuro.png" srcset="/m26/assets/brand/2027/iberfit-firma-oscuro.svg 1x"><link href="/src/m26/design/auth-native.css">',
    swSource:overrides.swSource||swSource,
    wrapperSource:overrides.wrapperSource||wrapperSource,
    sourceSha:SOURCE_SHA,
    sourceBranch:SOURCE_BRANCH,
    prodProjectRef:PROD_REF,
    prodSupabaseUrl:PROD_URL,
    qaProjectRef:QA_REF
  };
}

test('production surface contract validates exact provenance, PROD runtime and visual identity',()=>{
  const result=validateProductionSurface(fixtures());
  assert.equal(result.ok,true);
  assert.equal(result.contract,PRODUCTION_SURFACE_CONTRACT);
  assert.equal(result.sourceSha,SOURCE_SHA);
  assert.equal(result.serviceWorkerVersion,WORKER_VERSION);
});

test('production surface contract remains fail-closed for stale SHA, QA, privileged credentials and stale worker identity',()=>{
  assert.throws(()=>validateProductionSurface(fixtures({version:{sourceSha:'0'.repeat(40)}})),/PROD_SURFACE_VERSION_SHA_MISMATCH/u);
  assert.throws(()=>validateProductionSurface(fixtures({runtime:{projectRef:QA_REF}})),/PROD_SURFACE_RUNTIME_QA_LEAK/u);
  assert.throws(()=>validateProductionSurface(fixtures({runtime:{publishableKey:['service','role'].join('_')}})),/PROD_SURFACE_RUNTIME_PRIVILEGED_KEY_FORBIDDEN/u);
  assert.throws(
    ()=>validateProductionSurface(fixtures({wrapperSource:"const IBERFIT_SERVICE_WORKER_RELEASE='m26-prod-ffffffffffff';\nimportScripts('/m26/sw.js');"})),
    /PROD_SURFACE_SERVICE_WORKER_WRAPPER_VERSION_MISMATCH/u
  );
});

test('production surface accepts the no-store release guard appended after the canonical runtime object',()=>{
  const valid=fixtures();
  const guarded={
    ...valid,
    runtimeSource:`${valid.runtimeSource}
;(function iberfitReleaseGuard(runtime){
  const state={phase:'refresh',nested:{safe:true}};
  if(runtime?.sourceSha&&state.nested.safe)globalThis.__IBERFIT_RELEASE_GUARD_TEST__=state;
})(window.__IBERFIT_M26_RUNTIME__);
`
  };
  const result=validateProductionSurface(guarded);
  assert.equal(result.ok,true);
  assert.equal(result.sourceSha,SOURCE_SHA);
});

test('production surface runtime parser remains fail-closed for duplicate or malformed canonical assignments',()=>{
  const valid=fixtures();
  assert.throws(
    ()=>validateProductionSurface({...valid,runtimeSource:`${valid.runtimeSource}\n${valid.runtimeSource}`}),
    /PROD_SURFACE_RUNTIME_SCHEMA_INVALID/u
  );
  assert.throws(
    ()=>validateProductionSurface({...valid,runtimeSource:'window.__IBERFIT_M26_RUNTIME__ = Object.freeze({"enabled":true}' }),
    /PROD_SURFACE_RUNTIME_SCHEMA_INVALID/u
  );
});

test('production preflight retries transient propagation and validates one coherent deployed surface',async()=>{
  let versionRequests=0;
  const valid=fixtures();
  const fetchImpl=async url=>{
    const path=new URL(url).pathname;
    if(path==='/m26/version.json'){
      versionRequests+=1;
      const source=versionRequests===1
        ? fixtures({version:{sourceSha:'0'.repeat(40)}}).versionSource
        : valid.versionSource;
      return new Response(source,{status:200});
    }
    if(path==='/m26/runtime-config.js')return new Response(valid.runtimeSource,{status:200});
    if(path==='/m26/index.html')return new Response(valid.indexSource,{status:200});
    if(path==='/m26/sw.js')return new Response(valid.swSource,{status:200});
    if(path==='/m26/iberfit-sw.js')return new Response(valid.wrapperSource,{status:200});
    return new Response('',{status:404});
  };
  const retries=[];
  const result=await verifyProductionSurface({
    baseUrl:'https://preview.iberfit-m26-production.pages.dev',
    sourceSha:SOURCE_SHA,
    sourceBranch:SOURCE_BRANCH,
    prodProjectRef:PROD_REF,
    prodSupabaseUrl:PROD_URL,
    qaProjectRef:QA_REF,
    attempts:2,
    delayMs:1,
    timeoutMs:100,
    fetchImpl,
    sleepImpl:async()=>{},
    onRetry:event=>retries.push(event)
  });
  assert.equal(result.attempt,2);
  assert.equal(retries.length,1);
  assert.equal(retries[0].code,'PROD_SURFACE_VERSION_SHA_MISMATCH');
});

test('production surface rejects a stale pre-Norte index even with coherent release metadata',()=>{
  const valid=fixtures();
  const stale=valid.indexSource.replace(' srcset="/m26/assets/brand/2027/iberfit-firma-oscuro.svg 1x"','');
  assert.notEqual(stale,valid.indexSource);
  assert.throws(()=>validateProductionSurface({...valid,indexSource:stale}),/PROD_SURFACE_INDEX_MARKER_MISSING/u);
});


test('SIGNATURE production surface validates the actual source login shell, not merely a synthetic fixture',()=>{
  const actual=readFileSync(new URL('../public/m26/index.html',import.meta.url),'utf8');
  const valid=fixtures();
  assert.equal(validateProductionSurface({...valid,indexSource:actual}).ok,true);
  const wrongIdentity=actual.replace('iberfit-firma-oscuro.svg 1x','iberfit-isotipo-dorado.svg 1x');
  const wrongVariant=actual.replace('iberfit-firma-oscuro.svg 1x','iberfit-firma-claro.svg 1x');
  const missingFallback=actual.replace('src="/m26/assets/brand/2027/iberfit-firma-oscuro.png"','src="/wrong.png"');
  const missingStyles=actual.replace('/src/m26/design/auth-native.css','/wrong.css');
  for(const html of [wrongIdentity,wrongVariant,missingFallback,missingStyles,actual.replace('class="m26-auth-logo"','class="unrelated"')]){
    assert.notEqual(html,actual);
    assert.throws(()=>validateProductionSurface({...valid,indexSource:html}),/PROD_SURFACE_INDEX_MARKER_MISSING/u);
  }
});
