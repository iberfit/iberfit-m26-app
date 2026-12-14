"""Real local chart engine and CSS; gated import and controlled intersection."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,re,sys
root=Path.cwd();out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
idx=(root/'public/m26/index.html').read_text();hrefs=re.findall(r'<link rel="stylesheet" (?:data-)?href="([^\"]+)"',idx)
if '/src/m26/design/adaptive-layout.css' not in hrefs:hrefs.insert(hrefs.index('/src/m26/design/signature-ux-v2.css'),'/src/m26/design/adaptive-layout.css')
css=''.join('<style>'+((root/h.lstrip('/')) if (root/h.lstrip('/')).is_file() else root/'public'/h.lstrip('/')).read_text()+'</style>' for h in hrefs)
sources={k:(root/v).read_text() for k,v in {'element':'src/m26/data-experience/echarts-element.js','tokens':'src/m26/design/tokens.generated.js','numbers':'src/m26/domain/optional-number.js','vendor':'public/m26/vendor/echarts-6.1.0.esm.min.js'}.items()}
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [320,390,820,1440]:
  page=b.new_page(viewport={'width':width,'height':900},reduced_motion='reduce',service_workers='block')
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
  page.set_content('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+css+'<style>body{margin:0}#chart-test{width:100%;max-width:1100px;padding:12px;box-sizing:border-box;margin:auto}</style></head><body><main class="m26-shell" id="chart-test"></main></body></html>')
  page.evaluate('''async s=>{
    const url=v=>URL.createObjectURL(new Blob([v],{type:'text/javascript'}));
    const vendor=url(s.vendor),tokens=url(s.tokens),numbers=url(s.numbers);window.engine=await import(vendor);
    let release;window.gate=new Promise(r=>release=r);window.release=release;
    const gated=url(`await window.gate;export * from ${JSON.stringify(vendor)};`);
    window.observers=[];window.IntersectionObserver=class{constructor(fn){this.fn=fn;observers.push(this)}observe(){}disconnect(){}};
    await import(url(s.element.replace('../design/tokens.generated.js',tokens).replace('../domain/optional-number.js',numbers).replace('/m26/vendor/echarts-6.1.0.esm.min.js',gated)));
    const variants=[['default',''],['wearable','m26-data-metric-card'],['exercise','m26-exercise-progress-chart'],['compact','m26-exercise-progress-chart'],['study','m26-coach-exercise-study-chart']];
    for(const [name,wrapper] of variants){const box=document.createElement('section');box.className=wrapper;const el=document.createElement('m26-echart');el.className='m26-echart '+(name==='study'?'m26-coach-exercise-study-echart':name==='exercise'||name==='compact'?'m26-exercise-progress-echart':'');el.dataset.variant=name;if(name==='compact')el.dataset.density='compact';el.dataset.label='Pasos';el.dataset.unit='pasos';el.dataset.calendarStart='2026-12-01';el.dataset.calendarEnd='2026-12-07';el.dataset.points=JSON.stringify([{date:'2026-12-01',value:12345},{date:'2026-12-04',value:0},{date:'2026-12-07',value:14999}]);el.setAttribute('aria-label','Registros de prueba');box.append(el);document.querySelector('#chart-test').append(box)}
    window.measure=()=>[...document.querySelectorAll('m26-echart')].map(el=>{const r=el.getBoundingClientRect(),c=el.querySelector('.m26-echart-canvas'),s=getComputedStyle(el);return {variant:el.dataset.variant,height:r.height,width:r.width,canvasHeight:c?.getBoundingClientRect().height??null,canvasVisibility:c?getComputedStyle(c).visibility:null,background:s.backgroundImage,svg:!!el.querySelector('svg')}});
  }''',sources)
  before=page.evaluate('measure()');page.evaluate('observers.forEach(o=>o.fn([{isIntersecting:true}]))');page.wait_for_function("document.querySelectorAll('.m26-echart-canvas').length===5")
  during=page.evaluate('measure()');page.evaluate('release()');page.wait_for_function("[...document.querySelectorAll('m26-echart')].every(e=>e.dataset.chartState==='ready'&&e.querySelector('svg'))")
  page.wait_for_timeout(100);after=page.evaluate('measure()')
  options=page.evaluate("[...document.querySelectorAll('m26-echart')].map(e=>engine.getInstanceByDom(e.querySelector('.m26-echart-canvas')).getOption().series[0].data)")
  for x,y,z,values in zip(before,during,after,options):
   results.append(dict(width=width,variant=x['variant'],before=x,during=y,after=z,values=values,passLayout=abs(x['height']-y['height'])<=2 and abs(y['height']-z['height'])<=2,passData=values==[12345,None,None,0,None,None,14999],passBackground='linear-gradient' not in z['background'],pageErrors=errors.copy()))
  if width in [390,1440]:page.locator('[data-variant="wearable"]').screenshot(path=str(out/f'wearable-{width}.png'),animations='disabled')
  (out/'results.json').write_text(json.dumps(results,indent=2));page.close()
 b.close()
summary={k:sum(bool(r[k]) for r in results) for k in ['passLayout','passData','passBackground']};summary.update(cases=len(results),pageErrors=sum(len(r['pageErrors']) for r in results));print(json.dumps(summary));sys.exit(0 if all(summary[k]==len(results) for k in ['passLayout','passData','passBackground']) and not summary['pageErrors'] else 1)
