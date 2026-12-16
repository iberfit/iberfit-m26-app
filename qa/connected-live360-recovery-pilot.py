"""Offline component QA. Mock durable repository; actual AES-GCM tested in Node."""
import json, os, re, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
MODULES=[('src/m26/platform/html-escape.js',['escapeHtml']),('src/m26/activities/free-activity.js',['createFreeActivity','FREE_ACTIVITY_SPORTS']),('src/m26/activities/free-activity-location.js',['createFreeActivityLocation']),('src/m26/activities/free-activity-persistence.js',['createFreeActivityPersistence']),('src/m26/activities/free-activity-sensor.js',['createFreeActivitySensor']),('src/m26/activities/free-activity-native-gps.js',['createFreeActivityNativeGps']),('src/m26/activities/free-activity-panel.js',['freeActivityPilotHost','createFreeActivityPanel'])]
SCRIPT='''
const root=document.querySelector('#root');const client={role:'client',ownerId:'00000000-0000-4000-8000-000000000001',clientId:'00000000-0000-4000-8000-000000000002'};let actor=client,blocked=false,failNext=false,panel,clock=0;const records=new Map();
const cat={search:()=>[{id:'test-squat',name_es:'Sentadilla de prueba'}],has:id=>id==='test-squat',get:id=>({id,name_es:'Sentadilla de prueba'})};
function factory({identity,onStatus}){const key=identity.clientId;let retired=false;const repo={async load(){return records.get(key)||null;},async save(cp,expected){await Promise.resolve();if(retired||failNext){failNext=false;throw Error('mock storage failure');}if((records.get(key)||null)!==expected)throw Error('conflict');const h={checkpoint:cp};records.set(key,h);return h;},async discard(expected){if((records.get(key)||null)!==expected)throw Error('conflict');records.delete(key);return true;},destroy(){retired=true;}};const persistence=createFreeActivityPersistence({repository:repo,onStatus});return {persistence,async unlock(phrase){if(phrase!=='synthetic test phrase')throw Error('wrong');return persistence.load();},destroy(){return persistence.destroy();}};}
window.mount=()=>{panel?.destroy();root.innerHTML=freeActivityPilotHost();panel=createFreeActivityPanel({root,getIdentity:()=>actor,canStart:()=>!blocked,getCatalog:()=>cat,recoveryFactory:factory,newId:()=> '00000000-0000-4000-8000-000000000003',clock:()=>clock,wallClock:()=>1700000000000+clock});};
window.advance=n=>{clock+=n;};window.fail=()=>{failNext=true;};window.switchOwner=()=>{actor={...client,clientId:'00000000-0000-4000-8000-000000000005'};window.mount();};window.returnOwner=()=>{actor=client;window.mount();};window.mount();window.ready=true;
'''
def main():
    out=Path(os.environ.get('CL360_EVIDENCE_DIR',tempfile.mkdtemp(prefix='cl360-recovery-')));out.mkdir(parents=True,exist_ok=True)
    bundle=''
    for path,names in MODULES:
        code=(ROOT/path).read_text();code=re.sub(r'^import .*?;\s*$', '', code, flags=re.M);code=re.sub(r'^export ', '', code, flags=re.M)
        bundle+='const {'+','.join(names)+'}=(()=>{'+code+'\nreturn {'+','.join(names)+'};})();\n'
    html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+ (ROOT/'src/m26/rc44/rc44.css').read_text()+'\nbody{background:#e8ece5;margin:0;font:16px system-ui;color:#13221c}main{max-width:820px;margin:24px auto;padding:0 12px;box-sizing:border-box}</style><main id="root"></main><script>'+bundle+SCRIPT+'</script></html>'
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        for width,height in [(320,680),(390,844),(768,1024),(1366,900)]:
            page=browser.new_page(viewport={'width':width,'height':height});page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.wait_for_function('window.ready===true');
            def unlock(phrase='synthetic test phrase'):
                page.locator('[name=phrase]').fill(phrase);page.locator('[data-free-unlock] button').click()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');unlock('incorrect recovery phrase');expect(page.locator('[data-free-feedback]')).to_contain_text('No se pudo abrir');unlock();expect(page.locator('[data-free-action=start]')).to_be_visible();
            page.locator('[data-free-sport=strength]').click();page.locator('[data-free-action=start]').click();expect(page.locator('[data-free-save]')).to_contain_text('Guardado cifrado');page.locator('[name=exerciseId]').select_option('test-squat');page.locator('[name=reps]').fill('12');page.locator('[name=loadKg]').fill('30');page.evaluate('window.advance(1000)');page.locator('[data-free-set-form] button').click();expect(page.locator('[data-free-save]')).to_contain_text('Guardado cifrado');
            page.evaluate('window.mount()');unlock();expect(page.locator('[data-free-action=resume]')).to_be_visible();expect(page.locator('.m26-free-strength li')).to_contain_text('30 kg');expect(page.locator('[data-free-value=time]')).to_have_text('00:00:01');
            if width==390:page.screenshot(path=str(out/'activity-recovered.png'),full_page=True)
            page.evaluate('window.fail()');page.locator('[data-free-action=resume]').click();expect(page.locator('[data-free-save]')).to_contain_text('No se pudo');expect(page.locator('[data-free-action=resume]')).to_be_disabled();page.locator('[data-free-action=retry-save]').click();expect(page.locator('[data-free-save]')).to_contain_text('Guardado cifrado');expect(page.locator('[data-free-action=resume]')).to_be_enabled();
            page.locator('[data-free-action=finish]').click();expect(page.locator('[data-free-save]')).to_contain_text('Guardado cifrado');page.evaluate('window.switchOwner()');unlock();expect(page.locator('[data-free-action=start]')).to_be_visible();assert page.locator('.m26-free-strength li').count()==0;page.evaluate('window.returnOwner()');unlock();expect(page.locator('[data-free-action=discard]')).to_be_visible();page.on('dialog',lambda d:d.accept());page.locator('[data-free-action=discard]').click();expect(page.locator('[data-free-action=start]')).to_be_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors
            results.append({'viewport':f'{width}x{height}','unlock_retry':True,'recovery_paused':True,'save_failure_pause_retry':True,'owner_isolation':True,'explicit_discard':True,'page_errors':errors});page.close()
        browser.close()
    (out/'recovery-browser-results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results,indent=2));print('EVIDENCE',out)
if __name__=='__main__':main()
