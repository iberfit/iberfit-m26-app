"""Isolated browser exercise for authenticated-route controls; synthetic RPC only."""
import json, os, re, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
MODULES=[('free-activity.js',['FREE_ACTIVITY_SPORTS','validateFreeActivityCheckpoint']),('free-activity-history-sync.js',['FREE_ACTIVITY_SYNC_PURPOSE','createFreeActivityHistorySync']),('free-activity-coach-history.js',['FREE_ACTIVITY_COACH_PURPOSE','freeActivityCoachHistoryRequest','verifyFreeActivityCoachHistory']),('free-activity-coach-reader.js',['createFreeActivityCoachReader']),('free-activity-coach-panel.js',['createFreeActivityCoachPanel']),('free-activity-supabase.js',['createFreeActivitySupabase']),('free-activity-sharing-route.js',['createFreeActivitySharingRoute','freeActivitySharingHost'])]
SCRIPT='''
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const runtime={enabled:true,host:'m26-canary.iberfit.cl',qaOnly:true,canary:true,projectRef:'gjztkdwfmunnzhtvxrsu',url:'https://gjztkdwfmunnzhtvxrsu.supabase.co',publishableKey:'synthetic-public-key'};
const owner={role:'client',actorId:id(1),clientId:id(2),lease:{}};const coach={...owner,role:'coach',actorId:id(3),lease:{}};const recipient={assignmentId:id(4),coachId:coach.actorId,displayName:'Coach sintético'};
let auth=owner,notify,allowed=false,revision=1,calls=[];
const grant=()=>({purpose:FREE_ACTIVITY_COACH_PURPOSE,clientId:owner.clientId,coachId:coach.actorId,assignmentId:recipient.assignmentId,assignmentRevision:7,allowed,revision});
const fetchImpl=async(_url,options)=>{const {p_operation:op,p_request:r}=JSON.parse(options.body);calls.push(op);let result;if(op==='recipients')result={clientId:auth.clientId,recipients:[recipient]};else if(op==='grant')result=grant();else if(op==='set-grant'){if(r.expectedCoachId!==coach.actorId||r.expectedAssignmentRevision!==7||r.expectedRevision!==revision)throw Error('CAS');allowed=r.allowed;revision++;result=grant();}else if(op==='coach-history'&&allowed){result={schema:'iberfit.free-activity.coach-summary-page.v2',coachId:coach.actorId,clientId:r.clientId,assignmentId:r.assignmentId,purpose:r.purpose,consentRevision:r.consentRevision,rows:[{activityId:id(8),origin:'self-recorded',sport:'walking',endedAt:1700000000000,activeMs:120000,distanceMeters:200,gpsPartial:false}],nextCursor:null,overview:{fromMs:1700000000000-2419200000,toMs:1700000000000,sports:[{sport:'walking',count:1,activeMs:120000}]}};}else throw Error('DENIED');return new Response(JSON.stringify(result),{status:200});};
const root=document.querySelector('#root');root.innerHTML=freeActivitySharingHost();
const route=createFreeActivitySharingRoute({root,runtime,getScope:()=>auth,subscribeScope:fn=>{notify=fn;return()=>{};},getToken:async()=> 'synthetic-token',ensureCoachAssurance:async()=>{},fetchImpl});
window.toCoach=()=>{auth=coach;notify();};window.toOwner=()=>{auth=owner;notify();};window.probe=()=>calls;window.ready=true;
'''
def main():
    out=Path(os.environ.get('CL360_EVIDENCE_DIR',tempfile.mkdtemp(prefix='cl360-sharing-')));out.mkdir(parents=True,exist_ok=True)
    bundle=''
    for name,exports in MODULES:
        code=(ROOT/'src/m26/activities'/name).read_text();code=re.sub(r'^import .*?;\s*$','',code,flags=re.M);code=re.sub(r'^export ','',code,flags=re.M)
        bundle+='const {'+','.join(exports)+'}=(()=>{'+code+'\nreturn {'+','.join(exports)+'};})();\n'
    css=(ROOT/'src/m26/rc44/rc44.css').read_text().split('/* CL360: consent and professional activity on the authenticated QA routes. */')[-1]
    html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#f5f5f0;color:#13221c;font:16px system-ui}main{max-width:820px;margin:auto;padding:12px;box-sizing:border-box}button{font:inherit;padding:8px 12px}'+css+'</style><main id="root"></main><script>'+bundle+SCRIPT+'</script></html>'
    result=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'],timeout=8000)
        for w,h in [(320,680),(390,844),(768,1024),(1366,900)]:
            ctx=browser.new_context(viewport={'width':w,'height':h});page=ctx.new_page();page.set_default_timeout(4000);errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.on('dialog',lambda d:d.accept());page.set_content(html);page.wait_for_function('window.ready===true')
            assert page.evaluate('window.probe().length')==0
            page.get_by_role('button',name='Consultar permisos').click();page.get_by_role('button',name='Revisar permiso').click();page.get_by_role('button',name='Autorizar acceso').click();expect(page.get_by_text('Acceso autorizado.',exact=True)).to_be_visible()
            if w==390:page.screenshot(path=str(out/'consent.png'),full_page=True)
            page.evaluate('window.toCoach()');page.get_by_role('button',name='Consultar actividades compartidas').click();expect(page.get_by_text('Caminata',exact=True).last).to_be_visible();expect(page.get_by_text('Últimos 28 días',exact=True)).to_be_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            if w==390:page.screenshot(path=str(out/'coach.png'),full_page=True)
            page.evaluate('window.toOwner()');expect(page.get_by_text('Caminata',exact=True)).to_have_count(0);page.get_by_role('button',name='Consultar permisos').click();page.get_by_role('button',name='Revisar permiso').click();page.get_by_role('button',name='Retirar acceso').click();expect(page.get_by_text('Acceso retirado.',exact=True)).to_be_visible();page.evaluate('window.toCoach()');page.get_by_role('button',name='Consultar actividades compartidas').click();expect(page.get_by_text('El cliente no ha autorizado estos resúmenes.',exact=True)).to_be_visible();assert not errs,errs
            result.append({'viewport':f'{w}x{h}','authorize_revoke':True,'coach_demand':True,'selection_clears':True,'no_overflow':True,'synthetic_rpc':True});ctx.close()
        browser.close()
    (out/'results.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))
if __name__=='__main__':main()
