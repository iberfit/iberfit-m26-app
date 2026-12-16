"""Synthetic browser preview using the real owner and provider formatters.
No server request, physical provider, persistence, native or production claim.
"""
import json, os, re, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
MODULES=[('src/m26/domain/civil-date.js',['parseCivilDate','observedCivilDayRuns','civilDateInTimeZone']),('src/m26/wearables/duration-format.js',['formatSleepDuration']),('src/m26/wearables/v46-production-summary.js',['connected360ActivitySource','connected360ActivityPage','connected360AppleActivityPage']),('src/m26/activities/free-activity.js',['createFreeActivity','validateFreeActivityCheckpoint']),('src/m26/activities/free-activity-history-sync.js',['freeActivityOwnerSummary']),('src/m26/activities/universal-activity-preview.js',['createUniversalActivityPreview','UNIVERSAL_SPORT_LABELS','UNIVERSAL_PROVIDER_LABELS']),('src/m26/activities/signature-sport-insights.js',['signatureActivityWindow','signatureActivityPace']),('src/m26/activities/universal-activity-panel.js',['mountUniversalActivityPanel'])]
SCRIPT='''
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner={role:'client',ownerId:id(1),clientId:id(2)};let actor=owner,notify=null;let t=0;
const now=Date.parse('2026-12-14T21:00:00Z'),start=now-7200000,end=start+1800000;
const a=createFreeActivity({id:id(3),sport:'running',identity:owner,getIdentity:()=>owner,clock:()=>t,wallClock:()=>start+t});a.start();t=1800000;a.finish();
const row={id:id(4),sport:'running',startedAt:'2026-12-14T19:00:00.000000Z',endedAt:'2026-12-14T19:30:00.000000Z',distanceMeters:5000,authorizationState:'current',linkedToTraining:false};
const apple=connected360AppleActivityPage({ok:true,schema:'iberfit.connected360.apple.activity-page.v1',provider:'apple_health',exerciseEvidence:[{...row,activeSeconds:1500}],nextCursor:null},{now:new Date(now)}).rows;
const android=connected360ActivityPage({ok:true,schema:'iberfit.connected360.activity-page.v1',provider:'health_connect',exerciseEvidence:[row],nextCursor:null},{now:new Date(now)}).rows;
let expanded=false;const extra=[];
for(const [i,sport,daysAgo,minutes] of [[10,'strength',2,45],[11,'cycling',8,60],[12,'walking',15,35],[13,'strength',23,50],[14,'running',35,40]]){let elapsed=0;const b=createFreeActivity({id:id(i),sport,identity:owner,getIdentity:()=>owner,clock:()=>elapsed,wallClock:()=>start-daysAgo*86400000+elapsed});b.start();if(sport==='strength'){elapsed=1000;b.addStrengthSet({exerciseId:'squat',reps:8,loadKg:20});b.addStrengthSet({exerciseId:'squat',reps:10,loadKg:null});}elapsed=minutes*60000;b.finish();extra.push(b.checkpoint());}
window.expandHistory=()=>{expanded=true;};
const panel=mountUniversalActivityPanel({root:document.querySelector('main'),identity:owner,getIdentity:()=>actor,readCheckpoints:async()=>expanded?[a.checkpoint(),...extra]:[a.checkpoint()],readObservations:async()=>[...apple,...android],subscribeScope:f=>{notify=f;return()=>{notify=null;}},clock:()=>now});
window.switchOwner=()=>{actor={...owner,clientId:id(7)};notify?.();};window.retire=()=>panel.destroy();window.ready=true;
'''
def main():
    out=Path(os.environ.get('CL360_EVIDENCE_DIR',tempfile.mkdtemp(prefix='cl360-universal-')));out.mkdir(parents=True,exist_ok=True)
    bundle=''
    for path,names in MODULES:
        code=(ROOT/path).read_text();code=re.sub(r'^import .*?;\s*$', '', code, flags=re.M);code=re.sub(r'^export ', '', code, flags=re.M)
        bundle+='const {'+','.join(names)+'}=(()=>{'+code+'\nreturn {'+','.join(names)+'};})();\n'
    html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+ (ROOT/'src/m26/activities/universal-activity-panel.css').read_text()+'body{background:#e8ece5;margin:0;font:16px system-ui}main{max-width:800px;margin:16px auto;padding:0 12px;box-sizing:border-box}</style><main></main><script>'+bundle+SCRIPT+'</script></html>'
    record={'recordKey':'private-key-not-visible','sport':'running','startedAt':'2026-12-14T19:00:00.000Z','endedAt':'2026-12-14T19:30:00.000Z','activeSeconds':1500,'distanceMeters':5000}
    def file(records):return {'name':'activity.json','mimeType':'application/json','buffer':json.dumps({'schema':'iberfit.activity-preview.v1','provider':'strava','records':records}).encode()}
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        for width,height in [(320,680),(390,844),(768,1024),(1366,900)]:
            ctx=browser.new_context(viewport={'width':width,'height':height});page=ctx.new_page();page.set_default_timeout(7000);errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda req:requests.append(req.url));page.set_content(html);page.wait_for_function('window.ready===true');
            rows=page.locator('.m26-universal-list li');status=page.get_by_role('status');page.get_by_role('button',name='Consultar actividades').click();expect(rows).to_have_count(3);expect(status).to_contain_text('3 con coincidencias');expect(page.get_by_role('region',name='Evolución de actividades propias')).to_contain_text('30 min');page.get_by_role('combobox',name='Período').select_option('7');expect(page.locator('.m26-universal-chart li')).to_have_count(7);page.get_by_role('combobox',name='Período').select_option('28');expect(page.locator('.m26-universal-chart li')).to_have_count(4);
            page.locator('input[type=file]').set_input_files(file([record,record]));expect(rows).to_have_count(4);expect(status).to_contain_text('1 repeticiones');expect(page.locator('main')).not_to_contain_text('private-key-not-visible');expect(page.locator('main')).to_contain_text('Archivo no verificado');
            if width==390:page.screenshot(path=str(out/'actividad-unificada.png'),full_page=True)
            page.get_by_role('combobox',name='Origen').select_option('strava');expect(rows).to_have_count(1);expect(rows).to_contain_text('Strava');expect(page.locator('.m26-universal-insights')).to_be_hidden();expect(rows).to_contain_text('5:00 min/km');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
            page.locator('input[type=file]').set_input_files(file([record,{**record,'distanceMeters':6000}]));expect(status).to_contain_text('No se pudo');expect(rows).to_have_count(0);
            page.locator('input[type=file]').set_input_files(file([{**record,'recordKey':f'key-{i}'} for i in range(21)]));expect(status).to_contain_text('24 registros');expect(rows).to_have_count(20);page.get_by_role('button',name='Ver más').click();expect(rows).to_have_count(24);
            page.get_by_role('button',name='Limpiar vista').click();expect(rows).to_have_count(0);page.get_by_role('button',name='Consultar actividades').click();expect(rows).to_have_count(3);page.evaluate('window.expandHistory()');page.get_by_role('button',name='Consultar actividades').click();expect(rows).to_have_count(7);expect(page.locator('.m26-universal-hero')).to_contain_text('3 h 40 min');expect(page.locator('.m26-universal-breakdown li')).to_have_count(4);
            if width==390:page.screenshot(path=str(out/'signature-evolucion.png'),full_page=True)
            page.get_by_role('combobox',name='Disciplina').select_option('strength');expect(rows).to_have_count(2);expect(page.locator('.m26-universal-hero')).to_contain_text('1 h 35 min');rows.first.locator('summary').click();expect(rows.first).to_contain_text('160 kg');expect(rows.first).to_contain_text('1/2');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
            page.get_by_role('combobox',name='Disciplina').select_option('');page.get_by_role('combobox',name='Período').select_option('all');expect(rows).to_have_count(8);expect(page.locator('.m26-universal-insights')).to_be_hidden();page.get_by_role('combobox',name='Período').select_option('7');expect(rows).to_have_count(4);expect(page.locator('.m26-universal-hero')).to_contain_text('1 h 15 min');page.evaluate('window.switchOwner()');expect(page.locator('.m26-universal-insights')).to_be_hidden();expect(rows).to_have_count(0);page.get_by_role('button',name='Consultar actividades').click();expect(rows).to_have_count(0);page.evaluate('window.retire()');expect(page.locator('.m26-universal-activity')).to_have_count(0);assert not errors,errors;assert not requests,requests
            results.append({'viewport':f'{width}x{height}','source_validators':True,'multi_sport_analytics':True,'period_filters':True,'owner_strength_details':True,'file_replay_conflict':True,'pagination':True,'owner_clear':True,'no_overflow':True,'network_requests':len(requests),'page_errors':errors});ctx.close()
        browser.close()
    (out/'results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results))
if __name__=='__main__':main()
