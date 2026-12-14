"""Offline real-renderer comparison of informational and actionable empty states."""
from pathlib import Path
import json,sys,subprocess
exec(Path('qa/visual/ae360-craft-audit.py').read_text().split('with sync_playwright() as p:')[0])
phase=sys.argv[2] if len(sys.argv)>2 else 'after'
selector='.m26-workspace :is(.m26-empty,.m26-admin-empty)'
measure=r'''(selector)=>{let nodes=[...document.querySelectorAll(selector)].filter(e=>e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().height>0);return nodes.map(e=>{let q=getComputedStyle(e),h=e.querySelector(':scope > h3'),p=e.querySelector(':scope > p:not(.m26-eyebrow)'),mark=e.querySelector(':scope > .m26-empty-mark'),rect=e.getBoundingClientRect(),interactive=[...e.querySelectorAll('button,a,input,select,textarea,summary,[tabindex],[contenteditable]')];let simple=!!h&&!!p&&!interactive.length&&[...e.children].every(x=>x.matches('h3,p,.m26-empty-mark'));return {title:h?.textContent||'',simple,interactive:interactive.length,height:rect.height,scroll:e.scrollWidth,width:e.clientWidth,align:q.textAlign,markVisible:!!mark&&mark.checkVisibility({checkVisibilityCSS:true}),markDecorative:!mark||mark.getAttribute('aria-hidden')==='true',body:p?.textContent||'',bodyFont:p?parseFloat(getComputedStyle(p).fontSize):0,actions:interactive.map(x=>({text:x.textContent,height:x.getBoundingClientRect().height,width:x.getBoundingClientRect().width}))}})}'''
routes={'client':['informes','sesion'],'coach':['iri','agenda'],'admin':['admin-inicio','admin-usuarios']}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']); page=b.new_page(reduced_motion='reduce',service_workers='block');page.route('**/*',lambda r:r.abort());page.set_content('<html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body></body></html>');out=[]
 for role,areas in routes.items():
  for area in areas:
   payload=json.loads(subprocess.check_output(['node','qa/visual/ae01-render-local.mjs',role,area,'--json'],text=True));assert payload['routeAllowed'] and payload['actualArea']==area
   for w in (390,1440):
    page.set_viewport_size({'width':w,'height':844});page.evaluate('''({body,layout,w})=>{document.body.innerHTML='<div id="app"></div>';let a=document.getElementById('app');a.dataset.m26Layout=layout;a.dataset.m26Input=w<1180?'touch':'pointer';a.innerHTML=body;for(let e of document.querySelectorAll('.m26-workspace :is(.m26-empty,.m26-admin-empty)'))for(let n=e.parentElement;n;n=n.parentElement)if(n.tagName==='DETAILS')n.open=true;for(let e of document.querySelectorAll('.m26-shell *'))if(getComputedStyle(e).contentVisibility==='auto')e.style.contentVisibility='visible';}''',dict(body=markup_assets(payload['shell']),layout=payload['layout'][str(w)],w=w));page.evaluate('document.fonts.ready')
    nodes=page.evaluate(measure,selector);width=page.evaluate('document.documentElement.scrollWidth');assert nodes,(role,area,w)
    if phase=='after':
     assert width<=w+1,(role,area,w,width)
     for n in nodes:
      assert n['scroll']<=n['width']+1,(role,area,w,n)
      if n['simple']:
       assert n['bodyFont']>=16 and n['markDecorative'] and not n['markVisible'] and n['align']=='start',(role,area,w,n)
      elif n['interactive']:
       assert all(a['height']>=44 and a['width']>0 for a in n['actions']),(role,area,w,n)
    out.append(dict(role=role,area=area,w=w,nodes=nodes,width=width))
   (target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2));print(role,area,flush=True)
 b.close();(target/'results.json').write_text(json.dumps(out,ensure_ascii=False,indent=2));print('cases',len(out),'simple',sum(n['simple'] for r in out for n in r['nodes']),'interactive',sum(bool(n['interactive']) for r in out for n in r['nodes']))
