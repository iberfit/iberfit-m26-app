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
 if '--planning' in sys.argv:
  for role in ['client','coach']:
   for scenario in ['long','short','empty']:
    payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-planning-fixture.mjs',role,scenario],text=True))
    body=markup_assets(payload['shell'])
    for w in [320,360,390,430,768,820,1024,1440,1920]:
     page.set_viewport_size({'width':w,'height':844})
     page.evaluate('''({body,layout,w})=>{document.documentElement.lang='es';document.body.innerHTML='<div id="app"></div>';const app=document.getElementById('app');app.dataset.m26Layout=layout;app.dataset.m26Input=w<1180?'touch':'pointer';app.innerHTML=body;scrollTo(0,0)}''',dict(body=body,layout=payload['layout'][str(w)],w=w))
     chart=page.locator('.m28-week-chart');summary=page.locator('.m28-period-week-detail > summary')
     info=page.evaluate('''()=>{const q=s=>document.querySelector(s),chart=q('.m28-week-chart'),summary=q('.m28-period-week-detail > summary'),board=q('[data-m28-periodization]');const overflow=x=>x.scrollWidth>x.clientWidth+1;return {width:document.documentElement.scrollWidth,viewport:innerWidth,mainCount:document.querySelectorAll('main').length,chartOverflow:overflow(chart),boardOverflow:overflow(board),count:chart.children.length,current:chart.querySelector('[aria-current=true]')?.dataset.m28ChartWeek,summaryHeight:summary.getBoundingClientRect().height,chartFont:Math.min(...[...chart.querySelectorAll('.m28-week-value,.m28-week small')].map(x=>parseFloat(getComputedStyle(x).fontSize))),internalOverflow:[...chart.children].some(overflow),summaryVisible:summary.getBoundingClientRect().width>0}}''')
     assert info['count']==min(8,payload['weeks']) and int(info['current'])==payload['current'],(role,scenario,w,info)
     summary.focus();summary.press('Enter')
     assert page.locator('.m28-period-week-detail').get_attribute('open') is not None
     details=page.evaluate('''()=>{const rows=[...document.querySelectorAll('[data-m28-week-record]')];return {records:rows.length,overflow:rows.some(x=>x.scrollWidth>x.clientWidth+1),labelMin:Math.min(...rows.flatMap(x=>[...x.querySelectorAll('dt')]).map(x=>parseFloat(getComputedStyle(x).fontSize)))}}''')
     assert details['records']==payload['weeks'],details
     if scenario=='long' and w in [390,820,1440]:
      page.locator('[data-m28-week-record="'+str(payload['current'])+'"]').screenshot(path=str(target/f'{role}-record-{w}.png'),animations='disabled')
     summary.press('Enter');assert page.locator('.m28-period-week-detail').get_attribute('open') is None
     if scenario=='long' and w in [390,820,1440]:page.locator('.m28-week-figure').screenshot(path=str(target/f'{role}-chart-{w}.png'),animations='disabled')
     out.append(dict(role=role,scenario=scenario,w=w,**info,details=details))
     (target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
     assert not (info['chartOverflow'] or info['boardOverflow'] or info['internalOverflow'] or details['overflow'] or info['chartFont']<12 or details['labelMin']<14 or info['summaryHeight']<44),(role,scenario,w,info,details)
 elif '--live' in sys.argv:
  # Actual guided-session renderer and shell, not a navigation or persistence test.
  cases=[(role,sport,phase) for role in ['client','coach'] for sport in ['strength','interval','bike','swim','carry'] for phase in ['active','rest','expired','ready']]
  for role,sport,phase in cases:
   payload=json.loads(subprocess.check_output(['node','qa/visual/ae360-live-fixture.mjs',role,sport,phase],text=True))
   body=markup_assets(payload['shell'])
   for w in ([320,360,390,430,768,820,1024,1440,1920] if sport in ['strength','interval'] and phase=='active' else [320,390,820,1440]):
    page.set_viewport_size({'width':w,'height':844})
    page.evaluate('''({body,layout,w})=>{document.documentElement.lang='es';document.body.innerHTML='<div id="app"></div>';const app=document.getElementById('app');app.dataset.m26Layout=layout;app.dataset.m26Input=w<1180?'touch':'pointer';app.innerHTML=body;scrollTo(0,0)}''',dict(body=body,layout=payload['layout'][str(w)],w=w))
    info=page.evaluate('''()=>{const q=s=>document.querySelector(s),focus=q('[data-session-touch-focus]'),journey=q('[data-session-set-journey]'),primary=q('[data-session-action="complete-set"]')||q('[data-session-rest-focus] [data-session-action="next"]')||q('[data-session-action="start"]');const rect=x=>{const r=x.getBoundingClientRect();return {width:r.width,height:r.height,overflow:x.scrollWidth>x.clientWidth+1}};return {width:document.documentElement.scrollWidth,viewport:innerWidth,mainCount:document.querySelectorAll('main').length,focus:focus?{...rect(focus),items:[...focus.children].map(x=>({label:x.querySelector('span')?.textContent,labelSize:parseFloat(getComputedStyle(x.querySelector('span')).fontSize),...rect(x),targetText:x.querySelector('strong')?.textContent,ink:getComputedStyle(x.querySelector('span')).color,surface:getComputedStyle(focus).backgroundColor}))}:null,journey:journey?{...rect(journey),heroWidth:journey.parentElement.clientWidth,items:[...journey.querySelectorAll('li')].map(x=>({...rect(x),labelSize:parseFloat(getComputedStyle(x.querySelector('small')).fontSize)}))}:null,primary:primary?{...rect(primary),disabled:primary.disabled,action:primary.dataset.sessionAction}:null}}''')
    out.append(dict(role=role,sport=sport,phase=phase,w=w,**info))
    if phase=='active' and sport in ['strength','interval'] and w in [390,820,1440]:
     page.locator('[data-session-touch-focus]').screenshot(path=str(target/f'{role}-{sport}-focus-{w}.png'),animations='disabled')
    if phase=='active' and sport=='strength' and w==820:
     page.locator('.m26-session-live-hero').screenshot(path=str(target/f'{role}-strength-hero-{w}.png'),animations='disabled')
    (target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 else:
  for role,area,language,scenario in [(r,a,'es','default') for r,a in [('client','hoy'),('client','progreso'),('coach','hoy'),('coach','progreso'),('admin','admin-inicio'),('admin','admin-media-review')]]+[('client','hoy',lang,sc) for lang in ['es','en','fr','pt'] for sc in ['recovery','pending']]:
   payload=json.loads(subprocess.check_output(['node','qa/visual/ae01-render-local.mjs',role,area,'--json',f'--language={language}',f'--scenario={scenario}'],text=True))
   assert payload['actualArea']==area and payload['routeAllowed'], (role,area,payload['actualArea'])
   body=markup_assets(payload['shell'])
   for w in [320,390,820,1440]:
    page.set_viewport_size({'width':w,'height':844})
    page.evaluate('''({body,layout,language,coachProgress,w})=>{document.documentElement.lang=language;document.body.innerHTML='<div id="app"></div>';const app=document.getElementById('app');app.dataset.m26Layout=layout;app.dataset.m26Input=w<1180?'touch':'pointer';app.classList.toggle('m26-cliente-360-activo',coachProgress);app.innerHTML=body}''',dict(body=body,layout=payload['layout'][str(w)],language=language,coachProgress=role=='coach' and area=='progreso',w=w))
    info=page.evaluate('''()=>{const rec=document.querySelector('[data-m26-client-sync-disclosure]'),week=document.querySelector('[data-client-week-rail]'),primary=document.querySelector('.m26-today-action.is-primary');return {width:document.documentElement.scrollWidth,viewport:innerWidth,layout:document.getElementById('app').dataset.m26Layout,days:week?[...week.querySelectorAll('li')].map(x=>({date:x.dataset.day,overflow:x.scrollWidth>x.clientWidth+1,label:x.getAttribute('aria-label')})):[],weekHeading:week?.querySelector('h2')?.textContent,recovery:rec?{actionable:rec.hasAttribute('data-recovery-required'),afterPrimary:!!(primary.compareDocumentPosition(rec)&Node.DOCUMENT_POSITION_FOLLOWING),beforeWeek:!!(rec.compareDocumentPosition(week)&Node.DOCUMENT_POSITION_FOLLOWING),summaryHeight:rec.querySelector('summary').getBoundingClientRect().height}:null}}''')
    if scenario!='default':
     assert len(info['days'])==7 and not any(x['overflow'] for x in info['days']),(language,scenario,w,info)
     rec=info['recovery'];assert rec and rec['afterPrimary'] and rec['actionable']==(scenario=='recovery') and rec['beforeWeek']==(scenario=='recovery'),(language,scenario,w,rec)
     summary=page.locator('[data-m26-client-sync-disclosure] > summary');summary.focus();summary.press('Enter');assert page.locator('[data-m26-client-sync-disclosure]').get_attribute('open') is not None;summary.press('Enter');assert page.locator('[data-m26-client-sync-disclosure]').get_attribute('open') is None
    out.append({'role':role,'area':area,'language':language,'scenario':scenario,'w':w,**info})
    (target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
    if scenario=='recovery' and w==390:page.screenshot(path=str(target/f'{language}-recovery-{w}.png'),animations='disabled')
 b.close()
 (target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
 print(json.dumps({'cases':len(out),'document_overflow':sum(x['width']>x['viewport']+1 for x in out),'nested_main':sum(x.get('mainCount',1)!=1 for x in out),'focus_overflow':sum(bool(x.get('focus') and (x['focus']['overflow'] or any(item['overflow'] for item in x['focus']['items']))) for x in out),'journey_overflow':sum(bool(x.get('journey') and (x['journey']['overflow'] or any(item['overflow'] for item in x['journey']['items']))) for x in out)}))

 assert not any(x['width']>x['viewport']+1 or x.get('mainCount',1)!=1 for x in out),'document overflow or landmark regression'
 if '--live' in sys.argv:
  assert not any(x.get('focus') and (x['focus']['overflow'] or any(i['overflow'] or i['labelSize']<14 for i in x['focus']['items'])) for x in out),'focus overflow or readability regression'
  assert not any(x.get('journey') and (x['journey']['overflow'] or x['journey']['width']<.75*x['journey']['heroWidth'] or any(i['overflow'] or i['labelSize']<12 for i in x['journey']['items'])) for x in out),'set journey overflow, readability or collapsed width'
