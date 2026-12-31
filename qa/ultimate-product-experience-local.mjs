// Local component-level browser acceptance; no accounts, hosted services or writes.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=resolve(new URL('..',import.meta.url).pathname);
const output=resolve(process.env.IBERFIT_QA_OUTPUT||'../visual-evidence');
await mkdir(output,{recursive:true});
const index=await readFile(resolve(root,'public/m26/index.html'),'utf8');
const links=[...index.matchAll(/data-href="(\/src\/m26\/[^"]+\.css)"/g)].map(x=>'<link rel="stylesheet" href="'+x[1]+'">').join('');
const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links+'</head><body><section class="m26-shell" data-m26-role="client" data-m26-motion="expressive"><div class="m26-workspace"><main class="m26-main"><div class="m26-client-home-stitch-v23" id="week"></div><div class="m26-panel"><details open><summary>Mapa muscular</summary><m26-exercise-anatomy data-anatomy-regions=\'{"primary":["chest","biceps"],"secondary":[]}\'></m26-exercise-anatomy></details></div><div class="m26-session-live-quick-actions"><m26-session-display-mode hidden></m26-session-display-mode></div><section id="evolution"></section><section id="live-overview"></section><section id="journal"></section><section id="planner"></section></main></div></section><script type="module">import {renderClientWeekRail} from "/src/m26/modules/route-render.js";import {renderLiveExecutionOverview} from "/src/m26/workflows/session-ui.js";import {renderLongitudinalDataExperience} from "/src/m26/data-experience/longitudinal-ui.js";import {renderActivityJournalPage} from "/src/m26/wearables/controller.js";import {connected360RecentTrainingRows} from "/src/m26/wearables/v46-production-summary.js";document.querySelector("#week").innerHTML=renderClientWeekRail([{date:"2026-12-31",statusRaw:"confirmed"}],new Date("2026-12-30T18:00:00Z"),{language:"es",locale:"es-CL"});const metric={label:"Pasos",unit:"pasos",points:[{date:"2026-12-25",value:500,quality:"confirmed"},{date:"2026-12-30",value:0,quality:"confirmed"}],daysWithData:2,startDate:"2026-12-24",endDate:"2026-12-30",comparable:true};const win={metrics:{steps:metric}};document.querySelector("#evolution").innerHTML=renderLongitudinalDataExperience({windows:{d7:win,d28:win,d90:win,d365:win}});document.querySelector("#live-overview").innerHTML=renderLiveExecutionOverview({queue:[{exerciseId:"press",blockId:"a",sets:2},{exerciseId:"remo",blockId:"b",sets:1}],index:0,results:{"press:1":{reps:10}},skippedSets:{"press:2":{reason:"fixture"}}},new Map([["press",{name_es:"Press"}],["remo",{name_es:"Remo"}]]));const rows=connected360RecentTrainingRows([{title:"Fuerza",completedAt:"2026-12-30T12:00:00Z"},{title:"Movilidad",completedAt:"2026-12-29T12:00:00Z"}],{now:new Date("2026-12-30T18:00:00Z")});document.querySelector("#journal").append(renderActivityJournalPage(document,rows));const {buildPeriodizationSnapshot,renderPeriodizationBoard}=await import("/src/m26/planning/periodization-workbench.js");const {createM26MotionController}=await import("/src/m26/motion/motion-controller.js");const snap=buildPeriodizationSnapshot({collections:{appointments:[],sessionExecutions:[]}},"fixture",{cycle:{id:"c",clientId:"fixture",name:"Ciclo de prueba",startDate:"2026-01-01",endDate:"2026-12-31",weeklyFrequency:3},now:new Date("2026-07-05T15:00:00Z")});document.querySelector("#planner").innerHTML=renderPeriodizationBoard(snap,{role:"client"});createM26MotionController({root:document.querySelector(".m26-shell")}).mount();document.body.dataset.ready="true";</script></body></html>';
const mime={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{
   const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
   if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
   const file=resolve(root,path.startsWith('/m26/')?'./public'+path:'.'+path);
   if(!file.startsWith(root+sep)||(await stat(file)).isDirectory())throw Error('not found');
   res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');
   res.end(await readFile(file));
 }catch{res.statusCode=404;res.end('not found');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/';
let browser;
try{browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 for(const [width,height] of [[320,780],[390,844],[768,1024],[1440,960]]){
  const page=await browser.newPage({viewport:{width,height}});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(url);await page.locator('body[data-ready=true]').waitFor();
  const day=page.locator('[data-week-day-select="2026-12-31"]');
  await day.scrollIntoViewIfNeeded();
  assert.ok((await day.boundingBox()).height>=44);
  assert.ok((await day.boundingBox()).width>=44);
  await day.click();assert.equal(await day.getAttribute('aria-pressed'),'true');
  assert.match(await page.locator('[data-week-day-readout]').textContent(),/Cita confirmada próxima/);
  assert.equal(await page.locator('[data-week-day-select][aria-pressed=true]').count(),1);
  await day.focus();await page.keyboard.press('Space');assert.equal(await day.getAttribute('aria-pressed'),'true');
  const region=page.locator('[data-anatomy-select-region=chest]');
  await region.click();
  assert.equal(await region.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-anatomy-region=chest]').getAttribute('data-anatomy-focus'),'selected');
  assert.equal(await page.locator('[data-anatomy-region=biceps]').getAttribute('data-anatomy-focus'),'other');
  await page.locator('[data-anatomy-view=back]').click();
  assert.equal(await page.locator('[data-anatomy-select-region]').count(),0);
  assert.equal(await page.locator('[data-anatomy-view=back]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-anatomy-view=front]').click();
  const slider=page.locator('[data-m26-observation-slider]');
  await slider.focus();await page.keyboard.press('ArrowLeft');
  assert.match(await page.locator('[data-m26-observation-value]').textContent(),/500/);
  assert.match(await slider.getAttribute('aria-valuetext'),/2026-12-25/);
  const overview=page.locator('[data-session-live-overview]');
  await overview.locator('summary').click();assert.equal(await overview.getAttribute('open'),'');
  assert.equal(await overview.locator('[aria-current=step]').count(),1);
  await page.locator('.m26-activity-page-timeline summary').click();
  const activityDay=page.locator('[data-activity-page-day="2026-12-29"]');
  await activityDay.click();assert.equal(await activityDay.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('select[aria-label="Fecha en esta página"]').inputValue(),'2026-12-29');
  const explorer=page.locator('m28-periodization-explorer');
  await explorer.locator('[data-m28-week-select]').first().scrollIntoViewIfNeeded();
  const week=explorer.locator('[data-m28-week-select]').first();
  assert.ok((await week.boundingBox()).width>=44);
  await week.focus();await page.keyboard.press('Space');
  assert.equal(await week.getAttribute('aria-pressed'),'true');
  assert.equal(await explorer.locator('[data-m28-week-select][aria-pressed=true]').count(),1);
  await explorer.locator('[data-m28-week-move=next]').click();
  assert.match(await explorer.locator('[data-m28-week-reading]').textContent(),/Sin comenzar/);
  await explorer.locator('[data-m28-week-move=focus]').click();
  assert.match(await explorer.locator('[data-m28-week-reading]').textContent(),/Semana actual/);
  await page.emulateMedia({reducedMotion:'reduce'});
  await region.click();
  assert.equal(await page.locator('[data-anatomy-select-region=chest]').getAttribute('aria-pressed'),'true');
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  assert.ok(await day.isVisible());assert.ok(await region.isVisible());
  assert.equal(errors.length,0,errors.join('\n'));
  await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'});
  await page.screenshot({path:resolve(output,'component-'+width+'.png'),fullPage:true});
  console.log('PASS component viewport',width,height,'touch keyboard selection forced colors reduced motion');
  await page.close();
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
