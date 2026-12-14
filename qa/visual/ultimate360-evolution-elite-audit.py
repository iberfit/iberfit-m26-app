"""Synthetic annual report, production renderer and CSS, no network calls."""
from pathlib import Path
import json,subprocess,re,base64,mimetypes,sys
from playwright.sync_api import sync_playwright
root=Path.cwd();out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def uri(path):
 f=root/path.lstrip('/');f=f if f.is_file() else root/'public'/path.lstrip('/')
 return 'data:'+(mimetypes.guess_type(f)[0] or 'application/octet-stream')+';base64,'+base64.b64encode(f.read_bytes()).decode()
def css(path):
 f=root/path.lstrip('/');f=f if f.is_file() else root/'public'/path.lstrip('/')
 text=f.read_text();text=re.sub(r"@import url\(['\"]?([^)\"']+)['\"]?\);",lambda m:css(m[1]),text)
 return re.sub(r"url\(['\"]?(/[^)\"']+)['\"]?\)",lambda m:'url("'+uri(m[1])+'")',text)
scenario=sys.argv[2] if len(sys.argv)>2 else 'stress'
expected_trends=3 if scenario=='showcase' else 2
guard=subprocess.check_output(['node','--input-type=module','-e',"import {__m44EvolutionReportTestables as t} from './src/m26/workflows/evolution-report-document.js'; console.log(t.pageOverflow.toString())"],text=True).strip()
typeguard=(root/'src/m26/workflows/report-print-fonts.js').read_text().replace('export async function','async function')
styles=css('/m26/evolution-report.css');styleuri='data:text/css;base64,'+base64.b64encode(styles.encode()).decode();results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 for audience in ['client','internal']:
  page=b.new_page(viewport={'width':390,'height':844},service_workers='block');page.route('**/*',lambda r:r.abort());errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  html=subprocess.check_output(['node','qa/visual/ultimate360-evolution-elite-fixture.mjs',audience,scenario],text=True)
  html=re.sub(r'href="/m26/evolution-report.css[^\"]*"',lambda m:'href="'+styleuri+'"',html);html=re.sub(r'srcset="(/[^" ]+) 1x"',lambda m:'srcset="'+uri(m[1])+' 1x"',html);html=re.sub(r'src="(/[^" ]+)"',lambda m:'src="'+uri(m[1])+'"',html)
  page.set_content(html,wait_until='load');page.evaluate('document.fonts.ready')
  assert page.evaluate('(code)=>new Function(code+";return waitForReportTypefaces(document)")()',typeguard), 'Brand typefaces not ready'
  for w in [320,390,820,1024]:
   page.set_viewport_size({'width':w,'height':844})
   data=page.evaluate('''()=>{const regions=[...document.querySelectorAll('.m44-chart-scroll')];return {overflow:document.documentElement.scrollWidth>innerWidth+1,regions:regions.map(r=>{const width=r.clientWidth,scroll=r.scrollWidth;r.scrollLeft=scroll;const reach=r.scrollLeft+width>=scroll-2;r.scrollLeft=0;return {kind:r.className,scroll,width,reach,tab:r.tabIndex}})}}''')
   assert not data['overflow'] and len(data['regions'])==expected_trends+2 and all(r['reach'] and r['tab']==0 for r in data['regions'])
   if w<=390:assert all(r['scroll']>r['width'] for r in data['regions'])
   assert page.locator('.m44-trend-table').count()==expected_trends
   results.append(dict(audience=audience,width=w,**data))
   if w==390:
    for kind in ['activity','trend','calendar']:page.locator('.m44-chart-scroll--'+kind).first.scroll_into_view_if_needed();page.locator('.m44-chart-scroll--'+kind).first.screenshot(path=str(out/f'{audience}-{kind}-390.png'))
  page.emulate_media(media='print');page.set_viewport_size({'width':1024,'height':1200})
  data=page.evaluate('''()=>{const sheets=[...document.querySelectorAll('.m44-sheet')];return {count:sheets.length,geometry:sheets.every(x=>Math.abs(x.getBoundingClientRect().width-210*96/25.4)<1&&Math.abs(x.getBoundingClientRect().height-297*96/25.4)<1),overflow:sheets.some(x=>x.scrollHeight>x.clientHeight+2||x.scrollWidth>x.clientWidth+2),hidden:[...document.querySelectorAll('.m44-chart-scroll-hint')].every(x=>getComputedStyle(x).display==='none'),regions:[...document.querySelectorAll('.m44-chart-scroll')].every(x=>x.scrollWidth<=x.clientWidth+2)}}''')
  data['guardRejected']=page.evaluate('('+guard+')(document)')
  assert not data['guardRejected'],data
  assert data['geometry'] and not data['overflow'] and data['hidden'] and data['regions'],data
  results.append(dict(audience=audience,media='print',**data));assert not errors,errors
  if audience=='client':page.pdf(path=str(out/'EVOLUCION_DEMO_LOCAL.pdf'),prefer_css_page_size=True,print_background=True)
  page.close()
 b.close()
(out/'results.json').write_text(json.dumps(results,indent=2));print(json.dumps({'cases':len(results),'print':sum(r.get('media')=='print' for r in results)},indent=2))
