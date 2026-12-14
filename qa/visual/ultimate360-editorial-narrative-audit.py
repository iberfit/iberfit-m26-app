"""Synthetic narratives through the real report renderer; no external network."""
import base64,json,mimetypes,re,subprocess,sys
import fitz
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path.cwd();out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def uri(path):
 f=root/path.lstrip('/');f=f if f.is_file() else root/'public'/path.lstrip('/')
 return 'data:'+(mimetypes.guess_type(f)[0] or 'application/octet-stream')+';base64,'+base64.b64encode(f.read_bytes()).decode()
def css(path):
 f=root/path.lstrip('/');f=f if f.is_file() else root/'public'/path.lstrip('/')
 s=f.read_text();s=re.sub(r"@import url\(['\"]?([^)'\"]+)['\"]?\);",lambda m:css(m[1]),s)
 return re.sub(r"url\(['\"]?(/[^)'\"]+)['\"]?\)",lambda m:'url("'+uri(m[1])+'")',s)
styles=css('/m26/evolution-report.css')
guard=subprocess.check_output(['node','--input-type=module','-e',"import {__m44EvolutionReportTestables as t} from './src/m26/workflows/evolution-report-document.js'; console.log(t.pageOverflow.toString())"],text=True).strip()
typeguard=(root/'src/m26/workflows/report-print-fonts.js').read_text().replace('export async function','async function')
results=[]; scenarios=sys.argv[2:] or ['dense','long','tail','normal']
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 for audience in ['client','internal']:
  for scenario in scenarios:
   page=b.new_page(viewport={'width':390,'height':844},service_workers='block');page.route('**/*',lambda r:r.abort());errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   html=subprocess.check_output(['node','qa/visual/ultimate360-editorial-narrative-fixture.mjs',audience,scenario],text=True)
   html=re.sub(r'<link rel="stylesheet"[^>]+>',lambda m:'<style>'+styles+'</style>',html)
   html=re.sub(r'srcset="(/[^" ]+) 1x"',lambda m:'srcset="'+uri(m[1])+' 1x"',html);html=re.sub(r'src="(/[^" ]+)"',lambda m:'src="'+uri(m[1])+'"',html)
   page.set_content(html,wait_until='load');page.evaluate('document.fonts.ready')
   assert page.evaluate('(code)=>new Function(code+";return waitForReportTypefaces(document)")()',typeguard), 'Brand typefaces not ready'
   for w in [320,390,820,1440]:
    page.set_viewport_size({'width':w,'height':844});page.emulate_media(media='screen')
    info=page.evaluate('''()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,privateLeak:document.body.innerText.includes('Privado 1:')||document.body.innerText.includes('Nota privada sintética.'),paragraphs:document.querySelectorAll('.m44-decision .m44-prose p').length,pages:document.querySelectorAll('.m44-sheet').length})''')
    info['guardRejected']=page.evaluate('('+guard+')(document)') if w>825 else False
    results.append(dict(audience=audience,scenario=scenario,width=w,**info))
   page.emulate_media(media='print');page.set_viewport_size({'width':1024,'height':1200})
   bad=page.evaluate('('+guard+')(document)');result=dict(audience=audience,scenario=scenario,media='print',guardRejected=bad,pages=page.locator('.m44-sheet').count(),errors=errors);results.append(result);print(result,flush=True)
   if audience=='client' and scenario in ('dense','tail'):
    output=out/f'{scenario}.pdf';page.pdf(path=str(output),prefer_css_page_size=True,print_background=True)
    with fitz.open(output) as doc:
     assert len(doc)==result['pages'] and all(abs(x.rect.width-595.28)<1 and abs(x.rect.height-841.89)<1 for x in doc)
     text=' '.join(' '.join(x.get_text().split()) for x in doc)
     if not bad:
      if scenario=='dense':assert all(text.count(f'Observación {i}.')==1 for i in range(1,33))
      if scenario=='tail':assert text.count('Revisar las condiciones del entrenamiento y el control técnico.')==16 and 'Cierre individual: mantener la regularidad.' in text
      doc[-1].get_pixmap(matrix=fitz.Matrix(1.5,1.5),alpha=False).save(out/f'{scenario}-last.png')
   page.close()
 b.close()
(out/'results.json').write_text(json.dumps(results,indent=2));assert all(not x.get('overflow') and not x.get('guardRejected') and not x.get('errors') and not (x['audience']=='client' and x.get('privateLeak')) for x in results), 'layout or privacy failure'
