"""Offline real agenda route, synthetic appointments, real style and translations."""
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
translator=gather(root/'src/m26/ui/i18n-surface.js')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(reduced_motion='reduce',service_workers='block');page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort());errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content('<html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>');out=[]
 page.evaluate('''async ({modules,translator})=>{const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);const t=await import(translator);window.translateAgenda=language=>t.applyIberfitSurfaceTranslations(document.querySelector('#app'),{language});}''',dict(modules=modules,translator=translator))
 for lang in ['es','en','fr','pt']:
  payload=json.loads(subprocess.check_output(['node','qa/visual/ultimate360-sport-agenda-fixture.mjs',lang],text=True))
  for w in [320,390,768,1440]:
   page.set_viewport_size({'width':w,'height':844});page.evaluate('''({body,layout,w,lang})=>{document.documentElement.lang=lang;document.body.innerHTML='<div id="app"></div>';let a=document.getElementById('app');a.dataset.m26Layout=layout;a.dataset.m26Input=w<1180?'touch':'pointer';a.innerHTML=body;translateAgenda(lang);scrollTo(0,0)}''',dict(body=markup_assets(payload['shell']),layout=payload['layout'][str(w)],w=w,lang=lang));page.evaluate('document.fonts.ready')
   info=page.evaluate('''()=>{const g=document.querySelector('.m30-agenda-decision-metrics'),items=[...g.children],r=e=>e.getBoundingClientRect();return {width:document.documentElement.scrollWidth,gridWidth:r(g).width,count:items.length,labels:items.map(x=>parseFloat(getComputedStyle(x.querySelector('small')).fontSize)),overflow:items.some(x=>x.scrollWidth>x.clientWidth+1),bottomAligned:Math.abs(r(items[4]).right-r(g).right)<2,nightToday:!!document.querySelector('[data-coach-agenda-group="today"] [data-appointment-card="night"]'),cards:document.querySelectorAll('[data-appointment-card]').length}}''')
   assert info['width']<=w+1 and info['count']==5 and min(info['labels'])>=12 and not info['overflow'] and info['bottomAligned'] and info['nightToday'] and info['cards']==4,(lang,w,info)
   history=page.locator('details[data-coach-agenda-group="history"]');summary=history.locator('summary');summary.focus();summary.press('Enter');assert history.get_attribute('open') is not None and history.locator('[data-appointment-card="history"]').is_visible();summary.press('Enter')
   if lang=='es' and w in [390,1440]:page.locator('.m30-agenda-decision-strip').screenshot(path=str(target/f'agenda-{w}.png'),animations='disabled')
   out.append(dict(language=lang,viewport=w,**info));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 b.close()
assert not errors,errors
print(json.dumps({'cases':len(out),'pageErrors':errors}))
