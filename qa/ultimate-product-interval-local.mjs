// Browser acceptance using synthetic sessions and deterministic monotonic time.
// No authentication token, real account, backend command or production write.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=resolve(new URL('..',import.meta.url).pathname),output=resolve(process.env.IBERFIT_QA_OUTPUT||'../visual-evidence-interval');
await mkdir(output,{recursive:true});
const index=await readFile(resolve(root,'public/m26/index.html'),'utf8');
const styles=[...index.matchAll(/data-href="(\/src\/m26\/[^"]+\.css)"/g)].map(m=>'<link rel="stylesheet" href="'+m[1]+'">').join('');
const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}</head><body><div class="m26-shell"><div class="m26-workspace"><main id="root" class="m26-main"></main></div></div><script type="module">
import {createExecution,startExecution} from '/src/m26/workflows/session-execution.js';
import {createSessionController} from '/src/m26/workflows/session-controller.js';
import {renderGuidedExecution} from '/src/m26/workflows/session-ui.js';
import {createActionState} from '/src/m26/ui/action-state.js';
const root=document.querySelector('#root'),exercise={id:'squat',name_es:'Sentadilla',pattern:'squat',cues:[]};
const catalog={get:id=>id===exercise.id?exercise:null,has:id=>id===exercise.id,search:()=>[exercise]};
const role=new URL(location.href).searchParams.get('role')||'coach';
document.querySelector('.m26-shell').setAttribute('data-m26-role',role);
const session={id:'session',clientId:'client',title:'Fuerza',status:'published',deliveryModality:'guiada_en_app',deliveryOwnership:'client_autonomous',clientVisibilityLevel:'full',blocks:[{type:'exercise',id:'b1',exerciseId:'squat',sets:3,reps:'10',restSeconds:60,targetRpe:7,targetRir:3}]};
const actor={role,userId:'fixture',clientId:'client'},execution=createExecution({session,clientId:'client',executionId:'exec'});
startExecution(execution,{actor});window.fixture={at:100,commands:0,execution,errors:[]};
const context={execution,session,catalog,actor,role,actionState:createActionState(),recoveryCoordinator:{async persist(){},async settle(){}},commandBus:{async execute(){window.fixture.commands++;throw Error('INTERVAL_MUST_BE_LOCAL');}}};
const render=()=>{root.innerHTML=renderGuidedExecution(context);};
const clockTarget={performance:{now:()=>window.fixture.at},setInterval:(fn,ms)=>setInterval(fn,ms),clearInterval:id=>clearInterval(id)};
render();const controller=createSessionController({root,getContext:()=>context,render,clockTarget,onError:e=>window.fixture.errors.push(String(e)),liveTelemetryController:{start:async()=>{},pause:async()=>{},resume:async()=>{},stop:async()=>{}}});controller.mount();
window.fixture.repaint=()=>{render();root.dispatchEvent(new CustomEvent('m26:shell-rendered'));};
window.fixture.tick=ms=>{window.fixture.at=ms;root.dispatchEvent(new CustomEvent('m26:shell-rendered'));};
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
  for(const role of ['coach','client']){
   const page=await browser.newPage({viewport:{width,height},reducedMotion:width===320?'reduce':'no-preference'});
   const errors=[];page.on('pageerror',e=>errors.push(String(e)));
   await page.goto('http://127.0.0.1:'+server.address().port+'/?role='+role);
   await page.locator('body[data-ready=true]').waitFor();
   const panel=page.locator('[data-session-interval-panel]');await panel.waitFor({state:'visible'});
   await panel.locator('summary').focus();await page.keyboard.press('Enter');
   const initial=page.locator('[data-interval-action="interval-start"]');await initial.waitFor();
   assert.ok((await initial.boundingBox()).height>=44);
   await panel.locator('[data-interval-field="rounds"]').fill('3');
   assert.equal(await panel.locator('[data-interval-plan]').textContent(),'03:00');
   await initial.focus();await page.keyboard.press('Enter');
   assert.equal(await panel.locator('[data-interval-time]').textContent(),'01:00');
   await page.evaluate(()=>window.fixture.tick(30100));
   assert.equal(await panel.locator('[data-interval-time]').textContent(),'00:30');
   await panel.locator('[data-interval-action="interval-recovery"]').click();
   assert.equal(await panel.locator('[data-interval-phase]').textContent(),'Recuperación');
   await page.evaluate(()=>window.fixture.tick(60100));
   assert.equal(await panel.locator('[data-interval-round]').textContent(),'2 / 3');
   assert.equal(await panel.locator('[data-interval-phase]').textContent(),'Ventana EMOM');
   await panel.locator('summary').click();
   await page.evaluate(()=>window.fixture.repaint());
   assert.equal(await panel.getAttribute('open'),null);
   await panel.locator('summary').click();
   await panel.locator('[data-interval-action="interval-pause"]').click();
   await page.evaluate(()=>window.fixture.tick(90100));
   assert.equal(await panel.locator('[data-interval-time]').textContent(),'01:00');
   await panel.locator('[data-interval-action="interval-resume"]').click();
   await page.evaluate(()=>window.fixture.tick(100100));
   assert.equal(await panel.locator('[data-interval-time]').textContent(),'00:50');
   assert.equal(await page.evaluate(()=>window.fixture.commands),0);
   assert.equal(await page.evaluate(()=>Object.keys(window.fixture.execution.results).length),0);
   assert.equal(await page.evaluate(()=>window.fixture.execution.setIndex),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.deepEqual(await page.evaluate(()=>window.fixture.errors),[]);assert.deepEqual(errors,[]);
   assert.ok(await page.locator('[data-session-action="complete-set"]').isEnabled()===false||await page.locator('[data-session-action="complete-set"]').count()===1);
   await page.screenshot({path:resolve(output,'interval-'+role+'-'+width+'.png'),fullPage:true});
   await page.close();
  }
 }
 console.log('INTERVAL_LOCAL_BROWSER_PASS');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
