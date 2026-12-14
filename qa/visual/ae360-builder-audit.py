"""Synthetic offline builder HTML/CSS audit with resolved layout; not authenticated runtime or data certification."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import re,base64,mimetypes,json,sys,subprocess
root=Path.cwd(); target=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-static-audit');target.mkdir(parents=True,exist_ok=True)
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
 for scenario in ['empty','mixed','invalid']:
  payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-builder-fixture.mjs',scenario],text=True))
  body=markup_assets(payload['shell'])
  for w in [320,360,390,430,768,820,1024,1440,1920]:
   page.set_viewport_size({'width':w,'height':844})
   page.evaluate("""({body,layout,w})=>{document.body.innerHTML='<div id="app"></div>';const app=document.getElementById('app');app.dataset.m26Layout=layout;app.dataset.m26Input=w<1180?'touch':'pointer';app.classList.add('m26-cliente-360-activo');app.innerHTML=body;scrollTo(0,0)}""",dict(body=body,layout=payload['layout'][str(w)],w=w))
   template=page.locator('[data-session-template-tools]>summary');template.focus();template.press('Enter');assert page.locator('[data-session-template-tools]').get_attribute('open') is not None
   assert page.locator('[data-session-template-select]').is_visible()
   template.press('Enter');assert page.locator('[data-session-template-tools]').get_attribute('open') is None
   if scenario!='empty':
    summary=page.locator('[data-session-builder-block-index]>summary');summary.focus();closed=summary.evaluate("el=>getComputedStyle(el,'::after').transform");summary.press('Enter');assert page.locator('[data-session-builder-block-index]').get_attribute('open') is not None
    opened=summary.evaluate("el=>getComputedStyle(el,'::after').transform");assert closed!='none' and opened!='none' and closed!=opened,(scenario,w,closed,opened)
    assert page.locator('.m26-builder-index-members').inner_text().count('Plancha lateral')==1
   info=page.evaluate("""()=>{const q=s=>document.querySelector(s),nav=q('[data-session-builder-block-index]'),links=q('.m26-builder-block-index-links'),template=q('[data-session-template-tools]>summary'),grid=q('.m26-builder-workbench-grid'),buttons=[...document.querySelectorAll('.m26-builder-block-index-links>button')],overflow=x=>x&&x.scrollWidth>x.clientWidth+1;const labels=[...document.querySelectorAll('.m26-builder-block-index-links>button>small,.m26-builder-index-members')];return {width:document.documentElement.scrollWidth,viewport:innerWidth,indexOverflow:Boolean(overflow(links)),gridOverflow:Boolean(overflow(grid)),buttonOverflow:buttons.some(overflow),buttonMinHeight:buttons.length?Math.min(...buttons.map(b=>b.getBoundingClientRect().height)):null,labelMinFont:labels.length?Math.min(...labels.map(x=>parseFloat(getComputedStyle(x).fontSize))):null,templateHeight:template.getBoundingClientRect().height,templateBeforeEditor:!!(template.compareDocumentPosition(grid)&Node.DOCUMENT_POSITION_FOLLOWING),templates:document.querySelectorAll('[data-session-template-tools]').length,buttons:buttons.length}}""")
   assert info['width']<=w+1 and not info['indexOverflow'] and not info['gridOverflow'] and not info['buttonOverflow'] and info['templateBeforeEditor'] and info['templates']==1 and info['templateHeight']>=48,(scenario,w,info)
   if scenario!='empty':
    assert info['buttonMinHeight']>=48 and info['labelMinFont']>=14 and info['buttons']==3,(scenario,w,info)
    if scenario=='mixed' and w in [390,820,1440]:
     page.locator('[data-session-builder-block-index]').screenshot(path=str(target/f'coach-index-{w}.png'),animations='disabled')
    summary.press('Enter');assert page.locator('[data-session-builder-block-index]').get_attribute('open') is None
   if scenario=='invalid':assert page.locator('[data-session-review-readiness] [data-session-jump="meta"]').is_visible()
   out.append(dict(scenario=scenario,w=w,**info));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 b.close()
 print(json.dumps({'cases':len(out),'overflow':sum(x['indexOverflow'] or x['gridOverflow'] or x['buttonOverflow'] for x in out)}))
