"""Actual professional shell keyboard focus, disclosure continuity and responsive lock. Synthetic state; no authentication or network."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, re, sys
root=Path.cwd().resolve()
out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ultimate360-navigation')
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
controller=gather(root/'src/m26/shell/shell-controller.js')
production=gather(root/'src/m26/production-state.js')
canonical=gather(root/'src/m26/canonical-store.js')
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
    for role in ['coach','admin']:
        page=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block')
        page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'<div id="app"></div>')
        page.evaluate('''async ({modules,controller,production,canonical,role})=>{
          const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));
          const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);
          const {createShellController}=await import(controller),{createProductionState}=await import(production),{createCanonicalStore}=await import(canonical);
          const base=createProductionState();const clients=['a','b'].map(id=>({id,name:'Cliente QA',modality:'hibrido',serviceKind:'training',trainingServiceStatus:'active'}));
          const initial=createProductionState({...base,identity:{id:'actor-a',role,name:'Profesional QA'},hydration:{status:'ready'},activeArea:role==='coach'?'clientes':'admin-inicio',selectedClientId:'a',collections:{...base.collections,clients}});
          const store=createCanonicalStore(initial);let revision=0;const root=document.querySelector('#app');
          const shell=createShellController({root,store,renderRoute:()=>`<section><h2>Prueba local</h2><p>Revision ${revision}</p></section>`});shell.mount();
          window.more=()=>document.querySelector('details.m26-mobile-more');
          window.refresh=()=>{revision++;shell.render();};
          window.route=()=>store.getNavigationSnapshot().activeArea;
          window.destroyShell=()=>shell.destroy();
        }''',dict(modules=modules,controller=controller,production=production,canonical=canonical,role=role))
        for width in [320,360,390,430,640,641,768,1024,1440]:
            page.set_viewport_size({'width':width,'height':844})
            page.wait_for_function(f'document.querySelector("#app").dataset.m26Layout === "{"compact-touch" if width<=640 else "medium-touch" if width<=1179 else "expanded-pointer"}"')
            menu=page.locator('details.m26-mobile-more');summary=menu.locator(':scope > summary')
            if not summary.is_visible():
              assert page.locator('.m26-sidebar').is_visible(),(role,width,'sidebar hidden')
              assert page.evaluate('!more().open && !document.querySelector(".m26-main").hasAttribute("inert")'),(role,width,'hidden lock')
              results.append(dict(role=role,width=width,sidebar=True,unlocked=True,cases=2,pageErrors=errors));print(role,width,'sidebar 2/2',flush=True)
              assert not errors,errors
              continue
            summary.focus();summary.press('Enter')
            assert page.evaluate('more().open'),(role,width,'open')
            focused=page.evaluate('document.activeElement.getAttribute("data-m26-area")')
            assert focused,(role,width,'visible keyboard destination')
            assert page.evaluate('''()=>{const b=document.activeElement;b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}'''),(role,width,'hit target')
            assert page.evaluate('document.querySelector(".m26-main").hasAttribute("inert")'),(role,width,'inert')
            page.evaluate('refresh()');assert page.evaluate('more().open && document.activeElement.getAttribute("data-m26-area")')==focused,(role,width,'focus after refresh')
            geometry=page.evaluate('''()=>{const m=more().querySelector('.m26-mobile-more-menu');const rows=[...m.querySelectorAll(':scope > .m26-nav-item')];return {rows:rows.length,minFont:Math.min(...rows.map(b=>parseFloat(getComputedStyle(b.querySelector('span')).fontSize))),minHeight:Math.min(...rows.map(b=>b.getBoundingClientRect().height)),horizontalOverflow:m.scrollWidth>m.clientWidth+1,allLeft:rows.every(b=>getComputedStyle(b).justifyContent==='flex-start')}}''')
            assert geometry['minFont']>=15 and geometry['minHeight']>=48 and not geometry['horizontalOverflow'] and geometry['allLeft'],(role,width,geometry)
            if width==390:menu.locator('.m26-mobile-more-menu').screenshot(path=str(out/f'{role}-390-open.png'),animations='disabled')
            page.keyboard.press('Escape');assert page.evaluate('!more().open && document.activeElement===more().querySelector("summary") && !document.querySelector(".m26-main").hasAttribute("inert")'),(role,width,'escape')
            summary.press('Enter');assert page.evaluate('more().open');page.set_viewport_size({'width':641 if width==640 else 1440,'height':844});page.wait_for_function('!more().open && !document.querySelector(".m26-main").hasAttribute("inert")',timeout=5000)
            assert not errors,errors
            results.append(dict(role=role,width=width,keyboard_open=True,hit_target=True,focus_refresh=True,escape=True,resize=True,geometry=geometry,cases=6,pageErrors=errors));print(role,width,'6/6',flush=True)
        page.evaluate('destroyShell()');page.close()
    browser.close()
(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps({'scenarios':sum(r['cases'] for r in results),'pageErrors':sum(len(r['pageErrors']) for r in results),'modules':len(modules)}))
