import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {allowedU56SyntheticWrite,openU56ClientReadOnly,certifyU56OnlineCoachPublish,certifyU57ExistingClientReadback} from './u56-qa-publish.mjs';
import {permittedU58ExecutionWrite} from './u58-execution-policy.mjs';
import {certifyU58ExistingClientExecution} from './u58-existing-session-client.mjs';
import {certifyU59CoachConfirmedReadback} from './u59-coach-readback.mjs';
import {newU47Scope,u47WriteAuthorized} from './u47-running-policy.mjs';
import {certifyU47RunningClientLifecycle} from './u47-fresh-running-e2e.mjs';
import {certifyU48ExistingRunning} from './u48-running-recovery.mjs';
import {certifyU48CompletedReadback} from './u48-completed-readback.mjs';
import {certifyU48UniversalSessionVisibility} from './u48-client-visible-readback.mjs';
import path from 'node:path';
import {test,expect} from '@playwright/test';
import {releaseQaSessionBeforeContextClose} from '../rc64/qa-session-cleanup.mjs';
import {isQaPrivateAvatarRead} from '../rc64/secure-current-source-auth.mjs';
import {isQaMissingPrivateAvatarResponse,unexpectedQaResourceErrors} from '../rc64/secure-current-source-auth.mjs';
import {isQaIriSignedPhotoRead,qaIriPrivatePhotoEvidenceLabel} from './qa-iri-signed-photo-read.mjs';
import {auditAuthenticatedProfessionalRoutes} from '../signature-u26-authenticated-professional-routes.mjs';
import {isQaBootstrapRequest,sanitizeQaBootstrapResponse,summarizeQaBootstrapSamples,summarizeQaBootstrapPayload} from './qa-bootstrap-response-metrics.mjs';
import {qaIriPhotoStateTable,summarizeQaIriPhotoStateResponse,summarizeQaIriPhotoStateChecks} from './qa-iri-photo-response-metrics.mjs';

const CANARY_ORIGIN='https://m26-canary.iberfit.cl';
const QA_PROJECT_REF='gjztkdwfmunnzhtvxrsu';
const SUPABASE_ORIGIN=`https://${QA_PROJECT_REF}.supabase.co`;
const BUILD_ROOT=path.resolve('.tmp/rc64-current-surface');
const PUBLIC_BUILD_ROOT=path.join(BUILD_ROOT,'public');
const OUT_DIR=path.resolve('recovery/coach-webauthn-recurring');
const WEBAUTHN_PATH='/functions/v1/iberfit-webauthn-v1';
const REQUIRED=[
  'M26_SUPABASE_URL','M26_SUPABASE_PUBLISHABLE_KEY','M26_PROJECT_REF','M26_QA_ONLY',
  'M26_QA_COACH_EMAIL','M26_QA_COACH_PASSWORD',
];
const READ_ONLY_RPCS=new Set([
  'iberfit_bootstrap_v26','iberfit_authorized_application_roles_v13',
  'iberfit_appointment_change_requests_v13','iberfit_application_context_v14',
  'iberfit_privileged_assurance_context_v65d','iberfit_communication_bootstrap_v14',
  'm26_backend_bootstrap_v43','m26_wearable_bootstrap_v44',
  'iberfit_exercise_catalog_public_v1','iberfit_exercise_media_manifest_v1',
  'iberfit_exercise_measurement_profiles_public_v1',
  // U39 QA Coach only. Both endpoints recheck verified WebAuthn and client
  // authorization server-side; all other origins and RPCs stay blocked.
  'iberfit_bootstrap_v26_core_u37_qa',
  'iberfit_privileged_history_page_u38_qa',
  ...(process.env.M26_QA_U37_VERIFY==='true'
    ? ['iberfit_bootstrap_v26_core_u37_qa','iberfit_privileged_history_page_u37_qa']
    : []),
]);
// U26: exact QA-only IRI data projections observed in authenticated Coach routes.
// Verified 20-Oct-2026 on QA: RLS enabled + authenticated SELECT for each table.
const U26_IRI_READONLY_TABLES=new Set([
  'iri_consents_v1','iri_photogrammetry_captures_v1',
  'iri_photogrammetry_analyses_v1','iri_photogrammetry_analyses_v2',
  'iri_photo_report_permissions_v1','iri_external_reports_v26',
]);
const U26_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
function isU39QaBootstrapOrHistory(request){
  try{
    const u=new URL(request.url());
    return u.origin===SUPABASE_ORIGIN && request.method().toUpperCase()==='POST'
      &&['/rest/v1/rpc/iberfit_bootstrap_v26_core_u37_qa',
        '/rest/v1/rpc/iberfit_privileged_history_page_u38_qa'].includes(u.pathname);
  }catch{return false;}
}
function isU39CoreBootstrap(request){
  try{
    const u=new URL(request.url());
    return u.origin===SUPABASE_ORIGIN && request.method().toUpperCase()==='POST'
      &&u.pathname==='/rest/v1/rpc/iberfit_bootstrap_v26_core_u37_qa';
  }catch{return false;}
}

function authenticatedQaRequest(request){
  const headers=request.headers?.()||{};
  return /^Bearer [A-Za-z0-9_.~-]+$/u.test(String(headers.authorization||headers.Authorization||''));
}
function approvedIriDraftRead(request){
  try{
    const body=request.postDataJSON();
    if(!body||typeof body!=='object'||Array.isArray(body))return false;
    const keys=Object.keys(body);
    return keys.length>0&&keys.every(key=>['p_client_id','p_assessment_id'].includes(key))&&
      keys.every(key=>body[key]===null||U26_UUID.test(String(body[key])));
  }catch{return false;}
}
const MIME=Object.freeze({
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg',
  '.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2',
});

function mimeFor(file){return MIME[path.extname(file).toLowerCase()]||'application/octet-stream';}
function requestLabel(request){
  const privateLabel=qaIriPrivatePhotoEvidenceLabel(request,{qaOrigin:SUPABASE_ORIGIN});
  if(privateLabel)return privateLabel;
  try{const url=new URL(request.url());return `${request.method().toUpperCase()} ${url.origin===SUPABASE_ORIGIN?'qa-supabase':url.origin} ${url.pathname}`;}
  catch{return 'INVALID_REQUEST';}
}
function isReadOnlyPushConfig(request,url,method){
  if(method!=='POST'||url.pathname!=='/functions/v1/iberfit-web-push-sender-v1')return false;
  try{const body=request.postDataJSON();return body&&typeof body==='object'&&!Array.isArray(body)&&body.action==='config'&&Object.keys(body).length===1;}catch{return false;}
}
// The U48 Client recovery reads ONLY one exact QA execution under real RLS.
// No broad table enumeration, no foreign Client, no POST and no credential leak.
function allowedU48ExistingExecutionRead(request){
  if(!['M26_QA_U48_RUNNING','M26_QA_U48_READBACK','M26_QA_U48_COMPLETED_READBACK']
    .some(key=>process.env[key]==='true'))return false;
  let url;try{url=new URL(request.url());}catch{return false;}
  return url.origin===SUPABASE_ORIGIN&&
    request.method().toUpperCase()==='GET'&&authenticatedQaRequest(request)&&
    url.pathname==='/rest/v1/session_executions'&&url.searchParams.size===5&&
    url.searchParams.get('id')==='eq.16145839-2e7d-48e2-bf0c-e94325f5c54c'&&
    url.searchParams.get('session_id')==='eq.4d244c01-8966-40f1-8cc7-9e6ec46d1708'&&
    url.searchParams.get('client_id')==='eq.57f56a87-d04e-47d5-b1cc-8d4939d7c804'&&
    url.searchParams.get('limit')==='2'&&
    url.searchParams.get('select')==='id,client_id,session_id,execution_status,revision,summary';
}
function allowedQaRequest(request,scope=null){
  let url;try{url=new URL(request.url());}catch{return false;}
  const method=request.method().toUpperCase();
  if(url.origin!==SUPABASE_ORIGIN)return false;
  if(isQaPrivateAvatarRead(request))return true;
  // QA-only: exact JWT-authenticated, time-bounded private photo signing/read.
  if(isQaIriSignedPhotoRead(request,{qaOrigin:SUPABASE_ORIGIN}))return true;
  if(allowedU48ExistingExecutionRead(request))return true;
  if(method==='GET'&&authenticatedQaRequest(request)&&
    /^\/rest\/v1\/[a-z][a-z0-9_]*$/u.test(url.pathname)&&
    U26_IRI_READONLY_TABLES.has(url.pathname.slice('/rest/v1/'.length)))return true;
  // Confirmed QA pg_proc: public.m26_iri_draft_get_v1 is STABLE, SECURITY INVOKER.
  if(method==='POST'&&url.pathname==='/rest/v1/rpc/m26_iri_draft_get_v1'&&
    authenticatedQaRequest(request)&&approvedIriDraftRead(request))return true;
  if(method==='POST'&&url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password')return true;
  if(method==='POST'&&url.pathname==='/auth/v1/logout')return true;
  if(method==='GET'&&url.pathname==='/auth/v1/user')return true;
  if(method==='GET'&&url.pathname==='/rest/v1/domain_command_registry_v26')return true;
  if(method==='POST'&&url.pathname==='/rest/v1/rpc/iberfit_notification_preferences_status_v1')return true;
  if(method==='POST'&&url.pathname===WEBAUTHN_PATH)return true;
  if(isReadOnlyPushConfig(request,url,method))return true;
  if(allowedU56SyntheticWrite(request,scope))return true;
  if(permittedU58ExecutionWrite(request,scope))return true;
  if(u47WriteAuthorized(request,scope))return true;
  const prefix='/rest/v1/rpc/';
  return method==='POST'&&url.pathname.startsWith(prefix)&&READ_ONLY_RPCS.has(url.pathname.slice(prefix.length));
}
function safeCandidate(base,relative){const candidate=path.resolve(base,relative);return candidate===base||candidate.startsWith(base+path.sep)?candidate:null;}
async function currentSource(relative){
  for(const base of [BUILD_ROOT,PUBLIC_BUILD_ROOT]){
    const candidate=safeCandidate(base,relative);if(!candidate)continue;
    try{return {body:await readFile(candidate),candidate};}catch{}
  }
  return null;
}
async function fulfillCurrentSource(route,url){
  let pathname=decodeURIComponent(url.pathname||'/');if(pathname==='/'||pathname==='')pathname='/index.html';
  const relative=pathname.replace(/^\/+/, '');const resolved=await currentSource(relative);
  if(resolved){await route.fulfill({status:200,body:resolved.body,headers:{'content-type':mimeFor(resolved.candidate),'cache-control':'no-store','x-content-type-options':'nosniff'}});return;}
  if(!path.extname(relative)){
    try{const body=await readFile(path.join(BUILD_ROOT,'index.html'));await route.fulfill({status:200,body,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});return;}catch{}
  }
  await route.fulfill({status:404,body:'Not found'});
}
async function installPolicy(context,evidence,scope=null){
  await context.route('**/*',async(route)=>{
    const request=route.request();let url;
    try{url=new URL(request.url());}catch{evidence.blocked.push('INVALID_URL');await route.abort('blockedbyclient');return;}
    if(url.origin===CANARY_ORIGIN){await fulfillCurrentSource(route,url);return;}
    if(allowedQaRequest(request,scope)){
      const label=requestLabel(request);evidence.qaRequests.push(label);
      if(request.method().toUpperCase()==='POST'&&url.pathname===WEBAUTHN_PATH){
        try{const body=request.postDataJSON();evidence.webauthnActions.push(String(body?.action||'unknown'));}catch{evidence.webauthnActions.push('unparsed');}
      }
      await route.continue();return;
    }
    evidence.blocked.push(requestLabel(request));await route.abort('blockedbyclient');
  });
}
// U37 authorized QA probe: capture only the same JWT headers already used by
// the real application inside the browser, never return / serialize credentials
// to Playwright, CI logs, screenshots, traces, or artifacts.
async function installU37BrowserProbe(page){
  await page.addInitScript(({qaOrigin})=>{
    const original=globalThis.fetch.bind(globalThis);
    let auth=null;
    globalThis.fetch=(input,init)=>{
      try{
        const url=new URL(typeof input==='string'?input:input?.url||'',location.origin);
        if(url.origin===qaOrigin&&url.pathname==='/rest/v1/rpc/iberfit_bootstrap_v26'){
          const headers=new Headers(init?.headers||input?.headers||{});
          const authorization=headers.get('authorization');
          const apikey=headers.get('apikey');
          if(authorization?.startsWith('Bearer ')&&apikey)
            auth={authorization,apikey};
        }
      }catch{}
      return original(input,init);
    };
    globalThis.__IBERFIT_QA_U37_PROBE__=async()=>{
      if(!auth)return {ok:false,reason:'NO_AUTH_REQUEST_OBSERVED'};
      const request=async(name,body)=>{
        const started=performance.now();
        const response=await original(qaOrigin+'/rest/v1/rpc/'+name,{
          method:'POST',
          headers:{authorization:auth.authorization,apikey:auth.apikey,
            'Content-Type':'application/json'},
          body:JSON.stringify(body),
          cache:'no-store',
          credentials:'omit',
        });
        const raw=await response.text();
        let payload;
        try{payload=JSON.parse(raw);}catch{payload=null;}
        return {status:response.status,elapsedMs:Math.round(performance.now()-started),
          bytes:new TextEncoder().encode(raw).length,
          data:response.ok?payload:null};
      };
      const core=await request('iberfit_bootstrap_v26_core_u37_qa',{});
      if(core.status!==200||!core.data||core.data.user?.role!=='coach'
        ||!Array.isArray(core.data.data?.clients)){
        return {ok:false,reason:'CORE_REJECTED',coreStatus:core.status};
      }
      const clients=core.data.data.clients;
      const empty= ['m26Entities','domainEvents','sessionExecutions'].every(
        key=>Array.isArray(core.data.data[key])&&core.data.data[key].length===0);
      const clientId=clients[0]?.id;
      if(!clientId)return {ok:false,reason:'COACH_WITHOUT_AUTHORIZED_CLIENT'};
      const sample=await request('iberfit_privileged_history_page_u37_qa',{
        p_client_id:clientId,p_section:'m26Entities',p_limit:8,
      });
      const records=sample.data?.records;
      const revisions=core.data.remoteRevisions||{};
      const safeRevisions=records?.every(row=>{
        const key=row.entityType+':'+row.entityId;
        return Object.prototype.hasOwnProperty.call(revisions,key)&&
          revisions[key]===row.revision;
      })===true;
      return {
        ok:core.status===200&&sample.status===200&&empty&&safeRevisions,
        coreStatus:core.status,coreBytes:core.bytes,coreElapsedMs:core.elapsedMs,
        emptyHistory:empty,authorizedClientCount:clients.length,
        sampleStatus:sample.status,sampleBytes:sample.bytes,
        sampleElapsedMs:sample.elapsedMs,
        sampleSchemaIsExpected:sample.data?.schema==='iberfit.u35.privileged-history-page.qa.v1',
        sampleCount:Array.isArray(records)?records.length:-1,
        coreRevisionParity:safeRevisions,
      };
    };
  },{qaOrigin:SUPABASE_ORIGIN});
}

async function addVirtualAuthenticator(page){
  const cdp=await page.context().newCDPSession(page);await cdp.send('WebAuthn.enable');
  const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  return {cdp,authenticatorId};
}
async function setDevice(page,cdp,{name,width,height,mobile,touch}){
  await page.setViewportSize({width,height});
  await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:Boolean(mobile),screenWidth:width,screenHeight:height});
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:Boolean(touch),maxTouchPoints:touch?5:1});
  const metrics=await page.evaluate(()=>({width:innerWidth,height:innerHeight,maxTouchPoints:navigator.maxTouchPoints}));
  expect(metrics.width,`${name}: width`).toBe(width);expect(metrics.height,`${name}: height`).toBe(height);
  if(touch)expect(metrics.maxTouchPoints,`${name}: touch`).toBeGreaterThan(0);
}
async function loginAndCompleteWebAuthn(page,email,password){
  await expect(page.getByRole('textbox',{name:'Correo',exact:true})).toBeVisible({timeout:20_000});
  await page.getByRole('textbox',{name:'Correo',exact:true}).fill(email);
  await page.locator('#m26-login-password').fill(password);
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  const webauthn=page.locator('[data-auth-action="mfa-continue-webauthn"]');
  await expect(webauthn,'Coach must remain fail-closed until WebAuthn').toBeVisible({timeout:20_000});
  await webauthn.click();
  const coachShell=page.locator('.m26-shell[data-m26-role="coach"]');
  const retry=page.locator('[data-auth-action="retry-session"]');
  // A slow, completely authenticated QA Coach history can legitimately
  // exceed the standard MFA-to-shell budget. Exercise the existing protected
  // no-password recovery once, rather than misclassifying it as invalid MFA.
  // Never repeat password login, WebAuthn ceremony or U47 commands.
  await expect.poll(async()=>{
    if(await coachShell.isVisible().catch(()=>false))return 'ready';
    if(await retry.isVisible().catch(()=>false))return 'recoverable';
    return 'loading';
  },{timeout:38_000,message:'Coach must either open or present protected no-password recovery'})
    .toMatch(/^(?:ready|recoverable)$/u);
  if(await retry.isVisible().catch(()=>false)){
    await expect(retry,'An explicit user retry requires a valid existing session').toBeEnabled();
    await retry.click();
  }
  await expect(coachShell,'Coach shell after verified WebAuthn or one protected token-preserving recovery')
    .toBeVisible({timeout:38_000});
  await expect(page.locator('[data-m26-interactive="ready"]')).toHaveCount(1,{timeout:15_000});
  await expect(page.locator('.m26-role-choice[role="dialog"]'),'Coach-only fixture must not receive app choice').toHaveCount(0);
}
async function verifyViewport(page,label){
  const metrics=await page.evaluate(()=>({innerWidth,body:document.body.scrollWidth,doc:document.documentElement.scrollWidth}));
  expect(Math.max(metrics.body,metrics.doc),`${label}: no horizontal overflow`).toBeLessThanOrEqual(metrics.innerWidth+2);
  const nav=page.locator('[data-m26-area]:visible').first();
  await expect(nav,`${label}: visible Coach navigation`).toBeVisible({timeout:10_000});
}

// QA-only Coach navigation after a genuine WebAuthn ceremony. On mobile,
// secondary modules live under Más; never click a hidden desktop sidebar.
async function openCertifiedCoachArea(page,area){
  const destination=page.locator(`[data-m26-area="${area}"]:visible`).first();
  if(!await destination.count()){
    const more=page.locator('.m26-mobile-more:visible > summary').first();
    await expect(more,'Coach mobile Más menu must be reachable').toBeVisible({timeout:10_000});
    await more.click();
  }
  await expect(destination,'Coach must expose '+area+' navigation').toBeVisible({timeout:10_000});
  await destination.click();
  // The current item moves into the collapsed Más panel on mobile.
  // Route truth is its aria-current state AND the visible main workspace,
  // not whether the hidden menu button is visibly painted.
  await expect(page.locator(`[data-m26-area="${area}"][aria-current="page"]`).first(),
    'Coach selected route must remain active').toHaveCount(1,{timeout:12_000});
  await expect(page.getByRole('main',{name:area==='sesion'?'Sesiones':'Planificación'}),
    'Coach selected workspace must be visible').toBeVisible({timeout:12_000});
  await expect(page.locator('[data-m26-guided-tour]'),
    'Genio first-use tour must not interrupt an actively selected workspace').toHaveCount(0,{timeout:12_000});
}


/**
 * SIGNATURE U55 · actual Coach authoring UI, deliberately confined to a
 * disconnected browser after successful real WebAuthn. This does NOT prove
 * remote publication; that requires a separate QA write fixture (#1078).
 * Never widen the recurring WebAuthn gate's read-only allowlist.
 */
async function certifyOfflineCoachAuthoring(page,context,cdp,evidence,pageErrors){
  await setDevice(page,cdp,{name:'coach-authoring',width:1440,height:1000,mobile:false,touch:false});
  await openCertifiedCoachArea(page,'sesion');
  const open=page.locator('[data-workflow-action="open-session-builder"]:visible').first();
  await expect(open,'Verified Coach must have a real authoring entry').toBeVisible({timeout:15_000});

  // Explicit browser-network isolation BEFORE creating a draft: no mutation
  // is dispatched to QA, even if an asynchronous autosave would be scheduled.
  const priorQaRequests=evidence.qaRequests.length;
  await context.setOffline(true);
  await open.click();
  const builder=page.locator('[data-session-builder-workbench-v2]');
  await expect(builder,'Actual Coach builder must open without backend access').toBeVisible({timeout:15_000});
  await expect(builder.locator('[data-session-action="publish"]'),
    'Publishing is absent until the Coach has explicitly reviewed the preview').toHaveCount(0);
  await expect(builder.locator('[data-session-action="preview"]').first(),
    'Review is the actual available pre-publication action').toBeVisible();
  // SIGNATURE B10: invalid empty Coach drafts must guide, not send the Coach
  // into a domain exception. Save/exit remain available without QA writes.
  await expect(builder.locator('[data-session-action="preview"]').first(),
    'Empty Coach session must not be reviewable').toBeDisabled();
  await expect(builder.locator('[data-session-review-readiness]'))
    .toContainText('Añade al menos un ejercicio');
  await expect(builder.locator('[data-session-action="save-draft"]').first())
    .toBeEnabled();

  const u47=process.env.M26_QA_U47_RUNNING==='true';
  const title=u47?'QA U47 · Running '+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT
    :process.env.M26_QA_U56_PUBLISH==='true'
      ?'QA U56 · Coach UI '+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT
      :'QA U55 · Autoría local sin publicación';
  await builder.locator('[data-session-draft-field="title"]').fill(title);
  await expect(builder.locator('[data-session-draft-field="title"]'),
    'Offline Coach title must remain after a genuine input event').toHaveValue(title,{timeout:12000});
  await builder.locator('[data-session-draft-field="deliveryModality"]').selectOption('guiada_en_app');
  await expect(builder.locator('[data-session-draft-field="title"]'),
    'Changing delivery must not discard the Coach draft title').toHaveValue(title,{timeout:12000});
  let candidates;
  if(u47){
    await builder.locator('[data-session-search]').fill('carrera');
    const running=builder.locator('[data-session-search-results] [data-session-action="add-exercise"]')
      .filter({hasText:/carrera continua|carrera suave|trote continuo|running continuo/iu}).first();
    await expect(running,'Running must exist in the genuine Coach catalogue').toBeVisible({timeout:12_000});
    candidates=[await running.getAttribute('data-exercise-id')];
  }else{
    candidates=await builder.locator('[data-session-search-results] [data-session-action="add-exercise"]')
      .evaluateAll(nodes=>[...new Set(nodes.map(node=>node.getAttribute('data-exercise-id')).filter(Boolean))]);
  }
  const expectedBlocks=u47?1:2;
  expect(candidates.length,'The real catalog must contain the prescribed exercises').toBeGreaterThanOrEqual(expectedBlocks);
  for(const id of candidates.slice(0,expectedBlocks)){
    await builder.locator('[data-session-search-results] [data-session-action="add-exercise"][data-exercise-id="'+id+'"]').first().click();
  }
  const editors=builder.locator('.m26-builder-block.m26-builder-editor');
  await expect(editors,'Exact U47 running or U55 exercise count').toHaveCount(expectedBlocks,{timeout:15_000});

  // Prescribe both exercise types safely; cardio/mobility and strength have
  // different field sets. Every field edit uses a real input/change event.
  for(let index=0;index<expectedBlocks;index++){
    const block=editors.nth(index);
    const blockId=await block.getAttribute('data-block-id');
    expect(blockId,'Each added exercise must have a stable draft-block identity').toBeTruthy();
    const field=(key)=>builder.locator('[data-session-block-field="'+key+'"][data-block-id="'+blockId+'"]').first();
    if(u47){
      await expect(field('plannedDistanceKm'),'Running must expose km, not strength reps').toBeVisible();
      await expect(field('plannedPace'),'Running must expose target min/km').toBeVisible();
      if(await field('sets').count())await field('sets').fill('1');
      await field('plannedDistanceKm').fill('6.5');
      await field('plannedDurationMinutes').fill('35.75');
      await field('plannedPace').fill('05:30');
      if(await field('restSeconds').count())await field('restSeconds').fill('0');
    }else{
      if(await field('sets').count())await field('sets').fill('2');
      if(await field('reps').count())await field('reps').fill('8');
      if(await field('plannedDurationMinutes').count())await field('plannedDurationMinutes').fill('15');
      if(await field('restSeconds').count())await field('restSeconds').fill('60');
      if(await field('plannedLoad').count())await field('plannedLoad').fill('10 kg');
    }
  }
  await expect(builder.locator('[data-session-draft-field="title"]'),
    'Adding/editing exercises must preserve the local Coach title before save').toHaveValue(title,{timeout:12000});
  await builder.locator('[data-session-action="save-draft"]').first().click();
  await expect(builder.locator('.m26-builder-editor')).toHaveCount(expectedBlocks);
  await expect(builder.locator('[data-session-draft-field="title"]')).toHaveValue(title);
  await expect(builder.locator('[data-session-review-readiness]')).toHaveCount(0);
  await expect(builder.locator('[data-session-action="preview"]').first(),
    'Valid domain prescription should release the review action').toBeEnabled();
  await builder.locator('[data-session-action="preview"]').first().click();
  await expect(builder.locator('[data-session-action="publish"]').first(),
    'A validated preview should enable, but must not invoke, publication').toBeEnabled({timeout:15_000});
  await expect(builder.getByText(title,{exact:true}).first()).toBeVisible();

  await setDevice(page,cdp,{name:'coach-authoring-mobile',width:320,height:700,mobile:true,touch:true});
  await verifyViewport(page,'coach-authoring-mobile-preview');
  await page.screenshot({path:path.join(OUT_DIR,'u55-offline-coach-reviewed-preview-320.png'),fullPage:true});
  expect(pageErrors,'Offline Coach editing must not throw a page exception').toEqual([]);
  expect(evidence.blocked,'No forbidden write or foreign request even during offline authoring').toEqual([]);
  expect(evidence.qaRequests.slice(priorQaRequests).some(label=>
    /iberfit_execute_command_v26|iberfit_command_preflight_v26/u.test(label)),
    'No server-side publication or command preflight may be attempted').toBe(false);
  evidence.u55OfflineAuthoring={verified:true,localOnly:true,backendMutationCertified:false,
    exercises:expectedBlocks,reviewed:true,mobile320NoOverflow:true,remotePublicationAttempted:false};
  return title;
}

 test('Coach completes real WebAuthn registration then real WebAuthn authentication on current source',async({browser})=>{
  // SIGNATURE U26 adds authenticated professional route coverage on five devices.
  // Keep individual assertions bounded; allow the full MFA+device journey to finish.
  // Keep the original 420s ceiling for the complete authenticated MFA/U26
  // multi-device journey, and give the EXTRA offline U55 authoring its own
  // bounded time after that journey. Browser-level total is not an interaction
  // SLA: every existing individual route, input, save and preview limit stays.
  test.setTimeout(720_000);
  const authenticatedJourneyStartedAt=Date.now();
  // Only first, strictly gated U48 run includes an additional real workout.
  if(process.env.M26_QA_U48_RUNNING==='true'||process.env.M26_QA_U48_COMPLETED_READBACK==='true')
    test.setTimeout(840_000);
  // The distinct first-push-only U47 scenario adds actual Client publication,
  // running, completion and readback AFTER the untouched five-device MFA test.
  if(process.env.M26_QA_U47_RUNNING==='true')test.setTimeout(840_000);
  const missing=REQUIRED.filter((name)=>!process.env[name]);expect(missing,'Missing authorized QA environment').toEqual([]);
  expect(process.env.M26_PROJECT_REF).toBe(QA_PROJECT_REF);expect(String(process.env.M26_QA_ONLY).toLowerCase()).toBe('true');
  expect(new URL(process.env.M26_SUPABASE_URL).origin).toBe(SUPABASE_ORIGIN);
  expect(String(process.env.M26_QA_COACH_EMAIL||'').toLowerCase()).toBe('qa.rc74.coach@iberfit.cl');
  expect(String(process.env.M26_SUPABASE_PUBLISHABLE_KEY)).not.toMatch(/service[_-]?role/iu);

  const evidence={signatureU26Audits:[],schema:'iberfit.qa-coach-webauthn-recurring.v1',projectRef:QA_PROJECT_REF,source:'current-source-intercepted-at-canary-origin',canaryOrigin:CANARY_ORIGIN,authenticated:true,role:'coach',businessMutationsPerformed:false,serviceRoleUsed:false,registrationVerified:false,authenticationVerified:false,mfaCompleted:false,blocked:[],qaRequests:[],webauthnActions:[],devices:[]};
  const context=await browser.newContext({ignoreHTTPSErrors:false,locale:'es-ES',timezoneId:'America/Santiago',serviceWorkers:'block',viewport:{width:1440,height:1000},hasTouch:true});
  const u56Scope={enabled:false,clientId:null,title:null,sessionId:null,operationId:null};
  const u47ClientScope={enabled:false};
  let u56Client=null;
  await installPolicy(context,evidence,u56Scope);
  const page=await context.newPage();const consoleErrors=[];const pageErrors=[];
  // U48: on failure retain only whitelisted stage/error categories. No form
  // values, JWTs, URLs, identities, fetch payloads or WebAuthn responses.
  await page.addInitScript(()=>{
    const stages=[],diagnostics=[];
    globalThis.__IBERFIT_M26_QA_STAGE__=(stage)=>{
      const value=String(stage||'');
      if(/^rc64-[a-z0-9-]{1,64}$/u.test(value))stages.push(value);
      if(stages.length>32)stages.shift();
    };
    globalThis.addEventListener('m26:diagnostic',(event)=>{
      const detail=event?.detail||{};
      const stage=String(detail.stage||'');
      const code=String(detail.code||'');
      if(!/^[a-z0-9-]{1,60}$/u.test(stage)
        ||!/^M26_[A-Z0-9_]{2,120}$/u.test(code))return;
      diagnostics.push({stage,code});
      if(diagnostics.length>16)diagnostics.shift();
    });
    globalThis.__IBERFIT_M26_QA_SAFE_AUTH_STAGES__={stages,diagnostics};
  });
  // Distinguish a genuinely absent, JWT-authenticated optional QA avatar
  // from an unexpected HTTP error. Never ignore an unverified 400/404.
  const errorResponseChecks=[];
  const bootstrapChecks=[];
  const iriPhotoStateChecks=[];
  // Count only the exact QA U38 history RPC; never log JWT, bodies or client IDs.
  // First registration login is auth-only, second login proves lossless history.
  let u38HistoryRequests=0;
  page.on('request',(request)=>{
    if(isU39QaBootstrapOrHistory(request)
      &&new URL(request.url()).pathname==='/rest/v1/rpc/iberfit_privileged_history_page_u38_qa')
      u38HistoryRequests++;
  });
  let bootstrapPayloadSample=null;
  // Capture only shape, status and duration of existing QA GET responses.
  // Raw private payload remains ephemeral in this QA process, never in evidence.
  page.on('requestfinished',(request)=>{
    const table=qaIriPhotoStateTable(request,SUPABASE_ORIGIN);
    if(!table)return;
    iriPhotoStateChecks.push(Promise.resolve(request.response()).then(async(response)=>{
      const rawText=response?await response.text():null;
      return summarizeQaIriPhotoStateResponse({
        table,status:response?.status()||0,
        contentType:response?.headers()?.['content-type']||'',
        rawText,timing:request.timing(),
      });
    }).catch(()=>summarizeQaIriPhotoStateResponse({table,networkFailure:true,timing:request.timing()})));
  });
  page.on('requestfailed',(request)=>{
    const table=qaIriPhotoStateTable(request,SUPABASE_ORIGIN);
    if(table)iriPhotoStateChecks.push(Promise.resolve(
      summarizeQaIriPhotoStateResponse({table,networkFailure:true,timing:request.timing()})));
  });
  page.on('requestfinished',(request)=>{
    if(!isQaBootstrapRequest(request,SUPABASE_ORIGIN)
      &&!isU39QaBootstrapOrHistory(request))return;
    bootstrapChecks.push(Promise.resolve(request.response()).then((response)=>{
      if(response?.status()===200&&!bootstrapPayloadSample
        &&(isQaBootstrapRequest(request,SUPABASE_ORIGIN)||isU39CoreBootstrap(request))){
        // Inspect at most the first successful QA-only RPC response.
        // Only the aggregate summary can reach an artifact or CI log.
        bootstrapPayloadSample=Promise.resolve(response.text())
          .then(summarizeQaBootstrapPayload).catch(()=>null);
      }
      return sanitizeQaBootstrapResponse({
        status:response?.status()||0,
        timing:request.timing(),
        contentLength:response?.headers()?.['content-length']??null,
      });
    },()=>sanitizeQaBootstrapResponse({status:0})));
  });
  page.on('requestfailed',(request)=>{
    if(isQaBootstrapRequest(request,SUPABASE_ORIGIN)||isU39QaBootstrapOrHistory(request))
      bootstrapChecks.push(Promise.resolve(sanitizeQaBootstrapResponse({status:0,timing:request.timing()})));
  });
  async function snapshotBootstrap(){
    const results=await Promise.allSettled(bootstrapChecks);
    return summarizeQaBootstrapSamples(results.map(item=>
      item.status==='fulfilled'?item.value:sanitizeQaBootstrapResponse({status:0})));
  }
  page.on('response',(response)=>{
    if(![400,404].includes(response.status()))return;
    errorResponseChecks.push(Promise.resolve(isQaMissingPrivateAvatarResponse(response))
      .then((knownMissing)=>({status:response.status(),knownMissing}),
        ()=>({status:response.status(),knownMissing:false})));
  });
  page.on('console',(message)=>{if(message.type()==='error')consoleErrors.push(String(message.text()||'').slice(0,500));});
  page.on('pageerror',(error)=>pageErrors.push(String(error?.message||error||'PAGE_ERROR').slice(0,500)));
  const {cdp,authenticatorId}=await addVirtualAuthenticator(page);
  if(process.env.M26_QA_U37_VERIFY==='true')
    await installU37BrowserProbe(page);
  try{
    await setDevice(page,cdp,{name:'desktop',width:1440,height:1000,mobile:false,touch:false});
    const response=await page.goto(CANARY_ORIGIN+'/',{waitUntil:'networkidle',timeout:20_000});expect(response?.status()).toBe(200);
    const coreSmokeEnabled=process.env.M26_QA_COACH_CORE_AUTH_SMOKE==='true';
    if(coreSmokeEnabled){
      // In-memory, one-login-only opt-in. Never use initScript here: logout
      // or a navigation must NOT automatically re-enable the core-only mode.
      await page.evaluate(()=>{globalThis.__IBERFIT_QA_AUTH_ONLY_CORE_PROBE__=true;});
    }
    await loginAndCompleteWebAuthn(page,process.env.M26_QA_COACH_EMAIL,process.env.M26_QA_COACH_PASSWORD);
    if(coreSmokeEnabled){
      // A core-only first login MUST NOT call historical pages.
      expect(u38HistoryRequests,'First WebAuthn registration must not prefetch U38').toBe(0);
      await page.evaluate(()=>{globalThis.__IBERFIT_QA_AUTH_ONLY_CORE_PROBE__=false;});
      evidence.firstWebAuthnAuthOnlyHistoryPages=0;
    }
    expect(evidence.webauthnActions).toContain('registration-options');expect(evidence.webauthnActions).toContain('registration-verify');
    evidence.registrationVerified=true;
    if(process.env.M26_QA_U37_VERIFY==='true'){
      const u37=await page.evaluate(()=>globalThis.__IBERFIT_QA_U37_PROBE__?.());
      evidence.u37=u37;
      expect(u37?.ok,'U37 real WebAuthn Coach must access both private scoped QA RPCs').toBe(true);
      expect(u37?.coreStatus).toBe(200);
      expect(u37?.coreBytes,'U37 light core should be bounded and independent of history').toBeLessThan(2_000_000);
      expect(u37?.sampleSchemaIsExpected).toBe(true);
      expect(u37?.coreRevisionParity).toBe(true);
    }

    const logout=page.locator('[data-m26-action="logout"]').first();
    await expect(logout,'Coach shell must expose semantic logout').toHaveCount(1,{timeout:10_000});
    await logout.evaluate((element)=>element.click());
    await expect(page.getByRole('textbox',{name:'Correo',exact:true}),'Second password ceremony must start from logged-out state').toBeVisible({timeout:20_000});

    const secondStart=evidence.webauthnActions.length;
    await loginAndCompleteWebAuthn(page,process.env.M26_QA_COACH_EMAIL,process.env.M26_QA_COACH_PASSWORD);

    // P149: explicit authorized QA context before scoped history demand.
    if(coreSmokeEnabled){
      expect(u38HistoryRequests,'Second MFA must not preload all Coach archives').toBe(0);
    }
    // The real Coach needs an explicit synthetic client context for the
    // planning and session routes. Never select a production identity.
    const clientSelector=page.locator('[data-m26-client-select]');
    await expect(clientSelector,'Coach client context selector').toHaveCount(1);
    expect(await clientSelector.locator('option:not([value=""])').count(),
      'QA Coach must have a synthetic client to plan for').toBeGreaterThan(0);
    if(!await clientSelector.inputValue())await clientSelector.selectOption({index:1});
    await expect(clientSelector).not.toHaveValue('');
    if(coreSmokeEnabled){
      expect(u38HistoryRequests,'Client selection alone must not preload U38').toBe(0);
    }
    if(coreSmokeEnabled){
      // The real Coach planning/archival test starts ONLY after a complete
      // second WebAuthn login. This check must fail if mode leaked across logout.
      // The second WebAuthn ceremony must open the Coach core before a
      // single history page is requested. Explicit selected-client demand
      // then certifies the complete scoped U38 readback without fake zeros.
      expect(u38HistoryRequests,'Second MFA must not preload all Coach archives').toBe(0);
      const gate=page.locator('[data-m26-coach-history-gate]').first();
      await expect(gate,'Unloaded history must have a visible recovery action').toBeVisible();
      await gate.locator('[data-m26-qa-coach-history-load]').click();
      // A visible failure is terminal, not a 60s ambiguous timeout. Do not
      // accept it as successful hydration or weaken the real archive gate.
      await expect.poll(async()=>await gate.count()===0?'ready':await gate.getAttribute('data-status'),
        {timeout:60_000,message:'Selected archive must leave loading state'}).toMatch(/^(ready|error)$/u);
      await expect(gate,'Selected archive must be fully verified; an explicit error is a failure').toHaveCount(0,{timeout:1000});
      expect(u38HistoryRequests,'Explicit Coach history must use real U38 RLS reads').toBeGreaterThan(0);
      evidence.secondWebAuthnFullHistoryPages=u38HistoryRequests;
    }
    const secondActions=evidence.webauthnActions.slice(secondStart);
    expect(secondActions,'Second ceremony must authenticate existing credential').toContain('authentication-options');
    expect(secondActions,'Second ceremony must verify existing credential').toContain('authentication-verify');
    expect(secondActions,'Second ceremony must not silently re-enrol').not.toContain('registration-options');
    evidence.authenticationVerified=true;evidence.mfaCompleted=true;

    await mkdir(OUT_DIR,{recursive:true});

    for(const device of [
      {name:'desktop',width:1440,height:1000,mobile:false,touch:false},
      {name:'desktop-4k',width:3840,height:2160,mobile:false,touch:false},
      {name:'tablet-portrait',width:1024,height:1366,mobile:true,touch:true},
      {name:'tablet-landscape',width:1366,height:1024,mobile:true,touch:true},
      {name:'mobile',width:390,height:844,mobile:true,touch:true},
      {name:'mobile-320',width:320,height:700,mobile:true,touch:true},
    ]){
      await setDevice(page,cdp,device);
      await page.waitForTimeout(120);
      await verifyViewport(page,device.name);
      await openCertifiedCoachArea(page,'sesion');
      await expect(page.locator('[data-m27-session-surface="sessions"]'),
        device.name+': Coach real session workspace').toBeVisible({timeout:12_000});
      await expect(page.getByRole('heading',{name:'Preparación y ejecución',exact:true}),
        device.name+': Coach session heading').toBeVisible();
      await page.screenshot({path:path.join(OUT_DIR,`m43-${device.name}-coach-sessions.png`),fullPage:true});

      await openCertifiedCoachArea(page,'planificacion');
      await expect(page.locator('.m26-route').first(),
        device.name+': Coach real planning route').toBeVisible({timeout:12_000});
      await verifyViewport(page,device.name+'-m43-planning');
      const progressivePlanning=page.locator('[data-coach-planning-progressive]');
      const surfaceCount=await progressivePlanning.count();
      const archivalSurfaces=[];
      for(let surfaceIndex=0;surfaceIndex<surfaceCount;surfaceIndex++){
        const surface=progressivePlanning.nth(surfaceIndex);
        const entity=await surface.getAttribute('data-coach-planning-entity');
        expect(['planning','session'],device.name+': progressive Coach entity must be scoped')
          .toContain(entity);
        expect(archivalSurfaces,device.name+': duplicate planning entity').not.toContain(entity);
        archivalSurfaces.push(entity);
        const archive=surface.locator('[data-coach-planning-archive]');
        await expect(archive,device.name+': '+entity+' exposes complete native archive').toHaveCount(1);
        await expect(archive,device.name+': archive starts collapsed').not.toHaveAttribute('open','');
        const allItems=Number(await surface.getAttribute('data-coach-planning-total'));
        expect(allItems,entity+': exact authorized history count retained').toBeGreaterThan(6);
        const initialDomCards=await surface.locator('[data-publication-card]').count();
        expect(initialDomCards,entity+': no hidden historical cards eagerly mounted').toBeLessThanOrEqual(6);
        const archiveGroups=archive.locator('.m26-coach-planning-archive-groups');
        await expect(archiveGroups,'Closed '+entity+' archive MUST hide cards visually').toBeHidden();
        await archive.locator(':scope > summary').click();
        await expect(archiveGroups,entity+' archive is discoverable by touch').toBeVisible();
        const firstBatch=archive.locator('[data-coach-planning-batch]').first();
        await expect(firstBatch.locator(':scope > .m26-stack'),
          'Closed '+entity+' batch MUST hide its cards').toBeHidden();
        await firstBatch.locator(':scope > summary').click();
        await expect(firstBatch.locator(':scope > .m26-stack'),
          'Nested '+entity+' batch opens with all controls').toBeVisible();
        await expect.poll(()=>firstBatch.locator('[data-publication-card]').count(),
          {message:entity+': opening a batch must hydrate original action cards'}).toBeGreaterThan(0);
        expect(await surface.locator('[data-publication-card]').count(),
          entity+': only opened batches may be mounted').toBeLessThanOrEqual(24);
        await firstBatch.locator(':scope > summary').click();
        await archive.locator(':scope > summary').click();
        await expect(archiveGroups).toBeHidden();
        const allCards=allItems;
        expect(allCards,entity+': no historical Coach publication removed').toBeGreaterThan(6);
        (evidence.coachPlanningProgressive??=[]).push({
          viewport:device.name,entity,allCards,archiveCollapsed:true,
        });
      }
      // Both histories must be collapsed: hiding only Sessions previously
      // left hundreds of Cycle cards expanding the same 117,764px document.
      expect(archivalSurfaces,device.name+': both Coach histories need archival grouping')
        .toEqual(['planning','session']);
      const scrollHeight=await page.evaluate(()=>
        document.scrollingElement?.scrollHeight||document.documentElement.scrollHeight);
      expect(scrollHeight,device.name+': Coach planning cannot create extreme scroll')
        .toBeLessThan(24_000);
      (evidence.coachPlanningPageHeight??=[]).push({viewport:device.name,scrollHeight});
      await page.screenshot({path:path.join(OUT_DIR,`m43-${device.name}-coach-planning.png`),fullPage:true});
      evidence.devices.push({...device,passed:true,m43CoachWorkspace:true});
      if(device.name==='desktop'||device.name==='mobile'){
        const scope=device.name==='desktop'?'desktop':'mobile';
        evidence.signatureU26Audits.push(await auditAuthenticatedProfessionalRoutes(page,{role:'coach',viewport:scope}));
      }
    }
    expect(evidence.signatureU26Audits.map(x=>x.viewport)).toEqual(['desktop','mobile']);
    evidence.m43CoachWorkspaceCertified=evidence.devices.length===6;

    expect(evidence.blocked,'No business mutation or foreign request may be attempted').toEqual([]);
    const errorResponses=await Promise.all(errorResponseChecks);
    expect(errorResponses.filter((item)=>!item.knownMissing),
      'Every HTTP 400/404 must be an authenticated, verified optional avatar absence').toEqual([]);
    const absentAvatarCount=errorResponses.filter((item)=>item.knownMissing).length;
    evidence.optionalAvatarAbsentCount=absentAvatarCount;
    expect(unexpectedQaResourceErrors(consoleErrors,absentAvatarCount),
      'Authenticated Coach console must have no unexpected errors').toEqual([]);
    expect(pageErrors,'Authenticated Coach page must remain clean').toEqual([]);
    const bootstrap=await snapshotBootstrap();
    expect(bootstrap.requestCount,'Real authenticated Coach bootstrap requests must be observed').toBeGreaterThan(0);
    expect(bootstrap.failureCount,'Every real Coach bootstrap RPC must finish without HTTP or network error').toBe(0);
    if(process.env.M26_QA_U56_PUBLISH==='true'||process.env.M26_QA_U47_RUNNING==='true'){
      u56Client=await openU56ClientReadOnly(browser,installPolicy,
        process.env.M26_QA_U47_RUNNING==='true'?u47ClientScope:null);
      await setDevice(page,cdp,{name:'u56-client-context',width:1440,height:1000,mobile:false,touch:false});
      expect(await clientSelector.locator('option[value="'+u56Client.clientId+'"]').count(),
        'Real Coach must be assigned to this exact QA Client A').toBe(1);
      await clientSelector.selectOption(u56Client.clientId);
      u56Scope.clientId=u56Client.clientId;
    }
    // U59R must run against the authentically MFA-hydrated online Coach
    // workspace BEFORE U55 intentionally disconnects this context and leaves
    // a local builder open. Never restore network around unsynced QA drafts.
    if(process.env.M26_QA_U59_READBACK==='true'){
      for(const flag of ['M26_QA_U56_PUBLISH','M26_QA_U58_EXECUTE'])
        expect(process.env[flag], 'U59 never authorizes QA mutation').not.toBe('true');
      await certifyU59CoachConfirmedReadback({
        browser,page,cdp,installPolicy,setDevice,evidence,
      });
    }
    // U48 must use the online, independently MFA-verified Coach context for
    // post-completion readback, BEFORE U55 intentionally goes offline.
    if(process.env.M26_QA_U48_READBACK==='true'){
      await certifyU48UniversalSessionVisibility({browser,installPolicy,evidence});
    }
    if(process.env.M26_QA_U48_RUNNING==='true'){
      expect(process.env.M26_QA_U47_RUNNING).not.toBe('true');
      await certifyU48ExistingRunning({browser,installPolicy,evidence,
        coachPage:page,cdp,setDevice});
    }
    // After the original execution is irreversibly ACKed, never re-enable
    // the U48 one-shot command. Certify Client+Coach via real MFA / RLS reads.
    if(process.env.M26_QA_U48_COMPLETED_READBACK==='true'){
      await certifyU48CompletedReadback({browser,installPolicy,evidence,
        coachPage:page,cdp,setDevice});
    }
    // Do not quietly extend WebAuthn or the five-device U26 acceptance SLA:
    // only the distinct offline authoring extension receives extra budget.
    if(![
      'M26_QA_U47_RUNNING','M26_QA_U48_RUNNING','M26_QA_U48_COMPLETED_READBACK',
      'M26_QA_U48_READBACK','M26_QA_U59_READBACK','M26_QA_U56_PUBLISH',
      'M26_QA_U57_VERIFY','M26_QA_U58_EXECUTE',
    ].some(key=>process.env[key]==='true')){
      const authenticatedJourneyMs=Date.now()-authenticatedJourneyStartedAt;
      console.log('COACH_AUTHENTICATED_U26_JOURNEY_MS:'+authenticatedJourneyMs);
      expect(authenticatedJourneyMs,
        'Original Coach WebAuthn + U26 multi-device journey must remain within 420s')
        .toBeLessThanOrEqual(420_000);
    }
    const offlineAuthoringStartedAt=Date.now();
    u56Scope.title=await certifyOfflineCoachAuthoring(page,context,cdp,evidence,pageErrors);
    const offlineAuthoringMs=Date.now()-offlineAuthoringStartedAt;
    console.log('COACH_OFFLINE_AUTHORING_U55_MS:'+offlineAuthoringMs);
    expect(offlineAuthoringMs,'Distinct offline U55 Coach authoring must finish in 240s')
      .toBeLessThanOrEqual(240_000);
    if(u56Client&&process.env.M26_QA_U56_PUBLISH==='true'){
      await certifyU56OnlineCoachPublish({
        page,context,cdp,client:u56Client,scope:u56Scope,evidence,setDevice,
      });
    }
    if(process.env.M26_QA_U47_RUNNING==='true'){
      expect(process.env.M26_QA_U56_PUBLISH,'U47 cannot combine with U56').not.toBe('true');
      expect(u56Client,'U47 requires independent QA Client authentication').toBeTruthy();
      const title=u56Scope.title;
      Object.assign(u56Scope,newU47Scope({stage:'publish',clientId:u56Client.clientId,title}));
      Object.assign(u47ClientScope,newU47Scope({stage:'execute',clientId:u56Client.clientId,title}));
      await certifyU47RunningClientLifecycle({
        page,context,cdp,client:u56Client,coachScope:u56Scope,
        clientScope:u47ClientScope,evidence,setDevice,
      });
    }
    if(process.env.M26_QA_U57_VERIFY==='true'){
      expect(process.env.M26_QA_U56_PUBLISH,
        'U57 prior-session readback must never activate the old publication gate')
        .not.toBe('true');
      await certifyU57ExistingClientReadback({browser,installPolicy,evidence});
    }
    if(process.env.M26_QA_U58_EXECUTE==='true'){
      expect(process.env.M26_QA_U56_PUBLISH).not.toBe('true');
      expect(process.env.M26_QA_U57_VERIFY).not.toBe('true');
      await certifyU58ExistingClientExecution({browser,installPolicy,evidence});
    }

  }finally{
    // Persist privacy-safe evidence even when an earlier MFA or console assertion fails.
    // Do not redact an HTTP 500 into success or swallow an unexpected page error.
    try{
      // Even a failing WebAuthn/console assertion produces no sensitive data.
      const iriPhotoResults=await Promise.allSettled(iriPhotoStateChecks);
      evidence.safeIriPhotoState=summarizeQaIriPhotoStateChecks(
        iriPhotoResults.filter(item=>item.status==='fulfilled').map(item=>item.value));
      evidence.bootstrap=await snapshotBootstrap();
      evidence.bootstrapPayload=bootstrapPayloadSample?await bootstrapPayloadSample:null;
      evidence.safeAuthStages=await page.evaluate(()=>{
        const trace=globalThis.__IBERFIT_M26_QA_SAFE_AUTH_STAGES__;
        return {stages:[...(trace?.stages||[])],diagnostics:[...(trace?.diagnostics||[])]};
      }).catch(()=>({stages:[],diagnostics:[]}));
      await mkdir(OUT_DIR,{recursive:true});
      await writeFile(path.join(OUT_DIR,'evidence.json'),JSON.stringify(evidence,null,2)+'\n','utf8');
    }finally{
      await cdp.send('WebAuthn.removeVirtualAuthenticator',{authenticatorId}).catch(()=>{});
      await cdp.send('WebAuthn.disable').catch(()=>{});
      const clientPage=u56Client?.context?.pages?.()?.find(candidate=>!candidate.isClosed?.());
      if(clientPage)console.log('M26_QA_SESSION_CLEANUP_CLIENT:'+await releaseQaSessionBeforeContextClose(clientPage));
      console.log('M26_QA_SESSION_CLEANUP_COACH:'+await releaseQaSessionBeforeContextClose(page));
      await u56Client?.context.close().catch(()=>{});
      await context.close().catch(()=>{});
    }
  }
});
