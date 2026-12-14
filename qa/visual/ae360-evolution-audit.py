"""Synthetic offline HTML/CSS audit with resolved layout; not authenticated runtime or data certification."""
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
  for scenario in ['populated','sparse']:
   payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-evolution-fixture.mjs',role,scenario],text=True))
   body=markup_assets(payload['shell'])
   for w in [320,390,820,1440]:
    page.set_viewport_size({'width':w,'height':844})
    page.evaluate("""({body,layout,w,coach})=>{document.documentElement.lang='es';document.body.innerHTML='<div id="app"></div>';const app=document.getElementById('app');app.dataset.m26Layout=layout;app.dataset.m26Input=w<1180?'touch':'pointer';app.classList.toggle('m26-cliente-360-activo',coach);app.innerHTML=body;const explorer=app.querySelector('m26-evolution-explorer');for(let p=explorer.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;scrollTo(0,0)}""",dict(body=body,layout=payload['layout'][str(w)],w=w,coach=role=='coach'))
    page.evaluate('({fn})=>{const apply=new Function("return ("+fn+")")();apply(document.querySelectorAll("m26-evolution-explorer [data-metric]"),"steps")}',dict(fn=payload['selection']))
    card=page.locator('m26-evolution-explorer [data-metric="steps"]');summary=card.locator('[data-m26-period-table] > summary');summary.focus();summary.press('Enter')
    assert card.locator('[data-m26-period-table]').get_attribute('open') is not None
    info=page.evaluate("""()=>{const q=s=>document.querySelector(s),grid=q('m26-evolution-explorer .m26-data-grid'),card=q('m26-evolution-explorer [data-metric="steps"]'),wrap=card.querySelector('.m26-data-table-wrap'),summary=card.querySelector('[data-m26-period-table]>summary'),overflow=x=>x.scrollWidth>x.clientWidth+1;return {width:document.documentElement.scrollWidth,viewport:innerWidth,gridWidth:grid.clientWidth,cardWidth:card.getBoundingClientRect().width,cardOverflow:overflow(card),tableOverflow:overflow(wrap),rows:wrap.querySelectorAll('tbody tr').length,tableFont:Math.min(...[...wrap.querySelectorAll('td,th')].map(x=>parseFloat(getComputedStyle(x).fontSize))),periodFont:Math.min(...[...card.querySelectorAll('.m26-period-story-metrics dt,.m26-period-story-metrics small,.m26-period-story-dates,.m26-period-coverage-note')].map(x=>parseFloat(getComputedStyle(x).fontSize))),summaryHeight:summary.getBoundingClientRect().height,visible:[...grid.children].filter(x=>!x.hidden).length}}""")
    assert info['visible']==1 and info['cardWidth']>=info['gridWidth']-2 and not info['cardOverflow'] and not info['tableOverflow'] and info['tableFont']>=14 and info['periodFont']>=14 and info['summaryHeight']>=44 and info['rows']>0,(role,scenario,w,info)
    if scenario=='populated' and w in [390,1440]:
     card.locator('.m26-period-story').screenshot(path=str(target/f'{role}-period-{w}.png'),animations='disabled')
     card.locator('.m26-data-table-wrap').screenshot(path=str(target/f'{role}-table-{w}.png'),animations='disabled')
    summary.press('Enter');assert card.locator('[data-m26-period-table]').get_attribute('open') is None
    page.evaluate('({fn})=>{const apply=new Function("return ("+fn+")")();apply(document.querySelectorAll("m26-evolution-explorer [data-metric]"),"all")}',dict(fn=payload['selection']))
    count=page.locator('m26-evolution-explorer [data-metric]:not([hidden])').count();assert count==(7 if role=='coach' else 4)
    assert info['width']<=info['viewport']+1,(role,scenario,w,info)
    out.append(dict(role=role,scenario=scenario,w=w,allMetrics=count,**info))
    (target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 b.close()
 print(json.dumps({'cases':len(out),'overflow':sum(x['tableOverflow'] or x['cardOverflow'] for x in out)}))
