"""Synthetic offline Welcome HTML/CSS audit with resolved layout; not authenticated runtime or data certification."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import re,base64,mimetypes,json,sys,subprocess
root=Path.cwd(); target=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-welcome-audit');target.mkdir(parents=True,exist_ok=True)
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
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 out=[]
 page=b.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block',device_scale_factor=1)
 page.route('**/*',lambda r:r.abort())
 page.set_content('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>',wait_until='load')
 page.evaluate('document.fonts.ready')
 for scenario in ['new','last','established','paused','iri']:
  payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-welcome-fixture.mjs',scenario],text=True));body=markup_assets(payload['shell'])
  for w in [320,360,390,430,768,820,1024,1440,1920]:
   page.set_viewport_size({'width':w,'height':844})
   page.evaluate("""({body,layout,w})=>{document.body.innerHTML='<div id="app"></div>';const app=document.getElementById('app');app.dataset.m26Layout=layout;app.dataset.m26Input=w<1180?'touch':'pointer';app.classList.add('m26-cliente-360-activo');app.innerHTML=body;scrollTo(0,0)}""",dict(body=body,layout=payload['layout'][str(w)],w=w))
   welcome=page.locator('[data-m26-welcome-journey]');detail=page.locator('.m26-client-home-method-disclosure')
   expected=scenario in ['new','last'];assert welcome.count()==int(expected),(scenario,w,welcome.count())
   assert detail.count()==(0 if scenario=='iri' else 1),(scenario,w,detail.count())
   info={'width':page.evaluate('document.documentElement.scrollWidth'),'overflow':[]}
   if expected:
    summary=welcome.locator('summary');day=summary.locator('[data-m26-first28]');assert day.is_visible() and day.get_attribute('data-m26-first28')==('1' if scenario=='new' else '28')
    assert summary.bounding_box()['height']>=48 and day.evaluate('el=>parseFloat(getComputedStyle(el).fontSize)')>=14
    assert not welcome.locator('[data-m26-client-training-journey]').is_visible()
    summary.focus();summary.press('Enter');assert welcome.get_attribute('open') is not None
    info=page.evaluate("""()=>{const detail=document.querySelector('[data-m26-welcome-journey]');const overflow=x=>x.scrollWidth>x.clientWidth+1;const checked=[...detail.querySelectorAll('summary,.m26-client-home-journey,.m26-client-home-journey-steps,li,.m26-text-action')];const action=detail.querySelector('.m26-text-action');return {width:document.documentElement.scrollWidth,overflow:checked.filter(overflow).map(x=>x.className),actionHeight:action?.getBoundingClientRect().height,actionColor:action&&getComputedStyle(action).color,actionBg:action&&getComputedStyle(action).backgroundColor,panelColor:getComputedStyle(detail.querySelector('.m26-client-home-journey')).backgroundColor,actionCount:detail.querySelectorAll('.m26-text-action').length}}""")
    assert info['actionCount']==1 and info['actionHeight']>=48,(scenario,w,info)
    def lum(rgb):
     channels=[int(x)/255 for x in re.findall(r'\d+',rgb)[:3]];return sum(v*(c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4) for v,c in zip([.2126,.7152,.0722],channels))
    a,bg=lum(info['actionColor']),lum(info['actionBg']);info['actionContrast']=(max(a,bg)+.05)/(min(a,bg)+.05)
    assert info['actionContrast']>=4.5 and info['panelColor']=='rgb(245, 245, 240)',(scenario,w,info)
    reachable=summary.evaluate("""el=>{el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return y>=0&&y<innerHeight&&!!hit&&el.contains(hit)}""")
    assert reachable,(scenario,w,'summary not reachable')
    if scenario=='new' and w in [390,820,1440]:
     page.screenshot(path=str(target/f'welcome-open-{w}.png'),animations='disabled')
     action=welcome.locator('.m26-text-action');action.evaluate("el=>el.scrollIntoView({block:'center',inline:'nearest'})");page.screenshot(path=str(target/f'welcome-action-{w}.png'),animations='disabled')
    summary.press('Enter');assert welcome.get_attribute('open') is None
    if scenario=='new' and w in [390,820,1440]:page.screenshot(path=str(target/f'welcome-closed-{w}.png'),animations='disabled')
   assert info['width']<=w+1 and not info['overflow'],(scenario,w,info)
   out.append(dict(scenario=scenario,w=w,**info));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 b.close()
 print(json.dumps({'cases':len(out),'overflow':sum(bool(x['overflow']) for x in out)}))
