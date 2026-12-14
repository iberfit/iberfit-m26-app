"""Private recovery panel: actual route markup and canonical CSS, synthetic state only."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import re,base64,mimetypes,json,sys,subprocess
root=Path.cwd(); target=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-recovery-craft');target.mkdir(parents=True,exist_ok=True)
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
rows={}
for line in Path('src/m26/ui/i18n-surface-final-residual.js').read_text().splitlines():
 if line.startswith('["IBERFIT protegió una edición') or line.startswith('["Puedes recuperarla como'):
  row=json.loads(line.rstrip(','));rows[row[0]]=row
results=[]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page(viewport={'width':390,'height':900},reduced_motion='reduce',service_workers='block');page.route('**/*',lambda r:r.abort())
 page.set_content('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>')
 for area in ['planificacion','informes']:
  for li,language in enumerate(['es','en','fr','pt']):
   payload=json.loads(subprocess.check_output(['node','qa/visual/ae01-render-local.mjs','coach',area,'--json','--language='+language],text=True))
   assert payload['actualArea']==area and payload['routeAllowed']
   key=next(k for k in rows if k.startswith('IBERFIT protegió una edición de '+('planificación' if area=='planificacion' else 'informe')))
   copy=rows[key][li]+' '+rows['Puedes recuperarla como una copia privada sin modificar la versión guardada.'][li]
   body=markup_assets(payload['shell'])
   for width in [320,390,768,1440]:
    page.set_viewport_size({'width':width,'height':900})
    data=page.evaluate("""({body,layout,width,language,copy})=>{
      document.documentElement.lang=language;document.body.innerHTML='<div id="app"></div>';let a=document.getElementById('app');a.dataset.m26Layout=layout;a.dataset.m26Input=width<1180?'touch':'pointer';a.innerHTML=body;
      const panel=a.querySelector('[data-draft-recovery-prompt]');if(!panel)throw Error('missing panel');const hiddenBefore=panel.getClientRects().length===0;panel.querySelector('[data-draft-recovery-copy]').textContent=copy;panel.hidden=false;panel.scrollIntoView({block:'center'});
      const r=panel.getBoundingClientRect(),text=panel.querySelector('p'),buttons=[...panel.querySelectorAll('button')],style=getComputedStyle(text);return {hiddenBefore,width:Math.round(r.width),overflow:panel.scrollWidth>panel.clientWidth+1||r.left<0||r.right>innerWidth+1,font:parseFloat(style.fontSize),textColor:style.color,background:getComputedStyle(panel).backgroundColor,buttons:buttons.map(b=>({height:b.getBoundingClientRect().height,overflow:b.scrollWidth>b.clientWidth+1,display:getComputedStyle(b).display,disabled:b.disabled})),statusSeparate:!panel.querySelector('[role=status] button')};
    }""",dict(body=body,layout=payload['layout'][str(width)],width=width,language=language,copy=copy))
    page.evaluate('document.fonts.ready');panel=page.locator('[data-draft-recovery-prompt]');button=panel.locator('button').first;button.focus();focus=button.evaluate("b=>({focused:document.activeElement===b,outline:parseFloat(getComputedStyle(b).outlineWidth)})")
    # The rendered panel is tested with the longest localized copies; screenshots are of the actual route, not mockups.
    if language=='es' and width in [390,1440]:panel.screenshot(path=str(target/f'{area}-{width}.png'))
    ok=data['hiddenBefore'] and not data['overflow'] and data['font']>=16 and data['statusSeparate'] and all(b['height']>=44 and not b['overflow'] and not b['disabled'] for b in data['buttons']) and focus['focused'] and focus['outline']>=2
    results.append(dict(area=area,language=language,viewport=width,ok=ok,**data,focus=focus));print(area,language,width,ok,flush=True)
 browser.close()
(target/'results.json').write_text(json.dumps(results,indent=2));print(json.dumps({'scenarios':len(results),'passed':sum(r['ok'] for r in results)}))
if not all(r['ok'] for r in results):sys.exit(1)
