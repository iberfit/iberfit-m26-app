// Isolated browser acceptance: synthetic data only, no accounts or writes.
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
const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links+'</head><body><div class="m26-shell" data-m26-role="coach" data-m26-motion="operational"><div class="m26-workspace"><main class="m26-main"><div class="m26-route"><section class="m26-panel" id="outline"></section><section class="m26-panel" id="planning"></section><section class="m26-rc39-week" id="sessions" data-plan-finder-scope></section></div></main></div></div><script type="module">import {renderCoachPlanningSessionsProgressive} from "/src/m26/modules/route-render.js";import {renderCoachSessionsProgressive} from "/src/m26/rc39/route-render.js";import {buildPreparedSessionOutline,renderPreparedSessionOutline} from "/src/m26/intelligence/prepared-session-outline.js";const c="fixture",session={id:"p1",clientId:c,status:"publicado",title:"Fuerza",durationMinutes:45,deliveryModality:"presencial",blocks:[{id:"b1",type:"exercise",exerciseId:"squat",name:"Sentadilla",sets:3},{id:"b2",type:"biserie",rounds:3,exerciseIds:["row","squat"]},{id:"b3",type:"exercise",exerciseId:"bike",sets:2},{id:"b4",type:"tabata",exerciseIds:["run"],rounds:8},{id:"b5",type:"exercise",exerciseId:"press",sets:null}]};const names={squat:"Sentadilla",row:"Remo",bike:"Bicicleta",run:"Carrera",press:"Press"},equipment={squat:"Mancuernas",row:"Mancuernas",bike:"Bicicleta"};document.querySelector("#outline").innerHTML=renderPreparedSessionOutline(buildPreparedSessionOutline(session,{clientId:c,exerciseName:id=>names[id],exerciseEquipment:id=>equipment[id]}));const records=Array.from({length:55},(_,i)=>({id:"plan-"+i,title:"Entrenamiento "+i,dateLabel:"Día "+i,publication:{status:i===54?"withdrawn":"published",statusLabel:i===54?"Retirado":"Publicado",actions:i===54?[]:[{action:"withdraw",label:"Retirar",requiresReason:true}]},clientContent:{title:"Entrenamiento "+i,sections:[{title:"Contenido",items:[{title:"Sentadilla",detail:"3 series"}]}]},raw:{}}));document.querySelector("#planning").innerHTML=renderCoachPlanningSessionsProgressive(records);const rc=Array.from({length:9},(_,i)=>({id:"real-"+i,title:"Sesión "+i,clientId:c,ownership:"coach_led",visibility:"summary_only",visible:true,modality:"presencial",session:{...session,id:"real-"+i},startAt:"2026-12-28T10:00:00Z"}));document.querySelector("#sessions").innerHTML=renderCoachSessionsProgressive(rc,"presencial",{catalog:Object.entries(names).map(([id,name_es])=>({id,name_es,equipment:equipment[id]||""}))});document.body.dataset.ready="true";</script></body></html>';
const mime={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{
   const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
   if(pathname==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
   const file=resolve(root,pathname.startsWith('/m26/')?'./public'+pathname:'.'+pathname);
   if(!file.startsWith(root+sep)||(await stat(file)).isDirectory())throw Error('not found');
   res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch{res.statusCode=404;res.end('not found');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
  for(const [width,height] of [[320,780],[390,844],[768,1024],[1440,960],[3840,2160]]){
    const page=await browser.newPage({viewport:{width,height}});
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    await page.locator('body[data-ready=true]').waitFor();
    const finder=page.locator('#planning m26-coach-plan-finder');
    await finder.waitFor({state:'visible'});
    const field=finder.locator('[data-plan-finder-query]');
    assert.ok((await field.boundingBox()).height>=44);
    const before=await page.locator('#planning template[data-coach-planning-template]').count();
    assert.ok(before>0);
    await field.fill('entrenamiento');
    await finder.locator('[data-plan-finder-list] button').nth(7).waitFor();
    assert.equal(await finder.locator('[data-plan-finder-list] button').count(),8);
    await finder.locator('[data-plan-finder-next]').click();
    assert.match(await finder.locator('[data-plan-finder-page]').textContent(),/2 \//);
    assert.equal(await page.locator('#planning template[data-coach-planning-template]').count(),before);
    await finder.locator('[data-plan-finder-status]').selectOption('retired');
    await field.fill('entrenamiento 54');
    const result=finder.locator('[data-plan-finder-list] button').getByText('Entrenamiento 54',{exact:true});
    await result.waitFor();await result.click();
    assert.equal(await page.locator('#planning template[data-coach-planning-template]').count(),before-1);
    const selected=page.locator('#planning [data-plan-finder-selected=true]');
    assert.equal(await selected.count(),1);
    assert.match(await selected.locator('h3').textContent(),/Entrenamiento 54/);
    assert.equal(await selected.locator('h3').evaluate(el=>el===document.activeElement),true);
    await finder.locator('[data-plan-finder-clear]').click();
    assert.equal(await finder.locator('[data-plan-finder-results]').isVisible(),false);
    const sessionFinder=page.locator('#sessions m26-coach-plan-finder');
    await sessionFinder.locator('[data-plan-finder-query]').fill('Sesión 8');
    const sessionResult=sessionFinder.locator('[data-plan-finder-list] button').getByText('Sesión 8',{exact:true});
    await sessionResult.waitFor();await sessionResult.click();
    assert.equal(await page.locator('#sessions [data-plan-finder-selected=true]').count(),1);
    assert.equal(await page.locator('#sessions [data-rc39-session]').count(),9);
    const outline=page.locator('[data-coach-prepared-outline]');
    assert.match(await outline.locator('.m26-prepared-material').textContent(),/3 \/ 5/);
    await outline.locator('summary').click();
    assert.match(await outline.textContent(),/Cantidad sin verificar/);
    await page.emulateMedia({reducedMotion:'reduce',forcedColors:'active'});
    assert.ok(await selected.isVisible());assert.ok(await outline.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'horizontal overflow');
    assert.equal(errors.length,0,errors.join('\n'));
    await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'});
    await page.screenshot({path:resolve(output,'coach-product-'+width+'.png'),fullPage:true});
    console.log('PASS',width,height,'navigation, inert archive, focus, equipment coverage');
    await page.close();
  }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
