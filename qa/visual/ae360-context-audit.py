"""Synthetic offline professional preparation HTML/CSS audit with resolved layout; not authenticated runtime or data certification."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import re,base64,mimetypes,json,sys,subprocess
root=Path.cwd(); target=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-context-audit');target.mkdir(parents=True,exist_ok=True)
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
 for scenario in ['recent','historical','missing']:
  payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-context-fixture.mjs',scenario],text=True));body=markup_assets(payload['shell'])
  for w in [320,360,390,430,768,820,1024,1440,1920]:
   page.set_viewport_size({'width':w,'height':844})
   page.evaluate("""({body,layout,w})=>{document.body.innerHTML='<div id="app"></div>';const app=document.getElementById('app');app.dataset.m26Layout=layout;app.dataset.m26Input=w<1180?'touch':'pointer';app.classList.add('m26-cliente-360-activo');app.innerHTML=body;scrollTo(0,0)}""",dict(body=body,layout=payload['layout'][str(w)],w=w))
   prep=page.locator('[data-next-session-preparation]');assert prep.count()==1,(scenario,w)
   cue=prep.locator('[data-premium-coach-review]');assert cue.count()==int(scenario=='recent'),(scenario,w,cue.count())
   status=prep.locator('[data-checkin-freshness]');assert status.count()==int(scenario!='missing')
   if scenario!='missing':assert status.get_attribute('data-checkin-freshness')==scenario
   if scenario=='recent':assert cue.locator('[data-coach-cue="trend"] tbody tr').count()==5
   info=prep.evaluate("""el=>{const nodes=[...el.querySelectorAll('.m26-next-session-summary,.m26-next-session-card,.m26-next-session-signal-grid,[data-coach-cue],.m26-coach-cue-observations div,.m26-coach-cue-observations dd,.m26-coach-cue-comparison,.m26-coach-cue-comparison th,.m26-coach-cue-comparison td,.m26-next-session-actions')];const labels=[...el.querySelectorAll('[data-coach-cue] small,.m26-coach-cue-observations dt,.m26-coach-cue-comparison th,.m26-coach-cue-comparison td,[data-checkin-freshness]')];return {width:document.documentElement.scrollWidth,overflow:nodes.filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.className),labelSizes:labels.map(x=>parseFloat(getComputedStyle(x).fontSize)),actions:[...el.querySelectorAll('.m26-next-session-actions>:is(button,a)')].map(x=>x.getBoundingClientRect().height)}}""")
   assert info['width']<=w+1 and not info['overflow'],(scenario,w,info)
   assert info['actions'] and min(info['actions'])>=48,(scenario,w,info)
   if info['labelSizes']:assert min(info['labelSizes'])>=14,(scenario,w,info)
   action=prep.locator('.m26-next-session-actions a');assert action.count()==1
   action.focus();assert action.evaluate("el=>document.activeElement===el")
   reachable=action.evaluate("""el=>{el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return y>=0&&y<innerHeight&&!!hit&&el.contains(hit)}""")
   assert reachable,(scenario,w,'action unreachable')
   if scenario=='recent' and w in [390,820,1440]:cue.locator('[data-coach-cue="trend"]').screenshot(path=str(target/f'trend-{w}.png'),animations='disabled')
   out.append(dict(scenario=scenario,w=w,**info));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 b.close()
 print(json.dumps({'cases':len(out),'overflow':sum(bool(x['overflow']) for x in out)}))
