"""Actual shell and canonical store with native focused form across content and context changes. Synthetic records, no auth/network."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, re, sys
root=Path.cwd().resolve()
out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ultimate360-interaction-scope')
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
    for role in ['coach','client','admin']:
        page=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block')
        page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'<div id="app"></div>')
        page.evaluate('''async ({modules,controller,production,canonical,role})=>{
          const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));
          const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);
          const {createShellController}=await import(controller),{createProductionState}=await import(production),{createCanonicalStore}=await import(canonical);
          const base=createProductionState();const clients=['a','b'].map(id=>({id,name:'Cliente QA '+id,modality:'hibrido',serviceKind:'training',trainingServiceStatus:'active'}));
          const area=role==='coach'?'expediente':role==='admin'?'admin-inicio':'hoy';
          const initial=createProductionState({...base,identity:{id:'actor-a',role,name:'Usuario QA',...(role==='client'?{clientId:'a'}:{})},hydration:{status:'ready'},activeArea:area,selectedClientId:'a',collections:{...base.collections,clients}});
          const store=createCanonicalStore(initial);const root=document.querySelector('#app');let reads=0,revision=0,frame=0;
          root.addEventListener('m26:shell-rendered',()=>frame++);
          const shell=createShellController({root,store:{...store,getRenderSnapshot(){reads++;return store.getRenderSnapshot();}},renderRoute:(_,state)=>`<section><h2>Prueba local</h2><p id="owner">${state.identity.id}:${state.selectedClientId}:${state.activeArea}:${revision}</p><form><label for="edit">Edición de prueba</label><input id="edit" value="inicial"><label for="sel">Opción</label><select id="sel"><option>A</option><option>B</option></select></form></section>`});
          shell.mount();window.qa={role,initial,store,shell,get frame(){return frame},get reads(){return reads},reset(){store.reset(initial)},update(){revision++;store.acknowledge({id:'content-'+revision});},expire(){store.setHydrationFast('error',new Error('M26_SESSION_EXPIRED'));},change(){if(role==='client')store.navigateFast('informes');else store.selectClient('b');},roundtrip(){if(role==='client'){store.navigateFast('informes');store.navigateFast(area);}else{store.selectClient('b');store.selectClient('a');}}};
        }''',dict(modules=modules,controller=controller,production=production,canonical=canonical,role=role))
        for width in [320,390,768,1440]:
            page.set_viewport_size({'width':width,'height':844})
            page.evaluate('qa.reset()');page.locator('#edit').wait_for()
            field=page.locator('#edit');field.fill('Edición privada no enviada')
            before=page.evaluate('({frame:qa.frame,reads:qa.reads})')
            page.evaluate('qa.update()')
            assert field.input_value()=='Edición privada no enviada' and page.evaluate('document.activeElement.id')=='edit',(role,width,'ordinary refresh interrupted edit')
            assert page.evaluate('({frame:qa.frame,reads:qa.reads})')==before,(role,width,'unnecessary rendering or snapshot')
            page.evaluate('qa.change()')
            page.wait_for_function('document.querySelector("#edit")?.value === "inicial"')
            assert page.evaluate('qa.frame')==before['frame']+1,(role,width,'scope repaint')
            assert page.evaluate('document.activeElement.id')!='edit' and not page.locator('#app').get_attribute('data-m26-text-entry-active'),(role,width,'old focus')
            page.evaluate('qa.reset()');field.fill('Otra edición')
            before=page.evaluate('qa.frame');page.evaluate('qa.roundtrip()');page.wait_for_function('document.querySelector("#edit")?.value === "inicial"')
            assert page.evaluate('qa.frame')==before+1,(role,width,'roundtrip')
            # Native focus and independent form lease must both retire at expiry.
            page.locator('#sel').focus();page.evaluate('qa.expire()');page.wait_for_function('!document.querySelector("#edit")')
            assert not page.locator('#owner').count() and not page.locator('#app').get_attribute('data-m26-text-entry-active'),(role,width,'private DOM after expiry')
            assert not errors,errors
            results.append(dict(role=role,width=width,ordinaryEdit=True,zeroSnapshot=True,contextReplacement=True,roundtrip=True,authorizationLoss=True,pageErrors=errors.copy()));print(role,width,'5/5',flush=True)
            if width==390:page.screenshot(path=str(out/f'{role}-390-expired.png'),animations='disabled')
        page.evaluate('qa.shell.destroy()');page.close()
    browser.close()
(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps({'combinations':len(results),'checks':len(results)*5,'pageErrors':sum(len(r['pageErrors']) for r in results)}))
