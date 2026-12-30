import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';
import {MAX_CANARY_EDGE_ATTEMPTS,isRetryableCanaryStaticFailure} from './m43-canary-edge-policy.mjs';
import {navigateCanaryLiveForCertification} from './canary-live-navigation.mjs';
import {buildCanaryImportFailureEvidence,classifyCanaryModuleMime} from './canary-import-evidence.mjs';

const CANARY_ORIGIN='https://m26-canary.iberfit.cl';
const QA_REF='gjztkdwfmunnzhtvxrsu';
const QA_ORIGIN=`https://${QA_REF}.supabase.co`;
const BASE_BRANCH='canary/rc74-4';
const EVIDENCE_DIR=path.resolve('recovery','prelaunch-live');
const expectedSha=String(
  process.env.M26_EXPECTED_CANARY_SHA ||
  (process.env.GITHUB_REF_NAME===BASE_BRANCH ? process.env.GITHUB_SHA : '') ||
  ''
).trim().toLowerCase();

function invariant(condition,code){
  if(!condition)throw new Error(code);
}

function canonicalSha(value){
  const sha=String(value||'').trim().toLowerCase();
  return /^[0-9a-f]{40}$/u.test(sha)?sha:'';
}

function sanitizeVersion(raw){
  return Object.freeze({
    sourceSha:canonicalSha(raw?.sourceSha||raw?.commit||raw?.sha),
    sourceBranch:String(raw?.sourceBranch||raw?.branch||'').trim(),
    qaOnly:raw?.qaOnly===true,
    projectRef:String(raw?.projectRef||'').trim(),
    version:String(raw?.version||'').trim().slice(0,120),
  });
}

async function fetchJson(url){
  const response=await fetch(url,{
    method:'GET',
    cache:'no-store',
    redirect:'error',
    headers:{'cache-control':'no-cache','pragma':'no-cache'},
  });
  invariant(response.ok,`PRELAUNCH_LIVE_HTTP_${response.status}`);
  return response.json();
}

async function inspectViewport(browser,{name,width,height}){
  const context=await browser.newContext({
    viewport:{width,height},
    locale:'es-ES',
    timezoneId:'America/Santiago',
    serviceWorkers:'block',
  });
  const page=await context.newPage();
  const blockedMutations=[];
  const forbiddenOrigins=[];
  const consoleErrors=[];
  // Keep only a categorical, privacy-safe bootstrap failure code. The raw
  // warning may include URLs or error details and must not reach QA artifacts.
  const bootstrapWarningCodes=[];
  const pageErrors=[];
  const requestFailures=[];
  const badResponses=[];
  const moduleMimeFailures=[];

  await page.route('**/*',async(route)=>{
    const request=route.request();
    let url;
    try{url=new URL(request.url());}
    catch{return route.abort();}
    const method=request.method().toUpperCase();
    if(!['GET','HEAD','OPTIONS'].includes(method)){
      blockedMutations.push({method,origin:url.origin,path:url.pathname.slice(0,180)});
      return route.abort();
    }
    if(url.hostname.endsWith('.supabase.co')&&url.origin!==QA_ORIGIN){
      forbiddenOrigins.push(url.origin);
      return route.abort();
    }
    return route.continue();
  });

  page.on('console',(message)=>{
    if(message.type()==='warning'&&String(message.text()||'').startsWith('[IBERFIT:bootstrap]')){
      const match=String(message.text()||'').match(/\bM26_[A-Z0-9_]+\b/u);
      bootstrapWarningCodes.push(match?.[0]||'M26_BOOTSTRAP_UNCLASSIFIED');
    }
    if(message.type()==='error'){
      const location=message.location?.()||{};
      consoleErrors.push({
        text:String(message.text()||'').slice(0,500),
        url:String(location.url||'').slice(0,300),
        lineNumber:Number.isInteger(location.lineNumber)?location.lineNumber:null,
        columnNumber:Number.isInteger(location.columnNumber)?location.columnNumber:null,
      });
    }
  });
  page.on('pageerror',(error)=>{
    pageErrors.push({
      name:String(error?.name||'Error').slice(0,80),
      message:String(error?.message||'').slice(0,500),
    });
  });
  page.on('requestfailed',(request)=>{
    let parsed;
    try{parsed=new URL(request.url());}catch{parsed=null;}
    requestFailures.push({
      method:String(request.method()||'').slice(0,16),
      origin:String(parsed?.origin||'invalid').slice(0,180),
      path:String(parsed?.pathname||'').slice(0,220),
      error:String(request.failure()?.errorText||'').slice(0,300),
    });
  });
  page.on('response',(response)=>{
    let parsed;
    try{parsed=new URL(response.url());}catch{parsed=null;}
    const status=response.status();
    if(status>=200&&status<300&&parsed?.origin===CANARY_ORIGIN&&/\.(?:js|mjs)$/u.test(parsed.pathname)&&response.request().resourceType()==='script'){
      const mime=classifyCanaryModuleMime(response.headers()['content-type']);
      if(mime)moduleMimeFailures.push({origin:parsed.origin,path:parsed.pathname,status,mime});
    }
    if(status<400)return;
    badResponses.push({
      status:response.status(),
      origin:String(parsed?.origin||'invalid').slice(0,180),
      path:String(parsed?.pathname||'').slice(0,220),
    });
  });

  try{
    const response=await navigateCanaryLiveForCertification(page,`${CANARY_ORIGIN}/?prelaunch=${Date.now()}`);
    invariant(response?.ok(),'PRELAUNCH_LIVE_DOCUMENT_NOT_OK');
    invariant(new URL(page.url()).origin===CANARY_ORIGIN,'PRELAUNCH_LIVE_REDIRECTED_ORIGIN');

    const lang=await page.locator('html').getAttribute('lang');
    invariant(lang==='es-ES','PRELAUNCH_LIVE_LANG_INVALID');

    const kicker=page.locator('.m26-auth-intro-kicker');
    invariant(await kicker.count()===1,'PRELAUNCH_LIVE_KICKER_MISSING');
    invariant(String(await kicker.textContent()||'').replace(/\s+/gu,' ').trim()==='Entrenamiento personal con criterio','PRELAUNCH_LIVE_KICKER_COPY_MISMATCH');

    const heading=page.locator('.m26-auth-intro h2');
    invariant(await heading.count()===1,'PRELAUNCH_LIVE_HEADING_MISSING');
    invariant(String(await heading.textContent()||'').replace(/\s+/gu,' ').trim()==='Todo tu proceso de entrenamiento, en un solo lugar.','PRELAUNCH_LIVE_HEADING_COPY_MISMATCH');

    const login=page.locator('form[data-auth-form="login"]');
    invariant(await login.isVisible(),'PRELAUNCH_LIVE_LOGIN_FORM_MISSING');

    const enter=page.getByRole('button',{name:'Entrar'});
    invariant(await enter.isVisible(),'PRELAUNCH_LIVE_ENTER_MISSING');
    invariant(await enter.isEnabled(),'PRELAUNCH_LIVE_ENTER_DISABLED');

    // Fail closed unless the actual, full app module graph imports on LIVE.
    // The minimal sign-in DOM alone is NOT sufficient for a green gate.
    // No app mount, password submission or state-changing RPC.
    let moduleOutcome='probe_error',importMessageCode='unclassified';
    try{
      const probe=await page.evaluate(async()=>{
        const moduleImport=import('/src/m26/app/application.js').then(
          module=>({outcome:typeof module.createM26Application==='function'?'ready':'missing_export'}),
          error=>{
            const text=String(error?.message||'');
            const code=/MIME type|non-JavaScript MIME/iu.test(text)?'module_mime'
              :/content security policy|violat(?:es|ion).*script-src/iu.test(text)?'module_csp'
              :/failed to resolve module specifier|bare specifier/iu.test(text)?'module_specifier'
              :/does not provide an export|ambiguous export/iu.test(text)?'module_export'
              :/failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/iu.test(text)?'module_fetch':'unclassified';
            return {outcome:error instanceof TypeError?'type_error':error instanceof SyntaxError?'syntax_error':error instanceof ReferenceError?'reference_error':'other_error',code};
          },
        );
        let timer;
        const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve({outcome:'timeout'}),45000);});
        try{return await Promise.race([moduleImport,deadline]);}
        finally{clearTimeout(timer);}
      });
      moduleOutcome=probe.outcome;
      importMessageCode=probe.code||'unclassified';
    }catch{/* Playwright probe failure is also fail-closed; retain a safe category. */}
    const moduleReady=moduleOutcome==='ready';
    if(!moduleReady){
      const evidence=buildCanaryImportFailureEvidence({name,outcome:moduleOutcome,badResponses,requestFailures,bootstrapWarningCodes,blockedMutations,forbiddenOrigins,pageErrors,consoleErrors,importMessageCode,moduleMimeFailures});
      const evidencePath=path.join(EVIDENCE_DIR,`PRELAUNCH_LIVE_CANARY_${name.toUpperCase()}_IMPORT_FAILURE.json`);
      await writeFile(evidencePath,`${JSON.stringify(evidence,null,2)}\n`,'utf8');
      console.error(`PRELAUNCH_LIVE_AUTH_IMPORT_DIAGNOSTICS=${JSON.stringify(evidence)}`);
    }
    invariant(moduleReady===true,'PRELAUNCH_LIVE_AUTH_MODULE_IMPORT_FAILED');

    const warningLocator=page.locator('.m26-notice.is-warning');
    const warningDiagnostics=[];
    for(let index=0,count=await warningLocator.count();index<count;index+=1){
      const notice=warningLocator.nth(index);
      const detail=await notice.evaluate((element)=>({
        tagName:String(element.tagName||'').toLowerCase(),
        className:String(element.className||'').slice(0,300),
        text:String(element.textContent||'').replace(/\s+/gu,' ').trim().slice(0,500),
        hidden:element.hidden===true,
        ariaHidden:element.getAttribute('aria-hidden'),
      }));
      warningDiagnostics.push(Object.freeze({...detail,visible:await notice.isVisible()}));
    }
    const visibleWarnings=warningDiagnostics.filter((warning)=>warning.visible===true);
    if(visibleWarnings.length){
      console.error(`PRELAUNCH_LIVE_WARNING_DIAGNOSTICS=${JSON.stringify({name,warnings:warningDiagnostics})}`);
    }else if(warningDiagnostics.length){
      console.log(`PRELAUNCH_LIVE_HIDDEN_WARNING_DIAGNOSTICS=${JSON.stringify({name,warnings:warningDiagnostics})}`);
    }

    const runtime=await page.evaluate(()=>{
      const raw=globalThis.__IBERFIT_M26_RUNTIME__||{};
      return {
        enabled:raw.enabled===true,
        qaOnly:raw.qaOnly===true,
        projectRef:String(raw.projectRef||''),
        url:String(raw.url||''),
        keyPresent:Boolean(String(raw.publishableKey||raw.anonKey||'')),
        version:String(raw.version||'').slice(0,120),
      };
    });
    invariant(runtime.enabled===true,'PRELAUNCH_LIVE_RUNTIME_DISABLED');
    invariant(runtime.qaOnly===true,'PRELAUNCH_LIVE_RUNTIME_NOT_QA');
    invariant(runtime.projectRef===QA_REF,'PRELAUNCH_LIVE_PROJECT_REF_MISMATCH');
    invariant(new URL(runtime.url).origin===QA_ORIGIN,'PRELAUNCH_LIVE_QA_ORIGIN_MISMATCH');
    invariant(runtime.keyPresent===true,'PRELAUNCH_LIVE_PUBLIC_KEY_MISSING');

    const layout=await page.evaluate(()=>({
      scrollWidth:document.documentElement.scrollWidth,
      clientWidth:document.documentElement.clientWidth,
      scrollHeight:document.documentElement.scrollHeight,
      clientHeight:document.documentElement.clientHeight,
    }));

    const screenshot=path.join(EVIDENCE_DIR,`PRELAUNCH_LIVE_CANARY_${name.toUpperCase()}.png`);
    await page.screenshot({path:screenshot,fullPage:true});

    const diagnostic=Object.freeze({
      schema:'iberfit.prelaunch.live-canary-diagnostic.v1',
      generatedAt:new Date().toISOString(),
      name,width,height,
      pageUrl:String(page.url()).slice(0,300),
      runtime,
      layout,
      warningNotices:warningDiagnostics,
      bootstrapWarningCodes,
      blockedMutations,
      forbiddenOrigins,
      consoleErrors,
      pageErrors,
      requestFailures,
      badResponses,
      screenshot:path.relative(process.cwd(),screenshot).replaceAll(path.sep,'/'),
    });
    const diagnosticPath=path.join(EVIDENCE_DIR,`PRELAUNCH_LIVE_CANARY_${name.toUpperCase()}_DIAGNOSTIC.json`);
    await writeFile(diagnosticPath,`${JSON.stringify(diagnostic,null,2)}\n`,'utf8');

    if(consoleErrors.length||pageErrors.length||requestFailures.length||badResponses.length){
      console.error(`PRELAUNCH_LIVE_DIAGNOSTICS=${JSON.stringify(diagnostic)}`);
    }

    if(isRetryableCanaryStaticFailure({badResponses,blockedMutations,forbiddenOrigins,pageErrors})){
      console.warn(`PRELAUNCH_CANARY_EDGE_TRANSIENT_5XX=${JSON.stringify({name,badResponses})}`);
      throw new Error('PRELAUNCH_CANARY_EDGE_TRANSIENT_5XX');
    }
    invariant(visibleWarnings.length===0,'PRELAUNCH_LIVE_WARNING_VISIBLE');
    invariant(layout.scrollWidth<=layout.clientWidth+1,'PRELAUNCH_LIVE_HORIZONTAL_OVERFLOW');
    invariant(blockedMutations.length===0,'PRELAUNCH_LIVE_UNEXPECTED_MUTATION_REQUEST');
    invariant(forbiddenOrigins.length===0,'PRELAUNCH_LIVE_FORBIDDEN_SUPABASE_ORIGIN');
    invariant(pageErrors.length===0,'PRELAUNCH_LIVE_PAGE_ERROR');
    invariant(consoleErrors.length===0,'PRELAUNCH_LIVE_CONSOLE_ERROR');

    return Object.freeze({
      name,width,height,
      runtime,
      layout,
      warningNotices:warningDiagnostics.length,
      visibleWarningNotices:visibleWarnings.length,
      blockedMutationRequests:blockedMutations.length,
      forbiddenSupabaseOrigins:forbiddenOrigins.length,
      consoleErrors:consoleErrors.length,
      pageErrors:pageErrors.length,
      requestFailures:requestFailures.length,
      badResponses:badResponses.length,
      diagnostic:path.relative(process.cwd(),diagnosticPath).replaceAll(path.sep,'/'),
      screenshot:path.relative(process.cwd(),screenshot).replaceAll(path.sep,'/'),
    });
  }finally{
    await context.close().catch(()=>{});
  }
}

async function certifyViewport(browser,viewport){
  for(let attempt=1;attempt<=MAX_CANARY_EDGE_ATTEMPTS;attempt+=1){
    try{
      const result=await inspectViewport(browser,viewport);
      if(attempt>1)console.log(`PRELAUNCH_CANARY_EDGE_RECOVERED=${viewport.name}:${attempt}`);
      return Object.freeze({...result,edgeAttempts:attempt});
    }catch(error){
      if(error?.message!=='PRELAUNCH_CANARY_EDGE_TRANSIENT_5XX')throw error;
      if(attempt===MAX_CANARY_EDGE_ATTEMPTS)
        throw new Error('PRELAUNCH_CANARY_EDGE_5XX_PERSISTENT');
      await new Promise((resolve)=>setTimeout(resolve,2000*attempt));
    }
  }
  throw new Error('PRELAUNCH_CANARY_EDGE_5XX_PERSISTENT');
}

await mkdir(EVIDENCE_DIR,{recursive:true});

async function readCertifiedVersion(){
  const version=sanitizeVersion(await fetchJson(`${CANARY_ORIGIN}/version.json?prelaunch=${Date.now()}`));
  invariant(version.sourceSha,'PRELAUNCH_LIVE_VERSION_SHA_INVALID');
  invariant(version.sourceBranch===BASE_BRANCH,'PRELAUNCH_LIVE_VERSION_BRANCH_MISMATCH');
  invariant(version.qaOnly===true,'PRELAUNCH_LIVE_VERSION_NOT_QA');
  invariant(version.projectRef===QA_REF,'PRELAUNCH_LIVE_VERSION_PROJECT_MISMATCH');
  return version;
}
if(expectedSha)invariant(canonicalSha(expectedSha)===expectedSha,'PRELAUNCH_EXPECTED_SHA_INVALID');
let version;
for(let attempt=1;attempt<=6;attempt+=1){
  version=await readCertifiedVersion();
  if(!expectedSha||version.sourceSha===expectedSha)break;
  console.log(`PRELAUNCH_CANARY_VERSION_PROPAGATION=${attempt}:${version.sourceSha}`);
  if(attempt<6)await new Promise(resolve=>setTimeout(resolve,4000));
}
if(expectedSha)invariant(version.sourceSha===expectedSha,'PRELAUNCH_LIVE_DEPLOY_SHA_MISMATCH');

const browser=await chromium.launch({headless:true});
let viewports;
try{
  viewports=[];
  viewports.push(await certifyViewport(browser,{name:'desktop',width:1440,height:1000}));
  viewports.push(await certifyViewport(browser,{name:'mobile',width:390,height:844}));
}finally{
  await browser.close().catch(()=>{});
}

const finalVersion=await readCertifiedVersion();
invariant(finalVersion.sourceSha===version.sourceSha,'PRELAUNCH_LIVE_DEPLOY_SHA_MISMATCH');

const evidence=Object.freeze({
  schema:'iberfit.prelaunch.live-canary-gate.v1',
  generatedAt:new Date().toISOString(),
  origin:CANARY_ORIGIN,
  expectedSha:expectedSha||null,
  version,
  viewports,
  mutationsPerformed:false,
  productionTouched:false,
  ok:true,
});

const evidencePath=path.join(EVIDENCE_DIR,'PRELAUNCH_LIVE_CANARY_GATE.json');
await writeFile(evidencePath,`${JSON.stringify(evidence,null,2)}\n`,'utf8');

console.log(JSON.stringify({
  ok:true,
  sourceSha:version.sourceSha,
  sourceBranch:version.sourceBranch,
  qaOnly:version.qaOnly,
  projectRef:version.projectRef,
  desktopOverflow:viewports[0].layout.scrollWidth>viewports[0].layout.clientWidth+1,
  mobileOverflow:viewports[1].layout.scrollWidth>viewports[1].layout.clientWidth+1,
  mutationsPerformed:false,
  productionTouched:false,
  evidence:path.relative(process.cwd(),evidencePath).replaceAll(path.sep,'/'),
},null,2));
