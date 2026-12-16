"""Offline UI, real Chromium IndexedDB + WebCrypto, synthetic identities only."""
import json, os, re, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
MODULES=[('src/m26/platform/html-escape.js',['escapeHtml']),('src/m26/platform/key-value-store.js',['createIndexedDbKeyValueStore']),('src/m26/workflows/occurrence-owner-key.js',['createOccurrenceOwnerKeyVault']),('src/m26/activities/free-activity.js',['createFreeActivity','FREE_ACTIVITY_SPORTS','validateFreeActivityCheckpoint']),('src/m26/activities/free-activity-location.js',['createFreeActivityLocation']),('src/m26/activities/free-activity-recovery.js',['createFreeActivityRecovery']),('src/m26/activities/free-activity-persistence.js',['createFreeActivityPersistence']),('src/m26/activities/free-activity-pilot-recovery.js',['createFreeActivityPilotRecovery']),('src/m26/activities/free-activity-sensor.js',['createFreeActivitySensor']),('src/m26/activities/free-activity-native-gps.js',['createFreeActivityNativeGps']),('src/m26/activities/free-activity-history-sync.js',['createFreeActivityHistorySync','FREE_ACTIVITY_SYNC_PURPOSE','FREE_ACTIVITY_SYNC_LIMIT','freeActivityOwnerSummary']),('src/m26/activities/free-activity-auto-sync.js',['createFreeActivityAutoSync']),('src/m26/activities/free-activity-history-lifecycle.js',['createFreeActivityHistoryLifecycle']),('src/m26/domain/civil-date.js',['civilDateInTimeZone']),('src/m26/activities/signature-sport-insights.js',['signatureArchivedActivityWindow']),('src/m26/activities/free-activity-panel.js',['freeActivityPilotHost','createFreeActivityPanel'])]
SCRIPT='''
const root=document.querySelector('#root');const client={role:'client',ownerId:'00000000-0000-4000-8000-000000000001',clientId:'00000000-0000-4000-8000-000000000002'};let actor=client,panel,clock=0,seq=0;
const cat={search:()=>[{id:'test-squat',name_es:'Sentadilla de prueba'}],has:id=>id==='test-squat',get:id=>({id,name_es:'Sentadilla de prueba'})};
const storage=createIndexedDbKeyValueStore({dbName:'iberfit-cl360-history-synthetic'});
const factory=opts=>createFreeActivityPilotRecovery({...opts,storage,projectRef:'abcdefghijklmnopqrst'});
window.mount=()=>{panel?.destroy();root.innerHTML=freeActivityPilotHost();panel=createFreeActivityPanel({root,getIdentity:()=>actor,getCatalog:()=>cat,recoveryFactory:factory,newId:()=> '00000000-0000-4000-8000-'+String(++seq).padStart(12,'0'),clock:()=>clock,wallClock:()=>Date.now()});};
window.advance=n=>{clock+=n;};window.switchOwner=()=>{actor={...client,clientId:'00000000-0000-4000-8000-000000000005'};window.mount();};window.returnOwner=()=>{actor=client;window.mount();};window.inspect=()=>storage.entries();window.mount();window.ready=true;
'''
def main():
    out=Path(os.environ.get('CL360_EVIDENCE_DIR',tempfile.mkdtemp(prefix='cl360-history-')));out.mkdir(parents=True,exist_ok=True)
    bundle=''
    for path,names in MODULES:
        code=(ROOT/path).read_text();code=re.sub(r'^import .*?;\s*$', '', code, flags=re.M);code=re.sub(r'^export ', '', code, flags=re.M)
        bundle+='const {'+','.join(names)+'}=(()=>{'+code+'\nreturn {'+','.join(names)+'};})();\n'
    html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+ (ROOT/'src/m26/rc44/rc44.css').read_text()+'\nbody{background:#e8ece5;margin:0;font:16px system-ui;color:#13221c}main{max-width:820px;margin:24px auto;padding:0 12px;box-sizing:border-box}</style><main id="root"></main><script>'+bundle+SCRIPT+'</script></html>'
    mock=os.environ.get('CL360_HISTORY_MOCK')=='1'
    if mock:
        # UI-only fallback for browsers that block navigation to a test origin.
        # Node tests cover actual cryptography; this mode does not claim IDB.
        start=html.index('const storage=createIndexedDbKeyValueStore({dbName:')
        end=html.index('window.mount=',start)
        html=html[:start]+"""const records=new Map(),archives=new Map();
const storage={entries:async()=>[...archives.values()].flat().map((cp,i)=>[':history:'+i,'synthetic ciphertext placeholder'])};
const factory=({identity,onStatus})=>{const key=identity.clientId;const repo={load:async()=>records.get(key)||null,async save(cp,expected){if((records.get(key)||null)!==expected)throw Error('conflict');const h={checkpoint:cp};records.set(key,h);return h;},async archive(h){if(records.get(key)!==h)throw Error('conflict');archives.set(key,[h.checkpoint,...(archives.get(key)||[])]);records.delete(key);return true;},async history(){return archives.get(key)||[];},async discard(h){if(records.get(key)!==h)throw Error('conflict');records.delete(key);return true;},destroy(){}};const persistence=createFreeActivityPersistence({repository:repo,onStatus});return {persistence,async unlock(phrase){if(phrase!=='synthetic recovery phrase for browser')throw Error('wrong');return persistence.load();},destroy(){return persistence.destroy();}};};
"""+html[end:]
    sync_mock=os.environ.get('CL360_SYNC_MOCK')=='1'
    if sync_mock:
        if not mock: raise ValueError('Sync mock requires synthetic history mock')
        marker='window.mount=()=>'
        injection="""let allowed=false,notify=null,checks=0,confirmedCount=0;
const historySyncFactory=({identity,repository})=>({getAuthorization:()=>allowed?{purpose:FREE_ACTIVITY_SYNC_PURPOSE,allowed:true,ownerId:identity.ownerId,clientId:identity.clientId,revision:1}:null,subscribeAuthorization:fn=>{notify=fn;return ()=>{if(notify===fn)notify=null;};},createSync:()=>({async syncPage(){checks++;confirmedCount=(await repository.history()).length;return {confirmed:confirmedCount,uploaded:0,nextCursor:null};},destroy(){}})});
window.authorizeSync=()=>{allowed=true;notify?.();};window.revokeSync=()=>{allowed=false;notify?.();};window.syncProbe=()=>({checks,confirmedCount});
"""
        html=html.replace(marker,injection+marker).replace('recoveryFactory:factory,newId:', 'recoveryFactory:factory,historySyncFactory,newId:')
    htmlfile=out/"synthetic-history.html";htmlfile.write_text(html)
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        for width,height in [(320,680),(390,844),(768,1024),(1366,900)]:
            context=browser.new_context(viewport={'width':width,'height':height});page=context.new_page();page.set_default_timeout(7000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            # Local synthetic file; no network access.
            if mock: page.set_content(html)
            else: page.goto(htmlfile.resolve().as_uri());assert page.evaluate('isSecureContext && !!crypto.subtle && !!indexedDB')
            page.wait_for_function('window.ready===true')
            def unlock(phrase='synthetic recovery phrase for browser'):
                page.locator('[name=phrase]').fill(phrase);page.locator('[data-free-unlock] button').click()
            def archive(sport):
                page.locator(f'[data-free-sport={sport}]').click();page.locator('[data-free-action=start]').click();expect(page.locator('[data-free-save]')).to_contain_text('Guardado cifrado');page.evaluate('window.advance(2000)')
                if sport=='strength':
                    page.locator('[name=exerciseId]').select_option('test-squat');page.locator('[name=reps]').fill('12');page.locator('[name=loadKg]').fill('30');page.locator('[data-free-set-form] button').click()
                page.locator('[data-free-action=finish]').click();page.locator('[data-free-action=archive]').click();expect(page.locator('[data-free-action=start]')).to_be_visible();expect(page.locator('[data-free-feedback]')).to_contain_text('Actividad guardada')
            unlock()
            if sync_mock:
                expect(page.locator('[data-free-sync-status]')).to_contain_text('en pausa');assert page.evaluate('window.syncProbe().checks')==0
                page.evaluate('window.authorizeSync()');expect(page.locator('[data-free-sync-status]')).to_contain_text('completada')
            archive('strength');archive('running');
            if sync_mock:
                page.wait_for_function('window.syncProbe().confirmedCount===2');expect(page.locator('[data-free-sync-status]')).to_contain_text('completada');page.evaluate('window.revokeSync()');expect(page.locator('[data-free-sync-status]')).to_contain_text('en pausa')
            page.locator('[data-free-action=history]').click();history=page.get_by_role('region',name='Historial local');expect(history.locator('li')).to_have_count(2);expect(history).to_contain_text('Fuerza');expect(history).to_contain_text('Carrera');expect(history).to_contain_text('1 serie');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');
            if width==390:page.screenshot(path=str(out/'activity-history.png'),full_page=True)
            raw=page.evaluate('window.inspect()');assert len(raw)==2 and 'test-squat' not in json.dumps(raw) and all(':history:' in row[0] for row in raw)
            (page.evaluate('window.mount()') if mock else page.reload());page.wait_for_function('window.ready===true');unlock('incorrect recovery phrase for browser');expect(page.locator('[data-free-feedback]')).to_contain_text('No se pudo abrir');unlock();expect(page.locator('[data-free-action=start]')).to_be_visible();page.locator('[data-free-action=history]').click();expect(history.locator('li')).to_have_count(2)
            page.evaluate('window.switchOwner()');unlock();page.locator('[data-free-action=history]').click();expect(history).to_contain_text('Aún no hay actividades');page.evaluate('window.returnOwner()');unlock();page.locator('[data-free-action=history]').click();expect(history.locator('li')).to_have_count(2);assert not errors,errors
            results.append({'viewport':f'{width}x{height}','indexed_db':not mock,'webcrypto':not mock,'mock':mock,'lifecycle_transport_mock':sync_mock,'two_archives':True,'reopen_wrong_phrase':True,'owner_isolation':True,'no_overflow':True,'page_errors':errors});context.close()
        browser.close()
    htmlfile.unlink(missing_ok=True)
    (out/'history-browser-results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results,indent=2))
if __name__=='__main__':main()
