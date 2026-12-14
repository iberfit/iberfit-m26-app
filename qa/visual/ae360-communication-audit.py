"""Synthetic offline Communication HTML/CSS audit with resolved layout; not authenticated runtime or data certification."""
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
 for role in ['client','coach']:
  for scenario in ['empty','busy','long']:
   payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-communication-fixture.mjs',role,scenario],text=True));body=markup_assets(payload['shell'])
   for w in [320,360,390,430,768,820,1024,1440,1920]:
    page.set_viewport_size({'width':w,'height':844})
    page.evaluate("""({body,layout,w})=>{document.body.innerHTML='<div id="app"></div>';const app=document.getElementById('app');app.dataset.m26Layout=layout;app.dataset.m26Input=w<1180?'touch':'pointer';app.classList.add('m26-cliente-360-activo');app.innerHTML=body;scrollTo(0,0)}""",dict(body=body,layout=payload['layout'][str(w)],w=w))
    if scenario!='empty':
     history=page.locator('[data-notification-history]');summary=history.locator('summary');assert history.count()==1
     assert history.locator('.m26-notification-card').count()==5
     assert not history.locator('.m26-notification-card').first.is_visible()
     assert summary.bounding_box()['height']>=48,(role,scenario,w,summary.bounding_box())
     summary.focus();summary.press('Enter');assert history.get_attribute('open') is not None
     assert history.locator('.m26-notification-card').first.is_visible()
     summary.press('Enter');assert history.get_attribute('open') is None
     thread=page.locator('.m26-thread');thread.locator(':scope > summary').focus();thread.locator(':scope > summary').press('Enter');assert thread.get_attribute('open') is not None
     info=page.evaluate("""()=>{const route=document.querySelector('.m26-communication-route');const outgoing=route.querySelector('.m26-message.is-outgoing'),incoming=route.querySelector('.m26-message.is-incoming'),name=route.querySelector('.m45-thread-identity strong');const overflow=x=>x.scrollWidth>x.clientWidth+1;const checked=[...route.querySelectorAll('.m26-thread summary,.m26-thread-body,.m26-message,.m26-notification-card,.m26-notification-center,.m30-conversation-panel,.m30-thread-open,.m30-message-compose')];return {width:document.documentElement.scrollWidth,overflow:checked.filter(overflow).map(x=>x.className),outgoing:getComputedStyle(outgoing).justifySelf,incoming:getComputedStyle(incoming).justifySelf,whiteSpace:getComputedStyle(name).whiteSpace,subjectPx:parseFloat(getComputedStyle(route.querySelector('.m45-thread-subject')).fontSize),messageCount:route.querySelectorAll('.m26-message').length}}""")
     assert info['width']<=w+1 and not info['overflow'] and info['outgoing']=='end' and info['incoming']=='start' and info['whiteSpace']=='normal' and info['messageCount']==2 and info['subjectPx']>=14,(role,scenario,w,info)
     # Ensure the control is actually reachable in the canonical Client scroller,
     # not merely geometrically present in a clipped synthetic fixture.
     reachable=thread.locator(':scope > summary').evaluate("""el=>{el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return y>=0&&y<innerHeight&&!!hit&&el.contains(hit)}""")
     assert reachable,(role,scenario,w,'conversation summary not reachable')
     if scenario=='busy' and w in [390,820,1440]:
      thread.locator(':scope > summary').evaluate("el=>el.scrollIntoView({block:'center',inline:'nearest'})")
      page.screenshot(path=str(target/f'{role}-conversation-{w}.png'),animations='disabled')
    else:
     info=page.evaluate("""()=>({width:document.documentElement.scrollWidth,overflow:[]})""");assert info['width']<=w+1,(role,w,info)
    out.append(dict(role=role,scenario=scenario,w=w,**info));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 b.close()
 print(json.dumps({'cases':len(out),'overflow':sum(bool(x['overflow']) for x in out)}))
