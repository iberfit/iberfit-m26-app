"""Real shell controller + native disclosures in isolated Chromium, synthetic state.
Module specifiers are remapped to local blobs. No server, auth or network."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, re, sys
root=Path.cwd().resolve()
out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-disclosure-workspace')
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
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in [390,1440]:
        page=browser.new_page(viewport={'width':width,'height':844},reduced_motion='reduce',service_workers='block')
        page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>')
        page.evaluate('''async ({modules,controller,production})=>{
          const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));
          const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);
          const {createShellController}=await import(controller),{createProductionState}=await import(production);
          const base=createProductionState();const clients=['a','b'].map(id=>({id,name:'Cliente QA',modality:'hibrido',serviceKind:'training',trainingServiceStatus:'active'}));
          let state=createProductionState({...base,identity:{id:'actor-a',role:'coach',name:'Coach QA'},hydration:{status:'ready'},activeArea:'expediente',selectedClientId:'a',collections:{...base.collections,clients}});
          let revision=0,listener;
          const root=document.querySelector('#app');
          const store={getState:()=>state,subscribe(fn){listener=fn;return ()=>{};},navigate(){},selectClient(){}};
          const shell=createShellController({root,store,renderRoute:()=>`<section><details id="ae360-proof"><summary>Detalle de prueba</summary><p>Revision ${revision}</p></details></section>`});
          shell.mount();
          window.detail=()=>document.querySelector('#ae360-proof');
          window.update=(patch={},bump=true)=>{state={...state,...patch};if(bump)revision++;shell.render();};
          window.switchActor=()=>update({identity:{...state.identity,id:'actor-b'}},false);
          window.destroyShell=()=>shell.destroy();
        }''',dict(modules=modules,controller=controller,production=production))
        # Native summary keyboard toggling, then actual shell replacement.
        summary=page.locator('#ae360-proof > summary');summary.focus();summary.press('Enter')
        assert page.evaluate('detail().open')
        page.evaluate('update()');assert page.evaluate('detail().open && detail().querySelector("summary").getAttribute("aria-expanded")==="true"')
        page.evaluate('update({selectedClientId:"b"})');assert not page.evaluate('detail().open')
        summary.focus();summary.press('Enter');assert page.evaluate('detail().open')
        page.evaluate('update({activeArea:"iri"})');assert not page.evaluate('detail().open')
        summary.focus();summary.press('Enter');assert page.evaluate('detail().open')
        page.evaluate('window.prior=detail();switchActor()');assert page.evaluate('!detail().open && detail()!==prior')
        page.evaluate('destroyShell()');assert not errors,errors
        results.append({'width':width,'sameWorkspace':True,'clientChange':True,'routeChange':True,'actorChange':True,'pageErrors':errors});page.close()
    browser.close()
(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps({'widths':len(results),'scenarios':len(results)*4,'pageErrors':sum(len(x['pageErrors']) for x in results),'localModules':len(modules)}))
