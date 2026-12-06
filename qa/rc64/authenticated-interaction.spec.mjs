import {mkdir,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {test,expect} from '@playwright/test';
import {releaseQaSessionBeforeContextClose} from './qa-session-cleanup.mjs';
import {
  CANARY_ORIGIN,
  QA_PROJECT_REF,
  SUPABASE_ORIGIN,
  installCurrentSourceQaNetworkPolicy,
  qaRequestLabel,
  isQaPrivateAvatarRead,
  isQaMissingPrivateAvatarResponse,
  unexpectedQaResourceErrors,
  isQaPrivilegedAssuranceResponse,
  isQaProvenRecoveredFutureIat,
} from './secure-current-source-auth.mjs';

const OUT_DIR='recovery/p0-authenticated-interaction';
const REQUIRED=[
  'M26_SUPABASE_URL','M26_SUPABASE_PUBLISHABLE_KEY','M26_PROJECT_REF','M26_QA_ONLY',
  'M26_QA_CLIENT_B_EMAIL','M26_QA_CLIENT_B_PASSWORD',
];
const READ_ONLY_RPCS=new Set([
  'iberfit_bootstrap_v26',
  'iberfit_authorized_application_roles_v13',
  'iberfit_appointment_change_requests_v13',
  'iberfit_application_context_v14',
  'iberfit_privileged_assurance_context_v65d',
  'iberfit_communication_bootstrap_v14',
  'm26_backend_bootstrap_v43',
  'm26_wearable_bootstrap_v44',
  'iberfit_exercise_catalog_public_v1',
  // Public profile projection is read-only; do not widen write allowances.
  'iberfit_exercise_measurement_profiles_public_v1',
  'iberfit_exercise_media_manifest_v1',
]);
// QA-only, allowlisted request timing: never persist URLs, headers, bodies,
// credentials, account identifiers or opaque query parameters.
const AUTH_NETWORK_OPERATIONS=Object.freeze({
  '/auth/v1/token':'password-auth',
  '/rest/v1/rpc/iberfit_bootstrap_v26':'main-snapshot',
  '/rest/v1/domain_command_registry_v26':'command-registry',
  '/rest/v1/rpc/iberfit_authorized_application_roles_v13':'authorized-roles',
  '/rest/v1/rpc/iberfit_appointment_change_requests_v13':'appointment-changes',
  '/rest/v1/rpc/iberfit_application_context_v14':'application-context',
  '/rest/v1/rpc/m26_backend_bootstrap_v43':'optional-backend',
  '/rest/v1/rpc/m26_wearable_bootstrap_v44':'optional-wearables',
  '/rest/v1/rpc/iberfit_communication_bootstrap_v14':'scoped-communication',
});
const BLOCKED_NOTIFICATION_PREFERENCE_UPSERT='POST qa-supabase /rest/v1/rpc/iberfit_notification_preferences_upsert_v1';
const BLOCKED_RESOURCE_CONSOLE_ERROR='Failed to load resource: net::ERR_BLOCKED_BY_CLIENT.Inspector';

function safeSlug(value){return String(value||'unknown').toLowerCase().replace(/[^a-z0-9]+/gu,'-').replace(/^-+|-+$/gu,'').slice(0,80)||'unknown';}
async function dismissGuidance(page){
  const welcome=page.locator('[data-m26-client-guided-welcome]');
  await welcome.waitFor({state:'visible',timeout:2_000}).catch(()=>{});
  if(await welcome.isVisible().catch(()=>false)){
    const pause=page.locator('[data-m26-client-guided-welcome-pause]').first();
    if(await pause.count())await pause.click();
  }
  const tour=page.locator('[data-m26-guided-tour]');
  if(await tour.count()){
    const close=page.locator('[data-m26-guided-tour-close]').first();
    if(await close.count())await close.click();
  }
  const contextGuide=page.locator('[data-m26-client-context-guide]:visible').first();
  if(await contextGuide.count()&&await contextGuide.isVisible().catch(()=>false)){
    const ack=contextGuide.locator('[data-m26-client-context-guide-ack]').first();
    const close=contextGuide.locator('[data-m26-client-context-guide-close]').first();
    if(await ack.count())await ack.click();
    else if(await close.count())await close.click();
    await expect(contextGuide).toBeHidden({timeout:5_000}).catch(()=>{});
  }
}
async function expectViewportHittable(locator,label){
  await locator.scrollIntoViewIfNeeded();
  const hit=await locator.evaluate((el)=>{
    const rect=el.getBoundingClientRect();
    const x=rect.left+rect.width/2;
    const y=rect.top+rect.height/2;
    const node=document.elementFromPoint(x,y);
    return {
      rect:{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height},
      viewport:{width:innerWidth,height:innerHeight},
      matches:node===el||Boolean(el.contains(node)),
    };
  });
  expect(hit.rect.left,`${label} left`).toBeGreaterThanOrEqual(0);
  expect(hit.rect.right,`${label} right`).toBeLessThanOrEqual(hit.viewport.width+1);
  expect(hit.rect.top,`${label} top`).toBeGreaterThanOrEqual(0);
  expect(hit.rect.bottom,`${label} bottom`).toBeLessThanOrEqual(hit.viewport.height+1);
  expect(hit.matches,`${label} must receive pointer hit`).toBe(true);
}
async function openArea(page,area){
  await dismissGuidance(page);
  const visible=page.locator(`[data-m26-area="${area}"]:visible`).first();
  if(await visible.count()&&await visible.isVisible().catch(()=>false)){
    await visible.click();
    await dismissGuidance(page);
    return;
  }
  if(area==='ajustes'){
    const settingsMenu=page.locator('.m26-settings-menu:visible').first();
    if(await settingsMenu.count()&&await settingsMenu.isVisible().catch(()=>false)){
      const summary=settingsMenu.locator(':scope > summary').first();
      await expect(summary).toBeVisible();
      await expectViewportHittable(summary,'Settings trigger');
      await summary.click();
      const target=settingsMenu.locator('[data-m26-area="ajustes"]').first();
      await expect(target).toBeVisible();
      await expectViewportHittable(target,'Settings target');
      await target.click();
      await dismissGuidance(page);
      return;
    }
  }
  const more=page.locator('.m26-client-bottom-nav-more > summary:visible').first();
  await expect(more,`Responsive navigation must expose ${area}`).toBeVisible();
  await expectViewportHittable(more,'Client More');
  await more.click();
  const target=page.locator(`.m26-client-bottom-nav-menu [data-m26-area="${area}"]:visible`).first();
  await expect(target).toBeVisible();
  await expectViewportHittable(target,`${area} target`);
  await target.click();
  await dismissGuidance(page);
}
async function activate(page,locator,touch){
  await locator.scrollIntoViewIfNeeded();
  if(touch){await locator.tap();return;}
  const box=await locator.boundingBox();
  expect(box,'control must expose a pointer box').not.toBeNull();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.up();
}
async function expectTouchTarget(locator,touch){
  if(!touch)return;
  const metrics=await locator.evaluate((node)=>({height:node.getBoundingClientRect().height,fontSize:parseFloat(getComputedStyle(node).fontSize)}));
  expect(metrics.height).toBeGreaterThanOrEqual(44);
  expect(metrics.fontSize).toBeGreaterThanOrEqual(16);
}

test.afterEach(async({page},testInfo)=>{
  const cleanup=await releaseQaSessionBeforeContextClose(page);
  console.log('AUTH_INTERACTION_QA_SESSION_CLEANUP='+cleanup);
  // A passed journey remains authenticated, so a missing session is not proof.
  if(testInfo.status==='passed')expect(cleanup).toBe('released');
});
test('authenticated Client-only QA keeps inputs textarea selects and mobile More usable after pointer release',async({page,context},testInfo)=>{
  const missing=REQUIRED.filter((name)=>!process.env[name]);
  expect(missing,'Missing authorized QA environment').toEqual([]);
  expect(process.env.M26_PROJECT_REF).toBe(QA_PROJECT_REF);
  expect(String(process.env.M26_QA_ONLY).toLowerCase()).toBe('true');
  expect(new URL(process.env.M26_SUPABASE_URL).origin).toBe(SUPABASE_ORIGIN);
  expect(String(process.env.M26_SUPABASE_PUBLISHABLE_KEY)).not.toMatch(/service[_-]?role/iu);
  expect(String(process.env.M26_QA_CLIENT_B_EMAIL||'').toLowerCase()).toBe('qa.rc74.client-b@iberfit.cl');

  const touch=/mobile|tablet/iu.test(testInfo.project.name);
  const blocked=[];
  const unexpectedFailures=[];
  const consoleErrors=[];
  const avatarChecks=[],missingAvatar=[];
  const failedAllowedResponses=[];
  // Responses remain in memory only: never persist headers, JWTs or bodies.
  const assuranceResponses=[];
  let v48BootstrapResponse=null;
  const pageErrors=[];
  await installCurrentSourceQaNetworkPolicy(context,{
    readOnlyRpcs:READ_ONLY_RPCS,
    onBlocked:(label)=>blocked.push(label),
  });
  // Capture existing application QA stages inside the browser's monotonic clock.
  // No network bodies, tokens, identities, URLs, or user-controlled strings are captured.
  await context.addInitScript(()=>{
    const marks=[];
    const previous=globalThis.__IBERFIT_M26_QA_STAGE__;
    globalThis.__IBERFIT_AUTH_QA_STAGES__=marks;
    globalThis.__IBERFIT_M26_QA_STAGE__=(stage)=>{
      if(typeof stage==='string'&&/^rc64-[a-z0-9-]{1,64}$/u.test(stage)&&marks.length<96){
        marks.push({stage,at:performance.now()});
      }
      if(typeof previous==='function')previous(stage);
    };
  });
  page.on('requestfailed',(request)=>{const label=qaRequestLabel(request);if(!blocked.includes(label))unexpectedFailures.push(label);});
  page.on('console',(message)=>{if(message.type()==='error')consoleErrors.push(String(message.text()||'').slice(0,400));});
  // A 4xx/5xx response on an allowlisted read is always a real failure, even if Chromium shows a generic console resource warning.
  page.on('response',(response)=>{
    if(response.status()===200&&response.url()===SUPABASE_ORIGIN+'/rest/v1/rpc/iberfit_bootstrap_v26')v48BootstrapResponse=response;
    const assurance=isQaPrivilegedAssuranceResponse(response);
    if(assurance&&(response.status()===200||response.status()===401)){
      assuranceResponses.push(response);
    }
    if(response.status()>=400){
      const label=qaRequestLabel(response.request());
      if(isQaPrivateAvatarRead(response.request())){
        avatarChecks.push(isQaMissingPrivateAvatarResponse(response).then(ok=>{
          if(ok)missingAvatar.push(true);
          else failedAllowedResponses.push('QA_AVATAR_UNEXPECTED_HTTP_'+response.status());
        }));
      }else if(assurance&&response.status()===401){
        // Do not classify yet: validate the exact failure and a later
        // successful read with the identical JWT before accepting recovery.
      }else if(label.includes('qa-supabase'))failedAllowedResponses.push(label+' HTTP_'+response.status());
    }
  });
  page.on('pageerror',(error)=>pageErrors.push(String(error?.message||error||'PAGE_ERROR').slice(0,400)));

  // Observability only. A fixed operation allowlist prevents credential/PII
  // capture while exposing which read-only request blocks interactivity.
  const authRequestStartedAt=new WeakMap();
  const authRequestRecords=[];
  let traceAuthNetwork=false;
  page.on('request',(request)=>{
    if(!traceAuthNetwork||authRequestRecords.length>=32)return;
    try{
      const url=new URL(request.url());
      if(url.origin!==SUPABASE_ORIGIN)return;
      const operation=AUTH_NETWORK_OPERATIONS[url.pathname];
      if(!operation)return;
      const record={operation,startedAt:performance.now(),status:null,result:'pending'};
      authRequestStartedAt.set(request,record);
      authRequestRecords.push(record);
    }catch{}
  });
  page.on('response',(response)=>{
    const record=authRequestStartedAt.get(response.request());
    if(record)record.status=response.status();
  });
  page.on('requestfinished',(request)=>{
    const record=authRequestStartedAt.get(request);
    if(record){
      record.durationMs=Math.max(0,Math.round(performance.now()-record.startedAt));
      record.result='finished';
    }
  });
  page.on('requestfailed',(request)=>{
    const record=authRequestStartedAt.get(request);
    if(record){
      record.durationMs=Math.max(0,Math.round(performance.now()-record.startedAt));
      record.result='failed';
    }
  });

  // Only record the status of the expected, authenticated read-only RPC.
  // Do not retain HTTP bodies, headers, URLs, tokens or account identities.
  let communicationRpcStatus=null;
  page.on('response',(response)=>{
    try{
      const target=new URL(response.url());
      if(target.origin===SUPABASE_ORIGIN
         && target.pathname==='/rest/v1/rpc/iberfit_communication_bootstrap_v14'){
        communicationRpcStatus=response.status();
      }
    }catch{/* Ignore nonstandard browser URLs. */}
  });

  const navigationStartMs=performance.now();
  const navigation=await page.goto(CANARY_ORIGIN+'/',{waitUntil:'networkidle',timeout:20_000});
  const navigationUntilNetworkIdleMs=performance.now()-navigationStartMs;
  expect(navigation?.ok()).toBeTruthy();
  await page.getByRole('textbox',{name:'Correo',exact:true}).fill(process.env.M26_QA_CLIENT_B_EMAIL);
  await page.locator('#m26-login-password').fill(process.env.M26_QA_CLIENT_B_PASSWORD);
  const credentialSubmitStartMs=performance.now();
  traceAuthNetwork=true;
  await page.evaluate(()=>{globalThis.__IBERFIT_AUTH_QA_SUBMIT_MS__=performance.now();});
  await page.getByRole('button',{name:'Entrar',exact:true}).click();

  const shell=page.locator('.m26-shell[data-m26-role="client"]');
  try{
    await expect(shell,'Client-only QA must open Client directly without privileged MFA').toBeVisible({timeout:25_000});
  }catch(error){
    // Only safe stage labels and operation categories. Never log typed
    // credentials, request/response bodies, headers, tokens, user IDs or URLs.
    const current=await page.evaluate(()=>({
      stages:(Array.isArray(globalThis.__IBERFIT_AUTH_QA_STAGES__)
        ?globalThis.__IBERFIT_AUTH_QA_STAGES__:[]).slice(-20).map(item=>item.stage),
      shellMounted:Boolean(document.querySelector('.m26-shell[data-m26-role="client"]')),
      loginVisible:Boolean(document.querySelector('[data-auth-form="login"]')),
    })).catch(()=>({stages:[],shellMounted:false,loginVisible:false}));
    console.error('IBERFIT_CLIENT_AUTH_SHELL_FAILURE:'+JSON.stringify({
      ...current,
      authRequests:authRequestRecords.map(({operation,status,result})=>({operation,status,result})),
      requestFailures:unexpectedFailures.length,
      blockedRequests:blocked.length,
      serverErrors:failedAllowedResponses.length,
    }));
    throw error;
  }
  const credentialSubmitToShellMs=performance.now()-credentialSubmitStartMs;
  await expect(page.locator('[data-m26-interactive="ready"]')).toHaveCount(1,{timeout:10_000});
  // The interactive shell is a progressive milestone, not proof that the
  // communication controller has mounted its change listener. Await the real
  // controller boundary before testing server-side preference persistence.
  await expect(page.locator('#app[data-m26-controllers="ready"]'),
    'All progressive controllers must be mounted before exercising preference writes'
  ).toHaveCount(1,{timeout:20_000});
  const credentialSubmitToInteractiveMs=performance.now()-credentialSubmitStartMs;
  // The shell/controller ready milestone is independent of Playwright's
  // requestfinished event. On slower mobile devices the last authorized read
  // may still be pending at that instant. Observe its actual terminal result;
  // never treat a pending request as a successful request or weaken the 200
  // assertion. Keep tracing until each mandatory read is confirmed.
  for(const required of ['main-snapshot','command-registry','appointment-changes']){
    await expect.poll(()=>authRequestRecords.some((record)=>
      record.operation===required&&record.status===200&&record.result==='finished'),{
      message:`Authenticated primary request ${required} must finish successfully`,
      timeout:10_000,
      intervals:[100,250,500],
    }).toBe(true);
  }
  traceAuthNetwork=false;
  // One existing synthetic Client B session; no additional sign-in, no writes
  // and no storage or logging of bearer tokens, identifiers or activity payloads.
  // This probes the hosted API, not the synthetic visual fixture. A deliberately
  // disabled QA release is evidence of denial only, never of live history.
  if(testInfo.project.name==='auth-interaction-desktop-chromium'){
    expect(Boolean(v48BootstrapResponse),'V48 requires a real QA bootstrap').toBe(true);
    const bearer=await v48BootstrapResponse.request().headerValue('authorization');
    expect(/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(bearer||''),'V48 requires the existing QA session').toBe(true);
    const path=SUPABASE_ORIGIN+'/rest/v1/rpc/m26_wearable_v48_my_activity_page_prod_v1';
    const key=process.env.M26_SUPABASE_PUBLISHABLE_KEY;
    const read=async(payload,authenticated)=>{
      const response=await fetch(path,{method:'POST',redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(8000),headers:{apikey:key,'content-type':'application/json',
          ...(authenticated?{authorization:bearer}:{})},body:JSON.stringify(payload)});
      return {status:response.status,body:await response.json().catch(()=>null)};
    };
    const denied=result=>[401,403].includes(result.status)&&result.body?.code==='42501';
    const first={p_before_started_at:null,p_before_id:null};
    const anon=await read(first,false);
    expect(denied(anon),'V48 anonymous execution must be denied').toBe(true);
    const invalid=await read({p_before_started_at:'2026-01-01T00:00:00Z',p_before_id:null},true);
    expect(denied(invalid)&&invalid.body?.message==='M26_V48_ACTIVITY_FORBIDDEN',
      'V48 incomplete cursor must fail closed before querying history').toBe(true);
    const current=await read(first,true);
    if(denied(current)){
      expect(current.body?.message==='M26_V48_ACTIVITY_DISABLED','Only the deliberate release fence is an accepted denial').toBe(true);
      console.log('CONNECTED360_V48_HOSTED_QA=AUTHENTICATED_RELEASE_CLOSED;ANON_DENIED;CURSOR_DENIED;POSITIVE_HISTORY_NOT_CERTIFIED');
    }else{
      const checkPage=result=>{
        expect(result.status,'V48 owner read HTTP status').toBe(200);
        const data=result.body;
        expect(data?.ok===true&&data?.schema==='iberfit.connected360.activity-page.v1'&&data?.provider==='health_connect','V48 owner page envelope').toBe(true);
        const rows=data.exerciseEvidence;
        expect(Array.isArray(rows)&&rows.length<=20,'V48 page bound').toBe(true);
        const allowed=new Set(['id','sport','startedAt','endedAt','distanceMeters','heartRateSamples','avgBpm','authorizationState','linkedToTraining']);
        expect(rows.every(row=>Object.keys(row).every(k=>allowed.has(k))&&row.linkedToTraining===false
          &&['current','retained'].includes(row.authorizationState)
          &&(row.authorizationState==='current'||(row.avgBpm==null&&row.heartRateSamples==null))
          &&(row.avgBpm==null||row.heartRateSamples>0)),'V48 minimal projection and consent').toBe(true);
        expect(new Set(rows.map(row=>row.id)).size===rows.length,'V48 no repeated page IDs').toBe(true);
        expect(rows.every((row,i)=>i===0||rows[i-1].startedAt>row.startedAt||
          (rows[i-1].startedAt===row.startedAt&&rows[i-1].id>row.id)),'V48 chronological order').toBe(true);
        const cursor=data.nextCursor;
        expect(cursor===null||(rows.length===20&&cursor?.id===rows.at(-1)?.id&&cursor?.startedAt===rows.at(-1)?.startedAt),
          'V48 cursor must equal final row').toBe(true);
        return data;
      };
      const data=checkPage(current);
      if(data.nextCursor){
        const next=checkPage(await read({p_before_started_at:data.nextCursor.startedAt,p_before_id:data.nextCursor.id},true));
        const seen=new Set(data.exerciseEvidence.map(row=>row.id));
        expect(next.exerciseEvidence.every(row=>!seen.has(row.id)),'V48 pages cannot repeat IDs').toBe(true);
      }
      console.log('CONNECTED360_V48_HOSTED_QA=AUTHENTICATED_READ;ANON_DENIED;CURSOR_DENIED;'+
        (data.exerciseEvidence.length?'OWNER_PAGE_POPULATED':'OWNER_PAGE_EMPTY')+
        (data.nextCursor?';SECOND_PAGE_CHECKED':';SECOND_PAGE_NOT_AVAILABLE'));
    }
  }
  const authNetworkWaterfall=authRequestRecords
    .filter((record)=>record.result!=='pending')
    .map((record)=>Object.freeze({
      operation:record.operation,
      startSinceSubmitMs:Math.max(0,Math.round(record.startedAt-credentialSubmitStartMs)),
      durationMs:record.durationMs,
      status:record.status,
      result:record.result,
    }));
  const authStageTimeline=await page.evaluate(()=>{
    const submit=globalThis.__IBERFIT_AUTH_QA_SUBMIT_MS__;
    const marks=globalThis.__IBERFIT_AUTH_QA_STAGES__;
    if(!Number.isFinite(submit)||!Array.isArray(marks))return [];
    return marks.filter(({stage,at})=>/^rc64-[a-z0-9-]{1,64}$/u.test(stage)&&Number.isFinite(at)&&at>=submit)
      .slice(0,72)
      .map(({stage,at})=>({stage,elapsedSinceSubmitMs:Math.round(at-submit)}));
  });
  expect(authStageTimeline.some(({stage})=>stage==='rc64-hydrate-start'),
    'QA instrumentation must observe the beginning of authenticated hydration').toBe(true);
  expect(authStageTimeline.some(({stage})=>stage==='rc64-shell-interactive-ready'),
    'QA instrumentation must observe the actual interactive boundary').toBe(true);
  const stageMs=(stage)=>authStageTimeline.find((mark)=>mark.stage===stage)?.elapsedSinceSubmitMs;
  const primaryStartMs=stageMs('rc64-hydrate-start');
  const primaryReadyMs=stageMs('rc64-hydrate-primary-ready');
  expect(Number.isFinite(primaryStartMs)&&Number.isFinite(primaryReadyMs),
    'QA must measure the complete primary snapshot hydration boundary').toBe(true);
  const primaryHydrationMs=Math.max(0,primaryReadyMs-primaryStartMs);
  const mainSnapshotRpcMs=authNetworkWaterfall.find((sample)=>sample.operation==='main-snapshot')?.durationMs;
  expect(Number.isFinite(mainSnapshotRpcMs),
    'QA must record the authorized snapshot RPC duration without network bodies').toBe(true);
  const communicationStartMs=stageMs('rc64-hydrate-scope-ready');
  const communicationReadyMs=stageMs('rc64-hydrate-secondary-ready');
  expect(Number.isFinite(communicationStartMs)&&Number.isFinite(communicationReadyMs),
    'QA must measure communication hydration within the existing browser-clock stage timeline').toBe(true);
  const communicationHydrationMs=Math.max(0,communicationReadyMs-communicationStartMs);
  expect(communicationRpcStatus,'Client hydration must use the authorized communication read RPC successfully').toBe(200);
  await expect(page.locator('.m26-role-choice[role="dialog"]'),'Client-only identity must not receive app choice').toHaveCount(0);
  await expect(page.locator('[data-auth-action="mfa-continue-webauthn"]'),'Client-only identity must not be forced through privileged WebAuthn').toHaveCount(0);
  await dismissGuidance(page);

  await openArea(page,'actividad');
  const checkin=page.locator('[data-engagement-form="checkin"]');
  await expect(checkin).toBeVisible({timeout:10_000});
  const energy=checkin.locator('select[name="energy"]');
  const sleep=checkin.locator('select[name="sleep"]');
  const pain=checkin.locator('select[name="pain"]');
  const fatigue=checkin.locator('select[name="fatigue"]');
  for(const score of [energy,sleep,pain,fatigue])await expect(score).toHaveValue('');
  await activate(page,energy,touch);
  await page.waitForTimeout(250);
  if(!touch)await expect(energy).toBeFocused();
  await energy.selectOption('7');
  await expect(energy).toHaveValue('7');
  await expectTouchTarget(energy,touch);
  await activate(page,sleep,touch);
  await page.waitForTimeout(250);
  if(!touch)await expect(sleep).toBeFocused();
  await sleep.selectOption('8');
  await expect(sleep).toHaveValue('8');
  await expect(energy).toHaveValue('7');
  await expectTouchTarget(sleep,touch);
  await pain.selectOption('0');
  await expect(pain).toHaveValue('0');
  await expect(fatigue).toHaveValue('');
  const notes=checkin.locator('textarea[name="notes"]');
  await activate(page,notes,touch);
  await page.waitForTimeout(250);
  await expect(notes).toBeFocused();
  await page.keyboard.type('Interacción QA sin enviar datos.');
  await expect(notes).toHaveValue('Interacción QA sin enviar datos.');
  await expectTouchTarget(notes,touch);
  await page.waitForTimeout(1_100);
  await expect(notes,'Background hydration must not steal active text entry').toBeFocused();
  await expect(energy).toHaveValue('7');
  await expect(sleep).toHaveValue('8');
  await expect(notes).toHaveValue('Interacción QA sin enviar datos.');

  await openArea(page,'ajustes');
  await expect(page.locator('details.m26-client-bottom-nav-more[open]')).toHaveCount(0);
  const settings=page.locator('.m26-settings-route');
  await expect(settings).toBeVisible({timeout:10_000});
  const language=settings.locator('[data-m26-ui-language]');
  const locale=settings.locator('[data-m26-ui-locale]');
  for(const [name,select] of [['language',language],['locale',locale]]){
    await select.evaluate((node,key)=>{
      globalThis.__IBERFIT_AUTH_INTERACTION_NODES__=globalThis.__IBERFIT_AUTH_INTERACTION_NODES__||Object.create(null);
      globalThis.__IBERFIT_AUTH_INTERACTION_NODES__[key]=node;
    },name);
    const original=await select.inputValue();
    await activate(page,select,touch);
    await page.waitForTimeout(180);
    const same=await select.evaluate((node,key)=>globalThis.__IBERFIT_AUTH_INTERACTION_NODES__?.[key]===node,name);
    expect(same,`${name} select must not be replaced on pointer release`).toBe(true);
    if(!touch)await expect(select).toBeFocused();
    await select.selectOption(original);
    await expect(select).toHaveValue(original);
    await expectTouchTarget(select,touch);
  }

  const notification=settings.locator('[data-m26-preference^="notifications."]').first();
  await expect(notification).toBeVisible();
  const wasChecked=await notification.isChecked();
  if(touch)await notification.tap();else await notification.click();
  await expect(notification).toBeChecked({checked:!wasChecked});
  if(touch)await notification.tap();else await notification.click();
  await expect(notification).toBeChecked({checked:wasChecked});

  await page.waitForTimeout(500);
  await Promise.all(avatarChecks);
  let provenFutureIatRecoveries=0;
  // A transient HTTP 401 is not a successful read. It is acceptable as a
  // *recovered* backend clock-skew event only after the exact PGRST303 error
  // and a subsequent 200 response are proven using the same JWT. Generic
  // 401/403, revoked or expired JWTs, failed recovery and role mismatches
  // remain release-blocking.
  for(let i=0;i<assuranceResponses.length;i++){
    const failure=assuranceResponses[i];
    if(failure.status()!==401)continue;
    let proven=false;
    for(let j=i+1;j<assuranceResponses.length;j++){
      const success=assuranceResponses[j];
      if(success.status()!==200)continue;
      if(await isQaProvenRecoveredFutureIat({failure,success})){
        proven=true;
        break;
      }
    }
    if(proven)provenFutureIatRecoveries++;
    else failedAllowedResponses.push('QA_ASSURANCE_UNPROVEN_HTTP_401');
  }
  expect(provenFutureIatRecoveries,'Bounded assurance clock-skew recovery must remain exceptional').toBeLessThanOrEqual(3);
  const blockedPreferenceSyncAttempts=blocked.filter((label)=>label===BLOCKED_NOTIFICATION_PREFERENCE_UPSERT);
  const unexpectedBlocked=blocked.filter((label)=>label!==BLOCKED_NOTIFICATION_PREFERENCE_UPSERT);
  const blockedPreferenceSyncConsoleErrors=consoleErrors.filter((message)=>message===BLOCKED_RESOURCE_CONSOLE_ERROR);
  const unexpectedConsoleErrors=consoleErrors.filter((message)=>message!==BLOCKED_RESOURCE_CONSOLE_ERROR);
  expect(blockedPreferenceSyncAttempts,'Preference toggles must try to persist, while this read-only QA gate blocks the writes').toHaveLength(2);
  // Chromium sometimes duplicates the generic failed-resource console entry on abort.
  // Match the actual blocked-request allowlist, not console-error count alone.
  expect(blockedPreferenceSyncConsoleErrors.length,'Chromium must report the two blocked preference writes').toBeGreaterThanOrEqual(blockedPreferenceSyncAttempts.length);
  expect(blockedPreferenceSyncConsoleErrors.length,'Unexpected surplus Chromium failed-resource reports').toBeLessThanOrEqual(blockedPreferenceSyncAttempts.length+1);
  expect(failedAllowedResponses,'All allowlisted QA reads must succeed').toEqual([]);
  expect(unexpectedBlocked,'Authenticated interaction attempted a business mutation or foreign request').toEqual([]);
  expect(unexpectedFailures).toEqual([]);
  expect(unexpectedQaResourceErrors(unexpectedConsoleErrors,missingAvatar.length,provenFutureIatRecoveries)).toEqual([]);
  expect(pageErrors).toEqual([]);

  await mkdir(OUT_DIR,{recursive:true});
  const evidence={
    schema:'iberfit.p0.authenticated-client-interaction.v3',
    source:'current-source-intercepted-at-canary-origin',
    projectRef:QA_PROJECT_REF,
    project:safeSlug(testInfo.project.name),
    account:'client_b',
    role:'client',
    authenticated:true,
    provenFutureIatRecoveries,
    privilegedMfaRequired:false,
    applicationChoiceRequired:false,
    mutationsPerformed:false,
    businessMutationsPerformed:false,
    blockedPreferenceSyncAttempts:blockedPreferenceSyncAttempts.length,
    blockedPreferenceSyncConsoleErrors:blockedPreferenceSyncConsoleErrors.length,
    authMutationPerformed:false,
    serviceWorkersBlocked:true,
    controls:['checkin.energy','checkin.sleep','checkin.notes','settings.language','settings.locale','settings.notification','client.mobile-more'],
  };
  await writeFile(`${OUT_DIR}/${safeSlug(testInfo.project.name)}.json`,`${JSON.stringify(evidence,null,2)}\n`,'utf8');

  // Read-only baseline: QA timings are not production latency or performance budgets.
  // Never store account identity, credentials, JWTs, headers or network responses.
  const latencyEvidence={
    schema:'iberfit.qa.auth-client-interactive-latency.v1',
    environment:'canary-qa-only',
    project:safeSlug(testInfo.project.name),
    role:'client',
    source:'current-source-intercepted-at-canary-origin',
    navigationUntilNetworkIdleMs:Math.round(navigationUntilNetworkIdleMs),
    credentialSubmitToShellMs:Math.round(credentialSubmitToShellMs),
    credentialSubmitToInteractiveMs:Math.round(credentialSubmitToInteractiveMs),
    primaryHydrationMs,
    mainSnapshotRpcMs,
    communicationHydrationMs,
    communicationRpcStatus,
    authNetworkWaterfall,
    authStageTimeline,
    authenticated:true,
    interactiveReady:true,
    mutationsPerformed:false,
    productionBenchmark:false,
  };
  await writeFile(`${OUT_DIR}/${safeSlug(testInfo.project.name)}-auth-latency.json`,`${JSON.stringify(latencyEvidence,null,2)}\n`,'utf8');
  console.log('IBERFIT_CLIENT_AUTH_LATENCY='+JSON.stringify(latencyEvidence));
});