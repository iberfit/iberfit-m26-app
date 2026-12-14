"""Offline Chromium check using the vendored ECharts engine and actual element.
Only module URLs and the engine import gate are adapted for the isolated harness.
No authenticated session or network request is made.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,sys
root=Path.cwd(); target=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-chart-audit'); target.mkdir(parents=True,exist_ok=True)
sources={k:(root/v).read_text() for k,v in {
    'element':'src/m26/data-experience/echarts-element.js',
    'tokens':'src/m26/design/tokens.generated.js',
    'numbers':'src/m26/domain/optional-number.js',
    'vendor':'public/m26/vendor/echarts-6.1.0.esm.min.js',
}.items()}
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in [320,390,820,1440]:
        page=browser.new_page(viewport={'width':width,'height':800},service_workers='block',reduced_motion='reduce')
        page.route('http://**/*',lambda route:route.abort());page.route('https://**/*',lambda route:route.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('''<style>body{margin:16px;background:#13221C;color:#F5F5F0}m26-echart{display:block;max-width:100%;height:280px}.m26-echart-canvas{width:100%;height:100%}</style><main id="root"></main>''')
        page.evaluate('''async sources=>{
            const url=s=>URL.createObjectURL(new Blob([s],{type:'text/javascript'}));
            const vendor=url(sources.vendor), tokens=url(sources.tokens), numbers=url(sources.numbers);
            window.engine=await import(vendor);let release;window.importGate=new Promise(r=>release=r);window.releaseEngine=release;
            const gate=url(`await window.importGate;export * from ${JSON.stringify(vendor)};`);
            const element=sources.element.replace('../design/tokens.generated.js',tokens).replace('../domain/optional-number.js',numbers).replace('/m26/vendor/echarts-6.1.0.esm.min.js',gate);
            await import(url(element));
            window.points=n=>[{date:'2026-12-01',value:n},{date:'2026-12-03',value:n+2}];
            window.make=n=>{const el=document.createElement('m26-echart');el.setAttribute('data-points',JSON.stringify(points(n)));el.setAttribute('data-calendar-start','2026-12-01');el.setAttribute('data-calendar-end','2026-12-03');el.setAttribute('data-label','Carga');el.setAttribute('data-unit','kg');document.querySelector('#root').append(el);return el;};
            window.chartFor=el=>engine.getInstanceByDom(el.querySelector('.m26-echart-canvas'));
            window.first=make(10);window.second=make(20);
        }''',sources)
        page.wait_for_function("first.querySelector('.m26-echart-canvas') && second.querySelector('.m26-echart-canvas')")
        pending=page.evaluate('''()=>{const same=first.updateSeries(points(30),'Serie de 30 kg')&&first.updateSeries(points(40),'Último periodo');const empty=second.updateSeries([],'Sin registros');releaseEngine();return {same,empty};}''')
        assert pending=={'same':True,'empty':True},pending
        page.wait_for_function("first.getAttribute('data-chart-state')==='ready' && second.getAttribute('data-chart-state')==='empty' && first.querySelector('svg')")
        result=page.evaluate('''()=>{const chart=chartFor(first),option=chart.getOption();return {values:option.series[0].data,description:option.aria.label.description,emptyNoSvg:!second.querySelector('svg'),sameElement:document.querySelector('m26-echart')===first,actualSvg:!!first.querySelector('svg'),width:first.getBoundingClientRect().width,overflow:document.documentElement.scrollWidth>innerWidth};}''')
        assert result['values']==[40,None,42] and result['description']=='Último periodo' and result['emptyNoSvg'] and result['sameElement'] and result['actualSvg'] and not result['overflow'],result
        ready=page.evaluate('''()=>{const chart=chartFor(first);const updated=first.updateSeries(points(50),'Periodo posterior');return {updated,sameChart:chartFor(first)===chart,values:chart.getOption().series[0].data};}''')
        assert ready=={'updated':True,'sameChart':True,'values':[50,None,52]},ready
        page.evaluate('''()=>{window.oldChart=chartFor(first);first.remove();document.querySelector('#root').append(first);}''')
        page.wait_for_function("first.getAttribute('data-chart-state')==='ready' && first.querySelector('svg') && chartFor(first)!==oldChart")
        remount=page.evaluate('''()=>({disposed:oldChart.isDisposed(),values:chartFor(first).getOption().series[0].data})''')
        assert remount=={'disposed':True,'values':[50,None,52]},remount
        page.screenshot(path=str(target/f'chart-{width}.png'))
        assert not errors,errors
        results.append({'width':width,'pending':pending,'initial':result,'ready':ready,'remount':remount,'pageErrors':errors});page.close()
    browser.close()
(target/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
print(json.dumps({'widths':len(results),'scenarios':len(results)*4,'pageErrors':sum(len(r['pageErrors']) for r in results)}))
