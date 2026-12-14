"""Offline real report renderer and canonical CSS, synthetic evidence only; no official PDF emission."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64,mimetypes,re,json,subprocess,sys
root=Path.cwd(); out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def uri(path):
 p=root/path.lstrip('/');p=p if p.is_file() else root/'public'/path.lstrip('/')
 assert p.is_file(),path
 return 'data:'+str(mimetypes.guess_type(p)[0] or 'application/octet-stream')+';base64,'+base64.b64encode(p.read_bytes()).decode()
def css(path):
 p=root/path.lstrip('/');p=p if p.is_file() else root/'public'/path.lstrip('/')
 s=p.read_text();s=re.sub(r"@import url\(['\"]?([^)'\"]+)['\"]?\);",lambda m:css(m[1]),s)
 return re.sub(r"url\(['\"]?(/[^)'\"]+)['\"]?\)",lambda m:'url("'+uri(m[1])+'")',s)
styles=css('/m26/evolution-report.css')
# Evaluate the very same synchronous layout guard used by the print workflow.
guard=subprocess.check_output(['node','--input-type=module','-e',"import {__m44EvolutionReportTestables as t} from './src/m26/workflows/evolution-report-document.js'; console.log(t.pageOverflow.toString())"],text=True).strip()
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':390,'height':844},service_workers='block');page.route('**/*',lambda r:r.abort())
 for audience in ['client','internal']:
  for scenario in ['normal','long']:
   html=subprocess.check_output(['node','qa/visual/ae360-report-fixture.mjs',audience,scenario],text=True)
   html=re.sub(r'<link rel="stylesheet"[^>]+>',lambda m:'<style>'+styles+'</style>',html)
   html=re.sub(r'srcset="(/[^" ]+) 1x"',lambda m:'srcset="'+uri(m[1])+' 1x"',html)
   html=re.sub(r'src="(/[^" ]+)"',lambda m:'src="'+uri(m[1])+'"',html)
   page.set_content(html,wait_until='load');page.evaluate('document.fonts.ready')
   for w in [320,390,430,768,820,1024,1440]:
    page.set_viewport_size({'width':w,'height':844});page.emulate_media(media='screen')
    data=page.evaluate('''()=>{const q=s=>document.querySelector(s),sz=s=>parseFloat(getComputedStyle(q(s)).fontSize),r=x=>x.getBoundingClientRect();let pages=[...document.querySelectorAll('.m44-sheet')];return {documentOverflow:document.documentElement.scrollWidth>innerWidth+1,sheets:pages.length,sheetOverflow:pages.some(x=>x.scrollWidth>x.clientWidth+2||x.scrollHeight>x.clientHeight+2),logo:q('.m44-brand img').naturalWidth>0,coverGap:r(q('.m44-cover-category')).top-r(q('.m44-brand')).bottom,metaLabel:sz('.m44-cover-meta span'),metaValue:sz('.m44-cover-meta strong'),statusSize:sz('[data-m44-print-status]'),summaryLabel:sz('.m44-summary-metrics span'),volumeLabel:sz('.m44-volume-row'),volumeTrack:r(q('.m44-volume-track')).width,buttonHeight:r(q('[data-m44-print]')).height,footerClash:pages.some(x=>{const f=x.querySelector('.m44-foot'),c=x.querySelector('.m44-page-content');return f&&c&&(c.scrollHeight>c.clientHeight+2||r(c).bottom>r(f).top+1)})}}''')
    data['mainCount']=page.locator('main').count()
    data['guardRejected']=page.evaluate('('+guard+')(document)') if w>825 else None
    results.append(dict(audience=audience,scenario=scenario,width=w,media='screen',**data))
    if scenario=='normal' and w in [390,1024]:
     page.evaluate('scrollTo(0,0)');page.screenshot(path=str(out/f'{audience}-cover-{w}.png'));page.locator('.m44-volume-compare').screenshot(path=str(out/f'{audience}-volume-{w}.png'))
   page.emulate_media(media='print');page.set_viewport_size({'width':1024,'height':1200})
   data=page.evaluate('''()=>{let pages=[...document.querySelectorAll('.m44-sheet')];return {sheets:pages.length,dimensions:pages.every(x=>Math.abs(x.getBoundingClientRect().width-210*96/25.4)<1&&Math.abs(x.getBoundingClientRect().height-297*96/25.4)<1),sheetOverflow:pages.some(x=>x.scrollHeight>x.clientHeight+2||x.scrollWidth>x.clientWidth+2),toolbarHidden:getComputedStyle(document.querySelector('.m44-toolbar')).display==='none',logo:document.querySelector('.m44-brand img').naturalWidth>0}}''')
   data['guardRejected']=page.evaluate('('+guard+')(document)')
   results.append(dict(audience=audience,scenario=scenario,media='print',**data))
 b.close()
(out/'results.json').write_text(json.dumps(results,indent=2)); print(json.dumps({'cases':len(results),'sheet_overflow':sum(x['sheetOverflow'] for x in results),'screen_small_metadata':sum(x.get('metaLabel',14)<12 for x in results if x.get('width',1000)<=820),'minimum_track_mobile':min(x['volumeTrack'] for x in results if x.get('width',1000)<=430),'print_overflow':sum(x['sheetOverflow'] for x in results if x['media']=='print')}))

assert all(not x['sheetOverflow'] and x['logo'] and not x.get('documentOverflow',False) and not x.get('footerClash',False) and not x.get('guardRejected',False) and x.get('mainCount',1)==1 for x in results), 'report overflow, missing brand or false rejection'
assert all(x['dimensions'] and x['toolbarHidden'] for x in results if x['media']=='print')
assert all(x['metaLabel']>=12 and x['summaryLabel']>=14 and x['buttonHeight']>=48 and x['volumeTrack']>=200 for x in results if x.get('width',1000)<=820)
