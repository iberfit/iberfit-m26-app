import {mkdir,readFile} from 'node:fs/promises';
import {test,expect} from '@playwright/test';
import {captureEvidenceScreenshot} from './reliable-screenshot.mjs';

const OUT='recovery/device-experience';

function safeSlug(value){
  return String(value||'unknown')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu,'-')
    .replace(/^-+|-+$/gu,'')
    .slice(0,90)||'unknown';
}

test.beforeAll(async()=>{await mkdir(OUT,{recursive:true});});

test('Client Progress decision evidence mounts above collapsed longitudinal detail',async({page},testInfo)=>{
  const response=await page.goto(
    '/qa/rc13_visual_cases/client_progreso_tablet.html',
    {waitUntil:'domcontentloaded',timeout:15_000},
  );
  expect(response?.ok(),'Client Progress fixture must load').toBeTruthy();

  // The RC13 HTML embeds only the historical shell CSS. Reuse the current
  // role fixture's real stylesheet stack, including the fixed Client dock,
  // instead of testing a browser-default disclosure against legacy styling.
  const roleFixture=await readFile(new URL('../visual/signature-route-shell.fixture.html',import.meta.url),'utf8');
  const styleUrls=[...roleFixture.matchAll(/<link rel="stylesheet" href="([^"]+)"/gu)].map(match=>match[1]);
  expect(styleUrls).toContain('/src/m26/design/role-surfaces.css');
  expect(styleUrls).toContain('/src/m26/ui/client-bottom-nav.css');
  for(const url of styleUrls)await page.addStyleTag({url});
  await page.evaluate(()=>document.fonts.ready);

  await page.addScriptTag({
    type:'module',
    url:'/src/m26/data-experience/progress-decision-ui.js',
  });

  const decision=page.locator('[data-progress-decision-layer="true"]');
  const detail=page.locator('details.m26-client-progress-detail').first();

  await expect(decision,'Decision evidence must render exactly once').toHaveCount(1);
  await expect(decision,'Decision evidence must be visible without opening detail').toBeVisible();
  await expect(decision).toContainText('¿Estoy progresando?');
  await expect(detail,'Longitudinal detail disclosure must remain available').toBeVisible();
  await expect(detail,'Longitudinal detail must remain collapsed by default').not.toHaveAttribute('open','');
  await expect(
    page.locator('m26-progress-decision-portal'),
    'Transient portal must be removed after runtime mount',
  ).toHaveCount(0);

  const placement=await page.evaluate(()=>{
    const decisionNode=document.querySelector('[data-progress-decision-layer="true"]');
    const detailNode=document.querySelector('details.m26-client-progress-detail');
    if(!decisionNode||!detailNode){
      return {decisionPresent:Boolean(decisionNode),detailPresent:Boolean(detailNode),insideDetail:null,precedesDetail:null};
    }
    return {
      decisionPresent:true,
      detailPresent:true,
      insideDetail:detailNode.contains(decisionNode),
      precedesDetail:Boolean(decisionNode.compareDocumentPosition(detailNode)&Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });

  expect(placement).toEqual({
    decisionPresent:true,
    detailPresent:true,
    insideDetail:false,
    precedesDetail:true,
  });

  // UX05A keeps the diagnosis separate from the evolution decision, in the
  // existing complete-detail disclosure. Verify it is unique and reachable.
  await expect(decision.locator('[data-progress-baseline="iri"],[data-iri-baseline]')).toHaveCount(0);
  const baseline=page.locator('[data-iri-baseline]');
  await expect(baseline).toHaveCount(1);
  await expect(detail.locator('[data-iri-baseline]')).toHaveCount(1);
  const detailSummary=detail.locator(':scope > summary');
  const title=detailSummary.locator('strong');
  await expect(title).toHaveText('Ver detalle completo');
  await expect(detailSummary).toBeVisible();
  expect((await detailSummary.boundingBox())?.height??0).toBeGreaterThanOrEqual(44);
  // Scroll to the actual target as a person would. Check hit-testing before
  // a trusted pointer/touch action; never force a click or set details.open.
  const activate=async()=>{
    await detailSummary.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
    await expect(title).toBeInViewport({ratio:1});
    await expect.poll(()=>title.evaluate(node=>{
      const rect=node.getBoundingClientRect();
      const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
      return !!hit&&node.closest('summary').contains(hit);
    }),{message:'Disclosure title must not be covered by header, dock or overlay'}).toBe(true);
    if(testInfo.project.use.hasTouch)await title.tap();
    else await title.click();
  };
  await expect(detail).toHaveJSProperty('open',false);
  await expect(baseline).toBeHidden();
  await activate();
  await expect(detail).toHaveJSProperty('open',true);
  await expect(baseline,'Confirmed initial diagnosis must be reachable as a separate starting point').toBeVisible();
  await expect(baseline).toContainText('Diagnóstico IRI inicial');
  await expect(baseline).toContainText('Punto de partida confirmado');
  await activate();
  await expect(detail).toHaveJSProperty('open',false);
  await expect(baseline).toBeHidden();
  // Native disclosure semantics must also work independently of pointer input.
  await detailSummary.focus();
  await expect(detailSummary).toBeFocused();
  await detailSummary.press('Enter');
  await expect(detail).toHaveJSProperty('open',true);
  await expect(baseline).toBeVisible();
  await detailSummary.press('Enter');
  await expect(detail).toHaveJSProperty('open',false);
  await expect(baseline).toBeHidden();
  await expect(decision).toBeVisible();
  await expect(
    decision,
    'Client summary must not expose insufficient-data filler cards',
  ).not.toContainText('Datos insuficientes');

  await captureEvidenceScreenshot(page,{
    path:`${OUT}/${safeSlug(testInfo.project.name)}-client-progress-decision-runtime.png`,
    fullPage:true,
    animations:'disabled',
    caret:'hide',
  });
});


test('SIGNATURE longitudinal period changes preserve ready SVG chart and open accessible table',async({page})=>{
  await page.goto('/qa/rc13_visual_cases/client_progreso_tablet.html',{waitUntil:'domcontentloaded'});
  await page.evaluate(async()=>{
    const {applyEvolutionPeriodSelection}=await import('/src/m26/data-experience/longitudinal-ui.js');
    const card=document.createElement('article');
    card.id='signature-period-fixture';
    card.dataset.currentPeriod='28';
    const initial=[{date:'2026-11-10',value:4000,quality:'alta'},{date:'2026-11-30',value:5000,quality:'alta'}];
    const next=[{date:'2026-11-30',value:5000,quality:'alta'}];
    card.setAttribute('data-m26-period-series',JSON.stringify({7:{points:next,daysWithData:1,coverage:1/7,startDate:'2026-11-24',endDate:'2026-11-30'},28:{points:initial,daysWithData:2,coverage:2/28,startDate:'2026-11-03',endDate:'2026-11-30'},365:{points:[],daysWithData:0,coverage:0,startDate:'2025-12-01',endDate:'2026-11-30'}}));
    card.innerHTML='<span data-m26-visible-period-chip>28 días</span><m26-echart role="group" class="m26-echart" data-label="Pasos" data-unit="pasos" aria-label="Pasos, 28 días"></m26-echart><p data-m26-visible-period-label role="status"></p><details class="m26-data-fallback" data-m26-period-table open><summary>Ver datos del gráfico</summary><div class="m26-data-table-wrap" role="region" tabindex="0" aria-label="Pasos"><table><tbody><tr><td>2026-11-10</td></tr></tbody></table></div></details>';
    const chart=card.querySelector('m26-echart');
    chart.setAttribute('data-points',JSON.stringify(initial));
    chart.setAttribute('data-calendar-start','2026-11-03');
    chart.setAttribute('data-calendar-end','2026-11-30');
    document.body.prepend(card);
    globalThis.__signaturePeriodFixture={card,chart,select:days=>applyEvolutionPeriodSelection([card],days)};
  });
  const card=page.locator('#signature-period-fixture');
  await expect(card.locator('m26-echart')).toHaveAttribute('data-chart-state','ready');
  await page.evaluate(()=>globalThis.__signaturePeriodFixture.select(7));
  await expect(card.locator('[data-m26-visible-period-chip]')).toHaveText('7 días');
  await expect(card.locator('m26-echart')).toHaveAttribute('data-calendar-start','2026-11-24');
  await expect(card.locator('m26-echart')).toHaveAttribute('data-calendar-end','2026-11-30');
  await expect(card.locator('details')).toHaveAttribute('open','');
  await expect(card.locator('tbody')).toContainText('2026-11-30');
  await expect(card.locator('tbody')).not.toContainText('2026-11-10');
  expect(await page.evaluate(()=>globalThis.__signaturePeriodFixture.chart===globalThis.__signaturePeriodFixture.card.querySelector('m26-echart'))).toBe(true);
  await page.evaluate(()=>globalThis.__signaturePeriodFixture.select(365));
  await expect(card.locator('m26-echart')).toHaveAttribute('data-chart-state','empty');
  await expect(card.locator('.m26-empty-copy')).toHaveText('Sin días con datos en este periodo.');
  await page.evaluate(()=>globalThis.__signaturePeriodFixture.select(28));
  await expect(card.locator('m26-echart')).toHaveAttribute('data-chart-state','ready');
  await expect(card.locator('tbody')).toContainText('2026-11-10');
  await expect(card.locator('details')).toHaveAttribute('open','');
});


test('SIGNATURE Connected360 real day renderer keeps source, metrics and long labels readable',async({page},testInfo)=>{
  await page.goto('/qa/visual/signature-norte-identity.fixture.html',{waitUntil:'domcontentloaded'});
  await page.addStyleTag({url:'/src/m26/design/role-surfaces.css'});
  await page.evaluate(async()=>{
    const {renderProductionWorkoutDays}=await import('/src/m26/wearables/controller.js');
    const main=document.querySelector('main');
    const heading=document.createElement('h1');heading.textContent='Tu actividad por días';
    const rows=[
      {source:'iberfit',label:'Entrenamiento de fuerza y control del tronco',dayKey:'2026-12-03',dayLabel:'jueves, 3 de diciembre',dayDetail:'Finalizado 18:00'},
      {source:'imported',provider:'apple_health',label:'Carrera',dayKey:'2026-12-03',dayLabel:'jueves, 3 de diciembre',dayDetail:'09:00 · Duración activa 32 min · Duración total 45 min · 5 km · Ritmo activo estimado 6:24 min/km',authorizationState:'retained'},
      {source:'imported',label:'Natación',dayKey:'2026-12-02',dayLabel:'miércoles, 2 de diciembre',dayDetail:'08:00 · 30 min · 1000 m · Ritmo total estimado 3:00 min/100 m'},
    ];
    main.replaceChildren(heading,...renderProductionWorkoutDays(document,rows));
  });
  await expect(page.locator('[data-prod-connected360-day]')).toHaveCount(2);
  await expect(page.locator('.m26-activity-entry')).toHaveCount(3);
  await expect(page.locator('time[datetime="2026-12-03"]')).toBeVisible();
  await expect(page.locator('[data-activity-origin="confirmed"]')).toContainText('Entrenamiento IBERFIT confirmado');
  await expect(page.locator('.m26-activity-entry-retained')).toBeVisible();
  await expect(page.locator('[data-activity-origin="imported"]').last()).toContainText('min/100 m');
  await expect(page.locator('.m26-activity-metrics')).toHaveCount(2);
  await expect(page.locator('.m26-activity-entry-heading')).toHaveCount(3);
  await expect(page.locator('[data-activity-clock="observed"] .m26-activity-entry-detail')).toHaveText(['09:00','08:00']);
  await expect(page.locator('[data-activity-origin="confirmed"] .m26-activity-entry-detail')).toHaveText('Finalizado 18:00');
  await expect(page.locator('.m26-activity-metrics').first().locator('dt')).toHaveText(['Distancia','Ritmo activo estimado','Duración activa','Duración total']);
  await expect(page.locator('.m26-activity-metrics').last().locator('dt')).toHaveText(['Distancia','Ritmo total estimado','Duración total']);
  await expect(page.locator('.m26-activity-metrics').first().locator('dd')).toHaveText(['5 km','6:24 min/km','32 min','45 min']);
  await expect(page.locator('.m26-activity-metrics').last().locator('dd')).toHaveText(['1000 m','3:00 min/100 m','30 min']);
  const layout=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,clipped:[...document.querySelectorAll('.m26-activity-entry,.m26-activity-metrics dd')].some(el=>el.scrollWidth>el.clientWidth+1)}));
  expect(layout.overflow).toBeLessThanOrEqual(1);
  expect(layout.clipped).toBe(false);
  await captureEvidenceScreenshot(page,{path:OUT+'/'+safeSlug(testInfo.project.name)+'-signature-connected360-chronology.png',fullPage:true,animations:'disabled',caret:'hide'});
  await page.emulateMedia({forcedColors:'active'});
  await expect(page.locator('.m26-activity-entry-source').first()).toBeVisible();
});

test('SIGNATURE library muscle atlas is lazy, keyboard-operable and respects role metadata',async({page},testInfo)=>{
  await page.goto('/qa/visual/signature-norte-identity.fixture.html',{waitUntil:'domcontentloaded'});
  await page.addStyleTag({url:'/src/m26/design/role-surfaces.css'});
  await page.evaluate(async()=>{
    const {renderLibraryExerciseCard}=await import('/src/m26/library/exercise-media-ui.js');
    const item={id:'qa-anatomy',name_es:'Sentadilla',primary_muscles:['cuádriceps'],secondary_muscles:['glúteos'],instructions_es:['Controla el movimiento.']};
    document.querySelector('main').innerHTML=renderLibraryExerciseCard(item,null,{role:'coach'});
  });
  await expect(page.locator('.m26-anatomy-svg')).toHaveCount(0);
  await page.locator('.m26-library-details>summary').click();
  const summary=page.locator('.m26-anatomy-disclosure>summary');
  await summary.focus();
  await summary.press('Enter');
  await expect(page.locator('[data-anatomy-region="quad"]')).toHaveAttribute('data-anatomy-state','primary');
  const legend=page.locator('.m26-anatomy-legend');
  await expect(legend).toHaveText('Principal');
  await page.locator('[data-anatomy-view="back"]').click();
  await expect(legend).toHaveText('Secundario');
  await expect(page.locator('[data-anatomy-view="back"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('[data-anatomy-region="glute"]')).toHaveAttribute('data-anatomy-state','secondary');
  await expect(page.locator('[data-anatomy-view="front"]')).toHaveAttribute('aria-pressed','false');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await captureEvidenceScreenshot(page,{path:OUT+'/'+safeSlug(testInfo.project.name)+'-signature-library-anatomy.png',fullPage:true,animations:'disabled',caret:'hide'});
  await page.emulateMedia({forcedColors:'active'});
  await expect(page.locator('.m26-anatomy-legend')).toBeVisible();
  await page.evaluate(async()=>{
    const {renderLibraryExerciseCard}=await import('/src/m26/library/exercise-media-ui.js');
    const item={id:'qa-anatomy',name_es:'Sentadilla',primary_muscles:['cuádriceps'],secondary_muscles:['glúteos']};
    document.querySelector('main').innerHTML=renderLibraryExerciseCard(item,null,{role:'client'});
  });
  await page.locator('.m26-library-details>summary').click();
  await page.locator('.m26-anatomy-disclosure>summary').click();
  await expect(legend).toHaveText('Principal');
  await page.locator('[data-anatomy-view="back"]').click();
  await expect(legend).toHaveText('No hay grupos musculares destacados en esta vista.');
  await expect(page.locator('[data-anatomy-state="secondary"]')).toHaveCount(0);
  await expect(page.locator('[data-anatomy-region="glute"]')).toHaveAttribute('data-anatomy-state','neutral');
});

test('SIGNATURE actual evolution reading and trust stay synchronized across period changes',async({page},testInfo)=>{
  await page.goto('/qa/visual/signature-norte-identity.fixture.html',{waitUntil:'domcontentloaded'});
  await page.addStyleTag({url:'/src/m26/design/role-surfaces.css'});
  await page.evaluate(async()=>{
    const {buildLongitudinalAggregation}=await import('/src/m26/intelligence/longitudinal-aggregation.js');
    const {renderLongitudinalDataExperience}=await import('/src/m26/data-experience/longitudinal-ui.js');
    const now=new Date('2026-12-03T12:00:00Z');
    const rows=[['2026-12-02',8000],['2026-11-20',4000],['2026-09-01',0]].map(([date,steps])=>({clientId:'qa-period',provider:'health_connect',date,steps,quality:'alta',sourceUpdatedAt:date+'T10:00:00Z'}));
    const state={collections:{wearableDailySummaries:rows,appointments:[],sessionExecutions:[],checkins:[],iriAssessments:[]}};
    const aggregate=buildLongitudinalAggregation(state,'qa-period',{now});
    document.querySelector('main').innerHTML=renderLongitudinalDataExperience(aggregate,{role:'client'});
  });
  const card=page.locator('[data-metric="steps"]');
  const period=page.locator('[data-m26-evolution-period]');
  await period.selectOption('7');
  await expect(card.locator('[data-period-reading="daysWithData"]')).toHaveText('1 / 7');
  const story=page.locator('[data-m26-evolution-story]');
  await expect(story.locator('.m26-evolution-story-window')).toHaveText('7 días');
  await expect(card.locator('[data-period-reading="coverage"]')).toHaveText('14 %');
  const coverage=card.locator('[data-period-coverage]');
  expect(await coverage.evaluate(el=>el.value)).toBeCloseTo(1/7);
  await expect(card.locator('.m26-period-coverage-note')).toHaveText('Cobertura de registros, no adherencia al entrenamiento.');
  await expect(card.locator('[data-period-reading="average"]')).toContainText('8');
  await period.selectOption('365');
  await expect(card.locator('[data-period-reading="daysWithData"]')).toHaveText('3 / 365');
  expect(await coverage.evaluate(el=>el.value)).toBeCloseTo(3/365,6);
  await expect(coverage).toBeVisible();
  await expect(story.locator('.m26-evolution-story-window')).toHaveText('365 días');
  await expect(story).toContainText('No hay un resumen de entrenamiento disponible para este periodo.');
  await expect(card.locator('[data-m26-visible-period-chip]')).toHaveText('365 días');
  await expect(card.locator('[data-m26-period-trust]')).toContainText('1 %');
  await expect(card.locator('m26-echart')).toHaveAttribute('data-calendar-end','2026-12-03');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await captureEvidenceScreenshot(page,{path:OUT+'/'+safeSlug(testInfo.project.name)+'-signature-period-reading.png',fullPage:true,animations:'disabled',caret:'hide'});
});
