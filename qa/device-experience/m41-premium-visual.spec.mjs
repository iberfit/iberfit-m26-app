import {mkdir,writeFile} from 'node:fs/promises';
import {test,expect} from '@playwright/test';
import {captureEvidenceScreenshot} from './reliable-screenshot.mjs';

const OUT='recovery/device-experience/m41-premium';
const SOURCE_STYLES=[
  '/src/m26/design/tokens.css','/src/m26/design/typography.css',
  '/src/m26/design/icons.css','/src/m26/design/primitives.css',
  '/src/m26/design/role-surfaces.css','/src/m26/design/premium-ux.css',
  '/src/m26/design/signature-ux-v2.css','/src/m26/design/dark-iberfit-v2.css',
  '/src/m26/design/iberfit-premium-v3.css','/src/m26/rc39/rc39.css',
  '/src/m26/ui/client-bottom-nav.css',
];
const TASKS=[
  {role:'client',path:'/qa/rc13_visual_cases/client_hoy_mobile.html',material:'#192e24'},
  {role:'coach',path:'/qa/rc13_visual_cases/coach_planificacion_desktop.html',material:'#142820'},
  {role:'admin',path:'/qa/admin-interaction/fixture.html?route=users',material:'#162820'},
];
function luminance([r,g,b]){
  const linear=v=>{const n=v/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4};
  return .2126*linear(r)+.7152*linear(g)+.0722*linear(b);
}
function contrast(rgbA,rgbB){
  const a=luminance(rgbA),b=luminance(rgbB);
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}

test('M41 premium surfaces stay distinct, accessible and device-safe across real CSS',async({page},testInfo)=>{
  await mkdir(OUT,{recursive:true});
  const viewport=page.viewportSize();
  const evidence=[];
  for(const task of TASKS){
    const response=await page.goto(task.path,{waitUntil:'domcontentloaded',timeout:15_000});
    expect(response?.ok(),task.role+' fixture must load').toBeTruthy();
    for(const href of SOURCE_STYLES)await page.addStyleTag({url:href});
    await page.emulateMedia({reducedMotion:'reduce'});
    const shell=page.locator('.m26-shell[data-m26-role="'+task.role+'"]').first();
    await expect(shell).toBeVisible();
    const snapshot=await shell.evaluate(node=>{
      const css=getComputedStyle(node);
      const body=document.documentElement;
      return {
        role:node.getAttribute('data-m26-role'),
        material:css.getPropertyValue('--iberfit-v3-panel').trim().toLowerCase(),
        sourceAccent:css.getPropertyValue('--iberfit-v3-gold').trim().toLowerCase(),
        font:css.getPropertyValue('--iberfit-font-family-ui').trim(),
        documentWidth:body.scrollWidth,
        viewportWidth:body.clientWidth,
        stackedNav:Boolean(document.querySelector('.m26-mobile-nav,.m26-client-bottom-nav')),
      };
    });
    expect(snapshot.role).toBe(task.role);
    expect(snapshot.material).toBe(task.material);
    // Norte: exact gold token; never relax role/device checks.
    expect(snapshot.sourceAccent).toBe('#c5a059');
    expect(snapshot.font).toContain('Inter Variable');
    expect(snapshot.documentWidth,task.role+' overflows at '+viewport.width).toBeLessThanOrEqual(snapshot.viewportWidth+2);

    const screenshot=OUT+'/'+testInfo.project.name+'-'+task.role+'.png';
    await captureEvidenceScreenshot(page,{path:screenshot,animations:'disabled',caret:'hide',fullPage:true});
    evidence.push({role:task.role,synthetic:true,viewport,material:snapshot.material,screenshot});
  }

  // The warm-paper Client status is intentionally distinct from a white
  // form regression; its actual rendered foreground/background must be AA.
  await page.goto(TASKS[0].path,{waitUntil:'domcontentloaded'});
  for(const href of SOURCE_STYLES)await page.addStyleTag({url:href});
  const proof=await page.evaluate(()=>{
    const route=document.querySelector('.m26-main');
    if(!route)return null;
    const node=document.createElement('section');
    node.className='m26-client-home-clear';
    node.innerHTML='<span aria-hidden="true">✓</span><div><strong>Día de recuperación</strong><small>Un momento para cuidar el progreso</small></div>';
    route.appendChild(node);
    const colors=els=>els.map(el=>getComputedStyle(el).color.match(/\d+(?:\.\d+)?/g)?.slice(0,3).map(Number)||[]);
    const bg=getComputedStyle(node).backgroundColor.match(/\d+(?:\.\d+)?/g)?.slice(0,3).map(Number);
    return {background:bg,foregrounds:colors([node.querySelector('strong'),node.querySelector('small')]),width:node.getBoundingClientRect().width,scrollWidth:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth};
  });
  expect(proof).not.toBeNull();
  expect(proof.background).toEqual([245,245,240]);
  for(const foreground of proof.foregrounds)expect(contrast(proof.background,foreground)).toBeGreaterThanOrEqual(4.5);
  expect(proof.scrollWidth).toBeLessThanOrEqual(proof.viewport+2);
  await writeFile(OUT+'/'+testInfo.project.name+'.json',JSON.stringify({schema:'iberfit.m41.visual-contract.v1',project:testInfo.project.name,synthetic:true,roles:evidence,paperAA:true},null,2)+'\n');
});


// Exercise the actual production renderer and stylesheet with synthetic, owner-scoped
// records. This is visual/interaction evidence, not a hosted authorization or device test.
test('Connected360 populated longitudinal journal remains usable across device sizes',async({page},testInfo)=>{
  await mkdir(OUT,{recursive:true});
  const response=await page.goto('/qa/visual/signature-route-shell.fixture.html?role=client&body=real',{waitUntil:'domcontentloaded'});
  expect(response?.ok()).toBeTruthy();
  await page.waitForFunction(()=>Boolean(globalThis.__IBERFIT_SIGNATURE_ROUTE_QA__));
  await page.evaluate(()=>globalThis.__IBERFIT_SIGNATURE_ROUTE_QA__.navigate('actividad'));
  const feed=page.locator('[data-prod-connected360-feed="full"]');
  await expect(feed).toHaveCount(1);
  await page.evaluate(async()=>{
    const {connected360WorkoutHistory,connected360RecentTimeline}=await import('/src/m26/wearables/v46-production-summary.js');
    const {renderActivityJournalPage}=await import('/src/m26/wearables/controller.js');
    const now=new Date('2026-12-06T18:00:00Z');
    const sports=['running','cycling','swimming','strength','walking'];
    const exerciseEvidence=Array.from({length:10},(_,i)=>{
      const start=new Date(Date.UTC(2026,11,5-Math.floor(i/2),15-i%2*2));
      return {sport:sports[i%sports.length],startedAt:start.toISOString(),
        endedAt:new Date(start.getTime()+1800000).toISOString(),
        distanceMeters:i%5===3?null:i%5===2?1000:5000,
        avgBpm:148,heartRateSamples:120,authorizationState:i===1?'retained':'current'};
    });
    const rows=connected360RecentTimeline(connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence},{now}),[]);
    const host=document.querySelector('[data-prod-connected360-feed="full"]');
    if(!host)throw Error('CONNECTED360_VISUAL_CLIENT_ROUTE_MISSING');
    host.hidden=false;
    host.dataset.testConnected360Journal='true';
    const title=document.createElement('h2');title.textContent='Mi actividad';
    host.replaceChildren(title,renderActivityJournalPage(document,rows));
    await document.fonts?.ready;
  });
  const journal=page.locator('[data-test-connected360-journal]');
  await expect(journal.locator('.m26-activity-entry')).toHaveCount(10);
  await expect(journal.locator('.m26-activity-day')).toHaveCount(5);
  await expect(journal.locator('.m26-activity-entry-retained')).toHaveCount(1);
  const retained=journal.locator('.m26-activity-entry-retained');
  await expect(retained).not.toContainText(/FC media|Frecuencia cardíaca media|\blpm\b/u);
  const currentRun=journal.locator('.m26-activity-entry').filter({hasText:'Carrera'}).first();
  await expect(currentRun.locator('dt').filter({hasText:'Frecuencia cardíaca media'})).toHaveCount(1);
  await expect(currentRun).toContainText('148 lpm');
  await expect(journal.locator('.m26-activity-entry').filter({hasText:'Natación'}).first()).toContainText('min/100 m');
  const select=journal.getByRole('combobox',{name:'Filtrar actividades visibles',exact:true});
  await expect(select).toBeVisible();
  await select.selectOption('Carrera',{timeout:10000});
  await expect(journal.locator('.m26-activity-entry')).toHaveCount(2);
  await journal.getByRole('button',{name:'Quitar filtros',exact:true}).click();
  await expect(select).toHaveValue('');
  await expect(journal.locator('.m26-activity-entry')).toHaveCount(10);
  const layout=await journal.evaluate(node=>({
    pageWidth:document.documentElement.scrollWidth,
    viewport:document.documentElement.clientWidth,
    filterHeight:[...node.querySelectorAll('select')].filter(el=>el.getClientRects().length).reduce((min,el)=>Math.min(min,el.getBoundingClientRect().height),Infinity),
    overflows:[...node.querySelectorAll('.m26-activity-entry,.m26-activity-metrics')].some(el=>el.scrollWidth>el.clientWidth+2),
  }));
  expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewport+2);
  expect(layout.filterHeight).toBeGreaterThanOrEqual(44);
  expect(layout.overflows).toBe(false);
  const entries=journal.locator('.m26-activity-entry');
  const captureAt=async(entry,suffix)=>{
    await entry.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
    await expect(entry).toBeInViewport({ratio:.5});
    await captureEvidenceScreenshot(page,{path:OUT+'/'+testInfo.project.name+'-connected360-'+suffix+'.png',animations:'disabled',caret:'hide'});
  };
  await captureAt(entries.first(),'populated-first');
  await captureAt(entries.last(),'populated-last');
});
