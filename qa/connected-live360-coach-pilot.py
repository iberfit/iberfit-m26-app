"""Standalone UI test; synthetic authorization and simulated remote response only."""
import json,os,re,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
MODULES=[('free-activity.js',['FREE_ACTIVITY_SPORTS']),('free-activity-coach-history.js',['FREE_ACTIVITY_COACH_PURPOSE','freeActivityCoachHistoryRequest','verifyFreeActivityCoachHistory']),('free-activity-coach-reader.js',['createFreeActivityCoachReader']),('free-activity-coach-panel.js',['createFreeActivityCoachPanel'])]
SCRIPT='''
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
let auth={role:'coach',area:'expediente',purpose:FREE_ACTIVITY_COACH_PURPOSE,allowed:true,lease:{},coachId:id(4),clientId:id(2),assignmentId:id(3),consentRevision:1}, notify,calls=0, delayed=false, release;
const rows=Array.from({length:11},(_,i)=>({activityId:id(100+i),origin:'self-recorded',sport:i===0?'running':i===1?'strength':'walking',endedAt:1700000000000-i*1000,activeMs:3600000,distanceMeters:i===1?null:i===0?5200:1000,gpsPartial:i===0}));
const read=async r=>{calls++;const page=rows.slice(r.cursor?10:0,r.cursor?11:10),last=page.at(-1);const response={schema:'iberfit.free-activity.coach-summary-page.v1',coachId:id(4),clientId:r.clientId,assignmentId:r.assignmentId,purpose:r.purpose,consentRevision:r.consentRevision,rows:page,nextCursor:r.cursor?null:{endedAt:last.endedAt,activityId:last.activityId}};if(delayed)await new Promise(resolve=>{release=resolve;});return response;};
const panel=createFreeActivityCoachPanel({root:document.querySelector('#root'),getScope:()=>auth,subscribeScope:fn=>{notify=fn;return()=>{};},read});
window.probe=()=>calls;window.revoke=()=>{auth={...auth,allowed:false};notify();};window.authorize=()=>{auth={...auth,allowed:true,consentRevision:2};notify();};window.delay=()=>{delayed=true;};window.release=()=>{release?.();delayed=false;};window.switchClient=()=>{auth={...auth,clientId:id(9),lease:{}};notify();};window.ready=true;
'''
def main():
    out=Path(os.environ.get('CL360_EVIDENCE_DIR',tempfile.mkdtemp(prefix='cl360-coach-')));out.mkdir(parents=True,exist_ok=True)
    bundle=''
    for name,exports in MODULES:
        code=(ROOT/'src/m26/activities'/name).read_text();code=re.sub(r'^import .*?;\s*$', '',code,flags=re.M);code=re.sub(r'^export ','',code,flags=re.M)
        bundle+='const {'+','.join(exports)+'}=(()=>{'+code+'\nreturn {'+','.join(exports)+'};})();\n'
    css=(ROOT/'src/m26/activities/free-activity-coach-panel.css').read_text()
    html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'\nbody{background:#e8ece5;margin:0;font:16px system-ui}main{max-width:820px;margin:24px auto;padding:0 12px;box-sizing:border-box}</style><main id="root"></main><script>'+bundle+SCRIPT+'</script></html>'
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        for w,h in [(320,680),(390,844),(768,1024),(1366,900)]:
            ctx=browser.new_context(viewport={'width':w,'height':h});page=ctx.new_page();page.set_default_timeout(7000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.wait_for_function('window.ready===true')
            region=page.get_by_role('region',name='Entrenamientos libres compartidos');rows=region.locator('li');assert page.evaluate('window.probe()')==0
            region.get_by_role('button',name='Consultar actividades').click();expect(rows).to_have_count(10);expect(region).to_contain_text('registro parcial');expect(region).to_contain_text('Fuerza');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            if w==390:page.screenshot(path=str(out/'coach-free-activity.png'),full_page=True)
            region.get_by_role('button',name='Ver anteriores').click();expect(rows).to_have_count(1);assert page.evaluate('window.probe()')==2
            page.evaluate('window.revoke()');expect(rows).to_have_count(0);expect(region).to_contain_text('sin autorización');region.get_by_role('button',name='Consultar actividades').click();assert page.evaluate('window.probe()')==2
            page.evaluate('window.authorize();window.delay()');region.get_by_role('button',name='Consultar actividades').click();page.wait_for_function('window.probe()===3');page.evaluate('window.switchClient();window.release()');expect(rows).to_have_count(0);expect(region).to_contain_text('bajo demanda');assert page.evaluate('window.probe()')==3
            region.get_by_role('button',name='Consultar actividades').click();expect(rows).to_have_count(10);page.evaluate('window.dispatchEvent(new Event("pagehide"))');expect(rows).to_have_count(0);expect(region).to_contain_text('sin autorización');assert not errors,errors
            results.append({'viewport':f'{w}x{h}','synthetic_transport':True,'pagination':True,'revocation':True,'late_response':True,'pagehide':True,'no_overflow':True,'page_errors':errors});ctx.close()
        browser.close()
    (out/'results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results))
if __name__=='__main__':main()
