// Standalone local fixture: canonical controller, synthetic user/session, fake ACK.
// No network calls or real client data. Run with Playwright and a browser binary.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=resolve(new URL('..',import.meta.url).pathname);
const output=resolve(process.env.IBERFIT_QA_OUTPUT||'../visual-evidence-rest');
await mkdir(output,{recursive:true});
const index=await readFile(resolve(root,'public/m26/index.html'),'utf8');
const styles=[...index.matchAll(/data-href="(\/src\/m26\/[^"]+\.css)"/g)].map(m=>'<link rel="stylesheet" href="'+m[1]+'">').join('');
const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}</head><body><div class="m26-shell" data-m26-role="coach"><div class="m26-workspace"><main id="root" class="m26-main"></main></div></div><script type="module">
import {createExecution,startExecution,recordSet,beginRest} from '/src/m26/workflows/session-execution.js';
import {createSessionController} from '/src/m26/workflows/session-controller.js';
import {renderGuidedExecution} from '/src/m26/workflows/session-ui.js';
import {createActionState} from '/src/m26/ui/action-state.js';
const root=document.querySelector('#root'),exercise={id:'squat',name_es:'Sentadilla',pattern:'squat',cues:[]};
const catalog={get:id=>id===exercise.id?exercise:null,has:id=>id===exercise.id,search:()=>[exercise]};
const role=new URL(location.href).searchParams.get('role')||'coach';
const session={id:'session',clientId:'client',title:'Fuerza',status:'published',deliveryModality:'guiada_en_app',deliveryOwnership:'client_autonomous',blocks:[{type:'exercise',id:'b1',exerciseId:'squat',sets:3,reps:'10',restSeconds:60,targetRpe:7,targetRir:3}]};
const actor={role,userId:'fixture',clientId:'client'},execution=createExecution({session,clientId:'client',executionId:'exec'});
startExecution(execution,{actor});recordSet(execution,session,{reps:10,load:'40 kg',rpe:7,rir:3,actor});beginRest(execution,60,{actor});
window.fixture={commands:[],execution,errors:[],role};
const context={execution,session,catalog,actor,role,actionState:createActionState(),recoveryCoordinator:{async persist(){},async settle(){}},commandBus:{async execute(command){window.fixture.commands.push(structuredClone(command));await new Promise(r=>setTimeout(r,250));return {ok:true,kind:'applied',command,response:{remoteRevision:execution.revision+1}};}}};
const render=()=>{root.innerHTML=renderGuidedExecution(context);};
render();const controller=createSessionController({root,getContext:()=>context,render,onError:e=>window.fixture.errors.push(String(e)),liveTelemetryController:{start:async()=>{},pause:async()=>{},resume:async()=>{},stop:async()=>{}}});controller.mount();document.body.dataset.ready='true';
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
  await page.goto('http://127.0.0.1:'+server.address().port+'/?role=coach');
  await page.locator('body[data-ready=true]').waitFor();
  const panel=page.locator('[data-session-rest-presets]');
  await panel.locator('summary').click();
  const options=panel.locator('button');
  assert.equal(await options.count(),4);
  for(const button of await options.all()){const box=await button.boundingBox();assert.ok(box&&box.height>=44&&box.width>=44);}
  const target=panel.locator('[data-rest-target-seconds="90"]');
  await target.focus();await page.keyboard.press('Enter');
  await page.waitForFunction(()=>window.fixture.commands.length===1);
  assert.equal(await page.locator('[data-session-action="rest-target"]:disabled').count(),4);
  await page.waitForFunction(()=>window.fixture.execution.revision===1);
  assert.equal(await page.evaluate(()=>window.fixture.execution.setIndex),0);
  const remaining=await page.evaluate(()=>Math.ceil((Date.parse(window.fixture.execution.restUntil)-Date.now())/1000));
  assert.ok(remaining>=85&&remaining<=90);
  assert.equal(await page.evaluate(()=>window.fixture.commands[0].type),'EJECUCION_GUARDAR_PROGRESO');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(await page.evaluate(()=>window.fixture.errors),[]);assert.deepEqual(errors,[]);
  await page.screenshot({path:resolve(output,'rest-'+width+'.png'),fullPage:true});
  await page.close();
 }
 console.log('REST_LOCAL_BROWSER_PASS');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
