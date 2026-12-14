"""Offline initial document and real preflight DOM audit. No runtime auth or network."""
from pathlib import Path
import json,re,base64,mimetypes,sys
from playwright.sync_api import sync_playwright
root=Path.cwd();out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
html=(root/'public/m26/index.html').read_text();css=(root/'public/m26/preauth-critical.css').read_text();preflight=(root/'public/m26/pwa-preflight.js').read_text();entry=(root/'public/m26/app.js').read_text();policy=(root/'src/m26/app/preauth-start-policy.js').read_text()
def asset(url):
 p=root/'public'/url.lstrip('/');return 'data:'+str(mimetypes.guess_type(p)[0])+';base64,'+base64.b64encode(p.read_bytes()).decode()
css=re.sub(r'url\("(/m26/[^" ]+)"\)',lambda m:'url("'+asset(m[1])+'")',css)
html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S);html=re.sub(r'<link\b[^>]*>','',html);html=re.sub(r'\s+srcset="[^"]*"','',html);html=re.sub(r'src="(/m26/[^" ]+)"',lambda m:'src="'+asset(m[1])+'"',html);html=html.replace('</head>','<style>'+css+'</style></head>')
# Execute the actual preflight and the entry ownership fragment, without fetching a module graph.
claim=entry[entry.index('const root=document.querySelector'):entry.index('let fullAppPromise=null;')]
minimal=entry[entry.index('function minimalAuthForm()'):entry.index('function setMinimalAuthNotice(')]+entry[entry.index('function enableMinimalAuthShell('):entry.index('function removeMinimalAuthBootstrap(')]
recovery=entry[entry.index('function bootstrapRecoveryMarkup('):entry.index('function clearBootstrapWatchdog(')]
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block');page.route('**/*',lambda route:route.abort());errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 for w,h in [(320,568),(360,800),(390,844),(430,932),(768,1024),(820,1180),(1024,768),(1440,900),(1920,1080),(844,390)]:
  page.set_viewport_size({'width':w,'height':h});page.set_content(html,wait_until='load');page.evaluate('window.__IBERFIT_M26_ENTRY_STARTED__=false');page.evaluate(preflight)
  assert page.locator('.m26-entry-progress').is_visible() and not page.locator('[data-auth-form="login"]').is_visible() and not page.locator('[data-entry-fallback]').is_visible()
  assert page.locator('.m26-entry-progress span').evaluate('e=>getComputedStyle(e).animationName')=='none'
  if w in [390,1440]:page.screenshot(path=str(out/f'initial-{w}.png'),animations='disabled')
  page.evaluate("""()=>{const s=document.createElement('script');s.src='/m26/app.js';s.dispatchEvent(new Event('error',{bubbles:true}));document.body.append(s);s.dispatchEvent(new Event('error',{bubbles:true}))}""")
  retry=page.locator('[data-entry-retry]');assert retry.is_visible() and retry.is_enabled();assert not page.locator('.m26-entry-progress').is_visible();assert page.locator('.m26-auth-card').get_attribute('aria-busy')=='false';assert page.locator('#m26-auth-title').inner_text()=='No se completó el inicio';retry.focus();assert retry.evaluate('e=>document.activeElement===e');assert retry.evaluate("""e=>{e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return r.height>=44&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}""")
  if w in [390,1440]:page.screenshot(path=str(out/f'fallback-{w}.png'),animations='disabled')
  assert page.evaluate('document.documentElement.scrollWidth')<=w+1
  page.evaluate('()=>{'+claim+'}');assert not page.locator('[data-entry-fallback]').is_visible();assert page.locator('.m26-entry-progress').is_visible();assert page.locator('#m26-auth-title').inner_text()=='Preparando tu espacio'
  page.evaluate('()=>{const root=document.querySelector("#app");let bootstrapPhase="initial";'+minimal+';enableMinimalAuthShell({reveal:true});}');assert page.locator('[data-auth-form="login"]').is_visible();assert not page.locator('.m26-auth-actions').is_visible();assert page.locator('#m26-auth-title').inner_text()=='Tu espacio IBERFIT'
  assert page.locator('input[name=email]').evaluate('e=>parseFloat(getComputedStyle(e).fontSize)')>=16;assert page.evaluate('document.documentElement.scrollWidth')<=w+1
  if w in [390,1440]:page.screenshot(path=str(out/f'login-{w}.png'),animations='disabled')
  recovery_markup=page.evaluate("()=>{const bootstrapDiagnosticText=()=> 'Fase: initial · Release: local-test';"+recovery+";return bootstrapRecoveryMarkup('M26_RUNTIME_CONFIG_UNAVAILABLE')}")
  recovery_markup=re.sub(r'\s+srcset="[^"]*"','',recovery_markup);recovery_markup=re.sub(r'src="(/m26/[^" ]+)"',lambda m:'src="'+asset(m[1])+'"',recovery_markup)
  page.evaluate('(html)=>{document.querySelector("#app").innerHTML=html}',recovery_markup)
  assert page.locator('[data-entry-recovery-card] .m26-auth-logo').evaluate('e=>e.complete&&e.naturalWidth>0')
  assert not page.locator('[data-bootstrap-phase]').is_visible();summary=page.locator('.m26-entry-diagnostics summary');summary.focus();assert summary.evaluate('e=>document.activeElement===e');summary.press('Enter');assert page.locator('[data-bootstrap-phase]').is_visible();summary.press('Enter');assert not page.locator('[data-bootstrap-phase]').is_visible()
  assert page.evaluate('document.documentElement.scrollWidth')<=w+1
  if w in [390,1440]:page.screenshot(path=str(out/f'recovery-{w}.png'),animations='disabled')
  results.append({'width':w,'height':h,'initial':True,'fallback':True,'handoff':True,'login':True,'recovery':True,'pageErrors':list(errors)})
  (out/'results.json').write_text(json.dumps(results,indent=2));assert not errors,errors
 b.close()
print(json.dumps({'viewports':len(results),'states':len(results)*5,'pageErrors':sum(len(r['pageErrors']) for r in results)}))
