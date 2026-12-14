"""Offline real-renderer wayfinding audit with local assets, no authenticated data."""
from pathlib import Path
import json,sys,subprocess
exec(Path('qa/visual/ae360-craft-audit.py').read_text().split('with sync_playwright() as p:')[0])
phase=sys.argv[2] if len(sys.argv)>2 else 'after'
# Use the same runtime translation pass as the app, not only fixture metadata.
modules={}
pattern=re.compile(r'''(\b(?:from\s*|import\s*(?:\(\s*)?))(['"])(\.{1,2}/[^'"\n]+)\2''')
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
roles={'client':('hoy','.m26-client-home-compass'), 'coach':('hoy','.m26-coach-home-quick'), 'admin':('admin-inicio','.m26-signature-admin-next')}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(reduced_motion='reduce',service_workers='block');page.route('**/*',lambda r:r.abort());page.set_content('<html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>');out=[]
 page.evaluate('''async ({modules,translator})=>{const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);const m=await import(translator);window.translateHome=(language)=>m.applyIberfitSurfaceTranslations(document.querySelector('#app'),{language});}''',dict(modules=modules,translator=translator))
 for role,(area,selector) in roles.items():
  for language in ['es','en','fr','pt']:
   payload=json.loads(subprocess.check_output(['node','qa/visual/ae01-render-local.mjs',role,area,'--json','--language='+language],text=True));assert payload['routeAllowed'] and payload['actualArea']==area
   for w in [320,390,768,1440]:
    page.set_viewport_size({'width':w,'height':844});page.evaluate('''({body,layout,w})=>{document.body.innerHTML='<div id="app"></div>';let a=document.getElementById('app');a.dataset.m26Layout=layout;a.dataset.m26Input=w<1180?'touch':'pointer';a.innerHTML=body;for(let e of document.querySelectorAll('.m26-shell *'))if(getComputedStyle(e).contentVisibility==='auto')e.style.contentVisibility='visible';}''',dict(body=markup_assets(payload['shell']),layout=payload['layout'][str(w)],w=w));page.evaluate('language=>translateHome(language)',language);page.evaluate('document.fonts.ready')
    region=page.locator(selector);assert region.count()==1,(role,language,w)
    data=region.evaluate('''r=>{const box=e=>{const z=e.getBoundingClientRect(),s=getComputedStyle(e);return {text:e.textContent.trim(),font:parseFloat(s.fontSize),line:parseFloat(s.lineHeight),width:e.clientWidth,scroll:e.scrollWidth,height:z.height,rectWidth:z.width,visible:e.checkVisibility({checkVisibilityCSS:true}),tag:e.tagName,align:s.textAlign,textX:(()=>{const range=document.createRange();range.selectNodeContents(e);return range.getBoundingClientRect().left})()}};return {viewport:document.documentElement.scrollWidth,region:box(r),buttons:[...r.querySelectorAll('button')].map(box),labels:[...r.querySelectorAll('strong,small,h2,h3,p')].filter(e=>e.textContent.trim()&&e.checkVisibility({checkVisibilityCSS:true})).map(box)}}''')
    assert data['viewport']<=w+1 and data['region']['scroll']<=data['region']['width']+1,(role,language,w,data)
    assert all(x['height']>=44 and x['rectWidth']>=44 and x['visible'] for x in data['buttons']),(role,language,w,data)
    if phase=='after':
     assert all(x['font']>=12 for x in data['labels']),(role,language,w,data)
     assert all(x['scroll']<=x['width']+1 for x in data['labels'] if x['width']>0),(role,language,w,data)
     if role=='client':
      assert data['labels'][0]['font']>=13,(role,language,w,data)
      axes=region.evaluate('''r=>[...r.querySelectorAll('button')].map(b=>{const x=e=>{const range=document.createRange();range.selectNodeContents(e);return range.getClientRects()[0].left};return Math.abs(x(b.querySelector('strong'))-x(b.querySelector('small')))})''')
      assert all(delta<=1 for delta in axes),(role,language,w,axes)
      data['textAxisDeltas']=axes
      expected={'es':'Entreno','en':'Workout','fr':'Séance','pt':'Treino'}[language]
      assert region.locator('button strong').first.inner_text()==expected,(role,language,w,expected)
     if role=='admin':
      expected={'es':'Ver equipo','en':'View team','fr':'Voir l’équipe','pt':'Ver equipa'}[language]
      assert region.locator('button').first.inner_text().strip()==expected,(role,language,w,expected)
    out.append(dict(role=role,language=language,width=w,**data));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
    if language=='es' and w in [390,1440]:region.screenshot(path=str(target/f'{role}-{w}.png'),animations='disabled')
   print(role,language,'4 cases',flush=True)
 b.close()
print(json.dumps({'cases':len(out),'labels':sum(len(x['labels']) for x in out),'buttons':sum(len(x['buttons']) for x in out)},ensure_ascii=False))
