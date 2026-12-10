"""EX93F: real Chromium WebCrypto + IndexedDB, no remote origin or credentials."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = 'https://iberfit-ex93.invalid'
START = r"""async ({db, actor, phrase}) => {
 const {createAtomicOccurrenceIndexedDbStore}=await import('/src/m26/workflows/occurrence-indexeddb-store.js');
 const {createOccurrenceOwnerKeyVault}=await import('/src/m26/workflows/occurrence-owner-key.js');
 const {createStagedOrdinaryCommandJournal,createStagedOrdinaryJournalPrivacy}=await import('/src/m26/workflows/encrypted-recovery-archive.js');
 const {buildStagedOrdinaryPreparationCommand}=await import('/src/m26/workflows/ordinary-preparation-command.js');
 const ownerId=actor,projectRef='gjztkdwfmunnzhtvxrsu';
 const clientId='10000000-0000-4000-8000-000000000101';
 const sessionId='10000000-0000-4000-8000-000000000102';
 const target={clientId,sessionId};
 let scope={ownerId,projectRef,...target,role:'client',epoch:'auth-one',authorized:true};
 const store=createAtomicOccurrenceIndexedDbStore({databaseName:db});
 const vault=createOccurrenceOwnerKeyVault({ownerId,projectRef});
 await vault.unlock(phrase);
 const journal=createStagedOrdinaryCommandJournal({certificationVersion:1,ownerId,projectRef,store,vault,getScope:()=>scope});
 const privacy=createStagedOrdinaryJournalPrivacy({ownerId,projectRef,store,getOwnerScope:()=>scope});
 function command(n){
  const id='10000000-0000-4000-8000-00000000010'+n;
  const q=[{blockId:'b',exerciseId:'squat',prescription:{measurementProfile:'strength',plannedWarmupMinutes:'5',prescriptionNotes:'Series de aproximación: 10 × 20 kg.'}}];
  return buildStagedOrdinaryPreparationCommand({certificationVersion:1,action:'start',baseRevision:7,operationId:'10000000-0000-4000-8000-00000000020'+n,
   execution:{id,clientId,sessionId:scope.sessionId,status:'ready',revision:0,preparationResults:[],planSnapshot:{sessionId:scope.sessionId,sessionRevision:7,queue:q}}});
 }
 window.f={store,vault,journal,privacy,target,command,setScope:p=>{scope={...scope,...p};},getScope:()=>scope};
}"""
ACTOR = '10000000-0000-4000-8000-000000000001'
OTHER = '10000000-0000-4000-8000-000000000002'
PHRASE = 'synthetic native recovery phrase only 2026'
def route_request(route):
    url = urlsplit(route.request.url)
    if f'{url.scheme}://{url.netloc}' != ORIGIN:
        return route.abort()
    if url.path == '/':
        return route.fulfill(status=200, content_type='text/html', body='<!doctype html><title>EX93F isolated fixture</title>')
    path = (ROOT / url.path.lstrip('/')).resolve()
    if not path.is_relative_to(ROOT / 'src' / 'm26') or path.suffix != '.js' or not path.is_file():
        return route.abort()
    return route.fulfill(status=200, content_type='text/javascript', body=path.read_bytes())

def setup(page, db, actor=ACTOR, phrase=PHRASE):
    page.goto(ORIGIN + '/', timeout=10000)
    page.evaluate(START, {'db':db, 'actor':actor, 'phrase':phrase})

def run():
    with sync_playwright() as p:
        opts={'headless': True}
        if os.environ.get('IBERFIT_CHROMIUM'):
            opts['executable_path']=os.environ['IBERFIT_CHROMIUM']
        browser=p.chromium.launch(**opts)
        try:
            ctx=browser.new_context()
            ctx.route('**/*',route_request)
            db='iberfit-occurrence-private-v1-qa-'+uuid4().hex
            a=ctx.new_page(); b=ctx.new_page()
            setup(a,db); setup(b,db)
            assert a.evaluate('f.privacy.inspectPending()')=={'present':False,'countKnown':False}
            # Initiate two real readwrite transactions from independent pages.
            # Shared storage is one browser profile, not two devices.
            for page,n in [(a,3),(b,4)]:
                page.evaluate("""n=>{window.outcome=f.journal.writePending(f.target,f.command(n)).then(
                  v=>({ok:true,v}),e=>({ok:false,error:e.message}));}""",n)
            outcomes=[page.evaluate('window.outcome') for page in [a,b]]
            assert sum(o['ok'] for o in outcomes)==1,outcomes
            assert all(o['ok'] or 'PENDING_CONFLICT' in o['error'] for o in outcomes),outcomes
            winner=a.evaluate('f.journal.readPending(f.target)')
            assert winner==b.evaluate('f.journal.readPending(f.target)')
            assert winner['operationId'] in [a.evaluate('f.command(3).operationId'),b.evaluate('f.command(4).operationId')]
            print('EX93F_NATIVE_TWO_TABS_PASS: one exact command retained',flush=True)
            # Inspect the actual object store without exposing command contents.
            rows=a.evaluate("""async db=>new Promise((resolve,reject)=>{
              const req=indexedDB.open(db,1);req.onerror=()=>reject(req.error);
              req.onsuccess=()=>{const connection=req.result,tx=connection.transaction('ciphertext','readonly');
                const cursor=tx.objectStore('ciphertext').openCursor(),rows=[];
                cursor.onsuccess=()=>{const c=cursor.result;if(c){rows.push([c.key,c.value]);c.continue();}};
                tx.oncomplete=()=>{connection.close();resolve(rows)};tx.onerror=()=>{connection.close();reject(tx.error)};};
            })""",db)
            assert len(rows)==1
            for value in rows[0]:
                for secret in [ACTOR,winner['clientId'],winner['entityId'],winner['operationId'],'SESION_INICIAR']:
                    assert secret not in value
            assert a.evaluate('f.privacy.inspectPending()')=={'present':True,'countKnown':False}
            assert a.evaluate('f.privacy.clearOwner()') is False
            a.evaluate('f.store.close();f.vault.destroy()')
            setup(a,db)
            assert a.evaluate('f.journal.readPending(f.target)')==winner
            print('EX93F_NATIVE_RELOAD_CIPHERTEXT_PASS: exact command recovered',flush=True)
            # Key rotation invalidates the original lease even with same phrase.
            assert a.evaluate("""async phrase=>{const lease=f.journal.acquireDispatchLease(f.target);
                f.vault.lock();await f.vault.unlock(phrase);
                try{lease.assertCurrent();return false}catch(e){return /KEY_RETIRED/.test(e.message)}}""",PHRASE)
            assert a.evaluate('f.journal.readPending(f.target)')==winner
            a.evaluate('f.setScope({authorized:false})')
            assert a.evaluate("""async()=>{try{await f.journal.readPending(f.target);return false}catch(e){return /ACCESS_RETIRED/.test(e.message)}}""")
            a.evaluate('f.setScope({authorized:true})')
            foreign=ctx.new_page();setup(foreign,db,OTHER)
            assert foreign.evaluate('f.journal.readPending(f.target)') is None
            assert foreign.evaluate('f.privacy.inspectPending()')=={'present':False,'countKnown':False}
            print('EX93F_NATIVE_OWNER_LEASE_PASS: authorization and owner isolation',flush=True)
            wrong=ctx.new_page();setup(wrong,db,ACTOR,'another synthetic recovery phrase only')
            assert wrong.evaluate("""async()=>{try{await f.journal.readPending(f.target);return false}catch(e){return /AUTHENTICATION_FAILED/.test(e.message)}}""")
            assert b.evaluate('f.journal.readPending(f.target)')==winner
            print('EX93F_NATIVE_WRONG_KEY_PASS: ciphertext retained',flush=True)
            ctx.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
