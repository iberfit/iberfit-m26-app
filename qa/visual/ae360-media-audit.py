"""Offline Chromium audit: real viewer, CSS and local public assets; simulated stalled image decode."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json,re,base64,subprocess,functools
root=Path.cwd();out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def data(mime,raw):return 'data:'+mime+';base64,'+base64.b64encode(raw).decode()
@functools.lru_cache(None)
def module(path):
    src=re.sub(r'(\bfrom\s*[\'\"])(\.[^\'\"]+)([\'\"])',lambda m:m[1]+module((path.parent/m[2]).resolve())+m[3],path.read_text())
    return data('text/javascript',src.encode())
fixture=subprocess.check_output(['node','--input-type=module','-e', '''import {renderExerciseMedia} from './src/m26/library/exercise-media-ui.js';const exercise={id:'audit-goblet',name_es:'Sentadilla goblet con mancuerna'};const manifest={schemaVersion:1,source:{provider:'IBERFIT'},items:[{exercise_id:exercise.id,review_status:'approved',published:true,coach_visible:true,client_visible:true,image_mode:'start_peak',image_paths:['/public/iberfit/exercises/images/audit-goblet/start.webp','/public/iberfit/exercises/images/audit-goblet/peak.webp']}]};console.log(renderExerciseMedia({manifest,exercise,enableViewer:true,role:'client'}));'''],text=True)
assert 'data-exercise-media-open' in fixture
for phase in ['start','peak']:
    fixture=fixture.replace('/public/iberfit/exercises/images/audit-goblet/'+phase+'.webp',data('image/webp',(root/f'public/vendor/repdb/images/flat/goblet-squat-{phase}.webp').read_bytes()))
idx=(root/'public/m26/index.html').read_text();hrefs=re.findall(r'<link rel="stylesheet" (?:data-)?href="([^"]+)"',idx)
if '/src/m26/design/adaptive-layout.css' not in hrefs:hrefs.insert(hrefs.index('/src/m26/design/signature-ux-v2.css'),'/src/m26/design/adaptive-layout.css')
css=[]
for href in hrefs:
    f=root/href.lstrip('/');f=f if f.is_file() else root/'public'/href.lstrip('/');css.append('<style>'+f.read_text()+'</style>')
results=[];errors=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(service_workers='block',reduced_motion='reduce',viewport={'width':390,'height':844});page.set_default_timeout(5000)
    page.route('**/*',lambda r:r.abort());page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+''.join(css)+'</head><body><main id="app">'+fixture+'</main></body></html>')
    page.evaluate('''href=>{const link=document.createElement('link');link.rel='stylesheet';link.href=href;link.dataset.iberfitExerciseMediaViewerStyle='';document.head.append(link);}''',data('text/css',(root/'src/m26/library/exercise-media-viewer.css').read_bytes()))
    page.wait_for_function("!!document.querySelector('link[data-iberfit-exercise-media-viewer-style]').sheet")
    page.evaluate('async url=>{await import(url)}',module((root/'src/m26/library/exercise-media-ui.js').resolve()))
    trigger=page.locator('[data-exercise-media-open]');dialog=page.locator('.m26-exercise-media-viewer-dialog');close=page.locator('[data-exercise-media-viewer-close]');body=page.locator('[data-exercise-media-viewer-body]')
    for w,h in [(320,844),(360,800),(390,844),(430,932),(768,1024),(820,1180),(1024,768),(1440,900),(1920,1080),(844,390)]:
        page.set_viewport_size({'width':w,'height':h});trigger.click();dialog.wait_for(state='visible');page.wait_for_function("document.querySelectorAll('.m26-exercise-media-viewer-frame[data-state=ready]').length===2")
        info=dialog.evaluate('''el=>{const b=el.querySelector('[data-exercise-media-viewer-body]');return {overflow:el.scrollWidth>el.clientWidth+1||b.scrollWidth>b.clientWidth+1,frames:[...b.querySelectorAll('img')].map(x=>({fit:getComputedStyle(x).objectFit,loaded:x.naturalWidth>0,width:x.clientWidth,height:x.clientHeight,naturalRatio:x.naturalWidth/x.naturalHeight})),labels:[...b.querySelectorAll('figcaption')].map(x=>parseFloat(getComputedStyle(x).fontSize)),closeHeight:el.querySelector('button').getBoundingClientRect().height,closeWidth:el.querySelector('button').getBoundingClientRect().width,focus:document.activeElement===el.querySelector('button'),top:b.scrollTop===0&&el.scrollTop===0}}''')
        assert not info['overflow'] and len(info['frames'])==2 and all(f['fit']=='contain' and f['loaded'] and (h<=480 or abs(f['width']/f['height']-f['naturalRatio'])<.03 or f['height']>=h-185) for f in info['frames']) and min(info['labels'])>=14 and min(info['closeHeight'],info['closeWidth'])>=48 and info['focus'] and info['top'],(w,h,info)
        if w in [390,1440]:dialog.screenshot(path=str(out/f'phases-{w}.png'),animations='disabled')
        last=body.locator('figcaption').last;last.scroll_into_view_if_needed();assert last.evaluate('x=>{const r=x.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1}'),(w,h,'last phase inaccessible')
        page.keyboard.press('Escape');dialog.wait_for(state='hidden');assert trigger.evaluate('x=>document.activeElement===x');results.append({'scenario':'two-phases','width':w,'height':h,**info})
    page.set_viewport_size({'width':390,'height':844});page.clock.install()
    page.evaluate('''()=>{const p=HTMLImageElement.prototype;window.srcDescriptor=Object.getOwnPropertyDescriptor(p,'src');window.completeDescriptor=Object.getOwnPropertyDescriptor(p,'complete');window.attempts=[];window.stall=true;Object.defineProperty(p,'src',{...srcDescriptor,set(v){if(this.classList.contains('m26-exercise-media-viewer-image')){attempts.push(v);if(stall)return;}srcDescriptor.set.call(this,v);}});Object.defineProperty(p,'complete',{...completeDescriptor,get(){if(stall&&this.classList.contains('m26-exercise-media-viewer-image'))return false;return completeDescriptor.get.call(this);}});}''')
    trigger.click();dialog.wait_for(state='visible');assert body.locator('[role=status]').first.is_visible();assert body.locator('[data-state=loading]').count()==2
    page.clock.fast_forward(12001);assert body.locator('[data-state=error]').count()==2
    retry=body.locator('.m26-exercise-media-viewer-retry').first;assert retry.is_visible() and retry.bounding_box()['height']>=48
    page.evaluate('stall=false');retry.focus();retry.press('Enter');page.wait_for_function("document.querySelector('.m26-exercise-media-viewer-frame').dataset.state==='ready'")
    assert close.evaluate('x=>document.activeElement===x');assert page.evaluate('attempts.length===3&&attempts[0]===attempts[2]');results.append({'scenario':'timeout-explicit-retry','sameSource':True,'focusRestored':True})
    close.click();dialog.wait_for(state='hidden');assert body.locator('figure').count()==0
    page.evaluate('stall=true');trigger.click();dialog.wait_for(state='visible');assert body.locator('[data-state=loading]').count()==2
    close.click();page.clock.fast_forward(12001);assert body.locator('figure').count()==0 and not dialog.is_visible();results.append({'scenario':'close-while-loading','cleared':True})
    assert not errors,errors;b.close()
(out/'results.json').write_text(json.dumps({'cases':len(results),'results':results,'page_errors':errors},ensure_ascii=False,indent=2));print(json.dumps({'cases':len(results),'page_errors':len(errors)}))
