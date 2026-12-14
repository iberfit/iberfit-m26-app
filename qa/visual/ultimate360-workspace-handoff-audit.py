"""Real shell markup before/after route paint; offline, synthetic identity only."""
from pathlib import Path
import json,sys,subprocess
exec(Path('qa/visual/ae360-craft-audit.py').read_text().split('with sync_playwright() as p:')[0])
expected={'es':'Preparando tu espacio de trabajo…','en':'Preparing your workspace…','fr':'Préparation de votre espace de travail…','pt':'A preparar o seu espaço de trabalho…'}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(reduced_motion='reduce',service_workers='block');page.route('**/*',lambda r:r.abort());page.set_content('<html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>');out=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 for role in (sys.argv[2:3] or ['client','coach','admin']):
  area='admin-inicio' if role=='admin' else 'hoy'
  for language in (sys.argv[3:4] or expected):
   cmd=['node','qa/visual/ae01-render-local.mjs',role,area,'--json','--language='+language];frame=json.loads(subprocess.check_output(cmd+['--frame'],text=True));ready=json.loads(subprocess.check_output(cmd,text=True));assert frame['routeAllowed'] and ready['routeAllowed']
   for w in [320,390,768,1440]:
    page.set_viewport_size({'width':w,'height':844})
    def paint(payload):
     page.evaluate('''({body,layout,w})=>{document.body.innerHTML='<div id="app"></div>';let a=document.querySelector('#app');a.dataset.m26Layout=layout;a.dataset.m26Input=w<1180?'touch':'pointer';a.innerHTML=body;scrollTo(0,0)}''',dict(body=markup_assets(payload['shell']),layout=payload['layout'][str(w)],w=w));page.evaluate('document.fonts.ready')
    paint(frame);status=page.locator('.m26-workspace-preparing');assert status.count()==1 and status.is_visible();assert status.get_attribute('data-content-state')=='loading' and status.get_attribute('role')=='status';assert status.locator('.m26-workspace-preparing-status').inner_text().strip()==expected[language]
    metrics=status.evaluate('''e=>{let p=e.querySelector('.m26-workspace-preparing-status'),z=e.getBoundingClientRect();return {height:z.height,font:parseFloat(getComputedStyle(p).fontSize),scroll:p.scrollWidth,width:p.clientWidth,viewport:document.documentElement.scrollWidth}}''');assert metrics['font']>=14 and metrics['scroll']<=metrics['width']+1 and metrics['viewport']<=w+1,(role,language,w,metrics)
    if language=='es' and w in [390,1440]:page.screenshot(path=str(target/f'{role}-{w}-frame.png'),animations='disabled')
    paint(ready);assert page.locator('.m26-workspace-preparing').count()==0 and page.locator(f'.m26-shell[data-m26-role="{role}"]').count()==1;assert page.evaluate('document.documentElement.scrollWidth')<=w+1
    out.append(dict(role=role,language=language,width=w,loading=True,ready=True,metrics=metrics));(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
   print(role,language,'4 combinations',flush=True)
 assert not errors,errors
 b.close()
print(json.dumps({'combinations':len(out),'states':len(out)*2,'pageErrors':len(errors)}))
