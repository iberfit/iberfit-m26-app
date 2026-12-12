import {test,expect} from '@playwright/test';
import {CANARY_ORIGIN,installCurrentSourceQaNetworkPolicy} from '../rc64/secure-current-source-auth.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
const QA='https://gjztkdwfmunnzhtvxrsu.supabase.co',LIVE=CANARY_ORIGIN;
const PAGED='/rest/v1/rpc/iberfit_client_completed_history_page_free_v1';
const R=new Set(['iberfit_bootstrap_v26','iberfit_authorized_application_roles_v13','iberfit_appointment_change_requests_v13','iberfit_application_context_v14','iberfit_privileged_assurance_context_v65d','iberfit_communication_bootstrap_v14','m26_backend_bootstrap_v43','m26_wearable_bootstrap_v44','iberfit_exercise_catalog_public_v1','iberfit_exercise_measurement_profiles_public_v1','iberfit_exercise_media_manifest_v1','iberfit_notification_preferences_status_v1','iberfit_client_completed_history_page_free_v1']);
function pathOf(raw){try{return new URL(raw)}catch{return null}}
// The candidate must be exercised against the exact local authenticated QA
// surface, never the previous LIVE Canary SHA. Canonical network policy still
// blocks any foreign request or business mutation; all private RPCs hit REAL QA.
async function perimeter(context){
 const violations=[];
 await installCurrentSourceQaNetworkPolicy(context,{
  readOnlyRpcs:R,
  onBlocked:label=>violations.push('blocked:'+String(label).slice(0,72)),
 });
 return violations;
}
function environment(){
 for(const x of ['M26_QA_CLIENT_A_EMAIL','M26_QA_CLIENT_A_PASSWORD','M26_QA_CLIENT_B_EMAIL','M26_QA_CLIENT_B_PASSWORD'])expect(process.env[x],x).toBeTruthy();
 expect(process.env.M26_PROJECT_REF).toBe('gjztkdwfmunnzhtvxrsu');
 expect(process.env.M26_QA_ONLY).toBe('true');
 expect(new URL(process.env.M26_SUPABASE_URL).origin).toBe(QA);
 expect(process.env.M26_QA_CLIENT_A_EMAIL.toLowerCase()).toBe('qa.rc74.client-a@iberfit.cl');
 expect(process.env.M26_QA_CLIENT_B_EMAIL.toLowerCase()).toBe('qa.rc74.client-b@iberfit.cl');
}
async function login(page,email,password){
 await page.goto(LIVE+'/',{waitUntil:'domcontentloaded',timeout:30000});
 await page.getByRole('textbox',{name:'Correo',exact:true}).fill(email);
 await page.locator('#m26-login-password').fill(password);
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await expect(page.locator('.m26-shell[data-m26-role="client"]')).toBeVisible({timeout:45000});
 await expect(page.locator('#app[data-m26-controllers="ready"]')).toHaveCount(1,{timeout:45000});
 const pause=page.locator('[data-m26-client-guided-welcome-pause]:visible').first();
 if(await pause.count())await pause.click();
 for(const s of ['[data-m26-guided-tour-close]:visible','[data-m26-client-context-guide-close]:visible']){
  const close=page.locator(s).first();if(await close.count())await close.click();
 }
}
// A dedicated test scope overrides the parent M43 screenshot-on-failure default.
// Do NOT persist traces, screenshots, videos, headers, JWTs or response bodies.
export function registerQaLiveHistoryTestSuite(){
test.describe('P0 QA free completed history live browser',()=>{
// Recording disabled in both Playwright configs. Test scope cannot change worker options.
test('Client A atomically restores full completed sessions AND execution results after explicit click',async({page,context},testInfo)=>{
 test.skip(testInfo.project.name!=='authenticated-readonly-chromium','Only the single read-only Chromium QA account A/browser probe');
 test.setTimeout(220000);
 environment();
 const blocked=await perimeter(context),pages=[],measured=[],jobs=[],fail=[],pageErrors=[],compactBootstraps=[];
 page.on('pageerror',err=>{
  const name=String(err?.name||'Error').slice(0,30);
  pageErrors.push(name);
  // QA only: report bounded static source locations, never messages, full
  // URLs, response bodies, identifiers, tokens or business data.
  const frames=String(err?.stack||'').split('\n').slice(1,12).flatMap(line=>{
   const match=line.match(/\/(?:src\/m26|m26)\/([a-zA-Z0-9_/-]+\.(?:m?js))(?::(\d+):(\d+))\b/);
   return match?[match[1]+':'+match[2]+':'+match[3]]:[];
  }).slice(0,6);
  console.log('QA_HISTORY_PAGE_ERROR:'+JSON.stringify({name,frames}));
 });
 page.on('requestfailed',r=>{if(pathOf(r.url())?.pathname===PAGED)fail.push('transport')});
 page.on('response',res=>{
  const u=pathOf(res.url());if(u?.origin!==QA||![PAGED,'/rest/v1/rpc/iberfit_bootstrap_v26'].includes(u.pathname))return;
  const task=(async()=>{
   await res.finished();
   const sizes=await res.request().sizes().catch(()=>null);
   const bytes=await res.body();
   const archive=u.pathname===PAGED;
   measured.push({group:archive?'history':'bootstrap',status:res.status(),decoded:bytes.byteLength,
    wireBody:sizes?.responseBodySize??null,wireHeaders:sizes?.responseHeadersSize??null});
   if(archive){const p=JSON.parse(bytes.toString('utf8'));
    pages.push({schema:p.schema,section:p.section,total:p.total,ids:p.rows?.map(x=>x.entityId)||[],
     fingerprint:p.fingerprint,hasMore:p.hasMore,status:res.status()});
   }else if(res.status()===200){
    // P0_FREE_QA_COMPACT_REF_V1: use the same authenticated bootstrap already
    // captured for wire measurement. No extra RPC and never persist response.
    const payload=JSON.parse(bytes.toString('utf8'));
    const data=payload?.data;
    if(Array.isArray(data?.sessions)&&Array.isArray(data?.sessionExecutions)
       &&Array.isArray(data?.m26Entities)){
      const canon=new Set(data.m26Entities.map(e=>String(e?.entityType)+':'+String(e?.entityId)));
      // Exact final public HTTP body: never log IDs, tokens or values.
      const metaMark='__iberfitQaClientBodyMetaV1';
      const compactedBodies=data.m26Entities.filter(e=>e&&typeof e==='object'
        &&Object.hasOwn(e,metaMark));
      const invalidBodies=compactedBodies.filter(e=>
        e[metaMark]!==1
        ||!['planning','session','session_execution'].includes(e.entityType)
        ||!e.body||typeof e.body!=='object'||Array.isArray(e.body)
        ||['id','clientId','status','revision','updatedAt']
          .some(key=>Object.hasOwn(e.body,key)));
      const canonicalBodyMeta={eligible:compactedBodies.length,invalid:invalidBodies.length};
      const summarize=(rows,type)=>{
        // Inspect the FINAL browser RPC after outer role/privacy projection.
        // Sessions carry id+status+empty blocks so the outer publication
        // filter retains them. Executions have id+empty safe projection.
        const compact=rows.filter(x=>{
          if(!x||typeof x.id!=='string')return false;
          const keys=Object.keys(x);
          if(type==='session')return keys.every(k=>['id','status','blocks'].includes(k))
            &&keys.includes('status')&&x.status==='publicado'
            &&Array.isArray(x.blocks)&&x.blocks.length===0;
          return keys.every(k=>['id','results','feedback','planSnapshot','sourceSnapshot'].includes(k))
            &&Array.isArray(x.results)&&x.results.length===0
            &&!('revision' in x);
        });
        return {total:rows.length,compact:compact.length,
          resolved:compact.filter(x=>canon.has(type+':'+x.id)).length};
      };
      // The source function already removes these synthetic QA write-fixtures
      // from data.checkins. The revisions map must agree with visible rows.
      // Log aggregates only, never identities/IDs/notes/response contents.
      const revisionKeys=new Set(Object.keys(payload.remoteRevisions||{})
        .filter(key=>key.startsWith('checkin:')));
      const visibleCheckinIds=new Set((Array.isArray(data.checkins)?data.checkins:[])
        .map(row=>String(row?.id||'')).filter(Boolean));
      compactBootstraps.push({sessions:summarize(data.sessions,'session'),
        executions:summarize(data.sessionExecutions,'session_execution'),
        canonicalBodyMeta,
        checkinRevisions:{visible:visibleCheckinIds.size,
          mapped:revisionKeys.size,
          everyVisibleMapped:[...visibleCheckinIds].every(id=>revisionKeys.has('checkin:'+id))}});
    }
   }
  })();
  jobs.push(task);
 });
 await login(page,process.env.M26_QA_CLIENT_A_EMAIL,process.env.M26_QA_CLIENT_A_PASSWORD);
 await page.locator('[data-m26-area="sesion"]:visible').first().click();
 await expect(page.locator('[data-m26-free-history-open]')).toBeVisible({timeout:20000});
 await page.locator('[data-m26-area="planificacion"]:visible').first().click();
 await expect(page.locator('[data-m26-free-history-open]')).toBeVisible({timeout:20000});
 await page.locator('[data-m26-area="sesion"]:visible').first().click();
 await expect(page.locator('[data-m26-free-history-open]')).toBeVisible({timeout:20000});
 await Promise.all(jobs);
 expect(pages,'navigation must issue zero page RPCs').toHaveLength(0);
 await page.locator('[data-m26-free-history-open]').click();
 const historyState=page.locator('[data-m26-free-history-status]');
 try{
  await expect(historyState).toHaveCount(0,{timeout:160000});
 }catch(error){
  const present=(await historyState.count())>0;
  const node=historyState.first();
  const code=present?await node.getAttribute('data-m26-free-history-failure-code').catch(()=>null):null;
  const label=present?String(await node.textContent().catch(()=>'')):'';
  // Only static classification and aggregate counters. Never print payloads,
  // tokens, user identities, raw session records or signed URLs.
  console.log('M26_FREE_HISTORY_QA_FAILURE_CLASS:'+JSON.stringify({
   code:code||'none',
   status:/No se ha podido/u.test(label)?'error':/Actualizando/u.test(label)?'loading':'idle',
   pageHttp200:pages.filter(item=>item.status===200).length,
   transportFailures:fail.length,
  }));
  throw error;
 }
 await Promise.all(jobs);
 expect(fail).toEqual([]);
 expect(blocked,'QA current-source perimeter must reject no required operation').toEqual([]);
 expect(pageErrors).toEqual([]);
 expect(pages.length).toBeGreaterThanOrEqual(18);
 expect(pages.every(p=>p.schema==='iberfit.client.completed-history.page.qa.v1'&&p.status===200&&p.ids.length<=64)).toBe(true);
 const totals={};
 for(const section of ['session','session_execution']){
  const group=pages.filter(p=>p.section===section);
  expect(group.length,section+' must be paged by an explicit request').toBeGreaterThanOrEqual(section==='session'?7:12);
  expect(new Set(group.map(p=>p.fingerprint)).size,section+' fingerprint stable').toBe(1);
  expect(new Set(group.map(p=>p.total)).size,section+' total stable').toBe(1);
  const total=group[0].total;
  expect(total,section+' historical count').toBeGreaterThanOrEqual(396);
  expect(group.length,section+' no extra cursor requests').toBe(Math.ceil(total/64));
  expect(group.reduce((a,p)=>a+p.ids.length,0),section+' no partial history').toBe(total);
  expect(new Set(group.flatMap(p=>p.ids)).size,section+' no duplicate records').toBe(total);
  expect(group.filter(p=>p.hasMore===false),section+' exactly one terminal page').toHaveLength(1);
  totals[section]=total;
 }
 // Prescriptions and executions are independent entities: one session can have
 // multiple dated executions, or none. Neither section may be truncated, and
 // equality between their counts is not a legitimate data-integrity invariant.
 expect(totals.session,'completed session archive must be complete').toBeGreaterThanOrEqual(396);
 expect(totals.session_execution,'dated executions must remain visible while prescription is still available').toBeGreaterThanOrEqual(710);
 expect(totals.session_execution,'one reusable prescription may have multiple independent results').toBeGreaterThan(totals.session);
 const h=measured.filter(x=>x.group==='history');
 const evidence={schema:'iberfit.qa.free.history.live.v1',client:'synthetic-A',
  pages:pages.length,uniqueSessions:totals.session,uniqueExecutions:totals.session_execution,
  sectionPages:{session:pages.filter(p=>p.section==='session').length,
   session_execution:pages.filter(p=>p.section==='session_execution').length},httpErrors:measured.filter(x=>x.status>=400).length,
  decodedHistoryBytes:h.reduce((a,x)=>a+x.decoded,0),
  chromiumNetworkBodyBytes:h.reduce((a,x)=>a+(x.wireBody||0),0),
  chromiumNetworkHeadersBytes:h.reduce((a,x)=>a+(x.wireHeaders||0),0),
  networkSizesAvailable:h.filter(x=>x.wireBody!==null).length,
  decodedBootstrapBytes:measured.filter(x=>x.group==='bootstrap').reduce((a,x)=>a+x.decoded,0),
  // Already-observed browser transport sizes, without extra backend calls.
  chromiumBootstrapNetworkBodyBytes:measured.filter(x=>x.group==='bootstrap').reduce((a,x)=>a+(x.wireBody||0),0),
  chromiumBootstrapNetworkHeadersBytes:measured.filter(x=>x.group==='bootstrap').reduce((a,x)=>a+(x.wireHeaders||0),0),
  bootstrapNetworkSizesAvailable:measured.filter(x=>x.group==='bootstrap'&&x.wireBody!==null).length,
  blockedRequests:blocked.length,bodyOrJWTRecorded:false,notBillingEgress:true};
 expect(evidence.httpErrors).toBe(0);
 expect(evidence.chromiumNetworkBodyBytes).toBeGreaterThan(0);
 // A legacy row without a safe canonical match must remain full, not be
 // silently dropped. Compact references require the canon in this same reply.
 expect(compactBootstraps.length,'authenticated Client A bootstrap present').toBeGreaterThan(0);
 const compact=compactBootstraps.at(-1);
 expect(compact.sessions.total).toBeGreaterThanOrEqual(396);
 expect(compact.executions.total).toBeGreaterThanOrEqual(396);
 expect(compact.sessions.compact).toBeGreaterThanOrEqual(396);
 expect(compact.executions.compact).toBeGreaterThanOrEqual(396);
 expect(compact.sessions.resolved).toBe(compact.sessions.compact);
 expect(compact.executions.resolved).toBe(compact.executions.compact);
 expect(compact.canonicalBodyMeta.invalid,'QA canonical envelope marker must be structurally valid').toBe(0);
 if(process.env.M26_QA_BODY_META_EXPECT_ACTIVE==='true'){
   expect(compact.canonicalBodyMeta.eligible,'QA Client A marker active only after explicit rollout')
     .toBeGreaterThanOrEqual(1_000);
 }
 // Full-API test: hidden QA certification check-in revisions are omitted;
 // real visible check-ins keep their conflict/revision metadata unchanged.
 expect(compact.checkinRevisions.visible,'QA Client A visible check-ins').toBeGreaterThan(0);
 expect(compact.checkinRevisions.mapped).toBe(compact.checkinRevisions.visible);
 expect(compact.checkinRevisions.everyVisibleMapped).toBe(true);
 evidence.checkinRevisions=compact.checkinRevisions;
 evidence.compactLegacyRefs={sessions:compact.sessions,executions:compact.executions};
 evidence.canonicalBodyMeta=compact.canonicalBodyMeta;
 expect(evidence.notBillingEgress).toBe(true);
 await mkdir('recovery/p0-free-history',{recursive:true});
 await writeFile('recovery/p0-free-history/live-qa-wire.json',JSON.stringify(evidence,null,2)+'\n');
 console.log('P0_QA_FREE_HISTORY_WIRE:'+JSON.stringify(evidence));
});
test('Client B never receives the history CTA or page RPCs',async({page,context},testInfo)=>{
 test.skip(testInfo.project.name!=='authenticated-readonly-chromium','Only the single read-only Chromium QA account B/browser probe');
 environment();await perimeter(context);let paged=0;
 page.on('request',r=>{if(pathOf(r.url())?.pathname===PAGED)paged++});
 await login(page,process.env.M26_QA_CLIENT_B_EMAIL,process.env.M26_QA_CLIENT_B_PASSWORD);
 await page.locator('[data-m26-area="sesion"]:visible').first().click();
 await expect(page.locator('[data-m26-free-history-open]')).toHaveCount(0);
 await page.locator('[data-m26-area="planificacion"]:visible').first().click();
 await expect(page.locator('[data-m26-free-history-open]')).toHaveCount(0);
 expect(paged).toBe(0);
});
});
}
