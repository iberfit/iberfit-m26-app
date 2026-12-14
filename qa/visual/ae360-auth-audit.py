"""Offline auth rendering audit; no authentication, transport, credentials or real data."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import re,base64,mimetypes,json,sys,subprocess
root=Path.cwd(); target=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-auth-audit');target.mkdir(parents=True,exist_ok=True)
def inline_asset(s):
 url=s.group(1).strip('"\'')
 if not url.startswith('/') or url.startswith('//'): return s.group(0)
 for f in [root/url.lstrip('/'),root/'public'/url.lstrip('/')]:
  if f.is_file() and f.resolve().is_relative_to(root) and f.suffix.lower() in ['.woff2','.woff','.svg','.png','.jpg','.jpeg','.webp']:
   return 'url("data:'+str(mimetypes.guess_type(f)[0] or 'application/octet-stream')+';base64,'+base64.b64encode(f.read_bytes()).decode()+'")'
 return s.group(0)
idx=(root/'public/m26/index.html').read_text(); hrefs=re.findall(r'<link rel="stylesheet" (?:data-)?href="([^"]+)"',idx); css=[]
adaptive='/src/m26/design/adaptive-layout.css';anchor='/src/m26/design/signature-ux-v2.css'
if adaptive not in hrefs:hrefs.insert(hrefs.index(anchor),adaptive)
for href in hrefs:
 f=root/href.lstrip('/'); f=f if f.is_file() else root/'public'/href.lstrip('/')
 css.append('<style>'+re.sub(r'url\(([^)]+)\)',inline_asset,f.read_text())+'</style>')
# local asset replacements for markup; remove srcset so fonts and branding are local data.
def markup_assets(html):
 html=re.sub(r'\s+srcset="[^"]*"','',html)
 def src(m):
  value=inline_asset(type('M',(),{'group':lambda self,n:m.group(1) if n==1 else 'url('+m.group(1)+')'})());return 'src='+value[4:-1] if value.startswith('url("data:') else m.group(0)
 return re.sub(r'src="(/[^" ]+)"',src,html)

scenarios=json.loads(subprocess.check_output(['node','qa/visual/ae360-auth-fixture.mjs'],text=True))
static=idx.split('<div id="app">',1)[1].split('</div>\n  <noscript>',1)[0]
static=static.replace('data-auth-mode="checking-session"','data-auth-mode="login"').replace('data-auth-state="checking-session"','data-auth-state="ready"').replace('aria-busy="true"','aria-busy="false"').replace(' hidden aria-hidden="true"','').replace('disabled aria-disabled="true">Entrar','>Entrar')
static=static.replace('Preparando tu espacio','Tu espacio IBERFIT').replace('Reconociendo este dispositivo y recuperando tu sesión de forma segura.','Entra para continuar con tu planificación, tus sesiones y tu evolución.')
static=re.sub(r'<div class="m26-auth-actions" role="status".*?</div>','',static,flags=re.S)
scenarios={'first-paint':static,**scenarios}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block',device_scale_factor=1)
 page.route('**/*',lambda r:r.abort())
 out=[]
 for scenario,body in scenarios.items():
  active=css[:1] if scenario=='first-paint' else css
  page.set_content('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(active)+'</head><body><div id="app">'+markup_assets(body)+'</div></body></html>',wait_until='load')
  page.evaluate('document.fonts.ready')
  for w in [320,360,390,430,768,820,1024,1440,1920]:
   page.set_viewport_size({'width':w,'height':844 if w<580 else 720});page.evaluate('scrollTo(0,0)')
   card=page.locator('.m26-auth-card');assert card.count()==1
   info=card.evaluate("""el=>{const visible=x=>x.getClientRects().length>0;const controls=[...el.querySelectorAll('input:not([type=checkbox]),button')].filter(visible);const fields=controls.filter(x=>x.tagName==='INPUT');const logo=el.querySelector('.m26-auth-logo');let r=logo.getBoundingClientRect();return {width:document.documentElement.scrollWidth,overflow:[...el.querySelectorAll('form,.m26-auth-flow,.m26-auth-options,.m26-auth-actions,.m26-password-field')].filter(x=>visible(x)&&x.scrollWidth>x.clientWidth+1).map(x=>x.className),logoLoaded:logo.complete&&logo.naturalWidth>0,logoRatio:r.width/r.height,fields:fields.map(x=>parseFloat(getComputedStyle(x).fontSize)),controls:controls.map(x=>Math.round(x.getBoundingClientRect().height)),logoWidth:r.width}}""")
   assert info['width']<=w+1 and not info['overflow'],(scenario,w,info)
   assert info['logoLoaded'] and abs(info['logoRatio']-660/140)<0.1,(scenario,w,info)
   assert not info['fields'] or min(info['fields'])>=16,(scenario,w,info)
   assert not info['controls'] or min(info['controls'])>=43,(scenario,w,info)
   first=card.locator('button:enabled:visible,input:enabled:visible').first
   if first.count():
    first.focus();assert first.evaluate('el=>document.activeElement===el')
    assert first.evaluate("""el=>{el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!hit&&el.contains(hit)}"""),(scenario,w,'control unreachable')
   if w in [390,1440] and scenario in ['login','first-paint','recovery','blocked','reset']:card.screenshot(path=str(target/f'{scenario}-{w}.png'),animations='disabled')
   out.append(dict(scenario=scenario,w=w,**info));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 b.close()
 print(json.dumps({'cases':len(out),'overflow':sum(bool(x['overflow']) for x in out)}))
