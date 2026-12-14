"""Offline real-renderer wayfinding audit with local assets, no authenticated data."""
from pathlib import Path
import json,sys,subprocess
exec(Path('qa/visual/ae360-craft-audit.py').read_text().split('with sync_playwright() as p:')[0])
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
roles={'client':('hoy','.m26-client-home-primary-zone'),'coach':('hoy','.m26-coach-home-command'),'admin':('admin-inicio','.m30-admin-command-route>.m26-admin-hero')}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(reduced_motion='reduce',service_workers='block');page.route('**/*',lambda r:r.abort());errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content('<html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>');out=[]
 page.evaluate('''async ({modules,translator})=>{const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);const m=await import(translator);window.translateHome=(language)=>m.applyIberfitSurfaceTranslations(document.querySelector('#app'),{language});}''',dict(modules=modules,translator=translator))
 for role,(area,selector) in roles.items():
  if len(sys.argv)>2 and role!=sys.argv[2]:continue
  scenario=sys.argv[3] if len(sys.argv)>3 else 'default'
  for language in ['es','en','fr','pt']:
   payload=json.loads(subprocess.check_output(['node','qa/visual/ae01-render-local.mjs',role,area,'--json','--language='+language,'--scenario='+scenario],text=True));assert payload['routeAllowed'] and payload['actualArea']==area
   for w in [320,390,768,1440]:
    page.set_viewport_size({'width':w,'height':844});page.evaluate('''({body,layout,w})=>{document.body.innerHTML='<div id="app"></div>';let a=document.getElementById('app');a.dataset.m26Layout=layout;a.dataset.m26Input=w<1180?'touch':'pointer';a.innerHTML=body;scrollTo(0,0)}''',dict(body=markup_assets(payload['shell']),layout=payload['layout'][str(w)],w=w));page.evaluate('language=>translateHome(language)',language);page.evaluate('document.fonts.ready');region=page.locator(selector).first
    data=region.evaluate('''(r,role)=>{const f=e=>{const s=getComputedStyle(e),b=e.getBoundingClientRect();return {text:e.textContent.trim(),font:parseFloat(s.fontSize),height:b.height,width:b.width,client:e.clientWidth,scroll:e.scrollWidth,top:b.top,bottom:b.bottom,color:s.color,border:s.borderTopColor,background:s.backgroundColor}};let main=role==='admin'?document.querySelector('.m26-signature-admin-next'):r;const hero=document.querySelector('.m26-client-home-hero');const actions=[...main.querySelectorAll('button')].filter(e=>e.checkVisibility({checkVisibilityCSS:true}));return {viewport:document.documentElement.scrollWidth,region:f(r),primary:f(main),buttons:actions.map(f),labels:[...r.querySelectorAll('p,h2,strong,small')].filter(e=>e.checkVisibility({checkVisibilityCSS:true})&&e.textContent.trim()).map(f),hero:hero?{height:hero.getBoundingClientRect().height,minHeight:getComputedStyle(hero).minHeight}:null,watermark:getComputedStyle(r,'::before').content,brandImages:r.querySelectorAll('img.m26-signature-mark').length,coachFacts:role==='coach'?document.querySelector('.m26-coach-home-glance').textContent.trim():null,duplicate:role==='coach'?Array.from(r.querySelectorAll('.m26-coach-home-command-actions *')).some(e=>e.textContent.trim()===r.querySelector('.m26-eyebrow').textContent.trim()):false}}''',role)
    assert data['viewport']<=w+1 and data['region']['scroll']<=data['region']['client']+1,(role,language,w,data)
    assert data['buttons'] and all(x['height']>=44 and x['width']>=44 and x['scroll']<=x['client']+1 for x in data['buttons']),(role,language,w,data)
    assert all(x['font']>=12 and x['scroll']<=x['client']+1 for x in data['labels']),(role,language,w,data)
    if role=='client' and w==1440:assert data['hero']['minHeight']=='0px' and (scenario!='default' or data['hero']['height']<260),(language,data)
    if role=='client' and scenario=='ready-long-name':assert region.locator('button[data-workflow-action="start-published-session"]').count()==1,(language,w,data)
    if role=='coach':
     assert not data['duplicate'],(language,w,data)
     expected={'es':'cliente en cartera','en':'client in roster','fr':'client dans le portefeuille','pt':'cliente na carteira'}[language]
     assert expected in data['coachFacts'],(language,w,data)
    if role=='admin':assert data['watermark']=='none' and data['brandImages']==1,(language,w,data)
    out.append(dict(role=role,language=language,width=w,**data));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
    if language=='es' and w in [390,1440]:page.screenshot(path=str(target/f'{role}-{w}.png'),animations='disabled')
   print(role,language,'4 cases',flush=True)
 b.close()
assert not errors,errors
print(json.dumps({'cases':len(out),'buttons':sum(len(x['buttons']) for x in out),'labels':sum(len(x['labels']) for x in out),'pageErrors':errors}))
