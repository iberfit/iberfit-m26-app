// Browser acceptance using synthetic sessions and deterministic monotonic time.
// No authentication token, real account, backend command or production write.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=resolve(new URL('..',import.meta.url).pathname),output=resolve(process.env.IBERFIT_QA_OUTPUT||'../visual-evidence-time-planning');
await mkdir(output,{recursive:true});
const index=await readFile(resolve(root,'public/m26/index.html'),'utf8');
const styles=[...index.matchAll(/data-href="(\/src\/m26\/[^"]+\.css)"/g)].map(m=>'<link rel="stylesheet" href="'+m[1]+'">').join('');
const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}</head><body><div class="m26-shell" data-m26-role="coach"><div class="m26-workspace"><main id="root" class="m26-main"></main></div></div><script type="module">
import {createSessionDraft,addCatalogExercise,addTrainingGroup,acceptSessionPreview} from '/src/m26/workflows/session-builder.js';
import {createExerciseCatalog} from '/src/m26/exercises/catalog.js';
import {renderSessionBuilder} from '/src/m26/workflows/session-ui.js';
const root=document.querySelector('#root'),catalog=createExerciseCatalog([{id:'a',name_es:'Sentadilla',measurementProfile:'strength'},{id:'b',name_es:'Remo con mancuerna',measurementProfile:'strength'},{id:'run',name_es:'Carrera',measurementProfile:'endurance'}]);
const draft=createSessionDraft({clientId:'fixture',durationMinutes:30});
addCatalogExercise(draft,'run',catalog,{sets:1,plannedDurationMinutes:15});addCatalogExercise(draft,'a',catalog,{sets:4,restSeconds:60});addTrainingGroup(draft,'biserie',['a','b']);draft.blocks.at(-1).rounds=4;
acceptSessionPreview(draft,catalog);
window.fixture={draft,before:JSON.stringify(draft)};
root.innerHTML=renderSessionBuilder({draft,catalog,role:'coach'});
document.body.dataset.ready='true';
</script></body></html>`;
const mime={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(pathname==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
  const file=resolve(root,pathname.startsWith('/m26/')?'./public'+pathname:'.'+pathname);
  if(!file.startsWith(root+sep)||(await stat(file)).isDirectory())throw Error('not found');
  res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch{res.statusCode=404;res.end('not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 for(const [width,height] of [[320,780],[390,844],[768,1024],[1440,960],[3840,2160]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:width===320?'reduce':'no-preference'});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.locator('body[data-ready=true]').waitFor();
  const panel=page.locator('[data-interval-plan-preview]'),budget=page.locator('[data-session-time-budget]');
  await budget.waitFor({state:'visible'});await panel.locator('summary').first().focus();await page.keyboard.press('Enter');
  await panel.locator('[data-interval-plan-field=block]').selectOption('2');
  await panel.locator('[data-interval-plan-field=mode]').selectOption('tabata');
  assert.equal(await panel.locator('[data-interval-plan-window]').count(),8);
  await panel.locator('[data-interval-plan-mode=tabata] details summary').click();
  await panel.locator('[data-interval-plan-window="8"]').waitFor({state:'visible'});
  await page.screenshot({path:resolve(output,'plan-'+width+'.png'),fullPage:true});
  await panel.locator('[data-interval-plan-field=mode]').selectOption('custom');
  await panel.locator('[data-interval-plan-field=work]').fill('5');
  await panel.locator('[data-interval-plan-field=rest]').fill('0');
  assert.match(await panel.locator('[data-interval-plan-result]').innerText(),/0:40/);
  await panel.locator('[data-interval-plan-field=work]').fill('1');
  await panel.locator('[data-interval-plan-invalid=invalid-timing]').waitFor();
  assert.equal(await page.evaluate(()=>JSON.stringify(window.fixture.draft)===window.fixture.before),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.deepEqual(errors,[]);
  await page.close();console.log('TIME_PLANNING_BROWSER_PASS',width);
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
