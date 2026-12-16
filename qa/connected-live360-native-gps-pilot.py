"""Offline UI contract: real JS panel and transport, simulated Android GPS summaries."""
import json, os, re, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
MODULES=[('src/m26/platform/html-escape.js',['escapeHtml']),('src/m26/activities/free-activity.js',['createFreeActivity','FREE_ACTIVITY_SPORTS']),('src/m26/activities/free-activity-location.js',['createFreeActivityLocation']),('src/m26/activities/free-activity-sensor.js',['createFreeActivitySensor']),('src/m26/activities/free-activity-native-gps.js',['createFreeActivityNativeGps']),('src/m26/activities/free-activity-panel.js',['freeActivityPilotHost','createFreeActivityPanel'])]
SCRIPT='''
const root=document.querySelector('#root');const actor={role:'client',ownerId:'00000000-0000-4000-8000-000000000001',clientId:'00000000-0000-4000-8000-000000000002'};let clock=0,seq=100,mode='started',browserCalls=0,closeMode='confirmed',finalMetrics=null;const events=[],listeners=new Set(),schema='iberfit.free-activity.gps.qa.v1';
const nextId=()=> '00000000-0000-4000-8000-'+String(++seq).padStart(12,'0');Object.defineProperty(window.crypto,'randomUUID',{value:nextId,configurable:true});const emit=m=>{for(const fn of [...listeners])fn({data:JSON.stringify({schema,...m})});};
window.IBERFIT_CONNECTED360_FREE_GPS_QA={postMessage(raw){const cmd=JSON.parse(raw);events.push(cmd);if(cmd.action==='start')queueMicrotask(()=>emit({type:'ack',status:mode,segmentId:cmd.segmentId}));if(cmd.action==='close'&&closeMode==='confirmed')queueMicrotask(()=>emit({type:'closed',status:'confirmed',segmentId:cmd.segmentId,...finalMetrics}));},addEventListener(_,fn){listeners.add(fn);},removeEventListener(_,fn){listeners.delete(fn);}};
window.events=events;window.advance=n=>clock+=n;window.summary=(segmentId,elapsedMs,meters,movements,state='tracking')=>emit({type:'summary',segmentId,elapsedMs,meters,movements,state});window.setMode=x=>mode=x;window.setCloseMode=x=>closeMode=x;window.setFinalMetrics=x=>finalMetrics=x;window.getBrowserCalls=()=>browserCalls;
root.innerHTML=freeActivityPilotHost();window.panel=createFreeActivityPanel({root,getIdentity:()=>actor,clock:()=>clock,wallClock:()=>1700000000000+clock,newId:nextId,geo:{watchPosition(){browserCalls++;return 1;},clearWatch(){}}});window.ready=true;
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
            page.locator('[data-free-gps]').check();page.locator('[data-free-action=start]').click();expect(page.locator('[data-free-value=gps]')).to_contain_text('Buscando señal');first=page.evaluate('events[0].segmentId');page.evaluate('advance(30000)');page.evaluate('s=>summary(s,30000,100,10)',first);expect(page.locator('[data-free-value=distance]')).to_have_text('0,10');expect(page.locator('[data-free-value=gps]')).to_have_text('GPS activo');page.evaluate('s=>summary(s,30000,100,10)',first);expect(page.locator('[data-free-value=distance]')).to_have_text('0,10')
            page.evaluate('setFinalMetrics({elapsedMs:30500,meters:110,movements:11})');page.locator('[data-free-action=pause]').click();expect(page.locator('[data-free-action=resume]')).to_be_enabled();assert page.evaluate('events.at(-1).action')=='close';expect(page.locator('[data-free-value=distance]')).to_have_text('0,11');page.locator('[data-free-action=resume]').click();second=page.evaluate('events.at(-1).segmentId');assert first!=second;page.evaluate('advance(30000)');page.evaluate('s=>summary(s,30000,200,10)',first);expect(page.locator('[data-free-value=distance]')).to_have_text('0,11');page.evaluate('s=>summary(s,30000,120,10)',second);expect(page.locator('[data-free-value=distance]')).to_have_text('0,23');assert page.evaluate('getBrowserCalls()')==0
            if w==390:page.screenshot(path=str(out/'native-gps-simulated.png'),full_page=True)
            page.evaluate("setCloseMode('timeout')");page.locator('[data-free-action=finish]').click();expect(page.locator('[data-free-action=discard]')).to_be_enabled();expect(page.locator('[data-free-value=distance]')).to_have_text('0,23');expect(page.locator('[data-free-gps-partial]')).to_contain_text('Registro GPS parcial');assert page.evaluate('events.at(-1).action')=='stop';page.on('dialog',lambda d:d.accept());page.locator('[data-free-action=discard]').click();page.evaluate("setMode('denied')");page.locator('[data-free-action=start]').click();expect(page.locator('[data-free-value=gps]')).to_have_text('Permiso GPS no concedido');expect(page.locator('[data-free-action=pause]')).to_be_enabled();assert page.evaluate('getBrowserCalls()')==0;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors
            results.append({'viewport':f'{w}x{h}','aggregate_distance':True,'deduplication':True,'pause_resume_fence':True,'no_browser_fallback':True,'denial_nonblocking':True,'final_receipt':True,'closure_timeout_partial':True,'page_errors':errors});page.close()
        browser.close()
    (out/'native-gps-browser-results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results,indent=2))
if __name__=='__main__':main()
