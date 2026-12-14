"""Offline Chromium interaction audit of the actual motion and route modules.
Synthetic DOM only; does not exercise authenticated shell or physical devices.
"""
from playwright.sync_api import sync_playwright
from pathlib import Path
import base64, json, sys
root=Path.cwd(); target=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-motion-audit');target.mkdir(parents=True,exist_ok=True)
def module(path):
    return 'data:text/javascript;base64,'+base64.b64encode((root/path).read_bytes()).decode()
urls=[module('src/m26/motion/motion-controller.js'),module('src/m26/experience/route-view-transitions.js')]
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(service_workers='block',reduced_motion='no-preference')
    page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
    errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    for width in [320,390,820,1440,1920]:
        page.set_viewport_size({'width':width,'height':800})
        page.emulate_media(reduced_motion='no-preference')
        page.set_content('<main id="root"><div id="status" class="m26-sync-banner" role="status">Sincronización pendiente</div><div id="hidden" hidden><p class="m26-sync-banner">No visible</p></div><div id="grid" data-client-grid>Resultados</div><button id="action">Continuar</button></main>')
        page.evaluate('''async urls=>{window.motion=await import(urls[0]);window.routes=await import(urls[1]);}''',urls)
        result=page.evaluate('''async()=>{
            const status=document.querySelector('#status'),grid=document.querySelector('#grid');
            const s=motion.animateM26Node(status,'status');
            const a=s.animation;a.pause();let opacity=[];
            for(const time of [0,25,100,199]){a.currentTime=time;opacity.push(Number(getComputedStyle(status).opacity));}
            motion.cancelM26NodeAnimation(status);
            const f=motion.animateM26Node(grid,'filter');f.animation.pause();f.animation.currentTime=0;
            const filterOpacity=Number(getComputedStyle(grid).opacity);
            motion.cancelM26NodeAnimation(grid);
            const hidden=motion.animateM26Node(document.querySelector('#hidden p'),'status');
            let nativeCallback,commits=0,skipped=0;
            const doc={startViewTransition(cb){nativeCallback=cb;return {finished:new Promise(()=>{}),skipTransition(){skipped++;}};}};
            routes.runRouteViewTransition(()=>{commits++;document.querySelector('#action').textContent='Ruta aplicada';},{documentLike:doc,windowLike:window,maxDurationMs:120});
            await new Promise(resolve=>setTimeout(resolve,180));nativeCallback();nativeCallback();
            return {opacity,filterOpacity,hiddenReason:hidden.reason,commits,skipped,routeText:document.querySelector('#action').textContent};
        }''')
        assert result['opacity']==[1,1,1,1] and result['filterOpacity']>=0.95 and result['hiddenReason']=='target_hidden',result
        assert result['commits']==1 and result['skipped']==1 and result['routeText']=='Ruta aplicada',result
        page.emulate_media(reduced_motion='reduce')
        reduced=page.evaluate('''()=>{let commits=0;const result=motion.animateM26Node(document.querySelector('#status'),'status');const transition=routes.runRouteViewTransition(()=>commits++,{documentLike:document,windowLike:window});return {reason:result.reason,commits,nativeBypassed:transition===null};}''')
        assert reduced=={'reason':'reduced_motion','commits':1,'nativeBypassed':True},reduced
        results.append({'width':width,'normal':result,'reduced':reduced})
    assert not errors,errors
    browser.close()
(target/'results.json').write_text(json.dumps({'cases':len(results)*2,'results':results,'page_errors':errors},ensure_ascii=False,indent=2))
print(json.dumps({'cases':len(results)*2,'page_errors':len(errors)}))
