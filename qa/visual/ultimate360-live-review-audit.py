"""Offline live renderer and quick-action proxy layout audit. Synthetic fixture, no authentication."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, re, sys, subprocess, base64, mimetypes
root=Path.cwd().resolve()
out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ultimate360-live-review')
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
focus=gather(root/'src/m26/ui/session-readiness.js')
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
    for role in ['client','coach']:
        payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-live-fixture.mjs',role,'strength','omitted'],text=True))
        page=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block')
        page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'<div id="app"></div></html>')
        page.evaluate('''async ({modules,focus,translation,role})=>{
          const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));
          const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);
          const {enhanceSessionFocus,teardownSessionFocus}=await import(focus),{applyIberfitSurfaceTranslations,iberfitSurfaceTranslate}=await import(translation);
          const root=document.querySelector('#app');window.renderCase=({shell,layout,language,width})=>{teardownSessionFocus({root});root.dataset.m26Layout=layout;root.dataset.m26Input=width<1180?'touch':'pointer';root.innerHTML=shell;document.documentElement.lang=language;applyIberfitSurfaceTranslations(root,{language});enhanceSessionFocus({root,viewModel:{identity:{role},activeArea:'sesion'}});applyIberfitSurfaceTranslations(root,{language});return iberfitSurfaceTranslate('Conservar omisión y continuar',{language});};
        }''',dict(modules=modules,focus=focus,translation=translation,role=role))
        for language in ['es','en','fr','pt']:
            for width in [320,390,768,1440]:
                page.set_viewport_size({'width':width,'height':844})
                expected=page.evaluate('args=>renderCase(args)',dict(shell=payload['shell'],layout=payload['layout'][str(width)],language=language,width=width))
                panel=page.locator('[data-session-omitted-review]');button=panel.locator('[data-session-action="next"]');proxy=page.locator('.m27-session-focus-primary')
                assert panel.count()==1 and button.inner_text()==expected,(role,language,width,button.inner_text(),expected)
                assert proxy.get_attribute('data-session-focus-target')=='[data-session-action="next"]' and proxy.inner_text()==expected,(role,language,width,'dock')
                assert panel.locator('[data-m26-user-content]').inner_text()=='Descanso acordado con el entrenador'
                assert page.locator('[data-session-focus-target]').evaluate_all("els=>els.filter(e=>e.dataset.sessionFocusTarget.includes('repeat-previous-set')).length")==0
                assert button.bounding_box()['height']>=47.9,(role,language,width,'target')
                assert page.evaluate('document.documentElement.scrollWidth')<=width+1,(role,language,width,'overflow')
                if language=='es' and width in [390,1440]:
                    panel.screenshot(path=str(out/f'{role}-{width}-omission.png'),timeout=5000)
                assert not errors,errors
                results.append(dict(role=role,language=language,width=width,primary=expected,errors=errors));(out/'results.json').write_text(json.dumps(results,indent=2));print(role,language,width,'OK',flush=True)
        page.close()
    browser.close()
print(json.dumps({'cases':len(results)}))
