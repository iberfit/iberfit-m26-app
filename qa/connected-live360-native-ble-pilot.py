"""Offline component QA using real panel + real JS transport, fake Android host.
No physical Bluetooth or live account. No network."""
import json, os, re, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
MODULES=[('src/m26/platform/html-escape.js',['escapeHtml']),('src/m26/activities/free-activity.js',['createFreeActivity','FREE_ACTIVITY_SPORTS']),('src/m26/activities/free-activity-location.js',['createFreeActivityLocation']),('src/m26/activities/free-activity-sensor.js',['createFreeActivitySensor']),('src/m26/activities/free-activity-native-ble.js',['createFreeActivityNativeBleBridge']),('src/m26/activities/free-activity-native-gps.js',['createFreeActivityNativeGps']),('src/m26/activities/free-activity-panel.js',['freeActivityPilotHost','createFreeActivityPanel'])]
SCRIPT='''
const root=document.querySelector('#root'); const client={role:'client',ownerId:'00000000-0000-4000-8000-000000000001',clientId:'00000000-0000-4000-8000-000000000002'};
let actor=client,clock=0,seq=100,mode='started'; const events=[],listeners=new Set(),schema='iberfit.free-activity.ble.qa.v1';const now=()=>1700000000000+clock;const nextId=()=> '00000000-0000-4000-8000-'+String(++seq).padStart(12,'0');
const emit=m=>{for(const fn of [...listeners])fn({data:JSON.stringify({schema,...m})});};
window.IBERFIT_CONNECTED360_FREE_BLE_QA={postMessage(raw){const cmd=JSON.parse(raw);events.push(cmd);if(cmd.action==='start')queueMicrotask(()=>emit({type:'ack',status:mode,segmentId:cmd.segmentId}));},addEventListener(type,fn){listeners.add(fn);},removeEventListener(type,fn){listeners.delete(fn);}};
window.events=events;window.advance=n=>clock+=n;window.sample=(segmentId,bpm)=>emit({type:'sample',segmentId,bpm,quality:'alta',recordedAt:new Date(now()).toISOString()});window.mode=x=>mode=x;window.owner=()=>{actor={...client,clientId:nextId()};root.innerHTML=freeActivityPilotHost();root.dispatchEvent(new Event('m26:shell-rendered'));};
root.innerHTML=freeActivityPilotHost();window.panel=createFreeActivityPanel({root,getIdentity:()=>actor,clock:()=>clock,wallClock:now,newId:nextId,sensorBridgeFactory:()=>createFreeActivityNativeBleBridge({newId:nextId})});window.ready=true;
'''
def main():
    out=Path(os.environ.get('CL360_EVIDENCE_DIR',tempfile.mkdtemp()));out.mkdir(parents=True,exist_ok=True)
    bundle=''
    for path,names in MODULES:
        code=(ROOT/path).read_text();code=re.sub(r'^import .*?;\s*$', '', code, flags=re.M);code=re.sub(r'^export ', '', code, flags=re.M)
        bundle+='const {'+','.join(names)+'}=(()=>{'+code+'\nreturn {'+','.join(names)+'};})();\n'
    html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+ (ROOT/'src/m26/rc44/rc44.css').read_text()+'\nbody{background:#e8ece5;margin:0;font:16px system-ui;color:#13221c}main{max-width:820px;margin:24px auto;padding:0 12px;box-sizing:border-box}</style><main id="root"></main><script>'+bundle+SCRIPT+'</script></html>'
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        for w,h in [(320,680),(390,844),(768,1024),(1366,900)]:
            page=browser.new_page(viewport={'width':w,'height':h});page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.wait_for_function('window.ready===true')
            page.locator('[data-free-action=start]').click();expect(page.locator('[data-free-value=sensor]')).to_have_text('Esperando primera medición');expect(page.locator('[data-free-value=pulse]')).to_have_text('—');first=page.evaluate('events[0].segmentId');page.evaluate('window.advance(1000)');page.evaluate('s=>window.sample(s,145)',first);expect(page.locator('[data-free-value=pulse]')).to_have_text('145');expect(page.locator('[data-free-value=sensor]')).to_have_text('Pulsómetro · señal en directo')
            if w==390:page.screenshot(path=str(out/'pulse-live-simulated.png'),full_page=True)
            page.evaluate('window.advance(16000)');expect(page.locator('[data-free-value=pulse]')).to_have_text('—');expect(page.locator('[data-free-value=sensor]')).to_contain_text('Sin señal reciente')
            page.locator('[data-free-action=pause]').click();assert page.evaluate('events.at(-1).action')=='stop';page.locator('[data-free-action=resume]').click();expect(page.locator('[data-free-value=sensor]')).to_contain_text('Sin señal reciente');second=page.evaluate('events.at(-1).segmentId');assert first!=second
            page.evaluate('window.advance(1000)');page.evaluate('s=>window.sample(s,180)',first);expect(page.locator('[data-free-value=pulse]')).to_have_text('—');page.evaluate('s=>window.sample(s,151)',second);expect(page.locator('[data-free-value=pulse]')).to_have_text('151');page.locator('[data-free-action=finish]').click();expect(page.locator('[data-free-value=pulse]')).to_have_text('148');expect(page.locator('[data-free-value=sensor]')).to_contain_text('Promedio');assert page.evaluate('events.at(-1).action')=='stop';expect(page.locator('.m26-free-summary')).to_contain_text('FC mínima');expect(page.locator('.m26-free-summary')).to_contain_text('FC máxima');expect(page.locator('.m26-free-summary')).to_contain_text('Pulsómetro · 2')
            if w==390:page.screenshot(path=str(out/'pulse-summary-simulated.png'),full_page=True)
            page.on('dialog',lambda d:d.accept());page.locator('[data-free-action=discard]').click();page.evaluate("window.mode('unavailable')");page.locator('[data-free-action=start]').click();expect(page.locator('[data-free-value=sensor]')).to_contain_text('puedes continuar');expect(page.locator('[data-free-action=pause]')).to_be_enabled();page.evaluate('window.owner()');expect(page.locator('[data-free-action=start]')).to_be_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors
            results.append({'viewport':f'{w}x{h}','ack_and_live':True,'stale_signal':True,'pause_resume_fence':True,'average':True,'unavailable_nonblocking':True,'owner_isolation':True,'page_errors':errors});page.close()
        browser.close()
    (out/'native-ble-browser-results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results,indent=2))
if __name__=='__main__':main()
