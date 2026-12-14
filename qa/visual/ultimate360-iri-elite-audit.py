"""Local Chromium, synthetic data only; intercept every request, no network."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,subprocess,sys,mimetypes,base64,re
root=Path.cwd();out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
mode=sys.argv[2] if len(sys.argv)>2 else 'after'
extra=len(sys.argv)>3 and sys.argv[3]=='extra'
segmental=len(sys.argv)>3 and sys.argv[3]=='segmental'
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 for variant in (['client'] if extra or segmental else ['client','coach']):
  for scenario in (['segmental','segmental-partial','segmental-conflict'] if segmental else ['partial','conflict','skipped','annex'] if extra else ['normal','long']):
   html=subprocess.check_output(['node','qa/visual/ultimate360-iri-elite-fixture.mjs',variant,scenario],text=True)
   page=b.new_page(viewport={'width':390,'height':844},service_workers='block');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   def uri(path):
    f=root/path.lstrip('/');f=f if f.is_file() else root/'public'/path.lstrip('/')
    return 'data:'+(mimetypes.guess_type(f)[0] or 'application/octet-stream')+';base64,'+base64.b64encode(f.read_bytes()).decode()
   def css(path):
    f=root/path.lstrip('/');f=f if f.is_file() else root/'public'/path.lstrip('/')
    text=f.read_text();text=re.sub(r"@import url\(['\"]?([^)\"']+)['\"]?\);",lambda m:css(m[1]),text)
    return re.sub(r"url\(['\"]?(/[^)\"']+)['\"]?\)",lambda m:'url("'+uri(m[1])+'")',text)
   styles=css('/m26/iri-report.css')
   styleuri='data:text/css;base64,'+base64.b64encode(styles.encode()).decode()
   html=re.sub(r'href="/m26/iri-report.css[^"]*"',lambda m:'href="'+styleuri+'"',html)
   html=re.sub(r'srcset="(/[^" ]+) 1x"',lambda m:'srcset="'+uri(m[1])+' 1x"',html)
   html=re.sub(r'src="(/[^" ]+)"',lambda m:'src="'+uri(m[1])+'"',html)
   page.route('**/*',lambda r:r.abort());page.set_content(html,wait_until='load');page.evaluate('document.fonts.ready')
   source=(root/'src/m26/workflows/iri-report-document.js').read_text();code=(root/'src/m26/workflows/report-print-fonts.js').read_text().replace('export async function','async function')+'\nconst REPORT_FIT_LEVELS=[100,98,96,94];'+source[source.index('function reportPageNumber('):source.index('function bindDirectIriReportWindow(')];page.evaluate('(code)=>{window.I=new Function(code+";return {verifyIriReportLayout,fitReportPages,reportLayoutReady}")()}',code)
   for w in [320,390,760,820,1024]:
    page.set_viewport_size({'width':w,'height':844})
    data=page.evaluate('''()=>{const q=s=>document.querySelector(s),r=s=>q(s).getBoundingClientRect(),pages=[...document.querySelectorAll('.pdf-page')];return {coverOverlap:r('.cover-copy').bottom>r('.cover-person').top||r('.cover-person').bottom>r('.cover-data').top,docOverflow:document.documentElement.scrollWidth>innerWidth+1,coverSize:parseFloat(getComputedStyle(q('.cover-person span')).fontSize),pageCount:pages.length,bodySize:parseFloat(getComputedStyle(q('.report-page-content p')).fontSize),brand:q('.cover-isotipo').naturalWidth>0,coverHeight:r('.cover').height}}''')
    if w==390:page.screenshot(path=str(out/f'{variant}-{scenario}-390.png'))
    if mode=='after' and w in [390,820,1024]:
     fit=page.evaluate('''async()=>{const I=window.I;return await I.verifyIriReportLayout(window,document)}''')
     data['fit']=fit;data['frameRemoved']=page.locator('.iri-report-layout-preflight').count()==0
    data['composition']=page.evaluate('''()=>{const section=document.querySelector('.iri-composition-master');return section?{state:section.dataset.compositionState,distribution:!!section.querySelector('svg'),horizontalOverflow:section.scrollWidth>section.clientWidth+1}:null}''')
    data['segmental']=page.evaluate("""()=>{const section=document.querySelector('[data-iri-segmental-report]');return section?{figures:section.querySelectorAll('svg').length,overflow:section.scrollWidth>section.clientWidth+1,review:!!section.querySelector('.iri-segment-review')}:null}""")
    data['editorial']=page.evaluate('''()=>{const headers=[...document.querySelectorAll('.pdf-page:not(.cover) .premium-header')];const decision=document.querySelector('.pdf-page:has(.human-priority)');return {headers:headers.length,expected:document.querySelectorAll('.pdf-page:not(.cover)').length,allLogos:headers.every(h=>h.querySelector('.iri-editorial-masthead img')?.naturalWidth>0),aligned:headers.every(h=>{const a=h.querySelector('.section-copy').getBoundingClientRect(),b=h.querySelector('.section-index').getBoundingClientRect();return a.right<=b.left+1}),decision:decision?getComputedStyle(decision).backgroundColor:null}}''')
    results.append(dict(variant=variant,scenario=scenario,width=w,**data))
   if mode=='after':
    page.emulate_media(media='print');page.set_viewport_size({'width':1024,'height':1200})
    data=page.evaluate('''async()=>{const I=window.I;const fit=I.fitReportPages(window,document);return {fit,geometry:[...document.querySelectorAll('.pdf-page')].every(p=>Math.abs(p.getBoundingClientRect().width-210*96/25.4)<1&&Math.abs(p.getBoundingClientRect().height-297*96/25.4)<1),ready:I.reportLayoutReady(window,document)}}''')
    results.append(dict(variant=variant,scenario=scenario,media='print',**data))
    if variant=='client' and (scenario=='normal' or extra or segmental) and data['fit']['ok'] and data['ready']:page.pdf(path=str(out/('IRI_DEMO_LOCAL.pdf' if scenario=='normal' else f'IRI_DEMO_{scenario}.pdf')),prefer_css_page_size=True,print_background=True)
   assert not errors,errors
   page.close()
 b.close()
(out/'results.json').write_text(json.dumps(results,indent=2));print(json.dumps(results,indent=2))

if mode=='after':
 assert all(not row.get('docOverflow') and not row.get('coverOverlap') and row.get('brand',True) and row.get('fit',{}).get('ok',True) and row.get('frameRemoved',True) and row.get('geometry',True) and row.get('ready',True) for row in results), 'IRI visual / A4 proof failure'
 assert all(row['coverSize']>=12 for row in results if row.get('width',999)<=825)
 assert all(e['headers']==e['expected'] and e['allLogos'] and e['aligned'] for row in results if (e:=row.get('editorial')))
 assert all(not row['composition']['horizontalOverflow'] for row in results if row.get('composition'))
 if extra:
  assert all(row['composition']['state']=={'partial':'partial','conflict':'review','skipped':'skipped','annex':'complete'}[row['scenario']] and row['composition']['distribution']==(row['scenario']=='annex') for row in results if row.get('composition'))
 assert all(row['editorial']['decision']=='rgb(11, 19, 16)' for row in results if row.get('variant')=='client' and row.get('editorial'))

if segmental:
 assert all(r['segmental']['figures']==2 and not r['segmental']['overflow'] and r['segmental']['review']==(r['scenario']=='segmental-conflict') for r in results if r.get('width'))
