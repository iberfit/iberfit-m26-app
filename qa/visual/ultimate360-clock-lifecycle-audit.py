"""Offline real DOM/controller timer lifecycle audit. Synthetic fixture and deterministic clock; no authentication."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, re, sys, subprocess, base64, mimetypes
root=Path.cwd().resolve()
out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ultimate360-clock-lifecycle')
out.mkdir(parents=True,exist_ok=True)
modules={}
pattern=re.compile(r'''(\b(?:from\s*|import\s*(?:\(\s*)?))(['"])(\.{1,2}/[^'"\n]+)\2''')
def gather(path):
    path=path.resolve(); key='@local/'+path.relative_to(root).as_posix()
    if key in modules:return key
    modules[key]=''
    def replace(match):
        dep=(path.parent/match[3]).resolve()
        if not dep.is_relative_to(root) or not dep.is_file():return match[0]
        return match[1]+match[2]+gather(dep)+match[2]
    modules[key]=pattern.sub(replace,path.read_text()).replace("import.meta.url",json.dumps("https://offline.invalid/"+path.relative_to(root).as_posix()))
    return key
controller=gather(root/'src/m26/workflows/session-controller.js')
renderer=gather(root/'src/m26/workflows/session-ui.js')
translation=gather(root/'src/m26/ui/i18n-surface.js')
idx=(root/'public/m26/index.html').read_text()
hrefs=re.findall(r'<link rel="stylesheet" (?:data-)?href="([^"]+)"',idx)
adaptive='/src/m26/design/adaptive-layout.css'
if adaptive not in hrefs:hrefs.insert(hrefs.index('/src/m26/design/signature-ux-v2.css'),adaptive)
css=[]
for href in hrefs:
    f=root/href.lstrip('/');f=f if f.is_file() else root/'public'/href.lstrip('/')
    css.append('<style>'+f.read_text()+'</style>')
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    for role in (sys.argv[2].split(',') if len(sys.argv)>2 else ['client','coach']):
        payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-live-fixture.mjs',role,'strength','rest'],text=True))
        page=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block')
        page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'<div id="app"></div></html>')
        page.evaluate('''async ({modules,controller,renderer,translation})=>{
          const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));
          const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);
          const {createSessionController}=await import(controller),{renderGuidedExecution}=await import(renderer),{applyIberfitSurfaceTranslations}=await import(translation);
          window.runCase=async ({payload,width})=>{
            const root=document.querySelector('#app');root.dataset.m26Layout=payload.layout[String(width)];root.dataset.m26Input=width<1180?'touch':'pointer';root.innerHTML=payload.shell;
            const execution=structuredClone(payload.execution),session=payload.session,exercise=payload.exercise,role=payload.role;
            const catalog={get:id=>id===exercise.id?exercise:null,search:()=>[exercise]};
            const context={execution,session,catalog,actor:{role,userId:'synthetic-user',clientId:execution.clientId}};
            let now=Date.parse(execution.restUntil)-60000;const originalNow=Date.now;Date.now=()=>now;
            const lifecycle=new EventTarget(),visibility=new EventTarget();visibility.visibilityState='visible';
            let id=0,intervals=new Map(),renders=0;const clock={setInterval(fn){intervals.set(++id,fn);return id;},clearInterval(id){intervals.delete(id);}};
            const haptics=[];const listen=event=>haptics.push(event.detail.kind);root.addEventListener('m26:session-haptic',listen);
            const countdown=()=>root.querySelector('[data-session-rest-countdown-value]');
            const controller=createSessionController({root,getContext:()=>context,render:()=>{renders++;const old=root.querySelector('[data-session-live-state]');if(old){old.outerHTML=renderGuidedExecution({execution,session,catalog,role});applyIberfitSurfaceTranslations(root);}},liveTelemetryController:{start:async()=>{},pause:async()=>{},resume:async()=>{},stop:async()=>{}},lifecycleTarget:lifecycle,visibilityTarget:visibility,clockTarget:clock});
            const emit=(target,type)=>target.dispatchEvent(new Event(type));
            const check=(test,label)=>{if(!test)throw Error(label);};
            try{
              controller.mount();check(intervals.size===1,'initial interval');check(countdown().textContent==='60 s','initial countdown');
              const stale=[...intervals.values()][0],position=execution.setIndex;const node=countdown();
              emit(lifecycle,'pagehide');check(intervals.size===0,'pagehide interval stopped');now+=60000;
              stale();check(node.textContent==='60 s','stale callback untouched');
              emit(root,'m26:shell-rendered');emit(visibility,'visibilitychange');check(intervals.size===0,'no rearm');
              await new Promise(r=>setTimeout(r,70));check(execution.setIndex===position,'no suspended advancement');
              emit(lifecycle,'pageshow');check(intervals.size===1,'one resumed interval');check(node.textContent==='0 s','resumed deadline truth');
              check(root.querySelector('[data-session-rest-phase-label]').textContent==='Serie registrada','semantic expiry');
              check(!root.querySelector('[data-session-rest-expired]').hidden,'visible expiry notice');check(haptics.length===0,'no replayed haptic');
              node.textContent='preserved';stale();check(node.textContent==='preserved','stale callback fenced after resume');
              [...intervals.values()][0]();check(node.textContent==='0 s','current callback refreshes');
              if(role==='client'){
                check(execution.setIndex===position&&renders===0,'client remains manual');check(root.querySelector('[data-session-rest-focus] [data-session-action="next"]').getBoundingClientRect().height>=40,'manual action reachable');
              }else{await new Promise(r=>setTimeout(r,100));check(execution.setIndex===position+1&&renders===1,'coach advances once after resume');}
              check(document.documentElement.scrollWidth<=width+1,'horizontal overflow');
              return {role,width,renders,advance:execution.setIndex-position,haptics:haptics.length};
            }finally{controller.destroy();root.removeEventListener('m26:session-haptic',listen);Date.now=originalNow;}
          };
        }''',dict(modules=modules,controller=controller,renderer=renderer,translation=translation))
        for width in ([int(v) for v in sys.argv[3].split(',')] if len(sys.argv)>3 else [320,390,768,1440]):
            page.set_viewport_size({'width':width,'height':844})
            result=page.evaluate('args=>runCase(args)',dict(payload=payload,width=width))
            assert not errors,errors
            if width in [390,1440]:
                page.screenshot(path=str(out/f'{role}-{width}-resumed.png'),timeout=5000,animations='disabled')
            results.append(dict(result,errors=list(errors)));(out/'results.json').write_text(json.dumps(results,indent=2));print(role,width,'OK',flush=True)
        page.close()
    browser.close()
print(json.dumps({'cases':len(results)}))
