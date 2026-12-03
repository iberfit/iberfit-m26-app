import {mkdir,writeFile} from 'node:fs/promises';
import {test,expect} from '@playwright/test';

const OUT='recovery/daily-use-visual/coach-today';

async function settle(page){
  await page.evaluate(async()=>{
    await document.fonts?.ready;
    document.documentElement.setAttribute('data-coach-today-visual','true');
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForTimeout(120);
}

test.beforeAll(async()=>{await mkdir(OUT,{recursive:true});});

test('Coach Hoy visual evidence keeps operational content ahead of optional shortcuts',async({page},testInfo)=>{
  await page.goto('/qa/coach-today/fixture.html',{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>globalThis.__IBERFIT_COACH_TODAY_VISUAL__?.mounted===true)).toBe(true);
  await settle(page);

  const shell=page.locator('.m26-shell[data-m26-role="coach"]');
  const shortcuts=page.locator('[data-m26-workspace-shortcuts="coach"]');
  const route=page.locator('.m26-hoy-route.m26-coach-home-v1');
  const nextAction=page.locator('.m26-coach-home-command');
  const launch=page.locator('[data-coach-launch-self]');
  const launcher=page.locator('[data-coach-command-open]');
  const qaRoot=page.locator('#qa-root');
  const coachWorkspaceHero=page.locator('[data-m26-workspace-role="coach"] .m26-workspace-hero');

  await expect(shell).toBeVisible();
  await expect(shortcuts).toBeVisible();
  await expect(shortcuts).not.toHaveAttribute('open','');
  await expect(shortcuts.locator('.m26-workspace-action')).toHaveCount(4);
  await expect(route).toBeVisible();
  await expect(nextAction).toBeVisible();
  await expect(launch).toBeVisible();
  await expect(launch).toHaveAttribute('data-coach-launch-density','compact');
  await expect(launch).not.toHaveAttribute('open','');
  await expect(coachWorkspaceHero).toHaveCount(0);

  const viewport=testInfo.project.use.viewport||{width:1440,height:1000};
  const expectedLayout=Number(viewport.width)<=640?'compact-touch':Number(viewport.width)<=1179?'medium-touch':'expanded-pointer';
  await expect(qaRoot).toHaveAttribute('data-m26-layout',expectedLayout);
  // Command search is now an available action on compact Coach surfaces.
  // Validate a real touch target while preserving operational-first hierarchy.
  await expect(launcher).toBeVisible();
  if(expectedLayout==='compact-touch'){
    const button=await launcher.evaluate(node=>{
      const r=node.getBoundingClientRect();
      const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return {width:r.width,height:r.height,hittable:hit===node||node.contains(hit)};
    });
    expect(button.width).toBeGreaterThanOrEqual(44);
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.hittable).toBe(true);
  }

  const metrics=await page.evaluate(()=>{
    const box=(selector)=>document.querySelector(selector)?.getBoundingClientRect()||null;
    const shortcut=box('[data-m26-workspace-shortcuts="coach"]');
    const route=box('.m26-hoy-route.m26-coach-home-v1');
    const launch=box('[data-coach-launch-self]');
    const next=box('.m26-coach-home-command');
    return {
      topbarHeight:box('.m26-topbar')?.height??null,
      shortcutHeight:shortcut?.height??null,
      shortcutTop:shortcut?.top??null,
      routeTop:route?.top??null,
      launchTop:launch?.top??null,
      nextActionTop:next?.top??null,
      viewport:{width:innerWidth,height:innerHeight},
      adaptiveLayout:document.querySelector('#qa-root')?.dataset?.m26Layout||null,
    };
  });

  if(expectedLayout==='compact-touch')expect(metrics.topbarHeight,'Compact toolbar must leave room for operational content').toBeLessThanOrEqual(176);
  expect(metrics.shortcutHeight).not.toBeNull();
  expect(metrics.shortcutHeight).toBeLessThan(100);
  expect(metrics.routeTop).not.toBeNull();
  expect(metrics.nextActionTop).not.toBeNull();
  expect(metrics.launchTop).not.toBeNull();
  expect(metrics.shortcutTop).not.toBeNull();
  expect(metrics.nextActionTop).toBeLessThan(metrics.launchTop);
  expect(metrics.launchTop).toBeLessThan(metrics.shortcutTop);

  await shortcuts.locator('summary').click();
  await expect(shortcuts).toHaveAttribute('open','');
  for(const area of ['clientes','agenda','planificacion','mensajes']){
    await expect(shortcuts.locator(`[data-m26-area="${area}"]`)).toHaveCount(1);
  }
  await shortcuts.locator('summary').click();
  await expect(shortcuts).not.toHaveAttribute('open','');

  // Opening the bottom shortcut disclosure can leave the page scrolled near the end.
  // Reset before the full-page capture so sticky chrome is represented at its real top position.
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.waitForTimeout(60);

  const file=`coach-hoy-${testInfo.project.name}.png`;
  await page.screenshot({
    path:`${OUT}/${file}`,
    fullPage:true,
    animations:'disabled',
    caret:'hide',
  });

  await writeFile(
    `${OUT}/coach-hoy-${testInfo.project.name}.json`,
    `${JSON.stringify({
      schema:'iberfit.coach-today-visual.v1',
      project:testInfo.project.name,
      syntheticQa:true,
      currentSource:true,
      authBypassed:false,
      productionAuthModified:false,
      shortcutActionsPreserved:4,
      shortcutsClosedByDefault:true,
      metrics,
      file,
    },null,2)}\n`,
    'utf8',
  );
});
