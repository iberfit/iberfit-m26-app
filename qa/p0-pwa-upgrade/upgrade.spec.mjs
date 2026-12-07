import {test,expect} from '@playwright/test';

const SESSION_KEY='iberfit:m26:session:v1';
const DRAFT_KEY='iberfit:m26:draft:p0-browser-upgrade';
const CURRENT_CACHE='iberfit-m26-p0-browser-n-shell';
const PREVIOUS_CACHE='iberfit-m26-p0-browser-n1-shell';
const SHELL_PATH='/src/m26/shell/shell-controller.js';

async function state(request){
  const response=await request.get('/__p0/state');
  expect(response.ok()).toBeTruthy();
  return response.json();
}
async function setRelease(request,value,{optionalFail=false}={}){
  const response=await request.get(`/__p0/release?value=${encodeURIComponent(value)}&optionalFail=${optionalFail?'1':'0'}`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}
async function waitForController(page){
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker?.controller),null,{timeout:15_000});
}
async function activeWorkerUrl(page){
  return page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    return registration.active?.scriptURL||null;
  });
}
async function warmActiveRelease(page){
  await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    registration.active?.postMessage({type:'WARM_RELEASE'});
  });
}
async function cachedText(page,cacheName,path){
  return page.evaluate(async({cacheName,path})=>{
    const cache=await caches.open(cacheName);
    return (await cache.match(path))?.text()||'';
  },{cacheName,path});
}

test.beforeEach(async({context,request})=>{
  await setRelease(request,'n1');
  await context.addInitScript(()=>{
    try{
      const key='p0:pwa-navigation-count';
      const current=Number(globalThis.sessionStorage?.getItem?.(key)||0);
      globalThis.sessionStorage?.setItem?.(key,String(current+1));
    }catch{}
  });
});

test.afterEach(async({page})=>{
  await page.evaluate(async()=>{
    const registrations=await navigator.serviceWorker?.getRegistrations?.()||[];
    await Promise.all(registrations.map((registration)=>registration.unregister()));
    const keys=await caches.keys();
    await Promise.all(keys.filter((key)=>key.startsWith('iberfit-m26-')).map((key)=>caches.delete(key)));
  }).catch(()=>{});
});

test('installed PWA upgrades N-1 to N without freezing, cross-release JS, reload loops, or local-data loss',async({page,request})=>{
  const errors=[];
  page.on('pageerror',(error)=>errors.push(`pageerror:${error.message}`));
  page.on('console',(message)=>{
    if(message.type()==='error')errors.push(`console:${message.text()}`);
  });

  const initial=await page.goto('/m26/index.html',{waitUntil:'domcontentloaded'});
  expect(initial?.ok()).toBeTruthy();
  await expect(page.locator('.m26-auth-page')).toHaveAttribute('data-auth-state','unavailable');
  await page.waitForFunction(()=>globalThis.__IBERFIT_P0_BROWSER_RELEASE__==='n1');
  await page.evaluate(()=>navigator.serviceWorker.ready);
  if(!await page.evaluate(()=>Boolean(navigator.serviceWorker.controller))){
    await page.reload({waitUntil:'domcontentloaded'});
  }
  await waitForController(page);
  expect(await activeWorkerUrl(page)).toContain('/m26/iberfit-sw.js');

  // Model an actually installed/ready N-1 PWA: its full release is warmed before N exists.
  await warmActiveRelease(page);
  await expect.poll(()=>cachedText(page,PREVIOUS_CACHE,SHELL_PATH),{
    timeout:15_000,
    intervals:[100,250,500,1000],
  }).toContain("__IBERFIT_P0_SHELL_RELEASE__='n1'");
  const initialShell=await page.evaluate(async(shellPath)=>(await fetch(shellPath)).text(),SHELL_PATH);
  expect(initialShell).toContain("__IBERFIT_P0_SHELL_RELEASE__='n1'");
  expect(initialShell).not.toContain("__IBERFIT_P0_SHELL_RELEASE__='n';");

  const saved=await page.evaluate(async({sessionKey,draftKey})=>{
    const {createSessionVault}=await import('/src/m26/app/session-vault.js');
    const vault=createSessionVault();
    const expiresAt=Math.floor(Date.now()/1000)+3600;
    const session={
      token:'p0-browser-token',
      refreshToken:'p0-browser-refresh',
      expiresAt,
      user:{id:'p0-browser-user',email:'p0-browser@example.test'},
    };
    vault.save(session);
    localStorage.setItem(draftKey,JSON.stringify({schema:'iberfit.p0.browser-draft.v1',revision:7,sets:[1,2,3]}));
    return {
      session:vault.load(),
      rawSession:localStorage.getItem(sessionKey),
      draft:localStorage.getItem(draftKey),
    };
  },{sessionKey:SESSION_KEY,draftKey:DRAFT_KEY});
  expect(saved.session?.user?.id).toBe('p0-browser-user');
  expect(saved.rawSession).toContain('p0-browser-token');
  expect(saved.draft).toContain('"revision":7');

  // An earlier pre-auth-only navigation must not leave a stale one-shot
  // update guard that blocks the next service-worker version.
  expect(await page.evaluate(()=>sessionStorage.getItem('m26:bootstrap-update-reload-v1'))).toBeNull();
  // A second live window models another independent workout or draft.
  const other=await page.context().newPage();
  await other.goto('/m26/index.html',{waitUntil:'domcontentloaded'});
  await other.waitForFunction(()=>globalThis.__IBERFIT_P0_BROWSER_RELEASE__==='n1');
  await waitForController(other);
  await setRelease(request,'n',{optionalFail:true});
  await page.evaluate(()=>sessionStorage.setItem('p0:pwa-navigation-count','0'));

  const coldStart=Date.now();
  await page.reload({waitUntil:'domcontentloaded'});

  // The pinned N-1 shell must remain immediately usable while N installs.
  await expect(page.locator('.m26-auth-page')).toHaveAttribute('data-auth-state','unavailable',{timeout:3_000});

  // N installs automatically but cannot take over either live N-1 document.
  await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration('/'))?.waiting),null,{timeout:20_000});
  await page.waitForFunction(()=>globalThis.__IBERFIT_M26_PWA_WAITING__===true);
  expect(await page.evaluate(()=>globalThis.__IBERFIT_P0_BROWSER_RELEASE__)).toBe('n1');
  expect(await other.evaluate(()=>globalThis.__IBERFIT_P0_BROWSER_RELEASE__)).toBe('n1');
  expect(await page.evaluate(()=>Number(sessionStorage.getItem('p0:pwa-navigation-count')))).toBe(1);
  // A legacy window may still send SKIP_WAITING; N must ignore it.
  await other.evaluate(async()=>{(await navigator.serviceWorker.getRegistration('/')).waiting?.postMessage({type:'SKIP_WAITING'});});
  await page.goto('about:blank');
  expect(await other.evaluate(()=>globalThis.__IBERFIT_P0_BROWSER_RELEASE__)).toBe('n1');
  expect(await other.evaluate(async()=>Boolean((await navigator.serviceWorker.getRegistration('/'))?.waiting))).toBe(true);
  await other.close();
  // The last N-1 controlled client is gone. Wait for natural activation before
  // reopening; otherwise reopening early could pin the previous shell again.
  await expect.poll(async()=>{
    for(const worker of page.context().serviceWorkers()){
      try{
        if(await worker.evaluate(()=>typeof VERSION!=='undefined'&&VERSION==='m26-p0-browser-n'&&self.registration.active?.state==='activated'&&!self.registration.waiting))return true;
      }catch{}
    }
    return false;
  },{timeout:20_000}).toBe(true);
  await page.goto('/m26/index.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>globalThis.__IBERFIT_P0_BROWSER_RELEASE__==='n',null,{timeout:20_000});
  await waitForController(page);
  await expect(page.locator('.m26-auth-page')).toHaveAttribute('data-auth-state','unavailable');
  expect(await page.evaluate(()=>sessionStorage.getItem('m26:bootstrap-update-reload-v1'))).toBeNull();

  const afterUpgrade=await page.evaluate(async({sessionKey,draftKey,currentCache,previousCache,shellPath})=>{
    const {createSessionVault}=await import('/src/m26/app/session-vault.js');
    const vault=createSessionVault();
    const keys=await caches.keys();
    const current=await caches.open(currentCache);
    const previous=await caches.open(previousCache);
    const currentApp=await (await current.match('/m26/app.js'))?.text();
    const previousApp=await (await previous.match('/m26/app.js'))?.text();
    const previousShell=await (await previous.match(shellPath))?.text();
    const controlledApp=await (await fetch('/m26/app.js',{cache:'no-store'})).text();
    const controlledShell=await (await fetch(shellPath)).text();
    return {
      navigationCount:Number(sessionStorage.getItem('p0:pwa-navigation-count')||0),
      keys,
      session:vault.load(),
      rawSession:localStorage.getItem(sessionKey),
      draft:localStorage.getItem(draftKey),
      currentApp:currentApp||'',
      previousApp:previousApp||'',
      previousShell:previousShell||'',
      controlledApp,
      controlledShell,
      controller:navigator.serviceWorker.controller?.scriptURL||null,
    };
  },{
    sessionKey:SESSION_KEY,
    draftKey:DRAFT_KEY,
    currentCache:CURRENT_CACHE,
    previousCache:PREVIOUS_CACHE,
    shellPath:SHELL_PATH,
  });

  expect(Date.now()-coldStart).toBeLessThan(45_000);
  expect(afterUpgrade.navigationCount).toBeGreaterThanOrEqual(1);
  expect(afterUpgrade.navigationCount).toBeLessThanOrEqual(2);
  expect(afterUpgrade.keys).toContain(CURRENT_CACHE);
  expect(afterUpgrade.keys).toContain(PREVIOUS_CACHE);
  expect(afterUpgrade.currentApp).toContain("__IBERFIT_P0_BROWSER_RELEASE__='n'");
  expect(afterUpgrade.currentApp).not.toContain("__IBERFIT_P0_BROWSER_RELEASE__='n1'");
  expect(afterUpgrade.previousApp).toContain("__IBERFIT_P0_BROWSER_RELEASE__='n1'");
  expect(afterUpgrade.controlledApp).toContain("__IBERFIT_P0_BROWSER_RELEASE__='n'");
  expect(afterUpgrade.controlledShell).toContain("__IBERFIT_P0_SHELL_RELEASE__='n'");
  expect(afterUpgrade.controlledShell).not.toContain("__IBERFIT_P0_SHELL_RELEASE__='n1'");
  expect(afterUpgrade.previousShell).toContain("__IBERFIT_P0_SHELL_RELEASE__='n1'");
  expect(afterUpgrade.session?.user?.id).toBe('p0-browser-user');
  expect(afterUpgrade.rawSession).toContain('p0-browser-token');
  expect(afterUpgrade.draft).toContain('"revision":7');
  expect(afterUpgrade.controller).toContain('/m26/iberfit-sw.js');

  // Once N is ready, WARM_RELEASE must pin the complete N graph. Optional assets may fail
  // without preventing the release-pinned shell from becoming available offline.
  await warmActiveRelease(page);
  await expect.poll(async()=>Number((await state(request)).optionalFailures),{
    timeout:15_000,
    intervals:[100,250,500,1000],
  }).toBeGreaterThan(0);
  await expect.poll(()=>cachedText(page,CURRENT_CACHE,SHELL_PATH),{
    timeout:15_000,
    intervals:[100,250,500,1000],
  }).toContain("__IBERFIT_P0_SHELL_RELEASE__='n'");

  const warmEvidence=await page.evaluate(async({currentCache,shellPath})=>{
    const cache=await caches.open(currentCache);
    const requests=(await cache.keys()).map((request)=>new URL(request.url).pathname);
    const shell=await (await cache.match(shellPath))?.text();
    return {requests,shell:shell||''};
  },{currentCache:CURRENT_CACHE,shellPath:SHELL_PATH});
  expect(warmEvidence.requests.length).toBeGreaterThan(9);
  expect(warmEvidence.requests).toContain(SHELL_PATH);
  expect(warmEvidence.requests).not.toContain('/m26/iri-report.html');
  expect(warmEvidence.shell).toContain("__IBERFIT_P0_SHELL_RELEASE__='n'");
  expect(warmEvidence.shell).not.toContain("__IBERFIT_P0_SHELL_RELEASE__='n1'");

  const serverEvidence=await state(request);
  expect(serverEvidence.release).toBe('n');
  expect(serverEvidence.optionalFail).toBe(true);
  expect(serverEvidence.optionalFailures).toBeGreaterThan(0);

  expect(errors).toEqual([]);
});