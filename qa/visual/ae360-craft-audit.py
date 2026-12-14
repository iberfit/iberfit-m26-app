"""Offline cross-role form audit; production data and authentication are not used."""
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
def fixtures():
    if len(sys.argv)>2 and sys.argv[2]=='live':
        for role in ['client','coach']:
            for sport in ['strength','interval','bike','swim','carry']:
                yield role,'live-'+sport,json.loads(subprocess.check_output(
                    ['node','qa/visual/ae360-live-fixture.mjs',role,sport,'active'],text=True))
        return
    for role,rows in json.loads(Path('qa/visual/signature-360-coverage.json').read_text())['roles'].items():
        if len(sys.argv)>2 and role!=sys.argv[2]:continue
        for row in rows[int(sys.argv[3]) if len(sys.argv)>3 else 0:int(sys.argv[4]) if len(sys.argv)>4 else None]:
            area=row['area']
            payload=json.loads(subprocess.check_output(['node','qa/visual/ae01-render-local.mjs',role,area,'--json'],text=True))
            assert payload['actualArea']==area and payload['routeAllowed'],(role,area,payload['actualArea'])
            yield role,area,payload

with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    page=b.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block')
    page.route('**/*',lambda r:r.abort())
    page.set_content('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>')
    out=[]
    for role,area,payload in fixtures():
        body=markup_assets(payload['shell'])
        cases=[(320,'touch'),(390,'touch'),(820,'touch'),(1440,'pointer')]
        if area.startswith('live-'):cases.append((1440,'touch'))
        for w,device in cases:
            page.set_viewport_size({'width':w,'height':844})
            page.evaluate('''({body,layout,device})=>{document.body.innerHTML='<div id="app"></div>';let a=document.getElementById('app');a.dataset.m26Layout=layout;a.dataset.m26Input=device;a.innerHTML=body;scrollTo(0,0)}''',dict(body=body,layout=payload['layout'][str(w)],device=device))
            page.evaluate('document.fonts.ready')
            info=page.evaluate('''()=>{const sel='input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]):not([type=button]):not([type=submit]):not([type=reset]),select,textarea';const fields=[...document.querySelectorAll('.m26-shell :is('+sel+')')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible');return {width:document.documentElement.scrollWidth,fields:fields.map(e=>({tag:e.tagName,type:e.type,name:e.name,cl:e.className,outer:e.parentElement.className,font:parseFloat(getComputedStyle(e).fontSize),h:Math.round(e.getBoundingClientRect().height),w:Math.round(e.getBoundingClientRect().width),liveEntry:!!e.closest('.m26-session-live-entry')&&e.tagName!=='TEXTAREA'}))}}''')
            # Only measure displayed semantic labels; hidden details and collapsed rail
            # headings are not typography failures. Preserve the existing field gate.
            info['editorial_labels']=page.evaluate('''()=>{
              // Materialize deferred sections for measurement only. Do not open closed details.
              const deferred=[...document.querySelectorAll('.m26-shell *')].filter(e=>getComputedStyle(e).contentVisibility==='auto');
              const previous=deferred.map(e=>e.style.contentVisibility);
              deferred.forEach(e=>e.style.contentVisibility='visible');
              const selectors={eyebrow:'.m26-shell .m26-eyebrow',nav:'.m26-sidebar .m26-nav-group h2',metric:'.m26-workspace :is(.m26-stat span,.m26-mini-metric span,.m26-admin-stat span,.iberfit-metric-label)',period:'.m26-evolution-training-window>small',identity:'.m26-sidebar-identity>span'};
              const labels=Object.entries(selectors).flatMap(([kind,sel])=>[...document.querySelectorAll(sel)].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>0&&parseFloat(getComputedStyle(e).fontSize)>0&&e.textContent.trim()).map(e=>({kind,text:e.textContent.trim().slice(0,100),font:parseFloat(getComputedStyle(e).fontSize),w:e.getBoundingClientRect().width,client:e.clientWidth,scroll:e.scrollWidth,cl:e.className,outer:e.parentElement.className})));
              deferred.forEach((e,i)=>e.style.contentVisibility=previous[i]);
              return labels;
            }''')
            assert info['width']<=w+1,(role,area,w,'overflow')
            assert all(x['font']>=12 and x['scroll']<=x['client']+1 for x in info['editorial_labels']),(role,area,w,'editorial label',info['editorial_labels'])
            if role=='client' and area in ('progreso','actividad'):
                # Additional expanded-state measurement of disclosures containing the
                # actual period or device metric. This is layout, not a gesture test.
                info['expanded_editorial']=page.evaluate('''()=>{
                  const sel='.m26-evolution-training-window>small,.m26-stat-grid .m26-stat>span';
                  const labels=[...document.querySelectorAll(sel)];
                  for(const e of labels)for(let p=e.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
                  const visible=labels.filter(e=>e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().width>0);
                  const measures=visible.map(e=>({text:e.textContent.trim(),font:parseFloat(getComputedStyle(e).fontSize),w:e.clientWidth,scroll:e.scrollWidth}));
                  const eyebrow=document.querySelector('.m26-route-intro .m26-eyebrow');
                  if(!eyebrow)throw Error('missing editorial label');
                  eyebrow.textContent='Planificación y acompañamiento profesional personalizado durante todo tu proceso de entrenamiento';
                  const long={w:eyebrow.clientWidth,scroll:eyebrow.scrollWidth,rect:eyebrow.getBoundingClientRect().width,parent:eyebrow.parentElement.getBoundingClientRect().width};
                  return {measures,long,width:document.documentElement.scrollWidth};
                }''')
                x=info['expanded_editorial']
                assert x['measures'] and all(y['font']>=12 and y['scroll']<=y['w']+1 for y in x['measures']),(role,area,w,x)
                assert x['width']<=w+1 and x['long']['scroll']<=x['long']['w']+1 and x['long']['rect']<=x['long']['parent']+1,(role,area,w,x)
            if device=='touch':
                assert all(f['font']>=16 and f['h']>=44 for f in info['fields']),(role,area,w,'small field',info)
                if area.startswith('live-'):
                    for f in info['fields']:
                        if f['liveEntry']:assert f['font']>=(19.5 if w<=760 else 17.2),(role,area,w,f)
            out.append(dict(role=role,area=area,w=w,device=device,**info))
            (target/'results.json').write_text(json.dumps(out,indent=2))
        print(role,area,flush=True)
    b.close()
    print(json.dumps({'cases':len(out),'touch_fields':sum(len(i['fields']) for i in out if i['device']=='touch')}))
