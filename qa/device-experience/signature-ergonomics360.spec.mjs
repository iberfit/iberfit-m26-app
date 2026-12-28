import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {renderAthleticClientEvidence} from '../../src/m26/design/athletic-client-evidence.js';
import {renderClientsRoute,renderRouteView,renderReportsRoute} from '../../src/m26/modules/route-render.js';
import {renderClientSetEffortQuick} from '../../src/m26/workflows/session-ui.js';

// Uses the exact production stylesheet order. Local synthetic evidence only:
// never sends authenticated requests, never modifies real client data.
const html=readFileSync(new URL('../../public/m26/index.html',import.meta.url),'utf8');
const css=[...html.matchAll(/data-href="\/(src\/[^"]+\.css)"/gu)]
  .map(([,file])=>readFileSync(new URL('../../'+file,import.meta.url),'utf8')).join('\n');
const widths=new Set([320,390,768,1024,1440]);
async function capture(page,info,name){
  if(['device-mobile-chromium','device-desktop-chromium'].includes(info.project.name))
    await info.attach(name,{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
}
const surface=(role,markup,width)=>'<div class="m26-shell" data-m26-role="'+role+'" style="display:block;min-height:0"><div class="m26-workspace" style="width:'+width+'px;max-width:100%;margin:auto;box-sizing:border-box"><main class="m26-main" style="padding:8px;min-width:0;max-width:100%">'+markup+'</main></div></div>';
async function reflow(locator){
  const result=await locator.evaluate(el=>({visible:el.clientWidth,scroll:el.scrollWidth}));
  expect(result.visible).toBeGreaterThan(0);
  expect(result.scroll).toBeLessThanOrEqual(result.visible+2);
}
async function targets(locator,{minHeight=44,minWidth=44}={}){
  const rects=await locator.evaluateAll(elements=>elements.map(el=>{const r=el.getBoundingClientRect();return {height:r.height,width:r.width};}));
  expect(rects.length).toBeGreaterThan(0);
  for(const r of rects){
    expect(r.height).toBeGreaterThanOrEqual(minHeight-.5);
    expect(r.width).toBeGreaterThanOrEqual(minWidth-.5);
  }
}

test('Signature 360 · actual Client evidence remains readable and exact',async({page},info)=>{
  const width=info.project.use.viewport?.width;
  test.skip(!widths.has(width),'Canonical device sample');
  await page.goto('/qa/visual/signature-route-shell.fixture.html?role=client&body=real');
  await expect(page.locator('.m26-client-home-primary-zone')).toBeVisible();
  const evidence=renderAthleticClientEvidence({
    completedSessions:25,plannedSessions:30,scheduledCompletedSessions:25,adherence:25/30,
    volumeDelta:25.5,checkins:1,latestCheckinAt:'2026-12-26',latestCheckin:{energy:8,stress:0},
    comparableVolumeSeries:[{date:'2026-12-01',volume:730},{date:'2026-12-10',volume:1100},{date:'2026-12-26',volume:1300}],
  });
  await page.locator('.m26-client-home-stitch-v23').evaluate((el,markup)=>el.insertAdjacentHTML('beforeend',markup),evidence);
  // Keep the actual route fixture's original evidence, if any, separate.
  const card=page.locator('[data-client-confirmed-evidence]').last();
  await expect(card).toBeVisible();
  await reflow(card);
  await targets(card.locator('header > button'),{minHeight:48});
  const readings=card.locator('[data-verified-volume-readings]');
  await readings.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(readings).toHaveAttribute('open','');
  await expect(readings.locator('tbody tr')).toHaveCount(3);
  await expect(readings.locator('tbody tr').last()).toContainText('1300');
  await reflow(readings);
  await capture(page,info,'signature-client-evidence');
});

test('Signature 360 · real Coach route retains quick destinations and touch size',async({page},info)=>{
  const width=info.project.use.viewport?.width;
  test.skip(!widths.has(width),'Canonical device sample');
  await page.goto('/qa/visual/signature-route-shell.fixture.html?role=coach&body=real');
  await expect(page.locator('.m26-coach-home-v1')).toBeVisible();
  await page.evaluate(async()=>{
    const {renderHoyRoute}=await import('/src/m26/modules/route-render.js');
    const route=document.querySelector('.m26-coach-home-v1');
    const clients=[{id:'signature-synthetic-client',name:'Cliente sintético',serviceActive:true}];
    route.outerHTML=renderHoyRoute({kind:'hoy',role:'coach',clients,appointments:[],upcoming:[],
      proposals:[],operations:{conflicts:1},coachCockpit:{totalClients:1,items:[],attentionCount:0}});
  });
  const rail=page.locator('.m26-coach-home-quick');
  await expect(rail.locator('button')).toHaveCount(3);
  expect(await rail.locator('button').evaluateAll(els=>els.map(el=>el.dataset.m26Area))).toEqual(['clientes','planificacion','agenda']);
  await reflow(rail);
  await targets(rail.locator('button'),{minHeight:52});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(2);
  await capture(page,info,'signature-coach-hoy');
});

test('Signature 360 · actual Admin command center preserves KPI reading and focus',async({page},info)=>{
  const width=info.project.use.viewport?.width;
  test.skip(!widths.has(width),'Canonical device sample');
  await page.goto('/qa/visual/signature-route-shell.fixture.html?role=admin&body=real&adminSurface=authorized-synthetic');
  const route=page.locator('.m30-admin-command-route');
  await expect(route).toBeVisible();
  const kpis=route.locator('.m30-admin-kpis');
  await expect(kpis.locator('.m26-admin-stat')).toHaveCount(6);
  await reflow(kpis);
  for(const card of await kpis.locator('.m26-admin-stat').all())await reflow(card);
  await targets(route.locator('[data-admin-primary-action] > button'));
  await capture(page,info,'signature-admin-direction');
});

test('Signature 360 · effort scales follow workbench width, 1–10 unchanged',async({page},info)=>{
  const viewport=info.project.use.viewport?.width;
  test.skip(!widths.has(viewport),'Canonical device sample');
  // Real set controls, isolated feedback reproduction: width and keyboard,
  // not command dispatch or authenticated write certification.
  const feedback='<div class="m26-session-feedback-rpe-quick" role="group" aria-label="Esfuerzo real"><span>¿Qué esfuerzo te supuso? 1 = muy suave · 10 = máximo.</span>'+
    Array.from({length:10},(_,j)=>'<button type="button" data-session-action="set-session-rpe-quick" data-rpe-value="'+(j+1)+'" aria-pressed="'+(j===6)+'">'+(j+1)+'</button>').join('')+'</div>';
  const scales=renderClientSetEffortQuick()+feedback;
  const markup='<section class="m26-guided m26-session-live m26-session-live-v3" data-session-role="client"><article class="m26-panel m26-session-live-entry m26-session-live-entry-v3">'+scales+'</article></section>';
  for(const available of [Math.min(viewport-16,280),Math.min(viewport-16,470),Math.min(viewport-16,900)]){
    await page.setContent('<html lang="es"><head><style>'+css+'</style></head><body>'+surface('client',markup,available)+'</body></html>');
    for(const kind of ['.m26-session-client-rpe-quick','.m26-session-feedback-rpe-quick']){
      const group=page.locator(kind),buttons=group.locator('button');
      await reflow(group);
      await targets(buttons,{minHeight:48,minWidth:44});
      expect(await buttons.allTextContents()).toEqual(Array.from({length:10},(_,i)=>String(i+1)));
      await buttons.nth(6).focus();
      await expect(buttons.nth(6)).toBeFocused();
      await expect(buttons.nth(6)).toHaveAttribute('aria-pressed',kind.includes('feedback')?'true':'false');
    }
    await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
    await targets(page.locator('.m26-session-client-rpe-quick > button'),{minHeight:48,minWidth:44});
    await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'});
  }
  await capture(page,info,'signature-effort-controls');
});

test('Professional Mastery · truthful access and mobile directory controls',async({page},info)=>{
  const width=info.project.use.viewport?.width||390;
  const clients=[
    {id:'synthetic-revoked',name:'Cliente sintético · acceso retirado',accessKnown:true,
      accessStatus:'revocado',access:'Acceso revocado',status:'Inactivo',modality:'Presencial'},
    {id:'synthetic-pending',name:'Cliente sintético · acceso pendiente',accessKnown:true,
      accessStatus:'invitacion_pendiente',access:'Invitación pendiente',status:'Activo',modality:'Online'},
    {id:'synthetic-active',name:'Cliente sintético · seguimiento activo',accessKnown:true,
      accessStatus:'activo',access:'Activo',status:'Activo',modality:'Híbrida'},
  ];
  const markup=renderClientsRoute({role:'coach',clients,selectedClientId:null});
  await page.setContent('<html lang="es"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body>'+surface('coach',markup,width-16)+'</body></html>');
  const directory=page.locator('.m26-client-directory-route');
  await reflow(directory);
  const cards=directory.locator('.m26-client-card');
  await expect(cards).toHaveCount(3);
  for(const card of await cards.all())await reflow(card);
  await expect(cards.nth(0).locator('.m26-badge.is-warning')).toHaveText('Acceso revocado');
  await expect(cards.nth(1).locator('.m26-badge.is-pending')).toHaveText('Invitación pendiente');
  await expect(cards.nth(2).locator('.m26-badge.is-success').first()).toHaveText('Activo');
  await expect(cards.nth(0).locator('.m26-badge.is-success')).toHaveCount(0);
  const search=directory.getByRole('searchbox',{name:'Buscar cliente'});
  await expect(search).toHaveAttribute('enterkeyhint','search');
  await targets(search);
  await search.focus();
  await expect(search).toBeFocused();
  await search.fill('sintético');
  await expect(search).toHaveValue('sintético');
  const stages=directory.getByRole('combobox',{name:'Etapa del seguimiento'});
  await expect(stages.locator('option[value=paused]')).toHaveText('Entrenamiento en pausa');
  await stages.selectOption('paused');
  await expect(stages).toHaveValue('paused');
  await targets(cards.locator('button'));
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  await expect(cards.nth(0)).toContainText('Acceso revocado');
  await expect(cards.nth(1)).toContainText('Invitación pendiente');
  await reflow(directory);
  await capture(page,info,'professional-mastery-directory');
});

test('Client Mastery · activity shortcuts reach the real wellbeing form and retain native keyboard access',async({page},info)=>{
  const width=info.project.use.viewport?.width||390;
  const vm={kind:'actividad',role:'client',serviceKind:'training',capabilities:{checkins:{ready:true},habits:{ready:true}},checkins:[],habits:[],
    wearables:{summary:{metrics:{},providers:[],daysWithData:0},connections:[],providers:[],canControl:true}};
  // Use the canonical route wrapper including the Client dock. At <=900px
  // the shell clips overflow on purpose: only the route body inside this
  // wrapper scrolls. Testing a bare route in that shell clips every destination.
  // A real HTTP origin and standards mode also match the production document.
  const fixtureUrl='/qa/client-mastery-activity-synthetic.html';
  const critical=readFileSync(new URL('../../public/m26/preauth-critical.css',import.meta.url),'utf8');
  await page.route('**'+fixtureUrl,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+critical+'\n'+css+'</style></head><body><div id="app">'+surface('client',renderRouteView(vm),width-16)+'</div></body></html>'}));
  await page.goto(fixtureUrl);
  expect(await page.evaluate(()=>({encoding:document.characterSet,mode:document.compatMode}))).toEqual({encoding:'UTF-8',mode:'CSS1Compat'});
  await page.evaluate(async()=>{
    const {createEngagementController}=await import('/src/m26/engagement/engagement-controller.js');
    const root=document.querySelector('.m26-shell');
    // Real delegated controller, synthetic identity without a client or backend.
    const controller=createEngagementController({root,store:{getState:()=>({identity:{role:'client'}})},draftRepository:{save:async()=>{},load:async()=>null}});
    controller.mount();
  });
  const routeShell=page.locator('.m26-client-route-shell[data-client-bottom-nav-route="actividad"]');
  const scrollport=routeShell.locator(':scope > .m26-route');
  await expect(scrollport).toBeVisible();
  const dock=routeShell.locator(':scope > .m26-client-bottom-nav-layer .m26-client-bottom-nav');
  if(width<=900){
    await expect(dock).toBeInViewport();
    expect(await scrollport.evaluate(el=>({overflow:getComputedStyle(el).overflowY,scrollable:el.scrollHeight>el.clientHeight}))).toEqual({overflow:'auto',scrollable:true});
  }
  const nav=page.getByRole('navigation',{name:'Secciones de mis actividades'});
  await reflow(nav);
  await targets(nav.locator('a'),{minHeight:48});
  await expect(nav.locator('a')).toHaveCount(3);
  await expect(nav.getByRole('link',{name:'Mis hábitos',exact:true})).toBeVisible();
  await expect(nav.getByRole('link',{name:'Mis dispositivos',exact:true})).toBeVisible();
  const link=nav.getByRole('link',{name:'Registrar bienestar'});
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m26-activity-checkin')).toBeInViewport();
  await expect(page.locator('#m26-activity-checkin')).toBeFocused();
  if(width<=900){
    expect(await scrollport.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(()=>scrollY)).toBe(0);
    await expect(dock).toBeInViewport();
  }
  const form=page.locator('[data-engagement-form="checkin"]');
  await reflow(form);
  const controls=form.locator('select[data-checkin-score]');
  await expect(controls).toHaveCount(6);
  await targets(controls,{minHeight:48});
  await form.locator('[name="fatigue"]').selectOption('0');
  await form.locator('[name="motivation"]').selectOption('9');
  await expect(form.locator('[name="fatigue"]')).toHaveValue('0');
  await expect(form.locator('[name="motivation"]')).toHaveValue('9');
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  await nav.getByRole('link',{name:'Mis hábitos',exact:true}).click({timeout:10000});
  await expect(page.locator('#m26-activity-habits')).toBeInViewport();
  await expect(page.locator('#m26-activity-habits')).toBeFocused();
  await reflow(nav);
  await nav.getByRole('link',{name:'Mis dispositivos',exact:true}).click({timeout:10000});
  await expect(page.locator('#m26-device-hub-heading')).toBeInViewport();
  await expect(page.locator('#m26-device-hub-heading')).toBeFocused();
  if(width<=900){
    expect(await page.evaluate(()=>scrollY)).toBe(0);
    await expect(dock).toBeInViewport();
  }
  await expect(form.locator('[name="fatigue"]')).toHaveValue('0');
  await expect(form.locator('[name="motivation"]')).toHaveValue('9');
  await capture(page,info,'client-mastery-activity-shortcuts');
});


test('Client Mastery · IRI documents open accessible inline diagnostic, not the Coach route',async({page},info)=>{
  const width=info.project.use.viewport?.width||390;
  const diagnosis={assessmentId:'iri-synthetic',dateLabel:'1 diciembre 2025',classification:'Perfil IRI por dominios',processLabel:'Evaluación confirmada',revision:2,confirmed:true,previewAvailable:false,domains:{strength:true,mobility:false,cardio:false,bodyComposition:true}};
  await page.setContent('<html lang="es"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body>'+surface('client',renderReportsRoute({role:'client',reports:[],iriDiagnosis:diagnosis}),width-16)+'</body></html>');
  const card=page.locator('[data-iri-diagnosis]');
  const details=card.locator('[data-client-iri-detail]');
  await reflow(card);
  await expect(card.locator('[data-m26-area="iri"]')).toHaveCount(0);
  await expect(card.locator('[data-workflow-action="generate-client-iri-report"]')).toHaveCount(0);
  await targets(details.locator('summary'),{minHeight:48});
  await targets(card.getByRole('button',{name:'Ver versiones emitidas'}),{minHeight:48});
  await details.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('open','');
  await expect(details.getByText('Registro disponible',{exact:true})).toHaveCount(2);
  await expect(details.getByText('No disponible en esta vista',{exact:true})).toHaveCount(2);
  await reflow(details);
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  await expect(details.getByText('Fuerza funcional')).toBeVisible();
  await reflow(card);
  await capture(page,info,'client-mastery-iri-document');
});
