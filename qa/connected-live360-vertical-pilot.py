"""Vertical QA: actual UI, Node WebCrypto, SQLite ciphertext and server, loopback HTTP.
Browser uses a test-only binding because this environment blocks local navigation.
Synthetic ES256 tokens on loopback; no hosted Auth, IndexedDB or deployment certification.
"""
import json, os, re, tempfile, subprocess, threading
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
# Reuse precisely the same source bundling as the previous pilot fixtures.
import importlib.util

def load_fixture(name):
    spec=importlib.util.spec_from_file_location(name, ROOT/'qa'/f'{name}.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
history=load_fixture('connected-live360-history-pilot')
coach=load_fixture('connected-live360-coach-pilot')

def bundle(modules):
    result=''
    for path,names in modules:
        code=(ROOT/path).read_text();code=re.sub(r'^import .*?;\s*$', '', code, flags=re.M);code=re.sub(r'^export ', '', code, flags=re.M)
        result+='const {'+','.join(names)+'}=(()=>{'+code+'\nreturn {'+','.join(names)+'};})();\n'
    return result
COMMON='''
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const PROJECT='abcdefghijklmnopqrst';
const rpc=async(op,arg={})=>{const r=await window.qaCall({op,arg});if(!r.ok)throw Error(r.error);return r.value;};
const http=(actor,method,body)=>rpc('http',{actor,method,body});
const uploadPurpose='free-activity-owner-sync-v1',sharePurpose='coaching-free-activity-summary-v1';
'''
CLIENT=COMMON+'''
const root=document.querySelector('#root');let actorKey='a',panel,clock=0,seq=0,actor={role:'client',ownerId:id(1),clientId:id(2)};
let grant=null,share=null,listeners=new Set();
const catalog={search:()=>[{id:'private-exercise',name_es:'Sentadilla de prueba'}],has:x=>x==='private-exercise',get:()=>({name_es:'Sentadilla de prueba'})};
const cryptoImpl={subtle:{digest:async(alg,bytes)=>{if(alg!=='SHA-256')throw Error('QA_ALG');return new Uint8Array(await rpc('digest',{bytes:Array.from(bytes)})).buffer;}}};
function recoveryFactory({identity,onStatus}){
  const key=actorKey;let session=null,initial=null,dead=false;
  const call=(op,arg={})=>{if(!session)throw Error('QA_NO_SESSION');return rpc(op,{session,...arg});};
  const repo={load:async()=>initial,save:(checkpoint,expected)=>call('save',{checkpoint,tag:expected?.tag??null}),archive:h=>call('archive',{tag:h?.tag??null}),discard:h=>call('discard',{tag:h?.tag??null}),history:()=>call('history'),destroy(){dead=true;if(session)void rpc('retire',{session}).catch(()=>{});}};
  const persistence=createFreeActivityPersistence({repository:repo,onStatus});
  return {persistence,async unlock(phrase){const result=await rpc('open',{actor:key,phrase});if(dead){await rpc('retire',{session:result.session});throw Error('QA_RETIRED');}session=result.session;initial=result.record;return persistence.load();},destroy(){return persistence.destroy();}};
}
const notify=()=>{for(const fn of listeners)fn();};
function grantRequest(purpose){return {clientId:actor.clientId,purpose,...(purpose===sharePurpose?{assignmentId:id(3)}:{})};}
function renderGrant(){for(const [key,g] of [['upload',grant],['share',share]]){const b=document.querySelector('#'+key);b.disabled=!g;b.textContent=!g?'No disponible':g.allowed?'Desactivar':'Activar';document.querySelector('#'+key+'-state').textContent=g?.allowed?'Activo':g?'Desactivado':'No disponible';}}
async function refresh(){const key=actorKey;grant=share=null;notify();renderGrant();const g=await http(key,'grant',grantRequest(uploadPurpose));const s=key==='a'?await http(key,'grant',grantRequest(sharePurpose)):null;if(key!==actorKey)return;grant=g;share=s;notify();renderGrant();}
async function change(purpose){const key=actorKey,prior=purpose===uploadPurpose?grant:share;if(!prior)return;const b=document.querySelector(purpose===uploadPurpose?'#upload':'#share');b.disabled=true;try{const result=await http(key,'set-grant',{...grantRequest(purpose),expectedRevision:prior.revision,allowed:!prior.allowed});if(key!==actorKey)return;if(purpose===uploadPurpose)grant=result;else share=result;notify();renderGrant();}catch{if(key===actorKey)await refresh();}}
const historySyncFactory=({identity,getIdentity,repository})=>{const key=actorKey;return {getAuthorization:()=>grant,subscribeAuthorization:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},createSync:()=>createFreeActivityHistorySync({identity,getIdentity,getAuthorization:()=>grant,projectRef:PROJECT,repository,cryptoImpl,transport:{inspect:r=>http(key,'inspect',r),commit:r=>http(key,'commit',r)}})};};
window.mount=async key=>{await panel?.destroy();actorKey=key;actor=key==='a'?{role:'client',ownerId:id(1),clientId:id(2)}:{role:'client',ownerId:id(5),clientId:id(6)};grant=share=null;root.innerHTML=freeActivityPilotHost();panel=createFreeActivityPanel({root,getIdentity:()=>actor,getCatalog:()=>catalog,recoveryFactory,historySyncFactory,autoArchiveFinished:true,newId:()=>id(100+ ++seq),clock:()=>clock,wallClock:()=>1700000000000+clock});await refresh();};
document.querySelector('#upload').onclick=()=>void change(uploadPurpose);document.querySelector('#share').onclick=()=>void change(sharePurpose);window.advance=n=>{clock+=n;};window.probe=()=>rpc('probe');window.failMove=()=>rpc('fail-move');window.loseCommit=()=>rpc('lose-commit');window.mount('a').then(()=>window.ready=true);
'''
COACH=COMMON+'''
let auth=null,notify=null,lease={};const request={clientId:id(2),assignmentId:id(3),purpose:sharePurpose};
window.refreshGrant=async()=>{try{const result=await http('coach','grant',request);auth={role:'coach',area:'expediente',purpose:sharePurpose,allowed:result.allowed,lease,coachId:result.coachId,clientId:result.clientId,assignmentId:result.assignmentId,consentRevision:result.revision};}catch{auth=null;}notify?.();};
const panel=createFreeActivityCoachPanel({root:document.querySelector('#root'),getScope:()=>auth,subscribeScope:fn=>{notify=fn;return()=>{};},read:r=>http('coach','coach-overview',r),includeOverview:true});
window.refreshGrant().then(()=>window.ready=true);
'''
CSS='body{background:#e8ece5;margin:0;font:16px system-ui;color:#13221c}main{max-width:820px;margin:20px auto;padding:0 12px;box-sizing:border-box}aside{background:#f5f5f0;padding:16px;border:1px solid #d6ddd3;border-radius:14px;max-width:820px;box-sizing:border-box;margin:16px auto}aside h2{font-size:18px;margin:0 0 8px}aside p{font-size:14px;margin:6px 0}aside button{font:inherit;min-height:44px;padding:8px 16px;border-radius:8px;background:#13221c;color:white;border:0}aside button:disabled{opacity:.5}'

def html(code,script,css,extra=''):
    return '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+CSS+'</style><main id="root"></main>'+extra+'<script>'+code+script+'</script></html>'

def main():
    out=Path(os.environ.get('CL360_EVIDENCE_DIR',tempfile.mkdtemp(prefix='cl360-vertical-')));out.mkdir(parents=True,exist_ok=True)
    cb=bundle(history.MODULES);kb=bundle([('src/m26/activities/'+path,names) for path,names in coach.MODULES]);
    extra='<aside aria-label="Permisos de prueba"><h2>Privacidad de las actividades</h2><p>Guardar resumen en IBERFIT: <strong id="upload-state">No disponible</strong></p><button id="upload" disabled>Activar</button><p>Compartir resumen con mi Coach: <strong id="share-state">No disponible</strong></p><button id="share" disabled>Activar</button><p>Permisos independientes. El Coach no recibe pulso, coordenadas ni ejercicios individuales en este piloto.</p></aside>'
    client_html=html(cb,CLIENT,(ROOT/'src/m26/rc44/rc44.css').read_text(),extra)
    coach_html=html(kb,COACH,(ROOT/'src/m26/activities/free-activity-coach-panel.css').read_text())
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        for w,h in [(320,680),(390,844),(768,1024),(1366,900)]:
            with tempfile.TemporaryDirectory(prefix='cl360-vertical-db-') as d:
                host=subprocess.Popen(['node',str(ROOT/'qa/connected-live360-vertical-host.mjs'),d+'/server.sqlite',d+'/device.sqlite'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1)
                lock=threading.Lock()
                def call(msg):
                    with lock:
                        host.stdin.write(json.dumps(msg)+'\n');host.stdin.flush();line=host.stdout.readline();assert line,'QA host exited';return json.loads(line)
                ctx=browser.new_context(viewport={'width':w,'height':h});page=ctx.new_page();page.set_default_timeout(15000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.expose_function('qaCall',call)
                try:
                    page.set_content(client_html);page.wait_for_function('window.ready===true');
                    def unlock(phrase='synthetic recovery phrase for browser'):
                        page.locator('[name=phrase]').fill(phrase);page.locator('[data-free-unlock] button').click()
                    def start(sport):
                        page.locator(f'[data-free-sport={sport}]').click();page.locator('[data-free-action=start]').click();expect(page.locator('[data-free-save]')).to_contain_text('Guardado cifrado');page.evaluate('window.advance(2000)')
                        if sport=='strength':
                            page.locator('[name=exerciseId]').select_option('private-exercise');page.locator('[name=reps]').fill('12');page.locator('[name=loadKg]').fill('30');page.locator('[data-free-set-form] button').click()
                    def finish():
                        page.locator('[data-free-action=finish]').click();expect(page.locator('[data-free-action=new-activity]')).to_be_visible();expect(page.locator('[data-free-feedback]')).to_contain_text('Actividad guardada');assert page.locator('[data-free-action=discard]').count()==0
                    def new():page.locator('[data-free-action=new-activity]').click();expect(page.locator('[data-free-action=start]')).to_be_enabled()
                    unlock();expect(page.locator('[data-free-action=start]')).to_be_enabled();start('strength');finish();assert page.evaluate('window.probe()')['rows']==0
                    if w==390:page.screenshot(path=str(out/'cliente-resumen-guardado.png'),full_page=True)
                    page.locator('#upload').click();expect(page.locator('#upload-state')).to_have_text('Activo');page.wait_for_function('async()=> (await window.probe()).rows===1');new()
                    start('running');page.evaluate('window.failMove()');page.locator('[data-free-action=finish]').click();expect(page.locator('[data-free-feedback]')).to_contain_text('No se confirmó el archivo');assert page.locator('[data-free-action=new-activity]').count()==0
                    page.evaluate('window.loseCommit()');page.locator('[data-free-action=archive]').click();expect(page.locator('[data-free-action=new-activity]')).to_be_visible();expect(page.locator('[data-free-sync-status]')).to_contain_text('no confirmada');assert page.evaluate('window.probe()')['rows']==2
                    page.locator('[data-free-action=retry-sync]').click();expect(page.locator('[data-free-sync-status]')).to_contain_text('completada');assert page.evaluate('window.probe()')['calls']['commit']==2
                    new();history_region=page.get_by_role('region',name='Historial local');expect(history_region.locator('li')).to_have_count(2)
                    evolution=page.get_by_role('region',name='Evolución de actividades propias');expect(evolution).to_contain_text('00:00:04');expect(evolution).to_contain_text('Fuerza');expect(evolution).to_contain_text('Carrera');evolution.get_by_role('button',name='7 días').click();expect(evolution.get_by_role('button',name='7 días')).to_have_attribute('aria-pressed','true');expect(evolution).to_contain_text('00:00:04')
                    if w==390:page.screenshot(path=str(out/'cliente-historial.png'),full_page=True)
                    other=ctx.new_page();other.set_default_timeout(15000);other.on('pageerror',lambda e:errors.append(str(e)));other.expose_function('qaCall',call);other.set_content(coach_html);other.wait_for_function('window.ready===true');region=other.get_by_role('region',name='Entrenamientos libres compartidos');rows=region.locator('li');expect(region).to_contain_text('sin autorización');assert other.evaluate('rpc("probe")')['calls']['coach-overview']==0
                    page.locator('#share').click();expect(page.locator('#share-state')).to_have_text('Activo');other.evaluate('window.refreshGrant()');region.get_by_role('button',name='Consultar actividades').click();expect(rows).to_have_count(2);expect(region).to_contain_text('Fuerza');expect(region).to_contain_text('Carrera');expect(region.get_by_role('region',name='Resumen de los últimos 28 días')).to_contain_text('2 actividades');assert 'Sentadilla' not in region.inner_text() and 'lpm' not in region.inner_text()
                    if w==390:other.screenshot(path=str(out/'coach-historial.png'),full_page=True)
                    page.locator('#share').click();expect(page.locator('#share-state')).to_have_text('Desactivado');region.get_by_role('button',name='Volver al inicio').click();expect(rows).to_have_count(0);expect(region.get_by_role('region',name='Resumen de los últimos 28 días')).not_to_be_visible();expect(region).to_contain_text('No se pudo confirmar');other.evaluate('window.refreshGrant()');expect(region).to_contain_text('sin autorización')
                    page.locator('#upload').click();expect(page.locator('#upload-state')).to_have_text('Desactivado');start('walking');finish();assert page.evaluate('window.probe()')['rows']==2
                    page.evaluate('window.mount("b")');unlock();expect(page.locator('[data-free-action=start]')).to_be_enabled();expect(history_region).to_contain_text('Aún no hay actividades');expect(evolution).not_to_contain_text('Fuerza');page.evaluate('window.mount("a")');unlock('incorrect synthetic recovery phrase');expect(page.locator('[data-free-feedback]')).to_contain_text('No se pudo abrir');unlock();expect(history_region.locator('li')).to_have_count(3)
                    probe=page.evaluate('window.probe()');assert probe['ciphertextOnly'] and probe['ciphertextCount']==3 and probe['rows']==2;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth') and other.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors
                    results.append({'viewport':f'{w}x{h}','auto_archive':True,'disk_failure_recovered':True,'lost_ack_reconciled':True,'real_aes_gcm_node':True,'sqlite_device_and_server':True,'loopback_http':True,'synthetic_es256':True,'coach_overview':True,'client_archived_evolution':True,'independent_grants':True,'coach_revocation':True,'wrong_phrase':True,'account_isolation':True,'server_rows':probe['rows'],'encrypted_records':probe['ciphertextCount'],'http_calls':probe['calls'],'page_errors':errors})
                finally:
                    ctx.close();host.stdin.close();host.wait(timeout=10)
        browser.close()
    (out/'results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results))
if __name__=='__main__':main()
