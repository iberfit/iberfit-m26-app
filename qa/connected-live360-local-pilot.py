"""Offline Chromium component QA, no live account or backend."""
import json, tempfile, os, re
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
PAGE='''<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/src/m26/rc44/rc44.css"><style>body{background:#e8ece5;margin:0;font:16px system-ui;color:#13221c}main{max-width:820px;margin:24px auto;padding:0 12px;box-sizing:border-box}</style><main id="root"></main><script type="module">
import {freeActivityPilotHost,createFreeActivityPanel} from '/src/m26/activities/free-activity-panel.js';
const root=document.querySelector('#root');const client={role:'client',ownerId:'00000000-0000-4000-8000-000000000001',clientId:'00000000-0000-4000-8000-000000000002'};let actor=client,blocked=false;
const items=[{id:'test-squat',name_es:'Sentadilla de prueba'},{id:'test-row',name_es:'Remo de prueba'}];const cat={search:q=>items.filter(x=>x.name_es.toLowerCase().includes(q.toLowerCase())),has:id=>items.some(x=>x.id===id),get:id=>items.find(x=>x.id===id)};
root.innerHTML=freeActivityPilotHost();window.panel=createFreeActivityPanel({root,getIdentity:()=>actor,canStart:()=>!blocked,getCatalog:()=>cat,newId:()=> '00000000-0000-4000-8000-000000000003',geo:{watchPosition(success){success({timestamp:Date.now(),coords:{latitude:0,longitude:0,accuracy:5}});return 0;},clearWatch(){}}});
window.setBlocked=v=>{blocked=v;};window.navigate=v=>{root.innerHTML=v?freeActivityPilotHost():'';root.dispatchEvent(new Event('m26:shell-rendered'));};window.switchOwner=()=>{actor={...client,clientId:'00000000-0000-4000-8000-000000000005'};window.navigate(true);};window.ready=true;
</script></html>'''
def main():
    results=[];out=Path(os.environ.get('CL360_EVIDENCE_DIR',tempfile.mkdtemp(prefix='cl360-')));out.mkdir(parents=True,exist_ok=True)
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
            for width,height in [(320,680),(390,844),(768,1024),(1366,900)]:
                ctx=browser.new_context(viewport={'width':width,'height':height},permissions=['geolocation'],geolocation={'latitude':-33.45,'longitude':-70.66,'accuracy':5});page=ctx.new_page();page.set_default_timeout(5000);
                # Assemble the same module sources inline because this environment
                # blocks all browser navigation. No remote assets or network.
                modules=['src/m26/platform/html-escape.js','src/m26/activities/free-activity.js','src/m26/activities/free-activity-location.js','src/m26/activities/free-activity-sensor.js','src/m26/activities/free-activity-native-gps.js','src/m26/activities/free-activity-panel.js']
                # Module lexical scope is preserved by individual closures.
                names=[['escapeHtml'],['createFreeActivity','FREE_ACTIVITY_SPORTS'],['createFreeActivityLocation'],['createFreeActivitySensor'],['createFreeActivityNativeGps'],['freeActivityPilotHost','createFreeActivityPanel']]
                bundle=''
                for file, exports in zip(modules,names):
                    code=(ROOT/file).read_text();code=re.sub(r'^import .*?;\s*$', '', code, flags=re.M);code=re.sub(r'^export ', '', code, flags=re.M)
                    bundle+='const {'+','.join(exports)+'}=(()=>{'+code+'\nreturn {'+','.join(exports)+'};})();\n'
                html=PAGE.replace('<link rel="stylesheet" href="/src/m26/rc44/rc44.css">','<style>'+(ROOT/'src/m26/rc44/rc44.css').read_text()+'</style>').replace('<script type="module">','<script>').replace("import {freeActivityPilotHost,createFreeActivityPanel} from '/src/m26/activities/free-activity-panel.js';",bundle)
                errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.wait_for_function('window.ready===true');assert page.locator('[data-free-action=start]').is_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
                if width==390: page.screenshot(path=str(out/'free-activity-start.png'),full_page=True)
                page.locator('[data-free-gps]').check();page.locator('[data-free-action=start]').click();page.wait_for_timeout(650);assert page.locator('[data-free-action=pause]').is_visible();assert page.locator('[data-free-value=pulse]').inner_text()=='—';assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
                if width==390: page.screenshot(path=str(out/'free-activity-running.png'),full_page=True)
                page.locator('[data-free-action=pause]').click();assert page.locator('[data-free-action=resume]').is_visible();page.locator('[data-free-action=resume]').click();page.evaluate('window.navigate(false)');page.evaluate('window.navigate(true)');assert page.locator('[data-free-action=resume]').is_visible();page.locator('[data-free-action=finish]').click();assert 'Todavía no se ha guardado' in page.locator('[data-free-feedback]').inner_text();page.on('dialog',lambda d:d.accept());page.locator('[data-free-action=discard]').click();
                page.locator('[data-free-sport=strength]').click();page.locator('[data-free-action=start]').click();page.locator('[data-free-exercise-search]').fill('sentadilla');page.locator('[name=exerciseId]').select_option('test-squat');page.locator('[name=reps]').fill('10');page.locator('[name=loadKg]').fill('30');page.locator('[data-free-set-form] button').click();assert '30 kg' in page.locator('.m26-free-strength li').inner_text();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
                if width==390:page.screenshot(path=str(out/'free-activity-strength.png'),full_page=True)
                page.locator('[data-free-action=finish]').click();assert '300' in page.locator('.m26-free-summary').inner_text();assert 'Volumen de carga registrada' in page.locator('.m26-free-summary').inner_text();
                if width==390:page.screenshot(path=str(out/'free-activity-strength-summary.png'),full_page=True)
                page.locator('[data-free-action=discard]').click();page.locator('[data-free-sport=cycling]').click();page.locator('[data-free-gps]').check();page.locator('[data-free-action=start]').click();assert 'Velocidad media · km/h' in page.locator('.m26-free-metrics').inner_text();assert 'Ritmo medio' not in page.locator('.m26-free-metrics').inner_text();
                page.evaluate('window.switchOwner()');assert page.locator('[data-free-action=start]').is_visible();assert page.locator('.m26-free-strength li').count()==0;assert not errors,errors;results.append({'viewport':f'{width}x{height}','running_pause_resume_navigation_finish':True,'strength_catalog_set':True,'strength_summary':True,'cycling_speed_label':True,'owner_isolation':True,'no_horizontal_overflow':True,'page_errors':errors});ctx.close()
            browser.close()
    finally: pass
    (out/'browser-results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results,ensure_ascii=False,indent=2));print('EVIDENCE',out)
if __name__=='__main__': main()
