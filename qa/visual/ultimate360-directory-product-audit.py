"""Real offline shell, populated synthetic directory, native details and workflow controller."""
from pathlib import Path
import json,sys,subprocess
exec(Path('qa/visual/ae360-craft-audit.py').read_text().split('with sync_playwright() as p:')[0])
modules={};pattern=re.compile(r'''(\b(?:from\s*|import\s*(?:\(\s*)?))(['"])(\.{1,2}/[^'"\n]+)\2''')
def gather(path):
 path=path.resolve();key='@local/'+path.relative_to(root.resolve()).as_posix()
 if key in modules:return key
 modules[key]=''
 def replace(match):
  dep=(path.parent/match[3]).resolve()
  if not dep.is_relative_to(root.resolve()) or not dep.is_file():return match[0]
  return match[1]+match[2]+gather(dep)+match[2]
 modules[key]=pattern.sub(replace,path.read_text()).replace('import.meta.url',json.dumps('https://offline.invalid/'+path.relative_to(root.resolve()).as_posix()))
 return key
controller=gather(root/'src/m26/app/workflow-controller.js');translator=gather(root/'src/m26/ui/i18n-surface.js')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(reduced_motion='reduce',service_workers='block');page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort());errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content('<html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>');out=[]
 page.evaluate('''async ({modules,controller,translator})=>{const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);const m=await import(controller),t=await import(translator);window.mountDirectory=(language)=>{const root=document.querySelector('#app');const state={identity:{id:'actor',role:'coach'},activeArea:'clientes',collections:{clients:[]}};t.applyIberfitSurfaceTranslations(root,{language});window.ctrl=m.createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async()=>{throw Error('unexpected remote write')}},catalog:{list:()=>[],count:0}});ctrl.mount();};}''',dict(modules=modules,controller=controller,translator=translator))
 for lang in ['es','en','fr','pt']:
  payload=json.loads(subprocess.check_output(['node','qa/visual/ae01-render-local.mjs','coach','clientes','--json','--scenario=directory-rich','--language='+lang],text=True));assert payload['routeAllowed'] and payload['actualArea']=='clientes'
  for w in [320,390,768,1440]:
   page.set_viewport_size({'width':w,'height':844});page.evaluate('''({body,layout,w})=>{window.ctrl?.destroy();document.body.innerHTML='<div id="app"></div>';let a=document.getElementById('app');a.dataset.m26Layout=layout;a.dataset.m26Input=w<1180?'touch':'pointer';a.innerHTML=body;scrollTo(0,0)}''',dict(body=markup_assets(payload['shell']),layout=payload['layout'][str(w)],w=w));page.evaluate('language=>mountDirectory(language)',lang);page.evaluate('document.fonts.ready')
   onboarding=page.locator('#m26-directory-onboarding');priority=page.locator('#m26-directory-priorities');views=page.locator('#m26-directory-views');search=page.locator('[data-client-search]');empty=page.locator('[data-client-search-empty]');grid=page.locator('[data-client-grid]')
   assert priority.count()==1 and views.count()==1 and not priority.get_attribute('open') and not views.get_attribute('open')
   assert priority.locator('.m26-followup-row').count()==25 and grid.locator('[data-client-text]').count()==25
   assert not priority.locator('.m26-followup-row').first.is_visible()
   positions=page.evaluate('''()=>{const q=s=>document.querySelector(s),r=e=>e.getBoundingClientRect();const controls=r(q('.m26-client-controls')),results=r(q('.m26-directory-results'));return {width:document.documentElement.scrollWidth,delta:results.top-controls.bottom,summaryHeights:[...document.querySelectorAll('.m26-directory-disclosure-summary')].map(x=>r(x).height),summaryFont:[...document.querySelectorAll('.m26-directory-disclosure-summary strong')].map(x=>parseFloat(getComputedStyle(x).fontSize))}}''')
   assert positions['width']<=w+1 and 0<=positions['delta']<=64 and min(positions['summaryHeights'])>=44 and min(positions['summaryFont'])>=15,(lang,w,positions)
   if lang=='es' and w in [390,1440]:page.screenshot(path=str(target/f'directory-{w}.png'),animations='disabled')
   priority.locator('summary').focus();priority.locator('summary').press('Enter');assert priority.locator('.m26-followup-row').first.is_visible();priority.locator('summary').press('Enter');assert not priority.locator('.m26-followup-row').first.is_visible()
   views.locator('summary').focus();views.locator('summary').press('Enter');assert views.locator('[data-coach-save-view]').is_visible();views.locator('summary').press('Enter')
   if onboarding.count():
    onboarding.locator('summary').focus();onboarding.locator('summary').press('Enter');assert onboarding.locator('[name=name]').is_visible();onboarding.locator('summary').press('Enter')
   search.fill('zzzzzzzzzz');page.wait_for_function('()=>!document.querySelector("[data-client-search-empty]").hidden');assert empty.is_visible();assert grid.locator('[data-client-text]:visible').count()==0
   empty.locator('button').click();page.wait_for_function('()=>document.querySelector("[data-client-search-empty]").hidden');assert grid.locator('[data-client-text]:visible').count()==25
   search.fill('Álvaro');page.wait_for_function('()=>document.querySelectorAll("[data-client-grid] [data-client-text]:not([hidden])").length===1');assert grid.locator('[data-client-text]:visible').count()==1;assert 'Álvaro Contreras' in grid.locator('[data-client-text]:visible').inner_text()
   out.append(dict(language=lang,viewport=w,**positions,actions='native keyboard, search, no match, clear, exact match'))
   (target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2));print(lang,w,flush=True)
 b.close()
assert not errors,errors
print(json.dumps({'cases':len(out),'pageErrors':errors}))
